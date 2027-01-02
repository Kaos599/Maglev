//! The job store: every debrid job, one lock, saved before a locked function returns.
//!
//! Each public function that changes a job is one step of the model (`specs/debrid/Debrid.tla`): it takes the store's
//! lock, applies one `machine::Event`, saves `maglev-debrid.json` and releases the lock. A network call is made
//! outside the lock; its answer comes back through one of the `on_*` functions below. A late answer for a job that has
//! moved on is ignored by the machine's phase guards.
//!
//! The poller (`tick`) is the only caller of the service. It never holds the lock across a call, never calls with a
//! key Rust does not hold, and stops calling a service for good after one "bad token" answer (the key is forgotten
//! and the job waits for "Sign in again").
//!
//! Lock order. `inner` is taken after any engine lock is released and before the small leaf locks of this file
//! (`settings`, `confirmed`, `accounts`, `checking`, `service_until`, `busy`, `next_poll`, `last_refresh`, `delayed`) and
//! the key registry; a leaf lock is never held while `inner` is taken. While `inner` is held nothing calls the `Host`
//! (the link downloads or the torrent engine): what a host call needs is copied out, the lock is dropped, the call is
//! made, and the lock is taken again with the job's phase checked anew. The engine, for its part, never calls into
//! this store while it holds `meta` or any other engine lock (`list` builds the debrid part of the snapshot first).
//! Engine → `Host` → engine locks and engine → `inner` therefore never nest the other way round.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde_json::{json, Value};

use super::client::{AddOutcome, BoxFut, Client, Link, Source, Status};
use super::errors::{DebridCode, DebridError};
use super::http::retry_delay;
use super::machine::{starts_with_lookup, Child, Event, Found, Job, JobError, JobFile, Phase, Policy};
use super::tokens::{Token, Tokens};
use super::{store, Cached, Plan, Service, ServiceFile};
use crate::error::{EngineError, ErrorCode};
use crate::http_dl::content_disposition::{sanitize_filename, unique_name};
use crate::source::{parse_source, Source as Parsed};

/// What a link download is doing, as the job needs to know it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChildState {
    Running,
    Finished,
    /// Waiting for a fresh link (`needs_link`).
    NeedsLink,
    /// The server stopped answering for this link (404, 410 or another bad status): only a fresh link helps.
    LinkDead,
    /// A network or stall error the link may survive: retrying the same link is worth one try.
    Retryable,
    /// A problem that no link fixes (the disk, the folder, the file changed). The code says which.
    Broken(&'static str),
    /// The user removed it from Transfers.
    Gone,
}

/// What the job store needs from the engine. The engine implements it over `Downloads` and the torrent session; the
/// tests implement it with a fake.
pub trait Host: Send + Sync {
    /// Start a link download for one file, marked secret. Returns the download's id.
    /// Starts one link download for a job file. A relative directory keeps the same tree on disk and SAF.
    #[allow(clippy::too_many_arguments)]
    fn start_child(&self, url: &str, job_id: &str, file_key: &str, name: &str, folder: &str, subfolder: Option<&str>, service: &str) -> Result<Child, EngineError>;
    fn refresh_child<'a>(
        &'a self, download_id: &'a str, url: &'a str, current: &'a (dyn Fn() -> bool + Sync),
    ) -> BoxFut<'a, Result<(), EngineError>>;
    fn child_state(&self, download_id: &str) -> ChildState;
    /// True while Wi-Fi only or VPN only holds the downloads, so a waiting child can't take a fresh link.
    fn network_blocked(&self) -> bool;
    /// Run a child that stopped on a network or stall error again, on the same link.
    fn retry_child(&self, download_id: &str);
    /// A child that ended on a bad status waits for a fresh link, bytes kept. False when it cannot (not in that state).
    fn expire_child(&self, download_id: &str) -> bool;
    /// A child written by the downloader before the job's receipt was saved can be recovered here.
    fn children_of(&self, job_id: &str) -> Vec<Child>;
    fn child_instances(&self, job_id: &str) -> BTreeMap<String, Option<String>>;
    /// Atomically refuse removal if the child changed or finished.
    fn cancel_unfinished_child(&self, job_id: &str, child: &Child) -> Result<(), EngineError>;
    /// Stop a child without removing it: its bytes stay and the user can resume it from Transfers.
    fn hold_child(&self, download_id: &str);
    /// Unties every download whose job id `keep` rejects, so it is an ordinary link download again ("Paste new link"
    /// works) instead of waiting for a link from a job that no longer exists.
    fn release_children(&self, keep: &dyn Fn(&str) -> bool);
    /// Start the torrent engine on the same source. Returns the torrent's id.
    fn add_torrent(&self, source: &str, folder: &str) -> Result<String, EngineError>;
}

/// Children left for the caller's confirmed keep/delete action or left unconfirmed.
#[derive(Debug, Default, serde::Serialize)]
pub struct ChildCancellation {
    pub finished_children: Vec<String>,
    pub children_unconfirmed: bool,
}

/// "If the service doesn't have it".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotCached {
    Ask,
    Fetch,
    Maglev,
}

impl NotCached {
    pub fn parse(s: &str) -> Option<NotCached> {
        match s {
            "ask" => Some(NotCached::Ask),
            "fetch" => Some(NotCached::Fetch),
            "maglev" => Some(NotCached::Maglev),
            _ => None,
        }
    }
    pub fn as_str(&self) -> &'static str {
        match self {
            NotCached::Ask => "ask",
            NotCached::Fetch => "fetch",
            NotCached::Maglev => "maglev",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settings {
    pub not_cached: NotCached,
    pub remove_done: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { not_cached: NotCached::Ask, remove_done: true }
    }
}

impl Settings {
    fn policy(&self) -> Policy {
        Policy { always_wait: self.not_cached == NotCached::Fetch, remove_done: self.remove_done }
    }
}

/// The options of `addDebridTorrent`.
#[derive(Debug, Clone, Default)]
pub struct AddOptions {
    pub only_files: Option<Vec<String>>,
    pub folder: Option<String>,
    pub approved: bool,
}

#[derive(Default)]
struct Inner {
    jobs: BTreeMap<String, Job>,
    /// Job entries of the file this version could not read, written back unchanged on every save.
    kept: Vec<Value>,
    /// Creates with no answer whose row was removed, until each one's minute is over.
    lost_adds: Vec<store::LostAdd>,
    history_unknown: bool,
}

/// A call to a service may not start for this long after a tick began without any key: Kotlin hands the keys over just
/// after the engine starts, and a job must not be sent to "Sign in again" before they arrive.
const NO_KEY_GRACE_MS: i64 = 20_000;
/// Removal answers that are not a "no": the copy comes off after this many tries, or the job says it stays.
const REMOVE_TRIES: u32 = 5;
/// Pages from something between Maglev and the service before a removal is given up: about two hours of trying.
const REMOVE_PAGE_TRIES: u32 = 24;
/// A job waiting on the service with no progress for this long fails, and a copy Maglev added comes off. A status
/// word Maglev doesn't know, a magnet nobody shares or a finished torrent the service never lists links for would
/// otherwise be polled forever. Two days matches how long the closed-app checks keep going without progress.
const STALL_MS: i64 = 48 * 3600 * 1000;
/// How long a create with no answer gets before its torrent is looked up by hash. The service may still be making the
/// copy, and a lookup that comes too early reads "not there" and leads to a second add.
const LOST_ADD_WAIT_MS: i64 = 60_000;

/// The longest wait between two looks for a torrent the service has but doesn't list yet.
const MAX_QUEUE_WAIT_MS: i64 = 900_000;

/// The wait after the `n`th answer in a row that says the service has the torrent while its list doesn't show it:
/// 1, 2, 4, 8, then 15 minutes. Each round ends in another create, and TorBox takes 60 of them an hour.
fn queue_wait_ms(n: u32) -> i64 {
    (60_000_i64 << n.saturating_sub(1).min(4)).min(MAX_QUEUE_WAIT_MS)
}

/// How long a child that waits for a link is left alone after a refresh, or one more try of the same link.
const LINK_WAIT_MS: i64 = 600_000;
/// The same after a link that could not be used because of this phone's own network.
const LOCAL_LINK_WAIT_MS: i64 = 60_000;
/// The error a Real-Debrid copy the user added waits with: its files are theirs to pick on the service.
const CHOOSE_ON_SERVICE: &str = "DEBRID_CHOOSE_ON_SERVICE";

#[derive(Clone)]
struct InstalledAccount {
    id: String,
    token: Token,
}

pub struct DebridJobs {
    dir: PathBuf,
    default_folder: PathBuf,
    inner: Mutex<Inner>,
    client: Arc<Client>,
    host: Arc<dyn Host>,
    tokens: &'static Tokens,
    settings: Mutex<Settings>,
    /// Services whose first `AUTH_BLOCKED` was shown. A repeat means the network itself is refused.
    confirmed: Mutex<HashSet<Service>>,
    /// A service that said "busy" or did not answer is not called again before this time (ms), by any job.
    service_until: Mutex<HashMap<Service, i64>>,
    /// Jobs a step is working on. A second step for the same job waits for the next tick.
    busy: Mutex<HashSet<String>>,
    /// Credentials admitted by this engine. An older engine never adopts a newer engine's key from the registry.
    accounts: Mutex<HashMap<Service, InstalledAccount>>,
    /// Services whose saved key Kotlin is checking with the service before this engine may use it.
    checking: Mutex<HashSet<Service>>,
    /// The installed or refreshed plan for each service, tied to the key it was read with.
    plans: Mutex<HashMap<Service, (Token, Plan)>>,
    first_tick_ms: AtomicI64,
    next_poll: Mutex<HashMap<String, i64>>,
    last_refresh: Mutex<HashMap<String, i64>>,
    delayed: Mutex<HashMap<String, (Token, String)>>,
    viewed_ms: AtomicI64,
    counter: AtomicU64,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn job_error(e: &DebridError) -> JobError {
    JobError {
        code: e.code.as_str().unwrap_or("DEBRID_UNKNOWN").to_string(),
        message: e.message.clone(),
        http_status: e.http_status,
        service_code: e.service_code.clone(),
    }
}

/// The error a bridge call answers with.
pub fn engine_error(e: &DebridError) -> EngineError {
    let code = match e.code {
        DebridCode::InvalidSource => ErrorCode::InvalidSource,
        c => ErrorCode::Debrid(c),
    };
    let mut out = EngineError::new(code, e.message.clone());
    out.http_status = e.http_status;
    out
}

fn sign_in_error(service: Service) -> EngineError {
    engine_error(&DebridError::new(service, DebridCode::SignIn, None, None))
}

/// A create is on its way and its answer decides what the row may do next.
fn waiting_for_answer(service: Service) -> EngineError {
    EngineError::new(ErrorCode::InvalidState, format!("Waiting for {} to answer. Try again in a minute.", service.display()))
}

/// Check before reducing a magnet to its hash or sending it to a service.
pub(crate) fn check_debrid_source(source: &str) -> Result<(), EngineError> {
    if crate::source::restricted_magnet(source) {
        return Err(EngineError::new(ErrorCode::InvalidSource, "This link can only be downloaded directly."));
    }
    Ok(())
}

/// Bind Debrid-Link admission to the exact bytes that supplied the local preview.
pub(crate) fn torrent_file_digest(bytes: &[u8]) -> String {
    let digest = ring::digest::digest(&ring::digest::SHA256, bytes);
    digest.as_ref().iter().map(|byte| format!("{byte:02x}")).collect()
}

fn changed_torrent_file() -> EngineError {
    EngineError::new(ErrorCode::InvalidSource, "That torrent file changed. Open it again to start a new transfer.")
}

/// Validate local metainfo before its hash or bytes can reach Debrid-Link.
fn debridlink_file(path: &str) -> Result<(String, Vec<u8>), EngineError> {
    const MAX_BYTES: u64 = 10 * 1024 * 1024;
    let bad = || EngineError::new(ErrorCode::InvalidSource, "Open a valid .torrent file and try again.");
    let file = std::fs::File::open(path).map_err(|_| bad())?;
    if !file.metadata().map_err(|_| bad())?.is_file() {
        return Err(bad());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| bad())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(bad());
    }
    let torrent = librqbit::torrent_from_bytes(&bytes).map_err(|_| bad())?;
    if torrent.info.data.private {
        return Err(EngineError::new(ErrorCode::InvalidSource, "This torrent can only be downloaded directly."));
    }
    torrent.info.data.validate().map_err(|_| bad())?;
    Ok((torrent.info_hash.as_string(), bytes))
}

/// One folder or file name that any file system takes: no separators, no control characters, none of the characters
/// Android's shared storage refuses, and at most 255 bytes.
fn clean_segment(s: &str) -> String {
    let mut out: String = s
        .trim_start()
        .chars()
        .map(|c| if c.is_control() || matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*' | '\\' | '/') { '_' } else { c })
        .collect();
    while out.len() > 255 {
        out.pop();
    }
    let trimmed = out.trim_end_matches(['.', ' ']);
    if trimmed.is_empty() { "_".into() } else { trimmed.to_string() }
}

/// File path segments safe to use as folders: no `..`, no empty parts, no leading slash.
fn safe_segments(path: &str) -> Vec<String> {
    path.split(['/', '\\']).filter(|s| !s.is_empty() && *s != "." && *s != "..").map(clean_segment).collect()
}

/// Prefer a common folder already present in every path. Otherwise root the whole
/// batch at its name, including entries like Extras/trailer alongside a flat episode.
fn batch_root(job: &Job) -> Option<String> {
    if let Some(root) = &job.batch_root {
        // A restored field must obey the same single-component rules as a provider name.
        return Some(clean_segment(root));
    }
    if job.files.len() < 2 {
        return None;
    }
    let mut roots = job.files.iter().map(|f| {
        let parts = safe_segments(&f.path);
        (parts.len() > 1).then(|| parts[0].clone())
    });
    if let Some(Some(first)) = roots.next() {
        if roots.all(|part| part.as_deref() == Some(&first)) {
            return Some(first);
        }
    }
    Some(clean_segment(if job.name.trim().is_empty() { "Torrent" } else { &job.name }))
}

fn child_folder(job: &Job, path: &str) -> PathBuf {
    let parts = safe_segments(path);
    let mut folder = PathBuf::from(&job.folder);
    if let Some(root) = batch_root(job) {
        if parts.len() < 2 || parts[0] != root {
            folder.push(root);
        }
    }
    folder.extend(parts.iter().take(parts.len().saturating_sub(1)));
    folder
}

/// The file name each entry of `job.files` is saved under, in the same order. Shared storage ignores case, so a second
/// name that differs only by case gets a free one ("clip (1).mkv"), the same one whatever order the service lists the
/// files in. `None` when two entries land on one place for any other reason, or a file on a folder: that listing can't
/// be saved as it is.
fn local_names(job: &Job) -> Option<Vec<String>> {
    let root = batch_root(job);
    let mut directories = HashSet::new();
    let mut places: Vec<(String, String)> = Vec::with_capacity(job.files.len());
    for f in &job.files {
        let mut parts = safe_segments(&f.path);
        if parts.is_empty() {
            return None;
        }
        if let Some(root) = &root {
            if parts.len() < 2 || parts[0] != *root {
                parts.insert(0, root.clone());
            }
        }
        let leaf = parts.pop()?;
        let mut folder = String::new();
        for part in parts {
            folder.push_str(&part.to_lowercase());
            directories.insert(folder.clone());
            folder.push('/');
        }
        places.push((folder, leaf));
    }
    // Match the HTTP driver's final leaf, including hidden dots, reserved names and byte limits.
    let place = |folder: &str, leaf: &str| format!("{folder}{}", sanitize_filename(leaf).to_lowercase());
    let listed: HashSet<String> = places.iter().map(|(folder, leaf)| place(folder, leaf)).collect();
    if listed.iter().any(|p| directories.contains(p)) {
        return None;
    }
    let mut order: Vec<usize> = (0..places.len()).collect();
    order.sort_by(|a, b| job.files[*a].path.cmp(&job.files[*b].path));
    let mut used: HashMap<String, usize> = HashMap::new();
    let mut names = vec![String::new(); places.len()];
    for i in order {
        let (folder, leaf) = &places[i];
        let name = match used.get(&place(folder, leaf)) {
            None => leaf.clone(),
            Some(&first) => {
                let (one, two) = (&job.files[first].path, &job.files[i].path);
                if one == two || one.to_lowercase() != two.to_lowercase() {
                    return None;
                }
                let free = unique_name(&sanitize_filename(leaf), |n| {
                    let p = place(folder, n);
                    listed.contains(&p) || directories.contains(&p) || used.contains_key(&p)
                });
                // A name already at the length limit has no room for a number.
                if sanitize_filename(&free) != free {
                    return None;
                }
                free
            }
        };
        used.insert(place(folder, &name), i);
        names[i] = name;
    }
    Some(names)
}

/// Do not map two provider keys to one normalized destination.
fn distinct_paths(job: &Job) -> bool {
    local_names(job).is_some()
}

fn local_name(job: &Job, path: &str) -> String {
    let at = job.files.iter().position(|f| f.path == path);
    at.and_then(|i| local_names(job)?.into_iter().nth(i))
        .or_else(|| safe_segments(path).pop())
        .unwrap_or_else(|| "download".to_string())
}

/// A file key must identify exactly one cloud file, including after a restart.
fn duplicate_keys(job: &Job) -> bool {
    let mut keys = HashSet::new();
    job.files.iter().any(|f| !keys.insert(&f.key))
}

/// Only known shared storage paths prove direct delivery. Keep unknown and private destinations.
fn direct_destination(folder: &str) -> bool {
    folder.starts_with("/storage/")
        && !folder.split('/').any(|s| matches!(s, "." | ".." | "Staging" | ".picked"))
        && !folder.contains("/Android/data/")
}

/// Turns the paths the user picked on the add screen (the service's `checkcached` list, or a .torrent's own list) into
/// the file keys of the service's own list. A pick matches a file by its exact path. Assumption, not yet seen on a real
/// account: the two lists may differ only by the torrent's folder in front, so a pick with no exact match takes the one
/// file whose path ends with it (or that it ends with) after a "/".
///
/// `None` when any pick fits no file or more than one (`a.mkv` against `a.mkv` and `extras/a.mkv`): the job then asks
/// the user to choose, because downloading only the picks that matched would silently leave files out.
pub(crate) fn keys_for_picks(files: &[JobFile], picks: &[String]) -> Option<Vec<String>> {
    let tail = |long: &str, short: &str| long.strip_suffix(short).map_or(false, |head| head.ends_with('/'));
    let mut keys: Vec<String> = Vec::new();
    for pick in picks {
        let exact: Vec<&JobFile> = files.iter().filter(|f| &f.path == pick).collect();
        let found = if exact.is_empty() {
            files.iter().filter(|f| tail(&f.path, pick) || tail(pick, &f.path)).collect::<Vec<_>>()
        } else {
            exact
        };
        let [one] = found.as_slice() else { return None };
        // Two different paths can lose their parent folders in the service's listing.
        // Ask again instead of silently shrinking the selection.
        if keys.contains(&one.key) {
            return None;
        }
        keys.push(one.key.clone());
    }
    (!keys.is_empty()).then_some(keys)
}

impl DebridJobs {
    pub fn load(
        dir: &Path,
        default_folder: &Path,
        host: Arc<dyn Host>,
        client: Arc<Client>,
        tokens: &'static Tokens,
        settings: Settings,
        now_secs: i64,
    ) -> Arc<DebridJobs> {
        tokens.begin_engine();
        let pol = settings.policy();
        let mut jobs = BTreeMap::new();
        let (loaded, kept, lost_adds, history_unknown) = store::load_with_status(dir, now_secs);
        for mut j in loaded {
            // Older jobs still have the original listing until the first remote lookup.
            j.batch_root = batch_root(&j);
            // MaglevStarts: a running file lost its link with the process and waits for a fresh one.
            j.apply(Event::Loaded, &pol);
            // GetLink is two saves (the download, then the job). A download the job never wrote down is adopted, so the
            // file is not started a second time.
            if !j.phase.is_over() {
                for child in host.children_of(&j.id) {
                    if !child.file_key.is_empty() && !j.children.iter().any(|c| c.download_id == child.download_id) {
                        j.children.retain(|c| c.file_key != child.file_key);
                        j.children.push(child);
                    }
                }
            }
            jobs.insert(j.id.clone(), j);
        }
        // A job removed with its downloads still in the list (the app died between the two steps, or an older version
        // forgot the job first) leaves them waiting on nothing: they become ordinary link downloads.
        {
            let ids: HashSet<String> = jobs.keys().cloned().collect();
            host.release_children(&|j| ids.contains(j));
        }
        let me = Arc::new(DebridJobs {
            dir: dir.to_path_buf(),
            default_folder: default_folder.to_path_buf(),
            inner: Mutex::new(Inner { jobs, kept, lost_adds, history_unknown }),
            client,
            host,
            tokens,
            settings: Mutex::new(settings),
            confirmed: Mutex::new(HashSet::new()),
            service_until: Mutex::new(HashMap::new()),
            busy: Mutex::new(HashSet::new()),
            accounts: Mutex::new(HashMap::new()),
            checking: Mutex::new(HashSet::new()),
            plans: Mutex::new(HashMap::new()),
            first_tick_ms: AtomicI64::new(0),
            next_poll: Mutex::new(HashMap::new()),
            last_refresh: Mutex::new(HashMap::new()),
            delayed: Mutex::new(HashMap::new()),
            viewed_ms: AtomicI64::new(0),
            counter: AtomicU64::new(0),
        });
        let inner = me.inner.lock();
        if me.try_save(&inner).is_ok() {
            me.sweep_source_files(&inner);
        }
        drop(inner);
        me
    }

    fn source_dir(&self) -> PathBuf {
        self.dir.join("debrid-sources")
    }

    /// Only our spool is swept. Skip recovery cases in which unreadable rows may still reference a file.
    fn sweep_source_files(&self, inner: &Inner) {
        if inner.history_unknown || !inner.kept.is_empty() {
            return;
        }
        let Ok(entries) = std::fs::read_dir(self.source_dir()) else { return };
        let keep: HashSet<&Path> = inner.jobs.values().filter(|j| j.torrent_file_digest.is_some())
            .map(|j| Path::new(&j.source)).collect();
        for entry in entries.flatten() {
            let path = entry.path();
            if !keep.contains(path.as_path()) {
                let _ = std::fs::remove_file(path);
            }
        }
    }

    pub fn set_settings(&self, s: Settings) {
        *self.settings.lock() = s;
    }

    fn policy(&self) -> Policy {
        self.settings.lock().policy()
    }

    fn try_save(&self, inner: &Inner) -> std::io::Result<()> {
        crate::persistence::on_disk(|| {
            let jobs: Vec<&Job> = inner.jobs.values().collect();
            store::save(&self.dir, &jobs, &inner.kept, &inner.lost_adds)
        })
    }

    fn save_locked(&self, inner: &Inner) {
        if let Err(e) = self.try_save(inner) {
            tracing::warn!("could not save the debrid jobs: {e}");
        }
    }

    /// Change one job under the lock and save before returning. A step that changed nothing writes nothing, so the poller
    /// does not rewrite and sync the file every few seconds.
    fn with<R>(&self, id: &str, f: impl FnOnce(&mut Job, &Policy) -> R) -> Option<R> {
        self.with_current(id, None, f)
    }

    /// A reply belongs to the session that requested it, even if the new key has identical text.
    /// Check under the same lock as install_token, before changing the job or any service-wide retry state.
    fn with_current<R>(&self, id: &str, used: Option<&Token>, f: impl FnOnce(&mut Job, &Policy) -> R) -> Option<R> {
        let pol = self.policy();
        let mut inner = self.inner.lock();
        let job = inner.jobs.get_mut(id)?;
        if used.is_some_and(|key| !self.tokens.is_current(job.service, key)) {
            return None;
        }
        let before = job.clone();
        let r = f(job, &pol);
        if job.phase.is_over() && job.finished_at == 0 {
            job.finished_at = now_ms() / 1000;
        }
        // A new phase is progress: the no-progress clock starts again at the poller's next look.
        if job.phase != before.phase {
            job.waiting_since_ms = 0;
        }
        if *job != before {
            self.save_locked(&inner);
        }
        Some(r)
    }

    fn apply(&self, id: &str, ev: Event) -> bool {
        self.with(id, |j, pol| j.apply(ev, pol)).unwrap_or(false)
    }

    /// Commit a session-dependent result without allowing a key change between the check and the event.
    fn apply_current(&self, id: &str, tok: &Token, ev: Event) -> bool {
        self.with_current(id, Some(tok), |j, pol| j.apply(ev, pol)).unwrap_or(false)
    }

    fn get(&self, id: &str) -> Option<Job> {
        self.inner.lock().jobs.get(id).cloned()
    }

    pub(super) fn token(&self, svc: Service) -> Option<Token> {
        self.account(svc).map(|account| account.token)
    }

    fn account(&self, svc: Service) -> Option<InstalledAccount> {
        self.accounts.lock().get(&svc).filter(|account| self.tokens.is_current(svc, &account.token)).cloned()
    }

    fn job_owner(job: &Job) -> Option<&str> {
        let copy_owner = (job.service == Service::Premiumize).then_some(job.premiumize_account.as_deref()).flatten();
        copy_owner.or(job.account_id.as_deref()).filter(|owner| !owner.is_empty())
    }

    /// Bind the job snapshot to its credential under the same lock that installs accounts.
    fn token_for_job(&self, job: &Job) -> Option<Token> {
        let inner = self.inner.lock();
        let live = inner.jobs.get(&job.id)?;
        let owner = Self::job_owner(job)?;
        if live.phase != job.phase || Self::job_owner(live) != Some(owner) {
            return None;
        }
        self.account(job.service).filter(|account| account.id == owner).map(|account| account.token)
    }

    pub fn has_token(&self, svc: Service) -> bool {
        self.token(svc).is_some()
    }

    /// Services whose key a call rejected. Kotlin saves the mark, so a restart does not hand the key back.
    pub fn bad_services(&self) -> Vec<Service> {
        self.tokens.refused_services()
    }

    fn new_id(&self) -> String {
        let n = self.counter.fetch_add(1, Ordering::Relaxed);
        format!("dj_{:x}{:x}", now_ms(), n)
    }

    // ---- YouConnect, YouDisconnect ---------------------------------------------------------------------------

    #[cfg(test)]
    fn set_token(&self, svc: Service, key: &str) {
        let owner = self.accounts.lock().get(&svc).map(|account| account.id.clone()).unwrap_or_else(|| {
            if svc == Service::Premiumize { "101".into() } else { "owner".into() }
        });
        self.install(svc, key, false, &owner, None);
    }

    pub(super) fn forget_account(&self, svc: Service) {
        self.install(svc, "", false, "", None);
    }

    /// Kotlin has a saved key whose account was never recorded beside it and is asking the service about it. Until the
    /// answer there is no key here, which must not read as "signed out": the service's jobs wait where they are.
    /// Installing or forgetting an account ends the wait too.
    pub fn hold_account(&self, svc: Service, held: bool) {
        let _inner = self.inner.lock();
        let held = held && self.token(svc).is_none();
        let mut checking = self.checking.lock();
        if held {
            checking.insert(svc);
        } else {
            checking.remove(&svc);
        }
    }

    pub(super) fn is_checking(&self, svc: Service) -> bool {
        self.checking.lock().contains(&svc)
    }

    /// Why a call that needs the key can't be made now.
    pub(super) fn no_key_error(&self, svc: Service) -> EngineError {
        if self.is_checking(svc) {
            let n = svc.display();
            return EngineError::new(ErrorCode::InvalidState, format!("Maglev is still checking your {n} account. Try again in a moment."));
        }
        sign_in_error(svc)
    }

    pub(super) fn restore_account(&self, svc: Service, key: &str, account_id: &str) -> Result<(), EngineError> {
        if key.trim().is_empty() || account_id.trim().is_empty() || !self.install(svc, key, false, account_id, None) {
            return Err(sign_in_error(svc));
        }
        Ok(())
    }

    pub(super) fn commit_account(
        &self, svc: Service, key: &str, account_id: &str, plan: Plan, save_credential: impl FnOnce() -> bool,
    ) -> Result<(), EngineError> {
        if key.trim().is_empty() || account_id.trim().is_empty() {
            return Err(sign_in_error(svc));
        }
        if !save_credential() {
            return Err(EngineError::internal("Maglev couldn't keep the key safe on this phone"));
        }
        self.install(svc, key, true, account_id, Some(plan));
        Ok(())
    }

    fn install(&self, svc: Service, key: &str, validated: bool, account_id: &str, plan: Option<Plan>) -> bool {
        let key = key.trim();
        let pol = self.policy();
        let mut inner = self.inner.lock();
        if !validated && !key.is_empty() && self.tokens.was_refused(svc, key) {
            return false;
        }
        // Real-Debrid access tokens made from the old sign-in must not outlive it.
        if svc == Service::RealDebrid {
            self.client.rd_forget_except(key);
        }
        if svc == Service::Premiumize {
            self.client.forget_direct();
        }
        self.confirmed.lock().remove(&svc);
        self.checking.lock().remove(&svc);
        if key.is_empty() {
            self.accounts.lock().remove(&svc);
            self.tokens.set(svc, "");
            self.plans.lock().remove(&svc);
            for j in inner.jobs.values_mut().filter(|j| j.service == svc) {
                j.apply(Event::Disconnect, &pol);
                if j.phase.is_over() && j.finished_at == 0 {
                    j.finished_at = now_ms() / 1000;
                }
            }
        } else {
            self.reconcile_job_owners(&mut inner, svc, account_id, &pol);
            {
                let mut plans = self.plans.lock();
                let token = self.tokens.activate(svc, key);
                self.accounts.lock().insert(svc, InstalledAccount { id: account_id.to_string(), token: token.clone() });
                match plan {
                    Some(plan) if plan != Plan::Unknown => {
                        plans.insert(svc, (token, plan));
                    }
                    None if svc != Service::Premiumize && plans.get(&svc).is_some_and(|(k, _)| k.expose() == key) => {}
                    _ => {
                        plans.remove(&svc);
                    }
                }
            }
            for j in inner.jobs.values_mut().filter(|j| j.service == svc && Self::job_owner(j) == Some(account_id)) {
                j.apply(Event::Connected, &pol);
            }
        }
        self.save_locked(&inner);
        true
    }

    // ---- YouAddViaDebrid ------------------------------------------------------------------------------------

    /// Offered only while a key is held. One torrent is one job: the same hash twice answers `DUPLICATE`.
    #[cfg(test)]
    pub fn add(&self, source: &str, svc: Service, opts: AddOptions, now_secs: i64) -> Result<String, EngineError> {
        self.add_checked(source, svc, opts, now_secs, None, |_| false)
    }

    pub(super) fn add_checked(
        &self, source: &str, svc: Service, opts: AddOptions, now_secs: i64,
        expected_torrent_file_digest: Option<&str>, in_maglev: impl FnOnce(&str) -> bool,
    ) -> Result<String, EngineError> {
        check_debrid_source(source)?;
        let source = source.trim();
        let (hash, upload) = match parse_source(source)? {
            Parsed::Magnet(m) => (m.info_hash, None),
            Parsed::File(path) if svc == Service::DebridLink => {
                let (hash, bytes) = debridlink_file(&path)?;
                let digest = torrent_file_digest(&bytes);
                if Some(digest.as_str()) != expected_torrent_file_digest {
                    return Err(changed_torrent_file());
                }
                (hash, Some((bytes, digest)))
            }
            _ => {
                let message = if svc == Service::DebridLink {
                    "Open a magnet or a .torrent file for Debrid-Link.".to_string()
                } else {
                    format!("{} only takes magnet links for now", svc.display())
                };
                return Err(EngineError::new(ErrorCode::Unsupported, message));
            }
        };
        if in_maglev(&hash) {
            return Err(EngineError::duplicate_in_maglev(hash));
        }
        let mut inner = self.inner.lock();
        let account = self.account(svc).ok_or_else(|| self.no_key_error(svc))?;
        if self.no_apps(svc) {
            return Err(engine_error(&DebridError::new(svc, DebridCode::PlanNoApps, None, None)));
        }
        if let Some(existing) = inner.jobs.values().find(|j| j.infohash == hash && !j.phase.is_over()) {
            return Err(EngineError::duplicate(existing.id.clone()));
        }
        let id = self.new_id();
        let mut job = Job::new(id.clone(), svc, source.to_string(), hash, now_secs);
        let staged_path = if let Some((bytes, digest)) = upload {
            let path = self.source_dir().join(format!("{id}.torrent"));
            crate::meta::write_atomic(&path, &bytes)
                .map_err(|_| EngineError::internal("Couldn't save the torrent file"))?;
            job.source = path.to_string_lossy().into_owned();
            job.torrent_file_digest = Some(digest);
            Some(path)
        } else {
            None
        };
        job.approved = opts.approved;
        // The same torrent may have been sent a moment ago by a job that ended before the answer came.
        job.settle_at_ms = inner.jobs.values()
            .filter(|j| j.sent && j.service == svc && j.infohash == job.infohash && Self::job_owner(j) == Some(account.id.as_str()))
            .filter_map(|j| j.settle_at_ms)
            .chain(inner.lost_adds.iter()
                .filter(|l| l.service == svc && l.infohash == job.infohash && l.account_id == account.id)
                .map(|l| l.until_ms))
            .max();
        job.account_id = Some(account.id);
        job.only_files = opts.only_files;
        job.folder = opts
            .folder
            .filter(|f| !f.trim().is_empty())
            .unwrap_or_else(|| self.default_folder.to_string_lossy().into_owned());
        inner.jobs.insert(id.clone(), job);
        if let Some(path) = staged_path {
            if self.try_save(&inner).is_err() {
                inner.jobs.remove(&id);
                let _ = std::fs::remove_file(path);
                return Err(EngineError::internal("Couldn't save the transfer"));
            }
        } else {
            self.save_locked(&inner);
        }
        Ok(id)
    }

    // ---- the user's taps --------------------------------------------------------------------------------------

    fn user_event(&self, id: &str, ev: Event) -> Result<(), EngineError> {
        let me = self.get(id).ok_or_else(EngineError::not_found)?;
        check_debrid_source(&me.source)?;
        // Without a key the job would go to "adding" and wait there for nothing: ask for the sign-in instead.
        if matches!(ev, Event::Approve | Event::TryAgain) && self.token_for_job(&me).is_none() {
            return Err(self.no_key_error(me.service));
        }
        if self.apply(id, ev) {
            Ok(())
        } else {
            Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"))
        }
    }

    pub fn approve(&self, id: &str) -> Result<(), EngineError> {
        self.user_event(id, Event::Approve)
    }

    pub fn retry(&self, id: &str) -> Result<(), EngineError> {
        self.user_event(id, Event::TryAgain)
    }

    /// Internal cancellation uses the original child admissions.
    pub fn cancel(&self, id: &str) -> Result<(), EngineError> {
        self.cancel_as(id, None).map(|_| ())
    }

    /// Validate the currently live children. Child mutation checks the same tokens again.
    pub fn cancel_selected(&self, id: &str, expected: &BTreeMap<String, String>) -> Result<ChildCancellation, EngineError> {
        let tracked = self.inner.lock().jobs.get(id).ok_or_else(EngineError::not_found)?.children.clone();
        let live = self.host.child_instances(id);
        if live.len() != expected.len() || expected.iter().any(|(key, token)| {
            crate::transfer_instance::require(live.get(key).and_then(|token| token.as_deref()), token).is_err()
        }) {
            return Err(crate::transfer_instance::stale());
        }
        self.cancel_as(id, Some((&tracked, expected)))
    }

    fn cancel_as(
        &self, id: &str, selected: Option<(&[Child], &BTreeMap<String, String>)>,
    ) -> Result<ChildCancellation, EngineError> {
        // A child registered before this lock must be in the selection. A child just starting for the cancelled
        // job will see the phase change at registration and retire only its own admission.
        let taken = self.with(id, |job, policy| {
            if selected.is_some_and(|(tracked, _)| job.children != tracked) {
                return Err(crate::transfer_instance::stale());
            }
            if !job.apply(Event::Cancel, policy) {
                return Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"));
            }
            if let Some((_, instances)) = selected {
                for child in &mut job.children {
                    child.transfer_instance = instances.get(&child.download_id).cloned();
                }
            }
            Ok(job.children.clone())
        }).ok_or_else(EngineError::not_found)??;
        let mut retained = HashSet::new();
        let mut outcome = ChildCancellation::default();
        for child in &taken {
            match self.host.cancel_unfinished_child(id, child) {
                Ok(()) => {}
                Err(e) if e.code == ErrorCode::NotFound => {}
                Err(e) if e.code == ErrorCode::Permission => outcome.children_unconfirmed = true,
                Err(e) => {
                    if e.code == ErrorCode::InvalidState {
                        outcome.finished_children.push(child.download_id.clone());
                    } else {
                        outcome.children_unconfirmed = true;
                    }
                    retained.insert(child.download_id.clone());
                }
            }
        }
        self.with(id, |job, _| job.children.retain(|child| retained.contains(&child.download_id)));
        Ok(outcome)
    }

    /// YouUseMaglevInstead: the job goes to `cancelling` and the torrent engine starts on the same source. If the
    /// engine refuses, nothing changes.
    ///
    /// The engine takes its own locks to add the torrent, so the add runs with `inner` released (see the lock order
    /// above). The phase is checked again afterwards: if the job moved on meanwhile (the service finished, say), it is
    /// cancelled instead, because the torrent now downloads the same files and the job must not download them twice.
    pub fn hand_to_torrent(&self, id: &str) -> Result<String, EngineError> {
        // The poller leaves the job alone meanwhile (it skips a busy job), so the job cannot start its own downloads
        // between the add and the step to `cancelling`. When the poller itself hands over (the "Use Maglev" setting),
        // the job is already marked busy by it.
        if !self.busy.lock().insert(id.to_string()) {
            return Err(EngineError::new(ErrorCode::InvalidState, "Try again when the transfer stops"));
        }
        let out = self.hand_over(id);
        self.busy.lock().remove(id);
        out
    }

    fn hand_over(&self, id: &str) -> Result<String, EngineError> {
        let (source, folder) = {
            let inner = self.inner.lock();
            let job = inner.jobs.get(id).ok_or_else(EngineError::not_found)?;
            if !(job.phase.is_stopped() || job.phase == Phase::Cloud) {
                return Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"));
            }
            if job.retained_selection || !job.children.is_empty() {
                return Err(EngineError::new(ErrorCode::InvalidState, "This would restart the whole torrent"));
            }
            (job.source.clone(), job.folder.clone())
        };
        let torrent = self.host.add_torrent(&source, &folder)?;
        let pol = self.policy();
        // Never delete local files on a handoff. The claim excludes new child starts.
        self.with(id, |j, _| {
            if !j.apply(Event::UseMaglev, &pol) {
                j.apply(Event::Cancel, &pol);
            }
        });
        Ok(torrent)
    }

    /// "Get a fresh link": for a download that waits for one. The job moves to `ready` and fetches it at once.
    pub async fn refresh_link(&self, id: &str, now_ms: i64) -> Result<(), EngineError> {
        let job = self.get(id).ok_or_else(EngineError::not_found)?;
        if !matches!(job.phase, Phase::Downloading | Phase::Ready) {
            return Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"));
        }
        check_debrid_source(&job.source)?;
        for c in &job.children {
            self.last_refresh.lock().remove(&c.download_id);
        }
        self.advance(id, now_ms).await;
        self.advance(id, now_ms).await;
        Ok(())
    }

    /// "Remove" on a job that is over: the row leaves the list and nothing else changes (the files are the app's to
    /// keep or delete). ReceiptHistory permits this only after the outstanding create has settled.
    ///
    /// The job's downloads are untied from it right after (outside the lock), so none is left waiting for a link from a
    /// job that is gone. If the app dies in between, `load` unties them at the next start.
    pub fn forget(&self, id: &str) -> Result<(), EngineError> {
        {
            let mut inner = self.inner.lock();
            match inner.jobs.get(id) {
                None => return Err(EngineError::not_found()),
                Some(j) if j.phase.is_over() && j.sent && self.busy.lock().contains(id) => return Err(waiting_for_answer(j.service)),
                Some(j) if !j.phase.is_over() => {
                    return Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"))
                }
                Some(j) => {
                    // The row goes, the minute of a create that got no answer does not.
                    let lost = j.settle_at_ms.filter(|_| j.sent).zip(Self::job_owner(j)).map(|(until_ms, owner)| store::LostAdd {
                        service: j.service,
                        account_id: owner.to_string(),
                        infohash: j.infohash.clone(),
                        until_ms,
                    });
                    let lost_count = inner.lost_adds.len();
                    inner.lost_adds.extend(lost);
                    let removed = inner.jobs.remove(id).unwrap();
                    if self.try_save(&inner).is_err() {
                        inner.lost_adds.truncate(lost_count);
                        inner.jobs.insert(id.into(), removed);
                        return Err(EngineError::internal("Couldn't remove the transfer"));
                    }
                    if removed.torrent_file_digest.is_some() {
                        self.sweep_source_files(&inner);
                    }
                }
            }
        }
        self.host.release_children(&|j| j != id);
        Ok(())
    }

    /// The magnet link of a job, for "Copy magnet link".
    pub fn magnet(&self, id: &str) -> Result<String, EngineError> {
        let j = self.get(id).ok_or_else(EngineError::not_found)?;
        check_debrid_source(&j.source)?;
        if j.source.trim_start().to_ascii_lowercase().starts_with("magnet:") {
            Ok(j.source)
        } else {
            Err(EngineError::new(ErrorCode::Unsupported, "This transfer has no magnet link"))
        }
    }

    /// "Send again" on a job whose copy is gone from the service: the same as adding the torrent anew.
    pub fn resend(&self, id: &str) -> Result<(), EngineError> {
        self
            .with(id, |j, _| {
                let gone = j.phase == Phase::Failed
                    && j.error.as_ref().is_some_and(|e| matches!(e.code.as_str(), "DEBRID_GONE" | "DEBRID_OTHER_ACCOUNT" | "DEBRID_ACCOUNT_UNKNOWN"));
                if !gone {
                    return Err(EngineError::new(ErrorCode::InvalidState, "This transfer can't do that right now"));
                }
                check_debrid_source(&j.source)?;
                if j.sent && self.busy.lock().contains(id) {
                    return Err(waiting_for_answer(j.service));
                }
                let account = self.account(j.service).ok_or_else(|| self.no_key_error(j.service))?;
                let (id, service, source, hash, at) = (j.id.clone(), j.service, j.source.clone(), j.infohash.clone(), j.added_at);
                let chosen = j.chosen.clone();
                let root = batch_root(j);
                let (folder, only) = (j.folder.clone(), chosen.clone().or_else(|| j.only_files.clone()));
                // Keep partial local files. Send again starts a new service transfer under the current account.
                let children = std::mem::take(&mut j.children);
                let mut retained = std::mem::take(&mut j.retained_copies);
                let gone = j.service_id.is_some() && j.error.as_ref().is_some_and(|e| e.code == "DEBRID_GONE");
                // Premiumize can't look a torrent up by hash, so after a missing file nothing would find this transfer
                // again: record it even when the job has no record of it yet.
                let unfindable = gone && !j.transfer_gone && j.service == Service::Premiumize && j.may_have_copy();
                if j.still_on_service || unfindable {
                    let receipt = super::machine::RetainedCopy {
                        account_id: Self::job_owner(j).map(str::to_owned),
                        service_id: j.service_id.clone(),
                        spent: false,
                    };
                    if !retained.iter().any(|c| c.account_id == receipt.account_id && c.service_id == receipt.service_id) {
                        retained.push(receipt);
                    }
                }
                // The service said this transfer is gone, so an older record of it must not be picked up again. When its
                // own list said so, the record goes. A file it no longer hands out says nothing about the transfer, so
                // then the record stays on show.
                if gone {
                    let owner = Self::job_owner(j);
                    let transfer_gone = j.transfer_gone;
                    retained.retain_mut(|c| {
                        let same = c.service_id == j.service_id && c.account_id.as_deref() == owner;
                        c.spent |= same;
                        !(same && transfer_gone)
                    });
                }
                // A create that may still land on this account keeps its minute.
                let settles = j.settle_at_ms.filter(|_| j.sent && Self::job_owner(j).is_none_or(|owner| owner == account.id));
                let digest = j.torrent_file_digest.take();
                *j = Job::new(id, service, source, hash, at);
                j.torrent_file_digest = digest;
                j.settle_at_ms = settles;
                j.retained_copies = retained;
                j.folder = folder;
                j.batch_root = root;
                j.only_files = only;
                j.chosen = chosen;
                j.children = children;
                j.account_id = Some(account.id);
                Ok(())
            })
            .ok_or_else(EngineError::not_found)?
    }

    /// A file choice from the app. Adding files reopens a finished TorBox job, so its plan is read first: a restart
    /// forgets it, and a plan that lets no app fetch a file would only turn the finished job into a failed one.
    /// A restricted source is refused before that read, so its finished job stays finished.
    pub async fn pick_files(&self, id: &str, keys: Option<Vec<String>>, now_ms: i64) -> Result<(), EngineError> {
        let svc = Service::TorBox;
        let job = self.get(id).ok_or_else(EngineError::not_found)?;
        check_debrid_source(&job.source)?;
        let adds = Some(job).filter(|j| j.service == svc && j.has_remaining());
        if let Some(tok) = adds.and_then(|j| self.token_for_job(&j)) {
            match self.client.account(svc, &tok).await {
                Ok(a) => self.note_plan_for(svc, &tok, a.plan),
                Err(e) => {
                    if e.code == DebridCode::SignIn {
                        self.on_error("", e.clone(), now_ms, Some(&tok));
                    }
                    // With a plan already known the job can wait for the service. Without one nothing says it may start.
                    if self.plan_of(svc).is_none() {
                        return Err(engine_error(&e));
                    }
                }
            }
            if self.no_apps(svc) {
                return Err(engine_error(&DebridError::new(svc, DebridCode::PlanNoApps, None, None)));
            }
        }
        self.choose_files(id, keys)
    }

    /// Initial choices and additional picks share the bridge. A stale picker cannot replace an active selection.
    fn choose_files(&self, id: &str, keys: Option<Vec<String>>) -> Result<(), EngineError> {
        let mut inner = self.inner.lock();
        let job = inner.jobs.get(id).ok_or_else(EngineError::not_found)?;
        let mut next = job.clone();
        let pol = self.policy();
        let invalid = || EngineError::new(ErrorCode::InvalidArgument, "Pick files from this transfer");
        if job.phase == Phase::Ready && job.needs_choice() {
            let chosen = keys.unwrap_or_else(|| job.files.iter().map(|f| f.key.clone()).collect());
            let mut available: HashSet<_> = job.files.iter().map(|f| &f.key).collect();
            if chosen.is_empty() || !chosen.iter().all(|key| available.remove(key)) {
                return Err(invalid());
            }
            next.chosen = Some(chosen);
        } else {
            if let Some(other) = inner.jobs.values().find(|j| j.id != id && j.infohash == job.infohash && !j.phase.is_over()) {
                return Err(EngineError::duplicate(other.id.clone()));
            }
            if !self.can_extend(job, &pol) || !next.apply(Event::MoreFiles(keys.ok_or_else(invalid)?), &pol) {
                return Err(EngineError::new(ErrorCode::InvalidState, "This selection is no longer available"));
            }
        }
        let before = inner.jobs.insert(id.to_string(), next).unwrap();
        if self.try_save(&inner).is_err() {
            inner.jobs.insert(id.to_string(), before);
            return Err(EngineError::internal("Couldn't save the file selection"));
        }
        Ok(())
    }

    /// Recheck the live setting and account when a picker opened on an older snapshot submits.
    fn can_extend(&self, job: &Job, pol: &Policy) -> bool {
        job.can_extend_under(pol) && job.has_remaining() && self.tokens.has(job.service) && !self.no_apps(job.service)
            && self.same_account(job) && distinct_paths(job) && check_debrid_source(&job.source).is_ok()
    }

    fn same_account(&self, job: &Job) -> bool {
        self.account(job.service).is_some_and(|account| Self::job_owner(job) == Some(account.id.as_str()))
    }

    // ---- answers (one step each) -----------------------------------------------------------------------------

    #[cfg(test)]
    fn on_found(&self, id: &str, found: Option<Found>) -> bool {
        self.apply(id, Event::CopyFound(found))
    }

    /// LookupAnswers.
    fn on_lookup(&self, id: &str, cached: Cached, tok: &Token) -> bool {
        self.apply_current(id, tok, Event::Looked(cached))
    }

    /// Add, step one: save `sent` before the request leaves, so a lost answer is looked up before another add.
    /// `None` when the job can't send an add now, or when `sent` could not be written: an add never leaves without its
    /// record on disk, or a restart would add a second copy. `settles_at` is saved with it: when a create that never gets
    /// an answer may be looked up.
    fn begin_add(&self, id: &str, tok: &Token, settles_at: i64) -> Option<Job> {
        let mut inner = self.inner.lock();
        let job = inner.jobs.get_mut(id)?;
        if !self.tokens.is_current(job.service, tok) || !self.same_account(job)
            || !(job.phase == Phase::Adding && job.service_id.is_none() && !job.sent) {
            return None;
        }
        let before = job.settle_at_ms;
        job.sent = true;
        job.settle_at_ms = Some(settles_at);
        let sent = job.clone();
        if let Err(e) = self.try_save(&inner) {
            tracing::warn!("could not save the debrid jobs, so no add was sent: {e}");
            if let Some(j) = inner.jobs.get_mut(id) {
                j.sent = false;
                j.settle_at_ms = before;
            }
            return None;
        }
        Some(sent)
    }

    /// Whether the job still wants the add that `job` was read for: not cancelled, no copy yet, and the same account
    /// and session. `sent` tells a request that is still waiting from one that `begin_add` let out.
    fn is_adding(&self, job: &Job, tok: &Token, sent: bool) -> bool {
        let inner = self.inner.lock();
        inner.jobs.get(&job.id).is_some_and(|live| {
            live.phase == Phase::Adding && live.sent == sent && live.service_id.is_none()
                && live.service == job.service && live.account_id == job.account_id
                && self.same_account(live) && self.tokens.is_current(live.service, tok)
        })
    }

    /// The service refused this create for its key and the second one never left, so nothing was made. That is true
    /// whatever became of the job meanwhile, so the record goes even after a cancel or a disconnect.
    fn forget_unsent_add(&self, id: &str) {
        self.with(id, |j, _| {
            if j.sent && j.service_id.is_none() {
                j.retire_copy();
            }
        });
    }

    /// Add, step two: the answer came back with the service's id. `ours` is false when the answer says the torrent was
    /// already on the account.
    fn on_added(&self, id: &str, copy: super::client::Copy, ours: bool, creator: Option<String>, tok: &Token) -> bool {
        self.with(id, |j, pol| {
            // A late answer is still evidence about this request's exact ID. Save that fact,
            // but do not advance a newly installed session using the old response.
            let current = self.tokens.is_current(j.service, tok);
            if !j.sent { return false; }
            if !current && j.phase == Phase::Adding && j.service_id.is_none() {
                j.got_copy(copy.id);
                j.added_by_maglev = ours;
            } else if !j.apply(Event::Added { service_id: copy.id, ready: copy.ready, ours }, pol) {
                return false;
            }
            if j.service == Service::Premiumize {
                j.account_id = creator.clone();
                j.premiumize_account = creator;
            }
            if !current { return true; }
            if j.name.is_empty() && !copy.name.is_empty() {
                j.name = copy.name;
            }
            if copy.size > 0 && j.total_size.is_none() {
                j.total_size = Some(copy.size);
            }
            true
        })
        .unwrap_or(false)
    }

    /// Save a current cloud listing only if its file identities remain unambiguous.
    fn on_cloud_ready(&self, id: &str, files: Vec<ServiceFile>, name: &str, size: u64, tok: &Token) -> bool {
        self.with_current(id, Some(tok), |j, pol| {
            if !Self::set_files(j, files, name, size) {
                return j.apply(Event::Fail(job_error(&DebridError::unreadable(j.service, None))), pol);
            }
            Self::clear_choose_note(j);
            j.apply(Event::CloudReady, pol)
        })
        .unwrap_or(false)
    }

    fn clear_choose_note(j: &mut Job) {
        if j.error.as_ref().map(|e| e.code == CHOOSE_ON_SERVICE).unwrap_or(false) {
            j.error = None;
        }
    }

    fn set_files(j: &mut Job, files: Vec<ServiceFile>, name: &str, size: u64) -> bool {
        // A previous provider selection is exact. A shortened or changed listing must
        // never turn an unmatched pick into an implicit single-file download.
        if !files.is_empty() && (j.chosen.is_some() || !j.children.is_empty()) {
            let paths: HashSet<_> = files.iter().map(|f| &f.path).collect();
            if paths.len() != files.len() || j.chosen.iter().flatten().any(|k| !paths.contains(k))
                || j.children.iter().any(|c| !paths.contains(&c.file_key)) {
                return false;
            }
        }
        if j.name.is_empty() && !name.is_empty() {
            j.name = name.to_string();
        }
        // A service that gives no sizes (Offcloud's plain link list) sends 0s: that is "not known", not an empty torrent.
        let total: u64 = files.iter().map(|f| f.size).sum();
        let t = if size > 0 { size } else { total };
        j.total_size = (t > 0).then_some(t);
        j.files = files
            .into_iter()
            .map(|f| JobFile { key: f.path.clone(), path: f.path, size: f.size, service_id: f.id })
            .collect();
        j.batch_root = batch_root(j);
        if j.chosen.is_none() {
            if let Some(only) = &j.only_files {
                j.chosen = keys_for_picks(&j.files, only);
            }
        }
        true
    }

    /// Any failed call. A "bad token" answer stops every job of the service and forgets the key, unless the call was made
    /// with a key that has been replaced since (`used`): that answer is about the old key. A busy service waits; a full
    /// account or a refused network is a question; everything else is the job's reason to stop. `sent` is never touched
    /// here: only the add itself can prove that nothing was added (`on_add_error`).
    pub fn on_error(&self, id: &str, e: DebridError, now_ms: i64, used: Option<&Token>) {
        self.settle_error(id, e, now_ms, used, false);
    }

    /// A failed status call. It reads the account's own list, so `Gone` here is about the transfer itself.
    fn on_status_error(&self, id: &str, e: DebridError, now_ms: i64, tok: &Token) {
        self.settle_error(id, e, now_ms, Some(tok), true);
    }

    fn settle_error(&self, id: &str, e: DebridError, now_ms: i64, used: Option<&Token>, from_list: bool) {
        let svc = e.service;
        let mut je = job_error(&e);
        if e.code == DebridCode::SignIn {
            let pol = self.policy();
            // Compare and clear under the same lock as set_token. A late refusal
            // must never revoke a replacement that arrived between these operations.
            let mut inner = self.inner.lock();
            if !self.tokens.refuse(svc, used) {
                return;
            }
            if svc == Service::RealDebrid {
                self.client.rd_forget();
            }
            if svc == Service::Premiumize {
                self.client.forget_direct();
            }
            for j in inner.jobs.values_mut().filter(|j| j.service == svc) {
                j.apply(Event::BadToken(je.clone()), &pol);
            }
            self.save_locked(&inner);
            return;
        }
        self.with_current(id, used, |j, pol| {
            if self.waits_in_queue(j, &e, now_ms) {
                return;
            }
            match e.code {
                DebridCode::Unavailable => self.transient(j, &e, now_ms),
                DebridCode::Confirm | DebridCode::NetworkRefused | DebridCode::Limit | DebridCode::Quota => {
                    // A repeat confirmation request means the network itself is refused.
                    if e.code == DebridCode::Confirm && !self.confirmed.lock().insert(svc) {
                        let n = DebridError::new(svc, DebridCode::NetworkRefused, e.http_status, e.service_code.clone());
                        je = job_error(&n);
                    }
                    if !j.apply(Event::Refused(je), pol) {
                        // A job with a copy, or one whose add may be on its way, tries again later.
                        j.failures += 1;
                        j.retry_at_ms = Some(now_ms + 60_000);
                    }
                }
                _ => {
                    if j.apply(Event::Fail(je), pol) {
                        j.transfer_gone = from_list && e.code == DebridCode::Gone;
                    }
                }
            }
        });
    }

    /// The service said that it has the torrent, but its list doesn't show it: TorBox holds it back until a slot frees.
    /// From then on a full account, a used allowance or an answer Maglev doesn't know says nothing new, so the job waits
    /// and looks again. `sent` stays, so the list is read before the next create. A longer `Retry-After` replaces the
    /// wait, and with "already there" it holds the service's other jobs too. False when `e` is no such answer.
    fn waits_in_queue(&self, j: &mut Job, e: &DebridError, now_ms: i64) -> bool {
        let known = j.there_answers > 0 && j.phase == Phase::Adding && j.service_id.is_none()
            && matches!(e.code, DebridCode::Limit | DebridCode::Quota | DebridCode::Unknown);
        if e.code != DebridCode::AlreadyOnService && !known {
            return false;
        }
        j.odd_adds.clear();
        j.there_answers = j.there_answers.saturating_add(1);
        let asked = e.retry_after.map_or(0, |d| d.as_millis() as i64);
        j.retry_at_ms = Some(now_ms + queue_wait_ms(j.there_answers).max(asked));
        if asked > 0 && e.code == DebridCode::AlreadyOnService {
            self.pause_service(e.service, now_ms + asked);
        }
        true
    }

    /// An error from the add request itself. Only a definite refusal proves nothing was added and clears `sent`; a
    /// reply that could not be read, or no reply, leaves it, and the next step looks the copy up by hash.
    fn on_add_error(&self, id: &str, e: DebridError, now_ms: i64, tok: &Token) {
        let waits = self.with_current(id, Some(tok), |j, _| {
            if self.waits_in_queue(j, &e, now_ms) {
                return true;
            }
            // A refusal says nothing was added. Real-Debrid's add can also refuse after its copy was made (picking the
            // files of a torrent too big for the plan); the client takes that copy off before it reports the refusal.
            if e.refuses_add() {
                j.create_settled();
            }
            if e.code != DebridCode::Unknown {
                return false;
            }
            j.failures += 1;
            j.retry_at_ms = Some(now_ms + 60_000);
            if j.sent {
                // Counted only when a create left. The lookup that finds no copy ends the job after a few.
                j.odd_adds.push(job_error(&e));
            }
            true
        });
        if waits != Some(true) {
            self.on_error(id, e, now_ms, Some(tok));
        }
    }

    /// The service did not answer, or said it is busy: keep the phase and try again after a growing wait. No job calls
    /// that service before then.
    fn transient(&self, j: &mut Job, e: &DebridError, now_ms: i64) {
        j.failures += 1;
        let jitter = (now_ms % 1000) as f64 / 1000.0;
        let d = retry_delay(j.failures - 1, e.retry_after, jitter);
        let until = now_ms + d.as_millis() as i64;
        j.retry_at_ms = Some(until);
        if j.failures >= 2 {
            j.error = Some(job_error(e));
        }
        if until > 0 {
            self.pause_service(e.service, until);
        }
    }

    /// No job calls the service before `until`. A longer pause already set stays.
    fn pause_service(&self, svc: Service, until: i64) {
        let mut m = self.service_until.lock();
        let slot = m.entry(svc).or_insert(0);
        *slot = (*slot).max(until);
    }

    fn ok_call(&self, id: &str, tok: &Token) {
        self.with_current(id, Some(tok), |j, _| Self::clear_backoff(j));
    }

    fn clear_backoff(j: &mut Job) {
        j.failures = 0;
        j.retry_at_ms = None;
        if j.error.as_ref().map(|e| e.code == "DEBRID_UNAVAILABLE").unwrap_or(false) {
            j.error = None;
        }
    }

    // ---- the poller --------------------------------------------------------------------------------------------

    /// One round: advance every job one step. Network rules (Wi-Fi only, VPN only) hold the file downloads, not these
    /// small service calls, except the call for a fresh link a held file could not use. The services run side by side, so one that hangs does not hold up the others.
    pub async fn tick(&self, now_ms: i64) {
        let _ = self.first_tick_ms.compare_exchange(0, now_ms, Ordering::SeqCst, Ordering::SeqCst);
        let [t, a, r, o, p]: [Vec<String>; 5] = {
            let inner = self.inner.lock();
            let mut by: [Vec<String>; 5] = Default::default();
            for j in inner.jobs.values() {
                let slot = Service::ALL.iter().position(|s| *s == j.service).unwrap_or(0);
                by[slot].push(j.id.clone());
            }
            by
        };
        tokio::join!(
            self.advance_all(t, now_ms),
            self.advance_all(a, now_ms),
            self.advance_all(r, now_ms),
            self.advance_all(o, now_ms),
            self.advance_all(p, now_ms)
        );
        self.prune(now_ms / 1000);
    }

    async fn advance_all(&self, ids: Vec<String>, now_ms: i64) {
        // The jobs before this one may have waited on slow answers. Each step gets the time it starts at.
        let began = Instant::now();
        for id in ids {
            self.advance(&id, now_ms + began.elapsed().as_millis() as i64).await;
        }
    }

    /// True while some job waits on the service. The wait worker runs only then.
    pub fn is_waiting(&self) -> bool {
        self.inner.lock().jobs.values().any(|j| j.phase == Phase::Cloud)
    }

    /// Unknown jobs also block optional notices. Reading this must not speed up the cloud poller.
    pub(crate) fn news_busy(&self) -> bool {
        let inner = self.inner.lock();
        inner.history_unknown || inner.jobs.values().any(|j| j.phase.is_active() || j.phase.is_removing())
    }

    /// True while any job still needs the poller.
    pub fn has_work(&self) -> bool {
        self.inner.lock().jobs.values().any(|j| j.phase.is_active() || j.phase.is_removing())
    }

    /// An ended job stays a week from the moment it ended. One that still has an unfinished file, or a copy left on
    /// the service, stays until that is dealt with.
    fn prune(&self, now_secs: i64) {
        // The children of ended jobs, read first: their states come from the host, which is never called under `inner`.
        let ended_children: Vec<String> = {
            let inner = self.inner.lock();
            inner.jobs.values().filter(|j| j.phase.is_over()).flat_map(|j| j.children.iter().map(|c| c.download_id.clone())).collect()
        };
        let open: HashSet<String> = ended_children
            .into_iter()
            .filter(|d| !matches!(self.host.child_state(d), ChildState::Finished | ChildState::Gone))
            .collect();
        let mut inner = self.inner.lock();
        let now_ms = now_secs * 1000;
        let records = inner.lost_adds.clone();
        inner.lost_adds.retain(|l| l.until_ms > now_ms);
        // A time far ahead was written before the phone's clock was set back. Count a new minute from here.
        for l in inner.lost_adds.iter_mut().filter(|l| l.until_ms - now_ms > 2 * LOST_ADD_WAIT_MS) {
            l.until_ms = now_ms + LOST_ADD_WAIT_MS;
        }
        let before = inner.jobs.len();
        inner.jobs.retain(|_, j| {
            if !j.phase.is_over() || j.still_on_service || j.has_remaining() || !j.retained_copies.is_empty() {
                return true;
            }
            let open_file = j.children.iter().any(|c| open.contains(&c.download_id));
            let ended = if j.finished_at > 0 { j.finished_at } else { j.added_at.max(now_secs) };
            open_file || now_secs - ended <= 7 * 86_400
        });
        let changed = inner.jobs.len() != before || inner.lost_adds != records;
        for j in inner.jobs.values_mut() {
            if j.phase.is_over() && j.finished_at == 0 {
                j.finished_at = now_secs;
            }
        }
        if changed {
            if self.try_save(&inner).is_ok() {
                self.sweep_source_files(&inner);
            }
            let ids: HashSet<String> = inner.jobs.keys().cloned().collect();
            drop(inner);
            self.host.release_children(&|j| ids.contains(j));
        }
    }

    pub async fn advance(&self, id: &str, now_ms: i64) {
        // One step per job at a time: "Get a fresh link" and the poller never start two downloads for one file.
        struct Busy<'a>(&'a Mutex<HashSet<String>>, String);
        impl Drop for Busy<'_> {
            fn drop(&mut self) {
                self.0.lock().remove(&self.1);
            }
        }
        if !self.busy.lock().insert(id.to_string()) {
            return;
        }
        let _busy = Busy(&self.busy, id.to_string());
        let Some(mut job) = self.get(id) else { return };
        let restricted = check_debrid_source(&job.source).is_err();
        // Files that are here or on their way need nothing more from the service, so no wait, key, account, plan or
        // restricted source may stop the job: it ends when the last one arrives.
        if job.phase == Phase::Ready {
            job = self.reap_gone(&job);
            if self.all_linked(&job) && self.apply(id, Event::LinkGot) {
                job.phase = Phase::Downloading;
            }
        }
        // A removal with nothing Maglev may take off the service needs no key and no connection: the row goes at once.
        // Neither does one for a restricted source, whose copy stays (see `step_remove`).
        if matches!(job.phase, Phase::Cancelling | Phase::Cleaning) && (restricted || !Self::has_removal_proof(&job)) {
            return self.step_remove(&job, now_ms).await;
        }
        if restricted {
            if job.phase == Phase::Downloading {
                return self.step_children(&job);
            }
            // Old saved jobs may predate admission checks. Keep the record and any remote copy, but never
            // look up its hash, send its source, or dispatch another service operation.
            self.with(id, |j, _| {
                if !j.phase.is_over() {
                    j.phase = Phase::Failed;
                    j.error = Some(JobError {
                        code: "INVALID_SOURCE".into(),
                        message: "This link can only be downloaded directly.".into(),
                        http_status: None,
                        service_code: None,
                    });
                    j.still_on_service |= j.may_have_copy();
                    j.retry_at_ms = None;
                }
            });
            return;
        }
        if job.retry_at_ms.map(|t| t > now_ms).unwrap_or(false) {
            return;
        }
        // No key and none marked bad (it was lost, or could not be opened): the job asks the user to sign in again.
        if self.token(job.service).is_none() {
            if self.is_checking(job.service) || now_ms - self.first_tick_ms.load(Ordering::SeqCst) < NO_KEY_GRACE_MS {
                return;
            }
            if matches!(job.phase, Phase::Checking | Phase::Adding | Phase::Ask | Phase::Limit | Phase::Cloud | Phase::Ready) {
                let e = job_error(&DebridError::new(job.service, DebridCode::SignIn, None, None));
                self.apply(id, Event::BadToken(e));
                return;
            }
        }
        let calls_service = matches!(job.phase, Phase::Checking | Phase::Adding | Phase::Cloud | Phase::Ready | Phase::Dropping | Phase::Cancelling | Phase::Cleaning);
        if calls_service && self.service_until.lock().get(&job.service).map(|t| *t > now_ms).unwrap_or(false) {
            return;
        }
        match job.phase {
            Phase::Ask if self.settings.lock().not_cached == NotCached::Maglev => {
                let _ = self.hand_over(id);
            }
            Phase::Checking => self.step_check(&job, now_ms).await,
            Phase::Adding => self.step_add(&job, now_ms).await,
            Phase::Cloud => self.step_cloud(&job, now_ms).await,
            Phase::Ready => self.step_links(&job, now_ms).await,
            Phase::Downloading => self.step_children(&job),
            Phase::Dropping | Phase::Cancelling | Phase::Cleaning => self.step_remove(&job, now_ms).await,
            _ => {}
        }
        // A plan-type refusal may mean the plan changed (a paid plan that ran out, or a Free one that was upgraded):
        // read it again so the gate follows the account from then on.
        if job.service == Service::TorBox {
            let plan_error = |j: &Job| {
                j.error.as_ref().map(|e| matches!(e.code.as_str(), "DEBRID_PLAN" | "DEBRID_PLAN_NO_APPS" | "DEBRID_TOO_LARGE")).unwrap_or(false)
            };
            if !plan_error(&job) {
                if let Some(tok) = self.get(id).filter(plan_error).and_then(|live| self.token_for_job(&live)) {
                    self.refresh_plan(job.service, &tok).await;
                }
            }
        }
    }

    /// The plan the service last reported for the key now held, when known. A plan read with any other key is
    /// unknown here, so the add path reads it again before sending anything.
    pub fn plan_of(&self, svc: Service) -> Option<Plan> {
        let plans = self.plans.lock();
        let cur = self.token(svc)?;
        plans.get(&svc).filter(|(key, _)| *key == cur).map(|(_, plan)| *plan)
    }

    #[cfg(test)]
    fn note_plan(&self, svc: Service, key: &str, plan: Plan) {
        if let Some(tok) = self.token(svc).filter(|tok| tok.expose() == key) {
            self.note_plan_for(svc, &tok, plan);
        }
    }

    /// A refresh belongs to the session that requested it, including across a same-key reconnect.
    pub fn note_plan_for(&self, svc: Service, tok: &Token, plan: Plan) {
        let _inner = self.inner.lock();
        if self.tokens.is_current(svc, tok) {
            let mut plans = self.plans.lock();
            if plan == Plan::Unknown {
                plans.remove(&svc);
            } else {
                plans.insert(svc, (tok.clone(), plan));
            }
        }
    }

    /// True when the service is TorBox and its plan is Free: the account works for lookups only.
    fn no_apps(&self, svc: Service) -> bool {
        svc == Service::TorBox && self.plan_of(svc) == Some(Plan::Free)
    }

    /// Ask the service for the account again and keep the plan. An answer that did not come changes nothing; a refused
    /// key is left to the next call that uses it.
    async fn refresh_plan(&self, svc: Service, tok: &Token) {
        if let Ok(a) = self.client.account(svc, tok).await {
            self.note_plan_for(svc, tok, a.plan);
        }
    }

    async fn step_check(&self, job: &Job, now: i64) {
        let Some(tok) = self.token_for_job(job) else { return };
        match self.client.look(job.service, &tok, &job.infohash).await {
            Ok((c, _files)) => {
                self.ok_call(&job.id, &tok);
                self.on_lookup(&job.id, c, &tok);
            }
            Err(e) => self.on_error(&job.id, e, now, Some(&tok)),
        }
    }

    /// Verify the exact key used for the next operation. A key can change during
    /// account/info, and an account label supplied by Settings may postdate the ID.
    async fn premiumize_customer(&self, job: &Job, tok: &Token, now: i64) -> Option<String> {
        let reply = self.client.account(job.service, tok).await;
        if !self.tokens.is_current(job.service, tok) {
            return None;
        }
        match reply {
            Ok(a) => Some(a.account_id),
            Err(e) => {
                self.on_error(&job.id, e, now, Some(tok));
                None
            }
        }
    }

    /// A saved reference is usable only by the customer that acquired it, even after restart.
    async fn can_use_copy(&self, job: &Job, tok: &Token, now: i64) -> bool {
        if job.service != Service::Premiumize {
            return true;
        }
        let Some(customer) = self.premiumize_customer(job, tok, now).await else { return false };
        let mut inner = self.inner.lock();
        if !self.tokens.is_current(job.service, tok) {
            return false;
        }
        let Some(live) = inner.jobs.get_mut(&job.id) else { return false };
        if live.phase != job.phase || live.service_id != job.service_id || live.premiumize_account != job.premiumize_account {
            return false;
        }
        if live.premiumize_account.as_ref() == Some(&customer) {
            return true;
        }
        let code = if live.premiumize_account.is_some() { DebridCode::OtherAccount } else { DebridCode::AccountUnknown };
        let error = job_error(&DebridError::new(job.service, code, None, None));
        live.apply(Event::OtherAccount(error), &self.policy());
        self.save_locked(&inner);
        false
    }

    async fn step_add(&self, job: &Job, now: i64) {
        let started = Instant::now();
        let Some(tok) = self.token_for_job(job) else { return };
        let svc = job.service;
        // Premiumize has no lookup by hash, so there is nothing to wait for: its own branch below decides.
        if svc != Service::Premiumize && self.still_settling(job, now) {
            return;
        }
        if svc == Service::Premiumize {
            // The list has no hash. Never treat an unanswered create as evidence that nothing was added.
            if job.sent {
                return self.on_error(&job.id, DebridError::unreadable(svc, None), now, Some(&tok));
            }
            if let Some(id) = &job.service_id {
                if !self.can_use_copy(job, &tok, now).await {
                    return;
                }
                let found = Found { service_id: id.clone(), ready: !job.files.is_empty() };
                self.apply_current(&job.id, &tok, Event::CopyFound(Some(found)));
                return;
            }
            if job.cached == super::machine::Seen::Yes {
                // directdl takes a source, not a transfer ID. Keep only the hash magnet, never a signed URL.
                let service_id = super::premiumize::magnet_for_hash(&job.infohash);
                let Some(customer) = self.premiumize_customer(job, &tok, now).await else { return };
                self.with_current(&job.id, Some(&tok), |j, pol| {
                    if j.apply(Event::CopyFound(Some(Found { service_id, ready: true })), pol) {
                        j.account_id = Some(customer.clone());
                        j.premiumize_account = Some(customer);
                    }
                });
                return;
            }
        }
        // A job that sent an add without saving the answer, one that comes back from "Sign in again" with an id, and
        // a job that has not looked yet: look the copy up first, by the id it knows and then by hash.
        if job.sent || job.service_id.is_some() || !job.looked_up {
            let known = match &job.service_id {
                Some(id) => self.client.known_copy(svc, &tok, id).await,
                None => Ok(None),
            };
            let found = match known {
                Ok(None) => self.client.find_copy(svc, &tok, &job.infohash).await,
                other => other,
            };
            match found {
                Ok(found) => {
                    self.ok_call(&job.id, &tok);
                    let copy = found.map(|c| Found { service_id: c.id, ready: c.ready });
                    self.apply_current(&job.id, &tok, Event::CopyFound(copy));
                }
                Err(e) => self.on_error(&job.id, e, now, Some(&tok)),
            }
            return;
        }
        // A Free TorBox plan is refused every app call, so nothing is sent for it. The plan is read again first: an
        // upgrade lifts the gate, and a plan Maglev has not read yet is read before the first add.
        if svc == Service::TorBox && self.plan_of(svc) != Some(Plan::Paid) {
            self.refresh_plan(svc, &tok).await;
            if self.no_apps(svc) {
                return self.on_add_error(&job.id, DebridError::new(svc, DebridCode::PlanNoApps, None, None), now, &tok);
            }
        }
        // Complete the read before marking an add sent. A failed read is safe to retry.
        let mut creator = None;
        let source = match self.read_source(job) {
            Ok(s) => s,
            Err(e) => return self.on_add_error(&job.id, e, now, &tok),
        };
        let may_fetch = || job.approved || self.policy().always_wait;
        let fetch_needs_approval = starts_with_lookup(svc) || svc == Service::DebridLink;
        let only_if_cached = fetch_needs_approval && !may_fetch();
        if svc == Service::Premiumize {
            let Some(customer) = self.premiumize_customer(job, &tok, now).await else { return };
            creator = Some(customer);
            if !only_if_cached && self.reuse_earlier_transfer(job, &tok, &creator, now) {
                return;
            }
            match self.client.premiumize_ids(&tok).await {
                Ok(_) if self.tokens.is_current(svc, &tok) => {}
                Ok(_) => return,
                Err(e) => return self.on_error(&job.id, e, now, Some(&tok)),
            }
        }
        // TorBox counts uncached adds by the hour. A full hour holds this create and nothing else on TorBox.
        if svc == Service::TorBox && !only_if_cached && job.cached != super::machine::Seen::Yes {
            if job.there_answers > 0 {
                // TorBox has this one, so new torrents go first. Its list is still read every 15 minutes.
                if !self.client.uncached_reask_turn() {
                    self.with_current(&job.id, Some(&tok), |j, _| {
                        j.looked_up = false;
                        j.retry_at_ms = Some(now + MAX_QUEUE_WAIT_MS);
                    });
                    return;
                }
            } else if let Err(wait_ms) = self.client.uncached_add_turn() {
                self.with_current(&job.id, Some(&tok), |j, _| j.retry_at_ms = Some(now + wait_ms as i64));
                return;
            }
        }
        // The client reads the account's list or fetches a token first, and waits for its turn. The user can cancel,
        // disconnect or change the account meanwhile, so the add is marked sent only as its create leaves.
        let reserved = AtomicBool::new(false);
        let vetoed = AtomicBool::new(false);
        let current = || {
            let ok = self.is_adding(job, &tok, reserved.load(Ordering::SeqCst));
            if !ok {
                vetoed.store(true, Ordering::SeqCst);
            }
            ok
        };
        let reserve = || {
            // The user may have switched "Fetch it there" off since this request was built.
            if !only_if_cached && fetch_needs_approval && !may_fetch() {
                vetoed.store(true, Ordering::SeqCst);
                return false;
            }
            // A create repeated after its key was refused is covered by the first record.
            if reserved.load(Ordering::SeqCst) {
                return current();
            }
            let ok = self.begin_add(&job.id, &tok, now + started.elapsed().as_millis() as i64 + LOST_ADD_WAIT_MS).is_some();
            if ok { &reserved } else { &vetoed }.store(true, Ordering::SeqCst);
            ok
        };
        let result = self.client.add(svc, &tok, &source, &job.infohash, only_if_cached, &current, &reserve).await;
        let sent = reserved.load(Ordering::SeqCst);
        match result {
            // Maglev stopped it: no create left, or the only one that did was refused for its key.
            Err(e) if e.code == DebridCode::OtherAccount && vetoed.load(Ordering::SeqCst) => {
                if sent {
                    self.forget_unsent_add(&job.id);
                }
            }
            Ok(AddOutcome::Added(c)) => {
                self.ok_call(&job.id, &tok);
                // Keep every Debrid-Link copy. A Premiumize receipt cannot prove that its transfer is new.
                let ours = !matches!(svc, Service::Premiumize | Service::DebridLink);
                self.on_added(&job.id, c, ours, creator, &tok);
            }
            Ok(AddOutcome::Existing(c)) => {
                self.ok_call(&job.id, &tok);
                self.on_added(&job.id, c, false, None, &tok);
            }
            Ok(AddOutcome::Busy(e)) => {
                // Release the reservation and save its retry deadline together.
                // A late reply cannot reopen a cancelled job or another session.
                self.with_current(&job.id, Some(&tok), |j, _| {
                    if j.phase == Phase::Adding && j.sent && j.service_id.is_none() {
                        j.create_settled();
                        // Preflight, pacing and the request can outlast Retry-After.
                        self.transient(j, &e, now_ms());
                    }
                });
            }
            Ok(AddOutcome::NotCached) => {
                self.ok_call(&job.id, &tok);
                self.with_current(&job.id, Some(&tok), |j, pol| {
                    j.create_settled();
                    j.apply(Event::AddNotCached, pol);
                });
            }
            // The answer may be lost with the add already made: `sent` stays unless the service refused outright.
            Err(e) => {
                self.on_add_error(&job.id, e, now, &tok);
                if sent {
                    // The minute counts from the moment the request ended. A cancel or a new sign-in changes nothing
                    // about what the service may still be doing.
                    let settled = now + started.elapsed().as_millis() as i64 + LOST_ADD_WAIT_MS;
                    self.with(&job.id, |j, _| {
                        if j.sent {
                            j.settle_at_ms = j.settle_at_ms.max(Some(settled));
                        }
                    });
                }
            }
        }
    }

    /// A create that got no answer is still inside its minute: the service may be making the copy, so a lookup now could
    /// say "not there" and lead to a second one.
    fn still_settling(&self, job: &Job, now: i64) -> bool {
        match job.settle_at_ms {
            // The phone's clock was set back. Count a new minute instead of waiting for the old time to come round.
            Some(at) if at - now > 2 * LOST_ADD_WAIT_MS => {
                self.with(&job.id, |j, _| j.settle_at_ms = Some(now + LOST_ADD_WAIT_MS));
                true
            }
            at => at.is_some_and(|at| at > now),
        }
    }

    /// Premiumize can't look a torrent up by hash. After "Send again" on an account this job already used, the kept
    /// receipt is the only sign of the first transfer. One with an ID is picked up again. One without records a create
    /// that was never answered, so the job stops instead of sending a second one.
    fn reuse_earlier_transfer(&self, job: &Job, tok: &Token, customer: &Option<String>, now: i64) -> bool {
        let earlier: Vec<_> = job.retained_copies.iter()
            .filter(|c| c.account_id == *customer && !c.spent && !c.service_id.as_deref().is_some_and(|id| id.starts_with("magnet:")))
            .collect();
        if let Some(service_id) = earlier.iter().rev().find_map(|c| c.service_id.clone()) {
            self.with_current(&job.id, Some(tok), |j, pol| {
                if j.service_id.is_none() && !j.sent && j.apply(Event::CopyFound(Some(Found { service_id, ready: false })), pol) {
                    j.account_id = customer.clone();
                    j.premiumize_account = customer.clone();
                }
            });
            return true;
        }
        if !earlier.is_empty() {
            self.on_error(&job.id, DebridError::unreadable(job.service, None), now, Some(tok));
            return true;
        }
        false
    }

    fn read_source(&self, j: &Job) -> Result<Source, DebridError> {
        if j.source.to_ascii_lowercase().starts_with("magnet:") || !j.source.starts_with('/') {
            return Ok(Source::Magnet(j.source.clone()));
        }
        let invalid = || DebridError::new(j.service, DebridCode::InvalidSource, None, None);
        let bytes = if j.service == Service::DebridLink {
            let (hash, bytes) = debridlink_file(&j.source).map_err(|e| {
                let mut error = invalid();
                error.message = e.message;
                error
            })?;
            if hash != j.infohash || j.torrent_file_digest.as_deref() != Some(torrent_file_digest(&bytes).as_str()) {
                let mut error = invalid();
                error.message = changed_torrent_file().message;
                return Err(error);
            }
            bytes
        } else {
            std::fs::read(&j.source).map_err(|_| invalid())?
        };
        let name = Path::new(&j.source).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "a.torrent".into());
        Ok(Source::File { name, bytes })
    }

    fn poll_every(&self, job: &Job, now_ms: i64) -> i64 {
        let viewed = now_ms - self.viewed_ms.load(Ordering::Relaxed) < 30_000;
        if viewed {
            15_000
        } else if now_ms / 1000 - job.added_at > 3600 {
            300_000
        } else {
            60_000
        }
    }

    async fn step_cloud(&self, job: &Job, now: i64) {
        if self.next_poll.lock().get(&job.id).map(|t| *t > now).unwrap_or(false) {
            return;
        }
        let (Some(tok), Some(sid)) = (self.token_for_job(job), job.service_id.clone()) else { return };
        if self.gave_up_waiting(job, &tok, &sid, now).await {
            return;
        }
        if !self.can_use_copy(job, &tok, now).await {
            return;
        }
        self.next_poll.lock().insert(job.id.clone(), now + self.poll_every(job, now));
        let status = self.client.status(job.service, &tok, &sid).await;
        if job.service == Service::Premiumize && !self.tokens.is_current(job.service, &tok) {
            self.next_poll.lock().remove(&job.id);
            return;
        }
        match status {
            Ok(Status::Ready { files, name, size, .. }) => {
                self.ok_call(&job.id, &tok);
                self.on_cloud_ready(&job.id, files, &name, size, &tok);
            }
            Ok(Status::Working { progress, no_peers, name, size }) => {
                self.ok_call(&job.id, &tok);
                self.with_current(&job.id, Some(&tok), |j, _| {
                    if progress.is_some() && progress != j.cloud_progress {
                        j.waiting_since_ms = now;
                    }
                    j.cloud_progress = progress;
                    j.no_peers = no_peers;
                    Self::clear_choose_note(j);
                    if j.name.is_empty() && !name.is_empty() {
                        j.name = name;
                    }
                    if size > 0 {
                        j.total_size = Some(size);
                    }
                });
            }
            // Real-Debrid waits for a file choice. Maglev picks every file of a copy it added; a copy the user already
            // had is theirs, so the job waits and says where to pick.
            Ok(Status::NeedsSelection { name, size }) if job.added_by_maglev => {
                self.ok_call(&job.id, &tok);
                let current = || self.inner.lock().jobs.get(&job.id).is_some_and(|live| {
                    live.phase == Phase::Cloud && live.service_id.as_deref() == Some(sid.as_str())
                        && self.same_account(live) && self.tokens.is_current(live.service, &tok)
                });
                match self.client.select_all(job.service, &tok, &sid, &current).await {
                    Ok(()) => {
                        self.with_current(&job.id, Some(&tok), |j, _| {
                            if j.name.is_empty() && !name.is_empty() {
                                j.name = name;
                            }
                            if size > 0 {
                                j.total_size = Some(size);
                            }
                        });
                    }
                    // The job ended or changed account before the pick left, so there is nothing to report.
                    Err(e) if e.code == DebridCode::OtherAccount => {}
                    Err(e) => self.on_error(&job.id, e, now, Some(&tok)),
                }
            }
            Ok(Status::NeedsSelection { .. }) => {
                self.ok_call(&job.id, &tok);
                let svc = job.service;
                self.with_current(&job.id, Some(&tok), |j, _| {
                    j.error = Some(JobError {
                        code: CHOOSE_ON_SERVICE.to_string(),
                        message: format!("Choose the files on {} first", svc.display()),
                        http_status: None,
                        service_code: None,
                    });
                });
            }
            Ok(Status::Failed(code)) => {
                self.ok_call(&job.id, &tok);
                self.on_error(&job.id, DebridError::new(job.service, code, None, None), now, Some(&tok));
            }
            Ok(Status::FilesGone) => {
                self.ok_call(&job.id, &tok);
                self.on_error(&job.id, DebridError::new(job.service, DebridCode::Gone, None, None), now, Some(&tok));
            }
            Err(e) => self.on_status_error(&job.id, e, now, &tok),
        }
    }

    /// The no-progress cap for a job that waits on the service. The first look starts the clock; after `STALL_MS`
    /// with no progress the job fails, and a copy Maglev added is taken off first (one try: if it stays, the job
    /// says so). True when the job gave up.
    async fn gave_up_waiting(&self, job: &Job, tok: &Token, copy_id: &str, now: i64) -> bool {
        if job.waiting_since_ms == 0 {
            self.with(&job.id, |j, _| {
                if j.waiting_since_ms == 0 {
                    j.waiting_since_ms = now;
                }
            });
            return false;
        }
        if now - job.waiting_since_ms < STALL_MS {
            return false;
        }
        let svc = job.service;
        let ours = job.added_by_maglev && svc != Service::DebridLink;
        let current = || self.removal_token(job).is_some_and(|current| current.same_session(tok));
        let removed = ours && current() && self.client.remove(
            svc, tok, copy_id, job.premiumize_account.as_deref(), self.tokens, &current, || true,
        ).await.is_ok();
        let e = job_error(&DebridError::new(svc, DebridCode::Failed, None, None));
        // A confirmed delete is a durable fact. A failure from a retired session is not a stall verdict.
        self.with_current(&job.id, (!removed).then_some(tok), |j, pol| {
            if removed {
                if !Self::settle_receipt(job, j, copy_id) {
                    return;
                }
                // The delete was confirmed even if cancellation now owns the phase transition.
                // Leave Cancelling in charge of local child cleanup on the next pass.
                j.retire_copy();
            } else if j.service_id.as_deref() != Some(copy_id) {
                return;
            }
            if j.apply(Event::Fail(e), pol) && !removed && j.service_id.as_deref().is_some_and(|id| {
                j.service != Service::Premiumize || !id.starts_with("magnet:")
            }) {
                j.still_on_service = true;
            }
        });
        true
    }

    /// Drops children the user removed from Transfers. A job with none left is cancelled.
    fn reap_gone(&self, job: &Job) -> Job {
        let gone: Vec<String> = job
            .children
            .iter()
            .filter(|c| self.host.child_state(&c.download_id) == ChildState::Gone)
            .map(|c| c.file_key.clone())
            .collect();
        if gone.is_empty() {
            return job.clone();
        }
        self.with(&job.id, |j, _| {
            j.children.retain(|c| !gone.contains(&c.file_key));
            // Materialize an implicit choice so removing its child empties the selection.
            if j.implicit_single() {
                j.chosen = Some(j.files.iter().map(|f| f.key.clone()).collect());
            }
            if let Some(ch) = j.chosen.as_mut() {
                ch.retain(|k| !gone.contains(k));
            }
        });
        let now = self.get(&job.id).unwrap_or_else(|| job.clone());
        if now.children.is_empty() && now.chosen.as_ref().map(|c| c.is_empty()).unwrap_or(false) {
            let _ = self.cancel(&job.id);
        }
        self.get(&job.id).unwrap_or(now)
    }

    /// GetLink: one file at a time, a fresh link for a child that needs one, a new link download for a file that has
    /// none. Every chosen file running or finished moves the job to `downloading`.
    async fn step_links(&self, job: &Job, now: i64) {
        let job = self.reap_gone(job);
        if job.phase != Phase::Ready {
            return;
        }
        let (Some(tok), Some(copy_id)) = (self.token_for_job(&job), job.service_id.clone()) else { return };
        if job.retained_selection && self.no_apps(job.service) {
            return self.on_error(&job.id, DebridError::new(job.service, DebridCode::PlanNoApps, None, None), now, Some(&tok));
        }
        if job.retained_selection && !self.same_account(&job) {
            return self.on_error(&job.id, DebridError::new(job.service, DebridCode::OtherAccount, None, None), now, Some(&tok));
        }
        if job.files.is_empty() {
            // The service said "ready" but listed no files yet: ask again at the cloud poll's pace, not every tick.
            if self.next_poll.lock().get(&job.id).map(|t| *t > now).unwrap_or(false) {
                return;
            }
            if self.gave_up_waiting(&job, &tok, &copy_id, now).await {
                return;
            }
            if !self.can_use_copy(&job, &tok, now).await {
                return;
            }
            self.next_poll.lock().insert(job.id.clone(), now + self.poll_every(&job, now));
            let status = self.client.status(job.service, &tok, &copy_id).await;
            if job.service == Service::Premiumize && !self.tokens.is_current(job.service, &tok) {
                self.next_poll.lock().remove(&job.id);
                return;
            }
            match status {
                Ok(Status::Ready { files, name, size, .. }) => {
                    self.ok_call(&job.id, &tok);
                    self.with_current(&job.id, Some(&tok), |j, pol| {
                        if !Self::set_files(j, files, &name, size) {
                            j.apply(Event::Fail(job_error(&DebridError::unreadable(j.service, None))), pol);
                        }
                    });
                }
                Ok(Status::Working { .. }) | Ok(Status::NeedsSelection { .. }) => {}
                Ok(Status::Failed(code)) => self.on_error(&job.id, DebridError::new(job.service, code, None, None), now, Some(&tok)),
                Ok(Status::FilesGone) => self.on_error(&job.id, DebridError::new(job.service, DebridCode::Gone, None, None), now, Some(&tok)),
                Err(e) => self.on_status_error(&job.id, e, now, &tok),
            }
            return;
        }
        if !distinct_paths(&job) || (job.service == Service::Premiumize && duplicate_keys(&job)) {
            return self.on_error(&job.id, DebridError::unreadable(job.service, None), now, Some(&tok));
        }
        // A link asked for now could not be used, and the service would be asked again at every tick.
        if self.host.network_blocked() && job.children.iter().any(|c| self.host.child_state(&c.download_id) == ChildState::NeedsLink) {
            return;
        }
        if job.needs_choice() || !self.can_use_copy(&job, &tok, now).await {
            return;
        }
        for f in job.wanted_files() {
            let child = job.children.iter().find(|c| c.file_key == f.key);
            let state = child.map(|c| self.host.child_state(&c.download_id));
            match state {
                Some(ChildState::Running) | Some(ChildState::Finished) => continue,
                Some(ChildState::NeedsLink) => {
                    let did = child.map(|c| c.download_id.clone()).unwrap_or_default();
                    if self.last_refresh.lock().get(&did).map(|t| now - *t < LINK_WAIT_MS).unwrap_or(false) {
                        continue;
                    }
                    self.get_link(&job, f, Some(did), &tok, &copy_id, now).await;
                    return self.finish_links(&job.id, &tok);
                }
                // A network or stall error: the same link gets one more try, no more than every ten minutes.
                Some(ChildState::Retryable) => {
                    let did = child.map(|c| c.download_id.clone()).unwrap_or_default();
                    if self.last_refresh.lock().get(&did).map(|t| now - *t < LINK_WAIT_MS).unwrap_or(false) {
                        continue;
                    }
                    // The job was read before this step began; a cancel or disconnect may have landed since.
                    if !self.still_takes(&job.id, &tok) {
                        return;
                    }
                    self.host.retry_child(&did);
                    if !self.settle_restart(&job.id, &did, child.and_then(|child| child.transfer_instance.as_deref())) {
                        return;
                    }
                    self.with_current(&job.id, Some(&tok), |_, _| {
                        self.last_refresh.lock().insert(did, now);
                    });
                    return self.finish_links(&job.id, &tok);
                }
                // The server says the file is not at this link (404, 410, ...). The download waits for a fresh link
                // and keeps its bytes. Three in a row stop the job. A fresh link that works resets the count only
                // when the download then carries on, so the count survives the refresh below.
                Some(ChildState::LinkDead) => {
                    let did = child.map(|c| c.download_id.clone()).unwrap_or_default();
                    if !self.still_takes(&job.id, &tok) {
                        return;
                    }
                    let Some(n) = self.with_current(&job.id, Some(&tok), |j, pol| {
                        Self::record_refusal(j, pol);
                        j.link_refusals
                    }) else { return };
                    if n >= 3 {
                        return;
                    }
                    if self.host.expire_child(&did) {
                        self.last_refresh.lock().remove(&did);
                        self.get_link(&job, f, Some(did), &tok, &copy_id, now).await;
                        self.with_current(&job.id, Some(&tok), |j, _| j.link_refusals = j.link_refusals.max(n));
                    } else {
                        // Not a download that can wait for a link: start the file again.
                        if child.is_none_or(|child| self.host.cancel_unfinished_child(&job.id, child).is_err()) {
                            return self.finish_links(&job.id, &tok);
                        }
                        self.with_current(&job.id, Some(&tok), |j, _| j.children.retain(|c| c.download_id != did));
                        self.get_link(&job, f, None, &tok, &copy_id, now).await;
                    }
                    return self.finish_links(&job.id, &tok);
                }
                Some(ChildState::Broken(code)) => {
                    let je = JobError {
                        code: code.to_string(),
                        message: "A file of this transfer stopped and can't carry on. Open it to see why.".to_string(),
                        http_status: None,
                        service_code: None,
                    };
                    self.apply_current(&job.id, &tok, Event::Fail(je));
                    return;
                }
                _ => {
                    self.get_link(&job, f, None, &tok, &copy_id, now).await;
                    return self.finish_links(&job.id, &tok);
                }
            }
        }
        // A child inside its wait still has no link, so the job stays where it is.
        self.finish_links(&job.id, &tok);
    }

    /// After one link was got: when every chosen file now runs or is finished, the job moves on at once.
    fn finish_links(&self, id: &str, tok: &Token) {
        if self.get(id).is_some_and(|job| self.all_linked(&job)) {
            self.apply_current(id, tok, Event::LinkGot);
        }
    }

    /// Whether every chosen file of a ready job already runs or is finished.
    fn all_linked(&self, job: &Job) -> bool {
        let wanted = job.wanted_files();
        // Two files under one path or key would count one download twice.
        let told_apart = distinct_paths(job) && !(job.service == Service::Premiumize && duplicate_keys(job));
        job.phase == Phase::Ready && told_apart && !wanted.is_empty() && wanted.iter().all(|f| {
            job.children
                .iter()
                .find(|c| c.file_key == f.key)
                .map(|c| matches!(self.host.child_state(&c.download_id), ChildState::Running | ChildState::Finished))
                .unwrap_or(false)
        })
    }

    /// Whether a link got with `tok` may still start or refresh a download of this job: the job gets or uses links
    /// (not cancelled, taking its copy off, failed or done) and the service's key is still the one the link was got
    /// with. Called with `inner` held; the key registry is a leaf lock, so taking it here keeps the lock order.
    fn takes_links(&self, j: &Job, tok: &Token) -> bool {
        matches!(j.phase, Phase::Ready | Phase::Downloading) && self.tokens.is_current(j.service, tok)
            && self.same_account(j)
    }

    /// `takes_links` on the job as it is now.
    fn still_takes(&self, id: &str, tok: &Token) -> bool {
        self.inner.lock().jobs.get(id).map(|j| self.takes_links(j, tok)).unwrap_or(false)
    }

    /// After a host call set an existing child going again (a fresh link, or one more try on the same link): confirm,
    /// under `inner`, that the job still wants it. The host call cannot run under the lock, so a cancel or disconnect
    /// can land while it runs, and then nothing else would ever stop the download. A child the job no longer lists
    /// (a cancel or the hand-over took it) is removed, as that step would have done. A child the job still lists while
    /// the job is over (a disconnect, a failure) is held, not deleted: a disconnect keeps the files, and this one was
    /// waiting, not running, when it landed. A new key alone keeps it running: the link it took is still good.
    /// True when the child may run.
    fn settle_restart(&self, id: &str, did: &str, instance: Option<&str>) -> bool {
        enum Late {
            Keep,
            Hold,
            Remove,
        }
        let late = {
            let inner = self.inner.lock();
            match inner.jobs.get(id) {
                Some(j) if !j.children.iter().any(|c| c.download_id == did) => Late::Remove,
                Some(j) if matches!(j.phase, Phase::Ready | Phase::Downloading) => Late::Keep,
                _ => Late::Hold,
            }
        };
        match late {
            Late::Keep => true,
            Late::Hold => {
                self.host.hold_child(did);
                false
            }
            Late::Remove => {
                let _ = self.host.cancel_unfinished_child(id, &Child {
                    file_key: String::new(),
                    download_id: did.to_owned(),
                    transfer_instance: instance.map(str::to_owned),
                });
                false
            }
        }
    }

    /// Count a refusal and apply its terminal transition in the same job transaction.
    fn record_refusal(j: &mut Job, pol: &Policy) {
        j.link_refusals += 1;
        if j.link_refusals >= 3 {
            let e = DebridError::new(j.service, DebridCode::Refused, None, None);
            j.apply(Event::Fail(job_error(&e)), pol);
        }
    }

    async fn get_link(&self, job: &Job, f: &JobFile, child: Option<String>, tok: &Token, copy_id: &str, now: i64) {
        let sf = ServiceFile { id: f.service_id.clone(), path: f.path.clone(), size: f.size };
        let key = format!("{}\0{}\0{}", job.id, copy_id, f.key);
        let delayed = self.delayed.lock().get(&key).filter(|(session, _)| session.same_session(tok)).map(|(_, id)| id.clone());
        let link = match delayed {
            Some(d) => match self.client.link_delayed(tok, &d).await {
                Ok(Some(u)) => {
                    self.delayed.lock().remove(&key);
                    Ok(Link::Url(u))
                }
                Ok(None) => return,
                Err(e) => {
                    self.delayed.lock().remove(&key);
                    Err(e)
                }
            },
            None => self.client.link(job.service, tok, copy_id, &sf).await,
        };
        let url = match link {
            Ok(Link::Url(u)) => u,
            Ok(Link::Delayed(d)) => {
                self.delayed.lock().insert(key, (tok.clone(), d));
                return;
            }
            Err(e) => return self.on_error(&job.id, e, now, Some(tok)),
        };
        // The reply may come after the user cancelled the job, disconnected the account or signed in with another
        // key. The link is then dropped: nothing would ever remove a download started for a job that is over.
        if !self.still_takes(&job.id, tok) {
            return;
        }
        self.ok_call(&job.id, tok);
        match child {
            Some(did) => {
                // This predicate runs under the downloader lock. Only consult the leaf token registry.
                let current = || self.tokens.is_current(job.service, tok);
                let result = self.host.refresh_child(&did, &url, &current).await;
                // A successful host call actually restarted the child. Reconcile cancellation or disconnect
                // even when the original session can no longer publish its counters or cooldown.
                let instance = job.children.iter().find(|child| child.download_id == did)
                    .and_then(|child| child.transfer_instance.as_deref());
                if result.is_ok() && !self.settle_restart(&job.id, &did, instance) {
                    return;
                }
                self.with_current(&job.id, Some(tok), |j, pol| {
                    if !matches!(j.phase, Phase::Ready | Phase::Downloading) {
                        return;
                    }
                    match result {
                        Ok(()) => j.link_refusals = 0,
                        Err(e) if e.code == ErrorCode::FileChanged => {
                            let je = JobError {
                                code: "FILE_CHANGED".into(),
                                message: format!("{}'s copy of this file changed", job.service.display()),
                                http_status: None,
                                service_code: None,
                            };
                            j.apply(Event::Fail(je), pol);
                        }
                        // Local blocks and transport errors do not count as server refusals.
                        Err(e) if matches!(e.code, ErrorCode::Blocked | ErrorCode::Network)
                            || (e.http_status.is_none() && !matches!(e.code, ErrorCode::AuthRequired | ErrorCode::LinkRefused)) => {
                            self.last_refresh.lock().insert(did, now - LINK_WAIT_MS + LOCAL_LINK_WAIT_MS);
                            return;
                        }
                        Err(_) => Self::record_refusal(j, pol),
                    }
                    self.last_refresh.lock().insert(did, now);
                });
            }
            None => {
                let name = local_name(job, &f.path);
                let folder = child_folder(job, &f.path);
                // Reserve, start, confirm: the host call cannot run under `inner`, so the job is checked again in the
                // same lock section that registers the download. A cancel or disconnect that landed during the start
                // is seen here, and the download is removed rather than left running for a job that is over.
                let subfolder = folder.strip_prefix(&job.folder).ok().and_then(Path::to_str).filter(|p| job.keeps_own_tree() && !p.is_empty());
                match self.host.start_child(&url, &job.id, &f.key, &name, &folder.to_string_lossy(), subfolder, job.service.display()) {
                    Ok(child) => {
                        let registered = self
                            .with(&job.id, |j, _| {
                                if !self.takes_links(j, tok) {
                                    return false;
                                }
                                j.children.retain(|c| c.file_key != f.key);
                                j.children.push(child.clone());
                                true
                            })
                            .unwrap_or(false);
                        if !registered {
                            let _ = self.host.cancel_unfinished_child(&job.id, &child);
                        }
                    }
                    Err(e) => {
                        let je = JobError { code: e.code.as_str().to_string(), message: e.message, http_status: e.http_status, service_code: None };
                        self.apply_current(&job.id, tok, Event::Fail(je));
                    }
                }
            }
        }
    }

    /// BytesArrive and Finishes happen in the link downloader. Here the job learns that every chosen file is in, or
    /// that a link stopped.
    fn step_children(&self, job: &Job) {
        let job = self.reap_gone(job);
        if job.phase != Phase::Downloading {
            return;
        }
        let wanted: Vec<&JobFile> = job.wanted_files();
        let states: Vec<ChildState> = wanted
            .iter()
            .map(|f| {
                job.children
                    .iter()
                    .find(|c| c.file_key == f.key)
                    .map(|c| self.host.child_state(&c.download_id))
                    .unwrap_or(ChildState::Gone)
            })
            .collect();
        if states.iter().any(|s| !matches!(s, ChildState::Running | ChildState::Finished)) {
            self.apply(&job.id, Event::LinkStopped);
        } else if !states.is_empty() && states.iter().all(|s| *s == ChildState::Finished) {
            self.apply(&job.id, Event::ChildrenFinished);
        }
    }

    /// A fresh account check cannot establish who created a pre-existing copy.
    fn has_removal_proof(job: &Job) -> bool {
        job.service != Service::DebridLink && job.added_by_maglev && !job.sent && !job.retained_selection
            && job.service_id.as_deref().is_some_and(|s| !s.trim().is_empty())
            && Self::job_owner(job).is_some_and(|s| !s.trim().is_empty())
    }

    /// Read identity and key under the same lock as set_token. An old poll must never
    /// send its transfer ID with a replacement account's key.
    fn removal_token(&self, job: &Job) -> Option<Token> {
        let inner = self.inner.lock();
        let live = inner.jobs.get(&job.id)?;
        if live.phase != job.phase || live.service != job.service || live.service_id != job.service_id
            || live.account_id != job.account_id || live.premiumize_account != job.premiumize_account
            || !Self::has_removal_proof(live)
            || (live.phase == Phase::Cleaning && !self.policy().remove_done) || !self.same_account(live) {
            return None;
        }
        self.token(live.service)
    }

    /// The service confirmed that it deleted `copy_id`, which `job` held when the request left. The answer is about that
    /// one transfer on that one account. "Send again" can have moved its receipt to the job's history by now, and the
    /// job can hold another transfer. True when `live` still holds the deleted one.
    fn settle_receipt(job: &Job, live: &mut Job, copy_id: &str) -> bool {
        let Some(owner) = Self::job_owner(job) else { return false };
        live.retained_copies.retain(|c| c.service_id.as_deref() != Some(copy_id) || c.account_id.as_deref() != Some(owner));
        live.service == job.service && live.added_by_maglev && live.service_id.as_deref() == Some(copy_id)
            && Self::job_owner(live) == Some(owner)
    }

    /// RemoveCopy. A copy Maglev did not add stays. Without a usable key nothing is sent.
    async fn step_remove(&self, job: &Job, now: i64) {
        if job.phase == Phase::Cancelling {
            for c in &job.children {
                let _ = self.host.cancel_unfinished_child(&job.id, c);
            }
        }
        // Leave the seedbox alone even if stale job data asks for remote cleanup.
        // A lookup by hash would disclose a restricted source even during cleanup.
        if job.service == Service::DebridLink || check_debrid_source(&job.source).is_err() {
            self.apply(&job.id, Event::RemoveSkipped);
            return;
        }
        let Some(tok) = self.removal_token(job) else {
            self.apply(&job.id, Event::RemoveSkipped);
            return;
        };
        let svc = job.service;
        if svc == Service::Premiumize && matches!(job.phase, Phase::Cleaning | Phase::Cancelling) {
            // Finished in private staging only proves the HTTP leg. Kotlin publishes to SAF
            // later and Rust gets no delivery receipt. Check here even for restored cleanup.
            let delivery = job.phase == Phase::Cleaning || !job.children.is_empty();
            let unreadable = job.error.as_ref().is_some_and(|e| e.code == "DEBRID_UNKNOWN");
            if (job.phase == Phase::Cleaning && !self.policy().remove_done)
                || unreadable || duplicate_keys(job) || (delivery && !direct_destination(&job.folder))
            {
                self.apply(&job.id, Event::RemoveSkipped);
                return;
            }
        }
        // A request without a receipt may have matched a copy the user already had.
        // Never turn a lookup by hash into permission to delete it.
        if job.sent {
            self.apply(&job.id, Event::RemoveSkipped);
            return;
        }
        let Some(copy_id) = job.service_id.clone().filter(|_| job.added_by_maglev) else {
            self.apply(&job.id, Event::Removed);
            return;
        };
        let creator = job.premiumize_account.as_deref().filter(|_| job.added_by_maglev);
        let allow = || job.phase != Phase::Cleaning || self.policy().remove_done;
        let current = || self.removal_token(job).is_some_and(|current| current.same_session(&tok));
        match self.client.remove(svc, &tok, &copy_id, creator, self.tokens, &current, allow).await {
            Err(e) if svc == Service::Premiumize && e.code == DebridCode::OtherAccount => {
                self.apply_current(&job.id, &tok, Event::RemoveSkipped);
            }
            Ok(()) => {
                // Disconnect can finish the job while the delete is in flight. Its answer
                // still settles this exact receipt, even after the session has ended.
                self.with(&job.id, |j, pol| {
                    if !Self::settle_receipt(job, j, &copy_id) {
                        return;
                    }
                    if self.tokens.is_current(svc, &tok) {
                        Self::clear_backoff(j);
                    }
                    if !j.apply(Event::Removed, pol) {
                        j.retire_copy();
                    }
                });
            }
            // The old request lost permission. Let the next poll use the live
            // phase and policy without charging a failure to a replacement.
            Err(e) if e.code == DebridCode::OtherAccount => {}
            Err(e) => self.on_remove_error(job, e, now, &tok),
        }
    }

    /// A removal that failed. A rejected key and a service that is away are handled like any other call, for as long as
    /// it takes. Any other answer is tried again with a growing wait, and a copy that is still there at the end is
    /// recorded so the app can say so: after `REMOVE_TRIES` answers of the service itself (an email confirmation, a
    /// refused network), or after `REMOVE_PAGE_TRIES` pages from something in between, which say nothing about the
    /// copy. A copy taken only to look has no such end: it is never asked about while it is still on the service.
    fn on_remove_error(&self, job: &Job, e: DebridError, now: i64, tok: &Token) {
        let give_up = |j: &mut Job, pol: &Policy| {
            Self::clear_backoff(j);
            j.apply(Event::Removed, pol);
            j.still_on_service = true;
        };
        match e.code {
            DebridCode::Unavailable if e.is_from_between() => {
                self.with_current(&job.id, Some(tok), |j, pol| {
                    j.remove_pages += 1;
                    if j.remove_pages >= REMOVE_PAGE_TRIES && j.phase != Phase::Dropping {
                        give_up(j, pol);
                    } else {
                        self.transient(j, &e, now);
                    }
                });
            }
            DebridCode::SignIn | DebridCode::Unavailable => self.on_error(&job.id, e, now, Some(tok)),
            _ => {
                self.with_current(&job.id, Some(tok), |j, pol| {
                    j.failures += 1;
                    if j.failures >= REMOVE_TRIES && j.phase != Phase::Dropping {
                        give_up(j, pol);
                    } else {
                        j.retry_at_ms = Some(now + i64::from(j.failures.min(5)) * 60_000);
                    }
                });
            }
        }
    }

    #[cfg(test)]
    fn note_account(&self, svc: Service, account_id: &str) {
        self.note_account_for(svc, &self.token(svc).unwrap(), account_id);
    }

    /// Finish an account refresh only for the session that asked for it.
    pub fn note_account_for(&self, svc: Service, key: &Token, account_id: &str) {
        let pol = self.policy();
        let mut inner = self.inner.lock();
        if account_id.trim().is_empty() || !self.tokens.is_current(svc, key) {
            return;
        }
        if let Some(account) = self.accounts.lock().get_mut(&svc).filter(|account| account.token.same_session(key)) {
            account.id = account_id.to_string();
        } else {
            return;
        }
        if self.reconcile_job_owners(&mut inner, svc, account_id, &pol) {
            self.save_locked(&inner);
        }
    }

    /// Keep jobs for the same account and mark jobs owned by a different account.
    fn reconcile_job_owners(&self, inner: &mut Inner, svc: Service, account_id: &str, pol: &Policy) -> bool {
        let mut changed = false;
        for j in inner.jobs.values_mut().filter(|j| j.service == svc && !j.phase.is_over()) {
            if Self::job_owner(j) == Some(account_id) {
                continue;
            }
            // Released versions could save a job before they knew the account. Say that instead of blaming another one.
            let code = if Self::job_owner(j).is_some() { DebridCode::OtherAccount } else { DebridCode::AccountUnknown };
            let e = job_error(&DebridError::new(svc, code, None, None));
            let event = if j.phase.is_removing() { Event::RemoveSkipped } else { Event::OtherAccount(e) };
            changed |= j.apply(event, pol);
        }
        changed
    }

    /// True when a job that is not over already holds this torrent.
    pub fn has_hash(&self, hash: &str) -> bool {
        self.inner.lock().jobs.values().any(|j| j.infohash == hash.to_ascii_lowercase() && !j.phase.is_over())
    }

    /// True when a job still fetches this torrent itself: not over, and not `cancelling`. A job that handed the
    /// torrent to the torrent engine is `cancelling` until its copy is off the service; the torrent is the
    /// engine's from the hand-over on, so it doesn't count here.
    pub fn owns_hash(&self, hash: &str) -> bool {
        let hash = hash.to_ascii_lowercase();
        self.inner
            .lock()
            .jobs
            .values()
            .any(|j| j.infohash == hash && !j.phase.is_over() && j.phase != Phase::Cancelling)
    }

    // ---- what the app sees -----------------------------------------------------------------------------------

    /// `debridJobs` of the snapshot. Reading it marks the screen as watched, so the poller speeds up for a while.
    pub fn snapshots(&self, now_ms: i64) -> Vec<Value> {
        self.viewed_ms.store(now_ms, Ordering::Relaxed);
        let inner = self.inner.lock();
        let pol = self.policy();
        // A completed transfer may have been sent again while it was idle.
        let active: HashSet<_> = inner.jobs.values().filter(|j| !j.phase.is_over()).map(|j| &j.infohash).collect();
        let mut jobs: Vec<&Job> = inner.jobs.values().collect();
        jobs.sort_by(|a, b| a.added_at.cmp(&b.added_at).then_with(|| a.id.cmp(&b.id)));
        jobs.into_iter()
            .map(|j| {
                let phase = if j.phase == Phase::Cancelled { "cancelled" } else { j.phase_name() };
                let in_flight = j.sent && self.busy.lock().contains(&j.id);
                // Its copy can come off only once the service has said whose key this is.
                let removal_held = j.phase.is_removing() && self.is_checking(j.service);
                // A create with no answer, or whose torrent is in the service's queue, waiting for its lookup. Premiumize
                // has none.
                let queued = j.retry_at_ms.filter(|_| j.there_answers > 0);
                let check_at = j.settle_at_ms.max(queued)
                    .filter(|at| j.phase == Phase::Adding && !in_flight && j.service != Service::Premiumize && *at > now_ms);
                let selected = j.chosen.as_ref().map(|keys| keys.iter().collect::<HashSet<_>>());
                let implicit_single = j.implicit_single();
                let mut children = HashMap::new();
                for child in &j.children {
                    children.entry(&child.file_key).or_insert(&child.download_id);
                }
                let files: Vec<Value> = j
                    .files
                    .iter()
                    .map(|f| {
                        let chosen = selected.as_ref().map_or(implicit_single, |keys| keys.contains(&f.key));
                        let download_id = children.get(&f.key);
                        json!({ "key": f.key, "path": f.path, "size": f.size, "chosen": chosen, "download_id": download_id })
                    })
                    .collect();
                json!({
                    "id": j.id,
                    "service": j.service.as_str(),
                    "name": j.name,
                    "phase": phase,
                    "cloud_progress": j.cloud_progress,
                    "no_peers": j.no_peers,
                    "files": files,
                    "total_size": j.total_size,
                    "error": j.error.as_ref().map(|e| json!({ "code": e.code, "message": e.message })),
                    "retry_at_ms": j.retry_at_ms,
                    "private_discovery": crate::source::restricted_magnet(&j.source),
                    "add_check_at_ms": check_at,
                    "waiting_for_answer": (j.phase != Phase::Adding && in_flight) || removal_held,
                    "on_service": j.may_have_copy(),
                    "still_on_service": j.still_on_service || !j.retained_copies.is_empty(),
                    "added_by_maglev": j.added_by_maglev,
                    "can_add_files": self.can_extend(j, &pol) && (!j.phase.is_over() || !active.contains(&j.infohash)),
                    "retained_selection": j.retained_selection,
                    "added_at": j.added_at,
                    "folder": j.folder,
                })
            })
            .collect()
    }

    /// Entries of the job file this version can't read. They may hold a job of a newer version, folder included.
    pub fn unread(&self) -> usize {
        self.inner.lock().kept.len()
    }

    /// `debridAccounts` of the snapshot: Kotlin learns about a bad key here and saves the mark. `unfinished` counts the
    /// service's files still coming down, so the Disconnect question can say how many stay; `still_on_service` counts
    /// the copies left on the accounts used with it, including those from before a "Send again". Only the number is
    /// shown: whose account a copy is on stays private.
    pub fn account_states(&self) -> Vec<Value> {
        // Copied out first: the registry is a leaf lock, and the children's states come
        // from the host, which is never called under `inner`.
        let bad: HashSet<Service> = self.bad_services().into_iter().collect();
        let checking = self.checking.lock().clone();
        let per_service: Vec<(Service, Vec<String>, usize)> = {
            let inner = self.inner.lock();
            Service::ALL
                .into_iter()
                .map(|s| {
                    let jobs: Vec<&Job> = inner.jobs.values().filter(|j| j.service == s).collect();
                    let kids = jobs.iter().flat_map(|j| j.children.iter().map(|c| c.download_id.clone())).collect();
                    (s, kids, Self::left_on_service(&jobs))
                })
                .collect()
        };
        per_service
            .into_iter()
            .filter_map(|(s, kids, left)| {
                let unfinished = kids
                    .iter()
                    .filter(|d| !matches!(self.host.child_state(d), ChildState::Finished | ChildState::Gone))
                    .count();
                let signed_in = self.has_token(s);
                if !(signed_in || bad.contains(&s) || checking.contains(&s) || unfinished > 0 || left > 0) {
                    return None;
                }
                let state = if bad.contains(&s) {
                    "sign_in"
                } else if signed_in {
                    "ok"
                } else if checking.contains(&s) {
                    "checking"
                } else {
                    "disconnected"
                };
                let mut v = json!({ "service": s.as_str(), "state": state, "unfinished": unfinished, "still_on_service": left });
                // What Rust learned about the plan after a refusal: Kotlin keeps its saved copy in step with it.
                if let Some(p) = self.plan_of(s) {
                    v["plan"] = json!(super::signin::plan_name(p));
                }
                Some(v)
            })
            .collect()
    }

    /// One copy can be on record twice: a second job for the same torrent finds the copy the first one left, and a
    /// receipt carried over from an older version can name the copy its job still holds. Count each known one once.
    fn left_on_service(jobs: &[&Job]) -> usize {
        let mut known = HashSet::new();
        let mut unknown = 0;
        for j in jobs {
            let held = j.still_on_service.then(|| (Self::job_owner(j), j.service_id.as_deref()));
            let kept = j.retained_copies.iter().map(|c| (c.account_id.as_deref(), c.service_id.as_deref()));
            for receipt in held.into_iter().chain(kept).collect::<HashSet<_>>() {
                match receipt {
                    (Some(owner), Some(id)) => { known.insert((owner, id)); }
                    // Without both, nothing shows that two records mean the same copy.
                    _ => unknown += 1,
                }
            }
        }
        known.len() + unknown
    }

    pub fn client(&self) -> &Arc<Client> {
        &self.client
    }

    /// Puts a job in the store as it is, for the engine's tests.
    #[cfg(test)]
    pub(crate) fn insert_for_test(&self, job: Job) {
        let mut inner = self.inner.lock();
        inner.jobs.insert(job.id.clone(), job);
        self.save_locked(&inner);
    }

    pub fn retry_wait(attempt: u32) -> Duration {
        retry_delay(attempt, None, 0.0)
    }
}

#[cfg(test)]
mod tests {
    use super::super::client::fake::Fake;
    use super::*;

    const HASH: &str = "0123456789abcdef0123456789abcdef01234567";
    const MAGNET: &str = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567";
    const KEY: &str = "fixture-key-not-real";
    const LINK: &str = "https://cdn.example.test/dl/secret-link-123";

    #[derive(Default)]
    struct FakeHost {
        children: Mutex<HashMap<String, ChildState>>,
        started: Mutex<Vec<(String, String, String, String, Option<String>)>>,
        /// The file name each started download was given.
        names: Mutex<Vec<String>>,
        refreshed: Mutex<Vec<String>>,
        removed: Mutex<Vec<String>>,
        finish_during_state_read: Mutex<HashSet<String>>,
        torrents: Mutex<Vec<String>>,
        retried: Mutex<Vec<String>>,
        expired: Mutex<Vec<String>>,
        orphans: Mutex<Vec<(String, String, String)>>,
        refresh_error: Mutex<Option<ErrorCode>>,
        /// Wi-Fi only or VPN only holds the downloads.
        blocked: AtomicBool,
        on_refresh_reply: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
        start_error: Mutex<Option<ErrorCode>>,
        /// Job ids of downloads, as the downloads list holds them: `release_children` clears the ones it rejects.
        owners: Mutex<HashMap<String, String>>,
        /// Called inside `add_torrent`, standing in for the engine's own locks.
        on_add_torrent: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
        /// Called inside `start_child` once the download exists: a tap that lands while the download is being made.
        on_start_child: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
        /// Called inside `refresh_child` and `retry_child` once the download runs again: a tap that lands while the
        /// host is still busy with it.
        on_restart_child: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
        before_cancel_child: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
        held: Mutex<Vec<String>>,
        child_instances_override: Mutex<BTreeMap<String, String>>,
    }

    impl FakeHost {
        fn restarted(&self) {
            if let Some(f) = self.on_restart_child.lock().as_ref() {
                f();
            }
        }
    }

    impl Host for FakeHost {
        #[allow(clippy::too_many_arguments)]
        fn start_child(&self, url: &str, job_id: &str, file_key: &str, name: &str, folder: &str, subfolder: Option<&str>, _service: &str) -> Result<Child, EngineError> {
            if let Some(code) = *self.start_error.lock() {
                if let Some(f) = self.on_start_child.lock().as_ref() {
                    f();
                }
                return Err(EngineError::new(code, "start failed"));
            }
            let id = format!("dl_{}", self.children.lock().len() + 1);
            self.children.lock().insert(id.clone(), ChildState::Running);
            self.names.lock().push(name.to_string());
            self.started.lock().push((url.to_string(), job_id.to_string(), file_key.to_string(), folder.to_string(), subfolder.map(str::to_string)));
            if let Some(f) = self.on_start_child.lock().as_ref() {
                f();
            }
            Ok(Child { file_key: file_key.to_owned(), download_id: id, transfer_instance: None })
        }
        fn refresh_child<'a>(
            &'a self, download_id: &'a str, _url: &'a str, current: &'a (dyn Fn() -> bool + Sync),
        ) -> BoxFut<'a, Result<(), EngineError>> {
            self.refreshed.lock().push(download_id.to_string());
            let fail = *self.refresh_error.lock();
            Box::pin(async move {
                if let Some(f) = self.on_refresh_reply.lock().as_ref() {
                    f();
                }
                if !current() {
                    return Err(EngineError::new(ErrorCode::InvalidState, "Session changed"));
                }
                if fail.is_none() {
                    self.children.lock().insert(download_id.to_string(), ChildState::Running);
                    self.restarted();
                }
                if fail == Some(ErrorCode::FileChanged) {
                    self.children.lock().insert(download_id.into(), ChildState::Broken("FILE_CHANGED"));
                }
                match fail {
                    Some(code) => Err(EngineError::new(code, "refused")),
                    None => Ok(()),
                }
            })
        }
        fn network_blocked(&self) -> bool {
            self.blocked.load(Ordering::SeqCst)
        }
        fn child_state(&self, id: &str) -> ChildState {
            let before = self.children.lock().get(id).copied().unwrap_or(ChildState::Gone);
            if self.finish_during_state_read.lock().remove(id) {
                self.children.lock().insert(id.to_string(), ChildState::Finished);
            }
            before
        }
        fn cancel_unfinished_child(&self, _job_id: &str, child: &Child) -> Result<(), EngineError> {
            if let Some(before) = self.before_cancel_child.lock().take() {
                before();
            }
            let id = &child.download_id;
            if let Some(current) = self.child_instances_override.lock().get(id) {
                crate::transfer_instance::require(Some(current), child.transfer_instance.as_deref().unwrap_or_default())?;
            }
            if self.finish_during_state_read.lock().remove(id) {
                self.children.lock().insert(id.to_string(), ChildState::Finished);
            }
            let mut children = self.children.lock();
            match children.get(id) {
                Some(ChildState::Finished) => Err(EngineError::new(ErrorCode::InvalidState, "This download has finished")),
                None | Some(ChildState::Gone) => Err(EngineError::not_found()),
                _ => {
                    children.remove(id);
                    self.removed.lock().push(id.to_string());
                    Ok(())
                }
            }
        }
        fn add_torrent(&self, source: &str, _folder: &str) -> Result<String, EngineError> {
            if let Some(f) = self.on_add_torrent.lock().as_ref() {
                f();
            }
            self.torrents.lock().push(source.to_string());
            Ok("t1".into())
        }
        fn release_children(&self, keep: &dyn Fn(&str) -> bool) {
            self.owners.lock().retain(|_, job| keep(job));
        }
        fn children_of(&self, job_id: &str) -> Vec<Child> {
            self.orphans.lock().iter().filter(|o| o.0 == job_id)
                .map(|o| Child { file_key: o.2.clone(), download_id: o.1.clone(), transfer_instance: None })
                .collect()
        }
        fn child_instances(&self, _job_id: &str) -> BTreeMap<String, Option<String>> {
            self.child_instances_override.lock().iter().map(|(id, token)| (id.clone(), Some(token.clone()))).collect()
        }
        fn retry_child(&self, id: &str) {
            self.children.lock().insert(id.to_string(), ChildState::Running);
            self.retried.lock().push(id.to_string());
            self.restarted();
        }
        fn hold_child(&self, id: &str) {
            self.held.lock().push(id.to_string());
        }
        fn expire_child(&self, id: &str) -> bool {
            let mut c = self.children.lock();
            if c.get(id) == Some(&ChildState::LinkDead) {
                c.insert(id.to_string(), ChildState::NeedsLink);
                self.expired.lock().push(id.to_string());
                true
            } else {
                false
            }
        }
    }

    struct Rig {
        jobs: Arc<DebridJobs>,
        net: Arc<Fake>,
        host: Arc<FakeHost>,
        dir: PathBuf,
        tokens: &'static Tokens,
    }

    fn tmp(name: &str) -> PathBuf {
        // Several cases use the same scenario name in parallel. Only reuse a directory via rig_in.
        static NEXT: AtomicU64 = AtomicU64::new(0);
        loop {
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            let d = std::env::temp_dir().join(format!("maglev-debrid-jobs-{name}-{}-{id}", std::process::id()));
            match std::fs::create_dir(&d) {
                Ok(()) => return d,
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => panic!("cannot create job fixture: {e}"),
            }
        }
    }

    #[test]
    fn repeated_fixture_names_have_independent_saved_jobs() {
        let first = tmp("parallel");
        std::fs::write(first.join("saved"), b"first").unwrap();
        let second = tmp("parallel");
        assert_ne!(first, second);
        assert_eq!(std::fs::read(first.join("saved")).unwrap(), b"first");
        assert!(!second.join("saved").exists());
    }

    fn rig_in(dir: PathBuf, settings: Settings) -> Rig {
        let tokens = Box::leak(Box::new(Tokens::default()));
        rig_with_tokens(dir, settings, tokens)
    }

    fn rig_with_tokens(dir: PathBuf, settings: Settings, tokens: &'static Tokens) -> Rig {
        let net = Arc::new(Fake::default());
        let host = Arc::new(FakeHost::default());
        let jobs = DebridJobs::load(&dir, &dir.join("dl"), host.clone(), Arc::new(Client::new(net.clone())), tokens, settings, 100);
        Rig { jobs, net, host, dir, tokens }
    }

    // Ordinary fixtures start with a verified sign-in. rig_in simulates a cold process.
    fn rig(name: &str) -> Rig {
        let r = rig_in(tmp(name), Settings::default());
        r
    }

    #[test]
    fn news_treats_unreadable_jobs_as_busy_without_running_the_poller() {
        let dir = tmp("news-unknown");
        std::fs::write(store::path_in(&dir), b"{").unwrap();
        let r = rig_in(dir, Settings::default());
        assert!(r.jobs.news_busy());
        assert!(!r.jobs.has_work());
    }

    fn only_job(r: &Rig) -> Job {
        r.jobs.inner.lock().jobs.values().next().cloned().unwrap()
    }

    fn saved_restore_job(name: &str, owner: Option<&str>, phase: Phase) -> Rig {
        let r = rig(name);
        let mut job = Job::new("persisted-job".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        job.account_id = owner.map(str::to_string);
        job.phase = phase;
        job.service_id = Some("42".into());
        job.added_by_maglev = true;
        r.jobs.insert_for_test(job);
        r
    }

    #[tokio::test]
    async fn cancellation_retains_a_child_that_finishes_during_the_state_check() {
        for during_poll in [false, true] {
            let r = rig("finish-before-cancel");
            r.jobs.set_token(Service::TorBox, KEY);
            let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
            set_downloading(&r, &id, &["movie"], &[("movie", "dl_1")]);
            r.jobs.with(&id, |j, _| j.added_by_maglev = false);
            r.host.children.lock().insert("dl_1".into(), ChildState::Running);
            r.host.finish_during_state_read.lock().insert("dl_1".into());
            if during_poll {
                r.jobs.with(&id, |j, _| j.phase = Phase::Cancelling);
                r.jobs.step_remove(&only_job(&r), 100).await;
            } else {
                r.jobs.cancel(&id).unwrap();
            }
            assert!(r.host.removed.lock().is_empty(), "during_poll={during_poll}");
            assert_eq!(r.host.child_state("dl_1"), ChildState::Finished);
            assert_eq!(only_job(&r).children[0].download_id, "dl_1");
        }
    }

    #[test]
    fn transfer_instance_debrid_cancel_reports_a_child_that_finishes_after_acceptance() {
        let r = rig("debrid-cancel-late-finish");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let child = "dl_1";
        set_downloading(&r, &id, &["movie"], &[("movie", child)]);
        r.host.children.lock().insert(child.into(), ChildState::Running);
        r.host.child_instances_override.lock().insert(child.into(), "original".into());
        r.host.finish_during_state_read.lock().insert(child.into());
        let expected = BTreeMap::from([(child.to_owned(), "original".into())]);

        let outcome = r.jobs.cancel_selected(&id, &expected).unwrap();
        assert_eq!(outcome.finished_children, [child]);
        assert!(!outcome.children_unconfirmed);
        assert_eq!(r.host.child_state(child), ChildState::Finished);
        assert!(r.host.removed.lock().is_empty());
    }

    #[tokio::test]
    async fn transfer_instance_debrid_confirmation_and_recovered_worker_preserve_replacement() {
        let r = rig("debrid-cancel-instance");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let child = "dl_1";
        set_downloading(&r, &id, &["movie"], &[("movie", child)]);
        r.jobs.with(&id, |j, _| {
            j.added_by_maglev = false;
            j.children[0].transfer_instance = Some("original".into());
        });
        r.host.children.lock().insert(child.into(), ChildState::Running);
        let expected = BTreeMap::from([(child.to_owned(), "original".into())]);
        r.host.child_instances_override.lock().insert(child.into(), "replacement".into());
        assert_eq!(r.jobs.cancel_selected(&id, &expected).unwrap_err().code, ErrorCode::StaleTransfer);
        assert_eq!(only_job(&r).phase, Phase::Downloading);

        r.host.child_instances_override.lock().insert(child.into(), "original".into());
        let host = r.host.clone();
        *r.host.before_cancel_child.lock() = Some(Box::new(move || {
            host.child_instances_override.lock().insert(child.into(), "replacement".into());
        }));
        let outcome = r.jobs.cancel_selected(&id, &expected).unwrap();
        assert!(outcome.children_unconfirmed, "accepted cancellation must report the rejected child");
        assert!(outcome.finished_children.is_empty());
        assert!(r.host.removed.lock().is_empty());
        let resumed = rig_in(r.dir.clone(), Settings::default());
        resumed.host.children.lock().insert(child.into(), ChildState::Running);
        resumed.host.child_instances_override.lock().insert(child.into(), "replacement".into());
        let saved = only_job(&resumed);
        assert_eq!(saved.phase, Phase::Cancelling);
        assert_eq!(saved.children[0].transfer_instance.as_deref(), Some("original"));
        resumed.jobs.step_remove(&saved, 100).await;
        assert!(resumed.host.removed.lock().is_empty());
        assert_eq!(resumed.host.child_state(child), ChildState::Running);
    }

    #[test]
    fn cancellation_forgets_a_child_that_is_already_absent() {
        let r = rig("cancel-already-gone");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["movie"], &[("movie", "dl_gone")]);
        r.jobs.cancel(&id).unwrap();
        assert!(only_job(&r).children.is_empty());
    }

    #[test]
    fn premiumize_cleanup_accepts_its_verified_saved_owner_without_a_duplicate_owner_field() {
        let mut job = Job::new("id".into(), Service::Premiumize, MAGNET.into(), HASH.into(), 1);
        job.added_by_maglev = true;
        job.service_id = Some("copy".into());
        job.premiumize_account = Some("101".into());
        assert!(job.account_id.is_none());
        assert!(DebridJobs::has_removal_proof(&job));
    }

    #[tokio::test]
    async fn premiumize_cleanup_restores_verified_copy_owner_and_checks_live_account() {
        for (reply, expected) in [(PM_A, 1), (PM_B, 0)] {
            let r = rig("pm-only-owner");
            r.jobs.restore_account(Service::Premiumize, KEY, "101").unwrap();
            let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Cleaning;
                j.added_by_maglev = true;
                j.service_id = Some("t".into());
                j.account_id = None;
                j.premiumize_account = Some("101".into());
                j.folder = "/storage/emulated/0/Download/Maglev".into();
            });
            let resumed = rig_in(r.dir, Settings::default());
            resumed.jobs.restore_account(Service::Premiumize, KEY, "101").unwrap();
            pm_remove(&resumed, reply, 0, expected).await;
            assert_eq!(resumed.net.count("premiumize.account"), 1);
        }
    }

    #[tokio::test]
    async fn ambiguous_uncached_add_asks_without_deleting_or_submitting_again() {
        let r = rig("ambiguous-ask");
        r.jobs.restore_account(Service::AllDebrid, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        // The list held this ID before the upload, without its hash: the lookup misses it, and it is the user's.
        r.net.on("alldebrid.magnet_status", AD_NO_HASH);
        r.net.on("alldebrid.magnet_status", AD_NO_HASH);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        ticks(&r, 2).await;
        let job = only_job(&r);
        assert_eq!(job.phase, Phase::Ask);
        assert_eq!(job.service_id.as_deref(), Some("77"));
        assert!(!job.added_by_maglev);
        assert_eq!(r.net.count("alldebrid.magnet_delete"), 0);
        assert_eq!(r.net.count("alldebrid.magnet_upload"), 1);
        let resumed = rig_in(r.dir, Settings::default());
        resumed.jobs.restore_account(Service::AllDebrid, KEY, "owner").unwrap();
        assert_eq!(only_job(&resumed).phase, Phase::Ask);
        assert_eq!(only_job(&resumed).service_id.as_deref(), Some("77"));
        resumed.jobs.approve(&id).unwrap();
        assert_eq!(only_job(&resumed).phase, Phase::Cloud);
        assert_eq!(only_job(&resumed).service_id.as_deref(), Some("77"));
        assert_eq!(resumed.net.count("alldebrid.magnet_upload"), 0);
    }

    #[tokio::test]
    async fn offcloud_ambiguous_uncached_add_asks_and_keeps_the_transfer() {
        let r = rig("offcloud-ambiguous-ask");
        r.jobs.restore_account(Service::Offcloud, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, Service::Offcloud, AddOptions::default(), 100).unwrap();
        // The history held this request before the add, without its link: the lookup misses it, and it is the user's.
        let listed = r#"[{"requestId":"5f1a2b","fileName":"movie","status":"created"}]"#;
        r.net.on("offcloud.history", listed);
        r.net.on("offcloud.history", listed);
        r.net.on("offcloud.cloud", &format!(r#"{{"requestId":"5f1a2b","fileName":"movie","status":"created","originalLink":"{MAGNET}"}}"#));
        ticks(&r, 2).await;
        let job = only_job(&r);
        assert_eq!(job.phase, Phase::Ask);
        assert_eq!(job.service_id.as_deref(), Some("5f1a2b"));
        assert!(!job.added_by_maglev);
        assert_eq!(r.net.count("offcloud.remove"), 0);
        r.jobs.approve(&id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Cloud);
        assert_eq!(only_job(&r).service_id.as_deref(), Some("5f1a2b"));
        assert_eq!(r.net.count("offcloud.cloud"), 1);
    }

    #[test]
    fn stale_non_premiumize_add_keeps_the_reference_but_not_its_metadata() {
        let r = rig("late-ambiguous-name");
        let svc = Service::AllDebrid;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        let old = r.jobs.token(svc).unwrap();
        assert!(r.jobs.begin_add(&id, &old, 0).is_some());
        r.jobs.commit_account(svc, "replacement", "owner", Plan::Unknown, || true).unwrap();
        let copy = super::super::client::Copy { id: "77".into(), ready: false, name: "stale name".into(), size: 42 };
        assert!(r.jobs.on_added(&id, copy, false, None, &old));
        let job = only_job(&r);
        assert_eq!(job.service_id.as_deref(), Some("77"));
        assert!(!job.added_by_maglev);
        assert_eq!(job.phase, Phase::Adding);
        assert!(job.name.is_empty() && job.total_size.is_none());
    }

    #[tokio::test]
    async fn premiumize_inventory_miss_does_not_prove_creation() {
        let r = rig("pm-ambiguous-create");
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.cache_check", PM_MISS);
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"raced"}"#);
        ticks(&r, 3).await;
        let job = only_job(&r);
        assert_eq!(job.service_id.as_deref(), Some("raced"));
        assert!(!job.added_by_maglev);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
    }

    #[tokio::test]
    async fn create_owner_resend_waits_for_the_first_reply_and_retains_its_owner() {
        let r = rig("foreign-pending");
        let svc = Service::TorBox;
        r.jobs.restore_account(svc, KEY, "A").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        let token = r.tokens.get(svc).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Adding);
        assert!(r.jobs.busy.lock().insert(id.clone()));
        assert!(r.jobs.begin_add(&id, &token, 0).is_some());
        r.jobs.restore_account(svc, "other-key", "B").unwrap();
        assert!(r.jobs.resend(&id).is_err());
        r.jobs.advance(&id, 100_000).await;
        assert!(r.net.log.lock().is_empty());
        let copy = super::super::client::Copy { id: "42".into(), ready: false, name: String::new(), size: 0 };
        assert!(r.jobs.on_added(&id, copy, true, None, &token));
        assert!(r.jobs.busy.lock().remove(&id));
        assert_eq!(only_job(&r).phase, Phase::Failed);
        r.jobs.resend(&id).unwrap();
        let resumed = rig_in(r.dir, Settings::default());
        let job = only_job(&resumed);
        assert_eq!(job.account_id.as_deref(), Some("B"));
        assert!(job.service_id.is_none() && !job.added_by_maglev);
        let saved = serde_json::to_value(job).unwrap();
        assert_eq!(saved["retained_copies"][0]["account_id"], "A");
        assert_eq!(saved["retained_copies"][0]["service_id"], "42");
        let snapshot = &resumed.jobs.snapshots(100_000)[0];
        assert_eq!(snapshot["still_on_service"], true);
        assert!(snapshot.get("retained_copies").is_none());
        resumed.jobs.with(&id, |j, _| { j.phase = Phase::Done; j.finished_at = 100; });
        resumed.jobs.prune(30 * 86_400);
        assert!(resumed.jobs.get(&id).is_some());
        resumed.jobs.forget(&id).unwrap();
        assert!(resumed.jobs.get(&id).is_none());
    }

    #[tokio::test]
    async fn create_owner_restart_only_removes_a_confirmed_copy() {
        for legacy in [false, true] {
            let r = rig(if legacy { "legacy-receipt" } else { "confirmed-receipt" });
            let svc = Service::TorBox;
            r.jobs.set_token(svc, KEY);
            let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
            let token = r.tokens.get(svc).unwrap();
            r.jobs.with(&id, |j, _| j.phase = Phase::Adding);
            assert!(r.jobs.begin_add(&id, &token, 0).is_some());
            r.jobs.cancel(&id).unwrap();
            let copy = super::super::client::Copy { id: "42".into(), ready: false, name: String::new(), size: 0 };
            assert!(r.jobs.on_added(&id, copy, true, None, &token));
            if legacy {
                let path = store::path_in(&r.dir);
                let mut disk: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
                let row = disk["jobs"][0].as_object_mut().unwrap();
                row.remove("creation_confirmed");
                row.insert("added_by_maglev".into(), json!(true));
                std::fs::write(path, serde_json::to_vec(&disk).unwrap()).unwrap();
            }
            let resumed = rig_in(r.dir, Settings::default());
            resumed.jobs.set_token(svc, KEY);
            resumed.net.on("torbox.controltorrent", TB_OK);
            resumed.jobs.advance(&id, 100_000).await;
            assert_eq!(resumed.net.count("torbox.controltorrent"), if legacy { 0 } else { 1 }, "legacy={legacy}");
            let again = rig_in(resumed.dir, Settings::default());
            assert_eq!(again.jobs.snapshots(100_000)[0]["still_on_service"], legacy);
            if legacy {
                let job = only_job(&again);
                assert_eq!(job.retained_copies[0].service_id.as_deref(), Some("42"));
                assert!(!job.added_by_maglev);
            }
        }
    }

    #[tokio::test]
    async fn create_owner_disconnect_waits_for_reply_before_forget() {
        let r = rig("disconnect-forget");
        let svc = Service::TorBox;
        r.jobs.set_token(svc, KEY);
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        let token = r.tokens.get(svc).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Adding);
        assert!(r.jobs.busy.lock().insert(id.clone()));
        assert!(r.jobs.begin_add(&id, &token, 0).is_some());
        r.jobs.set_token(svc, "");
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert!(r.jobs.forget(&id).is_err());
        let copy = super::super::client::Copy { id: "42".into(), ready: false, name: String::new(), size: 0 };
        assert!(r.jobs.on_added(&id, copy, true, None, &token));
        assert!(r.jobs.busy.lock().remove(&id));
        assert_eq!(only_job(&r).service_id.as_deref(), Some("42"));
        r.jobs.forget(&id).unwrap();
        assert!(r.jobs.get(&id).is_none());
    }

    #[tokio::test]
    async fn create_owner_cancelled_existing_is_never_deleted() {
        let r = rig("cancel-existing-receipt");
        let svc = Service::TorBox;
        r.jobs.set_token(svc, KEY);
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| { j.phase = Phase::Adding; j.sent = true; });
        let tok = r.tokens.get(svc).unwrap();
        r.jobs.cancel(&id).unwrap();
        let copy = super::super::client::Copy { id: "42".into(), ready: false, name: String::new(), size: 0 };
        assert!(r.jobs.on_added(&id, copy, false, None, &tok));
        let job = only_job(&r);
        assert_eq!(job.phase, Phase::Cancelling);
        assert_eq!(job.service_id.as_deref(), Some("42"));
        assert!(!job.added_by_maglev && !job.sent);
        r.jobs.advance(&id, 100_000).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
    }

    #[tokio::test]
    async fn create_owner_unanswered_add_never_authorizes_delete_after_restart() {
        let r = rig("unanswered-cancel");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| { j.phase = Phase::Cancelling; j.sent = true; });
        let resumed = rig_in(r.dir, Settings::default());
        resumed.jobs.set_token(Service::TorBox, KEY);
        resumed.net.on("torbox.mylist", TB_LIST_ONE);
        resumed.jobs.advance(&id, 100_000).await;
        assert_eq!(resumed.net.count("torbox.mylist"), 0);
        assert!(only_job(&resumed).still_on_service);
    }

    #[tokio::test]
    async fn debrid_restore_cold_crash_does_not_dispatch_b_job_with_saved_a_key() {
        let previous = saved_restore_job("cold-account-restore", Some("account-B"), Phase::Cloud);
        let cold = rig_in(previous.dir, Settings::default());
        cold.jobs.tick(100_000).await;
        assert!(cold.net.log.lock().is_empty());
        let captured_before_restore = only_job(&cold);
        cold.jobs.restore_account(Service::TorBox, "durable-key-A", "account-A").unwrap();
        cold.jobs.step_cloud(&captured_before_restore, 105_000).await;
        cold.jobs.tick(105_000).await;
        assert!(cold.net.log.lock().is_empty(), "a B-owned copy was contacted after A's handover");
        let job = only_job(&cold);
        assert_eq!(job.account_id.as_deref(), Some("account-B"));
        assert_eq!(job.phase, Phase::Failed);
    }

    #[tokio::test]
    async fn debrid_restore_warm_waits_for_handover_before_polling_or_cleaning() {
        for phase in [Phase::Cloud, Phase::Cleaning] {
            let previous = saved_restore_job("warm-account-restore", Some("account-B"), phase);
            previous.tokens.set(Service::TorBox, "retained-key");
            let warm = rig_with_tokens(previous.dir, Settings::default(), previous.tokens);
            warm.jobs.tick(100_000).await;
            assert!(warm.net.log.lock().is_empty(), "{phase:?} used a retained key before handover");
            assert_eq!(only_job(&warm).phase, phase);
            if phase == Phase::Cleaning {
                warm.jobs.restore_account(Service::TorBox, "key-A", "account-A").unwrap();
                warm.jobs.tick(105_000).await;
                assert!(warm.net.log.lock().is_empty());
                let job = only_job(&warm);
                assert_eq!(job.phase, Phase::Done);
                assert!(job.still_on_service);
                assert_eq!(job.service_id.as_deref(), Some("42"));
            }
        }
    }

    #[tokio::test]
    async fn debrid_restore_matching_owner_runs_after_legacy_credential_is_revalidated() {
        let previous = saved_restore_job("matching-account-restore", Some("account-B"), Phase::Cloud);
        let cold = rig_in(previous.dir, Settings::default());
        let svc = Service::TorBox;
        assert_eq!(cold.jobs.restore_account(svc, "legacy-key-B", "").unwrap_err().code.as_str(), "DEBRID_SIGN_IN");
        cold.jobs.tick(100_000).await;
        assert!(cold.net.log.lock().is_empty());
        assert!(!cold.jobs.has_token(svc));

        cold.jobs.restore_account(svc, "key-B", "account-B").unwrap();
        cold.net.on("torbox.mylist", TB_LIST_ONE);
        cold.jobs.tick(105_000).await;
        assert_eq!(cold.net.count("torbox.mylist"), 1);
        assert_eq!(only_job(&cold).account_id.as_deref(), Some("account-B"));
    }

    #[tokio::test]
    async fn debrid_restore_old_engine_cannot_use_the_new_engines_token() {
        let previous = saved_restore_job("old-engine-account-restore", Some("account-B"), Phase::Cloud);
        let svc = Service::TorBox;
        previous.jobs.restore_account(svc, "key-B", "account-B").unwrap();
        let old_job = only_job(&previous);
        let warm = rig_with_tokens(previous.dir.clone(), Settings::default(), previous.tokens);
        warm.jobs.restore_account(svc, "key-A", "account-A").unwrap();

        assert!(!previous.jobs.has_token(svc));
        previous.jobs.step_cloud(&old_job, 100_000).await;
        assert!(previous.net.log.lock().is_empty());
        assert_eq!(only_job(&warm).phase, Phase::Failed);
    }

    #[tokio::test]
    async fn debrid_restore_legacy_job_never_claims_a_saved_copy_for_the_new_account() {
        let previous = saved_restore_job("legacy-account-restore", None, Phase::Cloud);
        let cold = rig_in(previous.dir, Settings::default());
        cold.jobs.commit_account(Service::TorBox, "key-A", "account-A", Plan::Paid, || true).unwrap();
        cold.jobs.tick(100_000).await;
        let job = only_job(&cold);
        assert!(cold.net.log.lock().is_empty(), "claimed a legacy job's saved copy");
        assert_eq!(job.account_id, None);
        assert_eq!(job.phase, Phase::Failed);
        cold.jobs.resend(&job.id).unwrap();
        let new_job = only_job(&cold);
        assert_eq!(new_job.account_id.as_deref(), Some("account-A"));
        assert!(new_job.service_id.is_none());
        assert!(!new_job.sent);
    }

    #[test]
    fn debrid_restore_warm_refusal_survives_without_a_kotlin_bad_mark() {
        let previous = saved_restore_job("bad-account-restore", Some("account-B"), Phase::Cloud);
        previous.jobs.commit_account(Service::TorBox, "refused-key-B", "account-B", Plan::Paid, || true).unwrap();
        let tok = previous.tokens.get(Service::TorBox).unwrap();
        previous.jobs.on_error("", DebridError::new(Service::TorBox, DebridCode::SignIn, None, None), 0, Some(&tok));
        let warm = rig_with_tokens(previous.dir, Settings::default(), previous.tokens);
        assert_eq!(warm.jobs.restore_account(Service::TorBox, "refused-key-B", "account-B").unwrap_err().code.as_str(), "DEBRID_SIGN_IN");
        assert!(!warm.jobs.has_token(Service::TorBox));
        assert_eq!(only_job(&warm).phase, Phase::SignIn);
    }

    #[tokio::test]
    async fn premiumize_reuses_existing_transfer_after_limit_and_sign_in() {
        let r = rig("pm-limit");
        for _ in 0..4 {
            r.net.on("premiumize.account", PM_A);
        }
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.net.on("premiumize.cache_check", PM_MISS);
        ticks(&r, 1).await;
        r.jobs.approve(&id).unwrap();
        let existing = r#"{"status":"success","transfers":[{"id":"old","status":"running"}]}"#;
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_create", r#"{"status":"error","code":"account_limit_reached"}"#);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Limit);
        r.jobs.retry(&id).unwrap();
        r.net.on("premiumize.cache_check", PM_MISS);
        r.net.on("premiumize.transfer_list", existing);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"old"}"#);
        ticks(&r, 2).await;
        assert!(!only_job(&r).added_by_maglev);
        r.net.on("premiumize.transfer_list", r#"{"status":"error","code":"authentication_failed"}"#);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        r.jobs.set_token(Service::Premiumize, "replacement");
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).service_id.as_deref(), Some("old"));
        assert_eq!(r.net.count("premiumize.transfer_create"), 2);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
    }

    const PM_MISS: &str = r#"{"status":"success","response":[false]}"#;
    const PM_EMPTY: &str = r#"{"status":"success","transfers":[]}"#;
    const PM_FILES: &str = r#"{"status":"success","content":[{"path":"a","size":3,"link":"https://cdn.example.test/a"},{"path":"b","size":10,"link":"https://cdn.example.test/dl/secret-link-123"}]}"#;

    const PM_A: &str = r#"{"status":"success","customer_id":"101"}"#;
    const PM_B: &str = r#"{"status":"success","customer_id":"202"}"#;

    async fn pm_owned(name: &str, phase: Phase) -> Rig {
        let r = rig(name);
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.cache_check", PM_MISS);
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"t"}"#);
        // Keep the simulated transfer age independent of the suite-wide tick counter.
        for now in [1_000_000, 1_700_000, 2_400_000] {
            r.jobs.tick(now).await;
        }
        assert!(!only_job(&r).added_by_maglev);
        // Exercise cleanup of an already persisted, independently confirmed receipt.
        r.jobs.with(&id, |j, _| {
            j.added_by_maglev = true;
            j.folder = "/storage/emulated/0/Download/Maglev".into();
            j.phase = phase;
            j.waiting_since_ms = 1;
        });
        r
    }

    async fn pm_remove(r: &Rig, account: &str, expected_files: usize, expected_transfers: usize) {
        r.net.on("premiumize.account", account);
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","file_id":"x"}]}"#);
        r.net.on("premiumize.item_delete", r#"{"status":"success"}"#);
        r.net.on("premiumize.transfer_delete", r#"{"status":"success"}"#);
        r.jobs.tick(STALL_MS + 2).await;
        assert_eq!(r.net.count("premiumize.item_delete"), expected_files);
        assert_eq!(r.net.count("premiumize.transfer_delete"), expected_transfers);
        if expected_transfers == 0 {
            assert_eq!(only_job(r).service_id.as_deref(), Some("t"));
        }
    }

    #[tokio::test]
    async fn premiumize_media_listing_checks_the_transfer_file_id() {
        let r = pm_owned("pm-media-list", Phase::Ready).await;
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","file_id":"0"}]}"#);
        r.net.on("premiumize.item_details", r#"{"status":"success","id":"1","name":"x","size":1,"link":"https://cdn.example/x"}"#);
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.item_details"), 1);
        assert!(only_job(&r).files.is_empty());
        assert_eq!(only_job(&r).phase, Phase::Failed);
    }

    async fn check_media_link(renew: bool, size: u64, reply: &str, valid: bool) {
        let r = pm_owned("pm-media-link", Phase::Ready).await;
        r.jobs.with(&only_job(&r).id, |j, _| {
            j.files = vec![JobFile { size, ..file("x") }];
            if renew {
                j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
            }
        });
        r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.item_details", reply);
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.item_details"), 1);
        assert_eq!(r.host.started.lock().len(), usize::from(valid && !renew));
        assert_eq!(r.host.refreshed.lock().len(), usize::from(valid && renew));
        if !valid {
            let job = only_job(&r);
            assert_eq!(job.phase, Phase::Failed);
            assert_eq!(job.children.len(), usize::from(renew));
            assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
        }
    }

    const PM_MATCH: &str = r#"{"status":"success","id":"0","name":"x","size":1,"link":"https://cdn.example/new"}"#;
    const PM_OTHER: &str = r#"{"status":"success","id":"1","name":"x","size":1,"link":"https://cdn.example/new"}"#;

    #[tokio::test]
    async fn premiumize_media_start_checks_id() {
        check_media_link(false, 1, PM_OTHER, false).await;
    }

    #[tokio::test]
    async fn premiumize_late_media_error_cannot_fail_a_new_session() {
        for replacement in ["replacement-fixture-key", KEY] {
            let r = pm_owned("pm-late-media", Phase::Ready).await;
            r.jobs.with(&only_job(&r).id, |j, _| {
                j.files = vec![file("x")];
                j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
            });
            r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.item_details", PM_OTHER);
            let jobs = r.jobs.clone();
            r.net.during.lock().insert("premiumize.item_details", Box::new(move || {
                jobs.commit_account(Service::Premiumize, replacement, "101", Plan::Unknown, || true).unwrap();
            }));
            r.jobs.tick(3_100_000).await;
            r.net.during.lock().clear();
            assert_eq!(r.net.count("premiumize.item_details"), 1);
            let job = only_job(&r);
            assert_eq!(job.phase, Phase::Ready);
            assert!(job.error.is_none() && job.retry_at_ms.is_none());
            assert!(r.host.refreshed.lock().is_empty());
            assert_eq!(job.children.len(), 1);

            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.item_details", PM_MATCH);
            r.jobs.tick(3_101_000).await;
            assert_eq!(r.host.refreshed.lock().len(), 1);
            assert!(r.host.started.lock().is_empty());
            assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
        }
    }

    #[tokio::test]
    async fn premiumize_late_media_error_cannot_delay_or_prompt_a_new_session() {
        let r = pm_owned("pm-late-backoff", Phase::Ready).await;
        let svc = Service::Premiumize;
        let id = only_job(&r).id;
        let old = r.tokens.get(svc).unwrap();
        r.jobs.set_token(svc, "replacement-fixture-key");
        let before = only_job(&r);
        for code in [DebridCode::Unavailable, DebridCode::Confirm, DebridCode::Quota, DebridCode::Limit] {
            r.jobs.on_error(&id, DebridError::new(svc, code, None, None), 3_100_000, Some(&old));
            assert!(only_job(&r) == before);
            assert!(!r.jobs.service_until.lock().contains_key(&svc));
            assert!(!r.jobs.confirmed.lock().contains(&svc));
        }
        let current = r.tokens.get(svc).unwrap();
        r.jobs.on_error(&id, DebridError::unreachable(svc), 3_100_000, Some(&current));
        assert!(only_job(&r).retry_at_ms.is_some());
        assert!(r.jobs.service_until.lock().contains_key(&svc));
    }

    #[tokio::test]
    async fn premiumize_late_add_error_preserves_uncertain_submission() {
        let r = rig("pm-stale-add");
        let svc = Service::Premiumize;
        r.jobs.set_token(svc, KEY);
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Adding;
            j.sent = true;
        });
        let old = r.tokens.get(svc).unwrap();
        r.jobs.set_token(svc, "replacement-fixture-key");
        let before = only_job(&r);
        for code in [DebridCode::Unknown, DebridCode::Limit] {
            r.jobs.on_add_error(&id, DebridError::new(svc, code, None, None), 3_100_000, &old);
            assert!(only_job(&r) == before);
        }
    }

    #[tokio::test]
    async fn non_premiumize_create_rechecks_session_and_phase_after_preflight_and_pacing() {
        for svc in [Service::TorBox, Service::AllDebrid, Service::Offcloud, Service::RealDebrid] {
            for action in ["cancel", "disconnect", "replace", "same", "keep"] {
                let r = rig("paced-all-services");
                let key = if svc == Service::RealDebrid {
                    "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE"
                } else { KEY };
                r.jobs.restore_account(svc, key, "owner").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
                r.jobs.with(&id, |j, _| { j.phase = Phase::Adding; j.looked_up = true; });
                let tok = r.jobs.token(svc).unwrap();
                if svc == Service::TorBox { r.jobs.note_plan_for(svc, &tok, Plan::Paid); }
                let (preflight, submit) = match svc {
                    Service::TorBox => (None, "torbox.createtorrent"),
                    Service::AllDebrid => (Some("alldebrid.magnet_status"), "alldebrid.magnet_upload"),
                    Service::Offcloud => (Some("offcloud.history"), "offcloud.cloud"),
                    Service::RealDebrid => (Some("realdebrid.token"), "realdebrid.add_magnet"),
                    _ => unreachable!(),
                };
                r.net.on("alldebrid.magnet_status", AD_EMPTY);
                r.net.on("alldebrid.magnet_upload", AD_UP_READY);
                r.net.on("offcloud.history", "[]");
                r.net.on("offcloud.cloud", &format!(r#"{{"requestId":"42","fileName":"x","status":"created","originalLink":"{MAGNET}"}}"#));
                r.net.on("realdebrid.token", r#"{"access_token":"ACCESS","expires_in":3600,"refresh_token":"REFRESH-FIXTURE"}"#);
                rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
                r.net.on("realdebrid.info", RD_INFO_READY);
                r.net.on("torbox.createtorrent", TB_CREATED);
                if let Some(endpoint) = preflight {
                    let jobs = r.jobs.clone();
                    let job_id = id.clone();
                    r.net.during.lock().insert(endpoint, Box::new(move || match action {
                        "cancel" => { jobs.cancel(&job_id).unwrap(); },
                        "disconnect" => jobs.set_token(svc, ""),
                        "replace" => jobs.set_token(svc, "replacement"),
                        "same" => jobs.set_token(svc, key),
                        _ => {},
                    }));
                    r.jobs.advance(&id, 1_000_000).await;
                    r.net.during.lock().clear();
                } else {
                    r.jobs.client.delay_next_call(svc);
                    tokio::join!(biased;
                        r.jobs.advance(&id, 1_000_000),
                        async {
                            match action {
                                "cancel" => { r.jobs.cancel(&id).unwrap(); },
                                "disconnect" => r.jobs.set_token(svc, ""),
                                "replace" => r.jobs.set_token(svc, "replacement"),
                                "same" => r.jobs.set_token(svc, key),
                                _ => {},
                            }
                        }
                    );
                }
                assert_eq!(r.net.count(submit), usize::from(action == "keep"), "{svc:?} {action}");
                if action != "keep" {
                    assert!(!only_job(&r).sent, "no create was sent: {svc:?} {action}");
                }
            }
        }
    }

    #[tokio::test]
    async fn non_premiumize_late_delete_retires_only_the_matching_saved_receipt() {
        for svc in [Service::TorBox, Service::AllDebrid, Service::Offcloud, Service::RealDebrid] {
            for outcome in ["disconnect", "unknown", "new-id", "new-owner"] {
                let r = rig("late-removal-all");
                r.jobs.restore_account(svc, KEY, "owner").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
                r.jobs.with(&id, |j, _| {
                    j.phase = Phase::Cleaning;
                    j.service_id = Some("42".into());
                    j.added_by_maglev = true;
                });
                let endpoint = match svc {
                    Service::TorBox => "torbox.controltorrent",
                    Service::AllDebrid => "alldebrid.magnet_delete",
                    Service::Offcloud => "offcloud.remove",
                    Service::RealDebrid => "realdebrid.delete",
                    _ => unreachable!(),
                };
                if outcome == "unknown" { r.net.fail(endpoint, DebridError::unreachable(svc)); }
                else if svc == Service::RealDebrid { rd_reply(&r, endpoint, 204, ""); }
                else { r.net.on(endpoint, match svc { Service::TorBox => TB_OK, Service::AllDebrid => AD_OK, _ => "" }); }
                let jobs = r.jobs.clone();
                let job_id = id.clone();
                r.net.during.lock().insert(endpoint, Box::new(move || match outcome {
                    "disconnect" | "unknown" => jobs.set_token(svc, ""),
                    "new-id" => { jobs.with(&job_id, |j, _| j.service_id = Some("43".into())); },
                    "new-owner" => { jobs.with(&job_id, |j, _| j.account_id = Some("other".into())); },
                    _ => {},
                }));
                r.jobs.step_remove(&only_job(&r), 1_000_000).await;
                r.net.during.lock().clear();
                assert_eq!(r.net.count(endpoint), 1, "{svc:?} {outcome}");
                let cold = rig_in(r.dir, Settings::default());
                let job = only_job(&cold);
                if outcome == "disconnect" {
                    assert!(job.service_id.is_none() && !job.added_by_maglev && !job.still_on_service, "{svc:?}");
                } else {
                    assert_eq!(job.service_id.as_deref(), Some(if outcome == "new-id" { "43" } else { "42" }), "{svc:?} {outcome}");
                    assert!(job.added_by_maglev, "{svc:?} {outcome}");
                    if outcome == "new-owner" { assert_eq!(job.account_id.as_deref(), Some("other")); }
                }
            }
        }
    }

    #[test]
    fn account_counts_include_retained_receipts_without_exposing_account_identity() {
        let r = rig("account-retained-count");
        r.jobs.restore_account(Service::TorBox, KEY, "new-owner").unwrap();
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.still_on_service = true;
            j.service_id = Some("active-id".into());
            j.retained_copies = vec![
                super::super::machine::RetainedCopy { account_id: Some("old-owner".into()), service_id: Some("old-id".into()), spent: false },
                super::super::machine::RetainedCopy { account_id: Some("new-owner".into()), service_id: Some("new-id".into()), spent: false },
                super::super::machine::RetainedCopy { account_id: None, service_id: None, spent: false },
            ];
        });
        let states = r.jobs.account_states();
        let state = states.iter().find(|v| v["service"] == "torbox").unwrap();
        assert_eq!(state["still_on_service"], 4);
        let text = state.to_string();
        assert!(!text.contains("old-owner") && !text.contains("new-owner") && !text.contains("old-id"));
        assert!(states.iter().all(|v| v["service"] == "torbox" || v["still_on_service"] == 0));
    }

    #[tokio::test]
    async fn a_refused_key_retry_rechecks_the_create_and_forgets_its_reservation() {
        for svc in [Service::RealDebrid, Service::Offcloud] {
            for action in ["cancel", "disconnect", "replace", "keep"] {
                let r = rig("refused-key-retry");
                let key = if svc == Service::RealDebrid {
                    "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE"
                } else { KEY };
                r.jobs.restore_account(svc, key, "owner").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
                r.jobs.with(&id, |j, _| j.looked_up = true);
                r.jobs.client.rd_remember("REFRESH-FIXTURE", "ACCESS-1", 3600);
                rd_reply(&r, "realdebrid.add_magnet", 401, r#"{"error":"bad_token","error_code":8}"#);
                r.net.on("realdebrid.token", r#"{"access_token":"ACCESS-2","expires_in":3600,"refresh_token":"REFRESH-FIXTURE"}"#);
                rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
                r.net.on("realdebrid.info", RD_INFO_READY);
                r.net.on("offcloud.history", "[]");
                rd_reply(&r, "offcloud.cloud", 401, "");
                r.net.on("offcloud.cloud", &format!(r#"{{"requestId":"42","fileName":"x","status":"created","originalLink":"{MAGNET}"}}"#));
                // The first create is refused for its key, so nothing was made. The change lands before the second.
                let (submit, refused_at) = match svc {
                    Service::RealDebrid => ("realdebrid.add_magnet", "realdebrid.token"),
                    _ => ("offcloud.cloud", "offcloud.cloud"),
                };
                let jobs = r.jobs.clone();
                let job_id = id.clone();
                r.net.during.lock().insert(refused_at, Box::new(move || match action {
                    "cancel" => { let _ = jobs.cancel(&job_id); },
                    "disconnect" => jobs.set_token(svc, ""),
                    "replace" => jobs.set_token(svc, "replacement"),
                    _ => {},
                }));
                r.jobs.advance(&id, 1_000_000).await;
                r.net.during.lock().clear();
                assert_eq!(r.net.count(submit), if action == "keep" { 2 } else { 1 }, "{svc:?} {action}");
                let job = only_job(&r);
                assert!(!job.sent && !job.still_on_service, "{svc:?} {action}");
                assert_eq!(job.service_id.is_some(), action == "keep", "{svc:?} {action}");
            }
        }
    }

    #[tokio::test]
    async fn turning_off_fetch_it_there_stops_a_create_that_is_still_waiting() {
        for svc in [Service::TorBox, Service::Premiumize] {
            let r = rig("late-ask-setting");
            r.jobs.set_settings(Settings { not_cached: NotCached::Fetch, ..Settings::default() });
            r.jobs.restore_account(svc, KEY, "101").unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Adding;
                j.looked_up = true;
                j.cached = super::super::machine::Seen::No;
            });
            let submit = if svc == Service::TorBox {
                r.jobs.note_plan_for(svc, &r.jobs.token(svc).unwrap(), Plan::Paid);
                r.net.on("torbox.createtorrent", TB_CREATED);
                r.jobs.client.delay_next_call(svc);
                "torbox.createtorrent"
            } else {
                r.net.on("premiumize.account", PM_A);
                r.net.on("premiumize.transfer_list", PM_EMPTY);
                r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"t"}"#);
                "premiumize.transfer_create"
            };
            tokio::join!(biased;
                r.jobs.advance(&id, 1_000_000),
                async { r.jobs.set_settings(Settings::default()) }
            );
            assert_eq!(r.net.count(submit), 0, "{svc:?}");
            assert!(!only_job(&r).sent, "{svc:?}");
        }
    }

    #[tokio::test]
    async fn a_late_delete_settles_the_receipt_that_send_again_kept() {
        for svc in [Service::TorBox, Service::AllDebrid, Service::Offcloud, Service::RealDebrid, Service::Premiumize] {
            for phase in [Phase::Dropping, Phase::Cloud] {
                let r = rig("late-removal-resent");
                r.jobs.restore_account(svc, KEY, "101").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
                r.jobs.with(&id, |j, _| {
                    j.phase = phase;
                    j.service_id = Some("42".into());
                    j.added_by_maglev = true;
                    j.premiumize_account = (svc == Service::Premiumize).then(|| "101".into());
                });
                r.jobs.with(&id, |j, _| {
                    j.waiting_since_ms = 1;
                    // A different account's copy with the same number is another transfer.
                    j.retained_copies = vec![super::super::machine::RetainedCopy { account_id: Some("303".into()), service_id: Some("42".into()), spent: false }];
                });
                let endpoint = match svc {
                    Service::TorBox => "torbox.controltorrent",
                    Service::AllDebrid => "alldebrid.magnet_delete",
                    Service::Offcloud => "offcloud.remove",
                    Service::RealDebrid => "realdebrid.delete",
                    Service::Premiumize => "premiumize.transfer_delete",
                    Service::DebridLink => unreachable!("Debrid-Link seedbox copies are retained"),
                };
                if svc == Service::RealDebrid { rd_reply(&r, endpoint, 204, ""); }
                else {
                    r.net.on("premiumize.account", PM_A);
                    r.net.on("premiumize.transfer_list", PM_EMPTY);
                    r.net.on(endpoint, match svc {
                        Service::TorBox => TB_OK,
                        Service::AllDebrid => AD_OK,
                        Service::Premiumize => r#"{"status":"success"}"#,
                        _ => "",
                    });
                }
                let jobs = r.jobs.clone();
                let job_id = id.clone();
                r.net.during.lock().insert(endpoint, Box::new(move || {
                    jobs.restore_account(svc, "second-key", "202").unwrap();
                    jobs.restore_account(svc, "second-key", "202").unwrap();
                    jobs.resend(&job_id).unwrap();
                }));
                r.jobs.advance(&id, STALL_MS + 2).await;
                r.net.during.lock().clear();
                assert_eq!(r.net.count(endpoint), 1, "{svc:?} {phase:?}");
                let job = only_job(&r);
                assert_eq!(job.account_id.as_deref(), Some("202"));
                assert!(matches!(job.phase, Phase::Checking | Phase::Adding) && job.error.is_none(), "{svc:?} {phase:?} {:?}", job.phase);
                let kept: Vec<_> = job.retained_copies.iter().map(|c| c.account_id.as_deref()).collect();
                assert_eq!(kept, [Some("303")], "{svc:?} {phase:?}");
            }
        }
    }

    #[test]
    fn account_counts_name_each_known_copy_once() {
        let r = rig("account-count-once");
        r.jobs.restore_account(Service::TorBox, KEY, "A").unwrap();
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Cancelled;
            j.still_on_service = true;
            j.service_id = Some("42".into());
            j.retained_copies = vec![
                super::super::machine::RetainedCopy { account_id: Some("A".into()), service_id: Some("42".into()), spent: false },
                super::super::machine::RetainedCopy { account_id: Some("B".into()), service_id: Some("42".into()), spent: false },
            ];
        });
        // The same torrent, added again, found the copy the first job left behind.
        let again = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 101).unwrap();
        r.jobs.with(&again, |j, _| {
            j.still_on_service = true;
            j.service_id = Some("42".into());
        });
        assert_eq!(r.jobs.account_states()[0]["still_on_service"], 2);
    }

    #[tokio::test]
    async fn premiumize_returning_to_an_account_never_creates_a_second_transfer() {
        let svc = Service::Premiumize;
        for known in [true, false] {
            let r = rig("pm-return");
            r.jobs.restore_account(svc, KEY, "101").unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Adding;
                if known {
                    j.service_id = Some("t".into());
                    j.premiumize_account = Some("101".into());
                } else {
                    j.sent = true;
                }
            });
            r.jobs.restore_account(svc, "second-key", "202").unwrap();
            assert_eq!(only_job(&r).phase, Phase::Failed);
            r.jobs.restore_account(svc, KEY, "101").unwrap();
            r.jobs.resend(&id).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            ticks(&r, 1).await;
            assert_eq!(only_job(&r).phase, Phase::Ask);
            r.jobs.approve(&id).unwrap();
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"second"}"#);
            ticks(&r, 2).await;
            assert_eq!(r.net.count("premiumize.transfer_create"), 0, "known={known}");
            let job = only_job(&r);
            assert!(!job.added_by_maglev);
            if !known {
                assert_eq!(job.phase, Phase::Failed);
                assert_eq!(r.jobs.snapshots(1)[0]["still_on_service"], true);
                continue;
            }
            assert_eq!((job.phase, job.service_id.as_deref()), (Phase::Cloud, Some("t")));
            // The account's own list says the first transfer is gone, so Send again may create one.
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_GONE");
            r.jobs.resend(&id).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            ticks(&r, 1).await;
            r.jobs.approve(&id).unwrap();
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            ticks(&r, 2).await;
            assert_eq!(r.net.count("premiumize.transfer_create"), 1);
            assert_eq!(only_job(&r).service_id.as_deref(), Some("second"));
        }
    }

    #[tokio::test]
    async fn send_again_after_a_refused_link_still_shows_what_is_left_on_the_account() {
        let svc = Service::Premiumize;
        let r = rig("pm-link-gone");
        r.jobs.restore_account(svc, KEY, "101").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        // An earlier Send again kept the first transfer's receipt, and the job uses that transfer again.
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Ready;
            j.service_id = Some("t".into());
            j.premiumize_account = Some("101".into());
            j.retained_copies = vec![super::super::machine::RetainedCopy { account_id: Some("101".into()), service_id: Some("t".into()), spent: false }];
            j.files = vec![file("x")];
        });
        let shown = || r.jobs.snapshots(1)[0]["still_on_service"] == true;
        assert!(shown());
        // The file is gone. Nothing says that the transfer is.
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.item_details", r#"{"status":"error","code":"not_found"}"#);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_GONE");
        r.jobs.resend(&id).unwrap();
        assert!(shown());
        assert_eq!(r.jobs.account_states().iter().find(|a| a["service"] == "premiumize").unwrap()["still_on_service"], 1);
        // The old transfer has no file to give, so this one starts a new one. The notice outlives a restart.
        let r = rig_in(r.dir, Settings::default());
        r.jobs.restore_account(svc, KEY, "101").unwrap();
        r.net.on("premiumize.cache_check", PM_MISS);
        ticks(&r, 1).await;
        r.jobs.approve(&id).unwrap();
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"second"}"#);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).service_id.as_deref(), Some("second"));
        assert_eq!(r.jobs.snapshots(1)[0]["still_on_service"], true);
    }

    // The first Send again has no older record to keep. The transfer the job just used is what is left on the account.
    #[tokio::test]
    async fn the_first_send_again_after_a_missing_file_records_what_is_left() {
        let svc = Service::Premiumize;
        let not_found = r#"{"status":"error","code":"not_found"}"#;
        let listed = r#"{"status":"success","transfers":[{"id":"t","status":"finished","file_id":"x"}]}"#;
        // A cached torrent never had a transfer, and one that is missing from the list left nothing.
        for (case, left) in [("link", 1), ("listed", 1), ("cached", 0), ("list", 0)] {
            let r = rig("pm-first-gone");
            r.jobs.restore_account(svc, KEY, "101").unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = if matches!(case, "link" | "cached") { Phase::Ready } else { Phase::Cloud };
                j.service_id = Some(if case == "cached" { super::super::premiumize::magnet_for_hash(HASH) } else { "t".into() });
                j.premiumize_account = Some("101".into());
                if j.phase == Phase::Ready { j.files = vec![file("x")]; }
            });
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", if case == "list" { PM_EMPTY } else { listed });
            r.net.on("premiumize.item_details", not_found);
            r.net.on("premiumize.directdl", not_found);
            ticks(&r, 1).await;
            assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_GONE", "{case}");
            r.jobs.resend(&id).unwrap();
            let r = rig_in(r.dir, Settings::default());
            r.jobs.restore_account(svc, KEY, "101").unwrap();
            assert_eq!(r.jobs.snapshots(1)[0]["still_on_service"], left == 1, "{case}");
            assert_eq!(r.jobs.account_states().iter().find(|a| a["service"] == "premiumize").unwrap()["still_on_service"], left, "{case}");
            // The leftover transfer is only on show: it is neither picked up again nor deleted.
            r.net.on("premiumize.cache_check", PM_MISS);
            ticks(&r, 1).await;
            r.jobs.approve(&id).unwrap();
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"second"}"#);
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).service_id.as_deref(), Some("second"), "{case}");
            assert_eq!(r.jobs.snapshots(1)[0]["still_on_service"], left == 1, "{case}");
            assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
        }
    }

    // The account's list still has the transfer, but its file or folder was deleted. Only a transfer that is missing from
    // that list is gone.
    #[tokio::test]
    async fn a_listed_transfer_without_its_files_stays_on_show_after_send_again() {
        let svc = Service::Premiumize;
        let not_found = r#"{"status":"error","code":"not_found"}"#;
        let listed = |field: &str| format!(r#"{{"status":"success","transfers":[{{"id":"t","status":"finished","{field}":"x"}}]}}"#);
        for phase in [Phase::Cloud, Phase::Ready] {
            for (list, files, left) in [
                (listed("file_id"), "premiumize.item_details", 1),
                (listed("folder_id"), "premiumize.folder_list", 1),
                (PM_EMPTY.to_string(), "", 0),
            ] {
                let r = rig("pm-files-gone");
                r.jobs.restore_account(svc, KEY, "101").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
                r.jobs.with(&id, |j, _| {
                    j.phase = phase;
                    j.service_id = Some("t".into());
                    j.premiumize_account = Some("101".into());
                    j.retained_copies = vec![super::super::machine::RetainedCopy { account_id: Some("101".into()), service_id: Some("t".into()), spent: false }];
                });
                r.net.on("premiumize.account", PM_A);
                r.net.on("premiumize.transfer_list", &list);
                if left == 1 { r.net.on(files, not_found); }
                ticks(&r, 1).await;
                assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_GONE", "{phase:?} {files}");
                // What the list said outlives a restart.
                let r = rig_in(r.dir, Settings::default());
                r.jobs.restore_account(svc, KEY, "101").unwrap();
                r.jobs.resend(&id).unwrap();
                assert_eq!(r.jobs.snapshots(1)[0]["still_on_service"], left == 1, "{phase:?} {files}");
                assert_eq!(r.jobs.account_states().iter().find(|a| a["service"] == "premiumize").unwrap()["still_on_service"], left);
                // The transfer has nothing to give, so it is not picked up again.
                r.net.on("premiumize.cache_check", PM_MISS);
                ticks(&r, 1).await;
                r.jobs.approve(&id).unwrap();
                r.net.on("premiumize.account", PM_A);
                r.net.on("premiumize.transfer_list", &list);
                r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"second"}"#);
                ticks(&r, 2).await;
                assert_eq!(only_job(&r).service_id.as_deref(), Some("second"), "{phase:?} {files}");
                assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
            }
        }
    }

    #[tokio::test]
    async fn realdebrid_an_unreadable_row_cannot_prove_a_lost_add_absent() {
        let r = rig("rd-lost-row");
        let svc = Service::RealDebrid;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| { j.looked_up = true; j.sent = true; });
        r.net.on("realdebrid.torrents", r#"[{"filename":"no id yet"}]"#);
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"second"}"#);
        ticks(&r, 3).await;
        assert!(only_job(&r).sent);
        assert_eq!(r.net.count("realdebrid.add_magnet"), 0);
        // A readable match still counts next to a row that is not readable.
        r.net.on("realdebrid.torrents", &format!(r#"[{{"filename":"no id yet"}},{{"id":"RDID1","hash":"{HASH}","status":"downloading"}}]"#));
        let found = r.jobs.client.find_copy(svc, &r.jobs.token(svc).unwrap(), HASH).await.unwrap().unwrap();
        assert_eq!(found.id, "RDID1");
    }

    #[tokio::test]
    async fn an_unanswered_create_gets_a_minute_to_appear_before_the_lookup() {
        for (svc, submit, lookup) in [
            (Service::TorBox, "torbox.createtorrent", "torbox.mylist"),
            (Service::AllDebrid, "alldebrid.magnet_upload", "alldebrid.magnet_status"),
            (Service::Offcloud, "offcloud.cloud", "offcloud.history"),
            (Service::RealDebrid, "realdebrid.add_magnet", "realdebrid.torrents"),
        ] {
            let r = rig("lost-add-wait");
            r.jobs.restore_account(svc, KEY, "owner").unwrap();
            if svc == Service::TorBox { r.jobs.note_plan_for(svc, &r.jobs.token(svc).unwrap(), Plan::Paid); }
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| { j.phase = Phase::Adding; j.looked_up = true; });
            r.net.on("alldebrid.magnet_status", AD_EMPTY);
            r.net.on("offcloud.history", "[]");
            r.net.fail(submit, DebridError::unreachable(svc));
            r.jobs.tick(1_000_000).await;
            assert_eq!(r.net.count(submit), 1, "{svc:?}");
            let before = r.net.count(lookup);
            r.jobs.tick(1_059_000).await;
            assert_eq!(r.net.count(lookup), before, "{svc:?} looked before the request could settle");
            assert!(only_job(&r).sent);
            r.jobs.tick(1_100_000).await;
            assert_eq!(r.net.count(lookup), before + 1, "{svc:?}");
            assert_eq!(r.net.count(submit), 1, "{svc:?}");
        }
    }

    #[tokio::test]
    async fn realdebrid_picks_no_files_for_a_job_that_ended_while_its_status_was_read() {
        for action in ["cancel", "disconnect", "replace", "keep"] {
            let r = rig("rd-late-pick");
            let svc = Service::RealDebrid;
            r.jobs.restore_account(svc, KEY, "owner").unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Cloud;
                j.service_id = Some("RDID1".into());
                j.added_by_maglev = true;
            });
            r.net.on("realdebrid.info", r#"{"id":"RDID1","status":"waiting_files_selection","files":[],"links":[]}"#);
            rd_reply(&r, "realdebrid.select_files", 204, "");
            let jobs = r.jobs.clone();
            let job_id = id.clone();
            r.net.during.lock().insert("realdebrid.info", Box::new(move || match action {
                "cancel" => jobs.cancel(&job_id).unwrap(),
                "disconnect" => jobs.set_token(svc, ""),
                "replace" => jobs.set_token(svc, "replacement"),
                _ => {},
            }));
            r.jobs.advance(&id, 1_000_000).await;
            r.net.during.lock().clear();
            assert_eq!(r.net.count("realdebrid.select_files"), usize::from(action == "keep"), "{action}");
            assert!(only_job(&r).error.is_none(), "{action}");
        }
    }

    #[tokio::test]
    async fn premiumize_paced_create_checks_session_at_dispatch() {
        for action in ["replace", "same", "disconnect", "cancel", "keep"] {
            let r = rig("pm-paced");
            let svc = Service::Premiumize;
            r.jobs.set_token(svc, KEY);
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            r.jobs.tick(1_000_000).await;
            r.jobs.tick(1_700_000).await;
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"t"}"#);
            let waiting = Arc::new(tokio::sync::Notify::new());
            let signal = waiting.clone();
            let client = r.jobs.client.clone();
            r.net.during.lock().insert("premiumize.transfer_list", Box::new(move || {
                client.delay_next_premiumize_call();
                signal.notify_one();
            }));
            let step = r.jobs.advance(&id, 2_400_000);
            tokio::pin!(step);
            // The first future yields at the rate limiter after the list returns.
            tokio::select! {
                biased;
                _ = &mut step => panic!("create did not wait"),
                _ = waiting.notified() => {}
            }
            match action {
                "replace" => r.jobs.set_token(svc, "replacement"),
                "same" => r.jobs.set_token(svc, KEY),
                "disconnect" => r.jobs.set_token(svc, ""),
                "cancel" => r.jobs.cancel(&id).unwrap(),
                _ => {}
            }
            step.await;
            r.net.during.lock().clear();
            assert_eq!(r.net.count("premiumize.transfer_create"), usize::from(action == "keep"), "{action}");
            assert!(!only_job(&r).sent, "{action}");
            if action == "keep" {
                assert_eq!(only_job(&r).service_id.as_deref(), Some("t"));
            }
        }
    }

    #[tokio::test]
    async fn premiumize_cancel_during_stall_delete_consumes_receipt_once() {
        let r = pm_owned("pm-stall-cancel", Phase::Cloud).await;
        let jobs = r.jobs.clone();
        let id = only_job(&r).id;
        r.net.during.lock().insert("premiumize.transfer_delete", Box::new(move || jobs.cancel(&id).unwrap()));
        pm_remove(&r, PM_A, 0, 1).await;
        r.net.during.lock().clear();
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_delete", r#"{"status":"success"}"#);
        r.jobs.tick(STALL_MS + 1000).await;
        assert_eq!(r.net.count("premiumize.transfer_delete"), 1);
        let job = only_job(&r);
        assert_eq!(job.phase, Phase::Cancelled);
        assert!(job.service_id.is_none() && !job.added_by_maglev && !job.still_on_service);
        assert!(job.premiumize_account.is_none());
    }

    #[tokio::test]
    async fn premiumize_child_refresh_rechecks_session_at_completion() {
        for code in [Some(ErrorCode::FileChanged), Some(ErrorCode::LinkRefused), None] {
            let r = pm_owned("pm-child-refresh", Phase::Ready).await;
            r.jobs.with(&only_job(&r).id, |j, _| {
                j.files = vec![file("x")];
                j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
                j.link_refusals = 2;
            });
            r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.item_details", PM_MATCH);
            let jobs = r.jobs.clone();
            *r.host.refresh_error.lock() = code;
            *r.host.on_refresh_reply.lock() = Some(Box::new(move || jobs.set_token(Service::Premiumize, KEY)));
            r.jobs.tick(3_100_000).await;
            r.host.on_refresh_reply.lock().take();
            assert_eq!(r.host.refreshed.lock().len(), 1);
            let j = only_job(&r);
            assert_eq!(j.phase, Phase::Ready);
            assert_eq!(j.link_refusals, 2);
            assert!(j.error.is_none());
            assert_eq!(r.host.child_state("dl_1"), ChildState::NeedsLink);
            assert!(!r.jobs.last_refresh.lock().contains_key("dl_1"));
            assert!(r.host.removed.lock().is_empty());
            if code.is_some() {
                *r.host.refresh_error.lock() = None;
                r.net.on("premiumize.account", PM_A);
                r.net.on("premiumize.item_details", PM_MATCH);
                r.jobs.tick(3_101_000).await;
                assert_eq!(r.host.refreshed.lock().len(), 2);
                assert_eq!(only_job(&r).link_refusals, 0);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_child_start_ignores_late_error() {
        let r = pm_owned("pm-child-start", Phase::Ready).await;
        r.jobs.with(&only_job(&r).id, |j, _| j.files = vec![file("x")]);
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.item_details", PM_MATCH);
        let jobs = r.jobs.clone();
        *r.host.start_error.lock() = Some(ErrorCode::FileChanged);
        *r.host.on_start_child.lock() = Some(Box::new(move || jobs.set_token(Service::Premiumize, "replacement")));
        r.jobs.tick(3_100_000).await;
        r.host.on_start_child.lock().take();
        assert_eq!(r.net.count("premiumize.item_details"), 1);
        assert_eq!(only_job(&r).phase, Phase::Ready);
    }

    #[tokio::test]
    async fn premiumize_late_removal_error_cannot_exhaust_attempts() {
        for phase in [Phase::Cleaning, Phase::Cancelling, Phase::Dropping, Phase::Cloud] {
            let r = pm_owned("pm-late-delete", phase).await;
            r.jobs.with(&only_job(&r).id, |j, _| j.failures = REMOVE_TRIES - 1);
            let before = only_job(&r);
            let jobs = r.jobs.clone();
            r.net.during.lock().insert("premiumize.transfer_delete", Box::new(move || jobs.set_token(Service::Premiumize, "replacement")));
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_delete", "broken");
            r.jobs.tick(STALL_MS + 2).await;
            r.net.during.lock().clear();
            assert_eq!(r.net.count("premiumize.transfer_delete"), 1);
            assert_eq!(only_job(&r).phase, phase);
            assert!(only_job(&r) == before);
        }
    }

    #[tokio::test]
    async fn premiumize_late_create_keeps_proof_without_publishing_metadata() {
        for key in ["replacement", ""] {
            let r = rig("pm-late-create");
            let svc = Service::Premiumize;
            r.jobs.set_token(svc, KEY);
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"t","name":"old name"}"#);
            let jobs = r.jobs.clone();
            r.net.during.lock().insert("premiumize.transfer_create", Box::new(move || jobs.set_token(svc, key)));
            for now in [1_000_000, 1_700_000, 2_400_000] {
                r.jobs.tick(now).await;
            }
            r.net.during.lock().clear();
            let job = only_job(&r);
            assert_eq!(r.net.count("premiumize.transfer_create"), 1);
            assert!(job.name.is_empty());
            if key.is_empty() {
                assert_eq!(job.phase, Phase::Cancelled);
                assert!(job.still_on_service);
            } else {
                assert_eq!(job.service_id.as_deref(), Some("t"));
                assert_eq!(job.premiumize_account.as_deref(), Some("101"));
                r.net.on("premiumize.account", PM_B);
                r.jobs.tick(3_100_000).await;
                assert_eq!(only_job(&r).phase, Phase::Failed);
                assert_eq!(r.net.count("premiumize.transfer_list"), 1);
            }
            assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
        }
    }

    #[tokio::test]
    async fn premiumize_only_targeted_not_found_confirms_removal() {
        let missing = r#"{"status":"error","code":"not_found"}"#;
        for at_list in [true, false] {
            let r = pm_owned("pm-missing", Phase::Cleaning).await;
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", if at_list { missing } else { PM_EMPTY });
            r.net.on("premiumize.transfer_delete", missing);
            r.jobs.tick(STALL_MS + 2).await;
            assert_eq!(r.net.count("premiumize.transfer_delete"), usize::from(!at_list));
            let job = only_job(&r);
            if at_list {
                assert_eq!(job.phase, Phase::Cleaning);
                assert_eq!(job.service_id.as_deref(), Some("t"));
                assert_eq!(job.premiumize_account.as_deref(), Some("101"));
                assert!(job.retry_at_ms.is_some());
            } else {
                assert_eq!(job.phase, Phase::Done);
                assert!(job.service_id.is_none() && !job.still_on_service);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_disconnect_during_delete_preserves_the_answer_on_restart() {
        for phase in [Phase::Cleaning, Phase::Cancelling, Phase::Dropping] {
            for confirmed in [true, false] {
                let r = pm_owned("pm-disconnect-delete", phase).await;
                let jobs = r.jobs.clone();
                r.net.during.lock().insert("premiumize.transfer_delete", Box::new(move || {
                    jobs.set_token(Service::Premiumize, "");
                }));
                r.net.on("premiumize.account", PM_A);
                r.net.on("premiumize.transfer_list", PM_EMPTY);
                r.net.on("premiumize.transfer_delete", if confirmed { r#"{"status":"success"}"# } else { "broken" });
                r.jobs.tick(STALL_MS + 2).await;
                r.net.during.lock().clear();
                assert_eq!(r.net.count("premiumize.transfer_delete"), 1);
                let cold = rig_in(r.dir, Settings::default());
                let job = only_job(&cold);
                assert_eq!(job.phase, Phase::Cancelled);
                assert_eq!(job.still_on_service, !confirmed);
                assert_eq!(job.added_by_maglev, !confirmed);
                assert_eq!(job.service_id.is_some(), !confirmed);
                assert_eq!(job.premiumize_account.is_some(), !confirmed);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_delete_cannot_retire_a_replacement_receipt() {
        for change_owner in [true, false] {
            let r = pm_owned("pm-new-receipt", Phase::Cleaning).await;
            let jobs = r.jobs.clone();
            let id = only_job(&r).id;
            r.net.during.lock().insert("premiumize.transfer_delete", Box::new(move || {
                jobs.with(&id, |j, _| {
                    if change_owner {
                        j.premiumize_account = Some("202".into());
                    } else {
                        j.service_id = Some("other".into());
                    }
                });
            }));
            pm_remove(&r, PM_A, 0, 1).await;
            r.net.during.lock().clear();
            let job = only_job(&r);
            assert_eq!(job.phase, Phase::Cleaning);
            assert!(job.added_by_maglev);
            assert_eq!(job.service_id.as_deref(), Some(if change_owner { "t" } else { "other" }));
            assert_eq!(job.premiumize_account.as_deref(), Some(if change_owner { "202" } else { "101" }));
        }
    }

    #[tokio::test]
    async fn premiumize_late_delete_success_is_not_repeated() {
        for phase in [Phase::Cleaning, Phase::Cloud] {
            let r = pm_owned("pm-deleted", phase).await;
            let jobs = r.jobs.clone();
            r.net.during.lock().insert("premiumize.transfer_delete", Box::new(move || jobs.set_token(Service::Premiumize, KEY)));
            pm_remove(&r, PM_A, 0, 1).await;
            r.net.during.lock().clear();
            assert!(only_job(&r).service_id.is_none());
            r.jobs.tick(STALL_MS + 1000).await;
            assert_eq!(r.net.count("premiumize.transfer_delete"), 1);
        }
    }

    #[tokio::test]
    async fn premiumize_current_refresh_refusal_still_fails_on_third_attempt() {
        let r = pm_owned("pm-third-refusal", Phase::Ready).await;
        r.jobs.with(&only_job(&r).id, |j, _| {
            j.files = vec![file("x")];
            j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
            j.link_refusals = 2;
        });
        r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
        *r.host.refresh_error.lock() = Some(ErrorCode::LinkRefused);
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.item_details", PM_MATCH);
        r.jobs.tick(3_100_000).await;
        assert_eq!(only_job(&r).link_refusals, 3);
        assert_eq!(only_job(&r).phase, Phase::Failed);
    }

    #[tokio::test]
    async fn premiumize_late_cache_answer_leaves_lookup_pending() {
        let r = rig("pm-late-cache");
        r.jobs.set_token(Service::Premiumize, KEY);
        r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("premiumize.cache_check", Box::new(move || jobs.set_token(Service::Premiumize, KEY)));
        r.net.on("premiumize.cache_check", PM_MISS);
        r.jobs.tick(1_000_000).await;
        r.net.during.lock().clear();
        assert_eq!(r.net.count("premiumize.cache_check"), 1);
        assert_eq!(only_job(&r).phase, Phase::Checking);
    }

    #[tokio::test]
    async fn premiumize_media_renewal_checks_id() {
        check_media_link(true, 1, PM_OTHER, false).await;
    }

    #[tokio::test]
    async fn premiumize_media_start_checks_size() {
        check_media_link(false, 2, PM_MATCH, false).await;
    }

    #[tokio::test]
    async fn premiumize_media_renewal_checks_size() {
        check_media_link(true, 2, PM_MATCH, false).await;
    }

    #[tokio::test]
    async fn premiumize_media_requires_complete_metadata_even_for_empty_files() {
        let no_id = r#"{"status":"success","name":"x","size":1,"link":"https://cdn.example/x"}"#;
        let no_size = r#"{"status":"success","id":"0","name":"x","link":"https://cdn.example/x"}"#;
        for renew in [false, true] {
            check_media_link(renew, 1, no_id, false).await;
            check_media_link(renew, 0, no_size, false).await;
            check_media_link(renew, 0, PM_MATCH, false).await;
        }
    }

    #[tokio::test]
    async fn premiumize_media_matching_start_and_renewal_succeed() {
        let empty = r#"{"status":"success","id":0,"name":"x","size":0,"link":"https://cdn.example/new"}"#;
        for renew in [false, true] {
            check_media_link(renew, 1, PM_MATCH, true).await;
            check_media_link(renew, 0, empty, true).await;
        }
    }

    #[tokio::test]
    async fn premiumize_saved_ids_require_the_same_customer() {
        for (phase, files, renew) in [
            (Phase::Adding, false, false),
            (Phase::Cloud, false, false),
            (Phase::Ready, false, false),
            (Phase::Ready, true, false),
            (Phase::Ready, true, true),
        ] {
            for restart in [false, true] {
                let r = pm_owned("pm-read", phase).await;
                let id = only_job(&r).id;
                r.jobs.with(&id, |j, _| {
                    if files {
                        j.files = vec![file("x")];
                    }
                    if renew {
                        j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
                    }
                });
                let r = if restart { rig_in(r.dir, Settings::default()) } else { r };
                r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
                r.jobs.set_token(Service::Premiumize, "replacement");
                r.net.on("premiumize.account", PM_B);
                r.net.on("premiumize.transfer_list", PM_EMPTY);
                r.net.on("premiumize.item_details", r#"{"status":"success","id":"0","name":"x","size":1,"link":"https://cdn.example/x"}"#);
                let before = r.net.count("premiumize.transfer_list");
                // Exercise account replacement before the separate 48-hour stall policy.
                r.jobs.tick(3_100_000).await;
                assert_eq!(r.net.count("premiumize.transfer_list"), before);
                assert_eq!(r.net.count("premiumize.item_details"), 0);
                assert!(r.host.started.lock().is_empty() && r.host.refreshed.lock().is_empty());
                let job = only_job(&r);
                assert_eq!(job.phase, Phase::Failed, "{phase:?}");
                assert_eq!(job.error.unwrap().code, "DEBRID_OTHER_ACCOUNT");
                assert!(job.still_on_service);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_late_identity_cannot_start_a_child() {
        let r = pm_owned("pm-read-late", Phase::Ready).await;
        let id = only_job(&r).id;
        r.jobs.with(&id, |j, _| j.files = vec![file("x")]);
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("premiumize.account", Box::new(move || jobs.set_token(Service::Premiumize, "replacement")));
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.item_details", r#"{"status":"success","id":"0","name":"x","size":1,"link":"https://cdn.example/x"}"#);
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.item_details"), 0);
        assert!(r.host.started.lock().is_empty());
        r.net.during.lock().clear();
        r.net.on("premiumize.account", PM_A);
        ticks(&r, 1).await;
        assert_eq!(r.host.started.lock().len(), 1);
    }

    #[tokio::test]
    async fn premiumize_shared_file_survives_cleanup() {
        let r = pm_owned("pm-shared", Phase::Cleaning).await;
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"u","file_id":"x"},{"id":"t","file_id":"x"}]}"#);
        pm_remove(&r, PM_A, 0, 1).await;
    }

    #[tokio::test]
    async fn premiumize_rotation_before_removal() {
        for phase in [Phase::Cleaning, Phase::Cancelling, Phase::Cloud, Phase::Dropping] {
            for restart in [false, true] {
                let r = pm_owned("pm-rotate", phase).await;
                let r = if restart { rig_in(r.dir, Settings::default()) } else { r };
                r.jobs.set_token(Service::Premiumize, "replacement");
                pm_remove(&r, PM_B, 0, 0).await;
                assert_ne!(only_job(&r).phase, phase);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_unverified_creator_never_sends_create() {
        for rotate in [false, true] {
            let r = rig("pm-create-proof");
            r.jobs.set_token(Service::Premiumize, KEY);
            r.jobs.add(MAGNET, Service::Premiumize, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            if rotate {
                let jobs = r.jobs.clone();
                r.net.during.lock().insert("premiumize.account", Box::new(move || jobs.set_token(Service::Premiumize, "replacement")));
            }
            r.net.on("premiumize.account", if rotate { PM_A } else { r#"{"status":"success","customer_id":" "}"# });
            r.net.on("premiumize.cache_check", PM_MISS);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            ticks(&r, 3).await;
            assert_eq!(r.net.count("premiumize.transfer_create"), 0);
            assert!(!only_job(&r).sent);
        }
    }

    #[tokio::test]
    async fn premiumize_cleanup_rechecks_settings_and_session_after_pacing() {
        for change in ["keep", "disconnect", "same", "unchanged"] {
            let r = pm_owned("pm-cleanup-wait", Phase::Cleaning).await;
            let id = only_job(&r).id;
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t"}]}"#);
            r.net.on("premiumize.transfer_delete", r#"{"status":"success"}"#);
            let waiting = Arc::new(tokio::sync::Notify::new());
            let signal = waiting.clone();
            let client = r.jobs.client.clone();
            r.net.during.lock().insert("premiumize.transfer_list", Box::new(move || {
                client.delay_next_premiumize_call();
                signal.notify_one();
            }));
            let step = r.jobs.advance(&id, 3_100_000);
            tokio::pin!(step);
            tokio::select! {
                biased;
                _ = &mut step => panic!("cleanup did not wait"),
                _ = waiting.notified() => {}
            }
            match change {
                "keep" => r.jobs.set_settings(Settings { remove_done: false, ..Settings::default() }),
                "disconnect" => r.jobs.set_token(Service::Premiumize, ""),
                "same" => r.jobs.set_token(Service::Premiumize, KEY),
                _ => {}
            }
            step.await;
            assert_eq!(r.net.count("premiumize.transfer_delete"), usize::from(change == "unchanged"), "{change}");
            if change == "keep" {
                assert_eq!(only_job(&r).phase, Phase::Done);
                assert!(only_job(&r).still_on_service);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_disabled_cleanup_survives_restart_but_explicit_cancel_still_works() {
        for phase in [Phase::Cleaning, Phase::Cancelling] {
            let r = pm_owned("pm-cleanup-disabled", phase).await;
            let cold = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
            cold.jobs.set_token(Service::Premiumize, KEY);
            pm_remove(&cold, PM_A, 0, usize::from(phase == Phase::Cancelling)).await;
            if phase == Phase::Cleaning {
                assert!(only_job(&cold).still_on_service);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_rotation_during_removal() {
        for endpoint in ["premiumize.account", "premiumize.transfer_list"] {
            let r = pm_owned("pm-inflight", Phase::Cancelling).await;
            let jobs = r.jobs.clone();
            r.net.during.lock().insert(endpoint, Box::new(move || jobs.set_token(Service::Premiumize, "replacement")));
            pm_remove(&r, PM_A, 0, 0).await;
            assert_eq!(only_job(&r).phase, Phase::Cancelling);
        }
    }

    #[tokio::test]
    async fn premiumize_missing_proof_keeps_remote() {
        for answer in ["broken", r#"{"status":"success","customer_id":" "}"#, PM_B] {
            let r = pm_owned("pm-unverified", Phase::Cleaning).await;
            pm_remove(&r, answer, 0, 0).await;
        }
        // A restored legacy job can get an account label after creation. That is not proof.
        let r = rig("pm-legacy");
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.added_by_maglev = true;
            j.phase = Phase::Cancelling;
            j.service_id = Some("t".into());
        });
        r.jobs.note_account(Service::Premiumize, "202");
        pm_remove(&r, PM_B, 0, 0).await;
    }

    #[tokio::test]
    async fn premiumize_same_customer_new_key_after_restart() {
        let r = pm_owned("pm-renew", Phase::Cleaning).await;
        let r = rig_in(r.dir, Settings::default());
        r.jobs.set_token(Service::Premiumize, "renewed");
        pm_remove(&r, PM_A, 0, 1).await;
        assert_eq!(r.net.count("premiumize.account"), 1);
    }

    #[tokio::test]
    async fn premiumize_cached_selection_refreshes_without_creating_a_transfer() {
        let r = rig("pm-hit");
        for _ in 0..4 {
            r.net.on("premiumize.account", PM_A);
        }
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.net.on("premiumize.cache_check", r#"{"status":"success","response":[true]}"#);
        for _ in 0..3 {
            r.net.on("premiumize.directdl", PM_FILES);
        }
        ticks(&r, 5).await;
        assert_eq!(only_job(&r).files.len(), 2);
        assert!(r.host.started.lock().is_empty());
        r.jobs.choose_files(&id, Some(vec!["b".into()])).unwrap();
        ticks(&r, 2).await;
        assert_eq!(r.net.count("premiumize.directdl"), 1, "the first download uses the list already read");
        assert_eq!(r.host.started.lock()[0].0, LINK);
        r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
        ticks(&r, 2).await;
        assert_eq!(r.host.refreshed.lock().as_slice(), ["dl_1"]);
        assert_eq!(r.host.started.lock().len(), 1);
        assert_eq!(r.net.count("premiumize.transfer_create"), 0);
        let saved = std::fs::read_to_string(store::path_in(&r.dir)).unwrap();
        assert!(!saved.contains("secret-link") && !saved.contains(KEY));
        r.jobs.set_token(Service::Premiumize, "");
        assert!(!r.tokens.has(Service::Premiumize));
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert!(!only_job(&r).still_on_service);
    }

    #[tokio::test]
    async fn premiumize_explicit_busy_create_retries_only_after_saved_deadline() {
        let svc = Service::Premiumize;
        for code in ["rate_limit_reached", "service_down", "transient_error"] {
            let r = rig(code);
            r.jobs.set_token(svc, KEY);
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", &format!(r#"{{"status":"error","code":"{code}"}}"#));
            for now in [1_000_000, 1_700_000, 2_400_000] {
                r.jobs.tick(now).await;
            }
            assert_eq!(r.net.count("premiumize.transfer_create"), 1);
            let job = only_job(&r);
            assert_eq!(job.phase, Phase::Adding);
            assert!(!job.sent && job.service_id.is_none() && !job.added_by_maglev, "{code}");
            let due = job.retry_at_ms.unwrap();
            assert!(due >= 2_405_000);
            let resumed = rig_in(r.dir, Settings::default());
            resumed.jobs.set_token(svc, KEY);
            resumed.net.on("premiumize.account", PM_A);
            resumed.net.on("premiumize.transfer_list", PM_EMPTY);
            resumed.net.on("premiumize.transfer_create", r#"{"status":"success","id":"t"}"#);
            resumed.jobs.tick(due - 1).await;
            assert_eq!(resumed.net.count("premiumize.transfer_create"), 0);
            resumed.jobs.tick(due).await;
            assert_eq!(resumed.net.count("premiumize.transfer_create"), 1);
            assert_eq!(only_job(&resumed).service_id.as_deref(), Some("t"));
            assert_eq!(resumed.net.count("premiumize.transfer_delete"), 0);
        }
    }

    #[tokio::test]
    async fn premiumize_retry_after_starts_when_the_busy_answer_arrives() {
        use super::super::http::HttpReply;
        for elapsed in [8_000, 12_000] {
            let r = rig("pm-delayed-refusal");
            let svc = Service::Premiumize;
            r.jobs.set_token(svc, KEY);
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            r.jobs.tick(1_000_000).await;
            r.jobs.tick(1_700_000).await;
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            let reply = HttpReply {
                status: 200,
                retry_after: Some(Duration::from_secs(10)),
                body: r#"{"status":"error","code":"rate_limit_reached"}"#.into(),
            };
            r.net.script.lock().entry("premiumize.transfer_create").or_default().push_back(Ok(reply));
            // Backdate only the poll. The fake answers immediately, without a real sleep.
            let earliest_receipt = now_ms();
            r.jobs.tick(earliest_receipt - elapsed).await;
            let due = only_job(&r).retry_at_ms.unwrap();
            assert!(due >= earliest_receipt + 10_000, "{elapsed}");
            assert_eq!(r.jobs.service_until.lock().get(&svc).copied(), Some(due));
            r.jobs.tick(due - 1).await;
            assert_eq!(r.net.count("premiumize.transfer_create"), 1);
        }
    }

    #[tokio::test]
    async fn premiumize_ambiguous_or_stale_busy_create_cannot_replay() {
        let svc = Service::Premiumize;
        for (body, stale) in [
            (r#"{"status":"error","code":"unknown_error"}"#, false),
            (r#"{"status":"error","code":"service_down","id":"t"}"#, false),
            (r#"{"status":"error","code":"transient_error"}"#, true),
        ] {
            let r = rig("pm-busy-uncertain");
            r.jobs.set_token(svc, KEY);
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("premiumize.cache_check", PM_MISS);
            r.net.on("premiumize.account", PM_A);
            r.net.on("premiumize.transfer_list", PM_EMPTY);
            r.net.on("premiumize.transfer_create", body);
            if stale {
                let jobs = r.jobs.clone();
                r.net.during.lock().insert("premiumize.transfer_create", Box::new(move || jobs.set_token(svc, KEY)));
            }
            ticks(&r, 3).await;
            r.net.during.lock().clear();
            assert!(only_job(&r).sent);
            let resumed = rig_in(r.dir, Settings::default());
            resumed.jobs.set_token(svc, KEY);
            ticks(&resumed, 2).await;
            assert_eq!(only_job(&resumed).phase, Phase::Failed);
            assert_eq!(r.net.count("premiumize.transfer_create"), 1);
            assert_eq!(resumed.net.count("premiumize.transfer_create"), 0);
        }
    }

    #[tokio::test]
    async fn premiumize_lost_create_never_adds_again_after_restart() {
        let r = rig("pm-lost");
        r.net.on("premiumize.account", PM_A);
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.net.on("premiumize.cache_check", PM_MISS);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        r.jobs.approve(&id).unwrap();
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_create", "broken");
        ticks(&r, 2).await;
        assert!(only_job(&r).sent);
        let resumed = rig_in(r.dir, Settings::default());
        resumed.jobs.set_token(Service::Premiumize, KEY);
        ticks(&resumed, 4).await;
        assert_eq!(resumed.net.count("premiumize.transfer_create"), 0);
        assert_eq!(only_job(&resumed).phase, Phase::Failed);
        resumed.jobs.cancel(&id).unwrap();
        ticks(&resumed, 1).await;
        assert!(only_job(&resumed).still_on_service);
    }

    #[tokio::test]
    async fn premiumize_incomplete_snapshot_stops_before_create() {
        let r = rig("pm-preflight");
        r.net.on("premiumize.account", PM_A);
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.net.on("premiumize.cache_check", PM_MISS);
        ticks(&r, 1).await;
        r.jobs.approve(&id).unwrap();
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":null}"#);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"old"}"#);
        ticks(&r, 2).await;
        assert_eq!(r.net.count("premiumize.transfer_create"), 0);
        assert_eq!(only_job(&r).phase, Phase::Failed);
        assert!(!only_job(&r).sent && !only_job(&r).added_by_maglev);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.transfer_delete"), 0);
    }

    #[tokio::test]
    async fn premiumize_reapproval_cannot_delete_an_existing_file() {
        let r = rig_in(tmp("pm-reapprove"), Settings { not_cached: NotCached::Fetch, remove_done: true });
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        let tok = r.tokens.get(Service::Premiumize).unwrap();
        assert!(r.jobs.on_lookup(&id, Cached::No, &tok));
        r.jobs.begin_add(&id, &tok, 0).unwrap();
        r.jobs.set_settings(Settings::default());
        let copy = super::super::client::Copy { id: "new".into(), ready: false, name: String::new(), size: 0 };
        assert!(r.jobs.on_added(&id, copy, true, Some("101".into()), &tok));
        r.net.on("premiumize.account", PM_A);
        r.net.on("premiumize.account", PM_A);
        assert_eq!(only_job(&r).phase, Phase::Dropping);
        r.net.on("premiumize.transfer_list", PM_EMPTY);
        r.net.on("premiumize.transfer_delete", r#"{"status":"success"}"#);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        r.jobs.approve(&id).unwrap();
        let existing = r#"{"status":"success","transfers":[{"id":"old","status":"finished","file_id":"x"}]}"#;
        r.net.on("premiumize.transfer_list", existing);
        r.net.on("premiumize.transfer_create", r#"{"status":"success","id":"old"}"#);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).service_id.as_deref(), Some("old"));
        r.jobs.cancel(&id).unwrap();
        r.net.on("premiumize.transfer_list", existing);
        r.net.on("premiumize.item_delete", r#"{"status":"success"}"#);
        ticks(&r, 1).await;
        assert_eq!(r.net.count("premiumize.item_delete"), 0);
        assert_eq!(r.net.count("premiumize.transfer_delete"), 1);
    }

    #[tokio::test]
    async fn premiumize_cleanup_requires_final_delivery_even_after_restart() {
        for (folder, direct) in [
            ("/storage/emulated/0/Android/data/app/files/Download/Staging/.picked/a", false),
            ("/data/user/0/app/files/Staging", false),
            ("", false),
            ("/storage/emulated/0/Download/Maglev", true),
        ] {
            for phase in [Phase::Downloading, Phase::Cleaning] {
                let r = rig("pm-delivery");
                r.jobs.set_token(Service::Premiumize, KEY);
                let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
                r.jobs.with(&id, |j, _| {
                    j.phase = phase;
                    j.folder = folder.into();
                    j.premiumize_account = Some("101".into());
                    j.added_by_maglev = true;
                    j.service_id = Some("t".into());
                    j.files = vec![file("x")];
                    j.children = vec![Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None }];
                });
                let r = if phase == Phase::Cleaning { rig_in(r.dir, Settings::default()) } else { r };
                r.jobs.set_token(Service::Premiumize, KEY);
                r.net.on("premiumize.account", PM_A);
                r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
                r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","file_id":"x"}]}"#);
                r.net.on("premiumize.item_delete", r#"{"status":"success"}"#);
                r.net.on("premiumize.transfer_delete", r#"{"status":"success"}"#);
                ticks(&r, 2).await;
                assert_eq!(r.net.count("premiumize.item_delete"), 0, "{folder}");
                assert_eq!(r.net.count("premiumize.transfer_delete"), usize::from(direct));
                assert_eq!(only_job(&r).phase, Phase::Done);
                assert_eq!(only_job(&r).still_on_service, !direct);
            }
        }
    }

    #[tokio::test]
    async fn premiumize_duplicate_cloud_paths_stop_before_selection_and_keep_the_transfer() {
        let r = rig("pm-paths");
        r.net.on("premiumize.account", PM_A);
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Cloud;
            j.premiumize_account = Some("101".into());
            j.added_by_maglev = true;
            j.service_id = Some("t".into());
        });
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","folder_id":"root"}]}"#);
        r.net.on("premiumize.folder_list", r#"{"status":"success","content":[{"id":"1","name":"x","type":"file","size":1},{"id":"2","name":"x","type":"file","size":2}]}"#);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Failed);
        assert!(only_job(&r).files.is_empty() && r.host.started.lock().is_empty());
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert!(only_job(&r).still_on_service);
        assert_eq!(r.net.count("premiumize.transfer_list"), 1);
    }

    #[tokio::test]
    async fn premiumize_saved_duplicate_keys_cannot_share_a_finished_child() {
        let r = rig("pm-duplicate");
        r.jobs.set_token(Service::Premiumize, KEY);
        let id = r.jobs.add(MAGNET, Service::Premiumize, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Downloading;
            j.added_by_maglev = true;
            j.service_id = Some("t".into());
            j.files = vec![file("x"), JobFile { service_id: "2".into(), ..file("x") }];
            j.chosen = Some(vec!["x".into()]);
            j.children = vec![Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None }];
        });
        let r = rig_in(r.dir, Settings::default());
        r.jobs.set_token(Service::Premiumize, KEY);
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::Failed);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert!(only_job(&r).still_on_service);
        assert_eq!(r.net.count("premiumize.transfer_list"), 0);
    }

    #[tokio::test]
    async fn premiumize_deep_tree_cannot_turn_into_a_single_file() {
        let r = rig("pm-depth");
        r.jobs.set_token(Service::Premiumize, KEY);
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","folder_id":"root"}]}"#);
        r.net.on("premiumize.folder_list", r#"{"status":"success","content":[{"id":"x","name":"one","type":"file","size":2},{"id":"a","name":"a","type":"folder"}]}"#);
        for id in 1..=8 {
            let body = json!({"status":"success","content":[{"id":id,"name":"sub","type":"folder"}]});
            r.net.on("premiumize.folder_list", &body.to_string());
        }
        let key = r.jobs.token(Service::Premiumize).unwrap();
        assert!(r.jobs.client.status(Service::Premiumize, &key, "t").await.is_err());
    }

    #[tokio::test]
    async fn premiumize_cleanup_never_deletes_the_file_or_parent() {
        let r = rig("pm-clean");
        r.net.on("premiumize.account", PM_A);
        r.jobs.set_token(Service::Premiumize, KEY);
        r.net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","folder_id":"parent","file_id":"x"}]}"#);
        for endpoint in ["premiumize.item_delete", "premiumize.transfer_delete", "premiumize.folder_delete"] {
            r.net.on(endpoint, r#"{"status":"success"}"#);
        }
        r.jobs.client.remove(Service::Premiumize, &r.jobs.token(Service::Premiumize).unwrap(), "t", Some("101"), r.tokens, &|| true, || true).await.unwrap();
        assert_eq!(r.net.count("premiumize.folder_delete"), 0);
        assert_eq!(r.net.count("premiumize.item_delete"), 0);
    }

    const TB_NOT_FOUND_LIST: &str = r#"{"success":true,"detail":"x","data":[]}"#;
    const TB_CACHED: &str = r#"{"success":true,"detail":"x","data":[{"hash":"0123456789abcdef0123456789abcdef01234567","name":"n","size":10}]}"#;
    const TB_CREATED: &str = r#"{"success":true,"detail":"Added","data":{"hash":"x","torrent_id":42,"name":"n"}}"#;
    const TB_READY_ONE: &str = r#"{"success":true,"detail":"x","data":{"id":42,"hash":"0123456789abcdef0123456789abcdef01234567","name":"movie","size":10,"progress":1,"download_state":"cached","download_present":true,"files":[{"id":0,"name":"movie/a.mkv","size":10}]}}"#;
    const TB_LINK: &str = r#"{"success":true,"detail":"x","data":"https://cdn.example.test/dl/secret-link-123"}"#;
    const DL_EMPTY: &str = r#"{"success":true,"value":[],"pagination":{"page":0,"pages":0,"next":-1,"previous":-1}}"#;
    const DL_ADDED: &str = r#"{"success":true,"value":{"id":"2115ca3cf4356d24510"}}"#;
    const DL_PUBLIC: &[u8] = b"d4:infod6:lengthi16384e4:name5:h.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllllee";
    const DL_PRIVATE: &[u8] = b"d4:infod6:lengthi16384e4:name5:h.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllll7:privatei1eee";

    #[tokio::test]
    async fn debridlink_asks_before_post_and_retains_the_seedbox_copy_on_cancel() {
        let r = rig("debridlink-approval");
        let svc = Service::DebridLink;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        r.net.on("debridlink.list", DL_EMPTY);
        r.net.on("debridlink.add", DL_ADDED);
        r.jobs.advance(&id, 1_000_000).await;
        r.jobs.advance(&id, 1_100_000).await;
        let waiting = only_job(&r);
        assert_eq!((waiting.phase, waiting.cached), (Phase::Ask, super::super::machine::Seen::Unknown));
        assert_eq!(r.net.count("debridlink.add"), 0);
        r.jobs.approve(&id).unwrap();
        r.jobs.advance(&id, 1_200_000).await;
        let copy = only_job(&r);
        assert_eq!(copy.phase, Phase::Cloud);
        assert!(!copy.added_by_maglev);
        r.jobs.cancel(&id).unwrap();
        r.jobs.advance(&id, 1_300_000).await;
        let stopped = only_job(&r);
        assert_eq!(stopped.phase, Phase::Cancelled);
        assert!(stopped.still_on_service);
        assert_eq!(*r.net.log.lock(), ["debridlink.list", "debridlink.add"]);
    }

    #[test]
    fn debridlink_completion_keeps_the_remote_reference_with_cleanup_enabled() {
        let r = rig("debridlink-finished");
        let svc = Service::DebridLink;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |job, _| {
            job.phase = Phase::Downloading;
            job.service_id = Some("2115ca3cf4356d24510".into());
            // Even a stale ownership flag from a different version must not trigger remote cleanup.
            job.added_by_maglev = true;
        });
        assert!(r.jobs.apply(&id, Event::ChildrenFinished));
        let done = only_job(&r);
        assert_eq!(done.phase, Phase::Done);
        assert!(done.still_on_service);
        assert!(done.can_extend_under(&Settings::default().policy()));
        assert!(r.net.log.lock().is_empty());
    }

    #[test]
    fn debridlink_file_admission_binds_exact_public_preview_and_cleans_up_after_forget() {
        let r = rig("debridlink-spool");
        let svc = Service::DebridLink;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let file = r.dir.join("fixture.torrent");
        let file = file.to_str().unwrap();
        let opts = AddOptions::default;
        let add = |digest| r.jobs.add_checked(file, svc, opts(), 100, digest, |_| false);
        std::fs::write(file, DL_PRIVATE).unwrap();
        let private_digest = super::torrent_file_digest(DL_PRIVATE);
        let error = add(Some(&private_digest)).unwrap_err();
        assert!(error.message.contains("only be downloaded directly"));
        assert_eq!(error.code, ErrorCode::InvalidSource);

        std::fs::write(file, DL_PUBLIC).unwrap();
        let digest = super::torrent_file_digest(DL_PUBLIC);
        assert_eq!(add(None).unwrap_err().code, ErrorCode::InvalidSource);
        assert_eq!(add(Some(&private_digest)).unwrap_err().code, ErrorCode::InvalidSource);
        // A change outside the info dictionary has the same infohash, but it is a different upload.
        let changed = [b"d8:announce25:https://tracker.invalid/a".as_slice(), &DL_PUBLIC[1..]].concat();
        std::fs::write(file, &changed).unwrap();
        let old_hash = librqbit::torrent_from_bytes(DL_PUBLIC).unwrap().info_hash;
        assert_eq!(librqbit::torrent_from_bytes(&changed).unwrap().info_hash, old_hash);
        assert!(add(Some(&digest)).unwrap_err().message.contains("file changed"));
        std::fs::write(file, DL_PUBLIC).unwrap();
        let id = add(Some(&digest)).unwrap();
        let job = only_job(&r);
        assert_ne!(job.source, file);
        assert_eq!(std::fs::read(&job.source).unwrap(), DL_PUBLIC);
        std::fs::remove_file(file).unwrap();

        let resumed = rig_in(r.dir.clone(), Settings::default());
        assert!(matches!(resumed.jobs.read_source(&only_job(&resumed)).unwrap(), Source::File { bytes, .. } if bytes == DL_PUBLIC));
        resumed.jobs.with(&id, |j, _| j.phase = Phase::Cancelled);
        resumed.jobs.forget(&id).unwrap();
        assert!(!Path::new(&job.source).exists());
        assert!(r.net.log.lock().is_empty());
        assert!(resumed.net.log.lock().is_empty());
    }

    const TB_OK: &str = r#"{"success":true,"detail":"x","data":null}"#;
    const BAD_TOKEN: &str = r#"{"success":false,"error":"BAD_TOKEN","detail":"x","data":null}"#;
    const AD_EMPTY: &str = r#"{"status":"success","data":{"magnets":[]}}"#;
    const AD_UP_NOT_READY: &str = r#"{"status":"success","data":{"magnets":[{"hash":"0123456789abcdef0123456789abcdef01234567","name":"n","size":5,"ready":false,"id":77}]}}"#;
    const AD_UP_READY: &str = r#"{"status":"success","data":{"magnets":[{"hash":"0123456789abcdef0123456789abcdef01234567","name":"n","size":5,"ready":true,"id":77}]}}"#;
    const AD_OK: &str = r#"{"status":"success","data":{"message":"Magnet was successfully deleted"}}"#;

    /// One ID, listed without its hash.
    const AD_NO_HASH: &str = r#"{"status":"success","data":{"magnets":[{"id":77,"statusCode":1}]}}"#;
    const OC_CREATED: &str = r#"{"requestId":"5f1a2b","fileName":"movie","status":"created","originalLink":"magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567"}"#;

    /// The list, add and delete calls, an empty list, and an add's answer.
    fn add_calls(svc: Service) -> (&'static str, &'static str, &'static str, &'static str, &'static str) {
        match svc {
            Service::AllDebrid => ("alldebrid.magnet_status", "alldebrid.magnet_upload", "alldebrid.magnet_delete", AD_EMPTY, AD_UP_NOT_READY),
            _ => ("offcloud.history", "offcloud.cloud", "offcloud.remove", "[]", OC_CREATED),
        }
    }

    async fn ticks(r: &Rig, n: usize) {
        static CLOCK: AtomicI64 = AtomicI64::new(1_000_000);
        for _ in 0..n {
            r.jobs.tick(CLOCK.fetch_add(700_000, Ordering::SeqCst)).await;
        }
    }

    fn job_with(folder: &str, name: &str, paths: &[&str]) -> Job {
        let mut j = Job::default();
        j.folder = folder.into();
        j.name = name.into();
        j.files = paths
            .iter()
            .enumerate()
            .map(|(i, p)| JobFile { key: format!("f{i}"), path: (*p).into(), size: 1, service_id: "s".into() })
            .collect();
        j
    }

    #[test]
    fn a_torrents_own_tree_is_kept_and_not_wrapped_in_its_name_again() {
        let j = job_with("/d", "TorBox torrent name", &["Anime/a.mkv", "Anime/b.mkv"]);
        assert_eq!(child_folder(&j, "Anime/a.mkv"), PathBuf::from("/d/Anime"));
        assert!(j.keeps_own_tree(), "a path with a folder is a tree of its own");
    }

    #[test]
    fn a_flat_path_in_a_multi_file_job_takes_the_torrent_name() {
        let j = job_with("/d", "Show", &["a.mkv", "b.srt"]);
        assert_eq!(child_folder(&j, "a.mkv"), PathBuf::from("/d/Show"));
        assert!(j.keeps_own_tree(), "even a flat batch owns its folder");
    }

    #[test]
    fn one_flat_file_stays_in_the_job_folder() {
        let j = job_with("/d", "Show", &["a.mkv"]);
        assert_eq!(child_folder(&j, "a.mkv"), PathBuf::from("/d"));
    }

    #[tokio::test]
    async fn restricted_sources_cannot_be_admitted_or_dispatched_after_restore() {
        for marker in ["1", "unknown"] {
            let r = rig(&format!("restricted-{marker}"));
            r.jobs.set_token(Service::TorBox, KEY);
            let source = format!("{MAGNET}&x.maglev.private={marker}");
            let error = r.jobs.add(&source, Service::TorBox, AddOptions::default(), 100).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidSource);
            assert!(r.jobs.inner.lock().jobs.is_empty());
            assert!(r.net.log.lock().is_empty());
            assert!(super::check_debrid_source(&source).is_err());
            assert!(super::check_debrid_source(MAGNET).is_ok());

            for (i, phase) in [Phase::Checking, Phase::Adding, Phase::Cloud, Phase::Ready, Phase::Cancelling].into_iter().enumerate() {
                let id = format!("saved-{i}");
                let mut job = Job::new(id, Service::TorBox, source.clone(), HASH.into(), 100);
                job.phase = phase;
                job.sent = true;
                r.jobs.insert_for_test(job);
            }
            let restarted = rig_in(r.dir.clone(), Settings::default());
            restarted.jobs.set_token(Service::TorBox, KEY);
            assert_eq!(restarted.jobs.magnet("saved-0").unwrap_err().code, ErrorCode::InvalidSource);
            assert_eq!(restarted.jobs.snapshots(1)[0]["private_discovery"], true);
            ticks(&restarted, 2).await;
            assert!(restarted.net.log.lock().is_empty());
            let saved = restarted.jobs.inner.lock();
            assert_eq!(saved.jobs.len(), 5);
            assert_eq!(saved.jobs["saved-4"].phase, Phase::Cancelled);
            assert!(saved.jobs.values().filter(|j| j.id != "saved-4").all(|j| j.phase == Phase::Failed));
            assert!(saved.jobs.values().all(|j| j.still_on_service));
        }
    }

    // An older version may have saved such a job after its files came down. It is done, and its copy is left alone.
    #[tokio::test]
    async fn a_finished_restricted_job_ends_without_a_call_to_the_service() {
        let r = rig("restricted-cleaning");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "owner");
        let mut job = Job::new("saved".into(), Service::TorBox, format!("{MAGNET}&x.maglev.private=1"), HASH.into(), 100);
        job.phase = Phase::Cleaning;
        job.service_id = Some("42".into());
        job.added_by_maglev = true;
        job.account_id = Some("owner".into());
        r.jobs.insert_for_test(job);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.still_on_service, j.error.is_none()), (Phase::Done, true, true));
        assert!(r.net.log.lock().is_empty());
    }

    #[test]
    fn snapshots_keep_file_order_and_the_first_child_for_each_key() {
        let r = rig("snapshot-file-order");
        let mut job = Job::new("saved".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        job.files = ["c", "b", "a"].into_iter()
            .map(|key| JobFile { key: key.into(), path: key.into(), size: 1, service_id: key.into() })
            .collect();
        job.chosen = Some(vec!["a".into(), "c".into(), "a".into()]);
        job.children = [("a", "first"), ("c", "second"), ("a", "later")].into_iter()
            .map(|(key, id)| Child { file_key: key.into(), download_id: id.into(), transfer_instance: None })
            .collect();
        assert_eq!(job.wanted_files().iter().map(|f| f.key.as_str()).collect::<Vec<_>>(), ["c", "a"]);
        r.jobs.insert_for_test(job);

        assert_eq!(r.jobs.snapshots(1)[0]["files"], json!([
            { "key": "c", "path": "c", "size": 1, "chosen": true, "download_id": "second" },
            { "key": "b", "path": "b", "size": 1, "chosen": false, "download_id": null },
            { "key": "a", "path": "a", "size": 1, "chosen": true, "download_id": "first" }
        ]));
    }

    /// Mark a saved job as an older version may have left it: sent to a service although its source is restricted.
    fn restrict(r: &Rig, id: &str) {
        r.jobs.with(id, |j, _| j.source = format!("{MAGNET}&x.maglev.private=1"));
    }

    #[tokio::test]
    async fn a_restricted_kept_transfer_refuses_more_files_before_any_request() {
        let (r, id) = partial("restricted-more", true);
        assert_eq!(r.jobs.snapshots(1)[0]["can_add_files"], true);
        restrict(&r, &id);
        let before = only_job(&r);
        assert_eq!(r.jobs.snapshots(1)[0]["can_add_files"], false);
        // The plan is not known here, so an unguarded pick would read the account first.
        let refused = r.jobs.pick_files(&id, Some(vec![SECOND.into()]), 1).await;
        assert_eq!(refused.unwrap_err().code, ErrorCode::InvalidSource);
        assert!(r.jobs.choose_files(&id, Some(vec![SECOND.into()])).is_err());
        assert_eq!(r.jobs.retry(&id).unwrap_err().code, ErrorCode::InvalidSource);
        assert_eq!(r.jobs.approve(&id).unwrap_err().code, ErrorCode::InvalidSource);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(only_job(&r).chosen, before.chosen);

        r.jobs.with(&id, |j, _| j.phase = Phase::Downloading);
        assert_eq!(r.jobs.refresh_link(&id, 1).await.unwrap_err().code, ErrorCode::InvalidSource);
        assert_eq!(only_job(&r).phase, Phase::Downloading);
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Failed;
            j.error = Some(job_error(&DebridError::new(Service::TorBox, DebridCode::Gone, None, None)));
        });
        assert_eq!(r.jobs.resend(&id).unwrap_err().code, ErrorCode::InvalidSource);
        assert!(r.net.log.lock().is_empty(), "nothing is asked of the service");
    }

    #[tokio::test]
    async fn a_restricted_kept_transfer_ends_done_only_when_its_files_need_no_link() {
        for second_started in [true, false] {
            let (r, id) = partial("restricted-kept", true);
            r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
            restrict(&r, &id);
            if second_started {
                r.jobs.with(&id, |j, _| j.children.push(Child { file_key: SECOND.into(), download_id: "dl_2".into(), transfer_instance: None }));
            }
            let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
            r.jobs.restore_account(Service::TorBox, KEY, "one").unwrap();
            r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
            if second_started {
                r.host.children.lock().insert("dl_2".into(), ChildState::Running);
                ticks(&r, 2).await;
                assert_eq!(only_job(&r).phase, Phase::Downloading);
                r.host.children.lock().insert("dl_2".into(), ChildState::Finished);
            }
            ticks(&r, 2).await;
            let j = only_job(&r);
            if second_started {
                assert_eq!((j.phase, j.error.is_none(), j.children.len()), (Phase::Done, true, 2));
            } else {
                assert_eq!((j.phase, j.still_on_service, j.children.len()), (Phase::Failed, true, 1));
                assert_eq!(j.error.unwrap().code, "INVALID_SOURCE");
            }
            assert!(r.host.started.lock().is_empty());
            assert!(r.net.log.lock().is_empty(), "nothing is asked of the service");
        }
    }

    #[tokio::test]
    async fn torbox_cached_torrent_goes_all_the_way_and_removes_its_copy() {
        let r = rig("torbox-happy");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "owner");
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.createtorrent", TB_CREATED);
        r.net.on("torbox.mylist", TB_READY_ONE);
        r.net.on("torbox.requestdl", TB_LINK);
        r.net.on("torbox.controltorrent", TB_OK);
        // checking, find copy, add, status, link, then the file arrives, then cleaning.
        ticks(&r, 5).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Downloading, "{:?}", r.net.log.lock());
        let started = r.host.started.lock()[0].clone();
        assert_eq!(started.0, LINK);
        // The service's path already starts at the torrent's folder: no second name level, and no type
        // folder inside the torrent's tree.
        assert_eq!(PathBuf::from(started.3.as_str()), r.dir.join("dl").join("movie"));
        assert_eq!(started.4.as_deref(), Some("movie"));
        // The link is in memory and the child only; the job file never holds it.
        let saved = std::fs::read_to_string(store::path_in(&r.dir)).unwrap();
        assert!(!saved.contains("secret-link") && !saved.contains(KEY));
        // KeepUntilDone: nothing was removed while the file downloads.
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(r.net.count("torbox.controltorrent"), 1);
        assert_eq!(r.jobs.snapshots(1)[0]["id"], id);
    }

    const TB_ME_FREE: &str = r#"{"success":true,"detail":"x","data":{"auth_id":"u1","email":"a@b.test","plan":0}}"#;
    const TB_ME_PAID: &str = r#"{"success":true,"detail":"x","data":{"auth_id":"u1","email":"a@b.test","plan":1}}"#;
    const TB_NO_APPS: &str = r#"{"success":false,"error":"PLAN_RESTRICTED_FEATURE","detail":"x","data":null}"#;

    #[tokio::test]
    async fn rejected_debrid_candidate_device_reply_leaves_the_winner_and_its_job_untouched() {
        let svc = Service::TorBox;
        let r = rig("late-device-candidate");
        let signin = super::super::signin::SignIn::new(r.jobs.client().clone());
        r.net.on("torbox.device_start", r#"{"success":true,"data":{"device_code":"device-A","code":"123456","interval":5,"expires_in":600,"friendly_verification_url":"tbx.to/d"}}"#);
        signin.start(svc).await.unwrap();
        r.net.on("torbox.device_token", r#"{"success":true,"data":{"access_token":"candidate-A"}}"#);
        r.net.on("torbox.user_me", TB_ME_FREE);
        let jobs = Arc::downgrade(&r.jobs);
        r.net.during.lock().insert("torbox.user_me", Box::new(move || {
            let jobs = jobs.upgrade().unwrap();
            jobs.commit_account(svc, KEY, "winner-B", Plan::Paid, || true).unwrap();
            jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        }));

        // A returns after B is installed. Kotlin may discard this approval after cancellation,
        // supersession or a failed vault save. Reading it must already leave B intact.
        let reply = super::super::host::poll_candidate(&signin, svc).await.unwrap();
        assert_eq!(reply["state"], "connected");
        assert_eq!(reply["account_id"], "u1");
        let job = only_job(&r);
        assert_eq!((job.account_id.as_deref(), job.phase), (Some("winner-B"), Phase::Checking));
        assert_eq!(r.jobs.account(svc).unwrap().id, "winner-B");
        assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
        assert!(r.tokens.get(svc).is_some_and(|key| key.expose() == KEY));
    }

    #[tokio::test]
    async fn rejected_debrid_candidate_paste_with_same_key_cannot_replace_the_winners_plan() {
        let svc = Service::TorBox;
        let r = rig("late-pasted-candidate");
        let signin = super::super::signin::SignIn::new(r.jobs.client().clone());
        r.net.on("torbox.user_me", TB_ME_FREE);
        let jobs = Arc::downgrade(&r.jobs);
        r.net.during.lock().insert("torbox.user_me", Box::new(move || {
            let jobs = jobs.upgrade().unwrap();
            jobs.commit_account(svc, KEY, "winner-B", Plan::Paid, || true).unwrap();
            jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        }));

        let reply = super::super::host::check_candidate(&signin, svc, KEY).await.unwrap();
        assert_eq!(reply["plan"], "free");
        assert!(reply.get("key").is_none());
        assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
        let job = only_job(&r);
        assert_eq!((job.account_id.as_deref(), job.phase), (Some("winner-B"), Phase::Checking));
    }

    #[test]
    fn debrid_commit_with_same_validated_key_lifts_refusal_but_startup_replay_does_not() {
        for svc in Service::ALL {
            let r = rig("commit-refused-key");
            r.jobs.commit_account(svc, KEY, "account", Plan::Paid, || true).unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
            let old = r.tokens.get(svc).unwrap();
            r.jobs.on_error("", DebridError::new(svc, DebridCode::SignIn, None, None), 0, Some(&old));

            r.jobs.set_token(svc, KEY);
            assert!(!r.tokens.has(svc), "{} restored a refused key", svc.as_str());
            assert_eq!(r.jobs.get(&id).unwrap().phase, Phase::SignIn);

            r.jobs.commit_account(svc, KEY, "account", Plan::Paid, || true).unwrap();
            assert!(r.tokens.has(svc), "{} refused a freshly validated key", svc.as_str());
            assert!(r.jobs.bad_services().is_empty());
            assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
            let phase = r.jobs.get(&id).unwrap().phase;
            assert!(matches!(phase, Phase::Checking | Phase::Adding));
        }
    }

    #[test]
    fn debrid_commit_requires_save_and_keeps_the_same_account_jobs() {
        let r = rig("commit-switch");
        let svc = Service::TorBox;
        r.jobs.commit_account(svc, KEY, "account-B", Plan::Paid, || true).unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        let installed = r.tokens.get(svc).unwrap();
        let job = only_job(&r);
        assert!(r.jobs.commit_account(svc, "candidate-A", "account-A", Plan::Free, || false).is_err());
        assert!(r.tokens.is_current(svc, &installed));
        assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
        assert_eq!(only_job(&r), job);

        r.jobs.commit_account(svc, "renewed-B", "account-B", Plan::Paid, || true).unwrap();
        assert_eq!(only_job(&r), job);

        r.jobs.commit_account(svc, "saved-A", "account-A", Plan::Free, || {
            assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
            assert_eq!(only_job(&r), job);
            true
        }).unwrap();
        assert_eq!(r.jobs.plan_of(svc), Some(Plan::Free));
        let switched = r.jobs.get(&id).unwrap();
        assert_eq!(switched.phase, Phase::Failed);
        assert_eq!(switched.error.unwrap().code, "DEBRID_OTHER_ACCOUNT");
        assert_eq!(r.jobs.account(svc).unwrap().id, "account-A");
    }

    #[tokio::test]
    async fn a_free_torbox_plan_is_refused_at_the_add_and_never_reaches_createtorrent() {
        let r = rig("torbox-free-add");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_plan(Service::TorBox, KEY, Plan::Free);
        let e = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap_err();
        assert_eq!(e.code.as_str(), "DEBRID_PLAN_NO_APPS");
        // Other services keep their own rules, and an upgrade lifts the gate on the next account read.
        r.jobs.note_plan(Service::TorBox, KEY, Plan::Paid);
        assert!(r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).is_ok());
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
    }

    #[tokio::test]
    async fn a_free_plan_read_before_the_add_stops_the_job_without_adding() {
        let r = rig("torbox-free-step");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.user_me", TB_ME_FREE);
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed, "{:?}", r.net.log.lock());
        assert_eq!(j.error.unwrap().code, "DEBRID_PLAN_NO_APPS");
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Free));
    }

    #[tokio::test]
    async fn a_plan_refusal_makes_the_plan_read_again() {
        let r = rig("torbox-lapsed");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        // Paid when the add starts, Free by the time the refusal comes.
        r.net.on("torbox.user_me", TB_ME_PAID);
        r.net.on("torbox.createtorrent", TB_NO_APPS);
        r.net.on("torbox.user_me", TB_ME_FREE);
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed, "{:?}", r.net.log.lock());
        assert_eq!(j.error.unwrap().code, "DEBRID_PLAN_NO_APPS");
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Free));
        // The account list tells the app, which saves it for the screens.
        let states = r.jobs.account_states();
        assert_eq!(states[0]["plan"], "free");
    }

    const RD_INFO_READY: &str = r#"{"id":"RDID1","filename":"movie","hash":"0123456789abcdef0123456789abcdef01234567","bytes":10,"progress":100,"status":"downloaded","files":[{"id":1,"path":"/movie/a.mkv","bytes":10,"selected":1}],"links":["https://real-debrid.com/d/HOSTLINK"]}"#;

    fn rd_reply(r: &Rig, endpoint: &'static str, status: u16, body: &str) {
        r.net.script.lock().entry(endpoint).or_default().push_back(Ok(super::super::http::HttpReply { status, retry_after: None, body: body.to_string() }));
    }

    // Real-Debrid has no "is it cached" call: the add picks every file and reads the status, and a cached torrent goes
    // straight on to the download.
    #[tokio::test]
    async fn realdebrid_cached_torrent_is_found_by_the_add_and_downloads() {
        let r = rig("rd-happy");
        r.jobs.set_token(Service::RealDebrid, KEY);
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1","uri":"https://api.real-debrid.com/rest/1.0/torrents/info/RDID1"}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","filename":"movie","hash":"0123456789abcdef0123456789abcdef01234567","bytes":10,"status":"waiting_files_selection","files":[{"id":1,"path":"/movie/a.mkv","bytes":10,"selected":0}],"links":[]}"#);
        rd_reply(&r, "realdebrid.select_files", 204, "");
        r.net.on("realdebrid.info", RD_INFO_READY);
        r.net.on("realdebrid.info", RD_INFO_READY);
        r.net.on("realdebrid.unrestrict", r#"{"id":"U1","filename":"a.mkv","filesize":10,"download":"https://cdn.example.test/dl/secret-link-123"}"#);
        ticks(&r, 5).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Downloading, "{:?}", r.net.log.lock());
        assert_eq!(r.host.started.lock()[0].0, LINK);
        assert_eq!(r.net.count("realdebrid.add_magnet"), 1);
        let saved = std::fs::read_to_string(store::path_in(&r.dir)).unwrap();
        assert!(!saved.contains("secret-link") && !saved.contains(KEY));
    }

    // A device-flow sign-in is stored as the refresh half. An access token the service refuses is fetched again once,
    // and the job carries on instead of asking the user to sign in.
    #[tokio::test]
    async fn realdebrid_refreshes_a_refused_access_token_once() {
        let r = rig("rd-refresh");
        r.jobs.set_token(Service::RealDebrid, "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE");
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("realdebrid.token", r#"{"access_token":"ACCESS-1","expires_in":3600,"refresh_token":"REFRESH-FIXTURE"}"#);
        rd_reply(&r, "realdebrid.torrents", 401, r#"{"error":"bad_token","error_code":8}"#);
        r.net.on("realdebrid.token", r#"{"access_token":"ACCESS-2","expires_in":3600,"refresh_token":"REFRESH-FIXTURE"}"#);
        r.net.on("realdebrid.torrents", "[]");
        ticks(&r, 1).await;
        assert_eq!((r.net.count("realdebrid.token"), r.net.count("realdebrid.torrents")), (2, 2));
        assert_ne!(only_job(&r).phase, Phase::SignIn);
        assert!(r.tokens.has(Service::RealDebrid));
        // A refresh the service refuses is a real sign-out.
        let r2 = rig("rd-revoked");
        r2.jobs.set_token(Service::RealDebrid, "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE");
        r2.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        rd_reply(&r2, "realdebrid.token", 400, r#"{"error":"invalid_grant"}"#);
        ticks(&r2, 1).await;
        assert_eq!(only_job(&r2).phase, Phase::SignIn);
    }

    #[tokio::test]
    async fn offcloud_cached_magnet_downloads_from_the_explored_link() {
        let r = rig("oc-happy");
        let url = "https://fx1.offcloud.com/cloud/download/5f1a2b/movie/a.mkv";
        r.jobs.set_token(Service::Offcloud, KEY);
        r.jobs.add(MAGNET, Service::Offcloud, AddOptions::default(), 100).unwrap();
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.cloud", &format!(r#"{{"requestId":"5f1a2b","fileName":"movie","status":"downloaded","originalLink":"{MAGNET}"}}"#));
        r.net.on("offcloud.history", &format!(r#"[{{"requestId":"5f1a2b","fileName":"movie","status":"downloaded","originalLink":"{MAGNET}"}}]"#));
        r.net.on("offcloud.explore", &format!(r#"["{url}"]"#));
        // The link is read again when the download starts: the job keeps only the file's path.
        r.net.on("offcloud.explore", &format!(r#"["{url}"]"#));
        ticks(&r, 5).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Downloading, "{:?}", r.net.log.lock());
        assert!(j.added_by_maglev, "the list was empty just before, and the add gave the ID");
        assert_eq!(r.host.started.lock()[0].0, url);
        assert_eq!(r.net.count("offcloud.cloud"), 1);
        assert_eq!(r.net.count("offcloud.explore"), 2);
        assert_eq!(j.files[0].service_id, "movie/a.mkv");
        // Offcloud's plain list gives no sizes: the size is unknown, not 0 bytes.
        assert_eq!(j.total_size, None);
        let saved = std::fs::read_to_string(store::path_in(&r.dir)).unwrap();
        assert!(!saved.contains("offcloud.com/cloud/download") && !saved.contains(KEY));
    }

    // Real-Debrid often says `magnet_conversion` right after the add. The add asks again instead of reading that as
    // "not cached", which would delete the copy and ask the user.
    #[tokio::test]
    async fn realdebrid_reading_the_magnet_is_not_taken_for_not_cached() {
        let r = rig("rd-convert");
        r.jobs.set_token(Service::RealDebrid, KEY);
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","status":"magnet_conversion","files":[],"links":[]}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","filename":"movie","status":"waiting_files_selection","files":[{"id":1,"path":"/movie/a.mkv","bytes":10,"selected":0}],"links":[]}"#);
        rd_reply(&r, "realdebrid.select_files", 204, "");
        r.net.on("realdebrid.info", RD_INFO_READY);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.cached), (Phase::Ready, super::super::machine::Seen::Yes), "{:?}", r.net.log.lock());
        assert_eq!(j.service_id.as_deref(), Some("RDID1"));
        assert_eq!(r.net.count("realdebrid.delete"), 0);
    }

    // A pick refused for good (too big for the plan) takes the new copy off, so "Try again" never piles up copies.
    #[tokio::test]
    async fn realdebrid_a_refused_pick_takes_the_new_copy_off() {
        let r = rig("rd-refused-pick");
        r.jobs.set_token(Service::RealDebrid, KEY);
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","status":"waiting_files_selection","files":[],"links":[]}"#);
        rd_reply(&r, "realdebrid.select_files", 403, r#"{"error":"too_big","error_code":29}"#);
        rd_reply(&r, "realdebrid.delete", 204, "");
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed, "{:?}", r.net.log.lock());
        assert_eq!(j.error.unwrap().code, "DEBRID_PLAN");
        assert_eq!((r.net.count("realdebrid.add_magnet"), r.net.count("realdebrid.delete")), (1, 1));
        assert!(!j.sent && j.service_id.is_none());
    }

    #[tokio::test]
    async fn realdebrid_unconfirmed_pick_rollback_persists_the_known_copy() {
        let r = rig("rd-rollback-unknown");
        r.jobs.restore_account(Service::RealDebrid, KEY, "owner").unwrap();
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","status":"waiting_files_selection","files":[],"links":[]}"#);
        rd_reply(&r, "realdebrid.select_files", 403, r#"{"error":"too_big","error_code":29}"#);
        r.net.fail("realdebrid.delete", DebridError::unreachable(Service::RealDebrid));
        ticks(&r, 2).await;
        let job = only_job(&r);
        assert_eq!(job.service_id.as_deref(), Some("RDID1"));
        assert!(job.added_by_maglev && !job.sent);
        assert_eq!(r.net.count("realdebrid.add_magnet"), 1);
        let resumed = rig_in(r.dir, Settings::default());
        let saved = only_job(&resumed);
        assert_eq!(saved.service_id.as_deref(), Some("RDID1"));
        assert!(saved.added_by_maglev && !saved.sent);
    }

    // No answer after the add: the job keeps the copy's id and polls it, and never adds a second one.
    #[tokio::test]
    async fn realdebrid_a_lost_probe_keeps_the_copy() {
        let r = rig("rd-lost-probe");
        r.jobs.set_token(Service::RealDebrid, KEY);
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
        // No `info` answer at all: every probe call is lost.
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Cloud, "{:?}", r.net.log.lock());
        assert_eq!(j.service_id.as_deref(), Some("RDID1"));
        assert!(j.added_by_maglev && !j.sent);
        assert_eq!((r.net.count("realdebrid.add_magnet"), r.net.count("realdebrid.delete")), (1, 0));
    }

    // A torrent the user already had on Real-Debrid, waiting for a file pick: theirs to pick, so Maglev doesn't.
    #[tokio::test]
    async fn realdebrid_never_picks_the_files_of_the_users_own_copy() {
        let r = rig("rd-theirs");
        r.jobs.set_token(Service::RealDebrid, KEY);
        let id = r.jobs.add(MAGNET, Service::RealDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("realdebrid.torrents", &format!(r#"[{{"id":"OLD1","filename":"movie","hash":"{HASH}","bytes":10,"status":"waiting_files_selection"}}]"#));
        r.net.on("realdebrid.info", r#"{"id":"OLD1","filename":"movie","status":"waiting_files_selection","files":[],"links":[]}"#);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        assert_eq!(r.net.count("realdebrid.select_files"), 0);
        r.jobs.approve(&id).unwrap();
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Cloud, "{:?}", r.net.log.lock());
        assert!(!j.added_by_maglev);
        assert_eq!(r.net.count("realdebrid.select_files"), 0);
        assert_eq!(j.error.unwrap().code, CHOOSE_ON_SERVICE);
    }

    // Signing out, or a refused sign-in, drops the access tokens kept in memory.
    #[tokio::test]
    async fn realdebrid_access_tokens_go_with_the_sign_in() {
        let r = rig("rd-forget");
        let stored = "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE";
        r.jobs.set_token(Service::RealDebrid, stored);
        r.jobs.client().rd_remember("REFRESH-FIXTURE", "ACCESS-1", 3600);
        // Handing over the same sign-in again (every start) keeps its token.
        r.jobs.set_token(Service::RealDebrid, stored);
        assert_eq!(r.jobs.client().rd_tokens_held(), 1);
        r.jobs.set_token(Service::RealDebrid, "");
        assert_eq!(r.jobs.client().rd_tokens_held(), 0);
        r.jobs.set_token(Service::RealDebrid, stored);
        r.jobs.client().rd_remember("REFRESH-FIXTURE", "ACCESS-2", 3600);
        r.jobs.on_error("", DebridError::new(Service::RealDebrid, DebridCode::SignIn, Some(401), None), 1, None);
        assert_eq!(r.jobs.client().rd_tokens_held(), 0);
    }

    // A job the service never finishes (here a status word nobody knows) fails after two days without progress, and
    // the copy Maglev added comes off.
    #[tokio::test]
    async fn a_job_with_no_progress_for_two_days_fails_and_removes_its_copy() {
        for confirmed in [false, true] {
        let r = rig("stall");
        r.jobs.set_token(Service::Offcloud, KEY);
        r.jobs.note_account(Service::Offcloud, "owner");
        r.jobs.add(MAGNET, Service::Offcloud, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        let req = |status: &str| format!(r#"[{{"requestId":"5f1a2b","fileName":"movie","status":"{status}","originalLink":"{MAGNET}"}}]"#);
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.cloud", &format!(r#"{{"requestId":"5f1a2b","fileName":"movie","status":"created","originalLink":"{MAGNET}"}}"#));
        r.net.on("offcloud.history", &req("stuckword"));
        r.net.on("offcloud.history", &req("stuckword"));
        r.net.on("offcloud.remove", "");
        let t0 = 1_000_000;
        for t in [t0, t0 + 1_000, t0 + 2_000] {
            r.jobs.tick(t).await;
        }
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Cloud, "{:?}", r.net.log.lock());
        assert!(j.added_by_maglev);
        // Without the receipt the copy stays.
        if !confirmed { r.jobs.with(&j.id, |job, _| job.added_by_maglev = false); }
        assert_eq!(j.waiting_since_ms, t0 + 2_000);
        // Just short of two days: still waiting.
        r.jobs.tick(t0 + 2_000 + STALL_MS - 1).await;
        assert_eq!(only_job(&r).phase, Phase::Cloud);
        r.jobs.tick(t0 + 2_000 + STALL_MS + 600_000).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed);
        assert_eq!(j.error.unwrap().code, "DEBRID_FAILED");
        assert_eq!(r.net.count("offcloud.remove"), usize::from(confirmed));
        assert_eq!(j.service_id.as_deref(), if confirmed { None } else { Some("5f1a2b") });
        assert_eq!(j.still_on_service, !confirmed);
        }
    }

    #[tokio::test]
    async fn offcloud_out_of_links_stops_on_a_full_account() {
        let r = rig("oc-full");
        r.jobs.set_token(Service::Offcloud, KEY);
        r.jobs.add(MAGNET, Service::Offcloud, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.cloud", r#"{"not_available":"links"}"#);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Limit, "{:?}", r.net.log.lock());
        assert_eq!(j.error.unwrap().code, "DEBRID_LIMIT");
    }

    #[tokio::test]
    async fn torbox_not_cached_asks_without_adding_anything() {
        let r = rig("torbox-ask");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", r#"{"success":true,"detail":"x","data":[]}"#);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
        // NoSlotWithoutTap: the setting "Fetch it there" is the other way past the question.
        r.jobs.approve(&only_job(&r).id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Adding);
    }

    // AskLeavesNothing: AllDebrid adds to look, and the copy is deleted before the question.
    #[tokio::test]
    async fn alldebrid_look_only_copy_is_deleted_before_asking() {
        let r = rig("ad-ask");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        r.net.on("alldebrid.magnet_delete", AD_OK);
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Ask);
        assert!(j.service_id.is_none());
        assert_eq!(r.net.count("alldebrid.magnet_delete"), 1);
    }

    // The same on Offcloud. "Fetch it on Offcloud" then sends it again, and that copy is Maglev's too.
    #[tokio::test]
    async fn offcloud_look_only_copy_is_deleted_before_asking() {
        let r = rig("oc-ask");
        r.jobs.restore_account(Service::Offcloud, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, Service::Offcloud, AddOptions::default(), 100).unwrap();
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.cloud", OC_CREATED);
        r.net.on("offcloud.remove", "");
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.service_id.as_deref()), (Phase::Ask, None), "{:?}", r.net.log.lock());
        assert_eq!(r.net.count("offcloud.remove"), 1);
        assert_eq!(r.jobs.snapshots(1)[0]["on_service"], false);
        r.jobs.approve(&id).unwrap();
        r.net.on("offcloud.history", "[]");
        r.net.on("offcloud.cloud", OC_CREATED);
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.added_by_maglev), (Phase::Cloud, true));
    }

    // A copy that was missing from the list just before, and whose ID came with the add's own answer, comes off after
    // the download and on Remove. The receipt is on disk, so a restart keeps it.
    #[tokio::test]
    async fn a_copy_missing_just_before_the_add_is_removed_afterwards() {
        for svc in [Service::AllDebrid, Service::Offcloud] {
            for how in ["downloaded", "removed", "removed before the answer"] {
                let (list, add, delete, empty, created) = add_calls(svc);
                let r = rig("absent-before");
                r.jobs.restore_account(svc, KEY, "owner").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
                r.net.on(list, empty);
                r.net.on(list, empty);
                r.net.on(add, created);
                let on_send = r.jobs.clone();
                let sent = id.clone();
                if how == "removed before the answer" {
                    r.net.during.lock().insert(add, Box::new(move || on_send.cancel(&sent).unwrap()));
                }
                ticks(&r, 2).await;
                assert!(only_job(&r).added_by_maglev, "{svc:?} {how} {:?}", r.net.log.lock());
                let resumed = rig_in(r.dir, Settings::default());
                resumed.jobs.restore_account(svc, KEY, "owner").unwrap();
                match how {
                    "downloaded" => resumed.jobs.with(&id, |j, _| j.phase = Phase::Cleaning).unwrap(),
                    "removed" => resumed.jobs.cancel(&id).unwrap(),
                    _ => {}
                }
                resumed.net.on(delete, if svc == Service::AllDebrid { AD_OK } else { "" });
                ticks(&resumed, 1).await;
                assert_eq!(resumed.net.count(delete), 1, "{svc:?} {how}");
                assert!(!only_job(&resumed).still_on_service, "{svc:?} {how}");
            }
        }
    }

    // Everything short of that keeps the copy: it was in the list, by ID or by hash, or another account is signed in.
    #[tokio::test]
    async fn a_copy_without_that_proof_is_never_removed() {
        for svc in [Service::AllDebrid, Service::Offcloud] {
            let (list, add, delete, empty, created) = add_calls(svc);
            let (by_id, by_hash) = match svc {
                Service::AllDebrid => (
                    AD_NO_HASH.to_string(),
                    format!(r#"{{"status":"success","data":{{"magnets":[{{"id":5,"statusCode":1,"hash":"{HASH}"}}]}}}}"#),
                ),
                _ => (
                    r#"[{"requestId":"5f1a2b","fileName":"movie","status":"created"}]"#.to_string(),
                    format!(r#"[{{"requestId":"other","fileName":"movie","status":"created","originalLink":"{MAGNET}"}}]"#),
                ),
            };
            for (case, before) in [("same ID", by_id.as_str()), ("same torrent", by_hash.as_str()), ("another account", empty)] {
                let r = rig("no-proof");
                r.jobs.restore_account(svc, KEY, "owner").unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
                // Another app can add it between the lookup and the list read right before the create.
                r.net.on(list, empty);
                r.net.on(list, before);
                r.net.on(add, created);
                ticks(&r, 2).await;
                assert_eq!(only_job(&r).added_by_maglev, case == "another account", "{svc:?} {case}");
                if case == "another account" {
                    r.jobs.commit_account(svc, "other-key", "another", Plan::Unknown, || true).unwrap();
                }
                let _ = r.jobs.cancel(&id);
                ticks(&r, 2).await;
                assert_eq!(r.net.count(delete), 0, "{svc:?} {case}");
                assert!(only_job(&r).still_on_service, "{svc:?} {case}");
            }
        }
    }

    // A list that is several seconds old when the create leaves is not "just before": the calls were being spaced out.
    #[tokio::test]
    async fn a_list_that_got_old_before_the_create_proves_nothing() {
        for svc in [Service::AllDebrid, Service::Offcloud] {
            let (list, add, _, empty, created) = add_calls(svc);
            let r = rig("old-list");
            r.net.on(list, empty);
            r.net.on(add, created);
            let late = || {
                std::thread::sleep(Duration::from_millis(super::super::client::LISTING_FRESH_MS + 100));
                true
            };
            let out = r.jobs.client.add(svc, &Token::new(KEY), &Source::Magnet(MAGNET.into()), HASH, false, &|| true, late).await.unwrap();
            assert!(matches!(out, AddOutcome::Existing(_)), "{svc:?}");
        }
    }

    // The service read its list as the request arrived. A reply that takes seconds to come back shows an old list, however
    // soon the create follows it.
    #[tokio::test]
    async fn a_list_that_was_slow_to_arrive_proves_nothing() {
        for svc in [Service::AllDebrid, Service::Offcloud] {
            let (list, add, _, empty, created) = add_calls(svc);
            let r = rig("slow-list");
            r.net.on(list, empty);
            r.net.on(add, created);
            r.net.during.lock().insert(list, Box::new(|| {
                std::thread::sleep(Duration::from_millis(super::super::client::LISTING_FRESH_MS + 100));
            }));
            let out = r.jobs.client.add(svc, &Token::new(KEY), &Source::Magnet(MAGNET.into()), HASH, false, &|| true, || true).await.unwrap();
            assert!(matches!(out, AddOutcome::Existing(_)), "{svc:?}");
        }
    }

    // Offcloud says when a request was made. One made long before this add was already there, whatever its list showed.
    #[tokio::test]
    async fn offcloud_does_not_claim_a_request_that_is_older_than_the_add() {
        let day = |ago: i64| {
            // A date in the future can't be older than the add. The past one is far beyond any wrong phone clock.
            if ago > 0 { "2020-01-01T00:00:00.000Z" } else { "2999-01-01T00:00:00.000Z" }
        };
        for (created_on, ours) in [(Some(day(1)), false), (Some(day(0)), true), (Some("not a date"), true), (None, true)] {
            let r = rig("offcloud-created-on");
            r.net.on("offcloud.history", "[]");
            let mut body: Value = serde_json::from_str(OC_CREATED).unwrap();
            if let Some(c) = created_on {
                body["createdOn"] = json!(c);
            }
            r.net.on("offcloud.cloud", &body.to_string());
            let out = r.jobs.client
                .add(Service::Offcloud, &Token::new(KEY), &Source::Magnet(MAGNET.into()), HASH, false, &|| true, || true).await.unwrap();
            assert_eq!(matches!(out, AddOutcome::Added(_)), ours, "{created_on:?}");
        }
    }

    // OneCopy: a lost answer is looked up by hash and never added a second time.
    #[tokio::test]
    async fn a_lost_add_answer_never_adds_twice() {
        let r = rig("ad-lost");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.fail("alldebrid.magnet_upload", DebridError::unreachable(Service::AllDebrid));
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert!(j.sent, "sent is saved before the request goes out");
        // The restart: the job comes back from disk with `sent` still set.
        let saved = store::load(&r.dir, 1).0;
        assert!(saved[0].sent);
        // The service did make its copy. The next step finds it by hash (the list holds it now).
        r.net.on(
            "alldebrid.magnet_status",
            r#"{"status":"success","data":{"magnets":[{"id":77,"statusCode":4,"hash":"0123456789abcdef0123456789abcdef01234567"}]}}"#,
        );
        ticks(&r, 2).await;
        assert_eq!(r.net.count("alldebrid.magnet_upload"), 1);
        assert_eq!(only_job(&r).service_id.as_deref(), Some("77"));
        assert!(!only_job(&r).sent);
    }

    // RevokedNeverLoops: one "bad token" answer, no more calls, and the same key handed over again changes nothing.
    #[tokio::test]
    async fn a_bad_token_answers_once_then_the_job_waits_for_sign_in() {
        let r = rig("bad-token");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", BAD_TOKEN);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        assert_eq!(r.net.log.lock().len(), 1);
        assert!(!r.tokens.has(Service::TorBox));
        assert_eq!(r.jobs.account_states()[0]["state"], "sign_in");
        // A restart hands the same key back: still signed out.
        r.jobs.set_token(Service::TorBox, KEY);
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        // A new key starts the job again from the beginning.
        r.jobs.set_token(Service::TorBox, "another-fixture-key");
        assert_eq!(only_job(&r).phase, Phase::Checking);
    }

    // DisconnectForgets: no key is left and no job runs on the account.
    #[tokio::test]
    async fn disconnect_cancels_jobs_and_forgets_the_key() {
        let r = rig("disconnect");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.set_token(Service::TorBox, "");
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert!(!r.tokens.has(Service::TorBox));
        ticks(&r, 2).await;
        assert!(r.net.log.lock().is_empty());
        // OnlyConnectedService: with no key, adding answers "sign in".
        let e = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap_err();
        assert_eq!(e.code.as_str(), "DEBRID_SIGN_IN");
    }

    /// A TorBox job with one cached file, scripted up to its link: the next five ticks get it to the link request.
    fn torbox_job_up_to_the_link(name: &str) -> (Rig, String) {
        let r = rig(name);
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.createtorrent", TB_CREATED);
        r.net.on("torbox.mylist", TB_READY_ONE);
        r.net.on("torbox.requestdl", TB_LINK);
        (r, id)
    }

    // A cancel while the link request is on the wire: the late link starts nothing.
    #[tokio::test]
    async fn a_link_that_arrives_after_cancel_starts_no_download() {
        let (r, id) = torbox_job_up_to_the_link("late-link-cancel");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("torbox.requestdl", Box::new(move || jobs.cancel(&id).unwrap()));
        ticks(&r, 5).await;
        assert_eq!(r.net.count("torbox.requestdl"), 1, "{:?}", r.net.log.lock());
        assert!(r.host.started.lock().is_empty());
        let j = only_job(&r);
        assert!(j.children.is_empty());
        assert!(matches!(j.phase, Phase::Cancelling | Phase::Cancelled), "{:?}", j.phase);
    }

    // A disconnect while the link request is on the wire: the job is cancelled and the late link starts nothing.
    #[tokio::test]
    async fn a_link_that_arrives_after_disconnect_starts_no_download() {
        let (r, _) = torbox_job_up_to_the_link("late-link-disconnect");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("torbox.requestdl", Box::new(move || jobs.set_token(Service::TorBox, "")));
        ticks(&r, 5).await;
        assert_eq!(r.net.count("torbox.requestdl"), 1, "{:?}", r.net.log.lock());
        assert!(r.host.started.lock().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert!(only_job(&r).children.is_empty());
    }

    // A new sign-in while the link request is on the wire: the link got with the old key is dropped, and the job gets
    // a fresh one with the new key.
    #[tokio::test]
    async fn a_link_got_with_a_replaced_key_is_dropped() {
        let (r, _) = torbox_job_up_to_the_link("late-link-new-key");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("torbox.requestdl", Box::new(move || jobs.set_token(Service::TorBox, "another-fixture-key")));
        ticks(&r, 5).await;
        assert!(r.host.started.lock().is_empty());
        r.net.during.lock().clear();
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 1).await;
        assert_eq!(r.host.started.lock().len(), 1);
        assert_eq!(only_job(&r).children.len(), 1);
    }

    // A cancel while the download is being made (after the job was checked, before it is registered): the download
    // is removed, so nothing is left running for a cancelled job.
    #[tokio::test]
    async fn a_cancel_during_the_start_removes_the_new_download() {
        let (r, id) = torbox_job_up_to_the_link("cancel-during-start");
        let jobs = r.jobs.clone();
        *r.host.on_start_child.lock() = Some(Box::new(move || jobs.cancel(&id).unwrap()));
        ticks(&r, 5).await;
        assert_eq!(r.host.started.lock().len(), 1);
        assert_eq!(*r.host.removed.lock(), vec!["dl_1".to_string()]);
        assert!(r.host.children.lock().is_empty());
        let j = only_job(&r);
        assert!(j.children.is_empty());
        assert!(matches!(j.phase, Phase::Cancelling | Phase::Cancelled), "{:?}", j.phase);
    }

    #[tokio::test]
    async fn a_late_start_that_finishes_after_cancel_keeps_its_file() {
        let (r, id) = torbox_job_up_to_the_link("finished-during-start");
        let jobs = r.jobs.clone();
        let host = r.host.clone();
        *r.host.on_start_child.lock() = Some(Box::new(move || {
            jobs.cancel(&id).unwrap();
            host.children.lock().insert("dl_1".into(), ChildState::Finished);
        }));
        ticks(&r, 5).await;
        assert_eq!(r.host.started.lock().len(), 1);
        assert!(r.host.removed.lock().is_empty());
        assert_eq!(r.host.child_state("dl_1"), ChildState::Finished);
    }

    const PAID_KEY: &str = "paid-fixture-key";

    // A plan refresh for the old key returns after sign-in with a paid one.
    #[tokio::test]
    async fn a_late_free_plan_for_a_replaced_key_is_ignored() {
        let r = rig("plan-late-free");
        r.jobs.set_token(Service::TorBox, KEY);
        let free_key = r.tokens.get(Service::TorBox).unwrap();
        let jobs = r.jobs.clone();
        r.net.during.lock().insert(
            "torbox.user_me",
            Box::new(move || {
                jobs.commit_account(Service::TorBox, PAID_KEY, "paid-account", Plan::Paid, || true).unwrap();
            }),
        );
        r.net.on("torbox.user_me", TB_ME_FREE);
        r.jobs.refresh_plan(Service::TorBox, &free_key).await;
        assert_eq!(r.net.count("torbox.user_me"), 1);
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Paid));
        assert!(r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).is_ok());
        assert_eq!(r.jobs.account_states()[0]["plan"], "paid");
    }

    // A reply for the key held now is the plan from then on.
    #[tokio::test]
    async fn a_plan_read_with_the_current_key_is_kept() {
        let r = rig("plan-current");
        r.jobs.set_token(Service::TorBox, KEY);
        let tok = r.tokens.get(Service::TorBox).unwrap();
        r.net.on("torbox.user_me", TB_ME_FREE);
        r.jobs.refresh_plan(Service::TorBox, &tok).await;
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Free));
        let e = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap_err();
        assert_eq!(e.code.as_str(), "DEBRID_PLAN_NO_APPS");
    }

    // A plan applies to its committed key. A token-only restore for a different key needs a refresh.
    #[tokio::test]
    async fn a_plan_belongs_to_the_key_it_was_read_with() {
        let r = rig("plan-per-key");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_plan(Service::TorBox, KEY, Plan::Free);
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Free));
        r.jobs.commit_account(Service::TorBox, PAID_KEY, "paid-account", Plan::Paid, || true).unwrap();
        assert_eq!(r.jobs.plan_of(Service::TorBox), Some(Plan::Paid));
        r.jobs.set_token(Service::TorBox, "third-fixture-key");
        assert_eq!(r.jobs.plan_of(Service::TorBox), None);
        // Switching back does not bring an old note back either: the next add reads the plan again.
        r.jobs.set_token(Service::TorBox, KEY);
        assert_eq!(r.jobs.plan_of(Service::TorBox), None);
        r.jobs.set_token(Service::TorBox, "");
        assert_eq!(r.jobs.plan_of(Service::TorBox), None);
    }

    // An account read for a key the user has since replaced does not end the new account's jobs.
    #[tokio::test]
    async fn a_late_account_for_a_replaced_key_is_ignored() {
        let r = rig("account-late");
        r.jobs.set_token(Service::TorBox, KEY);
        let old = r.tokens.get(Service::TorBox).unwrap();
        r.jobs.set_token(Service::TorBox, PAID_KEY);
        r.jobs.note_account(Service::TorBox, "user-2");
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.note_account_for(Service::TorBox, &old, "user-1");
        assert_eq!(only_job(&r).phase, Phase::Checking);
        let cur = r.tokens.get(Service::TorBox).unwrap();
        r.jobs.note_account_for(Service::TorBox, &cur, "user-3");
        assert_eq!(only_job(&r).phase, Phase::Failed);
    }

    /// A TorBox job downloading one file whose download waits for a fresh link, with the link scripted.
    fn torbox_job_waiting_for_a_fresh_link(name: &str) -> (Rig, String) {
        let r = rig(name);
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.jobs.with(&id, |j, _| j.phase = Phase::Ready);
        r.host.children.lock().insert("dl_9".into(), ChildState::NeedsLink);
        r.net.on("torbox.requestdl", TB_LINK);
        (r, id)
    }

    // A disconnect while the fresh link is being asked for: the download keeps waiting with its bytes, and nothing
    // gives it the late link.
    #[tokio::test]
    async fn a_disconnect_while_a_fresh_link_is_asked_for_refreshes_nothing() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("refresh-link-disconnect");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("torbox.requestdl", Box::new(move || jobs.set_token(Service::TorBox, "")));
        ticks(&r, 1).await;
        assert_eq!(r.net.count("torbox.requestdl"), 1, "{:?}", r.net.log.lock());
        assert!(r.host.refreshed.lock().is_empty());
        assert_eq!(r.host.children.lock().get("dl_9"), Some(&ChildState::NeedsLink));
        assert!(r.host.removed.lock().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
    }

    // A disconnect while the host is giving the download its fresh link: the download is held, bytes kept, rather
    // than left running for a job that is over.
    #[tokio::test]
    async fn a_disconnect_during_the_refresh_holds_the_download() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("refresh-disconnect");
        let jobs = r.jobs.clone();
        *r.host.on_restart_child.lock() = Some(Box::new(move || jobs.set_token(Service::TorBox, "")));
        ticks(&r, 1).await;
        assert_eq!(r.host.refreshed.lock().as_slice(), ["dl_9"]);
        assert_eq!(r.host.held.lock().as_slice(), ["dl_9"]);
        assert!(r.host.removed.lock().is_empty());
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Cancelled);
        assert_eq!(j.children.len(), 1);
    }

    // A cancel while the host is giving the download its fresh link: the download is removed like the cancel's own.
    #[tokio::test]
    async fn a_cancel_during_the_refresh_removes_the_download() {
        let (r, id) = torbox_job_waiting_for_a_fresh_link("refresh-cancel");
        let jobs = r.jobs.clone();
        *r.host.on_restart_child.lock() = Some(Box::new(move || jobs.cancel(&id).unwrap()));
        ticks(&r, 1).await;
        assert_eq!(r.host.refreshed.lock().as_slice(), ["dl_9"]);
        assert!(r.host.children.lock().get("dl_9").is_none());
        assert!(!r.host.removed.lock().is_empty());
        assert!(r.host.removed.lock().iter().all(|d| d == "dl_9"));
        assert!(r.host.held.lock().is_empty());
        let j = only_job(&r);
        assert!(j.children.is_empty());
        assert!(matches!(j.phase, Phase::Cancelling | Phase::Cancelled), "{:?}", j.phase);
    }

    // A dead link: the download waits for a fresh one, and a disconnect while the host applies it holds it.
    #[tokio::test]
    async fn a_disconnect_during_a_dead_link_refresh_holds_the_download() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("dead-link-disconnect");
        r.host.children.lock().insert("dl_9".into(), ChildState::LinkDead);
        let jobs = r.jobs.clone();
        *r.host.on_restart_child.lock() = Some(Box::new(move || jobs.set_token(Service::TorBox, "")));
        ticks(&r, 1).await;
        assert_eq!(r.host.expired.lock().as_slice(), ["dl_9"]);
        assert_eq!(r.host.held.lock().as_slice(), ["dl_9"]);
        assert!(r.host.removed.lock().is_empty() && r.host.started.lock().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
    }

    // One more try on the same link, with a disconnect landing while the host starts it: held, not left running.
    #[tokio::test]
    async fn a_disconnect_during_a_retry_holds_the_download() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("retry-disconnect");
        r.host.children.lock().insert("dl_9".into(), ChildState::Retryable);
        let jobs = r.jobs.clone();
        *r.host.on_restart_child.lock() = Some(Box::new(move || jobs.set_token(Service::TorBox, "")));
        ticks(&r, 1).await;
        assert_eq!(r.host.retried.lock().as_slice(), ["dl_9"]);
        assert_eq!(r.host.held.lock().as_slice(), ["dl_9"]);
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        // A job read before a disconnect tries nothing once the disconnect has landed.
        let (r, _) = torbox_job_waiting_for_a_fresh_link("retry-after-disconnect");
        r.host.children.lock().insert("dl_9".into(), ChildState::Retryable);
        let job = only_job(&r);
        r.jobs.set_token(Service::TorBox, "");
        r.jobs.step_links(&job, 5_000_000).await;
        assert!(r.host.retried.lock().is_empty());
    }

    // A new sign-in alone while the host applies the link keeps the download running: the link it took still works.
    #[tokio::test]
    async fn a_new_key_during_the_refresh_keeps_the_download() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("refresh-new-key");
        let jobs = r.jobs.clone();
        *r.host.on_restart_child.lock() = Some(Box::new(move || jobs.set_token(Service::TorBox, PAID_KEY)));
        ticks(&r, 1).await;
        assert!(r.host.held.lock().is_empty() && r.host.removed.lock().is_empty());
        assert_eq!(r.host.children.lock().get("dl_9"), Some(&ChildState::Running));
    }

    // MaglevStarts: a file that was downloading waits for a fresh link, and its job record is read from disk.
    #[tokio::test]
    async fn restart_turns_downloading_into_ready_and_refreshes_the_link() {
        let r = rig("restart");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let id = only_job(&r).id;
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Downloading;
            j.service_id = Some("42".into());
            j.added_by_maglev = true;
            j.files = vec![JobFile { key: "movie/a.mkv".into(), path: "movie/a.mkv".into(), size: 10, service_id: "0".into() }];
            j.children = vec![Child { file_key: "movie/a.mkv".into(), download_id: "dl_9".into(), transfer_instance: None }];
        });
        let dir = r.dir.clone();
        let r2 = rig_in(dir, Settings::default());
        assert_eq!(only_job(&r2).phase, Phase::Ready);
        r2.jobs.set_token(Service::TorBox, KEY);
        // The child lost its link with the process (it waits in needs_link).
        r2.host.children.lock().insert("dl_9".into(), ChildState::NeedsLink);
        r2.net.on("torbox.requestdl", TB_LINK);
        ticks(&r2, 2).await;
        assert_eq!(r2.host.refreshed.lock().as_slice(), ["dl_9"]);
        assert_eq!(only_job(&r2).phase, Phase::Downloading);
        // ResumeNotRestart: a fresh link never made a new download.
        assert!(r2.host.started.lock().is_empty());
    }

    #[tokio::test]
    async fn a_repeat_alldebrid_confirm_becomes_network_refused() {
        let r = rig("confirm");
        r.jobs.set_token(Service::AllDebrid, KEY);
        let blocked = r#"{"status":"error","error":{"code":"AUTH_BLOCKED","message":"m"}}"#;
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("alldebrid.magnet_status", blocked);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Limit);
        assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_CONFIRM");
        r.jobs.retry(&only_job(&r).id).unwrap();
        r.net.on("alldebrid.magnet_status", blocked);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_NETWORK_REFUSED");
    }

    #[tokio::test]
    async fn a_busy_service_backs_off_and_keeps_the_phase() {
        let r = rig("busy");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.fail("torbox.checkcached", DebridError::unreachable(Service::TorBox));
        r.jobs.tick(1_000_000).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Checking);
        assert!(j.retry_at_ms.unwrap() >= 1_005_000);
        // Not yet: the job waits.
        r.jobs.tick(1_001_000).await;
        assert_eq!(r.net.log.lock().len(), 1);
    }

    // NoDoubleDownload: handing a stopped job to the torrent engine removes the copy and the job ends.
    #[tokio::test]
    async fn use_maglev_instead_starts_the_torrent_and_removes_the_copy() {
        let r = rig("use-maglev");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        r.net.on("alldebrid.magnet_delete", AD_OK);
        ticks(&r, 4).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        let t = r.jobs.hand_to_torrent(&only_job(&r).id).unwrap();
        assert_eq!(t, "t1");
        assert_eq!(only_job(&r).phase, Phase::Cancelling);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert_eq!(r.host.torrents.lock().len(), 1);
    }

    #[tokio::test]
    async fn the_not_cached_setting_maglev_hands_over_by_itself() {
        let r = rig_in(tmp("auto-maglev"), Settings { not_cached: NotCached::Maglev, remove_done: true });
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", r#"{"success":true,"detail":"x","data":[]}"#);
        ticks(&r, 4).await;
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert_eq!(r.host.torrents.lock().len(), 1);
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
    }

    #[tokio::test]
    async fn a_copy_already_on_the_account_is_used_and_never_removed() {
        let r = rig("existing");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on(
            "alldebrid.magnet_status",
            r#"{"status":"success","data":{"magnets":[{"id":5,"statusCode":4,"hash":"0123456789abcdef0123456789abcdef01234567"}]}}"#,
        );
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.added_by_maglev), (Phase::Ready, false));
        r.jobs.with(&j.id, |j, _| j.phase = Phase::Cleaning);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(r.net.count("alldebrid.magnet_delete"), 0);
        let _ = AD_UP_READY;
    }

    #[tokio::test]
    async fn a_second_add_of_the_same_torrent_is_a_duplicate() {
        let r = rig("dup");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let e = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap_err();
        assert_eq!((e.code, e.id.as_deref()), (ErrorCode::Duplicate, Some(id.as_str())));
        let _ = HASH;
    }

    const TB_LIST_ONE: &str = r#"{"success":true,"detail":"x","data":[{"id":42,"hash":"0123456789abcdef0123456789abcdef01234567","name":"movie","size":10,"progress":1,"download_state":"cached","download_present":true,"files":[{"id":0,"name":"movie/a.mkv","size":10}]}]}"#;
    const TB_DUPLICATE: &str = r#"{"success":false,"error":"DUPLICATE_ITEM","detail":"x","data":null}"#;
    const AD_ERR_BLOCKED: &str = r#"{"status":"error","error":{"code":"AUTH_BLOCKED","message":"m"}}"#;
    const AD_ERR_ACTIVE: &str = r#"{"status":"error","error":{"code":"MAGNET_TOO_MANY_ACTIVE","message":"m"}}"#;

    fn set_downloading(r: &Rig, id: &str, file_keys: &[&str], with_children: &[(&str, &str)]) {
        r.jobs.with(id, |j, _| {
            j.phase = Phase::Downloading;
            j.service_id = Some("42".into());
            j.added_by_maglev = true;
            j.files = file_keys
                .iter()
                .map(|k| JobFile { key: (*k).into(), path: (*k).into(), size: 10, service_id: "0".into() })
                .collect();
            j.children = with_children.iter().map(|(k, d)| Child { file_key: (*k).into(), download_id: (*d).into(), transfer_instance: None }).collect();
        });
    }

    #[tokio::test]
    async fn cold_cleanup_checks_identity_before_first_send() {
        let r = rig_in(tmp("cold-default"), Settings::default());
        r.tokens.activate(Service::TorBox, KEY);
        assert!(r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).is_err());
        assert!(r.net.log.lock().is_empty());
        r.jobs.restore_account(Service::TorBox, KEY, "u1").unwrap();
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.user_me", TB_ME_PAID);
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.createtorrent", TB_CREATED);
        assert_eq!(only_job(&r).account_id.as_deref(), Some("u1"));
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert!(j.added_by_maglev);
        r.jobs.cancel(&j.id).unwrap();
        r.net.on("torbox.controltorrent", TB_OK);
        ticks(&r, 1).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 1);
    }

    fn pending_cleanup(name: &str, svc: Service, key: &str) -> (Rig, String) {
        let r = rig(name);
        r.jobs.set_token(svc, key);
        let id = r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["movie"], &[("movie", "dl_1")]);
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        r.jobs.step_children(&only_job(&r));
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        (r, id)
    }

    #[tokio::test]
    async fn paced_cleanup_rechecks_policy_and_connection_before_send() {
        let svc = Service::AllDebrid;
        for change in ["keep", "disconnect", "replace", "same-key", "unchanged"] {
            let (r, id) = pending_cleanup("paced-cleanup", svc, KEY);
            for _ in 0..5 {
                r.net.on("alldebrid.magnet_status", AD_EMPTY);
                r.jobs.client.call(&super::super::alldebrid::status_all(KEY)).await.unwrap();
            }
            r.net.on("alldebrid.magnet_delete", AD_OK);
            // Poll advance first until it yields inside the full limiter.
            tokio::join!(biased;
                r.jobs.advance(&id, 100),
                async {
                    assert_eq!(r.net.count("alldebrid.magnet_delete"), 0);
                    match change {
                        "keep" => r.jobs.set_settings(Settings { remove_done: false, ..Settings::default() }),
                        "disconnect" => r.jobs.set_token(svc, ""),
                        "replace" => {
                            r.jobs.commit_account(svc, "replacement", "another", Plan::Unknown, || true).unwrap();
                        }
                        "same-key" => {
                            r.jobs.commit_account(svc, KEY, "owner", Plan::Unknown, || true).unwrap();
                        }
                        _ => {}
                    }
                }
            );
            // The paced request itself must not use a replaced session, even for identical key text.
            assert_eq!(r.net.count("alldebrid.magnet_delete"), usize::from(change == "unchanged"), "{change}");
            ticks(&r, 1).await;
            // A later poll may use the newly verified session for the same account.
            assert_eq!(r.net.count("alldebrid.magnet_delete"), usize::from(matches!(change, "unchanged" | "same-key")), "{change}");
            assert_eq!(only_job(&r).still_on_service, !matches!(change, "unchanged" | "same-key"), "{change}");
        }
    }

    #[tokio::test]
    async fn provider_retries_recheck_removal_after_authentication() {
        let (r, id) = pending_cleanup("oc-retry-keep", Service::Offcloud, KEY);
        rd_reply(&r, "offcloud.remove", 401, "");
        r.net.on("offcloud.remove", "");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("offcloud.remove", Box::new(move || {
            jobs.set_settings(Settings { remove_done: false, ..Settings::default() });
        }));
        r.jobs.advance(&id, 100).await;
        r.net.during.lock().clear();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("offcloud.remove"), 1);
        assert!(only_job(&r).still_on_service);

        let svc = Service::RealDebrid;
        let key = "rdoauth1:CID-FIXTURE:SECRET-FIXTURE:REFRESH-FIXTURE";
        let (r, id) = pending_cleanup("rd-retry-disconnect", svc, key);
        r.jobs.client.rd_remember("REFRESH-FIXTURE", "ACCESS-1", 3600);
        rd_reply(&r, "realdebrid.delete", 401, r#"{"error":"bad_token","error_code":8}"#);
        r.net.on("realdebrid.token", r#"{"access_token":"ACCESS-2","expires_in":3600,"refresh_token":"REFRESH-FIXTURE"}"#);
        rd_reply(&r, "realdebrid.delete", 204, "");
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("realdebrid.token", Box::new(move || jobs.set_token(svc, "")));
        r.jobs.advance(&id, 100).await;
        r.net.during.lock().clear();
        assert_eq!(r.net.count("realdebrid.token"), 1);
        assert_eq!(r.net.count("realdebrid.delete"), 1);
        assert_eq!(r.jobs.client.rd_tokens_held(), 0);
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert!(only_job(&r).still_on_service);
    }

    #[tokio::test]
    async fn refused_pick_after_disconnect_cannot_delete() {
        let svc = Service::RealDebrid;
        let r = rig("rd-refused-disconnect");
        r.jobs.set_token(svc, KEY);
        r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        rd_reply(&r, "realdebrid.torrents", 204, "");
        rd_reply(&r, "realdebrid.add_magnet", 201, r#"{"id":"RDID1"}"#);
        r.net.on("realdebrid.info", r#"{"id":"RDID1","status":"waiting_files_selection","files":[],"links":[]}"#);
        rd_reply(&r, "realdebrid.select_files", 403, r#"{"error":"too_big","error_code":29}"#);
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("realdebrid.select_files", Box::new(move || jobs.set_token(svc, "")));
        ticks(&r, 2).await;
        r.net.during.lock().clear();
        assert_eq!(r.net.count("realdebrid.select_files"), 1);
        assert_eq!(r.net.count("realdebrid.delete"), 0);
        assert!(only_job(&r).still_on_service);
    }

    fn restart_cleaning(name: &str) -> Rig {
        let r = rig_in(tmp(name), Settings::default());
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "u1");
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["movie"], &[("movie", "dl_1")]);
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        r.jobs.step_children(&only_job(&r));
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        let cold = rig_in(r.dir.clone(), Settings::default());
        assert_eq!(only_job(&cold).phase, Phase::Cleaning);
        cold
    }

    #[tokio::test]
    async fn default_cleanup_recovers_owner_after_restart_and_retries() {
        let r = restart_cleaning("clean-restart");
        r.jobs.tick(1_000).await;
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        r.tokens.activate(Service::TorBox, KEY);
        r.jobs.tick(2_000).await;
        r.jobs.tick(3_000).await;
        assert!(r.net.log.lock().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        r.jobs.restore_account(Service::TorBox, KEY, "u1").unwrap();
        r.net.fail("torbox.controltorrent", DebridError::unreachable(Service::TorBox));
        r.net.on("torbox.controltorrent", TB_OK);
        ticks(&r, 3).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 2);
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert!(!only_job(&r).still_on_service);
    }

    // A copy added only to look is still on the account when Maglev closes. The saved sign-in is enough to remove it.
    #[tokio::test]
    async fn a_look_only_copy_comes_off_after_a_restart_without_a_new_sign_in() {
        let old = saved_restore_job("drop-restart", Some("u1"), Phase::Dropping);
        let r = rig_in(old.dir, Settings::default());
        r.jobs.tick(1_000).await;
        assert_eq!(only_job(&r).phase, Phase::Dropping);
        r.jobs.restore_account(Service::TorBox, KEY, "u1").unwrap();
        assert_eq!(only_job(&r).phase, Phase::Dropping);
        r.net.on("torbox.controltorrent", TB_OK);
        r.jobs.tick(2_000).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 1);
        assert_eq!(only_job(&r).phase, Phase::Ask);
        assert!(only_job(&r).service_id.is_none());
    }

    #[tokio::test]
    async fn cold_cleanup_without_a_key_eventually_reports_the_kept_copy() {
        let r = restart_cleaning("clean-missing-key");
        r.jobs.tick(1_000).await;
        r.jobs.tick(1_000 + NO_KEY_GRACE_MS).await;
        let job = only_job(&r);
        assert_eq!(job.phase, Phase::Done);
        assert!(job.still_on_service);
        assert!(r.net.log.lock().is_empty());
    }

    #[tokio::test]
    async fn cold_cleanup_rejects_replacement_and_changed_setting() {
        for replace in [false, true] {
            let r = restart_cleaning("clean-replaced");
            r.jobs.restore_account(Service::TorBox, KEY, "u1").unwrap();
            let old = r.jobs.token(Service::TorBox).unwrap();
            let jobs = r.jobs.clone();
            r.net.during.lock().insert("torbox.user_me", Box::new(move || {
                if replace {
                    jobs.commit_account(Service::TorBox, "replacement", "other", Plan::Unknown, || true).unwrap();
                } else {
                    jobs.set_settings(Settings { remove_done: false, ..Settings::default() });
                }
            }));
            r.net.on("torbox.user_me", TB_ME_PAID);
            r.jobs.refresh_plan(Service::TorBox, &old).await;
            r.net.during.lock().clear();
            ticks(&r, 2).await;
            assert_eq!(r.net.count("torbox.user_me"), 1);
            assert_eq!(r.net.count("torbox.controltorrent"), 0);
            assert!(only_job(&r).still_on_service);
        }
    }

    #[tokio::test]
    async fn cold_cleanup_cannot_infer_missing_creation_or_owner() {
        for case in 0..4 {
            let r = restart_cleaning("clean-missing");
            let id = only_job(&r).id;
            r.jobs.with(&id, |j, _| match case {
                0 => j.account_id = None,
                1 => j.added_by_maglev = false,
                2 => j.sent = true,
                _ => j.retained_selection = true,
            });
            r.jobs.set_token(Service::TorBox, KEY);
            ticks(&r, 1).await;
            assert!(r.net.log.lock().is_empty());
            assert!(only_job(&r).still_on_service);
        }
    }

    #[test]
    fn duplicate_remote_ids_cannot_extend_a_partial_job() {
        let (r, id) = partial("duplicate-id", true);
        r.jobs.with(&id, |j, _| j.files[1].service_id = "0".into());
        assert!(!only_job(&r).has_remaining());
        assert!(r.jobs.choose_files(&id, Some(vec![SECOND.into()])).is_err());
    }

    #[tokio::test]
    async fn cancellation_preserves_unverified_and_other_accounts() {
        for owner in [Some("other"), None] {
            let (r, id) = partial("remove-owner", false);
            if let Some(account) = owner {
                r.jobs.commit_account(Service::TorBox, "new-key", account, Plan::Unknown, || true).unwrap();
                assert_eq!(only_job(&r).phase, Phase::Failed);
            } else {
                r.tokens.activate(Service::TorBox, "new-key");
            }
            r.jobs.cancel(&id).unwrap();
            r.net.on("torbox.controltorrent", TB_OK);
            ticks(&r, 2).await;
            assert_eq!(r.net.count("torbox.controltorrent"), 0);
            assert!(only_job(&r).still_on_service);
        }
    }

    #[tokio::test]
    async fn stalled_cleanup_requires_verified_owner() {
        let (r, id) = partial("stall-owner", false);
        r.jobs.with(&id, |j, _| j.phase = Phase::Cloud);
        r.jobs.with(&id, |j, _| j.waiting_since_ms = 1);
        let tok = r.tokens.activate(Service::TorBox, "unknown-key");
        r.net.on("torbox.controltorrent", TB_OK);
        assert!(r.jobs.gave_up_waiting(&only_job(&r), &tok, "42", STALL_MS + 1).await);
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
        assert!(only_job(&r).still_on_service);
    }

    #[test]
    fn final_names_and_directory_prefixes_must_be_distinct() {
        for pair in [["Show/.clip.mkv", "Show/clip.mkv"], ["Show/CON", "Show/_CON"],
                     ["Show/x", "Show/X/a"], ["Show/x/a", "Show/.x"]] {
            assert!(!distinct_paths(&job_with("/d", "Show", &pair)), "{pair:?}");
        }
        assert!(distinct_paths(&job_with("/d", "Show", &["Show/A/x", "Show/B/x"])));
    }

    #[test]
    fn mixed_listing_has_one_root_even_when_some_paths_already_include_it() {
        let j = job_with("/d", "Show", &["episode.mkv", "Extras/trailer.mkv", "Show/B/clip.mkv"]);
        for (path, dir) in [("episode.mkv","Show"),("Extras/trailer.mkv","Show/Extras"),("Show/B/clip.mkv","Show/B")] {
            assert_eq!(child_folder(&j, path), PathBuf::from("/d").join(dir));
        }
        let j = job_with("/d", "Show", &["A/a", "B/b"]);
        assert_eq!(child_folder(&j, "A/a"), PathBuf::from("/d/Show/A"));
        assert!(!job_with("/d","Solo",&["clip.mkv"]).keeps_own_tree());
    }

    #[test]
    fn offcloud_tree_separates_encoded_names_from_real_directories() {
        let parse = |paths: &[&str]| {
            let links: Vec<_> = paths.iter().map(|p| format!("https://example.test/cloud/download/id/{p}")).collect();
            super::super::offcloud::parse_explore(&super::super::http::HttpReply {
                status: 200, retry_after: None, body: json!(links).to_string()
            }, "id")
        };
        let files = parse(&["Show/A%2FB/clip.mkv", "Show/A/B/clip.mkv", "Show/A%5CB/a%20b"]).unwrap();
        let paths: Vec<_> = files.iter().map(|f| f.path.as_str()).collect();
        let j = job_with("/d", "Show", &paths);
        assert_eq!(child_folder(&j, paths[0]), PathBuf::from("/d/Show/A%2FB"));
        assert_eq!(child_folder(&j, paths[1]), PathBuf::from("/d/Show/A/B"));
        assert_eq!(paths[2], "Show/A%5CB/a b");
        for alias in ["Show/A//clip", "Show/A/./clip", "Show/A/%2e%2e/clip", "Show/A/%63lip"] {
            assert!(parse(&["Show/A/clip", alias]).is_err(), "{alias}");
        }
    }

    #[test]
    fn more_files_requires_current_verified_identity_after_restart() {
        let (r, id) = partial("verify-owner", true);
        let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
        r.tokens.activate(Service::TorBox, "other-key");
        let pick = || r.jobs.choose_files(&id, Some(vec![SECOND.into()]));
        assert!(pick().is_err());
        r.jobs.restore_account(Service::TorBox, "other-key", "two").unwrap();
        assert!(pick().is_err());
        r.jobs.restore_account(Service::TorBox, "other-key", "one").unwrap();
        r.tokens.activate(Service::TorBox, "changed");
        assert!(pick().is_err());
        r.jobs.with(&id, |j, _| j.account_id = None);
        r.jobs.restore_account(Service::TorBox, "changed", "one").unwrap();
        assert!(pick().is_err());
    }

    #[test]
    fn more_files_pasted_key_is_bound_only_when_installed() {
        let (r, id) = partial("verified-key", true);
        let can_add = || r.jobs.snapshots(1)[0]["can_add_files"] == true;
        // A candidate has no effect until its credential and verified owner are committed.
        assert!(can_add());
        r.jobs.commit_account(Service::TorBox, "two-key", "two", Plan::Unknown, || true).unwrap();
        assert!(!can_add());
        assert!(!can_add());
        r.jobs.commit_account(Service::TorBox, "one-key", "one", Plan::Unknown, || true).unwrap();
        assert!(can_add());
        r.jobs.with(&id, |j, _| j.files[1].path = "Show/A/./clip.mkv".into());
        assert!(!can_add());
        assert!(r.jobs.choose_files(&id, Some(vec![SECOND.into()])).is_err());
    }

    #[tokio::test]
    async fn more_files_cancel_keeps_only_completed_children() {
        let (r, id) = partial("cancel-children", true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).children.len(), 2);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!(j.children.len(), 1);
        assert_eq!(j.children[0].download_id, "dl_1");
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
    }

    #[tokio::test]
    async fn more_files_in_flight_restart_with_other_account_starts_nothing() {
        let (r, id) = partial("other-owner", true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
        r.jobs.set_token(Service::TorBox, "other-key");
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        r.net.on("torbox.user_me", r#"{"success":true,"data":{"auth_id":"two","plan":1}}"#);
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 3).await;
        assert_eq!(r.net.count("torbox.requestdl"), 0);
        assert_eq!(only_job(&r).phase, Phase::Failed);
        assert_eq!(only_job(&r).children[0].download_id, "dl_1");
    }

    #[tokio::test]
    async fn more_files_never_cleans_after_policy_change() {
        let (r, id) = partial("policy", true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        r.jobs.set_settings(Settings::default());
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 2).await;
        for state in r.host.children.lock().values_mut() { *state = ChildState::Finished; }
        ticks(&r, 3).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
        assert_eq!(only_job(&r).phase, Phase::Done);
    }

    /// `partial` after the app started again: the key is back, and what the plan was is forgotten.
    fn partial_restarted(name: &str) -> (Rig, String) {
        let (r, id) = partial(name, true);
        let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
        r.jobs.restore_account(Service::TorBox, KEY, "one").unwrap();
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        (r, id)
    }

    #[tokio::test]
    async fn more_files_on_a_free_plan_is_refused_and_the_job_stays_done() {
        let (r, id) = partial_restarted("more-free");
        r.net.on("torbox.user_me", TB_ME_FREE);
        r.net.on("torbox.requestdl", TB_NO_APPS);
        let refused = r.jobs.pick_files(&id, Some(vec![SECOND.into()]), 1).await;
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(refused.unwrap_err().code, ErrorCode::Debrid(DebridCode::PlanNoApps));
        assert_eq!(only_job(&r).chosen, Some(vec![FIRST.to_string()]));
        assert_eq!(r.net.count("torbox.requestdl"), 0);
        // The plan is known now. An upgrade is seen on the next try.
        r.net.on("torbox.user_me", TB_ME_PAID);
        r.jobs.pick_files(&id, Some(vec![SECOND.into()]), 2).await.unwrap();
        assert_eq!(only_job(&r).phase, Phase::Ready);
    }

    #[tokio::test]
    async fn more_files_waits_for_an_answer_when_the_plan_is_unknown() {
        let (r, id) = partial_restarted("more-unreachable");
        r.net.fail("torbox.user_me", DebridError::unreachable(Service::TorBox));
        let refused = r.jobs.pick_files(&id, Some(vec![SECOND.into()]), 1).await;
        assert_eq!(refused.unwrap_err().code, ErrorCode::Debrid(DebridCode::Unavailable));
        assert_eq!(only_job(&r).phase, Phase::Done);
        // With a plan that is known to work, a missed answer stops nothing: the job waits for the service as always.
        r.jobs.note_plan(Service::TorBox, KEY, Plan::Paid);
        r.net.fail("torbox.user_me", DebridError::unreachable(Service::TorBox));
        r.jobs.pick_files(&id, Some(vec![SECOND.into()]), 2).await.unwrap();
        assert_eq!(only_job(&r).phase, Phase::Ready);
    }

    #[tokio::test]
    async fn a_job_whose_files_are_all_here_ends_done_on_a_free_plan_or_without_a_key() {
        for plan in [Some(Plan::Free), None] {
            let (r, id) = partial("all-here", true);
            r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
            r.net.on("torbox.requestdl", TB_LINK);
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).phase, Phase::Downloading);
            // The app starts again with the second file still on its way.
            let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
            if let Some(plan) = plan {
                r.jobs.restore_account(Service::TorBox, KEY, "one").unwrap();
                r.jobs.note_plan(Service::TorBox, KEY, plan);
            }
            r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
            r.host.children.lock().insert("dl_2".into(), ChildState::Running);
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).phase, Phase::Downloading, "{plan:?}");
            r.host.children.lock().insert("dl_2".into(), ChildState::Finished);
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).phase, Phase::Done, "{plan:?}");
            assert!(r.net.log.lock().is_empty(), "nothing is asked of the service");
        }
    }

    const FIRST: &str = "Show/A/clip.mkv";
    const SECOND: &str = "Show/B/clip.mkv";

    /// A partial transfer with two same-named files in different folders.
    fn partial(name: &str, done: bool) -> (Rig, String) {
        let r = rig_in(tmp(name), Settings { remove_done: false, ..Settings::default() });
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "one");
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &[FIRST, SECOND], &[(FIRST, "dl_1")]);
        r.jobs.with(&id, |j, _| {
            j.files[1].service_id = "1".into();
            j.chosen = Some(vec![FIRST.into()]);
            j.only_files = j.chosen.clone();
            if done {
                j.phase = Phase::Done;
            }
        });
        r.host.children.lock().insert("dl_1".into(), if done { ChildState::Finished } else { ChildState::Running });
        (r, id)
    }

    #[tokio::test]
    async fn recovery_status_must_belong_to_requested_transfer() {
        let r = rig("stale-status");
        let key = Token::new(KEY);
        r.net.on("torbox.mylist", TB_READY_ONE);
        r.net.on("alldebrid.magnet_status", r#"{"status":"success","data":{"magnets":[{"id":42,"statusCode":1}]}}"#);
        r.net.on("realdebrid.info", RD_INFO_READY);
        let answers = [
            r.jobs.client.status(Service::TorBox, &key, "99").await.is_err(),
            r.jobs.client.status(Service::AllDebrid, &key, "99").await.is_err(),
            r.jobs.client.status(Service::RealDebrid, &key, "RDID2").await.is_err(),
        ];
        assert_eq!(answers, [true; 3]);
    }

    #[tokio::test]
    async fn unrelated_inventory_details_do_not_block_lookup_or_hide_an_existing_id() {
        let r = rig("inventory-details");
        let key = Token::new(KEY);
        let other = "abcdef0123456789abcdef0123456789abcdef01";
        let odd = json!({"id":3, "hash":other, "files":[
            {"id":1,"name":"a","infected":null},{"id":2,"name":"a"}]});
        r.net.on("torbox.mylist", &json!({"success":true,"data":[odd]}).to_string());
        assert!(r.jobs.client.find_copy(Service::TorBox, &key, HASH).await.unwrap().is_none());

        let ad = json!({"status":"success","data":{"magnets":[{"id":77,"hash":other,"statusCode":null}]}});
        r.net.on("alldebrid.magnet_status", &ad.to_string());
        r.net.on("alldebrid.magnet_status", &ad.to_string());
        r.net.on("alldebrid.magnet_upload", AD_UP_READY);
        assert!(r.jobs.client.find_copy(Service::AllDebrid, &key, HASH).await.unwrap().is_none());
        let added = r.jobs.client.add(Service::AllDebrid, &key, &Source::Magnet(MAGNET.into()), HASH, false, &|| true, || true).await.unwrap();
        assert!(matches!(added, AddOutcome::Existing(_)));

        let oc = json!([{"requestId":null},{"requestId":"kept","originalLink":MAGNET,"status":"downloaded"}]);
        r.net.on("offcloud.history", &oc.to_string());
        let found = r.jobs.client.find_copy(Service::Offcloud, &key, HASH).await.unwrap().unwrap();
        assert_eq!(found.id, "kept");
        r.net.on("offcloud.history", &oc.to_string());
        assert!(r.jobs.client.add(Service::Offcloud, &key, &Source::Magnet(MAGNET.into()), HASH, false, &|| true, || true).await.is_err());
        assert_eq!(r.net.count("offcloud.cloud"), 0);
    }

    #[tokio::test]
    async fn inventory_tolerance_never_hides_an_ambiguous_target() {
        let r = rig("inventory-ambiguous");
        let key = Token::new(KEY);
        let client = &r.jobs.client;
        let bad = json!({"id":42,"hash":HASH,"files":[{"id":1,"name":"a"},{"id":2,"name":"a"}]});
        r.net.on("torbox.mylist", &json!({"success":true,"data":[bad]}).to_string());
        assert!(client.find_copy(Service::TorBox, &key, HASH).await.is_err());
        let bad = json!({"status":"success","data":{"magnets":[{"id":77,"hash":HASH,"statusCode":null}]}});
        r.net.on("alldebrid.magnet_status", &bad.to_string());
        assert!(client.find_copy(Service::AllDebrid, &key, HASH).await.is_err());
        r.net.on("offcloud.history", r#"[{"requestId":" "},{"requestId":"other"}]"#);
        assert!(client.find_copy(Service::Offcloud, &key, HASH).await.is_err());
    }

    #[tokio::test]
    async fn alldebrid_unmatched_rows_still_prove_existing_ids_without_status() {
        for (row, existing) in [
            (json!({"id":77,"statusCode":null}), true),
            (json!({"id":77}), true),
            (json!({"id":77,"hash":null,"statusCode":null}), true),
            (json!({"id":77,"hash":"older-format","statusCode":4}), true),
            (json!({"id":78,"statusCode":null}), false),
        ] {
            let r = rig("ad-hashless");
            let key = Token::new(KEY);
            let list = json!({"status":"success","data":{"magnets":[row]}}).to_string();
            r.net.on("alldebrid.magnet_status", &list);
            r.net.on("alldebrid.magnet_status", &list);
            r.net.on("alldebrid.magnet_upload", AD_UP_READY);
            let client = &r.jobs.client;
            assert!(client.find_copy(Service::AllDebrid, &key, HASH).await.unwrap().is_none());
            let source = Source::Magnet(MAGNET.into());
            let outcome = client.add(Service::AllDebrid, &key, &source, HASH, false, &|| true, || true).await.unwrap();
            assert!(matches!((existing, outcome), (true, AddOutcome::Existing(_)) | (false, AddOutcome::Added(_))));
            assert_eq!(r.net.count("alldebrid.magnet_upload"), 1);
        }
    }

    #[tokio::test]
    async fn alldebrid_ambiguous_matches_cannot_reach_upload() {
        for rows in [
            json!([{"id":77,"hash":HASH,"statusCode":null}]),
            json!([{"id":77,"hash":HASH,"statusCode":4},{"id":78,"hash":HASH,"statusCode":4}]),
            json!([{"id":77,"hash":HASH,"statusCode":4},{"statusCode":null}]),
        ] {
            let r = rig("ad-ambiguous");
            let key = Token::new(KEY);
            let list = json!({"status":"success","data":{"magnets":rows}}).to_string();
            r.net.on("alldebrid.magnet_status", &list);
            r.net.on("alldebrid.magnet_status", &list);
            r.net.on("alldebrid.magnet_upload", AD_UP_READY);
            let client = &r.jobs.client;
            assert!(client.find_copy(Service::AllDebrid, &key, HASH).await.is_err());
            let source = Source::Magnet(MAGNET.into());
            assert!(client.add(Service::AllDebrid, &key, &source, HASH, false, &|| true, || true).await.is_err());
            assert_eq!(r.net.count("alldebrid.magnet_upload"), 0);
        }
    }

    #[tokio::test]
    async fn recovery_incomplete_inventory_cannot_establish_creation() {
        let r = rig("partial-inventory");
        let key = Token::new(KEY);
        r.net.on("alldebrid.magnet_status", r#"{"status":"success","data":{"magnets":[{"statusCode":4}]}}"#);
        r.net.on("alldebrid.magnet_upload", AD_UP_READY);
        r.net.on("offcloud.history", r#"[{"requestId":42}]"#);
        let source = Source::Magnet(MAGNET.into());
        let ad = r.jobs.client.add(Service::AllDebrid, &key, &source, HASH, false, &|| true, || true).await;
        let oc = r.jobs.client.find_copy(Service::Offcloud, &key, HASH).await;
        assert_eq!((ad.is_err(), oc.is_err(), r.net.count("alldebrid.magnet_upload")), (true, true, 0));
    }

    #[tokio::test]
    async fn recovery_ambiguous_add_cannot_authorize_delete() {
        for cancel_first in [false, true] {
            let r = rig("uncertain");
            r.jobs.set_token(Service::AllDebrid, KEY);
            let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
            r.jobs.with(&id, |j, _| j.sent = true);
            r.net.on("alldebrid.magnet_status", r#"{"status":"success","data":{"magnets":[{"id":77,"statusCode":4,"hash":"0123456789abcdef0123456789abcdef01234567"}]}}"#);
            r.net.on("alldebrid.magnet_delete", AD_OK);
            if !cancel_first {
                ticks(&r, 1).await;
                assert_eq!(only_job(&r).service_id.as_deref(), Some("77"));
            }
            r.jobs.cancel(&id).unwrap();
            ticks(&r, 1).await;
            assert_eq!(r.net.count("alldebrid.magnet_delete"), 0);
            assert!(only_job(&r).still_on_service);
        }
    }

    #[test]
    fn recovery_legacy_inferred_ownership_cannot_survive_reload() {
        let mut value = serde_json::to_value(Job::default()).unwrap();
        value["added_by_maglev"] = serde_json::json!(true);
        value["service_id"] = serde_json::json!("77");
        let job: Job = serde_json::from_value(value).unwrap();
        assert!(!job.added_by_maglev);
    }

    #[test]
    fn recovery_no_whole_torrent_fallback_after_expiry() {
        let (r, id) = partial("fallback", true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        r.jobs.on_error(&id, DebridError::new(Service::TorBox, DebridCode::Gone, None, None), 0, None);
        let result = r.jobs.hand_to_torrent(&id);
        assert!(r.host.removed.lock().is_empty());
        assert!(result.is_err() && r.host.torrents.lock().is_empty());
        assert_eq!(only_job(&r).children[0].download_id, "dl_1");
    }

    #[test]
    fn recovery_replacement_invalidates_file_ids() {
        for next in [None, Some("99")] {
            let (r, id) = partial("new-list", false);
            r.jobs.with(&id, |j, _| j.phase = Phase::Adding);
            assert!(r.jobs.on_found(&id, next.map(|s| Found { service_id: s.into(), ready: true })));
            let j = only_job(&r);
            assert!(j.files.is_empty());
            assert_eq!(j.children[0].download_id, "dl_1");
            assert_eq!(j.only_files, Some(vec![FIRST.into()]));
            if next.is_some() {
                r.jobs.with(&id, |j, _| DebridJobs::set_files(j, vec![
                    ServiceFile { id: "0".into(), path: SECOND.into(), size: 10 },
                    ServiceFile { id: "1".into(), path: FIRST.into(), size: 10 },
                ], "Show", 20));
                let mapped = only_job(&r);
                assert_eq!(mapped.wanted_files()[0].service_id, "1");
                assert_eq!(mapped.wanted_files()[0].key, FIRST);
            }
        }
    }

    #[tokio::test]
    async fn initial_missing_pick_requires_confirmation_even_after_restart() {
        let r = rig("initial-missing");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "owner");
        let opts = AddOptions { only_files: Some(vec!["Show/A.mp4".into()]), ..AddOptions::default() };
        let id = r.jobs.add(MAGNET, Service::TorBox, opts, 100).unwrap();
        r.net.on("torbox.checkcached", TB_CACHED);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.createtorrent", TB_CREATED);
        r.net.on("torbox.mylist", &TB_READY_ONE.replace("movie/a.mkv", "Show/B.mp4"));
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 5).await;
        let waiting = |r: &Rig| {
            assert_eq!(r.net.count("torbox.requestdl"), 0);
            assert!(r.host.started.lock().is_empty());
            assert!(only_job(r).wanted_files().is_empty());
            let row = &r.jobs.snapshots(1)[0];
            assert_eq!(row["phase"], "choose");
            assert_eq!(row["files"][0]["chosen"], false);
        };
        waiting(&r);
        let r = rig_in(r.dir, Settings::default());
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "owner");
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 1).await;
        waiting(&r);
        assert!(r.jobs.choose_files(&id, Some(vec!["Show/A.mp4".into()])).is_err());
        r.jobs.choose_files(&id, None).unwrap();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("torbox.requestdl"), 1);
        assert_eq!(only_job(&r).children[0].file_key, "Show/B.mp4");
    }

    #[tokio::test]
    async fn recovery_missing_pick_never_defaults_to_unrelated_single_file() {
        let (r, id) = partial("missing-pick", false);
        r.jobs.with(&id, |j, _| j.phase = Phase::Adding);
        r.jobs.on_found(&id, Some(Found { service_id: "99".into(), ready: true }));
        r.net.on("torbox.mylist", &TB_READY_ONE.replace(r#""id":42"#, r#""id":99"#));
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Failed);
        assert_eq!(r.net.count("torbox.requestdl"), 0);
        assert!(r.host.removed.lock().is_empty());
    }

    #[tokio::test]
    async fn more_files_after_restart_keeps_first_child_and_tree() {
        let (r, id) = partial("more-restart", true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Ready);
        assert_eq!(only_job(&r).finished_at, 0);
        let r = rig_in(r.dir, Settings { remove_done: false, ..Settings::default() });
        r.jobs.restore_account(Service::TorBox, KEY, "one").unwrap();
        r.host.children.lock().insert("dl_1".into(), ChildState::Finished);
        r.net.on("torbox.user_me", r#"{"success":true,"data":{"auth_id":"one","plan":1}}"#);
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!(j.children.len(), 2);
        assert_eq!(j.children[0].download_id, "dl_1");
        assert_eq!(j.only_files, Some(vec![FIRST.into(), SECOND.into()]));
        let starts = r.host.started.lock();
        assert_eq!(starts.len(), 1);
        assert_eq!(starts[0].2, SECOND);
        assert_eq!(PathBuf::from(&starts[0].3), r.dir.join("dl/Show/B"));
        assert_eq!(starts[0].4.as_deref(), Some("Show/B"));
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
    }

    #[tokio::test]
    async fn more_files_preserves_running_and_stops_on_expiry() {
        let (r, id) = partial("more-expire", false);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        assert!(r.jobs.choose_files(&id, Some(vec![SECOND.into()])).is_err());
        r.net.on("torbox.requestdl", r#"{"success":false,"error":"ITEM_NOT_FOUND"}"#);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).error.unwrap().code, "DEBRID_GONE");
        assert_eq!(only_job(&r).children[0].download_id, "dl_1");
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
        r.jobs.cancel(&id).unwrap();
        ticks(&r, 1).await;
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
    }

    #[test]
    fn more_files_refuses_invalid_and_unavailable_choices() {
        let (r, id) = partial("more-reject", true);
        let pick = || r.jobs.choose_files(&id, Some(vec![SECOND.into()]));
        let original = only_job(&r);
        for keys in [None, Some(vec![]), Some(vec![FIRST.into()]), Some(vec![SECOND.into(), "missing".into()])] {
            assert!(r.jobs.choose_files(&id, keys).is_err());
        }
        r.jobs.set_settings(Settings::default());
        assert!(pick().is_err());
        r.jobs.set_settings(Settings { remove_done: false, ..Settings::default() });
        r.jobs.note_account(Service::TorBox, "other");
        assert!(pick().is_err());
        assert_eq!(only_job(&r), original);
        r.jobs.note_account(Service::TorBox, "one");
        r.jobs.with(&id, |j, _| j.service_id = None);
        assert!(pick().is_err());
    }

    #[tokio::test]
    async fn more_files_retry_and_reconnect_keep_the_saved_id() {
        let (r, id) = partial("more-retry", true);
        r.jobs.prune(only_job(&r).finished_at + 8 * 86400);
        assert_eq!(r.jobs.snapshots(1)[0]["can_add_files"], true);
        r.jobs.choose_files(&id, Some(vec![SECOND.into()])).unwrap();
        r.jobs.on_error(&id, DebridError::new(Service::TorBox, DebridCode::Limit, None, None), 0, None);
        r.jobs.retry(&id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Ready);
        r.net.on("torbox.requestdl", BAD_TOKEN);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        r.jobs.set_token(Service::TorBox, "replacement");
        r.net.on("torbox.user_me", r#"{"success":true,"data":{"auth_id":"one","plan":1}}"#);
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Downloading);
        assert_eq!(r.host.started.lock().len(), 1);
        assert_eq!(r.net.count("torbox.mylist"), 0);
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
    }

    #[test]
    fn more_files_rejects_incomplete_lists_and_competing_jobs() {
        let (r, id) = partial("more-list", true);
        let pick = || r.jobs.choose_files(&id, Some(vec![SECOND.into()]));
        r.jobs.with(&id, |j, _| j.files[1].service_id.clear());
        assert!(pick().is_err());
        r.jobs.with(&id, |j, _| j.files[1].service_id = "1".into());
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 101).unwrap();
        assert_eq!(pick().unwrap_err().code, ErrorCode::Duplicate);
        assert!(r.jobs.snapshots(1).iter().all(|j| j["can_add_files"] == false));
    }

    #[test]
    fn more_files_partial_retained_and_cleaned_jobs_are_distinct() {
        let (r, id) = partial("more-policy", true);
        let can_add = || r.jobs.snapshots(1)[0]["can_add_files"].as_bool().unwrap();
        assert!(can_add());
        r.jobs.set_settings(Settings::default());
        assert!(!can_add());
        r.jobs.set_settings(Settings { remove_done: false, ..Settings::default() });
        r.jobs.set_token(Service::TorBox, "");
        assert!(!can_add());
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "one");
        assert!(can_add());
        r.jobs.with(&id, |j, _| j.service_id = None);
        assert!(!can_add());
    }

    #[test]
    fn more_files_rolls_back_a_failed_save() {
        let (r, id) = partial("more-save", true);
        let before = only_job(&r);
        let file = store::path_in(&r.dir);
        std::fs::rename(&file, r.dir.join("previous")).unwrap();
        std::fs::create_dir(&file).unwrap();
        assert!(r.jobs.choose_files(&id, Some(vec![SECOND.into()])).is_err());
        assert_eq!(only_job(&r), before);
    }

    #[test]
    fn more_files_bridge_rejects_a_mixed_list_instead_of_silently_dropping_entries() {
        assert!(crate::debrid::host::selection_keys(r#"["a",false]"#).is_err());
        assert_eq!(crate::debrid::host::selection_keys(r#"["a"]"#).unwrap(), Some(vec!["a".to_string()]));
        assert_eq!(crate::debrid::host::selection_keys(r#""all""#).unwrap(), None);
    }

    #[test]
    fn more_files_tree_keeps_encoded_separators_literal_and_drops_parent_segments() {
        let j = job_with("/d", "Show", &[FIRST, SECOND]);
        assert_eq!(child_folder(&j, "/Show/../A%2FB/./clip.mkv"), PathBuf::from("/d/Show/A%2FB"));
        assert_eq!(child_folder(&j, r"Show\B\clip.mkv"), PathBuf::from("/d/Show/B"));
    }

    // H1: a copy the user already had is still not Maglev's after "Sign in again" sends the job back to look it up.
    #[tokio::test]
    async fn a_copy_the_user_had_survives_a_sign_in_round_trip() {
        let r = rig("h1-roundtrip");
        r.jobs.set_token(Service::AllDebrid, KEY);
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        let listed = r#"{"status":"success","data":{"magnets":[{"id":5,"statusCode":4,"hash":"0123456789abcdef0123456789abcdef01234567"}]}}"#;
        r.net.on("alldebrid.magnet_status", listed);
        ticks(&r, 1).await;
        assert!(!only_job(&r).added_by_maglev);
        let stale = r.tokens.get(Service::AllDebrid);
        r.jobs.on_error(&id, DebridError::new(Service::AllDebrid, DebridCode::SignIn, None, None), 0, stale.as_ref());
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        r.jobs.set_token(Service::AllDebrid, "a-new-fixture-key");
        r.net.on("alldebrid.magnet_status", listed);
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.added_by_maglev), (Phase::Ready, false));
        r.jobs.with(&id, |j, _| j.phase = Phase::Cleaning);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(r.net.count("alldebrid.magnet_delete"), 0);
    }

    // H1: TorBox answering DUPLICATE_ITEM means the torrent was already there.
    #[tokio::test]
    async fn a_duplicate_item_answer_is_not_ours_to_remove() {
        let r = rig("h1-duplicate");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
        r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        r.net.on("torbox.createtorrent", TB_DUPLICATE);
        r.net.on("torbox.mylist", TB_LIST_ONE);
        ticks(&r, 3).await;
        let j = only_job(&r);
        assert_eq!((j.service_id.as_deref(), j.added_by_maglev), (Some("42"), false), "{:?}", r.net.log.lock());
        r.jobs.with(&j.id, |j, _| j.phase = Phase::Cleaning);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Done);
        assert_eq!(r.net.count("torbox.controltorrent"), 0);
    }

    // H1: an AllDebrid upload that answers with an id the list already held is the user's copy.
    #[tokio::test]
    async fn an_upload_that_returns_an_id_already_listed_is_not_ours() {
        let r = rig("h1-upload");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        // The list shows the magnet without its hash, so the lookup by hash misses it.
        let no_hash = r#"{"status":"success","data":{"magnets":[{"id":77,"statusCode":4}]}}"#;
        r.net.on("alldebrid.magnet_status", no_hash);
        r.net.on("alldebrid.magnet_status", no_hash);
        r.net.on("alldebrid.magnet_upload", AD_UP_READY);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!((j.service_id.as_deref(), j.added_by_maglev), (Some("77"), false));
    }

    // H4: removing the only file of a one-file torrent from Transfers ends the job; it does not start the file again.
    #[tokio::test]
    async fn removing_the_only_file_cancels_the_job() {
        let r = rig("h4");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "owner");
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["movie/a.mkv"], &[("movie/a.mkv", "dl_9")]);
        // The child is not in the host: the user removed it.
        r.net.on("torbox.controltorrent", TB_OK);
        ticks(&r, 3).await;
        assert!(matches!(only_job(&r).phase, Phase::Cancelling | Phase::Cancelled), "{:?}", only_job(&r).phase);
        assert!(r.host.started.lock().is_empty());
    }

    // H5: a job waiting on a question goes to "Sign in again" when the key is gone, and a tap without a key says so.
    #[tokio::test]
    async fn a_lost_key_moves_a_waiting_job_to_sign_in() {
        let r = rig("h5");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        r.tokens.set(Service::TorBox, "");
        assert_eq!(r.jobs.approve(&id).unwrap_err().code.as_str(), "DEBRID_SIGN_IN");
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        // The new key starts it again.
        r.jobs.set_token(Service::TorBox, "another-fixture-key");
        assert_eq!(only_job(&r).phase, Phase::Checking);
    }

    // H6: an add whose answer can't be read leaves `sent` set; a refusal clears it.
    #[tokio::test]
    async fn only_a_definite_refusal_clears_sent() {
        let r = rig("h6-unreadable");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", "<html>gateway</html>");
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Adding);
        assert!(j.sent && j.retry_at_ms.is_some());

        let r = rig("h6-refused");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", AD_ERR_ACTIVE);
        ticks(&r, 2).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.sent), (Phase::Limit, false));
    }

    // A code Maglev doesn't know proves nothing, so the copy is looked up. A service that says it each time is not asked
    // once a minute for good, also not after a restart.
    #[tokio::test]
    async fn a_create_refused_with_an_unknown_code_ends_after_three_tries() {
        let script = |r: &Rig| {
            r.jobs.set_token(Service::AllDebrid, KEY);
            for _ in 0..20 {
                r.net.on("alldebrid.magnet_status", AD_EMPTY);
                r.net.on("alldebrid.magnet_upload", r#"{"status":"error","error":{"code":"SOMETHING_NEW","message":"m"}}"#);
            }
        };
        let r = rig("odd-refusal");
        script(&r);
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        ticks(&r, 3).await;
        assert_eq!(r.net.count("alldebrid.magnet_upload"), 1);
        assert_eq!(only_job(&r).phase, Phase::Adding);
        let r2 = rig_in(r.dir.clone(), Settings::default());
        script(&r2);
        ticks(&r2, 12).await;
        assert_eq!(r2.net.count("alldebrid.magnet_upload"), 2);
        let j = only_job(&r2);
        assert_eq!((j.phase, j.sent), (Phase::Failed, false));
        let e = j.error.unwrap();
        assert_eq!((e.code.as_str(), e.service_code.as_deref()), ("DEBRID_UNKNOWN", Some("SOMETHING_NEW")));
    }

    // The service has the torrent, but its list doesn't show it yet: TorBox holds it back until a slot frees, and
    // Real-Debrid's older copies are past the pages Maglev reads. No number of such answers ends the job.
    #[tokio::test]
    async fn a_torrent_the_service_already_has_is_never_given_up() {
        let queued = r#"{"success":true,"detail":"Queued","data":{"queued_id":7}}"#;
        let already_queued = r#"{"success":false,"error":"DIFF_ISSUE","detail":"Download already queued.","data":null}"#;
        for again in [already_queued, TB_DUPLICATE] {
            let r = rig("already-queued");
            r.jobs.set_token(Service::TorBox, KEY);
            r.jobs.add(MAGNET, Service::TorBox, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
            r.net.on("torbox.createtorrent", queued);
            for _ in 0..4 {
                r.net.on("torbox.createtorrent", again);
            }
            // One lookup before the first create, one after each answer, and one inside each "already there".
            for _ in 0..9 {
                r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
            }
            r.net.on("torbox.mylist", TB_LIST_ONE);
            ticks(&r, 11).await;
            let j = only_job(&r);
            assert_eq!((j.phase, j.sent), (Phase::Adding, true), "{:?}", r.net.log.lock());
            assert_eq!(r.net.count("torbox.createtorrent"), 5);
            // The fifth such answer waits 15 minutes, longer than one tick.
            ticks(&r, 2).await;
            assert_eq!(only_job(&r).service_id.as_deref(), Some("42"));
        }

        let r = rig("rd-already-active");
        r.jobs.set_token(Service::RealDebrid, KEY);
        r.jobs.add(MAGNET, Service::RealDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        for _ in 0..9 {
            rd_reply(&r, "realdebrid.torrents", 204, "");
        }
        for _ in 0..4 {
            rd_reply(&r, "realdebrid.add_magnet", 400, r#"{"error":"torrent_already_active","error_code":33}"#);
        }
        ticks(&r, 9).await;
        assert_eq!(only_job(&r).phase, Phase::Adding, "{:?}", r.net.log.lock());
        assert_eq!(r.net.count("realdebrid.add_magnet"), 4);
    }

    // A slot can take days to free. The creates thin out to one in 15 minutes, the row says when Maglev looks, and the
    // other torrents on TorBox don't wait.
    #[tokio::test]
    async fn a_queued_torrent_is_asked_about_at_a_growing_wait() {
        let r = rig("queue-wait");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
        for _ in 0..30 {
            r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
            r.net.on("torbox.createtorrent", r#"{"success":false,"error":"DIFF_ISSUE","detail":"Download already queued.","data":null}"#);
        }
        for minute in 1..=60 {
            r.jobs.tick(minute * 60_000).await;
        }
        assert_eq!(r.net.count("torbox.createtorrent"), 7, "{:?}", r.net.log.lock());
        let j = only_job(&r);
        assert!(j.sent && j.retry_at_ms >= Some(69 * 60_000), "{:?}", j.retry_at_ms);
        assert_eq!(r.jobs.snapshots(62 * 60_000)[0]["add_check_at_ms"], json!(j.retry_at_ms));
        assert!(r.jobs.service_until.lock().is_empty());
        assert_eq!([1, 2, 3, 4, 5, u32::MAX].map(|n| queue_wait_ms(n) / 60_000), [1, 2, 4, 8, 15, 15]);
    }

    // "Already queued" is no reason to skip a `Retry-After`, whether the create or the list read after it carries one.
    #[tokio::test]
    async fn a_queued_torrent_keeps_the_wait_the_service_asked_for() {
        let queued = r#"{"success":false,"error":"DIFF_ISSUE","detail":"Download already queued.","data":null}"#;
        let busy = r#"{"success":false,"error":"RATE_LIMIT_EXCEEDED","detail":"x","data":null}"#;
        for (create_wait, list_status, list_body, list_wait) in [(None, 429, busy, Some(300)), (Some(300), 200, TB_NOT_FOUND_LIST, None)] {
            let r = rig("queued-retry-after");
            let reply = |endpoint: &'static str, status: u16, body: &str, wait: Option<u64>| {
                let answer = super::super::http::HttpReply { status, retry_after: wait.map(Duration::from_secs), body: body.to_string() };
                r.net.script.lock().entry(endpoint).or_default().push_back(Ok(answer));
            };
            r.jobs.set_token(Service::TorBox, KEY);
            r.jobs.add(MAGNET, Service::TorBox, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
            r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
            reply("torbox.createtorrent", 400, queued, create_wait);
            reply("torbox.mylist", list_status, list_body, list_wait);
            for n in 1..=3 {
                r.jobs.tick(n * 1_000).await;
            }
            let j = only_job(&r);
            assert_eq!((r.net.count("torbox.createtorrent"), j.there_answers, j.sent), (1, 1, true), "{:?}", r.net.log.lock());
            // Five minutes, not the first minute of the queue wait. The other torrents on TorBox wait as long.
            assert!((303_000..360_000).contains(&j.retry_at_ms.unwrap()), "{:?}", j.retry_at_ms);
            let paused = r.jobs.service_until.lock().get(&Service::TorBox).copied();
            assert!(paused.is_some_and(|t| (303_000..360_000).contains(&t)), "{paused:?}");
        }
    }

    #[tokio::test]
    async fn a_full_hour_of_uncached_adds_holds_only_the_next_one() {
        let r = rig("hourly-adds");
        let svc = Service::TorBox;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        r.jobs.note_plan_for(svc, &r.jobs.token(svc).unwrap(), Plan::Paid);
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| { j.phase = Phase::Adding; j.looked_up = true; });
        while r.jobs.client.uncached_add_turn().is_ok() {}
        r.net.on("torbox.createtorrent", TB_CREATED);
        r.jobs.tick(1_000_000).await;
        let j = only_job(&r);
        assert_eq!((r.net.count("torbox.createtorrent"), j.phase, j.sent), (0, Phase::Adding, false));
        assert!((4_000_000..=4_600_000).contains(&j.retry_at_ms.unwrap()), "{:?}", j.retry_at_ms);
        assert!(r.jobs.service_until.lock().is_empty());
        // TorBox doesn't count a torrent it has already.
        r.jobs.with(&id, |j, _| { j.retry_at_ms = None; j.cached = super::super::machine::Seen::Yes; });
        r.jobs.tick(1_001_000).await;
        assert_eq!(r.net.count("torbox.createtorrent"), 1);
    }

    // Asking again about a torrent TorBox has can wait. Half of the hour's creates stay for the ones it doesn't have.
    #[tokio::test]
    async fn torrents_torbox_already_has_leave_the_hours_turns_to_new_ones() {
        let r = rig("reask-turns");
        let svc = Service::TorBox;
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        r.jobs.note_plan_for(svc, &r.jobs.token(svc).unwrap(), Plan::Paid);
        let approved = || AddOptions { approved: true, ..AddOptions::default() };
        let known = r.jobs.add(MAGNET, svc, approved(), 100).unwrap();
        r.jobs.with(&known, |j, _| { j.phase = Phase::Adding; j.looked_up = true; j.there_answers = 5; });
        for _ in 0..20 {
            r.jobs.client.uncached_add_turn().unwrap();
        }
        for _ in 0..4 {
            r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
        }
        for minute in 0..=40 {
            r.jobs.tick(1_000_000 + minute * 60_000).await;
        }
        let j = r.jobs.get(&known).unwrap();
        assert_eq!((r.net.count("torbox.createtorrent"), r.net.count("torbox.mylist")), (0, 2), "{:?}", r.net.log.lock());
        assert_eq!((j.phase, j.there_answers), (Phase::Adding, 5));
        // The row still says when Maglev looks.
        assert!(j.retry_at_ms > Some(3_400_000));
        assert_eq!(r.jobs.snapshots(3_400_000)[0]["add_check_at_ms"], json!(j.retry_at_ms));

        let other = r.jobs.add("magnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef", svc, approved(), 100).unwrap();
        r.jobs.with(&other, |j, _| { j.phase = Phase::Adding; j.looked_up = true; });
        r.net.on("torbox.createtorrent", TB_CREATED);
        r.jobs.tick(3_401_000).await;
        assert_eq!(r.net.count("torbox.createtorrent"), 1);
        assert_eq!(r.jobs.get(&other).unwrap().service_id.as_deref(), Some("42"));
    }

    // TorBox fetches a torrent from its queue when a slot frees, whatever it answers to a later create.
    #[tokio::test]
    async fn a_queued_torrent_survives_a_full_account_and_unknown_answers() {
        for code in ["ACTIVE_LIMIT", "COOLDOWN_LIMIT", "MONTHLY_LIMIT", "DOWNLOAD_LIMIT_REACHED", "SOMETHING_NEW"] {
            let r = rig("queued-then-refused");
            r.jobs.set_token(Service::TorBox, KEY);
            let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
            r.net.on("torbox.createtorrent", r#"{"success":true,"detail":"Queued","data":{"queued_id":7}}"#);
            for _ in 0..3 {
                r.net.on("torbox.createtorrent", &format!(r#"{{"success":false,"error":"{code}","detail":"x","data":null}}"#));
            }
            for _ in 0..5 {
                r.net.on("torbox.mylist", TB_NOT_FOUND_LIST);
            }
            // An hour apart, so every wait is over. The last step is a lookup that finds nothing.
            for n in 1..=10 {
                r.jobs.tick(n * 3_600_000).await;
            }
            let j = only_job(&r);
            assert_eq!((j.phase, j.sent), (Phase::Adding, false), "{code} {:?}", r.net.log.lock());
            assert_eq!(r.net.count("torbox.createtorrent"), 4, "{code}");
            assert_eq!(r.jobs.snapshots(1)[0]["on_service"], true);
            // It is on disk: after a restart Remove still says that a copy may stay.
            let resumed = rig_in(r.dir, Settings::default());
            resumed.jobs.cancel(&id).unwrap();
            resumed.jobs.tick(11 * 3_600_000).await;
            let j = only_job(&resumed);
            assert_eq!((j.phase, j.still_on_service), (Phase::Cancelled, true), "{code}");
        }
    }

    // Neither answer carries what a refusal usually does: Offcloud sends words with a 200, Real-Debrid a 503.
    #[tokio::test]
    async fn a_create_refused_for_a_used_allowance_stops_at_once() {
        for (svc, create, lookup) in [
            (Service::Offcloud, "offcloud.cloud", "offcloud.history"),
            (Service::RealDebrid, "realdebrid.add_magnet", "realdebrid.torrents"),
        ] {
            let r = rig("used-allowance");
            r.jobs.set_token(svc, KEY);
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            for _ in 0..12 {
                r.net.on(lookup, "[]");
                match svc {
                    Service::Offcloud => r.net.on(create, r#"{"error":"You have exceeded your daily quota"}"#),
                    _ => rd_reply(&r, create, 503, r#"{"error":"traffic_exhausted","error_code":23}"#),
                }
            }
            ticks(&r, 8).await;
            let j = only_job(&r);
            assert_eq!((j.phase, j.sent), (Phase::Limit, false), "{:?}", r.net.log.lock());
            assert_eq!(j.error.unwrap().code, "DEBRID_QUOTA");
            assert_eq!(r.net.count(create), 1, "{svc:?}");
            r.jobs.retry(&id).unwrap();
            assert_eq!(only_job(&r).phase, Phase::Adding);
        }
    }

    #[tokio::test]
    async fn try_again_after_an_unknown_answer_looks_the_copy_up_first() {
        let failed = |svc: Service, code: &str| {
            let r = rig("try-again-unknown");
            r.jobs.set_token(svc, KEY);
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Failed;
                j.looked_up = true;
                j.error = Some(JobError { code: code.into(), message: "m".into(), http_status: None, service_code: None });
            });
            (r, id)
        };
        for svc in [Service::TorBox, Service::AllDebrid, Service::RealDebrid, Service::Offcloud] {
            let (r, id) = failed(svc, "DEBRID_UNKNOWN");
            r.jobs.retry(&id).unwrap();
            let j = only_job(&r);
            assert_eq!((j.phase, j.error.is_none(), j.looked_up), (Phase::Adding, true, false), "{svc:?}");
        }
        let (r, id) = failed(Service::TorBox, "DEBRID_UNKNOWN");
        r.net.on("torbox.mylist", TB_LIST_ONE);
        r.jobs.retry(&id).unwrap();
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).service_id.as_deref(), Some("42"));
        assert_eq!(r.net.count("torbox.createtorrent"), 0);
        // The other reasons to stop, and a service with no lookup, offer no Try again.
        for (svc, code) in [(Service::TorBox, "DEBRID_FAILED"), (Service::Premiumize, "DEBRID_UNKNOWN")] {
            let (r, id) = failed(svc, code);
            assert_eq!(r.jobs.retry(&id).unwrap_err().code, ErrorCode::InvalidState);
            assert_eq!(only_job(&r).phase, Phase::Failed);
        }
    }

    // A copy past the pages Maglev reads, or listed without its hash, is still there: no second one, and it stays
    // Maglev's to remove.
    #[tokio::test]
    async fn try_again_asks_about_the_copy_it_knows_before_it_looks_by_hash() {
        let failed = |svc: Service| {
            let r = rig("try-again-known");
            r.jobs.set_token(svc, KEY);
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| {
                j.phase = Phase::Failed;
                j.looked_up = true;
                j.service_id = Some("77".into());
                j.added_by_maglev = true;
                j.error = Some(JobError { code: "DEBRID_UNKNOWN".into(), message: "m".into(), http_status: None, service_code: None });
            });
            r.jobs.retry(&id).unwrap();
            r
        };
        for svc in [Service::RealDebrid, Service::AllDebrid] {
            let r = failed(svc);
            r.net.on("realdebrid.info", r#"{"id":"77","filename":"movie","status":"downloading","files":[],"links":[]}"#);
            r.net.on("alldebrid.magnet_status", AD_NO_HASH);
            ticks(&r, 1).await;
            let j = only_job(&r);
            assert_eq!((j.phase, j.service_id.as_deref(), j.added_by_maglev), (Phase::Cloud, Some("77"), true), "{svc:?}");
            for endpoint in ["realdebrid.torrents", "realdebrid.add_magnet", "alldebrid.magnet_upload"] {
                assert_eq!(r.net.count(endpoint), 0, "{svc:?}");
            }
        }
        // Deleted there: the lookup by hash decides, and another create is right.
        let r = failed(Service::RealDebrid);
        rd_reply(&r, "realdebrid.info", 404, r#"{"error":"unknown_ressource","error_code":7}"#);
        rd_reply(&r, "realdebrid.torrents", 204, "");
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.service_id, r.net.count("realdebrid.torrents")), (Phase::Adding, None, 1));
    }

    // H6: a lookup that is refused while an add may be on its way must not clear `sent`.
    #[tokio::test]
    async fn a_refused_lookup_does_not_clear_sent() {
        let r = rig("h6-lookup");
        r.jobs.set_token(Service::AllDebrid, KEY);
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.looked_up = true;
            j.sent = true;
        });
        r.net.on("alldebrid.magnet_status", AD_ERR_BLOCKED);
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert!(j.sent);
        assert_eq!(j.phase, Phase::Adding);
    }

    // H6: when `sent` can't be written the add does not go out.
    #[tokio::test]
    async fn no_add_goes_out_when_sent_cannot_be_saved() {
        let r = rig("h6-save");
        r.jobs.set_token(Service::AllDebrid, KEY);
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions { approved: true, ..AddOptions::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| j.looked_up = true);
        // A folder where the file belongs: the atomic write cannot replace it.
        let file = store::path_in(&r.dir);
        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        ticks(&r, 2).await;
        assert_eq!(r.net.count("alldebrid.magnet_upload"), 0);
        assert!(!only_job(&r).sent);
    }

    // H7: a child in an error is not "running".
    #[tokio::test]
    async fn a_dead_link_gets_a_fresh_link_keeping_its_bytes_and_a_broken_child_stops_the_job() {
        let r = rig("h7");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.host.children.lock().insert("dl_9".into(), ChildState::LinkDead);
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::Downloading);
        // The same download takes the new link: nothing removed, nothing started.
        assert_eq!(r.host.expired.lock().as_slice(), ["dl_9"]);
        assert_eq!(r.host.refreshed.lock().as_slice(), ["dl_9"]);
        assert!(r.host.removed.lock().is_empty());
        assert!(r.host.started.lock().is_empty());

        let r = rig("h7-broken");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.host.children.lock().insert("dl_9".into(), ChildState::Broken("PERMISSION"));
        ticks(&r, 3).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed);
        assert_eq!(j.error.unwrap().code, "PERMISSION");
    }

    // M1: a removal that fails for another reason is tried again, and the question waits for a verified removal.
    #[tokio::test]
    async fn a_removal_that_keeps_failing_ends_with_the_copy_recorded() {
        let r = rig("m1");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Cleaning;
            j.service_id = Some("77".into());
            j.added_by_maglev = true;
        });
        for _ in 0..REMOVE_TRIES {
            r.net.on("alldebrid.magnet_delete", AD_ERR_BLOCKED);
        }
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        ticks(&r, REMOVE_TRIES as usize).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Done);
        assert!(j.still_on_service);
    }

    // A page from something in between says nothing about the copy, so it gets more time than a refusal. It still ends.
    #[tokio::test]
    async fn a_removal_answered_only_by_pages_ends_with_the_copy_recorded() {
        let r = rig("remove-pages");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Cleaning;
            j.service_id = Some("77".into());
            j.added_by_maglev = true;
        });
        // No connection for a long time, then a service that is down. Neither counts against the removal.
        for _ in 0..REMOVE_PAGE_TRIES {
            r.net.fail("alldebrid.magnet_delete", DebridError::unreachable(Service::AllDebrid));
            rd_reply(&r, "alldebrid.magnet_delete", 503, "<html>down</html>");
        }
        ticks(&r, 2 * REMOVE_PAGE_TRIES as usize).await;
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        for status in [200, 403, 404].into_iter().cycle().take(REMOVE_PAGE_TRIES as usize) {
            rd_reply(&r, "alldebrid.magnet_delete", status, "<html>Checking your browser</html>");
        }
        ticks(&r, REMOVE_PAGE_TRIES as usize - 1).await;
        assert_eq!(only_job(&r).phase, Phase::Cleaning);
        ticks(&r, 1).await;
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Done);
        assert!(j.still_on_service && j.error.is_none() && j.remove_pages == 0);
        assert_eq!(r.net.count("alldebrid.magnet_delete"), 3 * REMOVE_PAGE_TRIES as usize);
    }

    #[tokio::test]
    async fn a_look_only_copy_that_cannot_be_removed_never_asks() {
        let r = rig("m1-dropping");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        let id = r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Dropping;
            j.service_id = Some("77".into());
            j.added_by_maglev = true;
        });
        for _ in 0..8 {
            r.net.on("alldebrid.magnet_delete", AD_ERR_BLOCKED);
        }
        ticks(&r, 8).await;
        assert_eq!(only_job(&r).phase, Phase::Dropping);
    }

    // M4: Disconnect records what stays on the service, and counts the files still coming down.
    #[tokio::test]
    async fn disconnect_records_the_copy_and_counts_unfinished_files() {
        let r = rig("m4");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.host.children.lock().insert("dl_9".into(), ChildState::Running);
        r.jobs.set_token(Service::TorBox, "");
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Cancelled);
        assert!(j.still_on_service);
        let a = &r.jobs.account_states()[0];
        assert_eq!((a["service"].as_str(), a["unfinished"].as_u64(), a["still_on_service"].as_u64()), (Some("torbox"), Some(1), Some(1)));
        // The record outlives the week while the file is not finished.
        r.jobs.prune(100 + 30 * 86_400);
        assert_eq!(r.jobs.snapshots(1).len(), 1);
    }

    // M5: Wi-Fi only and a bad signal are not a refused link.
    #[tokio::test]
    async fn a_blocked_or_failed_refresh_does_not_count_as_a_refusal() {
        let r = rig("m5");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.jobs.with(&id, |j, _| j.phase = Phase::Ready);
        r.host.children.lock().insert("dl_9".into(), ChildState::NeedsLink);
        *r.host.refresh_error.lock() = Some(ErrorCode::Blocked);
        for _ in 0..4 {
            r.net.on("torbox.requestdl", TB_LINK);
        }
        ticks(&r, 4).await;
        let j = only_job(&r);
        assert_eq!((j.phase, j.link_refusals), (Phase::Ready, 0));
        // The same call refused by the server three times stops the job.
        *r.host.refresh_error.lock() = Some(ErrorCode::LinkRefused);
        for _ in 0..3 {
            r.net.on("torbox.requestdl", TB_LINK);
        }
        ticks(&r, 3).await;
        assert_eq!(only_job(&r).phase, Phase::Failed);
    }

    // Wi-Fi only on mobile data: a file that waits for a link leaves the service alone, and takes one once Wi-Fi is back.
    #[tokio::test]
    async fn a_held_file_asks_for_no_link_until_the_rule_lifts() {
        let (r, _) = torbox_job_waiting_for_a_fresh_link("held-link");
        r.host.blocked.store(true, Ordering::SeqCst);
        for i in 0..5 {
            r.jobs.tick(2_000_000 + i * 5_000).await;
        }
        assert!(r.net.log.lock().is_empty(), "{:?}", r.net.log.lock());
        assert_eq!(only_job(&r).phase, Phase::Ready);
        r.host.blocked.store(false, Ordering::SeqCst);
        r.jobs.tick(2_030_000).await;
        assert_eq!(r.host.refreshed.lock().as_slice(), ["dl_9"]);
        assert_eq!(only_job(&r).phase, Phase::Downloading);
    }

    // Premiumize checks the account before each link. A held file skips that call too.
    #[tokio::test]
    async fn premiumize_a_held_file_asks_for_nothing() {
        let r = pm_owned("pm-held-link", Phase::Ready).await;
        r.jobs.with(&only_job(&r).id, |j, _| {
            j.files = vec![file("x")];
            j.children.push(Child { file_key: "x".into(), download_id: "dl_1".into(), transfer_instance: None });
        });
        r.host.children.lock().insert("dl_1".into(), ChildState::NeedsLink);
        r.host.blocked.store(true, Ordering::SeqCst);
        let before = r.net.log.lock().len();
        r.jobs.tick(3_100_000).await;
        assert_eq!(r.net.log.lock().len(), before, "{:?}", r.net.log.lock());
    }

    // The rule came back between the link and its use, or the file server can't be reached: one link a minute.
    #[tokio::test]
    async fn a_link_that_cannot_be_used_is_not_asked_for_again_at_once() {
        for code in [ErrorCode::Blocked, ErrorCode::Network] {
            let (r, _) = torbox_job_waiting_for_a_fresh_link("unused-link");
            r.net.on("torbox.requestdl", TB_LINK);
            *r.host.refresh_error.lock() = Some(code);
            for i in 0..12 {
                r.jobs.tick(2_000_000 + i * 5_000).await;
                assert_eq!(only_job(&r).phase, Phase::Ready);
            }
            assert_eq!(r.net.count("torbox.requestdl"), 1);
            r.jobs.tick(2_061_000).await;
            assert_eq!(r.net.count("torbox.requestdl"), 2);
            assert_eq!(only_job(&r).link_refusals, 0);
        }
    }

    #[tokio::test]
    async fn premiumize_revalidating_same_key_drops_previous_session_plan() {
        let r = rig("pm-new-session");
        let svc = Service::Premiumize;
        r.jobs.set_token(svc, KEY);
        r.jobs.note_plan(svc, KEY, Plan::Free);
        r.jobs.set_token(svc, KEY);
        assert_eq!(r.jobs.plan_of(svc), None);
    }

    #[tokio::test]
    async fn premiumize_revalidation_resumes_a_refused_key_but_restore_does_not() {
        let r = rig("pm-revalidated");
        let svc = Service::Premiumize;
        r.jobs.set_token(svc, KEY);
        let old = r.tokens.get(svc).unwrap();
        r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        let refuse = || r.jobs.on_error("", DebridError::new(svc, DebridCode::SignIn, None, None), 0, Some(&old));
        refuse();
        r.jobs.set_token(svc, KEY);
        assert!(!r.tokens.has(svc));
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        r.jobs.commit_account(svc, KEY, "101", Plan::Unknown, || true).unwrap();
        refuse();
        assert!(r.tokens.has(svc));
        assert!(r.jobs.bad_services().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Checking);
    }

    #[tokio::test]
    async fn premiumize_same_key_reconnect_ignores_late_refusal() {
        let r = rig("pm-same-refusal");
        let svc = Service::Premiumize;
        r.jobs.set_token(svc, KEY);
        let old = r.tokens.get(svc).unwrap();
        r.jobs.set_token(svc, "");
        r.jobs.set_token(svc, KEY);
        r.jobs.add(MAGNET, svc, AddOptions::default(), 100).unwrap();
        r.jobs.on_error("", DebridError::new(svc, DebridCode::SignIn, None, None), 0, Some(&old));
        assert!(r.tokens.has(svc));
        assert!(r.jobs.bad_services().is_empty());
        assert_eq!(only_job(&r).phase, Phase::Checking);
        let current = r.tokens.get(svc).unwrap();
        r.jobs.on_error("", DebridError::new(svc, DebridCode::SignIn, None, None), 0, Some(&current));
        assert!(!r.tokens.has(svc));
    }

    #[tokio::test]
    async fn premiumize_same_key_reconnect_ignores_late_identity_and_plan() {
        let r = rig("pm-same-account");
        let svc = Service::Premiumize;
        r.jobs.set_token(svc, KEY);
        let old = r.tokens.get(svc).unwrap();
        let jobs = r.jobs.clone();
        r.net.during.lock().insert("premiumize.account", Box::new(move || {
            jobs.set_token(svc, "");
            jobs.set_token(svc, KEY);
            jobs.note_plan(svc, KEY, Plan::Paid);
            jobs.note_account(svc, "202");
        }));
        r.net.on("premiumize.account", PM_A);
        r.jobs.refresh_plan(svc, &old).await;
        r.jobs.note_account_for(svc, &old, "101");
        assert_eq!(r.jobs.plan_of(svc), Some(Plan::Paid));
        assert_eq!(r.jobs.account(svc).unwrap().id, "202");
    }

    // M7: an answer for a key that was replaced since says nothing about the new key.
    #[tokio::test]
    async fn a_late_bad_token_for_an_old_key_is_ignored() {
        let r = rig("m7");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let old = r.tokens.get(Service::TorBox).unwrap();
        r.jobs.set_token(Service::TorBox, "the-new-fixture-key");
        r.jobs.on_error(&id, DebridError::new(Service::TorBox, DebridCode::SignIn, None, None), 0, Some(&old));
        assert!(r.tokens.has(Service::TorBox));
        assert_eq!(only_job(&r).phase, Phase::Checking);
    }

    #[tokio::test]
    async fn disconnect_discards_in_flight_key_refusals() {
        let r = rig("late_disconnect");
        r.jobs.set_token(Service::TorBox, KEY);
        let old = r.tokens.get(Service::TorBox).unwrap();
        r.jobs.set_token(Service::TorBox, "");
        r.jobs.on_error("", DebridError::new(Service::TorBox, DebridCode::SignIn, None, None), 0, Some(&old));
        assert!(!r.tokens.is_current(Service::TorBox, &old));
        assert!(!r.tokens.was_refused(Service::TorBox, KEY));
        assert!(!r.tokens.has(Service::TorBox));
    }

    #[test]
    fn initial_picks_cannot_share_a_provider_key() {
        let mut j = Job::new("dj_1".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        j.only_files = Some(vec!["A/clip.mkv".into(), "B/clip.mkv".into()]);
        let clip = ServiceFile { id: "7".into(), path: "clip.mkv".into(), size: 10 };
        assert!(DebridJobs::set_files(&mut j, vec![clip], "Show", 10));
        assert!(j.needs_choice(), "two distinct picks resolved to {:?}", j.chosen);
        assert!(j.wanted_files().is_empty());
        assert_eq!(keys_for_picks(&j.files, &["clip.mkv".into(), "A/clip.mkv".into()]), None);
    }

    #[test]
    fn resend_keeps_batch_root_after_restart_and_shorter_listing() {
        let r = rig("resend-layout");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let picks = ["A/one.mkv", "A/two.mkv"];
        set_downloading(&r, &id, &[picks[0], picks[1], "B/extra.mkv"], &[(picks[0], "dl_9")]);
        r.jobs.with(&id, |j, _| {
            j.name = "Show".into();
            j.still_on_service = true;
            j.service_id = Some("older-copy".into());
            j.chosen = Some(picks.iter().map(|p| p.to_string()).collect());
            j.phase = Phase::Failed;
            j.error = Some(JobError { code: "DEBRID_GONE".into(), message: "m".into(), http_status: None, service_code: None });
        });
        let before = child_folder(&only_job(&r), picks[0]);
        assert!(before.ends_with("Show/A"));
        r.jobs.resend(&id).unwrap();
        let r = rig_in(r.dir, Settings::default());
        let mut j = only_job(&r);
        assert_eq!(j.children[0].download_id, "dl_9");
        assert_eq!(j.retained_copies[0].service_id.as_deref(), Some("older-copy"));
        assert_eq!(j.retained_copies[0].account_id.as_deref(), Some("owner"));
        assert_eq!(j.chosen.as_ref().unwrap(), &picks.iter().map(|p| p.to_string()).collect::<Vec<_>>());
        assert!(j.files.is_empty());
        let files = picks.iter().enumerate().map(|(i, p)| ServiceFile {
            id: i.to_string(), path: p.to_string(), size: 10,
        }).collect();
        assert!(DebridJobs::set_files(&mut j, files, "Replacement", 20));
        assert_eq!(child_folder(&j, picks[1]), before);
    }

    // M9: "Send again" keeps the files that were already coming down.
    #[tokio::test]
    async fn resend_keeps_the_children() {
        let r = rig("m9");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Failed;
            j.error = Some(JobError { code: "DEBRID_GONE".into(), message: "m".into(), http_status: None, service_code: None });
        });
        r.jobs.resend(&id).unwrap();
        let j = only_job(&r);
        assert_eq!(j.children.len(), 1);
        assert_eq!(j.phase, Phase::Checking);
    }

    // GetLink after a kill: a download the job never wrote down is adopted at load, not started twice.
    #[tokio::test]
    async fn a_download_the_job_never_saved_is_adopted_at_load() {
        let r = rig("adopt");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[]);
        r.jobs.with(&id, |j, _| j.phase = Phase::Ready);
        let (net, host) = (Arc::new(Fake::default()), Arc::new(FakeHost::default()));
        host.orphans.lock().push((id.clone(), "dl_7".into(), "a.mkv".into()));
        host.children.lock().insert("dl_7".into(), ChildState::NeedsLink);
        let tokens: &'static Tokens = Box::leak(Box::new(Tokens::default()));
        let jobs = DebridJobs::load(&r.dir, &r.dir.join("dl"), host.clone(), Arc::new(Client::new(net)), tokens, Settings::default(), 100);
        let j = jobs.get(&id).unwrap();
        assert_eq!(j.children, vec![Child { file_key: "a.mkv".into(), download_id: "dl_7".into(), transfer_instance: None }]);
        assert!(host.started.lock().is_empty());
    }

    // L2: a key for another account ends the jobs sent with the first one.
    #[tokio::test]
    async fn a_different_account_ends_the_jobs_of_the_first() {
        let r = rig("l2");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.note_account(Service::TorBox, "user-1");
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        assert_eq!(only_job(&r).account_id.as_deref(), Some("user-1"));
        r.jobs.note_account(Service::TorBox, "user-1");
        assert_eq!(only_job(&r).phase, Phase::Checking);
        r.jobs.note_account(Service::TorBox, "user-2");
        let j = only_job(&r);
        assert_eq!((j.id.as_str(), j.phase), (id.as_str(), Phase::Failed));
        assert_eq!(j.error.unwrap().code, "DEBRID_OTHER_ACCOUNT");
    }

    // L4: an ended job stays a week from when it ended.
    #[tokio::test]
    async fn an_ended_job_is_pruned_a_week_after_it_ended() {
        let r = rig("l4");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Done;
            j.finished_at = 20 * 86_400;
        });
        r.jobs.prune(20 * 86_400 + 86_400);
        assert_eq!(r.jobs.snapshots(1).len(), 1);
        r.jobs.prune(28 * 86_400);
        assert!(r.jobs.snapshots(1).is_empty());
    }

    // L3: a job entry this version can't read is written back, not dropped.
    #[tokio::test]
    async fn an_unreadable_entry_survives_a_save() {
        let d = tmp("l3");
        std::fs::write(store::path_in(&d), r#"{"version":1,"jobs":[{"id":"dj_new","service":"somewhere-else","sent":true}]}"#).unwrap();
        let r = rig_in(d, Settings::default());
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        assert!(std::fs::read_to_string(store::path_in(&r.dir)).unwrap().contains("dj_new"));
    }

    // Android drops the folder receipts no job can use any more. It needs every job's folder for that, and has to know
    // when an entry of a newer version may hold one it can't see.
    #[tokio::test]
    async fn the_snapshot_says_where_each_job_saves_and_what_could_not_be_read() {
        let d = tmp("folder-view");
        std::fs::write(store::path_in(&d), r#"{"version":1,"jobs":[{"id":"dj_new","service":"somewhere-else"}]}"#).unwrap();
        let r = rig_in(d, Settings::default());
        r.jobs.set_token(Service::TorBox, KEY);
        let opts = AddOptions { folder: Some("/stage/.debrid/receipt".into()), ..AddOptions::default() };
        r.jobs.add(MAGNET, Service::TorBox, opts, 100).unwrap();
        assert_eq!(r.jobs.snapshots(1)[0]["folder"], "/stage/.debrid/receipt");
        assert_eq!(r.jobs.unread(), 1);
        assert_eq!(rig("folder-view-clean").jobs.unread(), 0);
    }

    fn file(path: &str) -> JobFile {
        JobFile { key: path.into(), path: path.into(), size: 1, service_id: "0".into() }
    }

    #[test]
    fn picks_map_to_the_service_keys_by_path() {
        let files = [file("movie/a.mkv"), file("movie/b.srt"), file("movie/extras/a.mkv")];
        let picks = |p: &[&str]| keys_for_picks(&files, &p.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(picks(&["movie/b.srt", "movie/a.mkv"]).unwrap(), ["movie/b.srt", "movie/a.mkv"]);
        // The other list had no folder in front: one file ends with it, so that is the one.
        assert_eq!(picks(&["b.srt"]).unwrap(), ["movie/b.srt"]);
        // Two files end with it: no guess.
        assert_eq!(picks(&["a.mkv"]), None);
        // An exact path wins over a longer one that merely ends with it.
        assert_eq!(picks(&["movie/a.mkv"]).unwrap(), ["movie/a.mkv"]);
        assert_eq!(picks(&["nothing.txt"]), None);
    }

    // One pick that fits two files, or none, sends the whole choice back to the user: never a silent subset.
    #[test]
    fn one_unclear_pick_drops_the_whole_choice() {
        let files = [file("movie/a.mkv"), file("movie/b.srt"), file("movie/extras/a.mkv")];
        let picks = |p: &[&str]| keys_for_picks(&files, &p.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(picks(&["b.srt", "a.mkv"]), None);
        assert_eq!(picks(&["movie/b.srt", "gone.nfo"]), None);
        assert_eq!(picks(&[]), None);

        let mut j = Job::new("dj_1".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        j.only_files = Some(vec!["b.srt".into(), "a.mkv".into()]);
        let sf = |p: &str| ServiceFile { id: "0".into(), path: p.into(), size: 1 };
        DebridJobs::set_files(&mut j, vec![sf("movie/a.mkv"), sf("movie/b.srt"), sf("movie/extras/a.mkv")], "movie", 3);
        assert_eq!(j.chosen, None);
        assert!(j.needs_choice(), "the job stops at Choose files");
        j.only_files = Some(vec!["b.srt".into()]);
        DebridJobs::set_files(&mut j, vec![sf("movie/a.mkv"), sf("movie/b.srt"), sf("movie/extras/a.mkv")], "movie", 3);
        assert_eq!(j.chosen, Some(vec!["movie/b.srt".to_string()]));
    }

    // Ticking every file on the add screen is a choice: it sends every path, and the job goes on without asking again.
    // A job added with no pick at all still waits at Choose files.
    #[test]
    fn an_all_files_pick_is_a_choice() {
        let sf = |p: &str| ServiceFile { id: "0".into(), path: p.into(), size: 1 };
        let list = || vec![sf("movie/a.mkv"), sf("movie/b.srt")];
        let mut asked = Job::new("dj_1".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        DebridJobs::set_files(&mut asked, list(), "movie", 2);
        assert!(asked.needs_choice(), "no pick: the job asks");

        let mut all = Job::new("dj_2".into(), Service::TorBox, MAGNET.into(), HASH.into(), 100);
        all.only_files = Some(vec!["movie/a.mkv".into(), "movie/b.srt".into()]);
        DebridJobs::set_files(&mut all, list(), "movie", 2);
        assert_eq!(all.chosen, Some(vec!["movie/a.mkv".to_string(), "movie/b.srt".to_string()]));
        assert!(!all.needs_choice(), "every file picked: no second question");
    }

    // A job that is forgotten unties its downloads at once; one forgotten by a run that died before that is untied at
    // the next start.
    #[tokio::test]
    async fn forgetting_a_job_unties_its_downloads() {
        let d = tmp("forget_children");
        let r = rig_in(d.clone(), Settings::default());
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.host.owners.lock().insert("dl_1".into(), id.clone());
        r.host.owners.lock().insert("dl_9".into(), "dj_other".into());
        r.jobs.with(&id, |j, _| j.phase = Phase::Done);
        r.jobs.forget(&id).unwrap();
        assert!(!r.host.owners.lock().contains_key("dl_1"));

        // At load: "dj_other" is not in the store, so its download is untied too.
        let host = Arc::new(FakeHost::default());
        host.owners.lock().insert("dl_9".into(), "dj_other".into());
        let tokens: &'static Tokens = Box::leak(Box::new(Tokens::default()));
        let net = Arc::new(Fake::default());
        let _jobs = DebridJobs::load(&d, &d.join("dl"), host.clone(), Arc::new(Client::new(net)), tokens, Settings::default(), 100);
        assert!(host.owners.lock().is_empty());
    }

    // The torrent engine's add takes the engine's locks, and the engine's snapshot reads the jobs: the add must run
    // with the job store unlocked, or the two deadlock. A snapshot taken from inside the add proves it.
    #[tokio::test]
    async fn handing_to_the_torrent_engine_holds_no_job_lock() {
        let r = rig("hand_unlocked");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Ask);
        let jobs = Arc::downgrade(&r.jobs);
        *r.host.on_add_torrent.lock() = Some(Box::new(move || {
            let j = jobs.upgrade().unwrap();
            assert!(j.inner.try_lock().is_some(), "add_torrent ran with the job store locked");
            let _ = j.snapshots(1);
            let _ = j.account_states();
        }));
        r.jobs.hand_to_torrent(&id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Cancelling);
    }

    #[tokio::test]
    async fn a_hand_over_waits_for_the_current_poll_to_release_the_job() {
        let r = rig("hand_poll");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Cloud);
        assert!(r.jobs.busy.lock().insert(id.clone()));
        let err = r.jobs.hand_to_torrent(&id).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidState);
        assert_eq!(err.message, "Try again when the transfer stops");
        assert_eq!(only_job(&r).phase, Phase::Cloud);
        assert!(r.jobs.busy.lock().remove(&id));
        r.jobs.hand_to_torrent(&id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Cancelling);
    }

    // The job moved on while the torrent engine added the torrent: the job is cancelled, so the files never come down
    // twice.
    #[tokio::test]
    async fn a_job_that_moved_on_during_the_hand_over_is_cancelled() {
        let r = rig("hand_moved");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Cloud);
        let jobs = Arc::downgrade(&r.jobs);
        let jid = id.clone();
        *r.host.on_add_torrent.lock() = Some(Box::new(move || {
            jobs.upgrade().unwrap().with(&jid, |j, _| j.phase = Phase::Ready);
        }));
        r.jobs.hand_to_torrent(&id).unwrap();
        assert_eq!(only_job(&r).phase, Phase::Cancelling);
    }

    #[tokio::test]
    async fn forget_removes_only_a_job_that_is_over_and_magnet_reads_the_source() {
        let r = rig("forget");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        assert_eq!(r.jobs.magnet(&id).unwrap(), MAGNET);
        assert_eq!(r.jobs.forget(&id).unwrap_err().code, ErrorCode::InvalidState);
        r.jobs.with(&id, |j, _| j.phase = Phase::Done);
        r.jobs.forget(&id).unwrap();
        assert!(r.jobs.snapshots(1).is_empty());
        assert_eq!(r.jobs.forget(&id).unwrap_err().code, ErrorCode::NotFound);
    }

    #[test]
    fn folder_names_are_made_safe() {
        assert_eq!(safe_segments("a:b/c?d.mkv"), ["a_b", "c_d.mkv"]);
        assert_eq!(safe_segments("../x/./y"), ["x", "y"]);
        assert!(clean_segment(&"é".repeat(200)).len() <= 255);
        assert_eq!(clean_segment("..."), "_");
    }

    // NoDoubleDownload at the entry: the torrent engine refuses a hash a debrid job holds, and the other way round.
    #[tokio::test]
    async fn add_torrent_is_refused_while_a_debrid_job_holds_the_hash() {
        let r = rig("no-double-1");
        r.jobs.set_token(Service::TorBox, KEY);
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        let e = crate::debrid::host::refuse_if_debrid_owns(&r.jobs, MAGNET).unwrap_err();
        assert_eq!(e.code, ErrorCode::Duplicate);
        // A different torrent is not affected.
        let other = "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        assert!(crate::debrid::host::refuse_if_debrid_owns(&r.jobs, other).is_ok());
    }

    #[tokio::test]
    async fn add_torrent_is_allowed_once_the_debrid_job_is_over() {
        let r = rig("no-double-2");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.jobs.with(&id, |j, _| j.phase = Phase::Cancelled);
        assert!(only_job(&r).phase.is_over());
        assert!(crate::debrid::host::refuse_if_debrid_owns(&r.jobs, MAGNET).is_ok());
    }

    #[test]
    fn debrid_add_is_refused_when_maglev_already_has_the_torrent() {
        let known = "0123456789abcdef0123456789abcdef01234567";
        let e = crate::debrid::host::refuse_if_in_maglev(MAGNET, |id| id == known).unwrap_err();
        assert_eq!(e.code, ErrorCode::Duplicate);
        assert_eq!(e.message, "This torrent is already in Maglev.");
        assert!(crate::debrid::host::refuse_if_in_maglev(MAGNET, |_| false).is_ok());
    }

    // The hand-off goes through the unchecked add, so the hash the job still holds does not refuse it.
    #[tokio::test]
    async fn hand_off_is_not_refused_by_the_job_that_holds_the_hash() {
        let r = rig("no-double-3");
        r.jobs.set_token(Service::AllDebrid, KEY);
        r.jobs.note_account(Service::AllDebrid, "owner");
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        r.net.on("alldebrid.magnet_delete", AD_OK);
        ticks(&r, 4).await;
        assert!(r.jobs.has_hash("0123456789abcdef0123456789abcdef01234567"));
        assert!(r.jobs.hand_to_torrent(&only_job(&r).id).is_ok());
    }

    // A link that dies three times in a row, even right after each fresh one, stops the job.
    #[tokio::test]
    async fn three_dead_links_in_a_row_stop_the_job() {
        let r = rig("dead-three");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["a.mkv"], &[("a.mkv", "dl_9")]);
        for _ in 0..3 {
            r.net.on("torbox.requestdl", TB_LINK);
        }
        for round in 1..=3 {
            r.host.children.lock().insert("dl_9".into(), ChildState::LinkDead);
            ticks(&r, 3).await;
            if round < 3 {
                assert_eq!(only_job(&r).phase, Phase::Downloading, "round {round}");
                assert_eq!(only_job(&r).link_refusals, round, "round {round}");
            }
        }
        let j = only_job(&r);
        assert_eq!(j.phase, Phase::Failed);
        assert_eq!(r.host.expired.lock().len(), 2);
        assert!(r.host.removed.lock().is_empty());
    }

    // ---- an update from a version that saved no proof of the account --------------------------------------------

    // Kotlin asks the service about such a key once. Meanwhile there is no key here, which must not read as signed out.
    #[tokio::test]
    async fn a_saved_key_being_checked_holds_its_jobs() {
        for phase in [Phase::Checking, Phase::Adding, Phase::Ask, Phase::Limit, Phase::Cloud, Phase::Ready, Phase::Cancelling, Phase::Cleaning] {
            let old = saved_restore_job("held-key", Some("u1"), phase);
            let r = rig_in(old.dir, Settings::default());
            r.jobs.hold_account(Service::TorBox, true);
            for t in [1_000_000, 1_000_000 + 3_600_000] {
                r.jobs.tick(t).await;
            }
            let job = only_job(&r);
            assert_eq!(job.phase, phase);
            assert!(job.error.is_none(), "{phase:?}");
            assert!(r.net.log.lock().is_empty(), "{phase:?}");
            assert_eq!(r.jobs.account_states()[0]["state"], "checking", "{phase:?}");
            // The check's answer installs the account the service named, and the job goes on.
            r.jobs.commit_account(Service::TorBox, KEY, "u1", Plan::Paid, || true).unwrap();
            assert_eq!(r.jobs.account_states()[0]["state"], "ok", "{phase:?}");
            assert!(!matches!(only_job(&r).phase, Phase::SignIn | Phase::Failed), "{phase:?}");
        }
    }

    // With the phone offline the check can take hours. A row with nothing to take off the service goes at once, and one
    // with a copy there says what it waits for.
    #[tokio::test]
    async fn a_removal_waits_for_the_check_only_when_there_is_a_copy_to_remove() {
        for (has_copy, phase, waits) in [(false, Phase::Cancelled, false), (true, Phase::Cancelling, true)] {
            let old = saved_restore_job("held-remove", Some("u1"), Phase::Adding);
            old.jobs.with("persisted-job", |j, _| if !has_copy { j.retire_copy() });
            let r = rig_in(old.dir, Settings::default());
            r.jobs.hold_account(Service::TorBox, true);
            assert_eq!(r.jobs.snapshots(1_000_000)[0]["waiting_for_answer"], false);
            r.jobs.cancel("persisted-job").unwrap();
            r.jobs.tick(1_000_000).await;
            assert_eq!(only_job(&r).phase, phase);
            assert_eq!(r.jobs.snapshots(1_000_000)[0]["waiting_for_answer"], waits);
            assert_eq!(r.jobs.snapshots(1_000_000)[0]["still_on_service"], false);
            assert!(r.net.log.lock().is_empty());
        }
    }

    #[tokio::test]
    async fn a_hold_ends_with_a_refusal_a_disconnect_or_a_sign_in() {
        // The service refused the key: now the job asks for the sign-in.
        let old = saved_restore_job("held-refused", Some("u1"), Phase::Cloud);
        let r = rig_in(old.dir, Settings::default());
        r.jobs.hold_account(Service::TorBox, true);
        r.jobs.tick(1_000_000).await;
        r.jobs.tick(1_100_000).await;
        assert_eq!(only_job(&r).phase, Phase::Cloud);
        r.jobs.hold_account(Service::TorBox, false);
        r.jobs.tick(1_200_000).await;
        assert_eq!(only_job(&r).phase, Phase::SignIn);
        // Disconnect.
        let old = saved_restore_job("held-disconnect", Some("u1"), Phase::Cloud);
        let r = rig_in(old.dir, Settings::default());
        r.jobs.hold_account(Service::TorBox, true);
        assert_eq!(r.jobs.account_states()[0]["state"], "checking");
        r.jobs.forget_account(Service::TorBox);
        assert_eq!(only_job(&r).phase, Phase::Cancelled);
        assert_eq!(r.jobs.account_states()[0]["state"], "disconnected");
        // A sign-in with another account is not undone by a hold left behind.
        let old = saved_restore_job("held-sign-in", Some("u1"), Phase::Cloud);
        let r = rig_in(old.dir, Settings::default());
        r.jobs.hold_account(Service::TorBox, true);
        r.jobs.commit_account(Service::TorBox, KEY, "u2", Plan::Paid, || true).unwrap();
        r.jobs.hold_account(Service::TorBox, true);
        assert_eq!(r.jobs.account_states()[0]["state"], "ok");
    }

    #[test]
    fn a_tap_while_the_account_is_checked_does_not_say_signed_out() {
        let old = saved_restore_job("held-tap", Some("u1"), Phase::Ask);
        let r = rig_in(old.dir, Settings::default());
        let id = only_job(&r).id;
        r.jobs.hold_account(Service::TorBox, true);
        let other = "magnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef";
        for e in [r.jobs.approve(&id).unwrap_err(), r.jobs.add(other, Service::TorBox, AddOptions::default(), 100).unwrap_err()] {
            assert_eq!(e.code, ErrorCode::InvalidState);
            assert!(e.message.contains("checking your TorBox account"), "{}", e.message);
        }
        assert_eq!(only_job(&r).phase, Phase::Ask);
    }

    // Released versions often saved a job with no account. Nothing shows it was sent with another one.
    #[tokio::test]
    async fn a_job_saved_with_no_account_says_so_and_can_be_sent_again() {
        for owner in [None, Some("")] {
            let old = saved_restore_job("no-owner", owner, Phase::Cloud);
            let r = rig_in(old.dir, Settings::default());
            r.jobs.commit_account(Service::TorBox, KEY, "u1", Plan::Paid, || true).unwrap();
            let job = only_job(&r);
            assert_eq!(job.phase, Phase::Failed);
            let e = job.error.clone().unwrap();
            assert_eq!(e.code, "DEBRID_ACCOUNT_UNKNOWN");
            assert!(!e.message.contains("another"), "{}", e.message);
            assert!(job.still_on_service);
            assert!(r.net.log.lock().is_empty(), "the old copy was used without knowing whose it is");
            r.jobs.resend(&job.id).unwrap();
            let again = only_job(&r);
            assert_eq!((again.phase, again.account_id.as_deref()), (Phase::Checking, Some("u1")));
            assert_eq!(again.retained_copies.len(), 1);
        }
    }

    // ---- the minute after a create -------------------------------------------------------------------------------

    #[tokio::test]
    async fn a_restart_or_a_new_session_keeps_the_minute_after_a_create() {
        for (svc, submit, lookup) in [
            (Service::TorBox, "torbox.createtorrent", "torbox.mylist"),
            (Service::AllDebrid, "alldebrid.magnet_upload", "alldebrid.magnet_status"),
            (Service::Offcloud, "offcloud.cloud", "offcloud.history"),
            (Service::RealDebrid, "realdebrid.add_magnet", "realdebrid.torrents"),
        ] {
            for case in ["restart", "session"] {
                let r = rig("lost-add-restart");
                r.jobs.restore_account(svc, KEY, "owner").unwrap();
                let tok = r.jobs.token(svc).unwrap();
                let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
                r.jobs.with(&id, |j, _| { j.phase = Phase::Adding; j.looked_up = true; });
                assert!(r.jobs.begin_add(&id, &tok, 1_060_000).is_some());
                let r = if case == "restart" {
                    // Android closed Maglev with the create on its way.
                    let cold = rig_in(r.dir, Settings::default());
                    cold.jobs.restore_account(svc, KEY, "owner").unwrap();
                    cold
                } else {
                    r.jobs.on_error("", DebridError::new(svc, DebridCode::SignIn, None, None), 1_000_000, Some(&tok));
                    assert_eq!(only_job(&r).phase, Phase::SignIn);
                    r.jobs.commit_account(svc, "new-key", "owner", Plan::Paid, || true).unwrap();
                    r
                };
                r.net.on("alldebrid.magnet_status", AD_EMPTY);
                r.net.on("offcloud.history", "[]");
                assert_eq!(only_job(&r).phase, Phase::Adding);
                r.jobs.tick(1_030_000).await;
                assert_eq!(r.net.count(lookup), 0, "{svc:?} {case} looked before the request could settle");
                assert!(only_job(&r).sent);
                r.jobs.tick(1_070_000).await;
                assert_eq!(r.net.count(lookup), 1, "{svc:?} {case}");
                assert_eq!(r.net.count(submit), 0, "{svc:?} {case}");
            }
        }
    }

    #[tokio::test]
    async fn adding_the_torrent_again_waits_for_the_create_the_same_account_lost() {
        for (owner, looks) in [("owner", 0), ("someone-else", 1)] {
            let svc = Service::AllDebrid;
            let r = rig("lost-add-again");
            r.jobs.restore_account(svc, KEY, "owner").unwrap();
            let tok = r.jobs.token(svc).unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| j.looked_up = true);
            assert!(r.jobs.begin_add(&id, &tok, 1_060_000).is_some());
            r.jobs.forget_account(svc);
            r.jobs.restore_account(svc, "new-key", owner).unwrap();
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("alldebrid.magnet_status", AD_EMPTY);
            r.jobs.tick(1_030_000).await;
            assert_eq!(r.net.count("alldebrid.magnet_status"), looks, "{owner}");
        }
    }

    // Removing the row does not end the minute: the service may still be making the copy of the create that was lost.
    #[tokio::test]
    async fn a_removed_row_keeps_the_minute_of_its_lost_create() {
        for (owner, restart, looks) in [("owner", false, 0), ("owner", true, 0), ("someone-else", false, 1)] {
            let svc = Service::AllDebrid;
            let mut r = rig("lost-add-dismissed");
            r.jobs.restore_account(svc, KEY, "owner").unwrap();
            let tok = r.jobs.token(svc).unwrap();
            let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.jobs.with(&id, |j, _| j.looked_up = true);
            assert!(r.jobs.begin_add(&id, &tok, 1_060_000).is_some());
            r.jobs.with(&id, |j, _| j.phase = Phase::Cancelled);
            r.jobs.forget(&id).unwrap();
            assert!(r.jobs.snapshots(1_000_000).is_empty());
            if restart {
                r = rig_in(r.dir, Settings::default());
            }
            r.jobs.restore_account(svc, "new-key", owner).unwrap();
            r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
            r.net.on("alldebrid.magnet_status", AD_EMPTY);
            r.jobs.tick(1_030_000).await;
            assert_eq!(r.net.count("alldebrid.magnet_status"), looks, "{owner} restart {restart}");
        }
    }

    // The record is only good for its minute, and it holds no link, name or key.
    #[tokio::test]
    async fn the_record_of_a_lost_create_goes_after_its_minute() {
        let svc = Service::AllDebrid;
        let r = rig("lost-add-record");
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let tok = r.jobs.token(svc).unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| j.looked_up = true);
        assert!(r.jobs.begin_add(&id, &tok, 1_060_000).is_some());
        r.jobs.with(&id, |j, _| j.phase = Phase::Cancelled);
        r.jobs.forget(&id).unwrap();
        let saved = || serde_json::from_slice::<Value>(&std::fs::read(store::path_in(&r.dir)).unwrap()).unwrap()["lost_adds"].clone();
        assert_eq!(saved(), json!([{ "service": "alldebrid", "account_id": "owner", "infohash": HASH, "until_ms": 1_060_000 }]));
        r.jobs.tick(1_030_000).await;
        assert_eq!(saved().as_array().map(Vec::len), Some(1));
        r.jobs.tick(1_070_000).await;
        assert_eq!(saved().as_array().map(Vec::len), Some(0));
    }

    // A phone clock set back must not turn the minute into days.
    #[tokio::test]
    async fn a_clock_set_back_cannot_stretch_the_minute() {
        let svc = Service::AllDebrid;
        let r = rig("lost-add-clock");
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let tok = r.jobs.token(svc).unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| j.looked_up = true);
        assert!(r.jobs.begin_add(&id, &tok, 900_000_000).is_some());
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.jobs.tick(1_000_000).await;
        assert_eq!(r.net.count("alldebrid.magnet_status"), 0);
        r.jobs.tick(1_070_000).await;
        assert_eq!(r.net.count("alldebrid.magnet_status"), 1);
    }

    #[tokio::test]
    async fn the_row_says_when_a_lost_create_is_checked_and_what_a_cancel_waits_for() {
        let svc = Service::AllDebrid;
        let r = rig("lost-add-row");
        r.jobs.restore_account(svc, KEY, "owner").unwrap();
        let id = r.jobs.add(MAGNET, svc, AddOptions { approved: true, ..Default::default() }, 100).unwrap();
        r.jobs.with(&id, |j, _| j.looked_up = true);
        r.net.on("alldebrid.magnet_status", AD_EMPTY);
        r.net.fail("alldebrid.magnet_upload", DebridError::unreachable(svc));
        // While the create is out there is nothing to wait for yet, and a cancel waits for its answer.
        let seen = Arc::new(Mutex::new(Vec::new()));
        let (jobs, out, job_id) = (r.jobs.clone(), seen.clone(), id.clone());
        r.net.during.lock().insert("alldebrid.magnet_upload", Box::new(move || {
            let row = jobs.snapshots(1_000_000).remove(0);
            out.lock().push((row["add_check_at_ms"].clone(), row["waiting_for_answer"].clone()));
            jobs.with(&job_id, |j, _| j.phase = Phase::Cancelling);
            let row = jobs.snapshots(1_000_000).remove(0);
            out.lock().push((row["add_check_at_ms"].clone(), row["waiting_for_answer"].clone()));
            jobs.with(&job_id, |j, _| j.phase = Phase::Adding);
        }));
        r.jobs.tick(1_000_000).await;
        assert_eq!(*seen.lock(), vec![(Value::Null, json!(false)), (Value::Null, json!(true))]);
        let row = r.jobs.snapshots(1_010_000).remove(0);
        let at = row["add_check_at_ms"].as_i64().expect("the row must say when Maglev checks");
        assert!((1_060_000..1_070_000).contains(&at), "{at}");
        assert_eq!(r.jobs.snapshots(1_100_000)[0]["add_check_at_ms"], Value::Null);
    }

    // The question on the screen depends on whether the torrent already is on the account.
    #[tokio::test]
    async fn the_question_says_whether_the_service_already_has_the_torrent() {
        let r = rig("ask-sent");
        r.jobs.restore_account(Service::AllDebrid, KEY, "owner").unwrap();
        r.jobs.add(MAGNET, Service::AllDebrid, AddOptions::default(), 100).unwrap();
        r.net.on("alldebrid.magnet_status", AD_NO_HASH);
        r.net.on("alldebrid.magnet_status", AD_NO_HASH);
        r.net.on("alldebrid.magnet_upload", AD_UP_NOT_READY);
        ticks(&r, 2).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        assert_eq!(r.jobs.snapshots(1)[0]["on_service"], true);
        let r = rig("ask-not-sent");
        r.jobs.restore_account(Service::TorBox, KEY, "owner").unwrap();
        r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        r.net.on("torbox.checkcached", TB_NOT_FOUND_LIST);
        ticks(&r, 1).await;
        assert_eq!(only_job(&r).phase, Phase::Ask);
        assert_eq!(r.jobs.snapshots(1)[0]["on_service"], false);
    }

    // ---- names that differ only by case --------------------------------------------------------------------------

    #[test]
    fn a_name_that_differs_only_by_case_gets_a_free_name() {
        let paths = ["Show/Clip.mkv", "Show/clip.mkv", "Show/clip (1).mkv"];
        let mut j = job_with("/d", "Show", &paths);
        assert!(distinct_paths(&j));
        assert_eq!(local_name(&j, "Show/Clip.mkv"), "Clip.mkv");
        assert_eq!(local_name(&j, "Show/clip.mkv"), "clip (2).mkv");
        assert_eq!(local_name(&j, "Show/clip (1).mkv"), "clip (1).mkv");
        // The service may list the files in another order after a restart. A file keeps its name.
        j.files.reverse();
        assert_eq!(local_name(&j, "Show/clip.mkv"), "clip (2).mkv");
        // Folders that differ only by case are one folder on the phone.
        let j = job_with("/d", "Show", &["Show/A/x.srt", "Show/a/x.srt"]);
        assert!(distinct_paths(&j));
        assert_eq!(local_name(&j, "Show/a/x.srt"), "x (1).srt");
        // A file still can't share its name with a folder, and the same path twice is not two files.
        assert!(!distinct_paths(&job_with("/d", "Show", &["Show/x", "Show/X/a"])));
        assert!(!distinct_paths(&job_with("/d", "Show", &["Show/x", "Show/x"])));
    }

    #[tokio::test]
    async fn files_that_differ_only_by_case_both_download() {
        let r = rig("case-names");
        r.jobs.set_token(Service::TorBox, KEY);
        let id = r.jobs.add(MAGNET, Service::TorBox, AddOptions::default(), 100).unwrap();
        set_downloading(&r, &id, &["Show/Clip.mkv", "Show/clip.mkv"], &[]);
        r.jobs.with(&id, |j, _| {
            j.phase = Phase::Ready;
            j.chosen = Some(vec!["Show/Clip.mkv".into(), "Show/clip.mkv".into()]);
        });
        r.net.on("torbox.requestdl", TB_LINK);
        r.net.on("torbox.requestdl", TB_LINK);
        ticks(&r, 3).await;
        assert!(only_job(&r).error.is_none());
        assert_eq!(*r.host.names.lock(), ["Clip.mkv", "clip (1).mkv"]);
    }
}
