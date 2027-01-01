//! A download the site stopped for you goes on with the browser's session (specs/link-downloads/PassedCheck.tla).

use super::session::WaitFor;
use super::*;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicUsize, Ordering::SeqCst};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const LEN: usize = 300_000;
const CHECK: u8 = 0;
const SIGN_IN: u8 = 1;
const PAGE: u8 = 2;
const MARKED_PAGE: u8 = 3;
/// A 401 that asks for a name and password itself, as many home servers do.
const PASSWORD: u8 = 4;
/// A check sent as a busy server's answer, with a time to come back.
const BUSY_CHECK: u8 = 5;
const REFUSED: u8 = 6;

struct Site {
    /// The cookie the site is content with now.
    good: parking_lot::Mutex<String>,
    /// What it answers without that cookie.
    mode: AtomicU8,
    /// Once: send half the file, then want this cookie.
    cut_then: parking_lot::Mutex<Option<String>>,
    /// Hold the cut response open until a test observes saved progress.
    cut_wait: AtomicBool,
    /// The size of the file it serves.
    len: AtomicUsize,
    hits: AtomicUsize,
    starts: parking_lot::Mutex<Vec<(String, usize)>>,
    /// Too busy to look at anyone's cookie: 503 with this Retry-After.
    busy: parking_lot::Mutex<Option<&'static str>>,
    /// Requests for /a.bin wait here before they are answered.
    hold: AtomicBool,
}

fn body(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i * 7 % 251) as u8).collect()
}

async fn answer(mut sock: TcpStream, st: Arc<Site>) -> std::io::Result<()> {
    let mut req = Vec::new();
    let mut buf = [0u8; 2048];
    while !req.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = sock.read(&mut buf).await?;
        if n == 0 {
            return Ok(());
        }
        req.extend_from_slice(&buf[..n]);
    }
    let req = String::from_utf8_lossy(&req).to_ascii_lowercase();
    st.hits.fetch_add(1, SeqCst);
    while st.hold.load(SeqCst) && req.starts_with("get /a.bin") {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let busy = *st.busy.lock();
    if let Some(wait) = busy {
        let out = format!("HTTP/1.1 503 Service Unavailable\r\nRetry-After: {wait}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return sock.write_all(out.as_bytes()).await;
    }
    let good = st.good.lock().clone();
    if !req.contains(&format!("sid={good}\r\n")) {
        let (head, text) = match st.mode.load(SeqCst) {
            CHECK => ("403 Forbidden\r\ncf-mitigated: challenge", "<html>one moment</html>"),
            SIGN_IN => ("401 Unauthorized", "<html>sign in</html>"),
            PASSWORD => ("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Library, main\"", "<html>no entry</html>"),
            BUSY_CHECK => ("503 Service Unavailable\r\nRetry-After: 1\r\ncf-mitigated: challenge", "<html>one moment</html>"),
            REFUSED => ("403 Forbidden", "<html>no</html>"),
            MARKED_PAGE => ("200 OK", "<html><script>window._cf_chl_opt={}</script></html>"),
            _ => ("200 OK", "<html>a page</html>"),
        };
        let out = format!("HTTP/1.1 {head}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
        return sock.write_all(out.as_bytes()).await;
    }
    let len = st.len.load(SeqCst);
    let range = req.split("range: bytes=").nth(1).and_then(|r| r.split("\r\n").next()).unwrap_or("0-");
    let (a, b) = range.split_once('-').unwrap_or(("0", ""));
    let start: usize = a.parse().unwrap_or(0);
    let end = b.parse::<usize>().map(|e| e + 1).unwrap_or(len).min(len);
    if end - start > 1 {
        st.starts.lock().push((good, start));
    }
    // Record a range in the accepting session before generating megabytes of fixture data.
    let file = body(len);
    let head = format!(
        "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nETag: \"v{}\"\r\nContent-Range: bytes {start}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        file.len(), end - 1, file.len(), end - start
    );
    sock.write_all(head.as_bytes()).await?;
    let cut = if end - start > 1 { st.cut_then.lock().take() } else { None };
    if let Some(next) = cut {
        sock.write_all(&file[start..start + (end - start) / 2]).await?;
        sock.flush().await?;
        // This test-controlled gate keeps the connection open until saved progress is observed.
        if st.cut_wait.load(SeqCst) {
            while st.cut_wait.load(SeqCst) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        } else {
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        *st.good.lock() = next;
        return Ok(());
    }
    sock.write_all(&file[start..end]).await
}

async fn site(mode: u8) -> (u16, Arc<Site>) {
    let st = Arc::new(Site {
        good: parking_lot::Mutex::new("ok".into()),
        mode: AtomicU8::new(mode),
        cut_then: parking_lot::Mutex::new(None),
        cut_wait: AtomicBool::new(false),
        len: AtomicUsize::new(LEN),
        hits: AtomicUsize::new(0),
        starts: parking_lot::Mutex::new(Vec::new()),
        busy: parking_lot::Mutex::new(None),
        hold: AtomicBool::new(false),
    });
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let served = st.clone();
    tokio::spawn(async move {
        while let Ok((sock, _)) = listener.accept().await {
            let st = served.clone();
            tokio::spawn(async move {
                let _ = answer(sock, st).await;
            });
        }
    });
    (port, st)
}

fn tmpdir(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-session-{}-{tag}", std::process::id()));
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
        assert!(t0.elapsed() < Duration::from_secs(30), "timed out waiting for {state}: {cur}");
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

fn engine(dir: &Path) -> Arc<Downloads> {
    Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, Vec::new())
}

fn found(sid: &str) -> String {
    format!(r#"{{"segments":1,"page_url":"https://page.test/files","headers":{{"Cookie":"sid={sid}"}}}}"#)
}

fn session(sid: &str) -> String {
    format!(r#"{{"session":true,"headers":{{"Cookie":"sid={sid}"}}}}"#)
}

/// Your tap on Try the download again, in the named open of the site's page.
fn tapped(open: &str, sid: &str) -> String {
    format!(r#"{{"session":true,"session_tap":true,"session_open":"{open}","headers":{{"Cookie":"sid={sid}"}}}}"#)
}

/// The same, from the named open of the site's page.
fn session_from(open: &str, sid: &str) -> String {
    format!(r#"{{"session":true,"session_open":"{open}","headers":{{"Cookie":"sid={sid}"}}}}"#)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_waits_and_goes_on_with_the_session_that_passed_it() {
    let dir = tmpdir("check");
    let (port, st) = site(CHECK).await;
    *st.cut_then.lock() = Some("passed".into());
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("ok")).unwrap().id;
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["error"]["code"], "SITE_CHECK");
    assert_eq!(snap["session_wait"], "open");
    let held = snap["downloaded"].as_u64().unwrap() as usize;
    assert!(held > 0);

    d.refresh_url(&id, "", &session("passed")).await.unwrap();
    wait_state(&d, "finished").await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), body(LEN));
    assert_eq!(st.starts.lock().last().map(|(_, start)| *start), Some(held), "nothing is downloaded twice");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_try_per_session_and_three_at_most() {
    let dir = tmpdir("three");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    assert_eq!(wait_state(&d, "needs_link").await["error"]["code"], "AUTH_REQUIRED");
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("old")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits, "the same session is never tried again");
    for sid in ["a", "b", "c"] {
        assert_eq!(d.refresh_url(&id, "", &session(sid)).await.unwrap_err().code, ErrorCode::AuthRequired, "{sid}");
        assert_eq!(d.refresh_url(&id, "", &session(sid)).await.unwrap_err().code, ErrorCode::InvalidState, "{sid}");
    }
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["session_wait"], "over");
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits, "after three it stops asking");
    // Another link is yours to give, and it starts the count again.
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/b.bin"), &found("ok")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pasted_page_ends_and_a_found_one_goes_on_waiting_after_the_last_no() {
    let dir = tmpdir("page");
    let (port, _st) = site(PAGE).await;
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let d = engine(&dir);
    d.add(&url, r#"{"segments":1}"#).unwrap();
    assert_eq!(wait_state(&d, "error").await["error"]["code"], "NOT_A_FILE");

    let dir2 = tmpdir("page-found");
    let d = engine(&dir2);
    let id = d.add(&url, &found("old")).unwrap().id;
    assert_eq!(wait_state(&d, "needs_link").await["error"]["code"], "PAGE_INSTEAD");
    for (sid, then) in [("a", "open"), ("b", "open"), ("c", "over")] {
        assert_eq!(d.refresh_url(&id, "", &session(sid)).await.unwrap_err().code, ErrorCode::PageInstead);
        let snap = wait_state(&d, "needs_link").await;
        assert_eq!((snap["error"]["code"].as_str(), snap["session_wait"].as_str()), (Some("PAGE_INSTEAD"), Some(then)));
    }
    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&dir2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_known_check_page_is_named_and_a_probe_names_it_too() {
    let dir = tmpdir("marks");
    let (port, _st) = site(MARKED_PAGE).await;
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let d = engine(&dir);
    assert_eq!(d.probe_url(&url, &found("old")).await.unwrap_err().code, ErrorCode::SiteCheck);
    // A pasted link stopped by a check waits as well: the check says nothing about the file.
    d.add(&url, r#"{"segments":1}"#).unwrap();
    assert_eq!(wait_state(&d, "needs_link").await["error"]["code"], "SITE_CHECK");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn another_file_is_never_written_after_the_saved_bytes() {
    let dir = tmpdir("other");
    let (port, st) = site(CHECK).await;
    *st.cut_then.lock() = Some("passed".into());
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("ok")).unwrap().id;
    let held = wait_state(&d, "needs_link").await["downloaded"].as_u64().unwrap() as usize;
    st.len.store(LEN + 5, SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("passed")).await.unwrap_err().code, ErrorCode::FileChanged);
    let part = std::fs::read(part_path(&dir, "a.bin")).unwrap();
    assert_eq!(&part[..held], &body(LEN)[..held]);
    // You gave it no other link, so the answer to a session doesn't end it.
    let snap = d.snapshots()[0].clone();
    assert_eq!((snap["state"].as_str(), snap["session_wait"].as_str()), (Some("needs_link"), Some("open")));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_cookies_in_another_order_are_the_same_session() {
    let dir = tmpdir("order");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), r#"{"segments":1,"page_url":"https://page.test/files"}"#).unwrap().id;
    wait_state(&d, "needs_link").await;
    let one = r#"{"host":"127.0.0.1","cookie":"a=1","host_only":true}"#;
    let two = r#"{"host":"127.0.0.1","cookie":"b=2","host_only":true}"#;
    let jar = |x: &str, y: &str| format!(r#"{{"session":true,"headers":{{"Cookies":[{x},{y}]}}}}"#);
    assert_eq!(d.refresh_url(&id, "", &jar(one, two)).await.unwrap_err().code, ErrorCode::AuthRequired);
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &jar(two, one)).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_from_a_private_tab_never_takes_a_session() {
    let dir = tmpdir("private");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let opts = r#"{"segments":1,"page_url":"https://page.test/files","private_tab":true}"#;
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), opts).unwrap().id;
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!(snap["private_tab"], true, "backups need the flag even with no stats tag");
    assert_eq!(snap["session_wait"], Value::Null);
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_try_the_site_never_answered_costs_nothing() {
    let dir = tmpdir("unanswered");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let hits = st.hits.load(SeqCst);
    // Wi-Fi only, on mobile data: the site isn't asked, however often the page loads.
    d.set_blocked(&["wifi".to_string()]);
    assert!(d.network_blocked());
    for sid in ["ok", "ok", "other", "third", "ok"] {
        assert_eq!(d.refresh_url(&id, "", &session(sid)).await.unwrap_err().code, ErrorCode::Blocked, "{sid}");
    }
    assert_eq!(st.hits.load(SeqCst), hits);
    d.set_blocked(&[]);
    // A busy server says nothing about the session either.
    *st.busy.lock() = Some("0");
    for _ in 0..4 {
        assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::HttpStatus);
    }
    let snap = d.snapshots()[0].clone();
    assert_eq!((snap["error"]["code"].as_str(), snap["session_wait"].as_str()), (Some("SITE_CHECK"), Some("open")));
    *st.busy.lock() = None;
    // It named 0 seconds, and is left alone for a moment all the same.
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::HttpStatus);
    assert_eq!(st.hits.load(SeqCst), hits, "a named 0 switched the wait off");
    tokio::time::sleep(Duration::from_millis(5100)).await;
    d.refresh_url(&id, "", &session("ok")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_busy_server_is_left_alone_for_as_long_as_it_asks() {
    let dir = tmpdir("busy");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    *st.busy.lock() = Some("6");
    let busy = d.refresh_url(&id, "", &session("ok")).await.unwrap_err();
    assert_eq!((busy.code, busy.retry_after_secs), (ErrorCode::HttpStatus, Some(6)));
    *st.busy.lock() = None;
    let hits = st.hits.load(SeqCst);
    // Your tap waits like any other ask, and hears how long.
    for ask in [session("ok"), tapped("one", "ok")] {
        let soon = d.refresh_url(&id, "", &ask).await.unwrap_err();
        assert_eq!(soon.code, ErrorCode::HttpStatus);
        assert!(matches!(soon.retry_after_secs, Some(1..=6)), "{:?}", soon.retry_after_secs);
    }
    assert_eq!(st.hits.load(SeqCst), hits, "asked before the time it named");
    tokio::time::sleep(Duration::from_millis(6100)).await;
    d.refresh_url(&id, "", &session("ok")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_busy_server_that_names_no_time_is_left_alone_too() {
    let dir = tmpdir("busy-no-time");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    // An empty Retry-After names nothing.
    *st.busy.lock() = Some("");
    assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::HttpStatus);
    *st.busy.lock() = None;
    let hits = st.hits.load(SeqCst);
    // A page that loads again and again, the same session or another, and the page opened again.
    for ask in [session("ok"), session("ok"), session("other"), session_from("two", "ok")] {
        assert_eq!(d.refresh_url(&id, "", &ask).await.unwrap_err().code, ErrorCode::HttpStatus);
    }
    assert_eq!(st.hits.load(SeqCst), hits, "asked again at once");
    // Nothing was counted.
    assert_eq!(d.snapshots()[0]["session_wait"], "open");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn only_an_answer_about_the_link_is_a_no() {
    let e = |code| EngineError::new(code, "");
    for code in [ErrorCode::SiteCheck, ErrorCode::AddAgain, ErrorCode::SharePrivate, ErrorCode::ShareGone, ErrorCode::StreamLive] {
        assert!(session::is_a_no(&e(code)), "{code:?}");
    }
    // A Wi-Fi with a sign-in page sends every plain link to an address of its own: the link's site said nothing.
    for code in [ErrorCode::Network, ErrorCode::Blocked, ErrorCode::ShareQuota, ErrorCode::InvalidState, ErrorCode::LocalRedirect, ErrorCode::LanAddress] {
        assert!(!session::is_a_no(&e(code)), "{code:?}");
    }
    assert!(session::is_a_no(&EngineError::http_status(404, "")));
    for status in [408, 429, 500, 503] {
        assert!(!session::is_a_no(&EngineError::http_status(status, "")), "{status}");
    }
}

#[test]
fn how_long_a_link_is_left_alone() {
    let wait = |e: EngineError, named| session::wait_after(&EngineError { retry_after_secs: named, ..e }, false).map(|w| w.as_secs());
    let own = |e: EngineError| session::wait_after(&e, true).map(|w| w.as_secs());
    let status = |s| EngineError::http_status(s, "");
    let code = |c| EngineError::new(c, "");
    assert_eq!(wait(status(503), None), Some(30));
    assert_eq!(wait(status(429), Some(90)), Some(90));
    assert_eq!(wait(status(429), Some(0)), Some(5), "a named 0 is no reason to ask at every load");
    assert_eq!(wait(code(ErrorCode::ShareQuota), None), Some(30));
    // A Wi-Fi's sign-in page answers for the site: by a redirect, or with an address of its own for every name.
    for c in [ErrorCode::LocalRedirect, ErrorCode::LanAddress] {
        assert_eq!(wait(code(c), None), Some(30), "{c:?}");
        assert_eq!(own(code(c)), None, "{c:?}: your own server sent it, and no wait changes that");
    }
    assert_eq!(own(status(503)), Some(30));
    for e in [status(404), code(ErrorCode::Network), code(ErrorCode::Blocked), code(ErrorCode::SiteCheck)] {
        assert_eq!(wait(e.clone(), None), None, "{e}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_tap_asks_once_with_the_same_cookies_and_after_the_last_no() {
    let dir = tmpdir("tap");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let ask = async |json: String| d.refresh_url(&id, "", &json).await.unwrap_err().code;
    let wait = || d.snapshots()[0]["session_wait"].clone();
    // The site takes the session it already gave you, so nothing changed. Your tap costs none of the three.
    for n in 1..=4 {
        let hits = st.hits.load(SeqCst);
        assert_eq!(ask(tapped("one", "old")).await, ErrorCode::AuthRequired, "{n}");
        assert_eq!(st.hits.load(SeqCst), hits + 1, "one tap is one try");
        assert_eq!(wait(), "open");
    }
    assert_eq!(ask(session_from("one", "old")).await, ErrorCode::InvalidState, "by itself it still isn't asked");
    for sid in ["a", "b", "c"] {
        assert_eq!(ask(session_from("one", sid)).await, ErrorCode::AuthRequired);
    }
    assert_eq!(wait(), "over");
    assert_eq!(ask(session_from("one", "ok")).await, ErrorCode::InvalidState);
    assert_eq!(ask(tapped("one", "c")).await, ErrorCode::AuthRequired);
    // Opening the page again still allows its one more after a tap there.
    assert_eq!(ask(tapped("two", "d")).await, ErrorCode::AuthRequired);
    assert_eq!(ask(session_from("two", "e")).await, ErrorCode::AuthRequired);
    assert_eq!(ask(session_from("two", "f")).await, ErrorCode::InvalidState);
    *st.good.lock() = "f".into();
    d.refresh_url(&id, "", &tapped("two", "f")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_tap_never_asks_beside_another_try_nor_for_a_private_download() {
    let dir = tmpdir("tap-twice");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let id = d.add(&url, &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let hits = st.hits.load(SeqCst);
    st.hold.store(true, SeqCst);
    let (asking, of) = (d.clone(), id.clone());
    let first = tokio::spawn(async move { asking.refresh_url(&of, "", &tapped("one", "old")).await });
    while st.hits.load(SeqCst) == hits {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(d.refresh_url(&id, "", &tapped("one", "old")).await.unwrap_err().code, ErrorCode::InvalidState);
    st.hold.store(false, SeqCst);
    assert_eq!(first.await.unwrap().unwrap_err().code, ErrorCode::SiteCheck);
    assert_eq!(st.hits.load(SeqCst), hits + 1);

    let dir2 = tmpdir("tap-private");
    let d = engine(&dir2);
    let id = d.add(&url, r#"{"segments":1,"page_url":"https://page.test/files","private_tab":true}"#).unwrap().id;
    wait_state(&d, "needs_link").await;
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &tapped("one", "ok")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&dir2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cookie_the_links_site_never_gets_is_no_new_session() {
    let dir = tmpdir("others");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let jar = |sid: &str, ad: u32| {
        format!(
            r#"{{"session":true,"headers":{{"Cookie":"sid={sid}","Cookies":[{{"host":"127.0.0.1","cookie":"sid={sid}","host_only":true}},{{"host":"page.test","cookie":"seen={ad}","host_only":true}}]}}}}"#
        )
    };
    assert_eq!(d.refresh_url(&id, "", &jar("a", 1)).await.unwrap_err().code, ErrorCode::AuthRequired);
    let hits = st.hits.load(SeqCst);
    for ad in 2..8 {
        assert_eq!(d.refresh_url(&id, "", &jar("a", ad)).await.unwrap_err().code, ErrorCode::InvalidState, "{ad}");
    }
    assert_eq!(st.hits.load(SeqCst), hits);
    d.refresh_url(&id, "", &jar("ok", 9)).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_sign_in_in_more_steps_than_tries_goes_on_after_the_page_is_opened_again() {
    let dir = tmpdir("steps");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    for step in ["name", "password", "code"] {
        assert_eq!(d.refresh_url(&id, "", &session_from("one", step)).await.unwrap_err().code, ErrorCode::AuthRequired);
    }
    assert_eq!(d.snapshots()[0]["session_wait"], "over");
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session_from("one", "ok")).await.unwrap_err().code, ErrorCode::InvalidState);
    // Opened again: the page you left off at changes nothing, the end of the sign-in does.
    assert_eq!(d.refresh_url(&id, "", &session_from("two", "code")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    d.refresh_url(&id, "", &session_from("two", "ok")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn opening_the_page_again_allows_one_more_and_not_two() {
    let dir = tmpdir("one-more");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let ask = async |open: &str, sid: &str| d.refresh_url(&id, "", &session_from(open, sid)).await.unwrap_err().code;
    assert_eq!(ask("one", "a").await, ErrorCode::AuthRequired);
    // With tries left it asks at once, also with the same cookies, and that one isn't counted.
    assert_eq!(ask("two", "a").await, ErrorCode::AuthRequired);
    assert_eq!(ask("two", "a").await, ErrorCode::InvalidState);
    assert_eq!(ask("two", "b").await, ErrorCode::AuthRequired);
    assert_eq!(d.snapshots()[0]["session_wait"], "open");
    assert_eq!(ask("two", "c").await, ErrorCode::AuthRequired);
    assert_eq!(d.snapshots()[0]["session_wait"], "over");
    assert_eq!(ask("three", "d").await, ErrorCode::AuthRequired);
    let hits = st.hits.load(SeqCst);
    assert_eq!(ask("three", "e").await, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_in_several_parts_waits_for_you_and_goes_on_too() {
    let dir = tmpdir("parts");
    let (port, st) = site(PAGE).await;
    let len = 9 * 1024 * 1024 + 123;
    st.len.store(len, SeqCst);
    *st.cut_then.lock() = Some("passed".into());
    st.cut_wait.store(true, SeqCst);
    let d = engine(&dir);
    let opts = found("ok").replace(r#""segments":1"#, r#""segments":4"#);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &opts).unwrap().id;
    // The server must not invalidate the old session until the engine has written bytes, independent of load.
    tokio::time::timeout(Duration::from_secs(30), async {
        loop {
            if d.snapshots().first().and_then(|s| s["downloaded"].as_u64()).unwrap_or(0) > 0 { break; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }).await.expect("the first part never saved progress");
    st.cut_wait.store(false, SeqCst);
    let snap = wait_state(&d, "needs_link").await;
    assert!(snap["downloaded"].as_u64().unwrap() > 0);
    assert_eq!((snap["error"]["code"].as_str(), snap["session_wait"].as_str()), (Some("PAGE_INSTEAD"), Some("open")));
    d.refresh_url(&id, "", &session("passed")).await.unwrap();
    wait_state(&d, "finished").await;
    assert!(std::fs::read(dir.join("a.bin")).unwrap() == body(len), "not the file");
    let _ = std::fs::remove_dir_all(&dir);
}

/// Over several connections most of the saved bytes lie after a gap. Whatever the site stops the download with, it waits at
/// once, keeps the bytes of every part, and each part goes on from where it stood.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_site_that_stops_a_download_in_several_parts_costs_none_of_its_bytes() {
    use crate::http_dl::sidecar::{held_of, sidecar_path, Sidecar};
    for (tag, mode, code) in [
        ("check", CHECK, "SITE_CHECK"),
        ("busy-check", BUSY_CHECK, "SITE_CHECK"),
        ("marked-page", MARKED_PAGE, "SITE_CHECK"),
        ("refused", REFUSED, "LINK_REFUSED"),
        ("sign-in", SIGN_IN, "AUTH_REQUIRED"),
    ] {
        let dir = tmpdir(&format!("parts-{tag}"));
        let (port, st) = site(mode).await;
        let len = 9 * 1024 * 1024 + 123;
        st.len.store(len, SeqCst);
        *st.cut_then.lock() = Some("passed".into());
        let d = engine(&dir);
        let opts = found("ok").replace(r#""segments":1"#, r#""segments":4"#);
        let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &opts).unwrap().id;
        let snap = wait_state(&d, "needs_link").await;
        assert_eq!((snap["error"]["code"].as_str(), snap["session_wait"].as_str()), (Some(code), Some("open")), "{tag}");
        let layout = Sidecar::load(&sidecar_path(&dir, "a.bin")).expect("a resume file").segments;
        assert_eq!(layout.len(), 4, "{tag}: the parts were given up");
        assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&layout)), "{tag}");
        assert!(!d.inner.lock().records[&id].split_off, "{tag}");
        // An old request can still be running when needs_link arrives. Identify the
        // resumed requests by their accepted session, independent of completion order.
        d.refresh_url(&id, "", &session("passed")).await.unwrap();
        wait_state(&d, "finished").await;
        assert!(std::fs::read(dir.join("a.bin")).unwrap() == body(len), "{tag}: not the file");
        let mut left: Vec<usize> = layout.iter().filter(|s| s.pos <= s.end).map(|s| s.pos as usize).collect();
        let mut asked: Vec<_> = st.starts.lock().iter()
            .filter(|(sid, _)| sid == "passed").map(|(_, pos)| *pos).collect();
        left.sort();
        asked.sort();
        assert_eq!(asked, left, "{tag}: bytes were downloaded twice");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_late_answer_never_brings_back_a_link_you_replaced() {
    let dir = tmpdir("late");
    let (port, st) = site(CHECK).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    wait_state(&d, "needs_link").await;
    let hits = st.hits.load(SeqCst);
    st.hold.store(true, SeqCst);
    let (asking, of) = (d.clone(), id.clone());
    let late = tokio::spawn(async move { asking.refresh_url(&of, "", &session("late")).await });
    while st.hits.load(SeqCst) == hits {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // Your own link runs half way, and the site stops it as well.
    *st.cut_then.lock() = Some("late".into());
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/b.bin"), &found("ok")).await.unwrap();
    let t0 = Instant::now();
    while d.snapshots()[0]["state"] != "needs_link" || st.good.lock().as_str() != "late" {
        assert!(t0.elapsed() < Duration::from_secs(30), "{}", d.snapshots()[0]);
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    st.hold.store(false, SeqCst);
    assert_eq!(late.await.unwrap().unwrap_err().code, ErrorCode::InvalidState);
    let snap = d.snapshots()[0].clone();
    assert_eq!(snap["state"], "needs_link");
    assert!(snap["url_display"].as_str().unwrap().ends_with("/b.bin"), "{snap}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_signed_link_the_phone_keeps_is_still_kept_after_a_session() {
    let dir = tmpdir("signed");
    let (port, _st) = site(CHECK).await;
    let d = engine(&dir);
    let opts = r#"{"segments":1,"page_url":"https://page.test/files"}"#;
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin?token=abcdef0123456789"), opts).unwrap().id;
    wait_state(&d, "needs_link").await;
    let kept = || d.inner.lock().records[&id].keep_link;
    assert!(kept());
    d.refresh_url(&id, "", &session("ok")).await.unwrap();
    assert!(kept());
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_site_that_asks_for_a_password_itself_is_offered_no_session() {
    // The browser answers that prompt on its own and its cookies stay the same, so no session gets this download the file.
    let stream = found("old").replace(r#""segments":1"#, r#""segments":1,"stream":{"kind":"hls","variant_id":"v"}"#);
    for (tag, path, opts) in [("password", "a.bin", found("old")), ("password-stream", "a.m3u8", stream)] {
        let dir = tmpdir(tag);
        let (port, st) = site(PASSWORD).await;
        let d = engine(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/{path}"), &opts).unwrap().id;
        let snap = wait_state(&d, "needs_link").await;
        // The code and the status stay: they pick the words, and say that a name and password are what is missing.
        assert_eq!((snap["error"]["code"].as_str(), snap["error"]["http_status"].as_u64()), (Some("AUTH_REQUIRED"), Some(401)), "{tag}");
        assert_eq!(snap["session_wait"], Value::Null, "{tag}");
        let hits = st.hits.load(SeqCst);
        for ask in [session("new"), tapped("one", "new")] {
            assert_eq!(d.refresh_url(&id, "", &ask).await.unwrap_err().code, ErrorCode::InvalidState, "{tag}");
        }
        assert_eq!(st.hits.load(SeqCst), hits, "{tag}: the site isn't asked for nothing");
        // The saved list says so too.
        let saved = serde_json::to_value(&d.inner.lock().records[&id]).unwrap();
        assert_eq!(session::session_wait(&serde_json::from_value(saved).unwrap()), None, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_password_prompt_half_way_ends_the_tries_and_a_new_link_starts_over() {
    let dir = tmpdir("password-later");
    let (port, st) = site(SIGN_IN).await;
    let d = engine(&dir);
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), &found("old")).unwrap().id;
    assert_eq!(wait_state(&d, "needs_link").await["session_wait"], "open");
    st.mode.store(PASSWORD, SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("a")).await.unwrap_err().code, ErrorCode::AuthRequired);
    assert_eq!(d.snapshots()[0]["session_wait"], Value::Null);
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("b")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    // Your own link runs half way, and there the site wants a sign-in on its page: the browser can help again.
    st.mode.store(SIGN_IN, SeqCst);
    *st.cut_then.lock() = Some("later".into());
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/b.bin"), &found("ok")).await.unwrap();
    let snap = wait_state(&d, "needs_link").await;
    assert_eq!((snap["error"]["code"].as_str(), snap["session_wait"].as_str()), (Some("AUTH_REQUIRED"), Some("open")));
    d.refresh_url(&id, "", &session("later")).await.unwrap();
    wait_state(&d, "finished").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_record_from_before_the_marks_takes_no_session() {
    let mut old = serde_json::to_value(DlRecord {
        state: State::NeedsLink,
        error: Some(WaitFor::Check.info(Some(403))),
        ..DlRecord::default()
    })
    .unwrap();
    let now: DlRecord = serde_json::from_value(old.clone()).unwrap();
    assert_eq!(session::session_wait(&now), Some("open"));
    old.as_object_mut().unwrap().remove("link_cut");
    let before: DlRecord = serde_json::from_value(old).unwrap();
    assert_eq!(session::session_wait(&before), None);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn backup_only_gets_whole_link_proof_without_a_query_or_sign_in() {
    let dir = tmpdir("backup-link-proof");
    let d = engine(&dir);
    d.set_blocked(&["wifi".to_string()]);
    let plain = d.add("https://example.invalid/plain.bin", "{}").unwrap().id;
    let query = d.add("https://example.invalid/query.bin?select=one", "{}").unwrap().id;
    let authenticated = d.add("https://user:pass@example.invalid/auth.bin", "{}").unwrap().id;
    let private = d.add("https://example.invalid/private.bin", r#"{"private_tab":true}"#).unwrap().id;
    let cut = d.add("https://example.invalid/cut.bin", "{}").unwrap().id;
    d.inner.lock().records.get_mut(&cut).unwrap().link_cut = true;

    let snapshots = d.snapshots();
    let get = |id: &str| snapshots.iter().find(|snapshot| snapshot["id"].as_str() == Some(id)).unwrap();
    assert_eq!(get(&plain)["backup_link_whole"], true);
    assert_eq!(get(&query)["url_display"], "https://example.invalid/query.bin");
    for id in [query, authenticated, private, cut] {
        assert_eq!(get(&id)["backup_link_whole"], false);
    }
    let _ = std::fs::remove_dir_all(&dir);
}
