//! Requests for streams, and AES-128 decryption.
//!
//! Every request goes through the same `reqwest::Client` as any other download (LAN rules, proxy, redirect limits,
//! read timeout). Every request carries the user agent, the referer and the origin. The sign-in details go only to
//! the origin of the link the user gave (scheme, host and port): a playlist can name a piece on the same host over plain
//! http, or on another port where another service answers. A cookie goes where a browser would send it (`cookies::pick_cookie`): the ones the
//! app read from the WebView jar (`host_cookies`), and the playlist link's own cookie for the playlist host. A segment
//! or key on a host the app sent no cookie for gets none.
//!
//! API checked against reqwest 0.13 (docs.rs/reqwest/0.13): `Client::get`, `RequestBuilder::{header, basic_auth,
//! send}`, `Response::{status, headers, url, content_length, chunk}`; and RustCrypto `cbc` 0.1.2 / `aes` 0.8.4
//! (docs.rs/cbc/0.1.2): `cbc::Decryptor<aes::Aes128>`, `KeyIvInit::new`, `BlockDecryptMut::decrypt_padded_mut`,
//! `aes::cipher::block_padding::Pkcs7`.

use std::collections::HashMap;
use std::time::Duration;
use parking_lot::Mutex;

use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use reqwest::header::{ACCEPT_ENCODING, CONTENT_RANGE, CONTENT_TYPE, COOKIE, ORIGIN, RANGE, REFERER, RETRY_AFTER, USER_AGENT};
use crate::http_dl::asked_password::AskedPassword;
use crate::http_dl::client::Client;

use super::{StreamError, MAX_PLAYLIST_BYTES};
use crate::http_dl::cookies::{pick_cookie, HostCookie};
use crate::http_dl::redirect::{send_following, CookiePicker, SendError};

type Aes128CbcDec = cbc::Decryptor<aes::Aes128>;

/// What every request of one stream download needs. Lives in memory only.
#[derive(Clone)]
pub struct ReqCtx {
    pub client: Client,
    /// What the last 401 asked for (`CookiePicker::asked_password`).
    pub asked_password: AskedPassword,
    pub user_agent: Option<String>,
    pub referer: Option<String>,
    /// The `Origin` of the page (scheme and host). Sent on every request.
    pub origin: Option<String>,
    /// The cookie of the playlist link. Goes to the playlist host.
    pub cookie: Option<String>,
    /// Cookies the app read from the WebView jar, each with the scope it was set for.
    pub host_cookies: Vec<HostCookie>,
    pub auth: Option<(String, String)>,
    /// Host of the link the user gave. The cookie goes to this host only, the sign-in details to this host, scheme and port.
    pub origin_host: String,
    /// That link is https: its cookie then never goes over plain http.
    pub origin_https: bool,
    /// The port of that link, or the usual one of its scheme.
    pub origin_port: Option<u16>,
}

#[derive(Debug)]
pub enum FetchFail {
    /// The server answered with this status (and maybe a `Retry-After`).
    Status(u16, Option<Duration>),
    /// The request could not be sent (DNS, connect, TLS, redirect policy). The caller reads the cause.
    Send(SendError),
    /// The server labeled the response as a web page.
    Page,
    /// The body broke off.
    Body(reqwest::Error),
    /// The body ended before the promised length.
    Short,
    /// The server said yes and sent a segment without a single byte.
    Empty,
    /// The body is bigger than the limit.
    TooBig,
    /// A range was asked for and the server sent the whole file.
    RangeIgnored,
    /// A ranged resource answered with an invalid or different validator.
    RangeChanged,
    /// The caller's sink failed (disk).
    Sink(std::io::Error),
}

pub(crate) fn host_lower(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .unwrap_or_default()
}

/// The port of a link, or the usual one of its scheme.
pub(crate) fn port_of(url: &str) -> Option<u16> {
    reqwest::Url::parse(url).ok().and_then(|u| u.port_or_known_default())
}

/// True when `host` is `domain` or a subdomain of it.
pub(crate) fn host_in_domain(host: &str, domain: &str) -> bool {
    !domain.is_empty() && (host == domain || host.ends_with(&format!(".{domain}")))
}

impl ReqCtx {
    /// The cookie for a request to `url`. Never one that belongs to an unrelated host.
    pub fn cookie_for(&self, url: &str) -> Option<String> {
        pick_cookie(&self.host_cookies, self.cookie.as_deref(), &self.origin_host, self.origin_https, url)
    }

    /// True for an address on the same scheme, host and port as the link the user gave.
    fn at_origin(&self, url: &str) -> bool {
        let Ok(target) = reqwest::Url::parse(url) else { return false };
        target.host_str().is_some_and(|host| host.eq_ignore_ascii_case(&self.origin_host))
            && target.scheme() == if self.origin_https { "https" } else { "http" }
            && target.port_or_known_default() == self.origin_port
    }

    /// `request`, sent; its redirects are followed here so each hop gets the cookie of its own host.
    pub async fn send(&self, url: &str, range: Option<(u64, u64)>) -> Result<reqwest::Response, SendError> {
        let picker = CookiePicker {
            asked_password: self.asked_password.clone(),
            answered: Default::default(),
            host_cookies: self.host_cookies.clone(),
            link_cookie: self.cookie.clone(),
            link_host: self.origin_host.clone(),
            link_https: self.origin_https,
            origin: None,
            sign_in: None,
        };
        send_following(&self.client, self.request(url, range), &picker).await
    }

    /// A GET for `url`, with `Range` when `range` is `(offset, length)`.
    pub fn request(&self, url: &str, range: Option<(u64, u64)>) -> reqwest::RequestBuilder {
        let mut b = self.client.get(url).header(ACCEPT_ENCODING, "identity");
        if let Some(ua) = self.user_agent.as_deref().and_then(|v| reqwest::header::HeaderValue::from_str(v).ok()) {
            b = b.header(USER_AGENT, ua);
        }
        if let Some(r) = self.referer.as_deref().and_then(|v| reqwest::header::HeaderValue::from_str(v).ok()) {
            b = b.header(REFERER, r);
        }
        if let Some(o) = self.origin.as_deref().and_then(|v| reqwest::header::HeaderValue::from_str(v).ok()) {
            b = b.header(ORIGIN, o);
        }
        if let Some(c) = self.cookie_for(url).and_then(|v| reqwest::header::HeaderValue::from_str(&v).ok()) {
            b = b.header(COOKIE, c);
        }
        if let Some((u, p)) = &self.auth {
            if self.at_origin(url) {
                b = b.basic_auth(u, Some(p));
            }
        }
        if let Some((off, len)) = range {
            b = b.header(RANGE, format!("bytes={}-{}", off, off.saturating_add(len.saturating_sub(1))));
        }
        b
    }
}

fn retry_after(resp: &reqwest::Response) -> Option<Duration> {
    let v = resp.headers().get(RETRY_AFTER)?.to_str().ok()?;
    super::super::rules::parse_retry_after(Some(v))
}

/// A single range must describe a possible interval and agree with the wire length, when given.
fn interval(resp: &reqwest::Response) -> Option<(u64, u64, Option<u64>)> {
    let mut values = resp.headers().get_all(CONTENT_RANGE).iter();
    let value = values.next()?.to_str().ok()?;
    if values.next().is_some() { return None; }
    let (Some(start), Some(end), total) = super::super::rules::parse_content_range(value)? else { return None };
    let len = end.checked_sub(start)?.checked_add(1)?;
    if total.is_some_and(|n| end >= n) || resp.content_length().is_some_and(|n| n != len) {
        return None;
    }
    Some((start, len, total))
}

/// For an unsolicited 206 the complete length may be available only in Content-Range.
pub fn whole_body_len(resp: &reqwest::Response) -> Option<u64> {
    if resp.status().as_u16() != 206 { return resp.content_length(); }
    let (0, len, total) = interval(resp)? else { return None };
    (total.or_else(|| resp.content_length()) == Some(len)).then_some(len)
}

/// True when this 206 (sent for a request without Range) carries the whole file (issue #168).
pub fn whole_body_206(resp: &reqwest::Response) -> bool {
    resp.status().as_u16() == 206 && whole_body_len(resp).is_some()
}

#[derive(PartialEq)]
struct RangeVersion {
    total: Option<u64>,
    redirect: Option<String>,
    etag: Option<reqwest::header::HeaderValue>,
    modified: Option<reqwest::header::HeaderValue>,
}

/// Wi-Fi, mobile and recovered segments share this table for one transfer. A server that
/// supplies a validator must keep supplying the same one for each slice of that URL.
#[derive(Default)]
pub struct RangeVersions(Mutex<HashMap<String, RangeVersion>>);

impl RangeVersions {
    fn check(&self, url: &str, resp: &reqwest::Response, total: Option<u64>) -> Result<(), FetchFail> {
        let headers = resp.headers();
        let mut tags = headers.get_all(reqwest::header::ETAG).iter();
        let mut dates = headers.get_all(reqwest::header::LAST_MODIFIED).iter();
        let etag = tags.next().cloned();
        let modified = dates.next().cloned();
        if tags.next().is_some() || dates.next().is_some()
            || etag.as_ref().is_some_and(|v| !v.to_str().is_ok_and(super::super::rules::strong_etag))
        {
            return Err(FetchFail::RangeChanged);
        }
        // Fragments are local to the player and never distinguish HTTP requests.
        let url = url.split_once('#').map_or(url, |(request, _)| request);
        let target = resp.url().as_str();
        let target = target.split_once('#').map_or(target, |(request, _)| request);
        let redirect = (target != url).then(|| target.to_owned());
        let version = RangeVersion { total, redirect, etag, modified };
        let mut pinned = self.0.lock();
        match pinned.get(url) {
            Some(old) if *old != version => Err(FetchFail::RangeChanged),
            Some(_) => Ok(()),
            None => {
                pinned.insert(url.to_owned(), version);
                Ok(())
            }
        }
    }
}

/// True when the reply is labelled a web page. A label alone is weak: PHP puts it on keys and segments too, so
/// [`fetch_vec_in`] also looks at the bytes. For a key both must say so. A segment without the label is a page when it
/// is plain text as well (`is_message`), since binary data can start with markup.
pub(crate) fn is_page_response(resp: &reqwest::Response) -> bool {
    resp.headers().get_all(CONTENT_TYPE).iter().any(|value| {
        let mime = value.as_bytes().split(|b| *b == b';').next().unwrap_or_default().trim_ascii();
        mime.eq_ignore_ascii_case(b"text/html") || mime.eq_ignore_ascii_case(b"application/xhtml+xml")
    })
}

/// Sends the request and checks the status. `Ok` means 200 for a request without `Range`, or a 206 that is the whole
/// file (issue #168), or a 206 for exactly the range asked. Anything else that is a 200 or 206 is `RangeIgnored`.
async fn open(ctx: &ReqCtx, url: &str, range: Option<(u64, u64)>) -> Result<reqwest::Response, FetchFail> {
    if range.is_some_and(|(off, len)| off.checked_add(len).is_none() || len == 0) {
        return Err(FetchFail::RangeIgnored);
    }
    let resp = ctx.send(url, range).await.map_err(FetchFail::Send)?;
    let status = resp.status().as_u16();
    match (status, range) {
        (200, None) if !resp.headers().contains_key(CONTENT_RANGE) => Ok(resp),
        (206, None) if whole_body_206(&resp) => Ok(resp),
        (206, Some((offset, length))) if interval(&resp).is_some_and(|(start, len, _)| start == offset && len == length) => Ok(resp),
        (200 | 206, _) => Err(FetchFail::RangeIgnored),
        _ => Err(FetchFail::Status(status, retry_after(&resp))),
    }
}

/// The whole body in memory, at most `cap` bytes.
pub async fn fetch_vec(ctx: &ReqCtx, url: &str, range: Option<(u64, u64)>, cap: u64) -> Result<Vec<u8>, FetchFail> {
    fetch_vec_in(ctx, url, range, cap, None, None).await
}

/// One segment of a track, its memory counted in the track's `budget` as `seq`. The body is read only while the budget
/// has room for it: for the size the reply states, else for `UNKNOWN_SEGMENT_BYTES`, and then for more as more of it
/// comes. The caller releases `seq` once the bytes are written.
pub async fn fetch_segment(
    ctx: &ReqCtx,
    url: &str,
    range: Option<(u64, u64)>,
    cap: u64,
    budget: &super::ByteBudget,
    seq: usize,
    versions: &RangeVersions,
) -> Result<Vec<u8>, FetchFail> {
    fetch_vec_in(ctx, url, range, cap, Some((budget, seq)), Some(versions)).await
}

async fn fetch_vec_in(
    ctx: &ReqCtx,
    url: &str,
    range: Option<(u64, u64)>,
    cap: u64,
    budget: Option<(&super::ByteBudget, usize)>,
    versions: Option<&RangeVersions>,
) -> Result<Vec<u8>, FetchFail> {
    let progress = budget.and_then(|(b, seq)| b.progress(seq));
    let mut resp = open(ctx, url, range).await?;
    let labelled_page = is_page_response(&resp);
    let too_big = || if labelled_page { FetchFail::Page } else { FetchFail::TooBig };
    let promised = range.map(|(_, l)| l).or_else(|| whole_body_len(&resp));
    if promised.map(|p| p > cap).unwrap_or(false) {
        return Err(too_big());
    }
    // reqwest reports remaining body length, so validate the range before consuming any bytes.
    if let (Some(_), Some(versions)) = (range, versions) {
        versions.check(url, &resp, interval(&resp).and_then(|(_, _, total)| total))?;
    }
    let size = promised.unwrap_or(cap);
    let cap = if budget.is_some() { size } else { cap };
    // What the budget counts for this body. Never less than what is in memory.
    let mut counted = promised.unwrap_or(super::UNKNOWN_SEGMENT_BYTES).min(cap);
    if let Some((b, seq)) = budget {
        b.take(seq, counted).await;
    }
    // With no stated size there is room for the largest body at once: a `Vec` that grows holds its bytes twice while it
    // moves. Pages never written are not resident. Where a phone has no such piece of address space left (32-bit), it
    // grows after all.
    let reserve = if budget.is_some() { size } else { promised.unwrap_or(0).min(cap) };
    let mut out: Vec<u8> = Vec::new();
    let _ = out.try_reserve_exact(reserve as usize);
    while let Some(chunk) = resp.chunk().await.map_err(FetchFail::Body)? {
        if (out.len() + chunk.len()) as u64 > cap {
            return Err(too_big());
        }
        if let Some((b, seq)) = budget {
            let now = (out.len() + chunk.len()) as u64;
            if now > counted {
                b.take(seq, now).await;
                counted = now;
            }
            if let Some(progress) = &progress {
                progress.store(now, std::sync::atomic::Ordering::Relaxed);
            }
            b.pay(chunk.len()).await;
        }
        out.extend_from_slice(&chunk);
    }
    if (labelled_page && starts_as_page(&out)) || (budget.is_some() && is_message(&out, true)) {
        return Err(FetchFail::Page);
    }
    if let Some(p) = promised {
        if (out.len() as u64) != p {
            return Err(FetchFail::Short);
        }
    }
    if budget.is_some() && out.is_empty() {
        return Err(FetchFail::Empty);
    }
    Ok(out)
}

/// The most that is thrown away for one download to get to the next segment of a file the server only sends whole.
const MAX_THROWN_BYTES: u64 = 128 * 1024 * 1024;
/// The files of one stream that are read at the same time: picture and sound.
const MAX_ANSWERS: usize = 2;

/// Files the server sends whole, whatever range it is asked for. The segments of a file are read one after the other from
/// one answer, so it comes over the network once and not once for every segment. Picture and sound take turns, so each
/// of their files keeps its own answer.
#[derive(Default)]
pub struct WholeFile {
    answers: tokio::sync::Mutex<Vec<Answer>>,
    thrown: std::sync::atomic::AtomicU64,
}

struct Answer {
    url: String,
    resp: reqwest::Response,
    /// Where `rest`, what has come and was not used yet, begins in the file.
    at: u64,
    rest: Vec<u8>,
}

impl WholeFile {
    /// Ends the answers, for connections that can't be used any more. What was thrown away still counts.
    pub fn hang_up(&self) {
        if let Ok(mut answers) = self.answers.try_lock() {
            answers.clear();
        }
    }

    /// Like `fetch_segment`, for `len` bytes from `from`. Only the segment next to write may ask, or the answer would be
    /// past the one before it. A request that ends early takes the answer with it, and the next one starts a new one.
    pub async fn fetch(
        &self, ctx: &ReqCtx, url: &str, (from, len): (u64, u64), cap: u64, budget: &super::ByteBudget, seq: usize,
        versions: &RangeVersions,
    ) -> Result<Vec<u8>, FetchFail> {
        if len > cap {
            return Err(FetchFail::TooBig);
        }
        let progress = budget.progress(seq);
        budget.take(seq, len).await;
        let mut answers = self.answers.lock().await;
        let open_one = answers.iter().position(|a| a.url == url).map(|i| answers.remove(i)).filter(|a| a.at <= from);
        // Known before a byte of it is paid for.
        let way = from - open_one.as_ref().map_or(0, |a| a.at);
        if self.thrown.load(std::sync::atomic::Ordering::Relaxed).saturating_add(way) > MAX_THROWN_BYTES {
            return Err(FetchFail::TooBig);
        }
        let mut answer = match open_one {
            Some(answer) => answer,
            None => {
                let resp = open(ctx, url, None).await?;
                versions.check(url, &resp, whole_body_len(&resp))?;
                let labelled_page = is_page_response(&resp);
                let mut ended = false;
                let mut answer = Answer { url: url.to_string(), resp, at: 0, rest: Vec::new() };
                // A page is told by its start, which is not in the piece that is asked for.
                while answer.rest.len() < PAGE_START_BYTES {
                    let Some(chunk) = answer.resp.chunk().await.map_err(FetchFail::Body)? else {
                        ended = true;
                        break;
                    };
                    answer.rest.extend_from_slice(&chunk);
                }
                if (labelled_page && starts_as_page(&answer.rest)) || is_message(&answer.rest, ended) {
                    return Err(FetchFail::Page);
                }
                budget.pay(answer.rest.len()).await;
                answer
            }
        };
        let mut out: Vec<u8> = Vec::new();
        let _ = out.try_reserve_exact(len as usize);
        let mut skipped = 0;
        loop {
            let skip = from.saturating_sub(answer.at).min(answer.rest.len() as u64) as usize;
            self.thrown.fetch_add(skip as u64, std::sync::atomic::Ordering::Relaxed);
            skipped += skip as u64;
            let end = skip + (len as usize - out.len()).min(answer.rest.len() - skip);
            out.extend_from_slice(&answer.rest[skip..end]);
            answer.rest.drain(..end);
            answer.at += end as u64;
            // The way to the segment counts as its progress, or a long one would look like a dead connection.
            if let Some(progress) = &progress {
                progress.store(skipped + out.len() as u64, std::sync::atomic::Ordering::Relaxed);
            }
            if out.len() as u64 == len {
                break;
            }
            let Some(chunk) = answer.resp.chunk().await.map_err(FetchFail::Body)? else { return Err(FetchFail::Short) };
            // Also for what is thrown away.
            budget.pay(chunk.len()).await;
            answer.rest.extend_from_slice(&chunk);
        }
        if answers.len() >= MAX_ANSWERS {
            answers.remove(0);
        }
        answers.push(answer);
        Ok(out)
    }
}

/// `len` bytes from `from` of a file that must be exactly `total` long. `RangeIgnored` when the server can't send a range
/// or doesn't say how long the file is; `Short` when it is another length.
pub async fn fetch_slice(ctx: &ReqCtx, url: &str, total: u64, from: u64, len: u64) -> Result<Vec<u8>, FetchFail> {
    let mut resp = open(ctx, url, Some((from, len))).await?;
    let cr = resp.headers().get(CONTENT_RANGE).and_then(|v| v.to_str().ok());
    match cr.and_then(super::super::rules::parse_content_range) {
        Some((_, _, Some(t))) if t == total => {}
        Some((_, _, Some(_))) => return Err(FetchFail::Short),
        _ => return Err(FetchFail::RangeIgnored),
    }
    let mut out: Vec<u8> = Vec::with_capacity(len as usize);
    while let Some(chunk) = resp.chunk().await.map_err(FetchFail::Body)? {
        if (out.len() + chunk.len()) as u64 > len {
            return Err(FetchFail::TooBig);
        }
        out.extend_from_slice(&chunk);
    }
    if out.len() as u64 == len { Ok(out) } else { Err(FetchFail::Short) }
}

/// A playlist as text (at most 2 MB) and the link it ended up at after redirects.
pub async fn fetch_text(ctx: &ReqCtx, url: &str) -> Result<(String, String), FetchFail> {
    let mut resp = open(ctx, url, None).await?;
    let final_url = resp.url().to_string();
    let promised = whole_body_len(&resp);
    let size = promised.unwrap_or(0);
    if size > MAX_PLAYLIST_BYTES {
        return Err(FetchFail::TooBig);
    }
    let mut out = Vec::with_capacity(size as usize);
    while let Some(chunk) = resp.chunk().await.map_err(FetchFail::Body)? {
        if (out.len() + chunk.len()) as u64 > MAX_PLAYLIST_BYTES {
            return Err(FetchFail::TooBig);
        }
        out.extend_from_slice(&chunk);
    }
    if promised.is_some_and(|size| size != out.len() as u64) { return Err(FetchFail::Short); }
    Ok((playlist_text(out)?, final_url))
}

/// How much of a labelled segment or key is read for a document marker: room for a few leading comments.
const PAGE_START_BYTES: usize = 4096;

/// True when `text` opens a web page. Only a document marker at the start counts.
fn is_document(text: &str) -> bool {
    let mut start = text.trim_start_matches('\u{feff}').trim_start();
    if let Some((_, rest)) = start.strip_prefix("<?xml ").and_then(|s| s.split_once("?>")) {
        start = rest.trim_start();
    }
    while let Some((_, rest)) = start.strip_prefix("<!--").and_then(|s| s.split_once("-->")) {
        start = rest.trim_start();
    }
    if let Some((tag, _)) = start.split_once('>') {
        let mut words = tag.split_ascii_whitespace();
        let first = words.next().unwrap_or_default();
        return first.eq_ignore_ascii_case("<html")
            || (first.eq_ignore_ascii_case("<!doctype") && words.next().is_some_and(|s| s.eq_ignore_ascii_case("html")));
    }
    false
}

/// Whether the first bytes of a body open a web page.
fn starts_as_page(body: &[u8]) -> bool {
    is_document(&String::from_utf8_lossy(&body[..body.len().min(PAGE_START_BYTES)]))
}

/// True when a server sent a page or an error message in place of a segment, whatever the label says. Only plain text
/// counts: media and encrypted bytes can start with any character, but don't go on without control bytes. `ended`:
/// `body` is all there is, so JSON can be told for sure.
fn is_message(body: &[u8], ended: bool) -> bool {
    let start = &body[..body.len().min(PAGE_START_BYTES)];
    if start.iter().any(|b| *b < 0x20 && !matches!(*b, b'\t' | b'\n' | b'\r' | 0x0c)) {
        return false;
    }
    starts_as_page(start) || if ended { is_json(body) } else { matches!(start.trim_ascii_start().first(), Some(b'{' | b'[')) }
}

/// True when all of it is one JSON object or list: an error message in place of a segment.
fn is_json(bytes: &[u8]) -> bool {
    let text = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes).trim_ascii_start();
    matches!(text.first(), Some(b'{' | b'[')) && serde_json::from_slice::<serde::de::IgnoredAny>(text).is_ok()
}

/// Decode playlist responses separately from binary segments and keys.
fn playlist_text(bytes: Vec<u8>) -> Result<String, FetchFail> {
    let text = String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned());
    // A server can label a real playlist as HTML or return a login page with a media label, so the label is not used.
    // A title inside a playlist may contain markup.
    if is_document(&text) {
        return Err(FetchFail::Page);
    }
    Ok(text)
}

/// AES-128-CBC with PKCS#7 padding (HLS `METHOD=AES-128`, whole segment). A length that is not a multiple of 16, or
/// bad padding, is `STREAM_UNSUPPORTED`.
pub fn decrypt_aes128_cbc(key: &[u8; 16], iv: &[u8; 16], mut data: Vec<u8>) -> Result<Vec<u8>, StreamError> {
    // Keep the segment within its memory reservation, even while removing padding.
    let len = Aes128CbcDec::new(&(*key).into(), &(*iv).into())
        .decrypt_padded_mut::<Pkcs7>(&mut data)
        .map_err(|_| StreamError::Unsupported)?
        .len();
    data.truncate(len);
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes::cipher::{block_padding::NoPadding, BlockEncryptMut};

    #[test]
    fn playlist_decode_reuses_valid_utf8_and_preserves_lossy_fallback() {
        let body = b"#EXTM3U\n".to_vec();
        let ptr = body.as_ptr();
        let decoded = playlist_text(body).unwrap();
        assert_eq!(decoded.as_ptr(), ptr);
        assert_eq!(playlist_text(b"#EXTM3U\n#\xff".to_vec()).unwrap(), "#EXTM3U\n#\u{fffd}");
    }

    #[test]
    fn playlist_text_rejects_web_documents_without_guessing_from_the_mime() {
        for page in [
            "<!doctype html><title>Sign in</title>",
            "\u{feff} \r\n<HTML lang='en'>",
            "<!DOCTYPE\tHTML PUBLIC 'x'>",
            "<!-- heading -->\n<!-- hint --><html>",
            "<?xml version='1.0'?><html xmlns='http://www.w3.org/1999/xhtml'>",
        ] {
            assert!(matches!(playlist_text(page.as_bytes().to_vec()), Err(FetchFail::Page)), "{page}");
        }
        for other in [
            "#EXTM3U\n#EXTINF:4,<html>\na.ts",
            "<?xml version='1.0'?><!-- <html> --><MPD/>",
            "<htmlish>", "<!DOCTYPE html5>", "", "<html", "<!DOCTYPE>html", "<!-- <html>", "><html>",
        ] {
            assert_eq!(playlist_text(other.as_bytes().to_vec()).unwrap(), other);
        }
    }

    #[test]
    fn only_a_whole_json_answer_counts_as_one() {
        for error in [&b"{\"error\":\"expired\"}\n"[..], b"\xef\xbb\xbf [1]", b"{}"] {
            assert!(is_json(error));
        }
        for other in [&b""[..], b"{\x00\x01", b"{} G", b"12", b"GET", b"\x47{}"] {
            assert!(!is_json(other));
        }
    }

    #[test]
    fn media_and_captions_are_never_taken_for_a_page() {
        for message in [&b"<!doctype html><title>Busy</title>"[..], b"\r\n<html>\n<body>", b"{\"error\": \"busy\"}"] {
            assert!(is_message(message, true) && is_message(message, false), "{message:?}");
        }
        let ts = [&b"\x47\x40\x00\x10\x00"[..], b"<html>"].concat();
        for media in [
            &ts[..], b"\0\0\0\x18ftypiso6", b"\0\0\0\x18stypmsdh", b"\0\0\0\x10moof", b"ID3\x04\0\0", b"\xff\xf1\x50\x80",
            b"WEBVTT\n\n00:01.000 --> 00:02.000\n<b>{Hi}</b>", b"<?xml version=\"1.0\"?>\n<tt><body><p>Hi</p></body></tt>", b"<tt/>",
            // Encrypted or unknown bytes that happen to begin like a message.
            b"<html>\0A", b"{\x01\x9c\x02", b"[\0\0", b"",
        ] {
            assert!(!is_message(media, true) && !is_message(media, false), "{media:?}");
        }
        assert!(!is_message(b"[1, 2", true));
    }

    type Aes128CbcEnc = cbc::Encryptor<aes::Aes128>;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    fn arr(v: Vec<u8>) -> [u8; 16] {
        let mut a = [0u8; 16];
        a.copy_from_slice(&v);
        a
    }

    #[test]
    fn nist_sp800_38a_cbc_aes128_block() {
        // NIST SP 800-38A, F.2.1 CBC-AES128.Encrypt, block 1 (no padding).
        let key = arr(hex("2b7e151628aed2a6abf7158809cf4f3c"));
        let iv = arr(hex("000102030405060708090a0b0c0d0e0f"));
        let plain = hex("6bc1bee22e409f96e93d7e117393172a");
        let cipher = hex("7649abac8119b246cee98e9b12e9197d");
        let dec = Aes128CbcDec::new(&key.into(), &iv.into()).decrypt_padded_vec_mut::<NoPadding>(&cipher).unwrap();
        assert_eq!(dec, plain);
        let enc = Aes128CbcEnc::new(&key.into(), &iv.into()).encrypt_padded_vec_mut::<NoPadding>(&plain);
        assert_eq!(enc, cipher);
    }

    #[test]
    fn round_trips_a_padded_segment() {
        let key = [7u8; 16];
        let iv = super::super::hls::iv_from_sequence(42);
        for len in [0usize, 1, 15, 16, 17, 188 * 10, 5000] {
            let plain: Vec<u8> = (0..len).map(|i| (i % 251) as u8).collect();
            let enc = Aes128CbcEnc::new(&key.into(), &iv.into()).encrypt_padded_vec_mut::<Pkcs7>(&plain);
            assert_eq!(enc.len() % 16, 0);
            let buffer = enc.as_ptr();
            let decrypted = decrypt_aes128_cbc(&key, &iv, enc).unwrap();
            assert_eq!(decrypted.as_ptr(), buffer, "segment allocation changed");
            assert_eq!(decrypted, plain, "len {len}");
        }
    }

    #[test]
    fn a_wrong_key_or_iv_does_not_give_the_plaintext() {
        let key = [1u8; 16];
        let iv = [2u8; 16];
        let plain = vec![9u8; 100];
        let enc = Aes128CbcEnc::new(&key.into(), &iv.into()).encrypt_padded_vec_mut::<Pkcs7>(&plain);
        let wrong = decrypt_aes128_cbc(&[3u8; 16], &iv, enc);
        assert!(wrong.is_err() || wrong.unwrap() != plain);
    }

    #[test]
    fn bad_padding_or_length_is_unsupported() {
        let key = arr(hex("2b7e151628aed2a6abf7158809cf4f3c"));
        let iv = arr(hex("000102030405060708090a0b0c0d0e0f"));
        // This block decrypts to the NIST plaintext, whose last byte (0x2a) is not valid PKCS#7 padding.
        let cipher = hex("7649abac8119b246cee98e9b12e9197d");
        assert_eq!(decrypt_aes128_cbc(&key, &iv, cipher.clone()), Err(StreamError::Unsupported));
        assert_eq!(decrypt_aes128_cbc(&key, &iv, cipher[..15].to_vec()), Err(StreamError::Unsupported));
        assert_eq!(decrypt_aes128_cbc(&key, &iv, Vec::new()), Err(StreamError::Unsupported));
    }

    #[test]
    fn credentials_go_to_the_origin_host_only() {
        let ctx = ReqCtx {
            client: Client::new(),
            asked_password: AskedPassword::default(),
            user_agent: Some("UA".into()),
            referer: Some("https://page.test/".into()),
            origin: None,
            cookie: Some("sid=1".into()),
            host_cookies: Vec::new(),
            auth: Some(("u".into(), "p".into())),
            origin_host: "cdn.test".into(),
            origin_https: true,
            origin_port: Some(443),
        };
        let same = ctx.request("https://cdn.test/a.ts", None).build().unwrap();
        assert!(same.headers().get(COOKIE).is_some());
        assert!(same.headers().get(reqwest::header::AUTHORIZATION).is_some());
        let other = ctx.request("https://other.test/a.ts", Some((10, 20))).build().unwrap();
        assert!(other.headers().get(COOKIE).is_none());
        assert!(other.headers().get(reqwest::header::AUTHORIZATION).is_none());
        assert!(other.headers().get(USER_AGENT).is_some());
        assert_eq!(other.headers().get(RANGE).unwrap(), "bytes=10-29");
        // The same host over plain http, where anyone on the network can read it, and another service on another port.
        for elsewhere in ["http://cdn.test/a.ts", "http://cdn.test:443/a.ts", "https://cdn.test:8443/a.ts"] {
            let req = ctx.request(elsewhere, None).build().unwrap();
            assert!(req.headers().get(reqwest::header::AUTHORIZATION).is_none(), "{elsewhere}");
        }
        let named_port = ctx.request("https://CDN.test:443/a.ts", None).build().unwrap();
        assert!(named_port.headers().get(reqwest::header::AUTHORIZATION).is_some());
    }

    #[tokio::test]
    async fn partial_replies_must_cover_exactly_the_bytes_promised() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/media", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for (range, tag, body) in [
                ("2-3/3", "a", "ok"),
                ("2-3/4\r\nContent-Range: bytes 0-1/4", "a", "ok"),
                ("0-3/4", "a", "ab"),
                ("0-1/4", "a\"\r\nETag: \"b", "ab"),
                ("0-1/4", "weak", "ab"),
                ("0-1/4", "a", "ab"),
                ("2-3/4", "b", "cd"),
                ("2-3/4", "b", "cd"),
                ("2-3/5", "a", "cd"),
                ("2-3/4", "a", "cd"),
                ("2-3/4", "a", "cd"),
            ] {
                let (mut conn, _) = listener.accept().await.unwrap();
                conn.read(&mut [0; 1024]).await.unwrap();
                let length = if range == "0-3/4" { "" } else { "Content-Length: 2\r\n" };
                let strength = if tag == "weak" { "W/" } else { "" };
                let reply = format!("HTTP/1.1 206 Partial Content\r\n{length}Content-Range: bytes {range}\r\nETag: {strength}\"{tag}\"\r\nConnection: close\r\n\r\n{body}");
                conn.write_all(reply.as_bytes()).await.unwrap();
            }
        });
        let ctx = ctx_with(&[]);
        for range in [(0, 0), (u64::MAX, 2), (2, 2), (2, 2)] {
            assert!(matches!(fetch_vec(&ctx, &url, Some(range), 16).await, Err(FetchFail::RangeIgnored)));
        }
        assert!(matches!(fetch_vec(&ctx, &url, None, 16).await, Err(FetchFail::Short)));
        let versions = RangeVersions::default();
        let read = |offset| fetch_vec_in(&ctx, &url, Some((offset, 2)), 16, None, Some(&versions));
        assert!(matches!(read(0).await, Err(FetchFail::RangeChanged)));
        assert!(matches!(read(0).await, Err(FetchFail::RangeChanged)));
        assert_eq!(read(0).await.unwrap(), b"ab");
        let fragment = format!("{url}#second");
        assert!(matches!(fetch_vec_in(&ctx, &fragment, Some((2, 2)), 16, None, Some(&versions)).await, Err(FetchFail::RangeChanged)));
        assert!(matches!(read(2).await, Err(FetchFail::RangeChanged)));
        assert!(matches!(read(2).await, Err(FetchFail::RangeChanged)));
        assert_eq!(fetch_vec_in(&ctx, &fragment, Some((2, 2)), 16, None, Some(&versions)).await.unwrap(), b"cd");
        assert_eq!(read(2).await.unwrap(), b"cd");
        server.await.unwrap();
    }

    fn ctx_with(host_cookies: &[(&str, &str)]) -> ReqCtx {
        ReqCtx {
            client: Client::new(),
            asked_password: AskedPassword::default(),
            user_agent: Some("UA".into()),
            referer: Some("https://page.test/v/1".into()),
            origin: Some("https://page.test".into()),
            cookie: Some("playlist=1".into()),
            host_cookies: host_cookies.iter().map(|&pair| pair.into()).collect(),
            auth: None,
            origin_host: "cdn.test".into(),
            origin_https: true,
            origin_port: Some(443),
        }
    }

    fn cookie_of(ctx: &ReqCtx, url: &str) -> Option<String> {
        ctx.request(url, None).build().unwrap().headers().get(COOKIE).map(|v| v.to_str().unwrap().to_string())
    }

    #[test]
    fn every_request_carries_referer_origin_and_user_agent() {
        let ctx = ctx_with(&[]);
        for url in ["https://cdn.test/a.m3u8", "https://keys.other.test/k", "https://seg.third.test/1.ts"] {
            let req = ctx.request(url, None).build().unwrap();
            assert_eq!(req.headers().get(REFERER).unwrap(), "https://page.test/v/1", "{url}");
            assert_eq!(req.headers().get(ORIGIN).unwrap(), "https://page.test", "{url}");
            assert_eq!(req.headers().get(USER_AGENT).unwrap(), "UA", "{url}");
        }
    }

    #[test]
    fn each_host_gets_its_own_cookie() {
        let ctx = ctx_with(&[("cdn.test", "a=1"), ("keys.other.test", "k=2"), ("third.test", "t=3")]);
        // An exact entry wins over the playlist link's own cookie.
        assert_eq!(cookie_of(&ctx, "https://cdn.test/a.m3u8").as_deref(), Some("a=1"));
        assert_eq!(cookie_of(&ctx, "https://keys.other.test/key").as_deref(), Some("k=2"));
        // A subdomain takes the cookie of its parent domain, not of a sibling or a look-alike.
        assert_eq!(cookie_of(&ctx, "https://seg7.third.test/1.ts").as_deref(), Some("t=3"));
        assert_eq!(cookie_of(&ctx, "https://other.test/1.ts"), None);
        assert_eq!(cookie_of(&ctx, "https://evilthird.test/1.ts"), None);
    }

    #[test]
    fn a_piece_on_a_sister_host_gets_the_sites_cookie_and_none_of_one_host_and_none_over_http() {
        let mut ctx = ctx_with(&[]);
        let of = |host: &str, cookie: &str, host_only: bool| HostCookie {
            host_only: Some(host_only),
            secure: true,
            path: Some("/".into()),
            ..HostCookie::from((host, cookie))
        };
        ctx.host_cookies = vec![of("cdn.test", "all=1", false), of("cdn.test", "only=2", true)];
        assert_eq!(cookie_of(&ctx, "https://cdn.test/a.m3u8").as_deref(), Some("all=1; only=2"));
        assert_eq!(cookie_of(&ctx, "https://seg.cdn.test/1.ts").as_deref(), Some("all=1"));
        assert_eq!(cookie_of(&ctx, "http://seg.cdn.test/1.ts"), None);
        // The playlist link's own header came from https: a piece named over http on the same host goes without it.
        assert_eq!(cookie_of(&ctx, "http://cdn.test/1.ts"), None);
        assert_eq!(cookie_of(&ctx_with(&[]), "http://cdn.test/1.ts"), None);
    }

    #[test]
    fn playlist_cookie_goes_to_the_playlist_host_only_and_nearest_domain_wins() {
        let ctx = ctx_with(&[("test", "wide=1"), ("seg.test", "narrow=2")]);
        assert_eq!(cookie_of(&ctx, "https://a.seg.test/1.ts").as_deref(), Some("narrow=2"));
        assert_eq!(cookie_of(&ctx, "https://x.test/1.ts").as_deref(), Some("wide=1"));
        let ctx = ctx_with(&[]);
        assert_eq!(cookie_of(&ctx, "https://cdn.test/a.m3u8").as_deref(), Some("playlist=1"));
        assert_eq!(cookie_of(&ctx, "https://other.test/1.ts"), None);
    }
}
