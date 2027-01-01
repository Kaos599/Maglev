//! The download client: negotiate HTTPS with ALPN, remembering hosts that require HTTP/1.1.
//!
//! Hosts disagree on HTTP versions. Some CDNs answer 403 to every HTTP/1.1 request and serve only HTTP/2; others
//! (Cloudflare in front of some sites) refuse an HTTP/2 client that isn't a browser and serve HTTP/1.1. On HTTPS,
//! offer both versions on the first handshake. A refusal (`refused`) is asked once more over
//! the other protocol. When `redirect::send_following` is about to retry a refusal with `Origin`, the first try is
//! not switched (`execute_with`): the retry with `Origin` is, so a refusal costs at most three requests. When that answer is not a refusal, the host (name and port) is remembered and its later requests
//! start on that protocol, both ways. The memory belongs to the client and is shared by every client `fresh` makes
//! from it, so all parts and lanes of a download (and other downloads on the same client) learn it at once.
//!
//! The HTTP/2 client offers both `h2` and `http/1.1` in the TLS handshake (ALPN) and lets the server pick; it never
//! assumes HTTP/2 without that handshake. Plain http stays HTTP/1.1. One client keeps one HTTP/2 connection per host,
//! so each part of a split file and each lane of a stream takes a client of its own (`fresh`).
//!
//! API checked against reqwest 0.13 (docs.rs/reqwest/0.13): `ClientBuilder::http1_only`, `Client::{get, execute}`,
//! `Request::try_clone`, `Response::{status, headers}`; ALPN `h2` + `http/1.1` with the `http2` feature.

use super::{redirect::SendError, rules::LanScope};
use std::collections::HashMap;
use std::hash::Hash;
use std::sync::{Arc, OnceLock};

use parking_lot::Mutex;
use reqwest::header::{CONTENT_TYPE, RETRY_AFTER, SERVER};
use reqwest::{IntoUrl, Request, RequestBuilder, Response, Url};
use tracing::info;

/// The protocol a request starts on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Proto {
    /// HTTP/1.1 only (ALPN `http/1.1`).
    H1,
    /// HTTP/2 when the server picks it (ALPN `h2`, then `http/1.1`).
    H2,
}

impl Proto {
    fn other(self) -> Proto {
        match self {
            Proto::H1 => Proto::H2,
            Proto::H2 => Proto::H1,
        }
    }
}

type Build = Arc<dyn Fn(Proto) -> Result<reqwest::Client, String> + Send + Sync>;

/// Hosts remembered at most; least recently used entries are evicted individually.
const MEMO_MAX: usize = 256;

/// A small bounded cache that keeps recently used connection pools and protocol choices warm.
pub(super) struct RecentCache<K, V> {
    entries: HashMap<K, (V, u64)>,
    clock: u64,
}

impl<K, V> Default for RecentCache<K, V> {
    fn default() -> Self { Self { entries: HashMap::new(), clock: 0 } }
}

impl<K: Eq + Hash + Clone, V> RecentCache<K, V> {
    pub(super) fn get(&mut self, key: &K) -> Option<&V> {
        let (value, used) = self.entries.get_mut(key)?;
        self.clock = self.clock.saturating_add(1);
        *used = self.clock;
        Some(value)
    }

    pub(super) fn insert(&mut self, key: K, value: V, limit: usize) {
        if limit == 0 { return; }
        if !self.entries.contains_key(&key) && self.entries.len() >= limit {
            if let Some(oldest) = self.entries.iter().min_by_key(|(_, (_, used))| *used).map(|(key, _)| key.clone()) {
                self.entries.remove(&oldest);
            }
        }
        self.clock = self.clock.saturating_add(1);
        self.entries.insert(key, (value, self.clock));
    }
}

/// The download client. Cheap to clone; clones share connections and the protocol memory.
#[derive(Clone)]
pub struct Client {
    inner: Arc<Inner>,
}

struct Inner {
    scope: LanScope,
    h1: reqwest::Client,
    /// Built on the first HTTPS request.
    h2: OnceLock<Option<reqwest::Client>>,
    /// `None` for a plain client (tests): no fallback, everything over `h1`.
    build: Option<Build>,
    memo: Arc<Mutex<RecentCache<String, Proto>>>,
    /// Tests only: also try the other client over plain http, where both speak HTTP/1.1.
    any_scheme: bool,
}

impl Client {
    /// A client with no fallback: every request goes through `c`.
    #[cfg(test)]
    pub fn plain(c: reqwest::Client) -> Client {
        Client {
            inner: Arc::new(Inner {
                scope: LanScope::LanOrigin,
                h1: c,
                h2: OnceLock::new(),
                build: None,
                memo: Arc::default(),
                any_scheme: false,
            }),
        }
    }

    #[cfg(test)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Client {
        Client::plain(librqbit::maglev_tls::client_builder().build().unwrap())
    }

    /// A client whose two protocols `build` makes (`Proto::H1` must be HTTP/1.1 only).
    #[cfg(test)]
    pub fn build(build: impl Fn(Proto) -> Result<reqwest::Client, String> + Send + Sync + 'static) -> Result<Client, String> {
        Client::scoped(LanScope::LanOrigin, build)
    }

    pub(super) fn scoped(scope: LanScope, build: impl Fn(Proto) -> Result<reqwest::Client, String> + Send + Sync + 'static) -> Result<Client, String> {
        Client::build_with(scope, Arc::new(build), Arc::default(), false)
    }

    /// The same as `build`, but the other protocol is tried over plain http too, so a test server can play both.
    #[cfg(test)]
    pub fn build_any_scheme(
        build: impl Fn(Proto) -> Result<reqwest::Client, String> + Send + Sync + 'static,
    ) -> Result<Client, String> {
        Client::build_with(LanScope::LanOrigin, Arc::new(build), Arc::default(), true)
    }

    fn build_with(scope: LanScope, build: Build, memo: Arc<Mutex<RecentCache<String, Proto>>>, any_scheme: bool) -> Result<Client, String> {
        let h1 = build(Proto::H1)?;
        Ok(Client { inner: Arc::new(Inner { scope, h1, h2: OnceLock::new(), build: Some(build), memo, any_scheme }) })
    }

    /// A client with connections of its own and the same protocol memory: one per part or stream lane, so they never
    /// share one HTTP/2 connection. A plain client is returned as it is.
    pub fn fresh(&self) -> Result<Client, String> {
        match &self.inner.build {
            Some(b) => Client::build_with(self.inner.scope.clone(), b.clone(), self.inner.memo.clone(), self.inner.any_scheme),
            None => Ok(self.clone()),
        }
    }

    /// Whether two handles share the same connection pools.
    pub(crate) fn shares_pool(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.inner, &other.inner)
    }

    /// A request to send with `execute` (or `redirect::send_following`).
    pub fn get<U: IntoUrl>(&self, url: U) -> RequestBuilder {
        self.inner.h1.get(url)
    }

    /// The client of one protocol. `None` when the HTTP/2 client can't be built.
    pub(crate) fn of(&self, proto: Proto) -> Option<&reqwest::Client> {
        match proto {
            Proto::H1 => Some(&self.inner.h1),
            Proto::H2 => {
                let b = self.inner.build.as_ref()?;
                self.inner.h2.get_or_init(|| b(Proto::H2).ok()).as_ref()
            }
        }
    }

    /// The protocol a request to `url` starts on: the remembered one, else let the HTTPS server choose.
    pub(crate) fn first_proto(&self, url: &Url) -> Proto {
        let default = if url.scheme() == "https" && self.inner.build.is_some() { Proto::H2 } else { Proto::H1 };
        self.inner.memo.lock().get(&host_key(url)).copied().unwrap_or(default)
    }

    /// Sends one request (no redirect is followed). Over https a refused answer is asked once more over the other
    /// protocol; when that one isn't refused it is the answer and the host is remembered on that protocol. Otherwise
    /// the first answer stands. Only explicit TLS negotiation alerts are retried when sending fails.
    pub async fn execute(&self, req: Request) -> Result<Response, SendError> {
        self.execute_with(req, true).await
    }

    /// `execute` with the switch to the other protocol on or off. Off still starts on the remembered protocol; the
    /// caller turns it off when a retry of its own (with `Origin`) is about to follow a refusal, so one refusal never
    /// costs both retries on top of each other.
    pub async fn execute_with(&self, req: Request, switch: bool) -> Result<Response, SendError> {
        let url = req.url().clone();
        // A literal address never reaches the DNS resolver. Apply the original
        // link's scope before either protocol can connect, including child URLs.
        if !url.host_str().is_some_and(|host| self.inner.scope.redirect_allowed(host)) {
            return Err(SendError::Local);
        }
        let can_switch = self.inner.build.is_some() && (self.inner.any_scheme || url.scheme() == "https");
        if !can_switch {
            return self.inner.h1.execute(req).await.map_err(SendError::Http);
        }
        let first = self.first_proto(&url);
        let again = req.try_clone();
        let selected = self.of(first);
        let tried_h2 = first == Proto::H2 && selected.is_some();
        let resp = match selected.unwrap_or(&self.inner.h1).execute(req).await {
            Ok(resp) => resp,
            Err(e) if tried_h2 && url.scheme() == "https" && negotiation_failed(&e) => {
                let Some(retry) = again else { return Err(e.into()) };
                // The TLS handshake failed before HTTP could be sent. One HTTP/1.1 attempt replaces the
                // normal protocol retry, including when the caller plans its own Origin retry.
                let response = self.inner.h1.execute(retry).await?;
                self.inner.memo.lock().insert(host_key(&url), Proto::H1, MEMO_MAX);
                return Ok(response);
            }
            Err(e) => return Err(e.into()),
        };
        if !switch { return Ok(resp); }
        if !refused(&resp) {
            return Ok(resp);
        }
        let other = first.other();
        let (Some(again), Some(c)) = (again, self.of(other)) else { return Ok(resp) };
        let status = resp.status().as_u16();
        match c.execute(again).await {
            Ok(r) if !refused(&r) => {
                info!("{} refused {:?} ({}); {:?} answered {}", host_key(&url), first, status, other, r.status().as_u16());
                let mut memo = self.inner.memo.lock();
                memo.insert(host_key(&url), other, MEMO_MAX);
                Ok(r)
            }
            _ => Ok(resp),
        }
    }
}

/// Only rustls alerts proving a failed TLS handshake qualify. DNS, timeout, certificate and
/// HTTP/2 stream errors do not: they can be unrelated or occur after a request was sent.
fn negotiation_failed(error: &reqwest::Error) -> bool {
    if !error.is_connect() || error.is_timeout() || error.is_dns() { return false; }
    let mut source: Option<&(dyn std::error::Error + 'static)> = Some(error);
    while let Some(e) = source {
        if matches!(e.to_string().as_str(), "received fatal alert: NoApplicationProtocol" | "received fatal alert: HandshakeFailure" | "peer doesn't support any known protocol") {
            return true;
        }
        source = e.source();
    }
    false
}

fn host_key(url: &Url) -> String {
    format!("{}:{}", url.host_str().unwrap_or("").to_ascii_lowercase(), url.port_or_known_default().unwrap_or(0))
}

/// An answer that may be the protocol's fault: any 403, or a Cloudflare 503 page (`Server: cloudflare`, HTML, no
/// `Retry-After`). Cloudflare puts `CF-Ray` on every answer it passes on, so a `CF-Ray` alone proves nothing: a 503 page
/// with `Retry-After`, or from the site itself, is about the load. A 404, 410, 416, 429 or 400 is about the link.
pub(crate) fn refused(resp: &Response) -> bool {
    refused_by(resp.status().as_u16(), resp.headers())
}

pub(crate) fn refused_by(status: u16, h: &reqwest::header::HeaderMap) -> bool {
    match status {
        403 => true,
        503 => {
            let text =
                |v: Option<&reqwest::header::HeaderValue>| v.and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
            text(h.get(SERVER)).trim() == "cloudflare"
                && !h.contains_key(RETRY_AFTER)
                && text(h.get(CONTENT_TYPE)).contains("text/html")
        }
        _ => false,
    }
}

#[cfg(test)]
mod cache_tests {
    use super::{host_key, Client, Proto, RecentCache, MEMO_MAX};
    use reqwest::Url;

    async fn tls_alert_attempts(alert: u8, switch: bool) -> usize {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let count = std::sync::Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        let server = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                seen.fetch_add(1, Ordering::SeqCst);
                tokio::spawn(async move {
                    let mut hello = [0; 4096];
                    if socket.read(&mut hello).await.unwrap_or(0) > 0 {
                        let _ = socket.write_all(&[21, 3, 3, 0, 2, 2, alert]).await;
                    }
                });
            }
        });
        let client = super::Client::build(|proto| {
            let mut b = librqbit::maglev_tls::client_builder().no_proxy();
            if proto == super::Proto::H1 { b = b.http1_only(); }
            b.build().map_err(|e| e.to_string())
        }).unwrap();
        let req = client.get(format!("https://{addr}/")).build().unwrap();
        assert!(tokio::time::timeout(std::time::Duration::from_secs(5), client.execute_with(req, switch)).await.unwrap().is_err());
        server.abort();
        count.load(Ordering::SeqCst)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn alpn_alert_retries_once_but_certificate_alert_does_not() {
        assert_eq!(tls_alert_attempts(120, true).await, 2); // no_application_protocol
        assert_eq!(tls_alert_attempts(46, true).await, 1); // certificate_unknown
        assert_eq!(tls_alert_attempts(120, false).await, 2); // Origin retry is still pending
    }

    #[test]
    fn protocol_memory_retains_recent_hosts_at_capacity() {
        let client = Client::new();
        let host = |i| Url::parse(&format!("https://host{i}.example/")).unwrap();
        for i in 0..MEMO_MAX {
            client.inner.memo.lock().insert(host_key(&host(i)), Proto::H2, MEMO_MAX);
        }
        assert_eq!(client.first_proto(&host(0)), Proto::H2);
        client.inner.memo.lock().insert(host_key(&host(MEMO_MAX)), Proto::H2, MEMO_MAX);
        assert_eq!(client.first_proto(&host(0)), Proto::H2);
        assert_eq!(client.first_proto(&host(1)), Proto::H1);
        assert_eq!(client.first_proto(&host(2)), Proto::H2);
    }

    #[test]
    fn bounded_cache_keeps_recent_entries_and_replaces_existing_keys() {
        let mut cache = RecentCache::default();
        cache.insert(1, "one", 2);
        cache.insert(2, "two", 2);
        assert_eq!(cache.get(&1), Some(&"one"));
        cache.insert(3, "three", 2);
        assert_eq!(cache.get(&2), None);
        assert_eq!(cache.get(&1), Some(&"one"));
        cache.insert(1, "updated", 2);
        assert_eq!(cache.get(&1), Some(&"updated"));
        assert_eq!(cache.get(&3), Some(&"three"));
    }
}
