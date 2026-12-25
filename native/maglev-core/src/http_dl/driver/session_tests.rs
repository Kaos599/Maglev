//! A download the site stopped for you goes on with the browser's session (specs/link-downloads/PassedCheck.tla).

use super::*;
use std::sync::atomic::{AtomicU8, AtomicUsize, Ordering::SeqCst};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const LEN: usize = 300_000;
const CHECK: u8 = 0;
const SIGN_IN: u8 = 1;
const PAGE: u8 = 2;
const MARKED_PAGE: u8 = 3;

struct Site {
    /// The cookie the site is content with now.
    good: parking_lot::Mutex<String>,
    /// What it answers without that cookie.
    mode: AtomicU8,
    /// Once: send half the file, then want this cookie.
    cut_then: parking_lot::Mutex<Option<String>>,
    /// The size of the file it serves.
    len: AtomicUsize,
    hits: AtomicUsize,
    starts: parking_lot::Mutex<Vec<usize>>,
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
    let good = st.good.lock().clone();
    if !req.contains(&format!("sid={good}\r\n")) {
        let (head, text) = match st.mode.load(SeqCst) {
            CHECK => ("403 Forbidden\r\ncf-mitigated: challenge", "<html>one moment</html>"),
            SIGN_IN => ("401 Unauthorized", "<html>sign in</html>"),
            MARKED_PAGE => ("200 OK", "<html><script>window._cf_chl_opt={}</script></html>"),
            _ => ("200 OK", "<html>a page</html>"),
        };
        let out = format!("HTTP/1.1 {head}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
        return sock.write_all(out.as_bytes()).await;
    }
    let file = body(st.len.load(SeqCst));
    let range = req.split("range: bytes=").nth(1).and_then(|r| r.split("\r\n").next()).unwrap_or("0-");
    let (a, b) = range.split_once('-').unwrap_or(("0", ""));
    let start: usize = a.parse().unwrap_or(0);
    let end = b.parse::<usize>().map(|e| e + 1).unwrap_or(file.len()).min(file.len());
    if end - start > 1 {
        st.starts.lock().push(start);
    }
    let head = format!(
        "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nETag: \"v{}\"\r\nContent-Range: bytes {start}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        file.len(), end - 1, file.len(), end - start
    );
    sock.write_all(head.as_bytes()).await?;
    let cut = if end - start > 1 { st.cut_then.lock().take() } else { None };
    if let Some(next) = cut {
        *st.good.lock() = next;
        sock.write_all(&file[start..LEN / 2]).await?;
        return sock.flush().await;
    }
    sock.write_all(&file[start..end]).await
}

async fn site(mode: u8) -> (u16, Arc<Site>) {
    let st = Arc::new(Site {
        good: parking_lot::Mutex::new("ok".into()),
        mode: AtomicU8::new(mode),
        cut_then: parking_lot::Mutex::new(None),
        len: AtomicUsize::new(LEN),
        hits: AtomicUsize::new(0),
        starts: parking_lot::Mutex::new(Vec::new()),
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
    assert_eq!(st.starts.lock().last().copied(), Some(held), "nothing is downloaded twice");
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
async fn a_pasted_page_ends_and_a_found_one_ends_after_the_last_try() {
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
    for sid in ["a", "b"] {
        assert_eq!(d.refresh_url(&id, "", &session(sid)).await.unwrap_err().code, ErrorCode::PageInstead);
        assert_eq!(wait_state(&d, "needs_link").await["session_wait"], "open");
    }
    assert_eq!(d.refresh_url(&id, "", &session("c")).await.unwrap_err().code, ErrorCode::NotAFile);
    assert_eq!(wait_state(&d, "error").await["error"]["code"], "NOT_A_FILE");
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
    assert_eq!(snap["session_wait"], Value::Null);
    let hits = st.hits.load(SeqCst);
    assert_eq!(d.refresh_url(&id, "", &session("ok")).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(st.hits.load(SeqCst), hits);
    let _ = std::fs::remove_dir_all(&dir);
}
