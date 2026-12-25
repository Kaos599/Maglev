//! Each admitted record owns a lifetime across retries and restarts.
//! The source keeps the success after removal. Only the consumer's commit retires it.
use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

#[derive(Clone, PartialEq, Serialize, Deserialize)]
struct Lifetime {
    key: String,
    phase: Phase,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
enum Phase {
    // A pre-receipt torrent without historical evidence awaits its initial check.
    Checking,
    Active,
    Waiting,
    Seen,
}

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Book {
    rows: BTreeMap<String, Lifetime>,
    pub(crate) pending: Vec<String>,
    // The Android publication receipt may already be durable when Remove
    // wins the race with its JNI confirmation. Do not retain or reuse the id.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    detached: BTreeSet<String>,
    // Only an unavailable Android lookup needs this evidence. Match a later
    // root against generation-specific fingerprints without retaining paths.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    unresolved: BTreeMap<String, Vec<[u8; 20]>>,
    // A restored receipt can still earn credit, but never a late notification.
    #[serde(skip)]
    pub(crate) live: BTreeSet<String>,
    pub(crate) unavailable: bool,
}

/// Poll projection of a persisted book. Only waiting rows need a generation
/// alongside the transfer ID. Retired owners never authorize cleanup.
pub(crate) struct Outbox {
    pub(crate) pending: Vec<String>,
    pub(crate) live: BTreeSet<String>,
    waiting: BTreeMap<String, String>,
    pub(crate) settled: Vec<String>,
    unavailable: bool,
}

#[cfg(test)]
impl Outbox {
    pub(crate) fn key(&self, id: &str) -> Option<&str> {
        self.waiting.get(id).map(String::as_str)
    }
}

pub(crate) fn unavailable() -> crate::EngineError {
    crate::EngineError::internal("Download history isn't available yet.")
}

impl Book {
    pub(crate) fn unknown() -> Self {
        Self { unavailable: true, ..Self::default() }
    }

    /// Validate persisted receipt ownership before any delivery or acknowledgement.
    pub(crate) fn valid(&self, source: char) -> bool {
        let valid_key = |k: &str| {
            k.len() == 33 && k.starts_with(source) && k.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        };
        let pending: BTreeSet<_> = self.pending.iter().collect();
        let mut owned = BTreeSet::new();
        pending.len() == self.pending.len()
            && self.pending.iter().all(|key| valid_key(key))
            && self.detached.iter().all(|key| valid_key(key) && !pending.contains(key) && owned.insert(key))
            && self.unresolved.iter().all(|(key, ancestors)| {
                !ancestors.is_empty() && (self.detached.contains(key) ||
                    self.rows.values().any(|row| row.phase == Phase::Waiting && &row.key == key))
            })
            && self.rows.iter().all(|(id, row)| {
                !id.is_empty() && valid_key(&row.key) && owned.insert(&row.key)
                    && (row.phase == Phase::Seen || !pending.contains(&row.key))
            })
    }

    pub(crate) fn register(&mut self, id: &str, baseline: bool, source: &str) {
        if self.rows.contains_key(id) || self.unavailable {
            return;
        }
        let mut bytes = [0; 16];
        if std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut bytes)).is_err() {
            self.unavailable = true;
            return;
        }
        let key = format!("{source}{:032x}", u128::from_ne_bytes(bytes));
        let phase = if baseline { Phase::Seen } else { Phase::Active };
        self.rows.insert(id.to_owned(), Lifetime { key, phase });
    }

    fn register_legacy(&mut self, id: &str) {
        if self.rows.contains_key(id) {
            return;
        }
        self.register(id, false, "t");
        if let Some(row) = self.rows.get_mut(id) {
            row.phase = Phase::Checking;
        }
    }

    pub(crate) fn outbox(&self) -> Outbox {
        let mut waiting = BTreeMap::new();
        let mut settled = Vec::new();
        for (id, row) in &self.rows {
            match row.phase {
                Phase::Waiting => {
                    waiting.insert(id.clone(), row.key.clone());
                }
                Phase::Seen => settled.push(id.clone()),
                Phase::Checking | Phase::Active => {}
            }
        }
        Outbox {
            waiting,
            settled,
            pending: self.pending.clone(),
            live: self.live.clone(),
            unavailable: self.unavailable,
        }
    }

    pub(crate) fn key(&self, id: &str) -> Option<&str> {
        self.rows.get(id).map(|row| row.key.as_str())
    }

    pub(crate) fn remove(&mut self, id: &str) {
        if let Some(row) = self.rows.remove(id) {
            if row.phase == Phase::Waiting {
                self.live.remove(&row.key);
                self.detached.insert(row.key);
            }
        }
    }

    pub(crate) fn finish(&mut self, id: &str, staging: &Staging, session: &Path, folder: &Path) -> bool {
        // Preserve the original obligation before losing the path on Remove.
        // A later lookup may return the other Android storage location.
        let private = !matches!(staging, Staging::Direct) && private_staging(session, folder);
        if !self.complete(id, private || staging.needs_copy(folder)) {
            return false;
        }
        if !private && matches!(staging, Staging::Unknown) {
            let key = &self.rows[id].key;
            let ancestors = folder.ancestors().map(|p| fingerprint(key, p)).collect();
            self.unresolved.insert(key.clone(), ancestors);
        }
        true
    }

    /// Only revisit ambiguous completions. A definite staging decision must
    /// survive later default changes and still requires Android publication.
    pub(crate) fn resolve(&mut self, staging: &Staging) -> bool {
        let Staging::Root(root) = staging else { return false };
        if self.unavailable || self.unresolved.is_empty() {
            return false;
        }
        for (key, ancestors) in std::mem::take(&mut self.unresolved) {
            self.live.remove(&key);
            if !ancestors.contains(&fingerprint(&key, root)) {
                self.deliver(&key);
            }
        }
        true
    }

    pub(crate) fn complete(&mut self, id: &str, staged: bool) -> bool {
        let Some(row) = self.rows.get_mut(id) else { return false };
        if !matches!(row.phase, Phase::Active | Phase::Checking) {
            return false;
        }
        self.live.insert(row.key.clone());
        row.phase = if staged {
            Phase::Waiting
        } else {
            self.pending.push(row.key.clone());
            Phase::Seen
        };
        true
    }

    pub(crate) fn deliver(&mut self, key: &str) -> bool {
        if !self.detached.remove(key) {
            let Some(row) = self.rows.values_mut().find(|r| r.key == key && r.phase == Phase::Waiting) else {
                return false;
            };
            row.phase = Phase::Seen;
        }
        self.unresolved.remove(key);
        self.pending.push(key.to_owned());
        true
    }

    pub(crate) fn ack_many(&mut self, keys: &[String]) -> bool {
        let mut changed = false;
        for key in keys {
            changed |= self.ack(key);
        }
        changed
    }

    fn ack(&mut self, key: &str) -> bool {
        let Some(i) = self.pending.iter().position(|k| k == key) else { return false };
        self.pending.remove(i);
        self.live.remove(key);
        true
    }
}

/// Android can restore staged rows even when the current default is direct.
/// Only the app's own staging directory and its descendants need publication.
#[derive(Clone)]
#[cfg_attr(not(any(test, feature = "jni-bridge")), expect(dead_code, reason = "Android provides the staging root through JNI"))]
pub(crate) enum Staging {
    Direct,
    Root(PathBuf),
    Unknown,
}

impl Staging {
    pub(crate) fn needs_copy(&self, folder: &Path) -> bool {
        match self {
            Self::Direct => false,
            Self::Root(root) => staged(root, folder),
            // A failed platform lookup must never credit an unpublished file.
            Self::Unknown => true,
        }
    }
}

/// StorageManager.sessionDir and the fallback staging directory are siblings.
/// The external app directory can be on a different volume or unavailable.
/// Match the owning package as well as the Android directory components.
fn private_staging(session: &Path, folder: &Path) -> bool {
    let Some(files) = session.parent() else { return false };
    if !files.ends_with("files") || !files.is_absolute() {
        return false;
    }
    if staged(&files.join("Staging"), folder) {
        return true;
    }
    let Some(package) = files.parent().and_then(Path::file_name) else { return false };
    let external = Path::new("Android/data").join(package).join("files/Download/Staging");
    // On shared storage, Android/data must start at the volume root.
    // A user directory can contain an identical nested directory tree.
    if let Ok(relative) = folder.strip_prefix("/storage") {
        let mut parts = relative.components();
        if parts.next().is_some_and(|part| part.as_os_str() == "emulated") {
            parts.next();
        }
        return parts.as_path().starts_with(external);
    }
    // Other Android mount layouts may not be readable during restore.
    folder.ancestors().any(|root| root.ends_with(&external) && staged(root, folder))
}

fn fingerprint(key: &str, path: &Path) -> [u8; 20] {
    use sha1w::ISha1;
    let mut h = sha1w::Sha1::new();
    h.update(key.as_bytes());
    h.update(path.as_os_str().as_encoded_bytes());
    h.finish()
}

fn staged(root: &Path, folder: &Path) -> bool {
    folder.starts_with(root)
        && !folder.components().any(|part| part == std::path::Component::ParentDir)
}

/// The peer writer cannot take engine metadata locks (the scheduler reads peer
/// stats under them). Keep the admission and success record under a leaf lock.
pub(crate) struct Torrents {
    path: PathBuf,
    recovery: PathBuf,
    state: Mutex<Journal>,
}

struct Journal {
    book: Book,
    dirty: bool,
    cached: Option<Arc<Outbox>>,
}

impl Torrents {
    pub(crate) fn open(dir: &Path, known: bool) -> Arc<Self> {
        let path = dir.join("maglev-news-torrents.json");
        let recovery = dir.join("maglev-news-recovery.json");
        // A failed primary replacement leaves an authoritative newer snapshot.
        // Only absence permits consulting the old bytes.
        let saved = match std::fs::read(&recovery) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => std::fs::read(&path),
            other => other,
        };
        let mut book = match saved {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|_| Book::unknown()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Book::default(),
            Err(_) => Book::unknown(),
        };
        if !known || !book.valid('t') {
            book.unavailable = true;
        }
        Arc::new(Self { path, recovery, state: Mutex::new(Journal { book, dirty: false, cached: None }) })
    }

    fn flush(&self, state: &mut Journal) -> Result<(), crate::EngineError> {
        if state.book.unavailable {
            return Err(unavailable());
        }
        if state.dirty {
            let bytes = serde_json::to_vec(&state.book).map_err(|_| unavailable())?;
            // Commit to the recovery name first. If promotion fails or the
            // process dies here, startup reads these bytes before the old file.
            // Every mutation uses the same order, including acks and removal.
            if crate::meta::write_atomic(&self.recovery, &bytes).is_ok() {
                if std::fs::rename(&self.recovery, &self.path).is_err() {
                    tracing::warn!("Completion history retained in its recovery file");
                }
            } else if !matches!(self.recovery.try_exists(), Ok(false))
                || crate::meta::write_atomic(&self.path, &bytes).is_err()
            {
                // A direct retry is safe only if no older recovery file can
                // shadow it. Keep dirty so reads fail closed until a retry lands.
                tracing::warn!("Could not persist completion history; retrying on the next read");
                return Err(unavailable());
            }
            state.cached = None;
            state.dirty = false;
        }
        Ok(())
    }

    pub(crate) fn baseline(
        &self,
        rows: &crate::meta::MetaFile,
        snapshots: &crate::file_health::HealthStore,
        staging: &Staging,
    ) {
        let mut state = self.state.lock();
        if state.book.resolve(staging) {
            state.dirty = true;
        }
        for (id, meta) in &rows.torrents {
            if state.book.key(id).is_none() {
                if meta.timing.finished_at > 0 || snapshots.has(id) {
                    state.book.register(id, true, "t");
                } else {
                    state.book.register_legacy(id);
                }
                state.dirty = true;
            }
        }
        let _ = self.flush(&mut state);
    }

    pub(crate) fn register(&self, id: &str, seen: bool) {
        let mut state = self.state.lock();
        if state.book.key(id).is_none() {
            state.book.register(id, seen, "t");
            state.dirty = true;
        }
        let _ = self.flush(&mut state);
    }

    pub(crate) fn remove(&self, id: &str) {
        let mut state = self.state.lock();
        if state.book.key(id).is_some() {
            state.book.remove(id);
            state.dirty = true;
            let _ = self.flush(&mut state);
        }
    }

    /// A verified tree import may settle an unfinished row without a peer
    /// download. Never replace an existing publication obligation.
    pub(crate) fn recheck_key(&self, id: &str) -> Option<String> {
        let state = self.state.lock();
        let row = state.book.rows.get(id)?;
        matches!(row.phase, Phase::Active | Phase::Checking).then(|| row.key.clone())
    }

    /// The successful check runs before peers can write. Only the captured
    /// owner can become cleanup-eligible, and no receipt is created.
    pub(crate) fn bind_recheck(
        self: &Arc<Self>, id: &str, key: &str, staging: &Staging, folder: &Path,
    ) -> Option<Box<dyn Fn(bool) + Send + Sync>> {
        let session = self.path.parent()?;
        if matches!(staging, Staging::Direct)
            || !(private_staging(session, folder) || matches!(staging, Staging::Root(root) if staged(root, folder)))
        {
            return None;
        }
        let journal = Arc::downgrade(self);
        let (id, key) = (id.to_owned(), key.to_owned());
        Some(Box::new(move |complete| {
            if !complete {
                return;
            }
            let Some(journal) = journal.upgrade() else { return };
            let mut state = journal.state.lock();
            let Some(row) = state.book.rows.get_mut(&id) else { return };
            if row.key == key && matches!(row.phase, Phase::Active | Phase::Checking) {
                row.phase = Phase::Seen;
                state.dirty = true;
                let _ = journal.flush(&mut state);
            }
        }))
    }

    /// Restores can predate both the metadata and the receipt journal.
    /// Consume the first successful check once, even when it finds missing bytes.
    pub(crate) fn bind_restore(self: &Arc<Self>, id: &str) -> Option<Box<dyn Fn(bool) + Send + Sync>> {
        let mut state = self.state.lock();
        if state.book.key(id).is_none() {
            state.book.register_legacy(id);
            state.dirty = true;
            let _ = self.flush(&mut state);
        }
        let row = state.book.rows.get(id)?;
        if row.phase != Phase::Checking {
            return None;
        }
        let key = row.key.clone();
        let journal = Arc::downgrade(self);
        let id = id.to_owned();
        Some(Box::new(move |complete| {
            let Some(journal) = journal.upgrade() else { return };
            let mut state = journal.state.lock();
            let Some(row) = state.book.rows.get_mut(&id) else { return };
            if row.key == key && row.phase == Phase::Checking {
                row.phase = if complete { Phase::Seen } else { Phase::Active };
                state.dirty = true;
                let _ = journal.flush(&mut state);
            }
        }))
    }

    /// Bind before the handle can go live. A callback retained by an old peer
    /// must never credit a subsequent add of the same info hash.
    pub(crate) fn bind(
        self: &Arc<Self>,
        id: &str,
        staging: &Staging,
        folder: &Path,
    ) -> Option<Box<dyn Fn() + Send + Sync>> {
        // librqbit may restore a record older than Maglev's metadata. A
        // restored seed alone cannot fire this hook.
        self.register(id, false);
        let key = self.state.lock().book.key(id)?.to_owned();
        let journal = Arc::downgrade(self);
        let id = id.to_owned();
        let staging = staging.clone();
        let folder = folder.to_owned();
        Some(Box::new(move || {
            let Some(journal) = journal.upgrade() else { return };
            let mut state = journal.state.lock();
            let session = journal.path.parent().unwrap_or(Path::new(""));
            if state.book.key(&id) == Some(key.as_str()) && state.book.finish(&id, &staging, session, &folder) {
                state.dirty = true;
                let _ = journal.flush(&mut state);
            }
        }))
    }

    pub(crate) fn snapshot(&self) -> Result<Arc<Outbox>, crate::EngineError> {
        let mut state = self.state.lock();
        self.flush(&mut state)?;
        let Journal { book, cached, .. } = &mut *state;
        Ok(cached.get_or_insert_with(|| Arc::new(book.outbox())).clone())
    }

    pub(crate) fn update(&self, delivered: Option<&str>, keys: &[String]) -> Result<(), crate::EngineError> {
        let mut state = self.state.lock();
        if state.book.unavailable {
            return Err(unavailable());
        }
        let changed = if let Some(key) = delivered {
            state.book.deliver(key)
        } else {
            state.book.ack_many(keys)
        };
        state.dirty |= changed;
        self.flush(&mut state)
    }
}

pub(crate) fn not_ready() -> serde_json::Value {
    serde_json::json!({"ready":false, "busy":true, "receipts":[], "staged":[]})
}

// Serialize directly from the two immutable snapshots. A JNI poll must still
// send every settled ID, but needs no per-ID String or JSON Value allocation.
struct Settled<'a>(&'a Outbox, &'a Outbox);

impl Serialize for Settled<'_> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.settled.iter().chain(&self.1.settled))
    }
}

#[derive(Serialize)]
struct Pending<'a> {
    ready: bool,
    busy: bool,
    receipts: Vec<serde_json::Value>,
    staged: Vec<serde_json::Value>,
    settled: Settled<'a>,
}

fn projection<'a>(torrents: &'a Outbox, downloads: &'a Outbox, busy: bool) -> Pending<'a> {
    use serde_json::json;
    let mut receipts = Vec::new();
    let mut staged = Vec::new();
    // Reconcile old successes before evaluating a new milestone.
    for live in [false, true] {
        for book in [torrents, downloads] {
            for key in &book.pending {
                if book.live.contains(key) == live {
                    receipts.push(json!({"key":key,"live":live}));
                }
            }
        }
    }
    for book in [torrents, downloads] {
        for (id, key) in &book.waiting {
            staged.push(json!({"id":id,"key":key}));
        }
    }
    Pending {
        ready: true,
        busy: busy || !staged.is_empty(),
        receipts,
        staged,
        settled: Settled(torrents, downloads),
    }
}

pub(crate) fn pending(torrents: &Outbox, downloads: &Outbox, busy: bool) -> serde_json::Value {
    if torrents.unavailable || downloads.unavailable {
        return not_ready();
    }
    serde_json::to_value(projection(torrents, downloads, busy)).unwrap_or_else(|_| not_ready())
}

#[cfg(any(test, feature = "jni-bridge"))]
pub(crate) fn pending_json(torrents: &Outbox, downloads: &Outbox, busy: bool) -> String {
    #[derive(Serialize)]
    struct Envelope<'a> {
        ok: bool,
        #[serde(flatten)]
        payload: Pending<'a>,
    }
    if torrents.unavailable || downloads.unavailable {
        return crate::error::ok_envelope(&not_ready());
    }
    serde_json::to_string(&Envelope { ok: true, payload: projection(torrents, downloads, busy) })
        .unwrap_or_else(|_| crate::error::ok_envelope(&not_ready()))
}

#[cfg(test)]
mod tests;
