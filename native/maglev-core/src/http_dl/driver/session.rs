//! A download the site stopped for you: a check that a person is there, a sign-in, or a web page in place of the file
//! (model: specs/link-downloads/PassedCheck.tla). Maglev answers none of them. You do it on the site's own page in
//! Maglev's browser, and the download then asks its own link again with the session the site gave you.

use super::*;

/// Noes from the site since the last saved byte before Maglev stops asking.
const MAX_TRIES: u8 = 3;

/// How much of a web page is read to tell a check from any other page, and for how long.
const MARKS_IN: usize = 8 * 1024;
const MARKS_WAIT: Duration = Duration::from_secs(5);

/// What a site sent when it stopped the download. It only picks the words and the button.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WaitFor {
    Check,
    Page,
}

impl WaitFor {
    pub(super) fn info(self, status: Option<u16>) -> DlErrInfo {
        let (code, message) = match self {
            WaitFor::Check => ("SITE_CHECK", CHECK_COPY),
            WaitFor::Page => ("PAGE_INSTEAD", PAGE_COPY),
        };
        DlErrInfo { code: code.to_string(), message: message.to_string(), http_status: status }
    }
}

pub(super) const CHECK_COPY: &str = "This site wants to check that you're a person.";
pub(super) const PAGE_COPY: &str = "The site sent a web page instead of the file.";
/// How long a server is left alone that was too busy to answer and named no time. Every page you load would ask it again.
const BUSY_WAIT: Duration = Duration::from_secs(30);
/// The least time it is left alone, also when it named 0: a page that reloads itself would ask it each time.
const BUSY_LEAST: Duration = Duration::from_secs(5);
const NOT_NOW: &str = "This download can't be asked again with that session";

/// What `mark_check` found in a page, kept with the answer: the page can be read only once, and a saved password asks first.
#[derive(Clone, Copy)]
struct Looked(bool);

#[derive(Clone, Copy)]
struct ManifestPrefix;

// A playlist must be the document itself. A player page quoting manifest text is still a page.
fn manifest_prefix(bytes: &[u8]) -> bool {
    let text = String::from_utf8_lossy(bytes);
    let root = text.trim_start_matches('\u{feff}').trim_start();
    if let Some(rest) = root.strip_prefix("#EXTM3U") {
        return rest.starts_with(char::is_whitespace) && rest.lines().any(|l| l.trim_start().starts_with("#EXT-X-"));
    }
    stream::detect(root).is_ok()
}

/// Keep the inspected bytes with this response only. A chunk that crosses
/// the inspection limit can be returned by slicing its existing storage.
#[derive(Clone)]
pub(super) struct ProbePrefix(pub [bytes::Bytes; 2]);

fn is_sniffable_manifest_mime(status: u16, h: &Headers) -> bool {
    let mime = h.content_type.as_deref().unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    // mark_check already inspected full HTML responses. On a 206, body proof
    // precedes classify_probe's page verdict, so a login page still stays a page.
    let partial_page = status == 206 && crate::http_dl::rules::is_page(h.content_type.as_deref());
    partial_page
        || matches!(
            mime.as_str(),
            "" | "text/plain" | "text/xml" | "application/xml" | "application/octet-stream" | "binary/octet-stream"
        )
}

/// Some servers expand the requested byte to a larger range. Only a prefix of the
/// original document can prove a manifest, and a normal one-byte reply proves nothing.
fn manifest_limit(status: u16, h: &Headers) -> usize {
    const MAX: u64 = 4096;
    if status == 200 { return MAX as usize; }
    if status != 206 { return 0; }
    let Some((Some(0), Some(end), total)) = h.content_range.as_deref().and_then(crate::http_dl::rules::parse_content_range) else {
        return 0;
    };
    let Some(len) = end.checked_add(1) else { return 0 };
    if len < 5 || total.is_some_and(|size| size < len) || h.content_length.is_some_and(|size| size != len) {
        return 0;
    }
    len.min(MAX) as usize
}

/// Returns the short prefix length (1..=4) for a compliant 1-byte HTTP 206 reply
/// carrying a sniffable MIME type whose total size could hold a manifest, else 0.
fn short_206_sniff_limit(status: u16, h: &Headers) -> usize {
    if h.check || status != 206 || !is_sniffable_manifest_mime(status, h) {
        return 0;
    }
    let Some((Some(0), Some(end), total)) = h.content_range.as_deref().and_then(crate::http_dl::rules::parse_content_range) else {
        return 0;
    };
    let Some(len) = end.checked_add(1) else { return 0 };
    if len >= 5 || total.is_some_and(|size| size < 5) || h.content_length.is_some_and(|size| size != len) {
        return 0;
    }
    len as usize
}

/// Reads the returned byte(s) of a compliant 1-byte HTTP 206 reply and requests a
/// bounded prefix follow-up only if the leading byte can begin a manifest or page.
pub(super) async fn wants_manifest_prefix(resp: &mut reqwest::Response, h: &Headers) -> bool {
    let limit = short_206_sniff_limit(resp.status().as_u16(), h);
    if limit == 0 {
        return false;
    }
    let mut prefix = Vec::with_capacity(limit);
    let _ = tokio::time::timeout(Duration::from_millis(250), async {
        while prefix.len() < limit {
            let Ok(Some(chunk)) = resp.chunk().await else { break };
            let take = chunk.len().min(limit - prefix.len());
            prefix.extend_from_slice(&chunk[..take]);
        }
    })
    .await;
    if prefix.is_empty() {
        return false;
    }
    match prefix.iter().find(|b| !b.is_ascii_whitespace()) {
        Some(&first) => matches!(first, b'#' | b'<' | 0xef),
        None => true,
    }
}

/// Keep the one-byte range contract. Some servers ignore it and send an entire playlist.
pub(super) async fn probe_manifest(resp: &mut reqwest::Response, h: &Headers) -> bool {
    let status = resp.status().as_u16();
    let limit = manifest_limit(status, h);
    if h.check || limit == 0 { return false; }
    if resp.extensions().get::<ManifestPrefix>().is_some() { return true; }
    if !is_sniffable_manifest_mime(status, h) {
        return false;
    }
    let mut prefix = Vec::new();
    let mut rest = bytes::Bytes::new();
    let _ = tokio::time::timeout(Duration::from_millis(250), async {
        while prefix.len() < limit {
            let Ok(Some(chunk)) = resp.chunk().await else { break };
            let take = chunk.len().min(limit - prefix.len());
            prefix.extend_from_slice(&chunk[..take]);
            if take < chunk.len() {
                rest = chunk.slice(take..);
            }
            if manifest_prefix(&prefix) { break; }
            if let Some(&first) = prefix.iter().find(|b| !b.is_ascii_whitespace()) {
                if !matches!(first, b'#' | b'<' | 0xef) { break; }
            }
        }
    }).await;
    if manifest_prefix(&prefix) { return true; }
    if !prefix.is_empty() {
        resp.extensions_mut().insert(ProbePrefix([prefix.into(), rest]));
    }
    false
}

#[cfg(test)]
mod manifest_tests {
    use super::*;

    #[tokio::test]
    async fn extensionless_probe_sees_plain_and_mislabeled_manifests_but_leaves_pages_alone() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let client = Client::new();
        let hls = "#EXTM3U\n#EXT-X-VERSION:3";
        let dash = "<?xml version='1.0'?><MPD type='static'/>";
        let page = "<html><script>let example='<MPD>'</script></html>";
        for (status, mime, document, playlist) in [
            (200, "text/plain", hls, true),
            (200, "text/html", dash, true),
            (200, "text/html", page, false),
            (206, "application/octet-stream", hls, true),
            (206, "text/html", dash, true),
            (206, "text/html", page, false),
        ] {
            let range = if status == 206 {
                format!("Content-Range: bytes 0-{}/999\r\n", document.len() - 1)
            } else {
                String::new()
            };
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}/watch", listener.local_addr().unwrap());
            let server = tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = [0; 1024];
                let _ = socket.read(&mut buf).await.unwrap();
                socket.write_all(format!("HTTP/1.1 {status} OK\r\n{range}Content-Type: {mime}\r\nConnection: close\r\n\r\n{document}").as_bytes()).await.unwrap();
            });
            let result = probe_request(&client, &url, None, &LinkHeaders::default()).await;
            server.await.unwrap();
            if playlist {
                assert!(matches!(result, Err(ProbeFail::Playlist)));
            } else {
                assert!(matches!(result, Err(ProbeFail::Html)));
            }
        }
    }

    #[test]
    fn only_verified_initial_ranges_can_supply_manifest_evidence() {
        let mut h = Headers::default();
        for range in ["bytes 1-60/100", "bytes 0-40/40", "bytes 0-0/100", "bytes */10", "bytes 0-18446744073709551615/*", "bad"] {
            h.content_range = Some(range.into());
            assert_eq!(manifest_limit(206, &h), 0, "{range}");
        }
        h.content_range = Some("bytes 0-40/100".into());
        assert_eq!(manifest_limit(206, &h), 41);
        assert_eq!(manifest_limit(403, &h), 0);
        h.content_length = Some(40);
        assert_eq!(manifest_limit(206, &h), 0);
        h.content_range = Some("bytes 0-5000/*".into());
        h.content_length = None;
        assert_eq!(manifest_limit(206, &h), 4096);
    }

    #[test]
    fn only_manifest_documents_match() {
        assert!(manifest_prefix(b"\xef\xbb\xbf#EXTM3U\r\n#EXT-X-VERSION:3"));
        assert!(manifest_prefix(b"<?xml version='1.0'?> <!-- note --> <MPD type='static'>"));
        for body in ["<html><MPD></html>", "<MPData>", "#EXTM3U\n#EXTINF:5,Song", "#EXTM3Ujunk\n#EXT-X-", "<!--<MPD>"] {
            assert!(!manifest_prefix(body.as_bytes()), "{body}");
        }
    }

    #[test]
    fn short_206_gate_only_accepts_compliant_sniffable_replies() {
        let mut h = Headers { content_type: Some("text/html; charset=utf-8".into()), ..Default::default() };
        for range in ["bytes 0-0/100", "bytes 0-0/*", "bytes 0-3/100"] {
            h.content_range = Some(range.into());
            assert!(short_206_sniff_limit(206, &h) > 0, "{range}");
        }
        for range in ["bytes 0-0/4", "bytes 0-4/100", "bytes 0-40/100", "bytes 1-1/100", "bytes */100", "bad"] {
            h.content_range = Some(range.into());
            assert_eq!(short_206_sniff_limit(206, &h), 0, "{range}");
        }
        h.content_range = Some("bytes 0-0/100".into());
        assert_eq!(short_206_sniff_limit(200, &h), 0);
        h.content_length = Some(2);
        assert_eq!(short_206_sniff_limit(206, &h), 0);
        h.content_length = Some(1);
        assert_eq!(short_206_sniff_limit(206, &h), 1);
        h.check = true;
        assert_eq!(short_206_sniff_limit(206, &h), 0);
        h.check = false;
        for ct in [
            None,
            Some(""),
            Some("text/plain"),
            Some("text/xml"),
            Some("application/xml"),
            Some("application/octet-stream"),
            Some("binary/octet-stream"),
            Some("text/html"),
            Some("application/xhtml+xml"),
        ] {
            h.content_type = ct.map(str::to_string);
            assert_eq!(short_206_sniff_limit(206, &h), 1, "{ct:?}");
        }
        for ct in ["video/mp4", "application/zip", "application/vnd.apple.mpegurl", "image/png"] {
            h.content_type = Some(ct.into());
            assert_eq!(short_206_sniff_limit(206, &h), 0, "{ct}");
        }
    }

    #[tokio::test]
    async fn compliant_1byte_206_probe_sniffs_prefix_fallback_and_skips_binary() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        async fn run_case(mime: &str, body: &'static [u8], path: &str) -> (Result<ProbeReply, ProbeFail>, usize) {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}{path}", listener.local_addr().unwrap());
            let hits = Arc::new(AtomicUsize::new(0));
            let server_hits = Arc::clone(&hits);
            let mime = mime.to_string();
            let server = tokio::spawn(async move {
                while let Ok((mut socket, _)) = listener.accept().await {
                    let mut buf = [0; 2048];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    if n == 0 {
                        continue;
                    }
                    server_hits.fetch_add(1, Ordering::SeqCst);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let end = if req.contains("range: bytes=0-0") || req.contains("Range: bytes=0-0") {
                        0
                    } else {
                        (body.len() - 1).min(4095)
                    };
                    let slice = &body[..=end];
                    let head = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-{end}/{}\r\nContent-Length: {}\r\nContent-Type: {mime}\r\nConnection: close\r\n\r\n",
                        body.len(),
                        slice.len(),
                    );
                    let _ = socket.write_all(head.as_bytes()).await;
                    let _ = socket.write_all(slice).await;
                }
            });
            let client = Client::new();
            let result = probe_request(&client, &url, None, &LinkHeaders::default()).await;
            server.abort();
            (result, hits.load(Ordering::SeqCst))
        }

        let hls: &[u8] = b"#EXTM3U\n#EXT-X-VERSION:3\n";
        let bom_hls: &[u8] = b"\xef\xbb\xbf#EXTM3U\r\n#EXT-X-VERSION:3\r\n";
        let ws_hls: &[u8] = b"  #EXTM3U\n#EXT-X-VERSION:3\n";
        let dash: &[u8] = b"<?xml version='1.0'?><MPD type='static'/>";
        let page: &[u8] = b"<html><body>Sign in</body></html>";
        let check: &[u8] = b"<html><script>window._cf_chl_opt = {};</script></html>";
        let binary: &[u8] = b"PK\x03\x04\x14\x00\x00\x00binary-zip-payload";

        let (res, hits) = run_case("application/octet-stream", hls, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/plain", bom_hls, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/plain", ws_hls, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("application/octet-stream", dash, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/html; charset=utf-8", hls, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/html", dash, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Playlist)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/html", page, "/master.m3u8").await;
        assert!(matches!(res, Err(ProbeFail::Html)));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("text/html", check, "/watch").await;
        assert!(matches!(res, Err(ProbeFail::Check(206))));
        assert_eq!(hits, 2);

        let (res, hits) = run_case("application/octet-stream", binary, "/download").await;
        assert!(res.is_ok());
        assert_eq!(hits, 1, "binary file must skip the prefix follow-up request");
    }

    #[tokio::test]
    async fn compliant_1byte_206_falls_back_cleanly_when_prefix_followup_fails() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/script", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            // First request: compliant 1-byte 206 starting with '#'.
            let (mut s1, _) = listener.accept().await.unwrap();
            let mut buf = [0; 1024];
            let _ = s1.read(&mut buf).await.unwrap();
            s1.write_all(
                b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-0/100\r\nContent-Length: 1\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n#",
            )
            .await
            .unwrap();
            // Second request: drop connection immediately to simulate network error.
            let (s2, _) = listener.accept().await.unwrap();
            drop(s2);
        });
        let client = Client::new();
        let result = probe_request(&client, &url, None, &LinkHeaders::default()).await;
        server.await.unwrap();
        assert!(result.is_ok(), "direct download must succeed when follow-up fails");
    }
}

/// Marks an answer whose page is a known check. Only an answer that is a web page is read, and none of it is kept: a
/// page is never the file, so nothing else wants its body.
pub(super) async fn mark_check(resp: &mut reqwest::Response, status: u16, h: &mut Headers) {
    mark_check_inner(resp, status, h, false).await;
}

/// Inspects a follow-up HTML prefix response (including HTTP 206) for bot-check markers,
/// reusing any prefix bytes already read by `probe_manifest`.
pub(super) async fn mark_check_prefix(resp: &mut reqwest::Response, status: u16, h: &mut Headers) {
    mark_check_inner(resp, status, h, true).await;
}

async fn mark_check_inner(resp: &mut reqwest::Response, status: u16, h: &mut Headers, allow_partial: bool) {
    if let Some(Looked(check)) = resp.extensions().get::<Looked>().copied() {
        h.check = check;
        return;
    }
    let check_status = matches!(status, 200 | 401 | 403 | 429 | 503) || (allow_partial && status == 206);
    if h.check || !check_status || !crate::http_dl::rules::is_page(h.content_type.as_deref()) {
        return;
    }
    let mut start = Vec::new();
    if let Some(ProbePrefix([a, b])) = resp.extensions_mut().remove::<ProbePrefix>() {
        for slice in [&a, &b] {
            let take = slice.len().min(MARKS_IN.saturating_sub(start.len()));
            start.extend_from_slice(&slice[..take]);
        }
    }
    let _ = tokio::time::timeout(MARKS_WAIT, async {
        while start.len() < MARKS_IN {
            match resp.chunk().await {
                Ok(Some(c)) => start.extend_from_slice(&c[..c.len().min(MARKS_IN - start.len())]),
                _ => break,
            }
        }
    })
    .await;
    start.truncate(MARKS_IN);
    h.check = crate::http_dl::rules::is_check_page(&String::from_utf8_lossy(&start));
    if !h.check && status == 200 && manifest_prefix(&start) {
        resp.extensions_mut().insert(ManifestPrefix);
    }
    resp.extensions_mut().insert(Looked(h.check));
}

/// Did the browser find this link as a file on a page? A page in its place is then worth one look by you; a link you
/// pasted that opens a page is just a page.
fn found_on_page(r: &DlRecord) -> bool {
    takes_session(r) && r.page_url.as_deref().is_some_and(|p| safe_url(p) != safe_url(&r.url))
}

/// Can this download use the browser's normal session at all? A video-site read and a debrid job fetch their own fresh
/// link. A private tab's session stays with that tab. A link that lost its secret to a restart is no longer the link.
pub(super) fn takes_session(r: &DlRecord) -> bool {
    !r.from_read && !r.secret_link && !r.private_tab && !r.link_cut && !r.link_login
}

/// Bytes, and a stream's pieces.
fn progress(r: &DlRecord) -> u64 {
    r.held + r.stream.as_ref().map_or(0, |s| s.segments_done as u64)
}

/// What the link's own site gets of these cookies, and the host its last redirect ended on: each cookie of each of the
/// two, in one order. Only a change here can change the site's answer. The rest of the page's cookies (an advertiser's
/// changes on every load) say nothing about it.
fn sent_to(r: &DlRecord, cookie: Option<&str>, jar: &[HostCookie]) -> Vec<String> {
    let (host, https) = (host_lower(&r.url), is_https(&r.url));
    let mut out = Vec::new();
    for url in std::iter::once(r.url.as_str()).chain(r.final_url.as_deref()) {
        let sent = pick_cookie(jar, cookie, &host, https, url).unwrap_or_default();
        out.extend(sent.split(';').map(str::trim).filter(|p| !p.is_empty()).map(|p| format!("{} {p}", host_lower(url))));
    }
    out.sort();
    out.dedup();
    out
}

/// Did the site itself say no to the session? Without its answer, or with one that says only that it is busy, nothing was
/// learned about the session. Nor with an address in your own network: a Wi-Fi with a sign-in page answers so for the
/// site. The browser's strip has the same list (`saidNo` in utils/browser/sessionHandOff.ts).
pub(super) fn is_a_no(e: &EngineError) -> bool {
    match e.code {
        ErrorCode::SiteCheck
        | ErrorCode::AuthRequired
        | ErrorCode::LinkRefused
        | ErrorCode::NotAFile
        | ErrorCode::PageInstead
        | ErrorCode::FileChanged
        | ErrorCode::AddAgain
        | ErrorCode::IsStream
        | ErrorCode::StreamProtected
        | ErrorCode::StreamLive
        | ErrorCode::StreamUnsupported
        | ErrorCode::SharePrivate
        | ErrorCode::ShareNotAFile
        | ErrorCode::ShareFolder
        | ErrorCode::ShareGone
        | ErrorCode::ShareChanged => true,
        ErrorCode::HttpStatus => !matches!(e.http_status, None | Some(408 | 429 | 500..=599)),
        _ => false,
    }
}

/// How long the link is left alone after this answer. Too busy, or a Wi-Fi's sign-in page in between, says nothing about
/// the session and would say the same at once. With no network, or one you ruled out, the server wasn't troubled. A server
/// of your own (`own`: you let this download reach your network) answers for itself when it leads to another device: no
/// wait changes that, so none is named.
pub(super) fn wait_after(e: &EngineError, own: bool) -> Option<Duration> {
    let busy = match e.code {
        ErrorCode::HttpStatus | ErrorCode::ShareQuota => !is_a_no(e),
        ErrorCode::LocalRedirect | ErrorCode::LanAddress => !own,
        _ => false,
    };
    busy.then(|| e.retry_after_secs.map_or(BUSY_WAIT, |s| Duration::from_secs(s).max(BUSY_LEAST)))
}

/// The error of a link that was asked again. For a session it keeps how long a busy server wants to be left alone.
pub(super) fn answer_error(f: ProbeFail, session: bool) -> EngineError {
    let wait = match &f {
        ProbeFail::Status(_, w) if session => *w,
        _ => None,
    };
    let mut e = probe_error(f);
    e.retry_after_secs = wait.map(|w| w.as_secs());
    e
}

/// Where a download stands with the browser's session. Memory only, like the session itself. A saved password's question and
/// try keep to the busy time as well.
#[derive(Default)]
pub(super) struct SessionAsks {
    /// One try is on the network.
    asking: bool,
    /// The open of the site's page that asked last.
    open: Option<String>,
    /// You opened the page again, which allows one more ask that isn't counted.
    more: bool,
    /// A busy server is left alone until then.
    not_before: Option<Instant>,
}

/// An error while a busy server wants to be left alone until `not_before`, with the time left.
pub(super) fn left_alone(not_before: Option<Instant>) -> Result<(), EngineError> {
    let left = not_before.map_or(Duration::ZERO, |t| t.saturating_duration_since(Instant::now()));
    if left.is_zero() {
        return Ok(());
    }
    let secs = left.as_secs_f64().ceil() as u64;
    Err(EngineError { retry_after_secs: Some(secs), ..EngineError::http_status(503, BUSY_PROBE_COPY) })
}

impl SessionAsks {
    pub(super) fn left_alone(&self) -> Result<(), EngineError> {
        left_alone(self.not_before)
    }

    /// The download took a link or a session: what was allowed for the last wait is gone.
    pub(super) fn done(&mut self) {
        self.more = false;
        self.not_before = None;
    }
}

/// The link that is asked and the session it is asked with.
struct Asked {
    url: String,
    cookie: Option<String>,
    host_cookies: Vec<HostCookie>,
    user_agent: Option<String>,
    /// You tapped for it.
    tap: bool,
    /// You let this download reach a device on your network.
    own: bool,
    /// What the site asked for when it said no to this try.
    asked_password: AskedPassword,
}

/// Frees the one try when the call ends, also when it is dropped half way.
struct Asking<'a> {
    downloads: &'a Downloads,
    id: &'a str,
}

impl Drop for Asking<'_> {
    fn drop(&mut self) {
        self.downloads.update(self.id, |_, l| l.session.asking = false);
    }
}

/// The site's noes since the last saved byte: new bytes start the count again.
fn tries(r: &DlRecord) -> u8 {
    if progress(r) > r.session_held { 0 } else { r.session_tries }
}

/// The snapshot's `session_wait`: "open" while the browser's session may be tried, "over" after
/// the last no, when only opening the page again allows one more. None where no session helps, also when the site asks for
/// a name and password itself: the browser keeps that password, so signing in there would never start the download.
pub(super) fn session_wait(r: &DlRecord) -> Option<&'static str> {
    let stopped = r
        .error
        .as_ref()
        .is_some_and(|e| match e.code.as_str() {
            "AUTH_REQUIRED" => !r.asks_password,
            code => matches!(code, "SITE_CHECK" | "PAGE_INSTEAD" | "LINK_REFUSED"),
        });
    if r.state != State::NeedsLink || !stopped || !takes_session(r) || r.unproven_whole {
        return None;
    }
    Some(if tries(r) < MAX_TRIES { "open" } else { "over" })
}

impl Downloads {
    /// The site stopped a running download or its probe. It waits for you with its bytes.
    pub(super) fn wait_for_you(self: &Arc<Self>, id: &str, why: WaitFor, status: Option<u16>) {
        self.dispatch_if(id, None, None, |r, l| {
            let ev = match r.state {
                State::Resolving => Event::ProbeAuth,
                State::Downloading => Event::Auth,
                _ => return None,
            };
            // A video-site read or a debrid job gets a fresh link by itself, which a refused link asks for.
            let own_way = r.from_read || r.secret_link;
            // One that ran with a saved password and that no session can go with has no way past a check, and any link of
            // this site would only meet the sign-in again. So it waits for that, and the name is there once the check is gone.
            let signs_in = why == WaitFor::Check && !own_way && l.sign_in.is_some() && !takes_session(r);
            r.status = match why {
                WaitFor::Check if own_way => Some(403),
                WaitFor::Check if signs_in => Some(401),
                _ => status,
            };
            r.wait_for = if own_way || signs_in { None } else { Some(why) };
            Some(ev)
        });
    }

    /// A web page came in place of the file. True when the download waits for you: the browser found the link as a file, so
    /// the page may be a sign-in. False: a real page, or a resume that waits as an expired link, as before. That goes for a
    /// stream too: one you pasted was found on no page, so there is none to look at.
    pub(super) fn page_waits(self: &Arc<Self>, id: &str) -> bool {
        let waits = self.update(id, |r, _| found_on_page(r)).unwrap_or(false);
        if waits {
            self.wait_for_you(id, WaitFor::Page, None);
        }
        waits
    }

    /// Asks the download's own link again with the browser's session (`options.session`).
    pub(super) async fn refresh_session(
        self: &Arc<Self>, id: &str, mut opts: DownloadOptions, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<(), EngineError> {
        let asked = self.claim_session(id, &mut opts)?;
        let _asking = Asking { downloads: self.as_ref(), id };
        match self.refresh_with(id, &asked.url, opts, current).await {
            Err(e) => Err(self.session_refused(id, &asked, e)),
            ok => ok,
        }
    }

    /// Claims the one try in one step under the list's lock, before the network is asked: the download still waits, no
    /// other try is on its way, and the link's site would get something it has not said no to, or you opened the page
    /// again. After the last no it takes both, or that one more ask would be gone at the first page of a sign-in. Your
    /// tap needs neither: a sign-in can change nothing Maglev sees. A busy server's time holds for all of them.
    /// Nothing is counted here: only the site's answer can be a no.
    fn claim_session(&self, id: &str, opts: &mut DownloadOptions) -> Result<Asked, EngineError> {
        let open = opts.session_open.take();
        let tap = opts.session_tap;
        // Only what a session is. The rest of a refresh's options don't belong to this.
        *opts = DownloadOptions { headers: Some(opts.headers.take().unwrap_or_default()), session: true, ..Default::default() };
        let h = opts.headers.as_mut().expect("set above");
        let not_now = || EngineError::new(ErrorCode::InvalidState, NOT_NOW);
        self.update(id, |r, l| {
            if l.session.asking {
                return Err(not_now());
            }
            let over = match session_wait(r) {
                Some("open") => false,
                Some(_) => true,
                None => return Err(not_now()),
            };
            if open.is_some() && open != l.session.open {
                l.session.more = l.session.open.is_some() || tries(r) > 0;
                l.session.open = open;
            }
            // What the browser sent when it found the file stays: a player inside the page has its own referer, and
            // the app now knows the page alone. After a restart nothing is left of it, and the page's has to do.
            if l.user_agent.is_some() {
                h.referer = l.referer.clone();
                h.origin = l.origin.clone();
                h.retry_origin = l.retry_origin.clone();
            }
            h.user_agent = h.user_agent.take().or_else(|| l.user_agent.clone());
            let jar = h.host_cookies();
            let changed = h.user_agent != l.user_agent
                || sent_to(r, h.cookie.as_deref(), &jar) != sent_to(r, l.cookie.as_deref(), &l.host_cookies);
            let more = l.session.more;
            if !tap && !(if over { changed && more } else { changed || more }) {
                return Err(not_now());
            }
            l.session.left_alone()?;
            l.session.asking = true;
            Ok(Asked {
                url: r.url.clone(),
                cookie: h.cookie.clone(),
                host_cookies: jar,
                user_agent: h.user_agent.clone(),
                tap,
                own: r.allow_lan,
                asked_password: h.asked_password.clone(),
            })
        })
        .unwrap_or_else(|| Err(EngineError::not_found()))
    }

    /// The error of an answer to a saved password's question or try. A busy server is left alone from then on, for as long as
    /// after a try with a session.
    pub(super) fn note_busy(&self, id: &str, url: &str, f: ProbeFail) -> EngineError {
        let mut out = answer_error(f, true);
        self.update(id, |r, l| {
            let wait = wait_after(&out, r.allow_lan);
            out.retry_after_secs = wait.map(|w| w.as_secs());
            // A link you gave meanwhile has its own wait.
            if let Some(wait) = wait.filter(|_| r.state == State::NeedsLink && r.url == url) {
                l.session.not_before = Some(Instant::now() + wait);
            }
        });
        out
    }

    /// The same for a question about a link that isn't a download yet. `own`: it may reach a device on your network.
    pub(super) fn note_busy_link(&self, url: &str, own: bool, f: ProbeFail) -> EngineError {
        let mut out = answer_error(f, true);
        let wait = wait_after(&out, own);
        out.retry_after_secs = wait.map(|w| w.as_secs());
        if let Some(wait) = wait {
            let now = Instant::now();
            let mut busy = self.busy_links.lock();
            busy.retain(|_, until| *until > now);
            busy.insert(url.to_string(), now + wait);
        }
        out
    }

    /// The answer was not the file. The download goes on waiting with its bytes, whatever came. Only the site's own no is
    /// counted and changes what the download says; anything else leaves this session free to be tried again. A no to your tap
    /// costs none of the tries, nor the one more of a page opened again. A busy answer says how long to wait.
    fn session_refused(&self, id: &str, asked: &Asked, e: EngineError) -> EngineError {
        let mut out = e;
        let (no, status) = (is_a_no(&out), out.http_status);
        let wait = wait_after(&out, asked.own);
        out.retry_after_secs = wait.map(|w| w.as_secs());
        if out.code == ErrorCode::NotAFile {
            out = EngineError::new(ErrorCode::PageInstead, PAGE_COPY);
        }
        let counted = self.update(id, |r, l| {
            // A link you gave meanwhile has its own wait.
            if r.state != State::NeedsLink || r.url != asked.url {
                return false;
            }
            if let Some(wait) = wait {
                l.session.not_before = Some(Instant::now() + wait);
            }
            if !no {
                return false;
            }
            let free = asked.tap || std::mem::take(&mut l.session.more);
            r.session_tries = tries(r).saturating_add(u8::from(!free));
            r.session_held = progress(r);
            l.cookie = asked.cookie.clone();
            l.host_cookies = asked.host_cookies.clone();
            l.user_agent = asked.user_agent.clone();
            match out.code {
                ErrorCode::SiteCheck => r.error = Some(WaitFor::Check.info(status)),
                ErrorCode::PageInstead => r.error = Some(WaitFor::Page.info(None)),
                ErrorCode::AuthRequired | ErrorCode::LinkRefused => {
                    r.asks_password = status == Some(401) && asked.asked_password.get();
                    r.error = Some(needs_link_info(status, r.needs_login, r.link_login, false, false));
                }
                _ => {}
            }
            true
        });
        if counted == Some(true) {
            self.save();
        }
        out
    }
}
