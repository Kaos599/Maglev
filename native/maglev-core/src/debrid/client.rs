//! One place that runs a service call: it passes the rate limiter, sends through a `Transport`, and parses the answer
//! with the service's own parser (`torbox`, `alldebrid`, `realdebrid`, `offcloud`). Jobs and sign-in sessions use only
//! this. Real-Debrid's short-lived access token is fetched and kept here, in memory, so the rest never sees it.
//!
//! The transport is a trait so the tests can answer from JSON fixtures: no test touches a network or a real account.

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;

use super::errors::{DebridCode, DebridError};
use super::http::{self, HttpReply, Limiter, RequestSpec};
use super::tokens::{Token, Tokens};
use super::{alldebrid, debridlink, offcloud, premiumize, realdebrid, torbox, AccountInfo, Cached, Service, ServiceFile};

pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// How long a call waits for Maglev's own rate limit before giving up. Every window is a minute or less, so this
/// covers a busy burst; past it the call backs off like a busy service.
const MAX_PACE_WAIT_MS: u64 = 30_000;

/// Uncached TorBox creates in an hour after which torrents TorBox already has are not sent again. Half of Maglev's 40
/// (`Limiter::torbox_uncached_adds`), so new torrents always have the other half.
const TORBOX_REASKS_AN_HOUR: usize = 20;

/// How old an account's list may be when the create leaves and still say what was there just before it. Its age counts
/// from when the request for it left: the service may have read it then, however long the reply took. Maglev spaces out
/// its calls too, so a create can wait up to `MAX_PACE_WAIT_MS` after the list, long enough for another app to add the
/// same torrent.
pub(super) const LISTING_FRESH_MS: u64 = 3_000;

/// How much older than the add an Offcloud request must say it is to count as an earlier one. The two times come from
/// two clocks, and a phone's clock may be off by some seconds.
const EARLIER_REQUEST_SECS: i64 = 60;

/// Real-Debrid reads a magnet's file list (`magnet_conversion`) before it can say whether it has the torrent. For a
/// cached torrent that takes a moment, so the add asks again this many times, a second apart, before deciding.
const RD_CONVERT_TRIES: u32 = 10;

/// Polls of a `downloaded` torrent whose links neither match its files nor make one archive, before the job fails.
/// Real-Debrid may still be listing the links.
const RD_MISMATCH_POLLS: u32 = 6;

/// How long the links of a `transfer/directdl` answer may start downloads. The answer lists every file of the torrent, so
/// asking again for each one would read the whole list once per file.
const DIRECT_LINKS_MS: u64 = 10 * 60_000;

/// The most answers, and links of each, that are held at a time. A longer list is asked for again on the way.
const DIRECT_LISTS: usize = 4;
const DIRECT_LINKS: usize = 2_000;

fn wall_secs() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

fn rd_gap() -> Duration {
    Duration::from_millis(if cfg!(test) { 1 } else { 1000 })
}

/// Sends one request. The real one is `http::send`; tests answer from fixtures.
pub trait Transport: Send + Sync {
    fn send<'a>(&'a self, spec: &'a RequestSpec) -> BoxFut<'a, Result<HttpReply, DebridError>>;
}

pub struct ReqwestTransport {
    client: reqwest::Client,
}

impl ReqwestTransport {
    pub fn new() -> Result<Self, String> {
        Ok(ReqwestTransport { client: http::build_client()? })
    }
}

impl Transport for ReqwestTransport {
    fn send<'a>(&'a self, spec: &'a RequestSpec) -> BoxFut<'a, Result<HttpReply, DebridError>> {
        Box::pin(http::send(&self.client, spec))
    }
}

/// What a torrent is as a source: a magnet link, or a .torrent file Maglev copied into the session folder.
pub enum Source {
    Magnet(String),
    File { name: String, bytes: Vec<u8> },
}

/// A copy of the torrent on the account.
#[derive(Debug, Clone, PartialEq)]
pub struct Copy {
    pub id: String,
    pub ready: bool,
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum AddOutcome {
    /// Premiumize explicitly declined this create. No transfer was made.
    Busy(DebridError),
    /// The service returned this copy on submission. On AllDebrid and Offcloud it also means that the account's complete
    /// list, read just before, did not hold the torrent (`made_by_this_add`), which makes the copy Maglev's to remove.
    /// Another app adding the same torrent in that same moment looks the same; that small chance is accepted.
    /// Premiumize gives no such list, so there this result alone cannot authorize deletion.
    Added(Copy),
    /// The service said the torrent was already on the account (TorBox `DUPLICATE_ITEM`, Real-Debrid "torrent already
    /// active", or an AllDebrid or Offcloud torrent that was in the list before the add), or Maglev can't tell because
    /// that list had become old. The copy counts as the user's: it is used and never taken off.
    Existing(Copy),
    /// TorBox, with `add_only_if_cached`: it does not have the torrent, and nothing was added.
    NotCached,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Status {
    Working { progress: Option<f64>, no_peers: bool, name: String, size: u64 },
    /// The service has the files and can hand out a link for each.
    Ready { files: Vec<ServiceFile>, name: String, size: u64, held_back: u32 },
    /// Real-Debrid waits for someone to pick the files. Maglev picks for a copy it added (`select_all`); a copy the user
    /// had is theirs to pick.
    NeedsSelection { name: String, size: u64 },
    /// The account's list still has the transfer, but its file or folder was deleted. An error with `Gone` instead says
    /// that the transfer itself is no longer there.
    FilesGone,
    Failed(DebridCode),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Link {
    /// A direct link. A secret: memory only.
    Url(String),
    /// AllDebrid is preparing it; poll `link_delayed` with this id.
    Delayed(String),
}

/// The links of one torrent that one sign-in read and no download has used yet. Secrets: memory only, and no `Debug`.
struct DirectLinks {
    key: Token,
    magnet: String,
    read_ms: u64,
    files: Vec<premiumize::Content>,
}

pub struct Client {
    transport: Arc<dyn Transport>,
    limiters: Mutex<HashMap<Service, Limiter>>,
    adds: Mutex<Limiter>,
    uncached_adds: Mutex<Limiter>,
    started: Instant,
    /// Real-Debrid access tokens by refresh token, with the time (ms on this client's clock) they stop working. A leaf
    /// lock: never held across a call.
    rd_access: Mutex<HashMap<String, (String, u64)>>,
    /// One token refresh at a time. Held across the refresh call, and nothing else is ever taken while it is held, so
    /// it can't be part of a lock cycle.
    rd_refresh: tokio::sync::Mutex<()>,
    /// Real-Debrid copies whose links did not match their files, with the number of polls that saw it. A leaf lock.
    rd_mismatch: Mutex<HashMap<String, u32>>,
    /// The Offcloud server answered 401 to the header and took the key as `?key=`: this client sends it that way.
    oc_query_key: AtomicBool,
    /// Premiumize links that wait for the first download of their file. A leaf lock.
    direct: Mutex<Vec<DirectLinks>>,
}

/// Whether an AllDebrid or Offcloud add made the copy whose ID it returned. Neither service says. Its complete list from
/// just before (asked for at `listed_ms`) must not hold the torrent, and the create must have left (`left_ms`) while that
/// list was fresh.
fn made_by_this_add(was_listed: bool, listed_ms: u64, left_ms: u64) -> bool {
    !was_listed && left_ms.saturating_sub(listed_ms) <= LISTING_FRESH_MS
}

impl Client {
    pub fn new(transport: Arc<dyn Transport>) -> Client {
        let mut m = HashMap::new();
        m.insert(Service::DebridLink, Limiter::new(&[(1, 1_000)]));
        m.insert(Service::TorBox, Limiter::torbox_calls());
        m.insert(Service::AllDebrid, Limiter::alldebrid_calls());
        m.insert(Service::RealDebrid, Limiter::realdebrid_calls());
        m.insert(Service::Offcloud, Limiter::offcloud_calls());
        m.insert(Service::Premiumize, Limiter::premiumize_calls());
        Client {
            transport,
            limiters: Mutex::new(m),
            adds: Mutex::new(Limiter::torbox_adds()),
            uncached_adds: Mutex::new(Limiter::torbox_uncached_adds()),
            started: Instant::now(),
            rd_access: Mutex::new(HashMap::new()),
            rd_refresh: tokio::sync::Mutex::new(()),
            rd_mismatch: Mutex::new(HashMap::new()),
            oc_query_key: AtomicBool::new(false),
            direct: Mutex::new(Vec::new()),
        }
    }

    #[cfg(test)]
    pub(super) fn delay_next_call(&self, svc: Service) {
        let mut limiter = Limiter::new(&[(1, 150)]);
        limiter.acquire(self.now_ms()).unwrap();
        self.limiters.lock().insert(svc, limiter);
    }

    #[cfg(test)]
    pub(super) fn delay_next_premiumize_call(&self) {
        let mut limiter = Limiter::new(&[(1, 150)]);
        limiter.acquire(self.now_ms()).unwrap();
        self.limiters.lock().insert(Service::Premiumize, limiter);
    }

    fn now_ms(&self) -> u64 {
        self.started.elapsed().as_millis() as u64
    }

    /// Take a turn for a TorBox create that may start an uncached download, or get the ms to wait for one. That can be
    /// most of an hour, so the caller holds this create only and the other calls to TorBox go on.
    pub fn uncached_add_turn(&self) -> Result<(), u64> {
        self.uncached_adds.lock().acquire(self.now_ms())
    }

    /// The same turn for a torrent TorBox already has. False once `TORBOX_REASKS_AN_HOUR` creates of any kind left in
    /// the last hour: the rest of the hour is for torrents TorBox has not heard of.
    pub fn uncached_reask_turn(&self) -> bool {
        let now = self.now_ms();
        let mut adds = self.uncached_adds.lock();
        adds.used(now) < TORBOX_REASKS_AN_HOUR && adds.acquire(now).is_ok()
    }

    /// One call through the limiter. A full bucket means Maglev itself is going too fast, not that the service is
    /// down, so the call waits for a free slot. Only a wait past `MAX_PACE_WAIT_MS` answers `DEBRID_UNAVAILABLE`,
    /// with the wait as `retry_after`, so the job backs off the same way it does for a 429.
    pub async fn call(&self, spec: &RequestSpec) -> Result<HttpReply, DebridError> {
        self.call_if(spec, || true).await
    }

    /// A key can change while a destructive request is waiting for its rate limit slot.
    async fn call_if(&self, spec: &RequestSpec, current: impl FnOnce() -> bool) -> Result<HttpReply, DebridError> {
        let mut waited = 0u64;
        loop {
            let wait = {
                let now = self.now_ms();
                let mut l = self.limiters.lock();
                let mut r = l.get_mut(&spec.service).map(|l| l.acquire(now)).unwrap_or(Ok(()));
                if r.is_ok() && spec.endpoint == "torbox.createtorrent" {
                    r = self.adds.lock().acquire(now);
                }
                r.err()
            };
            let Some(ms) = wait else { break };
            if waited + ms > MAX_PACE_WAIT_MS {
                let mut e = DebridError::unreachable(spec.service).with_retry_after(Some(Duration::from_millis(ms)));
                e.message = format!("Maglev is spacing out its calls to {}", spec.service.display());
                return Err(e);
            }
            tokio::time::sleep(Duration::from_millis(ms)).await;
            waited += ms;
        }
        if !current() {
            return Err(DebridError::new(spec.service, DebridCode::OtherAccount, None, None));
        }
        self.transport.send(spec).await
    }

    // ---- Real-Debrid access tokens -------------------------------------------------------------------------

    fn rd_cached(&self, refresh_token: &str) -> Option<String> {
        let now = self.now_ms();
        self.rd_access.lock().get(refresh_token).filter(|(_, until)| *until > now + 60_000).map(|(a, _)| a.clone())
    }

    /// The Bearer for a Real-Debrid key: a pasted private token as it is, or an access token for a device-flow sign-in,
    /// fetched with the refresh token when none is held or it is about to run out. Calls that need a refresh at the
    /// same time wait for the first one and use its token, so the service sees one refresh, not one per job.
    async fn rd_bearer(&self, key: &Token, current: &(dyn Fn() -> bool + Sync)) -> Result<String, DebridError> {
        let Some(o) = realdebrid::OAuthKey::decode(key.expose()) else { return Ok(key.expose().to_string()) };
        if let Some(a) = self.rd_cached(&o.refresh_token) {
            return Ok(a);
        }
        let _one = self.rd_refresh.lock().await;
        if let Some(a) = self.rd_cached(&o.refresh_token) {
            return Ok(a);
        }
        let spec = realdebrid::token(&o.client_id, &o.client_secret, &o.refresh_token);
        let t = realdebrid::parse_token(&self.call_if(&spec, current).await?)?;
        if !current() {
            return Err(DebridError::new(Service::RealDebrid, DebridCode::OtherAccount, None, None));
        }
        self.rd_remember(&o.refresh_token, &t.access_token, t.expires_in_sec);
        Ok(t.access_token)
    }

    /// Keep an access token the sign-in just got, so the first account call does not fetch another.
    pub fn rd_remember(&self, refresh_token: &str, access_token: &str, expires_in_sec: u64) {
        let until = self.now_ms() + expires_in_sec.saturating_mul(1000);
        self.rd_access.lock().insert(refresh_token.to_string(), (access_token.to_string(), until));
    }

    /// Drop the access token a call was refused with, unless another call already put a newer one in its place.
    fn rd_drop(&self, refresh_token: &str, access_token: &str) {
        let mut m = self.rd_access.lock();
        if m.get(refresh_token).map(|(a, _)| a == access_token).unwrap_or(false) {
            m.remove(refresh_token);
        }
    }

    /// Forget every Real-Debrid access token: the user signed out, or the service refused the sign-in. A token kept
    /// after that would still reach the account until it runs out.
    pub fn rd_forget(&self) {
        self.rd_forget_except("");
    }

    /// Forget the access tokens of every sign-in but `key` (the stored text now in use), so the one a new sign-in just
    /// got is kept.
    pub fn rd_forget_except(&self, key: &str) {
        let keep = realdebrid::OAuthKey::decode(key).map(|o| o.refresh_token);
        self.rd_access.lock().retain(|refresh, _| Some(refresh) == keep.as_ref());
        self.rd_mismatch.lock().clear();
    }

    #[cfg(test)]
    pub fn rd_tokens_held(&self) -> usize {
        self.rd_access.lock().len()
    }

    // ---- Offcloud's key ------------------------------------------------------------------------------------

    /// One Offcloud call. The key goes as a header; a 401 is tried once more with the old `?key=` form, and if that
    /// works this client keeps using it.
    async fn oc_call(&self, spec: RequestSpec, key: &Token) -> Result<HttpReply, DebridError> {
        self.oc_call_if(spec, key, &|| true).await
    }

    async fn oc_call_if(
        &self, spec: RequestSpec, key: &Token, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<HttpReply, DebridError> {
        if self.oc_query_key.load(Ordering::Relaxed) {
            return self.call_if(&offcloud::with_query_key(spec, key.expose()), current).await;
        }
        let r = self.call_if(&spec, current).await?;
        // A page in the service's place says nothing about the header: the key stays out of the address, and a create
        // is not sent a second time.
        if r.status != 401 || r.is_page() {
            return Ok(r);
        }
        let again = self.call_if(&offcloud::with_query_key(spec, key.expose()), current).await?;
        if again.status != 401 && !again.is_page() {
            self.oc_query_key.store(true, Ordering::Relaxed);
        }
        Ok(again)
    }

    /// The files of a finished Offcloud request, with their direct links. A single file has no folder to explore: its
    /// own link, from the request, is the file. `req` saves a history call when the caller already read it.
    async fn oc_files(&self, key: &Token, id: &str, req: Option<offcloud::Request>) -> Result<Vec<offcloud::OcFile>, DebridError> {
        let explored = self.oc_call(offcloud::explore(key.expose(), id), key).await.and_then(|x| offcloud::parse_explore(&x, id));
        match explored {
            Ok(f) if !f.is_empty() => Ok(f),
            // An unreadable listing cannot establish that this was a single file.
            Ok(_) | Err(DebridError { code: DebridCode::Gone | DebridCode::Failed, .. }) => {
                let r = match req {
                    Some(r) => r,
                    None => {
                        let reply = self.oc_call(offcloud::history(key.expose()), key).await?;
                        offcloud::history_match(&reply, |r| r.id == id)?.ok_or_else(|| DebridError::new(Service::Offcloud, DebridCode::Gone, None, None))?
                    }
                };
                offcloud::single_file(&r).map(|f| vec![f]).ok_or_else(|| DebridError::unreadable(Service::Offcloud, None))
            }
            Err(e) => Err(e),
        }
    }

    /// The files of a finished Premiumize transfer: the one file, or every file in its folder, one folder level at a
    /// time. Each id is the service's file id, so a fresh link is one `item/details` call away.
    async fn premiumize_files(&self, key: &Token, t: &premiumize::Transfer) -> Result<Vec<ServiceFile>, DebridError> {
        if let Some(file_id) = &t.file_id {
            let reply = self.call(&premiumize::item_details(key.expose(), file_id)).await?;
            return Ok(vec![premiumize::parse_item(&reply, file_id, None)?.file]);
        }
        let invalid = || DebridError::unreadable(Service::Premiumize, None);
        let folder = t.folder_id.as_ref().ok_or_else(invalid)?;
        let mut visited = std::collections::HashSet::new();
        let mut out = Vec::new();
        let mut stack = vec![(folder.clone(), String::new(), 0u32)];
        while let Some((id, prefix, depth)) = stack.pop() {
            // A finished torrent's tree is shallow; the cap only stops a malformed one from looping.
            if depth > 8 || !visited.insert(id.clone()) {
                return Err(invalid());
            }
            for e in premiumize::parse_folder(&self.call(&premiumize::folder_list(key.expose(), &id)).await?)? {
                let path = if prefix.is_empty() { e.name } else { format!("{prefix}/{}", e.name) };
                if e.is_folder {
                    stack.push((e.id, path, depth + 1));
                } else {
                    out.push(ServiceFile { id: e.id, path, size: e.size });
                }
            }
        }
        if out.is_empty() {
            return Err(invalid());
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    /// Snapshot account IDs before a create. An ID already present is never ours to delete.
    pub async fn premiumize_ids(&self, key: &Token) -> Result<Vec<String>, DebridError> {
        let list = premiumize::parse_transfers(&self.call(&premiumize::transfer_list(key.expose())).await?)?;
        Ok(list.into_iter().map(|t| t.id).collect())
    }

    /// A transfer can point to a pre-existing file or share it with another transfer.
    /// Only the transfer record has a creation receipt. Never delete its file or folder.
    async fn premiumize_remove(
        &self, key: &Token, id: &str, tokens: &Tokens, allow: impl FnOnce() -> bool,
    ) -> Result<(), DebridError> {
        // Recheck both after the list read and any wait for a rate-limit slot.
        let current = || allow() && tokens.is_current(Service::Premiumize, key);
        premiumize::parse_transfers(&self.call(&premiumize::transfer_list(key.expose())).await?)?;
        // Only the response for this transfer can establish that it is already gone.
        let reply = self.call_if(&premiumize::transfer_delete(key.expose(), id), current).await?;
        match premiumize::parse_ok(&reply) {
            Err(e) if e.code == DebridCode::Gone => Ok(()),
            other => other,
        }
    }

    /// Cache hits have no transfer record. Renew links from the same hash-only magnet.
    async fn premiumize_direct(&self, key: &Token, magnet: &str) -> Result<Vec<premiumize::Content>, DebridError> {
        premiumize::parse_directdl(&self.call(&premiumize::directdl(key.expose(), magnet)).await?)
    }

    /// Hold the links of an answer that was asked for at `read_ms`, in place of any older ones for the same torrent.
    fn keep_direct(&self, key: &Token, magnet: &str, read_ms: u64, mut files: Vec<premiumize::Content>) {
        files.truncate(DIRECT_LINKS);
        let mut held = self.direct.lock();
        held.retain(|d| !(d.magnet == magnet && d.key.same_session(key)));
        if files.is_empty() {
            return;
        }
        if held.len() >= DIRECT_LISTS {
            held.remove(0);
        }
        held.push(DirectLinks { key: key.clone(), magnet: magnet.to_string(), read_ms, files });
    }

    /// A held link for the first download of `file`. It is handed out once: a second request means that it stopped
    /// working, and then the service is asked for a new one.
    fn take_direct(&self, key: &Token, magnet: &str, file: &ServiceFile) -> Option<String> {
        let now = self.now_ms();
        let mut held = self.direct.lock();
        held.retain(|d| now.saturating_sub(d.read_ms) < DIRECT_LINKS_MS);
        let list = held.iter_mut().find(|d| d.magnet == magnet && d.key.same_session(key))?;
        let at = list.files.iter().position(|f| f.path == file.path && f.size == file.size)?;
        Some(list.files.swap_remove(at).link)
    }

    /// Forget every held link: the user signed out or in again, or the service refused the key.
    pub fn forget_direct(&self) {
        self.direct.lock().clear();
    }

    /// One Real-Debrid call. An access token the service refuses is dropped and fetched again once: it may have run out
    /// early. A private token that is refused is the user's to fix.
    async fn rd<T>(
        &self,
        key: &Token,
        build: impl Fn(&str) -> RequestSpec,
        parse: impl Fn(&HttpReply) -> Result<T, DebridError>,
    ) -> Result<T, DebridError> {
        self.rd_if(key, build, parse, &|| true).await
    }

    async fn rd_if<T>(
        &self,
        key: &Token,
        build: impl Fn(&str) -> RequestSpec,
        parse: impl Fn(&HttpReply) -> Result<T, DebridError>,
        current: &(dyn Fn() -> bool + Sync),
    ) -> Result<T, DebridError> {
        self.rd_send(key, build, parse, current, current).await
    }

    /// `current` guards the token refreshes. `send` guards the request itself, on the first try and on the retry.
    async fn rd_send<T>(
        &self,
        key: &Token,
        build: impl Fn(&str) -> RequestSpec,
        parse: impl Fn(&HttpReply) -> Result<T, DebridError>,
        current: &(dyn Fn() -> bool + Sync),
        send: &(dyn Fn() -> bool + Sync),
    ) -> Result<T, DebridError> {
        let bearer = self.rd_bearer(key, current).await?;
        match self.call_if(&build(&bearer), send).await.and_then(|r| parse(&r)) {
            Err(e) if e.code == DebridCode::SignIn => match realdebrid::OAuthKey::decode(key.expose()) {
                Some(o) => {
                    self.rd_drop(&o.refresh_token, &bearer);
                    let bearer = self.rd_bearer(key, current).await?;
                    self.call_if(&build(&bearer), send).await.and_then(|r| parse(&r))
                }
                None => Err(e),
            },
            other => other,
        }
    }

    async fn rd_info(&self, key: &Token, id: &str) -> Result<realdebrid::Torrent, DebridError> {
        let t = self.rd(key, |b| realdebrid::info(b, id), realdebrid::parse_info).await?;
        if t.id != id {
            return Err(DebridError::unreadable(Service::RealDebrid, None));
        }
        Ok(t)
    }

    /// Real-Debrid's cache check after an add: pick every file, then read the status. A cached torrent is
    /// `downloaded` at once. Right after the add Real-Debrid is often still reading the magnet (`magnet_conversion`),
    /// which says nothing either way, so the status is read again for a few seconds before deciding. A call that got
    /// no answer is tried again in the same way.
    async fn rd_probe(
        &self, key: &Token, id: &str, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<realdebrid::Torrent, DebridError> {
        let mut tries = 0;
        let t = loop {
            match self.rd_info(key, id).await {
                Ok(t) if t.status == "magnet_conversion" && tries < RD_CONVERT_TRIES => {}
                Ok(t) => break t,
                Err(e) if e.code == DebridCode::Unavailable && e.retry_after.is_none() && tries < RD_CONVERT_TRIES => {}
                Err(e) => return Err(e),
            }
            tries += 1;
            tokio::time::sleep(rd_gap()).await;
        };
        if realdebrid::phase_of(&t.status) != realdebrid::Phase::NeedsSelection {
            return Ok(t);
        }
        self.rd_if(key, |b| realdebrid::select_all(b, id), realdebrid::parse_selected, current).await?;
        self.rd_info(key, id).await
    }

    // ---- sign-in and account ------------------------------------------------------------------------------

    pub async fn account(&self, svc: Service, key: &Token) -> Result<AccountInfo, DebridError> {
        self.account_details(svc, key).await.map(|(info, _)| info)
    }

    /// Read balances and plan from the same response for both key verification and refresh.
    pub async fn account_details(&self, svc: Service, key: &Token) -> Result<(AccountInfo, super::AccountLimits), DebridError> {
        let info = match svc {
            Service::DebridLink => debridlink::parse_account(&self.call(&debridlink::account(key.expose())).await?),
            Service::TorBox => torbox::parse_account(&self.call(&torbox::account(key.expose())).await?),
            Service::AllDebrid => alldebrid::parse_account(&self.call(&alldebrid::account(key.expose())).await?),
            Service::RealDebrid => self.rd(key, realdebrid::account, realdebrid::parse_account).await,
            Service::Offcloud => offcloud::parse_account(&self.oc_call(offcloud::account(key.expose()), key).await?),
            Service::Premiumize => {
                let reply = self.call(&premiumize::account(key.expose())).await?;
                return premiumize::parse_account(&reply, super::jobs::now_ms() / 1000);
            }
        }?;
        Ok((info, Default::default()))
    }

    // ---- looking ------------------------------------------------------------------------------------------

    /// "Do you have it?" TorBox and Premiumize answer without adding anything (Premiumize's cache check takes a
    /// link, so the hash goes as a magnet, and it gives no file list). The others cannot (AllDebrid and Real-Debrid
    /// have no such call any more; Offcloud's is not documented well enough to trust): `Unknown`, and no call is made.
    pub async fn look(&self, svc: Service, key: &Token, hash: &str) -> Result<(Cached, Option<Vec<ServiceFile>>), DebridError> {
        match svc {
            Service::DebridLink => Ok((Cached::Unknown, None)),
            Service::TorBox => torbox::parse_check_cached(&self.call(&torbox::check_cached(key.expose(), hash)).await?, hash),
            Service::Premiumize => {
                let magnet = premiumize::magnet_for_hash(hash);
                let reply = self.call(&premiumize::cache_check(key.expose(), &[&magnet])).await?;
                Ok((premiumize::parse_cache_check(&reply, 0)?, None))
            }
            Service::AllDebrid | Service::RealDebrid | Service::Offcloud => Ok((Cached::Unknown, None)),
        }
    }

    /// Find a copy by hash in the account's list.
    pub async fn find_copy(&self, svc: Service, key: &Token, hash: &str) -> Result<Option<Copy>, DebridError> {
        match svc {
            Service::DebridLink => {
                let rows = debridlink::parse_list(&self.call(&debridlink::list(key.expose())).await?)?;
                Ok(rows.into_iter().find(|t| t.hash.as_deref().is_some_and(|h| h.eq_ignore_ascii_case(hash)))
                    .map(|t| Copy { id: t.id, ready: t.progress >= 100 && !t.files.is_empty(), name: t.name, size: t.files.iter().map(|f| f.size).sum() }))
            }
            Service::TorBox => {
                const PAGE: u32 = 1000;
                let mut offset = 0;
                loop {
                    let reply = self.call(&torbox::my_list_page(key.expose(), offset, PAGE)).await?;
                    let (count, found) = torbox::lookup_page(&reply, hash)?;
                    if let Some(t) = found {
                        return Ok(Some(Copy { id: t.id.to_string(), ready: t.ready, name: t.name, size: t.size }));
                    }
                    if count < PAGE as usize {
                        return Ok(None);
                    }
                    if offset > 20 * PAGE {
                        return Err(DebridError::unreadable(svc, Some(reply.status)));
                    }
                    offset += PAGE;
                }
            }
            Service::AllDebrid => {
                let reply = self.call(&alldebrid::status_all(key.expose())).await?;
                let (_, found) = alldebrid::inventory(&reply, hash)?;
                Ok(found.map(|m| Copy {
                    id: m.id.to_string(),
                    ready: matches!(m.phase, alldebrid::MagnetPhase::Ready),
                    name: m.name,
                    size: m.size,
                }))
            }
            Service::RealDebrid => {
                // The list is newest first, and a copy Maglev looks for was added moments or days ago: three pages of a
                // hundred cover that without walking an account of thousands at every lookup.
                const PAGE: u32 = 100;
                for page in 1..=3 {
                    let (count, found) =
                        self.rd(key, |b| realdebrid::torrents_page(b, page, PAGE), |r| realdebrid::lookup_page(r, hash)).await?;
                    if let Some(t) = found {
                        let ready = realdebrid::phase_of(&t.status) == realdebrid::Phase::Ready;
                        return Ok(Some(Copy { id: t.id, ready, name: t.name, size: t.size }));
                    }
                    if count < PAGE as usize {
                        break;
                    }
                }
                Ok(None)
            }
            Service::Offcloud => {
                let reply = self.oc_call(offcloud::history(key.expose()), key).await?;
                let found = offcloud::history_match(&reply, |r| r.hash().is_some_and(|h| h.eq_ignore_ascii_case(hash)))?;
                Ok(found.map(|r| Copy {
                    id: r.id,
                    ready: offcloud::phase_of(&r.status) == offcloud::Phase::Ready,
                    name: r.name,
                    size: 0,
                }))
            }
            // The transfer list carries no info-hash, so a copy can't be found by hash without adding it first.
            Service::Premiumize => Ok(None),
        }
    }

    // ---- adding -------------------------------------------------------------------------------------------

    /// The copy whose id the job knows, or `None` once the service says that id is gone. A lookup by hash can miss it on
    /// two services: Real-Debrid's list is read three pages deep, and AllDebrid's may lack hashes. The others list
    /// every hash, and answer `None` here.
    pub async fn known_copy(&self, svc: Service, key: &Token, id: &str) -> Result<Option<Copy>, DebridError> {
        let found = match svc {
            Service::DebridLink => {
                let rows = debridlink::parse_list(&self.call(&debridlink::list(key.expose())).await?)?;
                rows.into_iter().find(|t| t.id == id).map(|t| Copy { id: t.id, ready: t.progress >= 100 && !t.files.is_empty(), name: t.name, size: t.files.iter().map(|f| f.size).sum() }).ok_or_else(|| DebridError::new(svc, DebridCode::Gone, None, None))
            }
            Service::RealDebrid => self.rd_info(key, id).await.map(|t| {
                let ready = realdebrid::phase_of(&t.status) == realdebrid::Phase::Ready;
                Copy { id: t.id, ready, name: t.name, size: t.size }
            }),
            Service::AllDebrid => {
                let Ok(n) = id.parse::<i64>() else { return Ok(None) };
                let reply = self.call(&alldebrid::status_one(key.expose(), n)).await?;
                match alldebrid::parse_status_one(&reply) {
                    Ok(m) if m.id != n => Err(DebridError::unreadable(svc, Some(reply.status))),
                    Ok(m) => Ok(Copy {
                        id: m.id.to_string(),
                        ready: matches!(m.phase, alldebrid::MagnetPhase::Ready),
                        name: m.name,
                        size: m.size,
                    }),
                    Err(e) => Err(e),
                }
            }
            _ => return Ok(None),
        };
        match found {
            Ok(c) => Ok(Some(c)),
            Err(e) if e.code == DebridCode::Gone => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// The service answered an add with `said`: it has the torrent already. When its list doesn't show it (yet), `said`
    /// itself goes back, so the job knows the torrent is there and keeps looking.
    async fn existing_copy(&self, svc: Service, key: &Token, hash: &str, said: DebridError) -> Result<AddOutcome, DebridError> {
        match self.find_copy(svc, key, hash).await {
            Ok(Some(c)) => Ok(AddOutcome::Existing(c)),
            Err(e) if e.code == DebridCode::SignIn => Err(e),
            Ok(None) => Err(said),
            // The torrent is there all the same, but the service may have said how long to stay away.
            Err(e) => {
                let wait = said.retry_after.max(e.retry_after);
                Err(said.with_retry_after(wait))
            }
        }
    }

    /// Send the add. `only_if_cached` is TorBox's `add_only_if_cached`, so a lookup never takes an active slot.
    /// `DUPLICATE_ITEM` (the torrent is already there) is answered by finding it, never as an error.
    /// `reserve` runs after every earlier read and any wait for a turn, at the last synchronous step before the create
    /// leaves. It runs again before a create that is repeated because the first one was refused for its key.
    /// `current` says whether the job still wants this add. It guards the steps before the create, and the writes to
    /// the new copy after it.
    pub async fn add(
        &self, svc: Service, key: &Token, source: &Source, hash: &str, only_if_cached: bool,
        current: &(dyn Fn() -> bool + Sync),
        reserve: impl Fn() -> bool + Sync,
    ) -> Result<AddOutcome, DebridError> {
        let left_ms = AtomicU64::new(u64::MAX);
        let left_at = AtomicI64::new(0);
        let leaves = || {
            let ok = reserve();
            left_ms.store(self.now_ms(), Ordering::Relaxed);
            left_at.store(wall_secs(), Ordering::Relaxed);
            ok
        };
        // The last wait for a turn is over when this runs, so the request leaves right after it.
        let listed_ms = AtomicU64::new(0);
        let list_leaves = || {
            listed_ms.store(self.now_ms(), Ordering::Relaxed);
            current()
        };
        match svc {
            Service::DebridLink => {
                if only_if_cached { return Ok(AddOutcome::NotCached); }
                let magnet = match source {
                    Source::Magnet(m) => m.clone(),
                    Source::File { bytes, .. } => offcloud::magnet_for_torrent_allow_private(hash, bytes),
                };
                let reply = self.call_if(&debridlink::add(key.expose(), &magnet), &reserve).await?;
                let id = match debridlink::parse_added(&reply) {
                    Ok(id) => id,
                    Err(e) if e.code == DebridCode::AlreadyOnService => {
                        return self.existing_copy(svc, key, hash, e).await;
                    }
                    Err(e) => return Err(e),
                };
                Ok(AddOutcome::Added(Copy { id, ready: false, name: String::new(), size: 0 }))
            }
            Service::TorBox => {
                let src = match source {
                    Source::Magnet(m) => torbox::AddSource::Magnet(m),
                    Source::File { name, bytes } => torbox::AddSource::TorrentFile { file_name: name, bytes },
                };
                let reply = self.call_if(&torbox::create_torrent(key.expose(), src, only_if_cached), &reserve).await;
                match reply.and_then(|r| torbox::parse_created(&r)) {
                    Ok(c) => match c.torrent_id {
                        Some(id) => Ok(AddOutcome::Added(Copy { id: id.to_string(), ready: false, name: String::new(), size: 0 })),
                        // TorBox queued it: the torrent is there, and its id shows up in the list once a slot frees.
                        None => Err(DebridError::new(svc, DebridCode::AlreadyOnService, None, None)),
                    },
                    Err(e) if e.code == DebridCode::NotCached => Ok(AddOutcome::NotCached),
                    Err(e) if e.code == DebridCode::AlreadyOnService => self.existing_copy(svc, key, hash, e).await,
                    Err(e) => Err(e),
                }
            }
            Service::AllDebrid => {
                // The ids on the account before the upload: AllDebrid answers an upload of a magnet it already holds
                // with that magnet's id, and its list may not show hashes, so the id is what proves the copy was there.
                let reply = self.call_if(&alldebrid::status_all(key.expose()), &list_leaves).await?;
                let (before, same) = alldebrid::inventory(&reply, hash)?;
                let spec = match source {
                    Source::Magnet(m) => alldebrid::upload_magnet(key.expose(), m),
                    Source::File { name, bytes } => alldebrid::upload_torrent_file(key.expose(), name, bytes),
                };
                let up = alldebrid::parse_upload(&self.call_if(&spec, &leaves).await?)?;
                let copy = Copy { id: up.id.to_string(), ready: up.ready, name: up.name, size: up.size };
                let was_listed = same.is_some() || before.contains(&up.id);
                let ours = made_by_this_add(was_listed, listed_ms.load(Ordering::Relaxed), left_ms.load(Ordering::Relaxed));
                Ok(if ours { AddOutcome::Added(copy) } else { AddOutcome::Existing(copy) })
            }
            Service::RealDebrid => {
                let added = self
                    .rd_send(
                        key,
                        |b| match source {
                            Source::Magnet(m) => realdebrid::add_magnet(b, m),
                            Source::File { bytes, .. } => realdebrid::add_torrent(b, bytes),
                        },
                        realdebrid::parse_added,
                        current,
                        &reserve,
                    )
                    .await;
                let id = match added {
                    Ok(id) => id,
                    Err(e) if e.code == DebridCode::AlreadyOnService => {
                        return self.existing_copy(svc, key, hash, e).await;
                    }
                    Err(e) => return Err(e),
                };
                // The add is made, so the copy exists from here on and an error must not lose its id.
                match self.rd_probe(key, &id, current).await {
                    Ok(t) => {
                        let ready = realdebrid::phase_of(&t.status) == realdebrid::Phase::Ready;
                        Ok(AddOutcome::Added(Copy { id, ready, name: t.name, size: t.size }))
                    }
                    // A definite no (too big for the plan, a full account, a torrent it won't take): the copy is no use,
                    // so it comes off before the refusal is reported. Left there, every "Try again" would add another.
                    Err(e) if e.refuses_add() => {
                        let rollback = self.rd_if(key, |b| realdebrid::delete(b, &id), realdebrid::parse_ok, current).await;
                        // A lost reply or a changed session cannot prove the new copy is gone.
                        // Keep the creation receipt so a retry checks that ID before another add.
                        match rollback {
                            Ok(()) => Err(e),
                            Err(err) if err.code == DebridCode::Gone => Err(e),
                            Err(_) => Ok(AddOutcome::Added(Copy { id, ready: false, name: String::new(), size: 0 })),
                        }
                    }
                    // Anything else (no answer, a rejected token): the job keeps the copy's id and carries on from it.
                    Err(_) => Ok(AddOutcome::Added(Copy { id, ready: false, name: String::new(), size: 0 })),
                }
            }
            Service::Offcloud => {
                let magnet = match source {
                    Source::Magnet(m) => m.clone(),
                    Source::File { bytes, .. } => offcloud::magnet_for_torrent(hash, bytes)?,
                };
                // Offcloud may answer a repeat add with the request it already has, so the ids before the add tell a new
                // copy from one the user had.
                let before = offcloud::parse_history(&self.oc_call_if(offcloud::history(key.expose()), key, &list_leaves).await?)?;
                let r = offcloud::parse_added(&self.oc_call_if(offcloud::add(key.expose(), &magnet), key, &leaves).await?)?;
                let copy = Copy { id: r.id.clone(), ready: offcloud::phase_of(&r.status) == offcloud::Phase::Ready, name: r.name, size: 0 };
                let was_listed = offcloud::find_by_id(&before, &r.id).or_else(|| offcloud::find_by_hash(&before, hash)).is_some();
                // The answer may be a request that was there all along and that the list left out.
                let earlier = r.created.is_some_and(|t| t + EARLIER_REQUEST_SECS < left_at.load(Ordering::Relaxed));
                let ours = !earlier && made_by_this_add(was_listed, listed_ms.load(Ordering::Relaxed), left_ms.load(Ordering::Relaxed));
                Ok(if ours { AddOutcome::Added(copy) } else { AddOutcome::Existing(copy) })
            }
            Service::Premiumize => {
                if only_if_cached {
                    return Ok(AddOutcome::NotCached);
                }
                let spec = match source {
                    Source::Magnet(m) => premiumize::create_transfer(key.expose(), m),
                    Source::File { name, bytes } => premiumize::create_transfer_file(key.expose(), name, bytes),
                };
                let reply = self.call_if(&spec, &reserve).await?;
                let t = match premiumize::parse_created(&reply) {
                    Err(e) if e.code == DebridCode::Unavailable && premiumize::busy_create(&reply) => {
                        return Ok(AddOutcome::Busy(e));
                    }
                    result => result?,
                };
                Ok(AddOutcome::Added(Copy { id: t.id, ready: false, name: t.name, size: 0 }))
            }
        }
    }

    // ---- status and files ---------------------------------------------------------------------------------

    pub async fn status(&self, svc: Service, key: &Token, id: &str) -> Result<Status, DebridError> {
        let bad_id = || DebridError::new(svc, DebridCode::Gone, None, None);
        match svc {
            Service::DebridLink => {
                let rows = debridlink::parse_list(&self.call(&debridlink::list(key.expose())).await?)?;
                let t = rows.into_iter().find(|t| t.id == id).ok_or_else(bad_id)?;
                let size = t.files.iter().map(|f| f.size).sum();
                if t.progress >= 100 && !t.files.is_empty() {
                    let files = debridlink::service_files(&t.files);
                    Ok(Status::Ready { files, name: t.name, size, held_back: 0 })
                } else if t.progress >= 100 {
                    Ok(Status::Working { progress: Some(100.0), no_peers: false, name: t.name, size })
                } else {
                    Ok(Status::Working { progress: Some(t.progress as f64), no_peers: false, name: t.name, size })
                }
            }
            Service::TorBox => {
                let n: i64 = id.parse().map_err(|_| bad_id())?;
                let t = torbox::parse_torrent_one(&self.call(&torbox::my_list_one(key.expose(), n)).await?)?;
                if t.id != n {
                    return Err(DebridError::unreadable(svc, None));
                }
                if t.ready {
                    let files = t
                        .files
                        .iter()
                        .map(|f| ServiceFile { id: f.id.to_string(), path: f.path.clone(), size: f.size })
                        .collect();
                    return Ok(Status::Ready { files, name: t.name, size: t.size, held_back: t.held_back });
                }
                let s = t.state.to_ascii_lowercase();
                if s.contains("error") || s.contains("failed") {
                    return Ok(Status::Failed(DebridCode::Failed));
                }
                Ok(Status::Working { progress: t.progress, no_peers: s.contains("stalled") && t.seeds == 0, name: t.name, size: t.size })
            }
            Service::AllDebrid => {
                let n: i64 = id.parse().map_err(|_| bad_id())?;
                let m = alldebrid::parse_status_one(&self.call(&alldebrid::status_one(key.expose(), n)).await?)?;
                if m.id != n {
                    return Err(DebridError::unreadable(svc, None));
                }
                match m.phase {
                    alldebrid::MagnetPhase::Failed(c) => Ok(Status::Failed(c)),
                    alldebrid::MagnetPhase::Working => Ok(Status::Working {
                        progress: m.progress,
                        no_peers: m.status_code <= 1 && m.seeders == 0,
                        name: m.name,
                        size: m.size,
                    }),
                    alldebrid::MagnetPhase::Ready => {
                        let f = alldebrid::parse_files(&self.call(&alldebrid::magnet_files(key.expose(), n)).await?, n)?;
                        if f.missing_links > 0 && f.files.is_empty() {
                            return Ok(Status::Working { progress: m.progress, no_peers: false, name: m.name, size: m.size });
                        }
                        Ok(Status::Ready { files: f.files, name: m.name, size: m.size, held_back: f.missing_links })
                    }
                }
            }
            Service::RealDebrid => {
                let t = self.rd_info(key, id).await?;
                let working = |t: realdebrid::Torrent| Status::Working { progress: t.progress, no_peers: false, name: t.name, size: t.size };
                match realdebrid::phase_of(&t.status) {
                    realdebrid::Phase::Failed(c) => Ok(Status::Failed(c)),
                    realdebrid::Phase::NeedsSelection => Ok(Status::NeedsSelection { name: t.name, size: t.size }),
                    realdebrid::Phase::Working => Ok(Status::Working {
                        progress: t.progress,
                        no_peers: t.status == "downloading" && t.seeders == Some(0),
                        name: t.name,
                        size: t.size,
                    }),
                    realdebrid::Phase::Ready => match realdebrid::ready_files(&t) {
                        realdebrid::ReadyFiles::Files(files) if files.is_empty() => Ok(working(t)),
                        realdebrid::ReadyFiles::Files(files) => {
                            self.rd_mismatch.lock().remove(id);
                            Ok(Status::Ready { files, name: t.name, size: t.size, held_back: 0 })
                        }
                        realdebrid::ReadyFiles::Archive { link } => {
                            self.rd_mismatch.lock().remove(id);
                            // The archive's own name and size: the torrent's would claim the size of the files inside.
                            let (path, size) = match self.rd(key, |b| realdebrid::unrestrict(b, &link), realdebrid::parse_unrestrict).await {
                                Ok(u) if !u.filename.is_empty() => (u.filename, u.filesize),
                                Ok(u) => (realdebrid::archive_name(&t.name), u.filesize),
                                Err(e) if matches!(e.code, DebridCode::SignIn | DebridCode::Unavailable) => return Err(e),
                                Err(_) => (realdebrid::archive_name(&t.name), 0),
                            };
                            Ok(Status::Ready { files: vec![ServiceFile { id: link, path, size }], name: t.name, size, held_back: 0 })
                        }
                        realdebrid::ReadyFiles::Mismatch => {
                            let seen = {
                                let mut m = self.rd_mismatch.lock();
                                let n = m.entry(id.to_string()).or_insert(0);
                                *n += 1;
                                *n
                            };
                            if seen < RD_MISMATCH_POLLS {
                                return Ok(working(t));
                            }
                            self.rd_mismatch.lock().remove(id);
                            Ok(Status::Failed(DebridCode::Failed))
                        }
                    },
                }
            }
            Service::Offcloud => {
                let reply = self.oc_call(offcloud::history(key.expose()), key).await?;
                let r = offcloud::history_match(&reply, |r| r.id == id)?.ok_or_else(bad_id)?;
                match offcloud::phase_of(&r.status) {
                    offcloud::Phase::Failed => Ok(Status::Failed(DebridCode::Failed)),
                    offcloud::Phase::Working => Ok(Status::Working { progress: None, no_peers: false, name: r.name, size: 0 }),
                    offcloud::Phase::Ready => {
                        let name = r.name.clone();
                        let files = self.oc_files(key, id, Some(r)).await?.iter().map(offcloud::OcFile::to_service_file).collect();
                        Ok(Status::Ready { files, name, size: 0, held_back: 0 })
                    }
                }
            }
            Service::Premiumize if id.starts_with("magnet:") => {
                let read_ms = self.now_ms();
                let content = self.premiumize_direct(key, id).await?;
                let size = content.iter().map(|f| f.size).sum();
                let files = content.iter().map(|f| ServiceFile { id: f.path.clone(), path: f.path.clone(), size: f.size }).collect();
                self.keep_direct(key, id, read_ms, content);
                Ok(Status::Ready { files, name: String::new(), size, held_back: 0 })
            }
            Service::Premiumize => {
                let list = premiumize::parse_transfers(&self.call(&premiumize::transfer_list(key.expose())).await?)?;
                let t = premiumize::find_by_id(&list, id).cloned().ok_or_else(bad_id)?;
                match premiumize::phase_of(&t.status) {
                    premiumize::Phase::Failed => Ok(Status::Failed(DebridCode::Failed)),
                    premiumize::Phase::Working => {
                        Ok(Status::Working { progress: t.progress, no_peers: false, name: t.name, size: 0 })
                    }
                    premiumize::Phase::Ready => {
                        let files = match self.premiumize_files(key, &t).await {
                            Err(e) if e.code == DebridCode::Gone => return Ok(Status::FilesGone),
                            files => files?,
                        };
                        let size = files.iter().map(|f| f.size).sum();
                        Ok(Status::Ready { files, name: t.name, size, held_back: 0 })
                    }
                }
            }
        }
    }

    /// Real-Debrid: pick every file of a copy Maglev added, so it starts. The other services need no pick.
    /// `current` is asked again just before the pick leaves: it starts the copy, so a job that ended must not send it.
    pub async fn select_all(
        &self, svc: Service, key: &Token, id: &str, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<(), DebridError> {
        match svc {
            Service::RealDebrid => self.rd_if(key, |b| realdebrid::select_all(b, id), realdebrid::parse_selected, current).await,
            _ => Ok(()),
        }
    }

    // ---- links and removal --------------------------------------------------------------------------------

    pub async fn link(&self, svc: Service, key: &Token, copy_id: &str, file: &ServiceFile) -> Result<Link, DebridError> {
        match svc {
            Service::DebridLink => {
                let rows = debridlink::parse_list(&self.call(&debridlink::list(key.expose())).await?)?;
                let t = rows.into_iter().find(|t| t.id == copy_id).ok_or_else(|| DebridError::new(svc, DebridCode::Gone, None, None))?;
                t.files.into_iter().find(|f| f.id == file.id || f.path == file.path)
                    .map(|f| Link::Url(f.download_url)).ok_or_else(|| DebridError::new(svc, DebridCode::Gone, None, None))
            }
            Service::TorBox => {
                let (t, f): (i64, i64) = match (copy_id.parse(), file.id.parse()) {
                    (Ok(t), Ok(f)) => (t, f),
                    _ => return Err(DebridError::new(svc, DebridCode::Gone, None, None)),
                };
                let r = self.call(&torbox::request_download(key.expose(), t, f)).await?;
                Ok(Link::Url(torbox::parse_download_link(&r)?))
            }
            Service::AllDebrid => match alldebrid::parse_unlock(&self.call(&alldebrid::unlock(key.expose(), &file.id)).await?)? {
                alldebrid::Unlocked::Link(u) => Ok(Link::Url(u)),
                alldebrid::Unlocked::Delayed(d) => Ok(Link::Delayed(d)),
            },
            Service::RealDebrid => {
                Ok(Link::Url(self.rd(key, |b| realdebrid::unrestrict(b, &file.id), realdebrid::parse_unrestrict).await?.download))
            }
            // Offcloud's file list holds the direct links. The job keeps only the file's path, so the list is read
            // again here and the link is never older than this call.
            Service::Offcloud => self
                .oc_files(key, copy_id, None)
                .await?
                .into_iter()
                .find(|f| f.path == file.id)
                .map(|f| Link::Url(f.url))
                .ok_or_else(|| DebridError::new(svc, DebridCode::Gone, None, None)),
            Service::Premiumize if copy_id.starts_with("magnet:") => {
                if let Some(link) = self.take_direct(key, copy_id, file) {
                    return Ok(Link::Url(link));
                }
                let read_ms = self.now_ms();
                let mut files = self.premiumize_direct(key, copy_id).await?;
                let at = files.iter().position(|f| f.path == file.path && f.size == file.size)
                    .ok_or_else(|| DebridError::new(svc, DebridCode::Gone, None, None))?;
                // Files start in list order, so the ones after this one are asked for next.
                let next = files.split_off(at + 1);
                self.keep_direct(key, copy_id, read_ms, next);
                Ok(Link::Url(files.swap_remove(at).link))
            }
            // The file list keeps ids, never links: ask for the link when the download needs it, so it is fresh.
            Service::Premiumize => {
                let reply = self.call(&premiumize::item_details(key.expose(), &file.id)).await?;
                let item = premiumize::parse_item(&reply, &file.id, Some(file.size))?;
                Ok(Link::Url(item.link))
            }
        }
    }

    /// AllDebrid only: has the delayed link arrived?
    pub async fn link_delayed(&self, key: &Token, delayed_id: &str) -> Result<Option<String>, DebridError> {
        match alldebrid::parse_delayed(&self.call(&alldebrid::delayed(key.expose(), delayed_id)).await?)? {
            alldebrid::DelayedState::Working => Ok(None),
            alldebrid::DelayedState::Link(u) => Ok(Some(u)),
            alldebrid::DelayedState::Failed => Err(DebridError::new(Service::AllDebrid, DebridCode::Failed, None, None)),
        }
    }

    /// Take the copy off the account. A copy that is already gone counts as removed.
    pub async fn remove(
        &self, svc: Service, key: &Token, copy_id: &str, creator: Option<&str>, tokens: &Tokens,
        current: &(dyn Fn() -> bool + Sync), allow_premiumize: impl FnOnce() -> bool,
    ) -> Result<(), DebridError> {
        let num = || copy_id.parse::<i64>().map_err(|_| DebridError::new(svc, DebridCode::Gone, None, None));
        if svc == Service::DebridLink {
            // Deliberately retain the Debrid-Link seedbox copy. Maglev DL must never delete cloud torrents.
            return Ok(());
        }
        let r = match svc {
            Service::TorBox => {
                let n = num()?;
                self.call_if(&torbox::delete_torrent(key.expose(), n), current).await.and_then(|r| torbox::parse_ok(&r))
            }
            Service::AllDebrid => {
                let n = num()?;
                self.call_if(&alldebrid::delete_magnet(key.expose(), n), current).await.and_then(|r| alldebrid::parse_ok(&r))
            }
            Service::RealDebrid => self.rd_if(key, |b| realdebrid::delete(b, copy_id), realdebrid::parse_ok, current).await,
            Service::Offcloud => self.oc_call_if(offcloud::remove(key.expose(), copy_id), key, current).await.and_then(|r| offcloud::parse_ok(&r)),
            Service::DebridLink => Ok(()),
            Service::Premiumize => {
                // The mutable account label may come from a later sign-in. Only the create
                // receipt and a fresh account/info answer for this exact key authorize removal.
                let denied = || DebridError::new(svc, DebridCode::OtherAccount, None, None);
                let owner = creator.ok_or_else(denied)?;
                let account = self.account(svc, key).await.map_err(|_| denied())?;
                if account.account_id != owner || !tokens.is_current(svc, key) {
                    return Err(denied());
                }
                return self.premiumize_remove(key, copy_id, tokens, || current() && allow_premiumize()).await;
            }
        };
        match r {
            Err(e) if e.code == DebridCode::Gone => Ok(()),
            other => other,
        }
    }
}

#[cfg(test)]
pub mod fake {
    //! A transport that answers from a script of JSON fixtures, in order of the endpoint label.
    use super::*;
    use std::collections::VecDeque;

    #[derive(Default)]
    pub struct Fake {
        pub script: Mutex<HashMap<&'static str, VecDeque<Result<HttpReply, DebridError>>>>,
        pub log: Mutex<Vec<&'static str>>,
        /// Whether each call carried its key in the URL, in call order.
        pub key_in_url: Mutex<Vec<bool>>,
        /// Run while a call to this endpoint is on the wire, after the caller let go of the turn: something the user
        /// does while the service has not answered yet.
        pub during: Mutex<HashMap<&'static str, Box<dyn Fn() + Send + Sync>>>,
    }

    impl Fake {
        pub fn on(&self, endpoint: &'static str, body: &str) {
            self.script.lock().entry(endpoint).or_default().push_back(Ok(HttpReply { status: 200, retry_after: None, body: body.to_string() }));
        }
        pub fn fail(&self, endpoint: &'static str, e: DebridError) {
            self.script.lock().entry(endpoint).or_default().push_back(Err(e));
        }
        pub fn count(&self, endpoint: &str) -> usize {
            self.log.lock().iter().filter(|e| **e == endpoint).count()
        }
    }

    impl Transport for Fake {
        fn send<'a>(&'a self, spec: &'a RequestSpec) -> BoxFut<'a, Result<HttpReply, DebridError>> {
            self.log.lock().push(spec.endpoint);
            self.key_in_url.lock().push(spec.query.iter().any(|(k, _)| k == "key"));
            let next = self.script.lock().get_mut(spec.endpoint).and_then(|q| q.pop_front());
            Box::pin(async move {
                // Hand the turn to other tasks, as a real network call would, so calls made at the same time overlap.
                tokio::task::yield_now().await;
                if let Some(f) = self.during.lock().get(spec.endpoint) {
                    f();
                }
                next.unwrap_or_else(|| Err(DebridError::unreachable(spec.service)))
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fake::Fake;
    use super::*;

    #[tokio::test]
    async fn premiumize_retained_selection_blocks_removal_after_listing() {
        let net = Arc::new(Fake::default());
        let client = Client::new(net.clone());
        let tokens = Tokens::default();
        let svc = Service::Premiumize;
        let key = tokens.activate(svc, "fixture");
        net.on("premiumize.account", r#"{"status":"success","customer_id":"101"}"#);
        net.on("premiumize.transfer_list", r#"{"status":"success","transfers":[{"id":"t","status":"finished","file_id":"x"}]}"#);
        let selection_current = || net.count("premiumize.transfer_list") == 0;
        let result = client.remove(svc, &key, "t", Some("101"), &tokens, &selection_current, || true).await;
        assert_eq!(net.count("premiumize.transfer_list"), 1);
        assert_eq!(net.count("premiumize.transfer_delete"), 0);
        assert_eq!(result.unwrap_err().code, DebridCode::OtherAccount);
    }

    #[tokio::test]
    async fn debridlink_cleanup_never_deletes_seedbox_torrents() {
        let net = Arc::new(Fake::default());
        let client = Client::new(net.clone());
        let tokens = Tokens::default();
        let key = Token::new("fixture".to_owned());
        let current = || true;
        client.remove(Service::DebridLink, &key, "torrent-123", None, &tokens, &current, || true).await.unwrap();
        assert!(net.log.lock().is_empty(), "Debrid-Link cleanup must not call a delete endpoint");
    }

    const PM_HIT: &str = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567";

    fn pm_list(round: u32) -> String {
        let files: Vec<_> = ["a", "b", "c"].iter().map(|p| serde_json::json!({
            "path": p, "size": 3, "link": format!("https://cdn.example.test/{p}{round}")
        })).collect();
        serde_json::json!({ "status": "success", "content": files }).to_string()
    }

    async fn pm_link(c: &Client, key: &Token, path: &str) -> String {
        let file = ServiceFile { id: path.into(), path: path.into(), size: 3 };
        match c.link(Service::Premiumize, key, PM_HIT, &file).await.unwrap() {
            Link::Url(u) => u.rsplit('/').next().unwrap().to_string(),
            Link::Delayed(_) => panic!("Premiumize never delays a link"),
        }
    }

    #[tokio::test]
    async fn premiumize_first_links_come_from_the_list_already_read() {
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        let key = Token::new("fixture");
        for round in 1..=4 {
            net.on("premiumize.directdl", &pm_list(round));
        }
        c.status(Service::Premiumize, &key, PM_HIT).await.unwrap();
        for (path, link) in [("a", "a1"), ("b", "b1"), ("c", "c1")] {
            assert_eq!(pm_link(&c, &key, path).await, link);
        }
        assert_eq!(net.count("premiumize.directdl"), 1);
        // A second request for a file means its link stopped working, so it gets a new one.
        assert_eq!(pm_link(&c, &key, "a").await, "a2");
        assert_eq!(net.count("premiumize.directdl"), 2);
        // Another sign-in never gets a link that was read with the first one, not even with the same key text.
        assert_eq!(pm_link(&c, &Token::new("fixture"), "b").await, "b3");
        // A held link that waited too long is not used.
        c.direct.lock().iter_mut().for_each(|d| d.read_ms = 0);
        let c = Client { started: Instant::now() - Duration::from_millis(DIRECT_LINKS_MS), ..c };
        assert_eq!(pm_link(&c, &key, "b").await, "b4");
        assert_eq!(c.direct.lock().len(), 1);
        c.forget_direct();
        assert!(c.direct.lock().is_empty());
    }

    #[test]
    fn premiumize_held_links_are_bounded() {
        let c = Client::new(Arc::new(Fake::default()));
        let key = Token::new("fixture");
        let file = |i: usize| premiumize::Content { path: i.to_string(), size: 1, link: "https://cdn.example.test/x".into() };
        for torrent in 0..DIRECT_LISTS + 2 {
            c.keep_direct(&key, &format!("magnet:{torrent}"), 0, (0..DIRECT_LINKS + 5).map(file).collect());
        }
        let held = c.direct.lock();
        assert_eq!(held.len(), DIRECT_LISTS);
        assert!(held.iter().all(|d| d.files.len() == DIRECT_LINKS));
        assert_eq!(held[0].magnet, "magnet:2", "the oldest go first");
    }

    fn reply(status: u16, body: &str) -> Result<HttpReply, DebridError> {
        Ok(HttpReply { status, retry_after: None, body: body.to_string() })
    }

    // The key goes as a header. A server that refuses the header gets `?key=` once, and the client keeps that form.
    #[tokio::test]
    async fn offcloud_falls_back_to_the_query_key_once_and_remembers() {
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        let key = Token::new("KEY-FIXTURE");
        net.script.lock().entry("offcloud.account").or_default().extend([
            reply(401, r#"{"error":"NOAUTH"}"#),
            reply(200, r#"{"user_id":"u1","is_premium":true}"#),
            reply(200, r#"{"user_id":"u1","is_premium":true}"#),
        ]);
        assert_eq!(c.account(Service::Offcloud, &key).await.unwrap().account_id, "u1");
        assert_eq!(c.account(Service::Offcloud, &key).await.unwrap().account_id, "u1");
        assert_eq!(*net.key_in_url.lock(), vec![false, true, true]);

        // A key both forms refuse is a bad key, and the header stays the way in.
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        net.script.lock().entry("offcloud.account").or_default().extend([reply(401, ""), reply(401, ""), reply(401, "")]);
        assert_eq!(c.account(Service::Offcloud, &key).await.unwrap_err().code, DebridCode::SignIn);
        let _ = c.account(Service::Offcloud, &key).await;
        assert_eq!(net.key_in_url.lock()[..3], [false, true, false]);
    }

    // A firewall's 401 page is not Offcloud refusing the header: the key must not follow in the address, and a create
    // must not go out a second time.
    #[tokio::test]
    async fn offcloud_does_not_put_the_key_in_the_address_after_a_firewall_page() {
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        let key = Token::new("KEY-FIXTURE");
        net.script.lock().entry("offcloud.account").or_default().extend([
            reply(401, "<html>Checking your browser</html>"),
            reply(200, r#"{"user_id":"u1","is_premium":true}"#),
            reply(200, r#"{"user_id":"u1","is_premium":true}"#),
        ]);
        assert_eq!(c.account(Service::Offcloud, &key).await.unwrap_err().code, DebridCode::Unavailable);
        assert_eq!(*net.key_in_url.lock(), vec![false]);
        // A page in answer to the second form proves nothing about it either.
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        net.script.lock().entry("offcloud.account").or_default().extend([
            reply(401, r#"{"error":"NOAUTH"}"#),
            reply(403, "<html>Checking your browser</html>"),
            reply(200, r#"{"user_id":"u1","is_premium":true}"#),
        ]);
        assert_eq!(c.account(Service::Offcloud, &key).await.unwrap_err().code, DebridCode::Unavailable);
        assert!(c.account(Service::Offcloud, &key).await.is_ok());
        assert_eq!(*net.key_in_url.lock(), vec![false, true, false]);
    }

    // Two calls that both need a fresh Real-Debrid token share one refresh.
    #[tokio::test]
    async fn realdebrid_refreshes_once_for_calls_at_the_same_time() {
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        let key = Token::new("rdoauth1:CID:SECRET:REFRESH");
        net.on("realdebrid.token", r#"{"access_token":"ACCESS","expires_in":3600,"refresh_token":"REFRESH"}"#);
        net.on("realdebrid.user", r#"{"id":1,"username":"a","type":"premium"}"#);
        net.on("realdebrid.user", r#"{"id":1,"username":"a","type":"premium"}"#);
        let (a, b) = tokio::join!(c.account(Service::RealDebrid, &key), c.account(Service::RealDebrid, &key));
        assert!(a.is_ok() && b.is_ok());
        assert_eq!(net.count("realdebrid.token"), 1);
        assert_eq!(c.rd_tokens_held(), 1);
        c.rd_forget();
        assert_eq!(c.rd_tokens_held(), 0);
    }

    #[tokio::test]
    async fn realdebrid_unconfirmed_rollback_keeps_the_creation_receipt() {
        for allowed in [false, true] {
            let net = Arc::new(Fake::default());
            let client = Client::new(net.clone());
            let key = Token::new("fixture");
            net.script.lock().entry("realdebrid.add_magnet").or_default().push_back(reply(201, r#"{"id":"RDID1"}"#));
            net.on("realdebrid.info", r#"{"id":"RDID1","status":"waiting_files_selection","files":[],"links":[]}"#);
            net.script.lock().entry("realdebrid.select_files").or_default().push_back(reply(403, r#"{"error":"too_big","error_code":29}"#));
            net.fail("realdebrid.delete", DebridError::unreachable(Service::RealDebrid));
            let source = Source::Magnet("magnet:?xt=urn:btih:abc".into());
            let result = client.add(Service::RealDebrid, &key, &source, "abc", false, &|| allowed, || true).await;
            assert_eq!(net.count("realdebrid.delete"), usize::from(allowed));
            assert_eq!(result.unwrap(), AddOutcome::Added(Copy { id: "RDID1".into(), ready: false, name: String::new(), size: 0 }));
        }
    }

    // A torrent Real-Debrid is still reading is asked about again, so a cached one is not taken for missing.
    #[tokio::test]
    async fn realdebrid_add_waits_out_magnet_conversion() {
        let net = Arc::new(Fake::default());
        let c = Client::new(net.clone());
        let key = Token::new("PRIVATE");
        net.script.lock().entry("realdebrid.add_magnet").or_default().push_back(reply(201, r#"{"id":"RDID1"}"#));
        net.on("realdebrid.info", r#"{"id":"RDID1","status":"magnet_conversion","files":[],"links":[]}"#);
        net.on("realdebrid.info", r#"{"id":"RDID1","status":"magnet_conversion","files":[],"links":[]}"#);
        net.on("realdebrid.info", r#"{"id":"RDID1","filename":"m","status":"waiting_files_selection","files":[{"id":1,"path":"/m.mkv","bytes":5,"selected":0}],"links":[]}"#);
        net.script.lock().entry("realdebrid.select_files").or_default().push_back(reply(204, ""));
        net.on("realdebrid.info", r#"{"id":"RDID1","filename":"m","bytes":5,"status":"downloaded","files":[{"id":1,"path":"/m.mkv","bytes":5,"selected":1}],"links":["https://real-debrid.com/d/A"]}"#);
        let out = c.add(Service::RealDebrid, &key, &Source::Magnet("magnet:?xt=urn:btih:abc".into()), "abc", false, &|| true, || true).await.unwrap();
        assert_eq!(out, AddOutcome::Added(Copy { id: "RDID1".into(), ready: true, name: "m".into(), size: 5 }));
        assert_eq!(net.count("realdebrid.info"), 4);
    }
}


#[cfg(test)]
mod debridlink_tests {
    use super::fake::Fake;
    use super::*;
    use crate::debrid::tokens::Tokens;

    const LIST: &str = r#"{"success":true,"value":[{"id":42,"hash":"0123456789abcdef","name":"Example","downloadPercent":100,"files":[{"id":7,"name":"video.mkv","size":1234,"downloadUrl":"https://cdn.invalid/video.mkv"}]}]}"#;

    #[tokio::test]
    async fn debridlink_add_and_status_use_seedbox_list() {
        let net = Arc::new(Fake::default());
        net.on("debridlink.add", r#"{"success":true,"value":{"id":42}}"#);
        net.on("debridlink.list", LIST);
        let client = Client::new(net.clone());
        let key = Token::new("private-key");
        let added = client.add(Service::DebridLink, &key, &Source::Magnet("magnet:?xt=urn:btih:0123456789abcdef".into()),
            "0123456789abcdef", false, &|| true, || true).await.unwrap();
        let AddOutcome::Added(copy) = added else { panic!("expected a new Debrid-Link copy") };
        assert_eq!(copy.id, "42");
        let status = client.status(Service::DebridLink, &key, &copy.id).await.unwrap();
        let Status::Ready { files, .. } = status else { panic!("expected ready files") };
        assert_eq!(files[0].path, "video.mkv");
        assert_eq!(net.count("debridlink.add"), 1);
        assert_eq!(net.count("debridlink.list"), 1);
    }

    #[tokio::test]
    async fn debridlink_link_is_read_fresh_from_the_seedbox_list() {
        let net = Arc::new(Fake::default());
        net.on("debridlink.list", LIST);
        let client = Client::new(net.clone());
        let key = Token::new("private-key");
        let file = ServiceFile { id: "7".into(), path: "video.mkv".into(), size: 1234 };
        assert_eq!(client.link(Service::DebridLink, &key, "42", &file).await.unwrap(),
            Link::Url("https://cdn.invalid/video.mkv".into()));
    }

    #[tokio::test]
    async fn debridlink_removal_never_deletes_the_cloud_seedbox_copy() {
        let net = Arc::new(Fake::default());
        let client = Client::new(net.clone());
        let key = Token::new("private-key");
        let tokens = Tokens::default();
        client.remove(Service::DebridLink, &key, "42", None, &tokens, &|| true, || true).await.unwrap();
        assert_eq!(net.count("debridlink.remove"), 0);
    }
}
