use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

fn pairs(v: &[(&str, &str)]) -> Vec<HostCookie> {
    v.iter().map(|&pair| pair.into()).collect()
}

fn hdrs() -> LinkHeaders {
    LinkHeaders {
        asked_password: AskedPassword::default(),
        user_agent: Some("PageUA/1".into()),
        referer: Some("https://page.test/v".into()),
        retry_origin: Some("https://page.test".into()),
        cookie: None,
        host_cookies: pairs(&[("page.test", "p=1"), ("cdn.test", "c=1")]),
        sign_in: None,
    }
}

fn sent(h: &LinkHeaders, url: &str) -> reqwest::header::HeaderMap {
    h.apply(librqbit::maglev_tls::client_builder().build().unwrap().get(url), url).build().unwrap().headers().clone()
}

fn val<'a>(m: &'a reqwest::header::HeaderMap, name: &str) -> Option<&'a str> {
    m.get(name).and_then(|v| v.to_str().ok())
}

#[test]
fn a_direct_file_request_carries_user_agent_and_referer_but_no_origin() {
    let m = sent(&hdrs(), "https://page.test/a.bin");
    assert_eq!(val(&m, "user-agent"), Some("PageUA/1"));
    assert_eq!(val(&m, "referer"), Some("https://page.test/v"));
    assert_eq!(val(&m, "origin"), None);
}

#[test]
fn the_cookie_is_chosen_by_the_requests_own_host() {
    let h = hdrs();
    assert_eq!(val(&sent(&h, "https://page.test/a.bin"), "cookie"), Some("p=1"));
    assert_eq!(val(&sent(&h, "https://cdn.test/a.bin"), "cookie"), Some("c=1"));
    assert_eq!(val(&sent(&h, "https://a.cdn.test/a.bin"), "cookie"), Some("c=1"));
    assert_eq!(val(&sent(&h, "https://other.test/a.bin"), "cookie"), None);
    // A host that only ends in the same letters is not a subdomain.
    assert_eq!(val(&sent(&h, "https://evilcdn.test/a.bin"), "cookie"), None);
}

#[test]
fn the_longest_domain_wins() {
    let mut h = hdrs();
    h.host_cookies = pairs(&[("cdn.test", "wide=1"), ("files.cdn.test", "narrow=1")]);
    assert_eq!(val(&sent(&h, "https://files.cdn.test/a.bin"), "cookie"), Some("narrow=1"));
    assert_eq!(val(&sent(&h, "https://x.cdn.test/a.bin"), "cookie"), Some("wide=1"));
}

#[test]
fn the_cookie_option_goes_to_the_link_host_only() {
    let hc = pairs(&[("cdn.test", "c=1")]);
    let at = |entries: &[HostCookie], url: &str| pick_cookie(entries, Some("sid=1"), "page.test", true, url);
    // The link's own host gets the `Cookie` option.
    assert_eq!(at(&hc, "https://page.test/").as_deref(), Some("sid=1"));
    // After a redirect to another host the old host's cookie is not sent; the new host's own entry is.
    assert_eq!(at(&hc, "https://cdn.test/").as_deref(), Some("c=1"));
    assert_eq!(at(&hc, "https://other.test/"), None);
    assert_eq!(at(&hc, "https://evilcdn.test/"), None);
    assert_eq!(at(&[], "https://cdn.test/"), None);
}

#[test]
fn a_probe_403_is_a_refused_link_unless_the_link_has_a_login() {
    let refused = with_link_login(ProbeFail::Refused(403), false);
    assert!(matches!(refused, ProbeFail::Refused(403)));
    let e = probe_error(refused);
    assert_eq!(e.code, ErrorCode::LinkRefused);
    assert_eq!(e.code.as_str(), "LINK_REFUSED");
    assert_eq!(e.http_status, Some(403));
    assert_eq!(
        e.message,
        "The site refused this link. Open the page in Maglev's browser and start the download from there, or paste a fresh link."
    );
    let with_login = with_link_login(ProbeFail::Refused(403), true);
    assert!(matches!(with_login, ProbeFail::Auth(403)));
    assert_eq!(probe_error(with_login).code, ErrorCode::AuthRequired);
    assert_eq!(probe_error(ProbeFail::Auth(401)).code, ErrorCode::AuthRequired);
}

#[test]
fn a_probe_429_or_503_says_the_server_is_busy() {
    for status in [429u16, 503] {
        let e = probe_error(ProbeFail::Status(status, None));
        assert_eq!(e.code, ErrorCode::HttpStatus);
        assert_eq!(e.http_status, Some(status));
        assert_eq!(e.message, "The server is busy right now. Try again in a moment.");
    }
    assert_eq!(probe_error(ProbeFail::Status(500, None)).message, "The server returned an error (500).");
}

// ---- a local server that wants the page's headers ----

const FILE_LEN: usize = 3000;

async fn answer(mut sock: TcpStream, needs_origin: bool) -> std::io::Result<()> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 2048];
    loop {
        let n = sock.read(&mut tmp).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    let header = |name: &str| {
        text.lines().find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
        })
    };
    // A browser's own file request carries no Origin, so this server refuses one that has it, unless it is the
    // kind that insists on it.
    let ok = header("referer").as_deref() == Some("https://page.test/v")
        && header("origin").is_some() == needs_origin
        && header("cookie").as_deref() == Some("sid=abc")
        && header("user-agent").as_deref() == Some("PageUA/1");
    if !ok {
        sock.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
        return sock.shutdown().await;
    }
    let body: Vec<u8> = (0..FILE_LEN).map(|i| (i % 251) as u8).collect();
    let head = if header("range").as_deref() == Some("bytes=0-0") {
        format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: 1\r\nContent-Range: bytes 0-0/{FILE_LEN}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n"
        )
    } else {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {FILE_LEN}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n"
        )
    };
    sock.write_all(head.as_bytes()).await?;
    if head.contains("206") {
        sock.write_all(&body[..1]).await?;
    } else {
        sock.write_all(&body).await?;
    }
    sock.shutdown().await
}

async fn serve() -> u16 {
    serve_origin(false).await
}

async fn serve_origin(needs_origin: bool) -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        loop {
            let Ok((sock, _)) = listener.accept().await else { return };
            tokio::spawn(async move {
                let _ = answer(sock, needs_origin).await;
            });
        }
    });
    port
}

/// The first request is taken and gets its answer only after `first`, the second one gets `second` at once, a status line with
/// headers and a body, if there is one. Gives the port and the number of requests so far.
async fn serve_slow_first(first: Duration, second: Option<&'static str>) -> (u16, Arc<AtomicU32>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let asked = Arc::new(AtomicU32::new(0));
    let count = asked.clone();
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = listener.accept().await {
            let n = count.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(async move {
                if n == 0 {
                    tokio::time::sleep(first).await;
                }
                if let Some(other) = second.filter(|_| n == 1) {
                    let mut head = [0u8; 2048];
                    let _ = sock.read(&mut head).await;
                    let _ = sock.write_all(format!("HTTP/1.1 {other}").as_bytes()).await;
                    let _ = sock.shutdown().await;
                } else {
                    let _ = answer(sock, false).await;
                }
            });
        }
    });
    (port, asked)
}

const ORIGIN_FREE: &str = r#"{"segments":1,"headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;

/// The server takes the first request and never answers it. The download asks once more and finishes, long before the silence
/// would end it in an error.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_server_that_never_answers_the_first_request_is_asked_again() {
    let dir = tmpdir("silent");
    let (port, asked) = serve_slow_first(Duration::from_secs(300), None).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let t0 = Instant::now();
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), ORIGIN_FREE).unwrap();
    wait_state(&d, "finished").await;
    assert!(t0.elapsed() < PROBE_QUIET + Duration::from_secs(10), "took {:?}", t0.elapsed());
    assert!(asked.load(Ordering::SeqCst) <= 3, "{asked:?} requests");
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

/// A server that is only slow and gives a second request beside the first no file: its late answer still counts.
async fn the_slow_first_answer_wins(tag: &str, second: &'static str) {
    let dir = tmpdir(tag);
    let (port, asked) = serve_slow_first(PROBE_QUIET + Duration::from_secs(3), Some(second)).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), ORIGIN_FREE).unwrap();
    wait_state(&d, "finished").await;
    assert!(asked.load(Ordering::SeqCst) >= 2, "no second request was sent");
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_slow_first_answer_wins_over_a_refused_second_request() {
    the_slow_first_answer_wins("slow-first", "403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_slow_first_answer_wins_over_still_at_work() {
    the_slow_first_answer_wins("slow-202", "202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_slow_first_answer_wins_over_a_message() {
    let busy = "200 OK\r\nContent-Type: application/json\r\nContent-Length: 15\r\nConnection: close\r\n\r\n{\"busy\": true }";
    the_slow_first_answer_wins("slow-json", busy).await;
}

/// Each of three servers on the way takes a while, but each answers. An address may be good for one request, so none is asked twice.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_chain_that_answers_is_not_asked_again() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let asked = Arc::new(Mutex::new(Vec::new()));
    let log = asked.clone();
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = listener.accept().await {
            let log = log.clone();
            tokio::spawn(async move {
                let mut head = [0u8; 2048];
                let n = sock.read(&mut head).await.unwrap_or(0);
                let path = String::from_utf8_lossy(&head[..n]).split(' ').nth(1).unwrap_or_default().to_string();
                let hop: u32 = path.trim_start_matches('/').parse().unwrap_or(3);
                log.lock().push(path);
                tokio::time::sleep(Duration::from_secs(4)).await;
                let reply = if hop < 3 {
                    format!("302 Found\r\nLocation: /{}\r\nContent-Length: 0", hop + 1)
                } else {
                    "206 Partial Content\r\nContent-Range: bytes 0-0/3000\r\nContent-Length: 1".to_string()
                };
                let body = if hop < 3 { "" } else { "x" };
                let _ = sock.write_all(format!("HTTP/1.1 {reply}\r\nConnection: close\r\n\r\n{body}").as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    let client = build_client(None, LanScope::LanOrigin).unwrap();
    let url = format!("http://127.0.0.1:{port}/1");
    let picker = LinkHeaders::default().picker(&url);
    let answer = first_answer(&client, client.get(url.as_str()), &picker).await;
    assert_eq!(answer.ok().map(|r| r.status().as_u16()), Some(206));
    assert_eq!(*asked.lock(), ["/1", "/2", "/3"]);
}

fn tmpdir(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-refused-{}-{tag}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

async fn wait_state(d: &Arc<Downloads>, state: &str) -> Value {
    let t0 = Instant::now();
    loop {
        let cur = d.snapshots().first().cloned().unwrap_or(Value::Null);
        if cur["state"] == state {
            return cur;
        }
        assert!(t0.elapsed() < Duration::from_secs(30), "timed out in {}: {cur}", cur["state"]);
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

const WITH_HEADERS: &str = r#"{"segments":1,"headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_with_the_page_headers_finishes() {
    let dir = tmpdir("ok");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), WITH_HEADERS).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_server_that_insists_on_origin_still_works_through_the_retry() {
    let dir = tmpdir("needs-origin");
    let port = serve_origin(true).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), WITH_HEADERS).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_browser_found_download_whose_server_insists_on_origin_finishes() {
    // The app hands a direct file's page origin over as `RetryOrigin` (no `Origin`), so the first request is
    // Origin-free and only the retry after the refusal carries it.
    let dir = tmpdir("retry-origin");
    let port = serve_origin(true).await;
    let opts = r#"{"segments":1,"headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","RetryOrigin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), opts).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_that_moves_to_a_cdn_that_rejects_origin_downloads() {
    let dir = tmpdir("cdn");
    // The CDN is "localhost" (another host than 127.0.0.1) and answers 400 to a request that has an Origin.
    let cdn = serve().await;
    let front = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let fport = front.local_addr().unwrap().port();
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = front.accept().await else { return };
            tokio::spawn(async move {
                let mut tmp = [0u8; 2048];
                let _ = sock.read(&mut tmp).await;
                let head = format!("HTTP/1.1 302 Found\r\nLocation: http://localhost:{cdn}/a.bin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                let _ = sock.write_all(head.as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    let opts = r#"{"segments":1,"headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"localhost","cookie":"sid=abc"}]}}"#;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{fport}/start"), opts).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::metadata(dir.join("a.bin")).unwrap().len(), FILE_LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_link_without_the_headers_ends_refused() {
    let dir = tmpdir("refused");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), r#"{"segments":1}"#).unwrap();
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "LINK_REFUSED");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn browser_cookies_alone_do_not_make_a_403_a_sign_in() {
    let dir = tmpdir("cookies");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    // The cookie is wrong and the page headers are missing: refused, and not AUTH_REQUIRED.
    let opts = r#"{"segments":1,"headers":{"Cookies":[{"host":"127.0.0.1","cookie":"sid=wrong"}]}}"#;
    d.add(&format!("http://127.0.0.1:{port}/a.bin"), opts).unwrap();
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "LINK_REFUSED");
    let _ = std::fs::remove_dir_all(&dir);
}

// ---- a link that dies in the middle of the file ----

/// What the flaky server does: the first full GET sends `CUT` bytes and drops the connection, and from then on
/// every request answers 404 (or, with `page` set, what a host sends once the link has run out) until `dead` is
/// cleared. `ranges` logs the Range header of each GET. Ranges may be open (`bytes=N-`) or closed (`bytes=A-B`,
/// what a part asks for).
struct Flaky {
    dead: std::sync::atomic::AtomicBool,
    /// What a dead link answers: `PAGE_NONE` (404), `PAGE_HTML`, `PAGE_JSON` or `PAGE_FILE200`.
    page: std::sync::atomic::AtomicU8,
    /// A dead link still answers the probe (`bytes=0-0`) as the file, so only the requests for bytes meet the page.
    probe_alive: std::sync::atomic::AtomicBool,
    cut_armed: std::sync::atomic::AtomicBool,
    ranges: std::sync::Mutex<Vec<String>>,
    len: usize,
}

const CUT: usize = 1000;
const PAGE_NONE: u8 = 0;
/// A sign-in page sent as 200 whatever the Range asked.
const PAGE_HTML: u8 = 1;
/// An API's error as 200, chunked, with no length and no ETag.
const PAGE_JSON: u8 = 2;
/// A server that ignores `Range` and sends file bytes as 200, chunked, with no length and no ETag: nothing proves it
/// is the same file, and the same link answers the same way every time.
const PAGE_FILE200: u8 = 3;

fn flaky_body(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i % 251) as u8).collect()
}

async fn flaky_answer(mut sock: TcpStream, st: Arc<Flaky>) -> std::io::Result<()> {
    use std::sync::atomic::Ordering::SeqCst;
    let mut buf = Vec::new();
    let mut tmp = [0u8; 2048];
    loop {
        let n = sock.read(&mut tmp).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    let range = text.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case("range").then(|| v.trim().to_string())
    });
    let len = st.len;
    let probe = range.as_deref() == Some("bytes=0-0") && st.probe_alive.load(SeqCst);
    if st.dead.load(SeqCst) && !probe {
        let page = st.page.load(SeqCst);
        if page == PAGE_FILE200 {
            st.ranges.lock().unwrap().push(range.clone().unwrap_or_default());
            let body = flaky_body(len);
            let head = format!(
                "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n{:x}\r\n",
                body.len()
            );
            sock.write_all(head.as_bytes()).await?;
            sock.write_all(&body).await?;
            sock.write_all(b"\r\n0\r\n\r\n").await?;
            return sock.shutdown().await;
        }
        if page != PAGE_NONE {
            st.ranges.lock().unwrap().push(range.clone().unwrap_or_default());
            let head_and_body = if page == PAGE_JSON {
                let json = r#"{"error":"link expired"}"#;
                format!(
                    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{:x}\r\n{json}\r\n0\r\n\r\n",
                    json.len()
                )
            } else {
                let html = "<html><body>Sign in to continue</body></html>";
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n{html}",
                    html.len()
                )
            };
            sock.write_all(head_and_body.as_bytes()).await?;
            return sock.shutdown().await;
        }
        sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
        return sock.shutdown().await;
    }
    let body = flaky_body(len);
    if range.as_deref() == Some("bytes=0-0") {
        let head = format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: 1\r\nContent-Range: bytes 0-0/{len}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n"
        );
        sock.write_all(head.as_bytes()).await?;
        sock.write_all(&body[..1]).await?;
        return sock.shutdown().await;
    }
    st.ranges.lock().unwrap().push(range.clone().unwrap_or_default());
    // (start, end): an open range ends at the last byte; no range is the whole file.
    let asked = range.as_deref().and_then(|r| r.strip_prefix("bytes=")).and_then(|r| {
        let (a, b) = r.split_once('-')?;
        let a: usize = a.parse().ok()?;
        let b = if b.is_empty() { None } else { Some(b.parse::<usize>().ok()?.min(len - 1)) };
        Some((a, b))
    });
    let (start, end, whole) = match asked {
        Some((0, None)) | None => (0, len - 1, true),
        Some((a, b)) => (a, b.unwrap_or(len - 1), false),
    };
    let head = if whole {
        format!("HTTP/1.1 200 OK\r\nContent-Length: {len}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n")
    } else {
        format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{len}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n",
            end + 1 - start
        )
    };
    sock.write_all(head.as_bytes()).await?;
    if whole && st.cut_armed.swap(false, SeqCst) {
        sock.write_all(&body[..CUT]).await?;
        sock.flush().await?;
        st.dead.store(true, SeqCst);
        return sock.shutdown().await;
    }
    sock.write_all(&body[start..=end]).await?;
    sock.shutdown().await
}

async fn serve_flaky() -> (u16, Arc<Flaky>) {
    serve_flaky_len(FILE_LEN).await
}

async fn serve_flaky_len(len: usize) -> (u16, Arc<Flaky>) {
    let st = Arc::new(Flaky {
        dead: std::sync::atomic::AtomicBool::new(false),
        page: std::sync::atomic::AtomicU8::new(PAGE_NONE),
        probe_alive: std::sync::atomic::AtomicBool::new(false),
        cut_armed: std::sync::atomic::AtomicBool::new(true),
        ranges: std::sync::Mutex::new(Vec::new()),
        len,
    });
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let st2 = st.clone();
    tokio::spawn(async move {
        loop {
            let Ok((sock, _)) = listener.accept().await else { return };
            let st3 = st2.clone();
            tokio::spawn(async move {
                let _ = flaky_answer(sock, st3).await;
            });
        }
    });
    (port, st)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn premiumize_obsolete_probe_cannot_poison_the_real_child() {
    let dir = tmpdir("pm-stale-probe");
    let (port, st) = serve_flaky().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let id = d.add(&url, r#"{"segments":1,"secret_link":true}"#).unwrap().id;
    let snap = wait_state(&d, "error").await;
    assert_eq!(snap["error"]["code"], "HTTP_STATUS");
    assert!(d.expire_link(&id));
    let held = snap["downloaded"].as_u64().unwrap();
    assert!(held > 0);

    st.dead.store(false, std::sync::atomic::Ordering::SeqCst);
    let matching = format!("{url}?fresh=1");
    let stale = d.refresh_url_if(&id, &matching, "{}", &|| false).await.unwrap_err();
    assert_eq!(stale.code, ErrorCode::InvalidState);
    assert_eq!(d.state_of(&id), Some(State::NeedsLink));

    let (other, _) = serve_flaky_len(FILE_LEN + 1).await;
    let different = format!("http://127.0.0.1:{other}/a.bin");
    let stale = d.refresh_url_if(&id, &different, "{}", &|| false).await.unwrap_err();
    assert_eq!(stale.code, ErrorCode::InvalidState);
    assert_eq!(d.state_of(&id), Some(State::NeedsLink));
    assert_eq!(d.snapshots()[0]["downloaded"].as_u64(), Some(held));
    let live = d.refresh_url_if(&id, &different, "{}", &|| true).await.unwrap_err();
    assert_eq!(live.code, ErrorCode::FileChanged);
    assert_eq!(d.state_of(&id), Some(State::Error(DlError::FileChanged)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_secret_download_that_hits_a_404_mid_file_resumes_from_the_same_byte_on_a_fresh_link() {
    use std::sync::atomic::Ordering::SeqCst;
    let dir = tmpdir("deadlink");
    let (port, st) = serve_flaky().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let id = d.add(&url, r#"{"segments":1,"secret_link":true}"#).unwrap().id;
    let snap = wait_state(&d, "error").await;
    assert_eq!(snap["error"]["code"], "HTTP_STATUS");
    let held = snap["downloaded"].as_u64().unwrap();
    assert!(held > 0 && (held as usize) < FILE_LEN, "held {held}");

    // Only a secret-link download in that error can wait for a link.
    assert!(d.expire_link(&id));
    assert_eq!(d.state_of(&id), Some(State::NeedsLink));
    assert!(!d.expire_link(&id));

    st.dead.store(false, SeqCst);
    d.refresh_url(&id, &format!("{url}?fresh=1"), "{}").await.unwrap();
    wait_state(&d, "finished").await;
    let got = std::fs::read(dir.join("a.bin")).unwrap();
    let want: Vec<u8> = (0..FILE_LEN).map(|i| (i % 251) as u8).collect();
    assert_eq!(got, want);
    // The request after the dead link asked for the rest of the file, not the whole of it.
    let last = st.ranges.lock().unwrap().last().cloned().unwrap();
    assert_eq!(last, format!("bytes={held}-"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_that_is_not_a_secret_link_stays_failed_on_a_404() {
    let dir = tmpdir("deadlink-plain");
    let (port, _st) = serve_flaky().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), r#"{"segments":1}"#).unwrap().id;
    wait_state(&d, "error").await;
    assert!(!d.expire_link(&id));
    let _ = std::fs::remove_dir_all(&dir);
}

/// A one-connection download at `path` whose resume gets `page` back, then a new link to the same file at `fresh`.
async fn page_on_resume_case(tag: &str, page: u8, path: &str, fresh: &str) {
    use std::sync::atomic::Ordering::SeqCst;
    let dir = tmpdir(tag);
    let (port, st) = serve_flaky().await;
    st.page.store(page, SeqCst);
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}{path}");
    let id = d.add(&url, r#"{"segments":1}"#).unwrap().id;
    // The connection drops after CUT bytes and the resume gets a page: never the whole file again, never deleted.
    let snap = wait_state(&d, "needs_link").await;
    // An expired link, also for a link whose secret query would make a lost restart ask for a sign in.
    assert_eq!(snap["error"]["code"], "LINK_EXPIRED", "{tag}");
    let held = snap["downloaded"].as_u64().unwrap() as usize;
    assert!(held > 0 && held <= CUT, "{tag}: held {held}");
    let want = flaky_body(FILE_LEN);
    let part = std::fs::read(part_path(&dir, "a.bin")).unwrap();
    assert_eq!(&part[..held], &want[..held], "{tag}");
    assert_eq!(st.ranges.lock().unwrap().last().cloned().unwrap(), format!("bytes={held}-"), "{tag}");

    // A new link to the same file goes on from the bytes held.
    st.dead.store(false, SeqCst);
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}{fresh}"), "{}").await.unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), want, "{tag}");
    assert_eq!(st.ranges.lock().unwrap().last().cloned().unwrap(), format!("bytes={held}-"), "{tag}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_resume_answered_with_a_web_page_keeps_its_bytes_and_waits_for_a_new_link() {
    page_on_resume_case("page-on-resume", PAGE_HTML, "/a.bin", "/a.bin?fresh=1").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_signed_link_answered_with_a_web_page_has_expired_not_asked_for_a_sign_in() {
    page_on_resume_case("page-signed", PAGE_HTML, "/a.bin?token=old", "/a.bin?token=new").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_resume_answered_with_chunked_json_keeps_its_bytes() {
    // No length, no ETag, no page type: nothing proves the same file, so nothing is written over the bytes held.
    page_on_resume_case("json-on-resume", PAGE_JSON, "/a.bin", "/a.bin?fresh=1").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_split_download_answered_with_a_web_page_keeps_every_part() {
    use std::sync::atomic::Ordering::SeqCst;
    use crate::http_dl::sidecar::{held_of, sidecar_path, Sidecar};
    let dir = tmpdir("page-split");
    let len = 9 * 1024 * 1024 + 123;
    let total = len as u64;
    let (port, st) = serve_flaky_len(len).await;
    st.cut_armed.store(false, SeqCst);
    st.page.store(PAGE_HTML, SeqCst);
    st.dead.store(true, SeqCst);
    let url = format!("http://127.0.0.1:{port}/big.bin");
    let data = flaky_body(len);
    // Four parts part-way, as a split download leaves them: the first done, the others at their own offsets.
    let mut segs = super::segments::plan_split(total, 4);
    segs[0].pos = segs[0].end + 1;
    segs[1].pos = segs[1].start + 1000;
    segs[3].pos = segs[3].start + 777_777;
    let mut part = vec![0xAAu8; len];
    for s in &segs {
        let (a, b) = (s.start as usize, s.pos as usize);
        part[a..b].copy_from_slice(&data[a..b]);
    }
    std::fs::write(part_path(&dir, "big.bin"), &part).unwrap();
    let mut sc = Sidecar::new(&url, "big.bin", Some(total), Some("\"v1\"".into()));
    sc.segments = segs.clone();
    sc.save(&sidecar_path(&dir, "big.bin")).unwrap();

    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let rec = DlRecord {
        id: "dl_1".into(),
        url: url.clone(),
        final_url: Some(url.clone()),
        name: "big.bin".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(total),
        held: held_of(&segs),
        validator: Some("\"v1\"".into()),
        resumable: true,
        parts_ok: true,
        segments: 4,
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_1".into(), Live::default());
        inner.records.insert("dl_1".into(), rec);
    }
    d.clone().transfer("dl_1".into()).await;
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "LINK_EXPIRED");
    // Every part keeps its own offset: no fallback cut the layout down to the bytes contiguous from the start.
    assert_eq!(Sidecar::load(&sidecar_path(&dir, "big.bin")).unwrap().segments, segs);
    assert!(!d.inner.lock().records["dl_1"].split_off);
    assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&segs)));
    let on_disk = std::fs::read(part_path(&dir, "big.bin")).unwrap();
    for s in &segs {
        let (a, b) = (s.start as usize, s.pos as usize);
        assert!(on_disk[a..b] == data[a..b], "part {a}..{b} changed");
    }

    // A new link to the same file goes on splitting from each part's own offset.
    st.dead.store(false, SeqCst);
    // Only what the new link asks for counts: the requests that met the page are dropped.
    st.ranges.lock().unwrap().clear();
    d.refresh_url("dl_1", &format!("{url}?fresh=1"), "{}").await.unwrap();
    wait_state(&d, "finished").await;
    assert!(std::fs::read(dir.join("big.bin")).unwrap() == data);
    let asked = st.ranges.lock().unwrap().clone();
    for s in &segs[1..] {
        assert!(asked.contains(&format!("bytes={}-{}", s.pos, s.end)), "part at {} not asked: {asked:?}", s.pos);
    }
    let prefix = crate::http_dl::sidecar::contiguous_prefix(&segs);
    assert!(!asked.iter().any(|r| r == &format!("bytes={prefix}-")), "fell back: {asked:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// A one-connection download whose resume gets file bytes as a 200 with no length and no ETag: it waits for a new link
/// with its bytes, marked as a link that can't prove them.
async fn unproven_whole_case(tag: &str) -> (PathBuf, u16, Arc<Flaky>, Arc<Downloads>, String, usize) {
    unproven_whole_at(tag, "/a.bin", true).await
}

/// `unproven_whole_case` at `path`; `offered`: whether the snapshot offers Start over on the link it has.
async fn unproven_whole_at(tag: &str, path: &str, offered: bool) -> (PathBuf, u16, Arc<Flaky>, Arc<Downloads>, String, usize) {
    use std::sync::atomic::Ordering::SeqCst;
    let dir = tmpdir(tag);
    let (port, st) = serve_flaky().await;
    st.page.store(PAGE_FILE200, SeqCst);
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}{path}"), r#"{"segments":1}"#).unwrap().id;
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "LINK_EXPIRED", "{tag}");
    let held = snap["downloaded"].as_u64().unwrap() as usize;
    assert!(held > 0 && held <= CUT, "{tag}: held {held}");
    assert!(d.inner.lock().records[&id].unproven_whole, "{tag}");
    assert_eq!(snap["unproven_whole"], offered, "{tag}");
    // Never written over: the part still holds the file's first bytes.
    let part = std::fs::read(part_path(&dir, "a.bin")).unwrap();
    assert_eq!(&part[..held], &flaky_body(FILE_LEN)[..held], "{tag}");
    (dir, port, st, d, id, held)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_from_link_expired_finishes_a_file_no_link_can_prove() {
    let (dir, _port, st, d, id, _held) = unproven_whole_case("unproven-start-over").await;
    // Start over (the card's button runs Retry): the bytes go and the same link downloads the file from 0.
    st.dead.store(false, std::sync::atomic::Ordering::SeqCst);
    d.retry(&id).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), flaky_body(FILE_LEN));
    let last = st.ranges.lock().unwrap().last().cloned().unwrap();
    assert!(last.is_empty() || last == "bytes=0-", "asked {last}");
    assert!(!d.inner.lock().records[&id].unproven_whole);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_is_refused_for_a_signed_link_and_the_bytes_stay() {
    use std::sync::atomic::Ordering::SeqCst;
    // A signed link is saved without its secret, so after a restart a probe of it would fail with the bytes gone:
    // Start over on the link it has is not offered, Retry is refused, and the bytes wait for a new link.
    let (dir, port, st, d, id, held) = unproven_whole_at("unproven-signed", "/a.bin?token=old", false).await;
    st.dead.store(false, SeqCst);
    assert_eq!(d.retry(&id).unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(d.state_of(&id), Some(State::NeedsLink));
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap()[..held], flaky_body(FILE_LEN)[..held]);
    // A fresh link to the same file still goes on, or starts over when it too can't prove the bytes.
    st.page.store(PAGE_NONE, SeqCst);
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/a.bin?token=new"), "{}").await.unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), flaky_body(FILE_LEN));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pasting_the_same_link_that_cannot_prove_the_file_starts_over() {
    use std::sync::atomic::Ordering::SeqCst;
    let (dir, port, st, d, id, held) = unproven_whole_case("unproven-same-link").await;
    // The same link pasted again would only meet the same answer: it starts over from 0 instead of waiting again.
    st.page.store(PAGE_NONE, SeqCst);
    st.dead.store(false, SeqCst);
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/a.bin"), "{}").await.unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), flaky_body(FILE_LEN));
    let asked = st.ranges.lock().unwrap().clone();
    assert_ne!(asked.last().cloned().unwrap(), format!("bytes={held}-"), "resumed: {asked:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// The same, on a wait you had paused before the restart (`resume_paused`): it starts over paused by you in the same
/// step, so a page read that finds this link never starts it, and it runs from 0 when you resume it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_unproven_link_on_a_wait_you_paused_starts_over_paused() {
    use std::sync::atomic::Ordering::SeqCst;
    let (dir, port, st, d, id, _held) = unproven_whole_case("unproven-same-link-paused").await;
    st.page.store(PAGE_NONE, SeqCst);
    st.dead.store(false, SeqCst);
    d.update(&id, |r, _| r.resume_paused = true);
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/a.bin"), "{}").await.unwrap();
    assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::User)));
    let r = d.inner.lock().records[&id].clone();
    assert!(r.held == 0 && !r.resume_paused && !r.unproven_whole);
    d.resume(&id).unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), flaky_body(FILE_LEN));
    let _ = std::fs::remove_dir_all(&dir);

    // With no mark, the same link added again with Add to queue (`paused`) starts over paused by you too: never a start.
    let (dir, port, st, d, id, _held) = unproven_whole_case("unproven-same-link-queued").await;
    st.page.store(PAGE_NONE, SeqCst);
    st.dead.store(false, SeqCst);
    assert!(!d.inner.lock().records[&id].resume_paused);
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/a.bin"), r#"{"paused":true}"#).await.unwrap();
    assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::User)));
    let r = d.inner.lock().records[&id].clone();
    assert!(r.held == 0 && !r.unproven_whole);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_bare_download_whose_look_before_resume_meets_a_page_keeps_its_bytes() {
    use std::sync::atomic::Ordering::SeqCst;
    use crate::http_dl::sidecar::{sidecar_path, Sidecar};
    let dir = tmpdir("bare-page");
    let (port, st) = serve_flaky().await;
    st.cut_armed.store(false, SeqCst);
    st.page.store(PAGE_HTML, SeqCst);
    st.dead.store(true, SeqCst);
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let data = flaky_body(FILE_LEN);
    // A record with no ETag or date (taken on the strength of equal bytes): every resume looks at the link first.
    std::fs::write(part_path(&dir, "a.bin"), &data[..CUT]).unwrap();
    let mut sc = Sidecar::new(&url, "a.bin", Some(FILE_LEN as u64), None);
    sc.set_single_pos(CUT as u64);
    sc.save(&sidecar_path(&dir, "a.bin")).unwrap();
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let rec = DlRecord {
        id: "dl_1".into(),
        url: url.clone(),
        final_url: Some(url.clone()),
        name: "a.bin".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(FILE_LEN as u64),
        held: CUT as u64,
        validator: None,
        resumable: true,
        segments: 1,
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_1".into(), Live::default());
        inner.records.insert("dl_1".into(), rec);
    }
    d.clone().transfer("dl_1".into()).await;
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "LINK_EXPIRED");
    assert_eq!(snap["downloaded"].as_u64(), Some(CUT as u64));
    // A page is a real page: the bytes stay for a new link, and the same link pasted again would not start over.
    assert!(!d.inner.lock().records["dl_1"].unproven_whole);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap()[..CUT], data[..CUT]);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_fresh_split_that_meets_a_page_falls_back_for_this_run_only() {
    use std::sync::atomic::Ordering::SeqCst;
    let dir = tmpdir("fresh-split-page");
    let len = 9 * 1024 * 1024 + 123;
    let (port, st) = serve_flaky_len(len).await;
    st.cut_armed.store(false, SeqCst);
    st.page.store(PAGE_HTML, SeqCst);
    st.dead.store(true, SeqCst);
    // The probe sees the file; every request for its bytes gets a sign-in page.
    st.probe_alive.store(true, SeqCst);
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap().id;
    let snap = wait_state(&d, "error").await;
    // Nothing was written, so one connection judged the page as a first request does: not a file, nothing kept.
    assert_eq!(snap["error"]["code"], "NOT_A_FILE");
    // The part goes just after the state changes.
    let t0 = Instant::now();
    while part_path(&dir, "big.bin").exists() {
        assert!(t0.elapsed() < Duration::from_secs(5), "the part file stayed");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // The parts did ask for their ranges before the fallback.
    assert!(st.ranges.lock().unwrap().iter().any(|r| r.starts_with("bytes=") && r.contains('-') && !r.ends_with('-')));
    // Splitting is not turned off for good: a page says nothing about whether the file can be split.
    assert!(!d.inner.lock().records[&id].split_off);
    let saved = std::fs::read_to_string(dir.join("maglev-downloads.json")).unwrap_or_default();
    assert!(!saved.contains("\"split_off\":true"), "{saved}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn converted_name_ends_in_its_extension_whatever_the_link_or_caller_named_it() {
    let mp3 = |n: &str| with_extension(n, "mp3");
    assert_eq!(mp3("video.mp4"), "video.mp3");
    assert_eq!(mp3("clip.m4a"), "clip.mp3");
    assert_eq!(mp3("Song.MP3"), "Song.mp3");
    assert_eq!(mp3("Song"), "Song.mp3");
    assert_eq!(mp3("a.b.webm"), "a.b.mp3");
    assert_eq!(mp3("Live at 3.30 pm"), "Live at 3.30 pm.mp3");
    assert_eq!(mp3(".hidden"), ".hidden.mp3");
    assert_eq!(with_extension("clip.webm", "opus"), "clip.opus");
    assert_eq!(with_extension("Song.Opus", "opus"), "Song.opus");
    assert_eq!(convert_ext(Some("opus")), Some("opus"));
    assert_eq!(convert_ext(Some("mp3")), Some("mp3"));
    assert_eq!(convert_ext(Some("m4a")), Some("m4a"));
    assert_eq!(convert_ext(None), None);
}

#[test]
fn opus_is_an_accepted_audio_format_that_implies_extract_audio() {
    let o = parse_options(r#"{"audio_format":"opus"}"#).unwrap();
    assert!(o.extract_audio);
    // A bit rate means nothing for Opus and is not an error.
    assert!(parse_options(r#"{"audio_format":"opus","mp3_bitrate":0}"#).is_ok());
    assert!(parse_options(r#"{"audio_format":"flac"}"#).is_err());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn opus_download_is_named_opus_and_recorded_as_a_conversion() {
    let dir = tmpdir("opus_name");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let opts = r#"{"segments":1,"audio_format":"opus","audio_title":"T","audio_artist":"A","headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;
    d.add(&format!("http://127.0.0.1:{port}/a.webm"), opts).unwrap();
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["name"], "a.opus");
    assert_eq!(snap["extract_audio"], true);
    assert_eq!(snap["audio_convert"]["format"], "opus");
    assert_eq!(snap["audio_convert"]["title"], "T");
    assert!(dir.join("a.opus.part").is_file());
    // The same link as MP3 or as plain extraction is another download; the same format again is a duplicate.
    let url = format!("http://127.0.0.1:{port}/a.webm");
    assert!(d.add(&url, r#"{"audio_format":"mp3","paused":true}"#).is_ok());
    assert_eq!(d.add(&url, opts).unwrap_err().code, ErrorCode::Duplicate);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mp3_download_is_named_mp3_even_from_an_mp4_link() {
    let dir = tmpdir("mp3_name");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let opts = r#"{"segments":1,"audio_format":"mp3","headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;
    d.add(&format!("http://127.0.0.1:{port}/a.mp4"), opts).unwrap();
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["name"], "a.mp3");
    assert!(dir.join("a.mp3.part").is_file());
}

#[test]
fn m4a_is_a_tag_post_step_that_knows_a_plain_sound_file() {
    // A plain file is the sound itself: if the tags can't be written it is kept as it is.
    let plain = parse_options(r#"{"audio_format":"m4a"}"#).unwrap();
    assert!(plain.extract_audio);
    assert!(plain.audio_as_is);
    // The sound of a video or of a stream is copied out first, as before.
    let video = parse_options(r#"{"audio_format":"m4a","extract_audio":true}"#).unwrap();
    assert!(video.extract_audio && !video.audio_as_is);
    let stream = parse_options(r#"{"audio_format":"m4a","stream":{"kind":"hls","variant_id":"v1"}}"#).unwrap();
    assert!(stream.extract_audio && !stream.audio_as_is);
    // The flag is the engine's own, never taken from the caller.
    assert!(!parse_options(r#"{"audio_as_is":true}"#).unwrap().audio_as_is);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn m4a_download_waits_for_its_tags_with_album_and_track() {
    let dir = tmpdir("m4a_tags");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let opts = r#"{"segments":1,"audio_format":"m4a","name":"Song.mp4","audio_title":"T","audio_artist":"A","audio_album":"Al","audio_track":4,"audio_track_total":12,"headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;
    d.add(&format!("http://127.0.0.1:{port}/a.mp4"), opts).unwrap();
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["name"], "Song.m4a");
    assert_eq!(snap["extract_audio"], true);
    assert_eq!(snap["mux_needed"], true);
    assert_eq!(snap["audio_convert"]["format"], "m4a");
    assert_eq!(snap["audio_convert"]["album"], "Al");
    assert_eq!(snap["audio_convert"]["track"], 4);
    assert_eq!(snap["audio_convert"]["track_total"], 12);
    assert_eq!(snap["audio_convert"]["as_is"], true);
    assert!(dir.join("Song.m4a.part").is_file());
}

#[test]
fn a_record_saved_before_m4a_tags_still_loads() {
    let old: AudioConvert = serde_json::from_str(r#"{"format":"opus","kbps":0,"title":"T","artist":"A","cover_path":""}"#).unwrap();
    assert_eq!((old.album.as_str(), old.track, old.track_total, old.as_is), ("", 0, 0, false));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn extract_audio_rejects_parts_and_allows_a_stream_and_parallel_video_download() {
    let dir = tmpdir("extract_opts");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let bad_parts = r#"{"extract_audio":true,"parts":{"video":{"url":"https://v.test/v"},"audio":{"url":"https://a.test/a"}}}"#;
    assert_eq!(d.add("https://v.test/v", bad_parts).unwrap_err().code, ErrorCode::InvalidArgument);
    // Two plain files are joined, never mixed with a stream.
    let bad_both = r#"{"extract_audio":true,"stream":{"kind":"hls","variant_id":"v1"},"parts":{"video":{"url":"https://v.test/v"},"audio":{"url":"https://a.test/a"}}}"#;
    assert_eq!(d.add("https://v.test/v", bad_both).unwrap_err().code, ErrorCode::InvalidArgument);
    // A stream may have its sound taken out (m4a) or converted (mp3); the two are different downloads of one link.
    let m4a = r#"{"paused":true,"extract_audio":true,"stream":{"kind":"hls","variant_id":"v1"}}"#;
    let mp3 = r#"{"paused":true,"audio_format":"mp3","name":"Song.mp3","stream":{"kind":"hls","variant_id":"v1"}}"#;
    let plain = r#"{"paused":true,"stream":{"kind":"hls","variant_id":"v1"}}"#;
    d.add("https://v.test/m.m3u8", m4a).unwrap();
    d.add("https://v.test/m.m3u8", mp3).unwrap();
    d.add("https://v.test/m.m3u8", plain).unwrap();
    assert_eq!(d.add("https://v.test/m.m3u8", m4a).unwrap_err().code, ErrorCode::Duplicate);
    let snaps = d.snapshots();
    assert!(snaps.iter().any(|r| r["extract_audio"] == true && r["audio_convert"]["format"] == "mp3"));

    // Saving the video and extracting audio from the same combined-file URL are distinct downloads.
    d.add("https://x.test/video.mp4", r#"{"paused":true}"#).unwrap();
    d.add("https://x.test/video.mp4", r#"{"paused":true,"extract_audio":true}"#).unwrap();
    assert_eq!(
        d.add("https://x.test/video.mp4", r#"{"paused":true,"extract_audio":true}"#).unwrap_err().code,
        ErrorCode::Duplicate
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn extract_audio_waits_in_verifying_survives_retry_and_cleans_part_on_finish() {
    let dir = tmpdir("extract_flow");
    let port = serve().await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let opts = r#"{"audio_language":"gu","segments":1,"extract_audio":true,"name":"clip.m4a","headers":{"User-Agent":"PageUA/1","Referer":"https://page.test/v","Origin":"https://page.test","Cookies":[{"host":"127.0.0.1","cookie":"sid=abc"}]}}"#;
    let id = d.add(&format!("http://127.0.0.1:{port}/a.mp4"), opts).unwrap().id;
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["mux_needed"], true);
    assert_eq!(snap["extract_audio"], true);
    assert_eq!(snap["mux_language"], "gu");
    assert_eq!(snap["name"], "clip.m4a");
    assert!(dir.join("clip.m4a.part").is_file());
    assert!(!dir.join("clip.m4a").exists());

    // Failure keeps the downloaded .part, surfaces the extraction reason, and Retry brings it back to verifying.
    d.finish_mux(&id, false, Some("This video has no sound track")).unwrap();
    assert_eq!(d.state_of(&id), Some(State::Error(DlError::MuxFailed)));
    let err_snap = d.snapshots();
    assert_eq!(err_snap[0]["error"]["code"], "MUX_FAILED");
    assert_eq!(err_snap[0]["error"]["message"], "This video has no sound track");
    assert!(dir.join("clip.m4a.part").is_file());
    d.retry(&id).unwrap();
    assert_eq!(d.state_of(&id), Some(State::Verifying));
    d.finish_mux(&id, false, None).unwrap();
    assert_eq!(d.snapshots()[0]["error"]["message"], "Couldn't take the sound from this video. Try again.");
    d.retry(&id).unwrap();
    assert_eq!(d.state_of(&id), Some(State::Verifying));
    let snap2 = d.snapshots();
    assert_eq!(snap2[0]["mux_needed"], true);
    assert_eq!(snap2[0]["extract_audio"], true);
    d.shutdown();

    // A new process keeps Verifying + mux_needed + extract_audio until Kotlin finishes.
    let d2 = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    assert_eq!(d2.state_of(&id), Some(State::Verifying));
    assert_eq!(d2.snapshots()[0]["mux_needed"], true);
    assert_eq!(d2.snapshots()[0]["extract_audio"], true);

    std::fs::write(dir.join("clip.m4a"), vec![7u8; 123]).unwrap();
    d2.finish_mux(&id, true, None).unwrap();
    assert_eq!(d2.state_of(&id), Some(State::Finished));
    assert!(!dir.join("clip.m4a.part").exists());
    assert_eq!(std::fs::metadata(dir.join("clip.m4a")).unwrap().len(), 123);
    let done_snap = d2.snapshots();
    assert_eq!(done_snap[0]["mux_needed"], false);
    assert_eq!(done_snap[0]["size"], 123);
    let _ = std::fs::remove_dir_all(&dir);
}

/// One HLS media playlist of two MPEG-TS segments (`/ts.m3u8`), or of two fMP4 segments (`/fmp4.m3u8`).
async fn serve_hls() -> u16 {
    serve_media("video/mp4", false).await
}

const ENC_KEY: &[u8; 16] = b"0123456789abcdef";

/// One AES-128 segment as `/enc.m3u8` describes it.
fn encrypted(plain: &[u8]) -> Vec<u8> {
    use aes::cipher::{block_padding::Pkcs7, BlockEncryptMut, KeyIvInit};
    let mut iv = [0u8; 16];
    iv[15] = 1;
    cbc::Encryptor::<aes::Aes128>::new(ENC_KEY.into(), &iv.into()).encrypt_padded_vec_mut::<Pkcs7>(plain)
}

/// Serve identical bytes with different labels so body guessing cannot satisfy these cases.
async fn serve_media(mime: &'static str, partial: bool) -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let later_sent = std::sync::Arc::new(tokio::sync::Notify::new());
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else { return };
            let later_sent = later_sent.clone();
            tokio::spawn(async move {
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
                let ts_packet = |fill: u8| {
                    let mut p = vec![fill; 188];
                    p[0] = 0x47;
                    p.repeat(4)
                };
                let mut status = "200 OK";
                let (ctype, body): (&str, Vec<u8>) = match path.as_str() {
                    "/ts.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\ns0.ts\n#EXTINF:4,\ns1.ts\n#EXT-X-ENDLIST\n".to_vec()),
                    "/subs.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",NAME=\"French\",LANGUAGE=\"fr\",URI=\"fr.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=80000,SUBTITLES=\"s\"\nts.m3u8\n".to_vec()),
                    "/fr.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXTINF:4,\na.vtt\n#EXTINF:4,\nb.vtt\n#EXT-X-ENDLIST\n".to_vec()),
                    "/a.vtt" => ("text/vtt", b"WEBVTT\n\n00:01.000 --> 00:02.000\nBonjour".to_vec()),
                    "/b.vtt" => ("text/vtt", b"WEBVTT\n\n00:05.000 --> 00:06.000\nSalut".to_vec()),
                    "/subs.mpd" => ("application/dash+xml", br#"<MPD mediaPresentationDuration="PT8S"><Period><AdaptationSet mimeType="video/mp4"><Representation id="1" bandwidth="100"><BaseURL>film.mp4</BaseURL></Representation></AdaptationSet><AdaptationSet lang="fr" mimeType="application/ttml+xml"><Representation id="2"><BaseURL>fr.dfxp</BaseURL></Representation></AdaptationSet></Period></MPD>"#.to_vec()),
                    "/fr.dfxp" => ("application/ttml+xml", b"<tt><body><p begin=\"1s\" end=\"2s\">Bonjour</p></body></tt>".to_vec()),
                    "/fmp4.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4,\ns0.m4s\n#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI=\"init-two.mp4\"\n#EXTINF:4,\ns1.m4s\n#EXT-X-ENDLIST\n".to_vec()),
                    "/media.m3u8" | "/range.m3u8" => {
                        let last = if path == "/range.m3u8" { "#EXT-X-BYTERANGE:8@8\nrange.ts" } else { "last.ts" };
                        let list = format!("#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nfirst.ts\n#EXTINF:4,\n{last}\n#EXT-X-ENDLIST\n");
                        ("application/vnd.apple.mpegurl", list.into_bytes())
                    }
                    "/master.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=50000\nchild.m3u8\n".to_vec()),
                    "/master-audio.m3u8" | "/master-audio-reordered.m3u8" => {
                        let audio = [
                            "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"sound\",NAME=\"English\",LANGUAGE=\"en\",DEFAULT=YES,URI=\"sound-en.m3u8\"\n",
                            "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"sound\",NAME=\"French\",LANGUAGE=\"fr\",URI=\"sound-fr.m3u8\"\n",
                        ];
                        let video = [
                            "#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=640x360,AUDIO=\"sound\"\nvideo-low.m3u8\n",
                            "#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=1920x1080,AUDIO=\"sound\"\nvideo-high.m3u8\n",
                        ];
                        let order = if path.contains("reordered") { [1, 0] } else { [0, 1] };
                        let body = format!("#EXTM3U\n{}{}{}{}", audio[order[0]], audio[order[1]], video[order[0]], video[order[1]]);
                        ("application/vnd.apple.mpegurl", body.into_bytes())
                    }
                    "/video-low.m3u8" | "/video-high.m3u8" | "/sound-en.m3u8" | "/sound-fr.m3u8" => {
                        let segment = path.trim_start_matches('/').replace(".m3u8", ".ts");
                        let body = format!("#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n{segment}\n#EXT-X-ENDLIST\n");
                        ("text/html", body.into_bytes())
                    }

                    "/blocked.m3u8" => ("text/plain", b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=50000\nblocked.css\n".to_vec()),
                    "/two-qualities.m3u8" => ("text/plain", concat!(
                        "#EXTM3U\n",
                        "#EXT-X-STREAM-INF:BANDWIDTH=512000,RESOLUTION=640x360\nblocked.css\n",
                        "#EXT-X-STREAM-INF:BANDWIDTH=256000,RESOLUTION=320x180\nchild.m3u8\n",
                    ).as_bytes().to_vec()),
                    "/blocked.css" => ("text/css", b"<!doctype html><title>Sign in</title>".to_vec()),
                    "/child.m3u8" => ("text/html", b"#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nfirst.ts\n#EXTINF:4,\nlast.ts\n#EXT-X-ENDLIST\n".to_vec()),
                    "/ordered.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nfirst.ts\n#EXTINF:4,\nordered-page.ts\n#EXTINF:4,\nlater.ts\n#EXT-X-ENDLIST\n".to_vec()),
                    "/ordered-page.ts" => {
                        // The later response must be sent before this failure can reach the downloader.
                        later_sent.notified().await;
                        // It is asked for again a few times.
                        later_sent.notify_one();
                        (mime, b"<html>\0B".to_vec())
                    }
                    "/later.ts" => ("video/mp2t", ts_packet(3)),
                    "/languages.mpd" => ("application/dash+xml", br#"<MPD type="static" mediaPresentationDuration="PT10S"><Period>
                        <AdaptationSet mimeType="video/mp4" lang="de"><Representation id="v"><BaseURL>v.mp4</BaseURL></Representation></AdaptationSet>
                        <AdaptationSet mimeType="audio/mp4" lang="en"><Representation id="a"><BaseURL>en.m4a</BaseURL></Representation></AdaptationSet>
                        <AdaptationSet mimeType="audio/mp4" lang="pt-BR"><Representation id="b"><BaseURL>br.m4a</BaseURL></Representation></AdaptationSet>
                        <AdaptationSet mimeType="audio/mp4"><Label>Spanish</Label><Representation id="c"><BaseURL>unknown.m4a</BaseURL></Representation></AdaptationSet>
                    </Period></MPD>"#.to_vec()),
                    "/index.mpd" | "/mislabeled.mpd" => (if path == "/mislabeled.mpd" { "text/html" } else { "application/dash+xml" }, br#"<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT30S">
                        <Period><AdaptationSet mimeType="video/mp4"><Representation id="r" bandwidth="50000" height="480">
                        <BaseURL>movie.mp4</BaseURL><SegmentBase indexRange="100-500"/>
                        </Representation></AdaptationSet></Period></MPD>"#.to_vec()),
                    "/first.ts" => ("application/octet-stream", b"<html>\0A".to_vec()),
                    "/last.ts" | "/range.ts" | "/movie.mp4" => {
                        if path == "/range.ts" {
                            assert!(req.to_ascii_lowercase().contains("range: bytes=8-15"));
                            status = "206 Partial Content\r\nContent-Range: bytes 8-15/16";
                        } else if partial {
                            status = "206 Partial Content\r\nContent-Range: bytes 0-7/8";
                        }
                        (mime, b"<html>\0B".to_vec())
                    }
                    "/enc.m3u8" => ("application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.php\",IV=0x00000000000000000000000000000001\n#EXTINF:4,\nenc-a.ts\n#EXTINF:4,\nenc-b.ts\n#EXT-X-ENDLIST\n".to_vec()),
                    "/key.php" => (mime, ENC_KEY.to_vec()),
                    "/enc-a.ts" => (mime, encrypted(b"<html>\0A")),
                    "/enc-b.ts" => (mime, encrypted(b"<html>\0B")),
                    "/s0.ts" => ("video/mp2t", ts_packet(1)),
                    "/s1.ts" => ("video/mp2t", ts_packet(2)),
                    _ => ("video/mp4", vec![9u8; 500]),
                };
                let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Type: {ctype}\r\nConnection: close\r\n\r\n", body.len());
                if sock.write_all(head.as_bytes()).await.is_ok()
                    && sock.write_all(&body).await.is_ok()
                    && sock.shutdown().await.is_ok()
                    && path == "/later.ts"
                {
                    later_sent.notify_one();
                }
            });
        }
    });
    port
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_web_page_instead_of_a_playlist_returns_not_a_file() {
    let dir = tmpdir("playlist-page");
    let port = serve_media("video/mp2t", false).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    for path in ["blocked.m3u8", "blocked.css"] {
        let url = format!("http://127.0.0.1:{port}/{path}");
        assert_eq!(d.probe_stream(&url, "{}").await.unwrap_err().code, ErrorCode::NotAFile);
    }
    // A valid lower quality must not hide a page returned for the first rendition.
    let child = format!("http://127.0.0.1:{port}/child.m3u8");
    assert!(d.probe_stream(&child, "{}").await.is_ok());
    let master = format!("http://127.0.0.1:{port}/two-qualities.m3u8");
    for options in ["{}", r#"{"list_stream_qualities":true}"#] {
        assert_eq!(d.probe_stream(&master, options).await.unwrap_err().code, ErrorCode::NotAFile);
    }
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

async fn media_case_options(downloads: &Downloads, url: &str, dash: bool) -> String {
    if dash {
        r#"{"stream":{"kind":"dash","variantId":"v0.0"}}"#.to_string()
    } else {
        // Use the inspected ID: this URL can be a master or a standalone media playlist.
        let probe = downloads.probe_stream(url, "{}").await.unwrap();
        assert_eq!(probe.variants.len(), 1);
        serde_json::json!({"stream":{"kind":"hls","variantId":probe.variants[0].id},"stream_chunks":3}).to_string()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn manifest_subtitles_save_selected_text_without_exposing_urls() {
    let port = serve_hls().await;
    for (kind, path, ext) in [("hls", "subs.m3u8", "vtt"), ("dash", "subs.mpd", "ttml")] {
        let dir = tmpdir(ext);
        let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
        let url = format!("http://127.0.0.1:{port}/{path}");
        let probe = d.probe_stream(&url, "{}").await.unwrap();
        assert_eq!(probe.subtitle_tracks.len(), 1);
        assert!(!serde_json::to_string(&probe).unwrap().contains("127.0.0.1"));
        let caption = &probe.subtitle_tracks[0];
        assert_eq!(caption.lang.as_deref(), Some("fr"));
        let opts = serde_json::json!({"name":"French", "stream":{"kind":kind,"variantId":caption.id}});
        d.add(&url, &opts.to_string()).unwrap();
        wait_state(&d, "finished").await;
        let text = std::fs::read_to_string(dir.join(format!("French.{ext}"))).unwrap();
        assert!(text.contains("Bonjour"));
        if kind == "hls" {
            assert_eq!(text.matches("WEBVTT").count(), 1);
            assert!(text.ends_with("Salut\n\n"));
        }
        d.shutdown();
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn hls_media_fixture_submits_the_inspected_master_variant() {
    let dir = tmpdir("hls-inspected-fixture");
    let port = serve_media("video/mp2t", false).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/master.m3u8");
    let probe = d.probe_stream(&url, "{}").await.unwrap();
    assert_eq!(probe.variants.len(), 1);
    let options = parse_options(&media_case_options(&d, &url, false).await).unwrap();
    assert_eq!(options.stream.unwrap().variant_id, probe.variants[0].id);
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn hls_master_reorder_resolves_the_inspected_video_and_audio_ids() {
    use crate::http_dl::stream::{self, fetch::ReqCtx, ResolveFail, StreamError, StreamKind, StreamSpec};
    let port = serve_media("video/mp2t", false).await;
    let origin = format!("http://127.0.0.1:{port}");
    let ctx = ReqCtx {
        client: crate::http_dl::client::Client::new(), asked_password: Default::default(),
        origin_host: "127.0.0.1".into(), origin_https: false, origin_port: None,
        user_agent: None, referer: None, origin: None, cookie: None, auth: None, host_cookies: Vec::new(),
    };
    let before = stream::probe(&ctx, &format!("{origin}/master-audio.m3u8"), true).await.unwrap();
    let high = before.variants.iter().find(|v| v.height == Some(1080)).unwrap();
    let french = before.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("fr")).unwrap();
    assert!(high.audio_track_ids.as_ref().unwrap().contains(&french.id));
    let spec = StreamSpec { kind: StreamKind::Hls, variant_id: high.id.clone(), audio_id: Some(french.id.clone()) };
    let reordered = format!("{origin}/master-audio-reordered.m3u8");
    for _ in 0..2 {
        let resolved = stream::resolve(&ctx, &reordered, &spec).await.unwrap();
        assert_eq!(resolved.tracks.len(), 2);
        assert_eq!(resolved.tracks[0].items[0].url, format!("{origin}/video-high.ts"));
        assert_eq!(resolved.tracks[1].items[0].url, format!("{origin}/sound-fr.ts"));
    }
    let missing = StreamSpec { audio_id: Some("missing".into()), ..spec };
    assert!(matches!(stream::resolve(&ctx, &reordered, &missing).await, Err(ResolveFail::Stream(StreamError::Unsupported))));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mux_language_comes_from_the_resolved_audio_only() {
    let port = serve_media("video/mp2t", false).await;
    for (kind, selection, expected) in [
        ("hls", None, Some("en")), ("hls", Some("fr"), Some("fr")),
        ("dash", None, Some("en")), ("dash", Some("pt-BR"), Some("pt-BR")), ("dash", Some("unknown"), None),
    ] {
        let dir = tmpdir(&format!("mux-lang-{kind}-{selection:?}"));
        let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
        let path = if kind == "hls" { "master-audio-reordered.m3u8" } else { "languages.mpd" };
        let url = format!("http://127.0.0.1:{port}/{path}");
        let probe = d.probe_stream(&url, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let audio = selection.map(|lang| &probe.audio_tracks.iter().find(|a| a.lang.as_deref().unwrap_or("unknown") == lang).unwrap().id);
        let opts = serde_json::json!({"stream":{"kind":kind,"variant_id":probe.variants[0].id,"audio_id":audio}});
        d.add(&url, &opts.to_string()).unwrap();
        let snap = wait_state(&d, "verifying").await;
        assert_eq!(snap.get("mux_language"), expected.map(serde_json::Value::from).as_ref(), "{kind} {selection:?}");
        d.shutdown();
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// Check the retained bytes as well as the state, including a valid segment before a page.
async fn media_case(path: &str, mime: &'static str, partial: bool, reject: bool) {
    let dir = tmpdir(&format!("{path}-reject-{reject}-partial-{partial}"));
    let port = serve_media(mime, partial).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let dash = path.ends_with(".mpd");
    let url = format!("http://127.0.0.1:{port}/{path}");
    let opts = media_case_options(&d, &url, dash).await;
    d.add(&url, &opts).unwrap();
    let start = Instant::now();
    loop {
        let cur = d.snapshots().first().cloned().unwrap_or(Value::Null);
        // A whole DASH track passes through verifying on its way to finished. TS waits there for rewrap.
        if cur["state"] == "error" || cur["state"] == "finished" || (!dash && cur["state"] == "verifying") {
            let name = cur["name"].as_str().unwrap();
            let mut expected = if dash { Vec::new() } else { b"<html>\0A".to_vec() };
            if reject {
                assert_eq!(cur["error"]["code"], "NOT_A_FILE", "{path} {mime} {}", cur["state"]);
                assert!(!dir.join(name).exists());
            } else {
                assert_eq!(cur["state"], if dash { "finished" } else { "verifying" });
                expected.extend_from_slice(b"<html>\0B");
            }
            let file = if dash && !reject { dir.join(name) } else { part_path(&dir, name) };
            assert_eq!(std::fs::read(file).unwrap(), expected);
            break;
        }
        // A page is asked for again for about seven seconds.
        assert!(start.elapsed() < Duration::from_secs(25), "{cur}");
        tokio::time::sleep(Duration::from_millis(15)).await;
    }
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_segment() {
    media_case("media.m3u8", "Text/HTML; charset=utf-8", false, true).await;
}

/// The playlist the browser found on a page: the page in place of a piece may be a sign-in there, so it waits for you with
/// the pieces it has. One you pasted (above) was found on no page and ends, as it always did.
#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_found_stream_waits_for_you_when_a_page_comes_in_place_of_a_piece() {
    let dir = tmpdir("found-stream");
    let port = serve_media("text/html", false).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/media.m3u8");
    let opts = r#"{"stream":{"kind":"hls","variantId":"v0"},"stream_chunks":3,"page_url":"https://page.test/watch"}"#
        .replace("v0", &crate::http_dl::stream::plan::media_variant_id(&url));
    d.add(&url, &opts).unwrap();
    let start = Instant::now();
    loop {
        let cur = d.snapshots().first().cloned().unwrap_or(Value::Null);
        assert_ne!(cur["state"], "error", "{cur}");
        if cur["state"] == "needs_link" {
            assert_eq!((cur["error"]["code"].as_str(), cur["session_wait"].as_str()), (Some("PAGE_INSTEAD"), Some("open")));
            assert_eq!(std::fs::read(part_path(&dir, cur["name"].as_str().unwrap())).unwrap(), b"<html>\0A");
            break;
        }
        assert!(start.elapsed() < Duration::from_secs(25), "{cur}");
        tokio::time::sleep(Duration::from_millis(15)).await;
    }
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_range() {
    media_case("range.m3u8", "Application/XHTML+XML; charset=utf-8", false, true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_whole_200() {
    media_case("index.mpd", "application/xhtml+xml", false, true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_whole_206() {
    media_case("index.mpd", "text/html", true, true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_keeps_mislabeled_hls_child() {
    media_case("master.m3u8", "video/mp2t", false, false).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_keeps_mislabeled_dash_manifest() {
    media_case("mislabeled.mpd", "video/mp4", false, false).await;
}

/// PHP labels everything `text/html` unless told otherwise, so a real key and real segments often carry that label.
#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_keeps_a_key_and_segments_labelled_as_a_page() {
    media_case("enc.m3u8", "text/html; charset=UTF-8", false, false).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_ordered_failure_keeps_only_prefix() {
    media_case("ordered.m3u8", "text/html", false, true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn media_mime_keeps_binary_starting_with_tags() {
    media_case("range.m3u8", "application/octet-stream", false, false).await;
    media_case("index.mpd", "video/mp4", true, false).await;
}

/// A stream you paused before the restart that lost its link (`resume_paused`) takes its new link through
/// `refresh_stream_url` and stays paused for the app's page read; the same link added again as a plain Download
/// (`start`) starts it. The mark goes with the link either way.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stream_paused_before_the_restart_stays_paused_for_the_page_read_and_runs_for_a_plain_add() {
    let port = serve_hls().await;
    let dir = tmpdir("stream-paused-before");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/fmp4.m3u8");
    let opts = r#"{"name":"Clip","paused":true,"stream":{"kind":"hls","variant_id":"v0"}}"#
        .replace("v0", &crate::http_dl::stream::plan::media_variant_id(&url));
    let id = d.add(&url, &opts).unwrap().id;
    wait_state(&d, "paused").await;
    let wait_marked = |d: &Arc<Downloads>| {
        d.update(&id, |r, _| {
            r.state = State::NeedsLink;
            r.paused_tag = None;
            r.resume_paused = true;
        })
    };
    let state = |d: &Arc<Downloads>| d.update(&id, |r, _| (r.state, r.resume_paused, r.start_paused)).unwrap();
    wait_marked(&d);
    d.refresh_url(&id, &url, r#"{"from_read":true}"#).await.unwrap();
    assert_eq!(state(&d), (State::Paused(PauseReason::User), false, false));
    wait_marked(&d);
    d.refresh_url(&id, &url, r#"{"start":true}"#).await.unwrap();
    let (st, mark, hold) = state(&d);
    assert!(!matches!(st, State::Paused(_) | State::NeedsLink), "{st:?}");
    assert!(!mark && !hold);
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn single_track_video_rewrap_falls_back_to_the_original_container() {
    let port = serve_hls().await;
    // A video stream of one MPEG-TS track: named `.mp4` from the start, and it waits for Kotlin's rewrap.
    let dir = tmpdir("rewrap-ts");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/ts.m3u8");
    let opts = r#"{"name":"Clip","stream":{"kind":"hls","variant_id":"v0"}}"#.replace("v0", &crate::http_dl::stream::plan::media_variant_id(&url));
    let id = d.add(&url, &opts).unwrap().id;
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["name"], "Clip.mp4");
    assert_eq!(snap["mux_needed"], true);
    assert_eq!(snap["remux_to_mp4"], true);
    assert_eq!(snap["extract_audio"], false);
    assert_eq!(std::fs::metadata(dir.join("Clip.mp4.part")).unwrap().len(), 188 * 8);
    // The rewrap can't be done: the bytes finish as the `.ts` they are, not as a failed download.
    d.finish_mux(&id, false, Some("This video and sound can't be joined into one file.")).unwrap();
    let snap = d.snapshots()[0].clone();
    assert_eq!((snap["state"].clone(), snap["name"].clone()), ("finished".into(), "Clip.ts".into()));
    assert_eq!(std::fs::metadata(dir.join("Clip.ts")).unwrap().len(), 188 * 8);
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);

    // An audio save of the same stream is never rewrapped: it waits for the sound copy, as `.m4a`.
    let dir = tmpdir("rewrap-audio");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/ts.m3u8");
    let opts = r#"{"name":"Clip","audio_language":"es","extract_audio":true,"stream":{"kind":"hls","variant_id":"v0"}}"#.replace("v0", &crate::http_dl::stream::plan::media_variant_id(&url));
    d.add(&url, &opts).unwrap();
    let snap = wait_state(&d, "verifying").await;
    assert_eq!(snap["name"], "Clip.m4a");
    assert_eq!(snap["mux_language"], "es");
    assert_eq!((snap["mux_needed"].clone(), snap["remux_to_mp4"].clone()), (true.into(), false.into()));
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);

    // Flatten an fMP4 for tagging. A failed attempt must never rename its bytes to .ts.
    let dir = tmpdir("rewrap-fmp4");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let url = format!("http://127.0.0.1:{port}/fmp4.m3u8");
    let opts = r#"{"name":"Clip","stream":{"kind":"hls","variant_id":"v0"}}"#.replace("v0", &crate::http_dl::stream::plan::media_variant_id(&url));
    let id = d.add(&url, &opts).unwrap().id;
    let pending = wait_state(&d, "verifying").await;
    assert_eq!(pending["remux_to_mp4"], true);
    let original = std::fs::read(dir.join("Clip.mp4.part")).unwrap();
    d.finish_mux(&id, false, Some("Unsupported codec")).unwrap();
    assert_eq!(std::fs::read(dir.join("Clip.mp4")).unwrap(), original);
    let snap = wait_state(&d, "finished").await;
    assert_eq!(snap["name"], "Clip.mp4");
    assert_eq!(snap["remux_to_mp4"], false);
    d.shutdown();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn post_photo_uses_the_served_type_before_claiming_a_filename() {
    let dir = tmpdir("post-photo");
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut request = [0; 4096];
            if socket.read(&mut request).await.is_err() {
                continue;
            }
            let _ = socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nContent-Length: 6\r\nConnection: close\r\n\r\n\xff\xd8\xff\xe0\xff\xd9").await;
        }
    });
    let options = json!({
        "name":"My trip.東京 2.png", "segments":1, "page_url":"https://site.test/post",
        "from_read":true, "photo_suffix":true, "sort":false
    });
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add(&format!("http://{addr}/image.png"), &options.to_string()).unwrap();
    wait_state(&d, "finished").await;
    server.abort();
    assert!(dir.join("My trip.東京 2.jpg").is_file(), "the CDN sent JPEG at a PNG address");
    assert_eq!(std::fs::read(dir.join("My trip.東京 2.jpg")).unwrap(), b"\xff\xd8\xff\xe0\xff\xd9");
    assert!(!dir.join("My trip.東京 2.png").exists());
    let _ = std::fs::remove_dir_all(&dir);
}
