//! Loopback HTTP server that streams torrent files to the media player.
//!
//! `GET /stream/<token>/<id>/<file>` with HTTP Range support, backed by librqbit's per-file
//! `ManagedTorrent::stream`, which prioritises the pieces under the read position.
//! A minimal HTTP/1.1 implementation over tokio is used instead of hyper to keep the binary small.
//! The server only listens on 127.0.0.1.

use std::io::SeekFrom;
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use librqbit::api::TorrentIdOrHash;
use librqbit::dht::Id20;
use librqbit::Session;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::timeout;

const MAX_REQUESTS: usize = 64;
const HEAD_LIMIT: usize = 16 * 1024;
const HEAD_TIMEOUT: Duration = Duration::from_secs(10);
/// A read that waits longer than this for a piece ends the response; players retry with a new Range.
const READ_TIMEOUT: Duration = Duration::from_secs(120);
const WRITE_TIMEOUT: Duration = Duration::from_secs(60);
const CHUNK: usize = 64 * 1024;

/// How long after the last served byte a stream still counts as active.
pub const STREAM_ACTIVE_WINDOW_MS: u64 = 60_000;

/// Wall clock time of the last chunk written to a player, in ms since the epoch. 0 means never.
/// One loopback server exists per process, so a process-wide value is enough.
static LAST_SERVED_MS: AtomicU64 = AtomicU64::new(0);

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn note_served() {
    LAST_SERVED_MS.store(now_epoch_ms(), Ordering::Relaxed);
}

/// Pure rule: bytes were served at `last_ms` and `now_ms` is no more than `window_ms` later.
pub fn served_within(last_ms: u64, now_ms: u64, window_ms: u64) -> bool {
    last_ms != 0 && now_ms.saturating_sub(last_ms) <= window_ms
}

/// True while a player has been fed bytes in the last 60 s. Kotlin keeps the service up while it holds.
pub fn stream_active() -> bool {
    served_within(
        LAST_SERVED_MS.load(Ordering::Relaxed),
        now_epoch_ms(),
        STREAM_ACTIVE_WINDOW_MS,
    )
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RequestHead {
    pub method: String,
    pub path: String,
    pub range: Option<String>,
    pub host: Option<String>,
    pub keep_alive: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeSpec {
    Full,
    /// Inclusive byte range.
    Partial { start: u64, end: u64 },
    Unsatisfiable,
}

/// Parses the request line and the headers we care about from a complete head (up to the blank line).
pub fn parse_request_head(head: &str) -> Option<RequestHead> {
    let mut lines = head.split("\r\n");
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_ascii_uppercase();
    let path = parts.next()?.to_string();
    let version = parts.next()?;
    if !version.starts_with("HTTP/1.") {
        return None;
    }
    // Only reuse an unambiguous, bodyless HTTP/1.1 request. This server never consumes a request body.
    let mut keep_alive = version == "HTTP/1.1" && parts.next().is_none();
    let mut range = None;
    let mut host = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let k = k.trim();
            if k.eq_ignore_ascii_case("connection") {
                keep_alive &= !v.split(',').any(|v| v.trim().eq_ignore_ascii_case("close"));
            } else if k.eq_ignore_ascii_case("transfer-encoding")
                || (k.eq_ignore_ascii_case("content-length") && v.trim() != "0")
            {
                keep_alive = false;
            } else if k.eq_ignore_ascii_case("range") {
                range = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("host") {
                host = Some(v.trim().to_string());
            }
        }
    }
    Some(RequestHead {
        method,
        path,
        range,
        host,
        keep_alive,
    })
}

/// `/stream/<token>/<40 hex id>/<file index>[/anything]` -> (token, id, file index).
/// Query strings are ignored. The token is checked separately by `authorize`.
pub fn parse_stream_path(path: &str) -> Option<(String, String, usize)> {
    let path = path.split(['?', '#']).next()?;
    let mut seg = path.split('/');
    if seg.next()? != "" || seg.next()? != "stream" {
        return None;
    }
    let token = seg.next()?;
    if token.is_empty() {
        return None;
    }
    let id = seg.next()?;
    if id.len() != 40 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let file: usize = seg.next()?.parse().ok()?;
    Some((token.to_string(), id.to_ascii_lowercase(), file))
}

/// Compares without exiting at the first differing byte.
fn constant_time_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Checks the `Host` header (DNS rebinding defence) and the per-session token.
/// Returns the HTTP status line to answer with when the request is refused.
pub fn authorize(
    host: Option<&str>,
    path_token: &str,
    expected_token: &str,
    port: u16,
) -> Result<(), &'static str> {
    let expected_host = format!("127.0.0.1:{port}");
    match host {
        Some(h) if h.eq_ignore_ascii_case(&expected_host) => {}
        _ => return Err("403 Forbidden"),
    }
    if constant_time_eq(path_token, expected_token) {
        Ok(())
    } else {
        Err("404 Not Found")
    }
}

/// 16 random bytes as hex. Reads the OS entropy source and mixes in process-local randomness.
pub fn random_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut bytes = [0u8; 16];
    let mut got_os_entropy = false;
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        use std::io::Read;
        got_os_entropy = f.read_exact(&mut bytes).is_ok();
    }
    if !got_os_entropy {
        // Fallback: std's per-process random hasher keys plus the clock.
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        for (i, chunk) in bytes.chunks_mut(8).enumerate() {
            let mut h = RandomState::new().build_hasher();
            h.write_u128(nanos);
            h.write_usize(i);
            h.write_u32(std::process::id());
            for (b, m) in chunk.iter_mut().zip(h.finish().to_le_bytes()) {
                *b = m;
            }
        }
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Resolves a `Range` header against the file length. Syntax we do not understand is ignored (full body),
/// as RFC 9110 allows. Only the first range of a multi-range request is served.
pub fn parse_range(header: Option<&str>, len: u64) -> RangeSpec {
    let h = match header {
        Some(h) => h.trim(),
        None => return RangeSpec::Full,
    };
    let spec = match h.strip_prefix("bytes=") {
        Some(s) => s.split(',').next().unwrap_or("").trim(),
        None => return RangeSpec::Full,
    };
    let (a, b) = match spec.split_once('-') {
        Some(ab) => ab,
        None => return RangeSpec::Full,
    };
    let (a, b) = (a.trim(), b.trim());
    if len == 0 {
        return RangeSpec::Full;
    }
    if a.is_empty() {
        // Suffix range: the last n bytes.
        return match b.parse::<u64>() {
            Ok(0) => RangeSpec::Unsatisfiable,
            Ok(n) => RangeSpec::Partial {
                start: len.saturating_sub(n),
                end: len - 1,
            },
            Err(_) => RangeSpec::Full,
        };
    }
    let start = match a.parse::<u64>() {
        Ok(s) => s,
        Err(_) => return RangeSpec::Full,
    };
    let end = if b.is_empty() {
        None
    } else {
        match b.parse::<u64>() {
            Ok(e) => Some(e),
            Err(_) => return RangeSpec::Full,
        }
    };
    // RFC 9110 14.1.2: last-pos < first-pos is invalid syntax, so the header is ignored.
    // An open-ended range has no last-pos to compare.
    if end.is_some_and(|e| e < start) {
        return RangeSpec::Full;
    }
    // RFC 9110 14.1.2 / 15.5.17: first-pos >= length is unsatisfiable (416).
    if start >= len {
        return RangeSpec::Unsatisfiable;
    }
    RangeSpec::Partial {
        start,
        end: end.map_or(len - 1, |e| e.min(len - 1)),
    }
}

pub fn mime_for_extension(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mkv" => "video/x-matroska",
        "webm" => "video/webm",
        "avi" => "video/x-msvideo",
        "mov" => "video/quicktime",
        "ts" => "video/mp2t",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "flac" => "audio/flac",
        "ogg" | "opus" => "audio/ogg",
        "wav" => "audio/wav",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "txt" | "srt" | "nfo" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

async fn write_simple(sock: &mut TcpStream, status: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = timeout(WRITE_TIMEOUT, sock.write_all(resp.as_bytes())).await;
}

fn grow_body_buffer(buf: &mut Vec<u8>, body_len: u64) {
    let needed = body_len.min(CHUNK as u64) as usize;
    if needed > buf.len() {
        buf.reserve_exact(needed - buf.len());
        buf.resize(needed, 0);
    }
}

// A single read can contain the first bytes of the next range request.
async fn read_head(sock: &mut TcpStream, buf: &mut Vec<u8>) -> Option<String> {
    let mut from = 0;
    let mut tmp = [0u8; 1024];
    loop {
        if let Some(offset) = buf[from..].windows(4).position(|w| w == b"\r\n\r\n") {
            let pos = from + offset;
            if pos > HEAD_LIMIT {
                return None;
            }
            let head = std::str::from_utf8(&buf[..pos]).ok()?.to_owned();
            buf.drain(..pos + 4);
            return Some(head);
        }
        if buf.len() > HEAD_LIMIT + 3 {
            return None;
        }
        from = buf.len().saturating_sub(3);
        let n = sock.read(&mut tmp).await.ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&tmp[..n]);
    }
}

async fn handle_connection(sock: TcpStream, session: Arc<Session>, auth: std::sync::Weak<Auth>) {
    serve_connection(sock, auth, |hash, file| {
        let session = session.clone();
        async move {
            let handle = session
                .get(TorrentIdOrHash::Hash(hash))
                .ok_or("That torrent isn't in your list")?;
            let mime = handle
                .with_metadata(|m| {
                    m.file_infos
                        .get(file)
                        .and_then(|fi| fi.relative_filename.extension())
                        .and_then(|e| e.to_str())
                        .map(mime_for_extension)
                        .unwrap_or("application/octet-stream")
                })
                .unwrap_or("application/octet-stream");

            let stream = handle
                .stream(file)
                .await
                .map_err(|_| "That file can't be streamed right now")?;
            let len = stream.len();
            Ok((stream, len, mime))
        }
    })
    .await;
}

// Reopen the requested file after checking each request. No torrent stream stays pinned between seeks.
async fn serve_connection<F, Fut, R>(mut sock: TcpStream, auth: std::sync::Weak<Auth>, open: F)
where
    F: Fn(Id20, usize) -> Fut,
    Fut: std::future::Future<Output = Result<(R, u64, &'static str), &'static str>>,
    R: tokio::io::AsyncRead + tokio::io::AsyncSeek + Unpin,
{
    let _ = sock.set_nodelay(true);
    let mut pending = Vec::with_capacity(1024);
    let mut buf = Vec::new();
    for number in 1..=MAX_REQUESTS {
        let head = match timeout(HEAD_TIMEOUT, read_head(&mut sock, &mut pending)).await {
            Ok(Some(h)) => h,
            _ if number > 1 && pending.is_empty() => return,
            _ => {
                write_simple(&mut sock, "400 Bad Request", "Bad request").await;
                return;
            }
        };
        // Stopping the listener also retires its token for already-open connections.
        let Some(auth) = auth.upgrade() else {
            return;
        };
        let req = match parse_request_head(&head) {
            Some(r) => r,
            None => {
                write_simple(&mut sock, "400 Bad Request", "Bad request").await;
                return;
            }
        };
        if req.method != "GET" && req.method != "HEAD" {
            write_simple(&mut sock, "405 Method Not Allowed", "Use GET").await;
            return;
        }
        // Host first (403), then path shape and token (404).
        let expected_host = format!("127.0.0.1:{}", auth.port);
        if !req
            .host
            .as_deref()
            .is_some_and(|h| h.eq_ignore_ascii_case(&expected_host))
        {
            write_simple(&mut sock, "403 Forbidden", "Forbidden").await;
            return;
        }
        let (token, id, file) = match parse_stream_path(&req.path) {
            Some(x) => x,
            None => {
                write_simple(&mut sock, "404 Not Found", "Not found").await;
                return;
            }
        };
        if let Err(status) = authorize(req.host.as_deref(), &token, &auth.token, auth.port) {
            write_simple(&mut sock, status, "Not found").await;
            return;
        }
        drop(auth);
        let hash = match Id20::from_str(&id) {
            Ok(h) => h,
            Err(_) => {
                write_simple(&mut sock, "404 Not Found", "Not found").await;
                return;
            }
        };
        let (mut stream, len, mime) = match open(hash, file).await {
            Ok(opened) => opened,
            Err(message) => {
                write_simple(&mut sock, "404 Not Found", message).await;
                return;
            }
        };
        let keep = req.keep_alive && number < MAX_REQUESTS;
        let connection = if keep { "keep-alive" } else { "close" };
        let (status, start, end, content_range) = match parse_range(req.range.as_deref(), len) {
            RangeSpec::Full => ("200 OK", 0u64, len.saturating_sub(1), None),
            RangeSpec::Partial { start, end } => (
                "206 Partial Content",
                start,
                end,
                Some(format!("bytes {start}-{end}/{len}")),
            ),
            RangeSpec::Unsatisfiable => {
                let resp = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = timeout(WRITE_TIMEOUT, sock.write_all(resp.as_bytes())).await;
                return;
            }
        };
        let body_len = if len == 0 { 0 } else { end - start + 1 };
        let mut headers = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {body_len}\r\nAccept-Ranges: bytes\r\nConnection: {connection}\r\n"
        );
        if let Some(cr) = content_range {
            headers.push_str(&format!("Content-Range: {cr}\r\n"));
        }
        headers.push_str("\r\n");
        if timeout(WRITE_TIMEOUT, sock.write_all(headers.as_bytes()))
            .await
            .map(|r| r.is_err())
            .unwrap_or(true)
        {
            return;
        }
        if req.method == "HEAD" || body_len == 0 {
            if keep {
                continue;
            }
            return;
        }
        if start > 0 && stream.seek(SeekFrom::Start(start)).await.is_err() {
            return;
        }
        let mut remaining = body_len;
        grow_body_buffer(&mut buf, body_len);
        while remaining > 0 {
            // Clamped as u64 first: on 32-bit phones a cast to usize drops the top bits, and a body of exactly 4 GiB
            // would ask for 0 bytes and end the stream.
            let want = remaining.min(CHUNK as u64) as usize;
            let n = match timeout(READ_TIMEOUT, stream.read(&mut buf[..want])).await {
                Ok(Ok(0)) | Ok(Err(_)) | Err(_) => return,
                Ok(Ok(n)) => n,
            };
            match timeout(WRITE_TIMEOUT, sock.write_all(&buf[..n])).await {
                Ok(Ok(())) => note_served(),
                _ => return,
            }
            remaining -= n as u64;
        }
        if !keep {
            return;
        }
    }
}

struct Auth {
    token: String,
    port: u16,
}

pub struct StreamServer {
    pub port: u16,
    token: String,
    task: JoinHandle<()>,
}

impl StreamServer {
    /// Must be called from inside the runtime (it binds a tokio socket).
    pub async fn start(session: Arc<Session>) -> std::io::Result<StreamServer> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let port = listener.local_addr()?.port();
        let token = random_token();
        let auth = Arc::new(Auth {
            token: token.clone(),
            port,
        });
        let task = tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((sock, _)) => {
                        let session = session.clone();
                        let auth = Arc::downgrade(&auth);
                        tokio::spawn(handle_connection(sock, session, auth));
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
                }
            }
        });
        Ok(StreamServer { port, token, task })
    }

    pub fn stop(&self) {
        self.task.abort();
    }

    pub fn url(&self, id: &str, file: u32) -> String {
        format!(
            "http://127.0.0.1:{}/stream/{}/{}/{}",
            self.port, self.token, id, file
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The same TCP and range handling as the player uses, with a seekable in-memory torrent file.
    async fn exchange(requests: &[&str], length: u64) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let auth = Arc::new(Auth {
            token: "secret".into(),
            port: addr.port(),
        });
        let mut player = TcpStream::connect(addr).await.unwrap();
        let (socket, _) = listener.accept().await.unwrap();
        let server = tokio::spawn(serve_connection(
            socket,
            Arc::downgrade(&auth),
            move |_, file| async move {
                assert_eq!(file, 0);
                Ok((std::io::Cursor::new(b"abcdefgh"), length, "video/mp4"))
            },
        ));
        let mut wire = String::new();
        for request in requests {
            wire.push_str(&request.replace("HOST", &addr.to_string()).replace(
                "FILE",
                "/stream/secret/0123456789abcdef0123456789abcdef01234567/0",
            ));
        }
        player.write_all(wire.as_bytes()).await.unwrap();
        let mut reply = String::new();
        timeout(Duration::from_secs(3), player.read_to_string(&mut reply))
            .await
            .unwrap()
            .unwrap();
        server.await.unwrap();
        reply
    }

    #[tokio::test]
    async fn player_can_probe_and_seek_on_one_socket() {
        let reply = exchange(
            &[
                "HEAD FILE HTTP/1.1\r\nHost: HOST\r\n\r\n",
                "GET FILE HTTP/1.1\r\nHost: HOST\r\nRange: bytes=5-7\r\n\r\n",
                "GET FILE HTTP/1.1\r\nHost: HOST\r\nRange: bytes=1-2\r\nConnection: close\r\n\r\n",
            ],
            8,
        )
        .await;
        assert_eq!(reply.matches("Connection: keep-alive").count(), 2);
        assert!(reply.contains("keep-alive\r\n\r\nHTTP/1.1 206"));
        assert!(reply.contains("bytes 5-7/8\r\n\r\nfghHTTP/1.1 206"));
        assert!(reply.ends_with("bytes 1-2/8\r\n\r\nbc"));
    }

    #[tokio::test]
    async fn each_seek_checks_the_host_and_token_and_an_incomplete_body_ends_the_socket() {
        let get = "GET FILE HTTP/1.1\r\nHost: HOST\r\n\r\n";
        let wrong = get.replace(
            "FILE",
            "/stream/wrong/0123456789abcdef0123456789abcdef01234567/0",
        );
        assert!(exchange(&[get, &wrong], 8)
            .await
            .contains("abcdefghHTTP/1.1 404"));
        assert!(exchange(&[get, &get.replace("HOST", "other")], 8)
            .await
            .contains("abcdefghHTTP/1.1 403"));
        let short = exchange(&[get, get], 12).await;
        assert_eq!(short.matches("HTTP/1.1").count(), 1);
        assert!(short.ends_with("abcdefgh"));
    }

    #[test]
    fn only_bodyless_http_11_requests_can_reuse_the_socket() {
        for head in [
            "GET / HTTP/1.0",
            "GET / HTTP/1.1\r\nConnection: keep-alive, CLOSE",
            "GET / HTTP/1.1\r\nTransfer-Encoding: chunked",
            "GET / HTTP/1.1\r\nContent-Length: 2",
        ] {
            assert!(!parse_request_head(head).unwrap().keep_alive);
        }
    }

    #[test]
    fn served_within_window() {
        assert!(!served_within(0, 1_000_000, 60_000));
        assert!(served_within(1_000, 61_000, 60_000));
        assert!(!served_within(1_000, 61_001, 60_000));
        assert!(served_within(5_000, 1_000, 60_000));
    }

    #[test]
    fn body_buffer_grows_only_as_needed() {
        let mut buf = Vec::new();
        grow_body_buffer(&mut buf, 3);
        assert_eq!(buf.len(), 3);
        grow_body_buffer(&mut buf, 1);
        assert_eq!(buf.len(), 3);
        grow_body_buffer(&mut buf, u64::MAX);
        assert_eq!(buf.len(), CHUNK);
        grow_body_buffer(&mut buf, 4);
        assert_eq!(buf.len(), CHUNK);
    }

    #[test]
    fn range_forms() {
        let len = 1000;
        assert_eq!(parse_range(None, len), RangeSpec::Full);
        assert_eq!(
            parse_range(Some("bytes=0-499"), len),
            RangeSpec::Partial { start: 0, end: 499 }
        );
        assert_eq!(
            parse_range(Some("bytes=500-"), len),
            RangeSpec::Partial { start: 500, end: 999 }
        );
        assert_eq!(
            parse_range(Some("bytes=-100"), len),
            RangeSpec::Partial { start: 900, end: 999 }
        );
        assert_eq!(
            parse_range(Some("bytes=-5000"), len),
            RangeSpec::Partial { start: 0, end: 999 }
        );
        assert_eq!(
            parse_range(Some("bytes=900-5000"), len),
            RangeSpec::Partial { start: 900, end: 999 }
        );
        assert_eq!(
            parse_range(Some("bytes=0-1,5-9"), len),
            RangeSpec::Partial { start: 0, end: 1 }
        );
    }

    #[test]
    fn range_edge_cases() {
        let len = 1000;
        assert_eq!(parse_range(Some("bytes=1000-"), len), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=-0"), len), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=9-3"), len), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=1000-1005"), len), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=5000-"), len), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("items=0-3"), len), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=abc"), len), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=0-5"), 0), RangeSpec::Full);
    }

    #[test]
    fn request_head_parsing() {
        let h = parse_request_head(
            "GET /stream/0123456789abcdef0123456789abcdef01234567/2 HTTP/1.1\r\nHost: x\r\nrAnGe: bytes=5-\r\n",
        )
        .unwrap();
        assert_eq!(h.method, "GET");
        assert_eq!(h.range.as_deref(), Some("bytes=5-"));
        assert_eq!(h.host.as_deref(), Some("x"));
        assert!(parse_request_head("garbage").is_none());
        assert!(parse_request_head("GET / SPDY/3\r\n").is_none());
    }

    #[test]
    fn stream_path_parsing() {
        let id = "0123456789ABCDEF0123456789abcdef01234567";
        assert_eq!(
            parse_stream_path(&format!("/stream/tok/{id}/3")),
            Some(("tok".to_string(), id.to_ascii_lowercase(), 3))
        );
        assert_eq!(
            parse_stream_path(&format!("/stream/tok/{id}/0/movie.mkv?x=1")),
            Some(("tok".to_string(), id.to_ascii_lowercase(), 0))
        );
        assert!(parse_stream_path("/stream/tok/short/0").is_none());
        assert!(parse_stream_path(&format!("/other/tok/{id}/0")).is_none());
        assert!(parse_stream_path(&format!("/stream/tok/{id}/x")).is_none());
        // The old token-less form no longer parses as a valid stream path.
        assert!(parse_stream_path(&format!("/stream/{id}/3")).is_none());
    }

    #[test]
    fn token_and_host_are_enforced() {
        let t = "0123456789abcdef0123456789abcdef";
        assert_eq!(authorize(Some("127.0.0.1:4000"), t, t, 4000), Ok(()));
        assert_eq!(authorize(Some("127.0.0.1:4000"), "wrong", t, 4000), Err("404 Not Found"));
        assert_eq!(authorize(Some("127.0.0.1:4000"), "", t, 4000), Err("404 Not Found"));
        // A rebinding hostname, another port, localhost, or no Host at all is forbidden.
        assert_eq!(authorize(Some("evil.example:4000"), t, t, 4000), Err("403 Forbidden"));
        assert_eq!(authorize(Some("127.0.0.1:4001"), t, t, 4000), Err("403 Forbidden"));
        assert_eq!(authorize(Some("localhost:4000"), t, t, 4000), Err("403 Forbidden"));
        assert_eq!(authorize(None, t, t, 4000), Err("403 Forbidden"));
        // A wrong token on a wrong host reports the host problem first.
        assert_eq!(authorize(Some("evil:1"), "wrong", t, 4000), Err("403 Forbidden"));
    }

    #[test]
    fn random_tokens_are_long_hex_and_differ() {
        let a = random_token();
        let b = random_token();
        assert_eq!(a.len(), 32);
        assert!(a.bytes().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn mime_types() {
        assert_eq!(mime_for_extension("MKV"), "video/x-matroska");
        assert_eq!(mime_for_extension("mp4"), "video/mp4");
        assert_eq!(mime_for_extension("zzz"), "application/octet-stream");
    }
}
