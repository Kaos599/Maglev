//! Maglev-side torrent metadata, persisted as `sessionDir/maglev_meta.json`.
//!
//! librqbit persists torrents, fastresume bitfields and its own paused flag. This file adds what
//! librqbit does not know: who paused a torrent, queue membership, `added_at`, seeding time,
//! cumulative upload, pending magnet links, the active governance blocks and the last applied config.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::config::NativeConfig;
use crate::priority::FilePriorityEntry;
use crate::timing::Timing;
use crate::types::ErrorInfo;

pub const META_FILE: &str = "maglev_meta.json";

/// The end of the name of a note about a removal the file doesn't have yet (`MetaStore::settle_removed`). librqbit's own
/// notes, in the same folder, end in `.removed`.
const DROPPED_SUFFIX: &str = ".dropped";

/// A magnet link that is still looking for its metadata. Survives a restart.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PendingAdd {
    pub source: String,
    pub name: Option<String>,
    pub only_files: Option<Vec<u32>>,
    pub output_folder: Option<String>,
    pub sequential: bool,
    /// Per-file choices to apply once the metadata arrives.
    #[serde(default)]
    pub file_priorities: Option<Vec<FilePriorityEntry>>,
    /// Set when the lookup failed. Cleared on the next start.
    #[serde(default)]
    pub error: Option<ErrorInfo>,
    /// Override sort-by-type captured when the magnet was added.
    #[serde(default)]
    pub sort: Option<bool>,
    /// Optional category id or cleaned folder name captured when the magnet was added.
    #[serde(default)]
    pub category: Option<String>,
    /// The type folder names as they were when the magnet was added, so a rename while the lookup
    /// runs does not change where it lands. Absent in records from before this existed.
    #[serde(default)]
    pub sort_folders: Option<crate::config::SortByTypeFolders>,
    /// `output_folder` is the torrent's own folder, used as it is, not a parent that gets a `<name>`
    /// subfolder. Set for a torrent held for the user's folder choice, and once the user picked a folder.
    #[serde(default)]
    pub folder_exact: bool,
    /// Leave missing nonempty files absent while a staged import waits for magnet metadata.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub keep_missing_files: bool,
    /// Sum of the file lengths, known once the metadata is: a held torrent shows its size.
    #[serde(default)]
    pub total_bytes: u64,
    /// After a take-over: the files still another app's, because nothing in them matched. They are kept out of the
    /// torrent and asked about (`files_mismatch`) instead of being opened.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub foreign_left: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(default)]
pub struct TorrentMeta {
    /// Snapshot only while waiting for metadata or a folder decision.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pending_trackers: Vec<String>,
    /// Opaque per-addition identity for backup; missing when randomness or persistence is unavailable.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_instance_id: Option<String>,
    /// Only a row added by this live engine can authorize a restored torrent action.
    #[serde(skip)]
    pub backup_actions_armed: bool,
    pub transfer_instance: Option<String>,
    /// No sharing, export or backup. Set for an unclassified result only until its metadata is known. Once it is, true
    /// means the torrent may use only its own tracker, and a recheck, a move or a folder choice carries that on.
    pub private_discovery: bool,
    /// A saved ticket tells the next startup to expose this row stopped.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_ticket: Option<String>,
    /// Process-local Pause all count for the committed ticket.
    #[serde(skip)]
    pub host_pause_epoch: Option<u64>,
    /// A receipt exists only after the native add or Restore has committed.
    #[serde(skip)]
    pub host_add_result: Option<Box<crate::engine::AddResult>>,
    pub added_at: i64,
    pub paused_by: Option<String>,
    pub queued: bool,
    /// Wall-clock milliseconds spent in SEEDING.
    pub seeding_ms: u64,
    pub uploaded_base: u64,
    pub last_uploaded_seen: u64,
    /// Highest verified byte count seen; used to tell "never started" from "files were deleted".
    pub max_progress_bytes: u64,
    pub limits_waived: bool,
    /// "Stop when done" for this torrent alone: `Some(true)` stops it once finished, `Some(false)` lets it share
    /// whatever Settings say, `None` follows Settings.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_when_done: Option<bool>,
    /// `limits_waived` was given so missing files could download (Recheck, Use same folder), not by Resume: it ends
    /// when the torrent is finished again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub waiver_until_finished: bool,
    /// "Resume anyway": the exemptable rule tags do not pause this torrent.
    pub allowed_anyway: bool,
    /// The exemption was granted while the torrent was already complete (seeding), so finishing does not clear it.
    pub allowed_anyway_seeding: bool,
    pub sequential: bool,
    pub last_error: Option<ErrorInfo>,
    /// A deferred session retry failed. Startup makes its own assessment of the files.
    #[serde(skip)]
    pub restore_error: Option<ErrorInfo>,
    pub pending: Option<PendingAdd>,
    /// Health tag: `files_missing`, `files_foreign`, `files_mismatch`, `files_changed`, `storage_full`,
    /// `storage_unavailable` or `no_peers`. While set the planner keeps the torrent paused.
    pub health: Option<String>,
    /// With `storage_unavailable`: not a missing card, but Android refusing new files in the folder until the person
    /// allows access to all files.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub access_off: bool,
    /// The included files that were there when `storage_unavailable` began, by size and time. Kept until the torrent goes
    /// on, across restarts: a file that has turned up or changed by then is asked about before anything is written.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_files: Option<std::collections::BTreeMap<u32, crate::file_health::FileStamp>>,
    /// The torrent's name, for its row while Android refuses its files and it can't be loaded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_name: Option<String>,
    /// The `ws` web seeds of the magnet that `pending` came from, while it waits as a saved `.torrent`, which has none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub web_seeds: Vec<String>,
    /// Files whose verified data was found gone when the engine started (deleted while it was closed).
    /// librqbit's own count for them is lost once it checks the torrent again, so this keeps them
    /// missing until the user chooses. Only read while `health` is `files_missing`.
    pub lost_files: Vec<u32>,
    /// Files counted as gone while `files_missing` holds the torrent, by every path that finds them (the file scan,
    /// Resume, the planner's start, engine start). Only the card's count ("2 files missing") reads it, so
    /// `lost_files` keeps its one job. Each file scan sets it to the files it found gone, keeping a counted file only
    /// when it couldn't look at it this time, so a file put back leaves the count. It goes with the tag, on the user's
    /// answer or a finished recheck.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing: Vec<u32>,
    /// The folder a "Pick a folder" answer left the torrent's old files in. Shown on the torrent page
    /// while that folder exists.
    pub old_folder: Option<String>,
    /// Why a `files_foreign` hold waits: `longer` when a file of the same name in the folder is bigger than the
    /// torrent's file, None for an earlier install's files. Only read while `health` is `files_foreign`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hold_reason: Option<String>,
    /// Counts of what the folder held when the torrent was held for another app's files. Only read while
    /// `health` is `files_foreign`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub existing: Option<crate::types::ExistingFiles>,
    /// Indices of the files that were already Maglev's own in the folder when the torrent was added. librqbit's
    /// check hasn't ended while this isn't empty, and the planner leaves the torrent alone until it has: only
    /// then is it known which of them match (`files_mismatch`) before anything is written.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gate: Vec<u32>,
    /// What the check found of the files in `gate`: how many are whole, out of the files the torrent downloads.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ready: Option<crate::types::ReadyFiles>,
    /// Files that were there and match no piece. Only read while `health` is `files_mismatch`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mismatch: Vec<u32>,
    /// Wall-clock milliseconds when a magnet started looking for its metadata.
    /// Set when the magnet is added, cleared when the metadata arrives.
    pub resolving_since_ms: Option<i64>,
    /// Active time, finish time and the network split. Missing in files from before 0.26.
    pub timing: Timing,
    /// Wall-clock milliseconds since a torrent with metadata, 0 bytes and no connected peer began
    /// waiting for peers. Cleared as soon as a peer connects or a byte arrives.
    /// Never saved: each process start gets a fresh window, so time the app was not running never counts
    /// (a fast-resumed torrent can go live without a check that would reset it).
    #[serde(skip)]
    pub stalled_since_ms: Option<i64>,
    /// Bumped on every user pause/resume so an in-flight scheduler tick never overwrites a newer user action.
    /// Not persisted: a tick never outlives the engine, so a count from before a restart is never compared.
    #[serde(skip)]
    pub user_gen: u64,
    /// Type folder segment chosen for this torrent, or None when unsorted.
    #[serde(default)]
    pub sorted_into: Option<String>,
    /// True when Maglev fell back to the root download folder because the type folder wasn't writable.
    #[serde(default)]
    pub sort_fallback: bool,
    /// The Stats tag the app gave with the add. Absent for torrents added before it existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stats: Option<crate::types::StatsTag>,
    /// Whether any of the torrent's files was already on disk when it was added, looked up before librqbit opened
    /// any. None until that look-up ran (a magnet still reading its metadata, a torrent from before it existed).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub files_were_there: Option<bool>,
    /// Another app's files being taken over (Continue): not empty from the start of the run until it ends, so a run
    /// Android cut short is started again once the engine is up.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub takeover: Vec<u32>,
    /// Why the last take-over stopped, for the "Can't use these files" sheet. Cleared by the next one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub takeover_failed: Option<crate::takeover::TakeoverFailed>,
    /// Names Maglev's copies were saved under when a file came back at their own name during a take-over, so the
    /// question about that file can say where Maglev's copy is.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub kept_aside: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct MetaFile {
    pub version: u32,
    pub torrents: BTreeMap<String, TorrentMeta>,
    /// Governance reasons that currently block transfers.
    pub blocked: Vec<String>,
    pub config: Option<NativeConfig>,
}

/// Do not guess an identity if the operating system cannot supply one.
pub(crate) fn backup_instance_id() -> Option<String> {
    crate::transfer_instance::new()
}

pub struct MetaSnapshot {
    path: PathBuf,
    data: MetaFile,
    generation: u64,
    removed_len: usize,
    revoked_len: usize,
}

impl MetaSnapshot {
    /// Serializes and flushes the snapshotted metadata to disk off the store mutex.
    pub fn write(&self) -> std::io::Result<()> {
        let bytes = serde_json::to_vec(&self.data).map_err(std::io::Error::other)?;
        stage_atomic(&self.path, &bytes)?.commit()
    }
}

pub struct MetaStore {
    pub(crate) news: std::sync::Arc<crate::news::Torrents>,
    path: PathBuf,
    pub data: MetaFile,
    /// False when the file was there and couldn't be read: an id missing from `data` then says nothing about its torrent.
    pub(crate) was_read: bool,
    dirty: bool,
    /// Monotonic mutation counter so an off-lock save only clears `dirty` when no newer write landed meanwhile.
    generation: u64,
    /// The id and `added_at` of every row removed since the last save that landed.
    removed: Vec<(String, i64)>,
    revoked_instances: Vec<PathBuf>,
}

impl MetaStore {
    /// Loads the file. A missing or unreadable file gives an empty store, never an error:
    /// librqbit's own persistence still restores the torrents.
    pub fn load(session_dir: &Path) -> Self {
        let path = session_dir.join(META_FILE);
        let loaded = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<MetaFile>(&bytes).ok(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(MetaFile::default()),
            Err(_) => None,
        };
        let was_read = loaded.is_some();
        let news = crate::news::Torrents::open(session_dir, was_read);
        let data = loaded.unwrap_or_default();
        let mut store = Self {
            news,
            path,
            data,
            was_read,
            dirty: false,
            generation: 0,
            removed: Vec::new(),
            revoked_instances: Vec::new(),
        };
        if was_read {
            store.drop_removed();
            store.drop_revoked_instances();
            let missing: Vec<String> = store.data.torrents.iter_mut().filter_map(|(id, row)| {
                if row.backup_instance_id.is_some() { return None; }
                row.backup_instance_id = backup_instance_id();
                row.backup_instance_id.as_ref().map(|_| id.clone())
            }).collect();
            if !missing.is_empty() {
                store.mark_dirty();
                if store.save().is_err() {
                    for id in missing {
                        if let Some(row) = store.data.torrents.get_mut(&id) { row.backup_instance_id = None; }
                    }
                    store.mark_dirty();
                }
            }
        }
        store
    }

    /// Leaves out the rows a note names. A note that names no row is left from before a save that landed, or is about a
    /// torrent that was added again since, which has another `added_at`.
    fn drop_removed(&mut self) {
        let Some(Ok(entries)) = self.path.parent().map(std::fs::read_dir) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some((id, at)) = name.strip_suffix(DROPPED_SUFFIX).and_then(|n| n.rsplit_once('.')) else { continue };
            let Ok(at) = at.parse::<i64>() else { continue };
            if self.get(id).is_some_and(|m| m.added_at == at) {
                self.remove(id);
            } else {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    /// A removal must hold when Android closes Maglev before the next save, also on a full phone: with the old file still
    /// there a magnet would start looking for its torrent again. So each removal the file doesn't have gets an empty file
    /// that names the row, which needs no room for bytes, and a save that lands deletes those.
    fn settle_save(&mut self, removed_len: usize, revoked_len: usize, generation: u64, saved: bool) {
        let removed_count = removed_len.min(self.removed.len());
        for (id, at) in &self.removed[..removed_count] {
            let note = self.path.with_file_name(format!("{id}.{at}{DROPPED_SUFFIX}"));
            let is_back = self.data.torrents.get(id).is_some_and(|m| m.added_at == *at);
            if saved || is_back {
                let _ = std::fs::remove_file(note);
            } else if let Err(e) = std::fs::File::create(note) {
                tracing::warn!("could not note a removed torrent: {e}");
            }
        }
        if saved {
            self.removed.drain(..removed_count);
            let revoked_count = revoked_len.min(self.revoked_instances.len());
            for note in self.revoked_instances.drain(..revoked_count) {
                let _ = std::fs::remove_file(note);
            }
            if self.generation == generation {
                self.dirty = false;
            }
        }
    }

    /// True when any visible row still lacks a transfer or backup identity.
    pub fn needs_instances(&self, ids: &[String]) -> bool {
        ids.iter().any(|id| {
            self.get(id).is_some_and(|row| {
                row.transfer_instance.is_none() || row.backup_instance_id.is_none()
            })
        })
    }

    /// Assign identities to the currently visible rows in one durable write.
    pub fn assign_instances(&mut self, ids: impl IntoIterator<Item = String>) {
        let mut assigned = Vec::new();
        for id in ids {
            let Some(row) = self.get_mut(&id) else { continue };
            let transfer = row.transfer_instance.is_none();
            let backup = row.backup_instance_id.is_none();
            if transfer { row.transfer_instance = crate::transfer_instance::new(); }
            if backup { row.backup_instance_id = backup_instance_id(); }
            if (transfer && row.transfer_instance.is_some()) || (backup && row.backup_instance_id.is_some()) {
                assigned.push((id, transfer, backup));
            }
        }
        if assigned.is_empty() || self.save().is_ok() {
            return;
        }
        for (id, transfer, backup) in assigned {
            if let Some(row) = self.get_mut(&id) {
                if transfer { row.transfer_instance = None; }
                if backup { row.backup_instance_id = None; }
            }
        }
    }

    /// A marker prevents an old token from returning after a crash between
    /// session deletion and metadata save. Empty markers also work on full storage.
    fn drop_revoked_instances(&mut self) {
        let Some(Ok(entries)) = self.path.parent().map(std::fs::read_dir) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some((id, token)) = name.to_str().and_then(|name| {
                name.strip_suffix(".instance-revoked")?.rsplit_once('.')
            }) else { continue };
            if let Some(meta) = self.get_mut(id) {
                if meta.transfer_instance.as_deref() == Some(token) {
                    meta.transfer_instance = None;
                    self.mark_dirty();
                }
            }
            self.revoked_instances.push(entry.path());
        }
    }

    /// Keep the live token until the session commits. A concurrent metadata
    /// save must leave this marker alone while the session write is pending.
    pub fn stage_revocation(&self, id: &str) -> Result<Option<PathBuf>, crate::EngineError> {
        let Some(token) = self.get(id).and_then(|meta| meta.transfer_instance.as_deref()) else {
            return Ok(None);
        };
        if token.len() != 32 || !token.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(crate::transfer_instance::not_saved());
        }
        let note = self.path.with_file_name(format!("{id}.{token}.instance-revoked"));
        let file = std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(&note)
            .map_err(|_| crate::transfer_instance::not_saved())?;
        file.sync_all()
            .and_then(|()| {
                let dir = std::fs::File::open(self.path.parent().expect("metadata file has a directory"))?;
                ask_sync(|| dir.sync_all()).map(|_| ())
            })
            .map_err(|_| {
                // Deletion never started. An orphan would invalidate Undo on restart.
                let _ = std::fs::remove_file(&note);
                crate::transfer_instance::not_saved()
            })?;
        Ok(Some(note))
    }

    /// Retire the marker only after a checkpoint without the removed row.
    pub fn remove_revoked(&mut self, id: &str, note: Option<PathBuf>) -> Option<TorrentMeta> {
        self.revoked_instances.extend(note);
        self.remove(id)
    }

    pub fn mark_dirty(&mut self) {
        self.dirty = true;
        self.generation = self.generation.wrapping_add(1);
    }

    pub fn is_dirty(&self) -> bool {
        self.dirty
    }

    pub fn get(&self, id: &str) -> Option<&TorrentMeta> {
        self.data.torrents.get(id)
    }

    /// Mutable access that does not mark the store dirty; call `mark_dirty` after a real change.
    pub fn get_mut(&mut self, id: &str) -> Option<&mut TorrentMeta> {
        self.data.torrents.get_mut(id)
    }

    /// Applies `f` to an entry and marks the store dirty.
    pub fn update<R>(&mut self, id: &str, f: impl FnOnce(&mut TorrentMeta) -> R) -> Option<R> {
        let r = self.data.torrents.get_mut(id).map(f);
        if r.is_some() {
            self.mark_dirty();
        }
        r
    }

    pub fn insert(&mut self, id: &str, mut meta: TorrentMeta) {
        // Fresh adds save their receipt before returning. Rediscovered rows wait for assign_instances.
        if meta.backup_actions_armed && meta.backup_instance_id.is_none() {
            meta.backup_instance_id = backup_instance_id();
        }
        self.mark_dirty();
        self.news.register(id, meta.timing.finished_at > 0);
        self.data.torrents.insert(id.to_string(), meta);
    }

    pub fn remove(&mut self, id: &str) -> Option<TorrentMeta> {
        self.mark_dirty();
        self.news.remove(id);
        let row = self.data.torrents.remove(id);
        if let Some(m) = &row {
            self.removed.push((id.to_string(), m.added_at));
        }
        row
    }

    pub fn contains(&self, id: &str) -> bool {
        self.data.torrents.contains_key(id)
    }

    /// Clones the store's current state and bookkeeping watermarks so disk I/O can run off the mutex.
    pub fn snapshot(&self) -> MetaSnapshot {
        MetaSnapshot {
            path: self.path.clone(),
            data: self.data.clone(),
            generation: self.generation,
            removed_len: self.removed.len(),
            revoked_len: self.revoked_instances.len(),
        }
    }

    /// Applies post-save bookkeeping for a previously taken snapshot. Callers must serialize saves
    /// so no other save drains `removed` or `revoked_instances` while this snapshot is in flight.
    pub fn finish_save(&mut self, snapshot: &MetaSnapshot, saved: bool) {
        self.settle_save(snapshot.removed_len, snapshot.revoked_len, snapshot.generation, saved);
    }

    /// Atomic write: temp file, flush to disk, rename over the real file.
    pub fn save(&mut self) -> std::io::Result<()> {
        let bytes = serde_json::to_vec(&self.data).map_err(std::io::Error::other)?;
        let saved = write_atomic(&self.path, &bytes);
        self.settle_save(self.removed.len(), self.revoked_instances.len(), self.generation, saved.is_ok());
        saved
    }
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    stage_atomic(path, bytes)?.commit()
}

/// The first half of `write_atomic`: the bytes are in a temp file next to `path` and flushed to the disk, but `path` is
/// untouched until `commit`. The flush is the slow part (it waits for the flash storage), so a caller that must decide
/// under a lock whether the file may still be written stages first, with no lock held, and only renames under it.
/// Dropped without a commit, the temp file is removed.
pub fn stage_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<Staged> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // A name of its own per write: two writers on one temp file truncate each other's bytes before the rename.
    static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}.{n}.tmp", std::process::id()));
    let staged = Staged { tmp: Some(PathBuf::from(tmp)), path: path.to_path_buf() };
    {
        let tmp = staged.tmp.as_deref().unwrap_or(path);
        let mut f = std::fs::File::create(tmp)?;
        f.write_all(bytes)?;
        // Where nothing can be synced, a power cut can leave this file empty. Its reader then takes it as missing.
        ask_sync(|| f.sync_all())?;
    }
    Ok(staged)
}

/// What a sync came to (`ask_sync`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Synced {
    OnStorage,
    /// The file system has no sync, so nothing is known: the bytes may be on storage or not.
    NoSyncHere,
}

/// Runs a sync, and tells a file system that has none from a card that lost bytes. The first answers every time with
/// EINVAL, ENOSYS or EOPNOTSUPP and has dropped nothing. A lost write can give the same code, but it is told only once.
/// So such an answer is asked for again at once: only the same kind again means that nothing can be synced here.
pub fn ask_sync(sync: impl Fn() -> std::io::Result<()>) -> std::io::Result<Synced> {
    let refused = |e: &std::io::Error| matches!(e.raw_os_error(), Some(22 | 38 | 95));
    match sync() {
        Ok(()) => Ok(Synced::OnStorage),
        Err(e) if refused(&e) => match sync() {
            Err(again) if refused(&again) => Ok(Synced::NoSyncHere),
            _ => Err(e),
        },
        Err(e) => Err(e),
    }
}

/// A file written and flushed under a temp name by `stage_atomic`, waiting for its rename.
pub struct Staged {
    tmp: Option<PathBuf>,
    path: PathBuf,
}

impl Staged {
    /// Puts the staged bytes in place. A rename only, so it is quick enough to do under a lock.
    pub fn commit(mut self) -> std::io::Result<()> {
        match self.tmp.take() {
            Some(tmp) => {
                let renamed = std::fs::rename(&tmp, &self.path);
                if renamed.is_err() {
                    let _ = std::fs::remove_file(&tmp);
                }
                renamed
            }
            None => Ok(()),
        }
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        if let Some(tmp) = self.tmp.take() {
            let _ = std::fs::remove_file(tmp);
        }
    }
}

/// The file a temp name of `stage_atomic` (`<file>.<process>.<count>.tmp`) was written for, or None for any other name.
pub fn staged_for(name: &str) -> Option<&str> {
    let rest = name.strip_suffix(".tmp")?;
    let (rest, count) = rest.rsplit_once('.')?;
    let (file, process) = rest.rsplit_once('.')?;
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    (digits(count) && digits(process) && !file.is_empty()).then_some(file)
}

/// A kill between the temp write and the rename of `write_atomic` leaves `maglev*.json.<process>.<count>.tmp` behind
/// (`maglev*.json.tmp` from older builds). Deletes those in `dir` (not below it) once they are older than
/// `min_age`: a younger one may belong to a write still running. Only Maglev's own names are touched. Returns how
/// many went.
pub fn sweep_stale_tmp(dir: &Path, min_age: std::time::Duration) -> usize {
    sweep_old_files(dir, min_age, |name| {
        let file = staged_for(name).or_else(|| name.strip_suffix(".tmp"));
        file.is_some_and(|f| f.starts_with("maglev") && f.ends_with(".json"))
    })
}

/// Deletes the files in `dir` (not below it) whose name `matches` and that are older than `min_age`. Returns how
/// many went.
pub fn sweep_old_files(dir: &Path, min_age: std::time::Duration, matches: impl Fn(&str) -> bool) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    let mut n = 0;
    for e in rd.flatten() {
        let name = e.file_name();
        let Some(name) = name.to_str() else { continue };
        if !matches(name) {
            continue;
        }
        let old = e
            .metadata()
            .ok()
            .filter(|m| m.is_file())
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age >= min_age);
        if old && std::fs::remove_file(e.path()).is_ok() {
            n += 1;
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-meta-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_sync_that_is_refused_once_lost_bytes_and_one_refused_twice_is_not_there() {
        let asked = |answers: [Option<i32>; 2]| {
            let n = std::cell::Cell::new(0);
            ask_sync(|| {
                n.set(n.get() + 1);
                answers[n.get() - 1].map_or(Ok(()), |code| Err(std::io::Error::from_raw_os_error(code)))
            })
            .map_err(|e| e.raw_os_error())
        };
        for code in [22, 38, 95] {
            assert_eq!(asked([Some(code), Some(code)]), Ok(Synced::NoSyncHere));
            assert_eq!(asked([Some(code), None]), Err(Some(code)), "the second answer was believed");
            assert_eq!(asked([Some(code), Some(5)]), Err(Some(code)));
        }
        assert_eq!(asked([Some(5), Some(5)]), Err(Some(5)));
        assert_eq!(asked([None, None]), Ok(Synced::OnStorage));
    }

    #[test]
    fn backup_instance_survives_restart_and_changes_on_same_second_readd() {
        let dir = temp_dir("backup-instance");
        let mut store = MetaStore::load(&dir);
        store.insert("abc", TorrentMeta { added_at: 42, backup_actions_armed: true, ..Default::default() });
        let first = store.get("abc").unwrap().backup_instance_id.clone().expect("identity");
        store.save().unwrap();
        drop(store);
        let mut reopened = MetaStore::load(&dir);
        assert_eq!(reopened.get("abc").unwrap().backup_instance_id.as_deref(), Some(first.as_str()));
        reopened.remove("abc");
        reopened.insert("abc", TorrentMeta { added_at: 42, backup_actions_armed: true, ..Default::default() });
        let second = reopened.get("abc").unwrap().backup_instance_id.clone().expect("identity");
        assert_ne!(first, second);
        reopened.save().unwrap();
        drop(reopened);
        assert_eq!(MetaStore::load(&dir).get("abc").unwrap().backup_instance_id.as_deref(), Some(second.as_str()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_discovered_torrent_withholds_unsaved_identities_and_retries() {
        let dir = temp_dir("backup-discovered");
        let mut store = MetaStore::load(&dir);
        let backup = backup_instance_id().unwrap();
        let transfer = crate::transfer_instance::new().unwrap();
        for (id, a, b) in [
            ("new", None, None),
            ("old", Some(backup.clone()), None),
            ("partial", None, Some(transfer.clone())),
        ] {
            store.insert(id, TorrentMeta { backup_instance_id: a, transfer_instance: b, ..Default::default() });
        }
        let ids = || ["new", "old", "partial", "new"].map(String::from);
        std::fs::create_dir(&store.path).unwrap();
        store.assign_instances(ids());
        for id in ids() {
            let row = store.get(&id).unwrap();
            assert_eq!(row.backup_instance_id.as_ref(), (id == "old").then_some(&backup));
            assert_eq!(row.transfer_instance.as_ref(), (id == "partial").then_some(&transfer));
        }
        std::fs::remove_dir(&store.path).unwrap();
        store.assign_instances(ids());
        let cold = MetaStore::load(&dir);
        for id in ids() {
            let row = store.get(&id).unwrap();
            assert!(row.backup_instance_id.is_some() && row.transfer_instance.is_some());
            assert_eq!(cold.get(&id), Some(row));
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn legacy_torrent_identity_is_saved_before_it_is_exposed() {
        let dir = temp_dir("backup-legacy");
        std::fs::write(dir.join(META_FILE), br#"{"torrents":{"abc":{"added_at":42},"gone":{"added_at":7}}}"#).unwrap();
        let note = dir.join("gone.7.dropped");
        std::fs::write(&note, b"").unwrap();
        let loaded = MetaStore::load(&dir);
        assert!(!loaded.contains("gone"));
        assert!(!note.exists(), "the identity migration saved the removal");
        let identity = loaded.get("abc").unwrap().backup_instance_id.clone().expect("identity");
        assert_eq!(loaded.get("abc").unwrap().added_at, 42);
        drop(loaded);
        let cold = MetaStore::load(&dir);
        assert!(!cold.contains("gone"));
        assert_eq!(cold.get("abc").unwrap().backup_instance_id.as_deref(), Some(identity.as_str()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn round_trips_through_disk() {
        let dir = temp_dir("rt");
        let mut s = MetaStore::load(&dir);
        assert!(s.data.torrents.is_empty());
        s.insert(
            "abc",
            TorrentMeta {
                added_at: 42,
                paused_by: Some("fgs_timeout".into()),
                queued: true,
                ..Default::default()
            },
        );
        s.data.blocked = vec!["wifi_only".into()];
        let mut cfg = NativeConfig::default();
        cfg.listen_port = 7000;
        s.data.config = Some(cfg);
        s.save().unwrap();
        assert!(!s.is_dirty());
        assert!(!dir.join("maglev_meta.json.tmp").exists());

        let s2 = MetaStore::load(&dir);
        let m = s2.get("abc").unwrap();
        assert_eq!(m.added_at, 42);
        assert_eq!(m.paused_by.as_deref(), Some("fgs_timeout"));
        assert!(m.queued);
        assert_eq!(s2.data.blocked, vec!["wifi_only".to_string()]);
        assert_eq!(s2.data.config.as_ref().unwrap().listen_port, 7000);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_file_gives_empty_store() {
        let dir = temp_dir("bad");
        std::fs::write(dir.join(META_FILE), b"{not json").unwrap();
        let s = MetaStore::load(&dir);
        assert!(s.data.torrents.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_fields_default() {
        let dir = temp_dir("old");
        std::fs::write(
            dir.join(META_FILE),
            br#"{"torrents":{"x":{"added_at":5}}}"#,
        )
        .unwrap();
        let s = MetaStore::load(&dir);
        let m = s.get("x").unwrap();
        assert_eq!(m.added_at, 5);
        assert!(m.paused_by.is_none() && !m.queued);
        // Files written before health existed load with no health and no resolve clock.
        assert!(m.health.is_none() && m.resolving_since_ms.is_none() && m.stalled_since_ms.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn timing_round_trips_and_old_files_have_none() {
        let dir = temp_dir("timing");
        let mut s = MetaStore::load(&dir);
        let mut t = Timing::new();
        t.active_ms = 61_000;
        t.session_bytes = 10;
        t.bytes_mobile = 10;
        s.insert("abc", TorrentMeta { timing: t.clone(), ..Default::default() });
        s.insert("old", TorrentMeta { added_at: 1, ..Default::default() });
        let tag = crate::types::StatsTag { via: Some("share".into()), ..Default::default() };
        s.update("abc", |m| m.stats = Some(tag.clone()));
        s.save().unwrap();
        let s2 = MetaStore::load(&dir);
        // The Stats tag is kept with the torrent; a record from before it has none.
        assert_eq!(s2.get("abc").unwrap().stats, Some(tag));
        assert_eq!(s2.get("old").unwrap().stats, None);
        assert_eq!(s2.get("abc").unwrap().timing, t);
        assert_eq!(s2.get("old").unwrap().timing, Timing::default());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn health_and_resolve_clock_round_trip() {
        let dir = temp_dir("health");
        let mut s = MetaStore::load(&dir);
        s.insert(
            "abc",
            TorrentMeta {
                health: Some("files_missing".into()),
                resolving_since_ms: Some(1_700_000_000_000),
                stalled_since_ms: Some(1_700_000_005_000),
                ..Default::default()
            },
        );
        s.save().unwrap();
        let s2 = MetaStore::load(&dir);
        let m = s2.get("abc").unwrap();
        assert_eq!(m.health.as_deref(), Some("files_missing"));
        assert!(m.lost_files.is_empty() && m.old_folder.is_none());
        assert_eq!(m.resolving_since_ms, Some(1_700_000_000_000));
        // The stall clock is not saved: a reload starts a fresh window.
        assert_eq!(m.stalled_since_ms, None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_staged_write_reaches_its_path_only_on_commit_and_leaves_no_temp_file() {
        let dir = temp_dir("staged");
        let path = dir.join("a.bin.maglev-dl.json");
        std::fs::write(&path, b"old").unwrap();
        // Dropped without a commit: the file keeps its bytes and the temp file goes.
        drop(stage_atomic(&path, b"stale").unwrap());
        assert_eq!(std::fs::read(&path).unwrap(), b"old");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        stage_atomic(&path, b"new").unwrap().commit().unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sweep_stale_tmp_removes_only_old_maglev_temp_files() {
        let dir = temp_dir("sweep-tmp");
        for n in [
            "maglev_meta.json.tmp",
            "maglev-limits.json.tmp",
            "maglev_meta.json.812.3.tmp",
            "maglev_meta.json",
            "other.json.tmp",
            "other.json.812.3.tmp",
        ] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        // Nothing is a day old yet: a write may still be running.
        assert_eq!(sweep_stale_tmp(&dir, std::time::Duration::from_secs(86_400)), 0);
        assert_eq!(sweep_stale_tmp(&dir, std::time::Duration::ZERO), 3);
        assert!(dir.join("other.json.812.3.tmp").exists());
        assert!(dir.join("maglev_meta.json").exists());
        assert!(dir.join("other.json.tmp").exists());
        assert!(!dir.join("maglev_meta.json.tmp").exists());
    }

    #[test]
    fn snapshot_save_keeps_dirty_and_newer_markers_on_concurrent_mutation() {
        let dir = temp_dir("snapshot-concurrent");
        let mut store = MetaStore::load(&dir);
        let tok_a = crate::transfer_instance::new().unwrap();
        let tok_b = crate::transfer_instance::new().unwrap();
        store.insert("a", TorrentMeta { added_at: 10, transfer_instance: Some(tok_a), ..Default::default() });
        store.insert("b", TorrentMeta { added_at: 20, transfer_instance: Some(tok_b), ..Default::default() });
        store.save().unwrap();
        assert!(!store.is_dirty());

        let rev_a = store.stage_revocation("a").unwrap().expect("revocation note for a");
        store.remove_revoked("a", Some(rev_a.clone()));
        assert!(rev_a.exists());

        let snap = store.snapshot();

        // Simulate concurrent mutations while `snap.write()` runs off-lock.
        store.insert("c", TorrentMeta { added_at: 30, ..Default::default() });
        let rev_b = store.stage_revocation("b").unwrap().expect("revocation note for b");
        store.remove_revoked("b", Some(rev_b.clone()));
        assert!(rev_b.exists());

        snap.write().unwrap();
        store.finish_save(&snap, true);

        // Concurrent mutations keep dirty set and preserve newer removal and revocation markers.
        assert!(store.is_dirty(), "dirty must stay true when generation advanced during save");
        assert!(!rev_a.exists(), "snapshotted revocation marker must be retired");
        assert!(rev_b.exists(), "newer revocation marker must stay until a later save lands");
        assert_eq!(store.removed, vec![("b".to_string(), 20)]);

        // A second save with no intervening mutations settles remaining markers and clears dirty.
        let snap2 = store.snapshot();
        snap2.write().unwrap();
        store.finish_save(&snap2, true);
        assert!(!store.is_dirty());
        assert!(!rev_b.exists());
        assert!(store.removed.is_empty());

        let reloaded = MetaStore::load(&dir);
        assert!(!reloaded.contains("a"));
        assert!(!reloaded.contains("b"));
        assert!(reloaded.contains("c"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn snapshot_save_failure_notes_removed_and_keeps_dirty() {
        let dir = temp_dir("snapshot-fail");
        let mut store = MetaStore::load(&dir);
        store.insert("a", TorrentMeta { added_at: 11, ..Default::default() });
        store.insert("b", TorrentMeta { added_at: 22, ..Default::default() });
        store.save().unwrap();

        store.remove("a");
        let snap = store.snapshot();
        store.remove("b");

        store.finish_save(&snap, false);
        assert!(store.is_dirty());
        assert!(dir.join("a.11.dropped").exists());
        assert!(!dir.join("b.22.dropped").exists());

        let snap2 = store.snapshot();
        snap2.write().unwrap();
        store.finish_save(&snap2, true);
        assert!(!store.is_dirty());
        assert!(!dir.join("a.11.dropped").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
