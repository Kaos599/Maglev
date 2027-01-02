//! A waiting download and a saved password (`driver/sign_in.rs`, model `specs/link-downloads/SignIn.tla`). The test site
//! speaks plain http, so the password is made with `SignIn::any_scheme`; the address rules are tested in
//! `http_dl/sign_in_tests.rs`.

use super::*;
use crate::http_dl::sign_in::Asking;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// A word that stands nowhere else in what Maglev writes down, so finding it means that the password is there.
const PASSWORD: &str = "Vq7RuneMothKiln";
/// "ann:" and [`PASSWORD`], as the site gets it.
const GOOD: &str = "Basic YW5uOlZxN1J1bmVNb3RoS2lsbg==";
const FILE: &[u8] = b"the whole file";
/// What the site gives for `key=B`, and for any link with [`ELSEWHERE`]: as long as [`FILE`], with an ETag of its own.
const OTHER: &[u8] = b"some other one";
/// A token that ran out: the site looks at the password first and then gives no file.
const STALE: &str = "StaleToken";
/// A token or a time that leads to [`OTHER`].
const ELSEWHERE: &str = "1700003600";
/// In a link with `bare=1`, whose file has no ETag: this server sends the file whole whatever it is asked for, or a range
/// only when that is the first byte.
const NO_RANGES: &str = "NoRanges";
const FIRST_BYTE: &str = "FirstByte";
/// The same, and what such a server says to any later range: it lets a link through once, or it is busy by then.
const SLICE_SAYS: [(&str, &str); 7] = [
    ("OnceRefused", "403 Forbidden"),
    ("OnceAsked", "401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\""),
    ("OnceChecked", "403 Forbidden\r\ncf-mitigated: challenge"),
    ("OnceCheckAsks", "401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"\r\ncf-mitigated: challenge"),
    ("OnceGone", "410 Gone"),
    ("OnceBusy", "429 Too Many Requests\r\nRetry-After: 300"),
    ("OncePage", "200 OK\r\nContent-Type: text/html"),
];
const SLICE: usize = crate::http_dl::rules::OVERLAP_SLICE as usize;
/// What is on disk of a file behind such a link: more than one slice is compared.
const HELD: usize = 3 * SLICE;
const CHECK_PAGE: &[u8] = b"<html><script>window._cf_chl_opt={}</script></html>";

/// The file behind a link with `bare=1`, or another one of its size. They begin alike, as files of one kind do.
fn long(other: bool) -> Vec<u8> {
    (0..4 * SLICE).map(|i| if other && i >= SLICE { 255 } else { (i % 251) as u8 }).collect()
}

type Seen = Arc<Mutex<Vec<Option<String>>>>;

/// What the site does with a request. It can change between two of them.
#[derive(Clone, Copy)]
enum Asks {
    /// 401 for this area. Only "Media" takes [`GOOD`].
    Area(&'static str),
    /// Gives the file to everyone.
    Nobody,
    /// 403, without asking for anything.
    Closed,
    /// 401 that asks for no name and password: the token in the link is no good.
    Token,
    /// 401 for "Media" from a check that a person is there.
    Check,
    /// The same from a check that only its page names.
    MarkedCheck,
    /// 403 from a check, without a word about a sign-in.
    ClosedCheck,
    /// Too busy to answer anyone.
    Busy,
    /// 401 for "Media", and too busy once the password is there.
    BusyAfter,
    /// 401 for "Media" only past the first byte. It takes [`GOOD`] once and asks again after that.
    TakesOnce,
    /// The same, but it takes [`GOOD`] every time.
    TakesLater,
}

/// One file behind a Basic sign-in for "Media". Logs the `Authorization` of each request, and takes `wait` to check one.
async fn site(wait: Duration) -> (u16, Seen) {
    let (port, seen, _) = changing_site(wait).await;
    (port, seen)
}

async fn changing_site(wait: Duration) -> (u16, Seen, Arc<Mutex<Asks>>) {
    let asks = Arc::new(Mutex::new(Asks::Area("Media")));
    let now = asks.clone();
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    let seen = Seen::default();
    let log = seen.clone();
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = l.accept().await {
            let (log, now) = (log.clone(), now.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match sock.read(&mut chunk).await {
                        Ok(n) if n > 0 => buf.extend_from_slice(&chunk[..n]),
                        _ => return,
                    }
                }
                let head = String::from_utf8_lossy(&buf).into_owned();
                let field = |name: &str| {
                    head.lines().find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.eq_ignore_ascii_case(name).then(|| v.trim().to_string())
                    })
                };
                let auth = field("authorization");
                let signed = {
                    let mut log = log.lock();
                    log.push(auth.clone());
                    log.iter().filter(|a| a.as_deref() == Some(GOOD)).count()
                };
                if auth.is_some() {
                    tokio::time::sleep(wait).await;
                }
                let line = head.lines().next().unwrap_or_default();
                let other = line.contains("key=B") || line.contains(ELSEWHERE);
                let tag = if other { "v2" } else { "v1" };
                let bare = line.contains("bare=1");
                let made = if bare { long(other) } else { Vec::new() };
                let file: &[u8] = if bare { &made } else if other { OTHER } else { FILE };
                let etag = if bare { String::new() } else { format!("ETag: \"{tag}\"\r\n") };
                let kind = format!("Content-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n{etag}Connection: close");
                let span = field("range").and_then(|r| {
                    let (a, b) = r.strip_prefix("bytes=")?.split_once('-')?;
                    let last = file.len() - 1;
                    let (a, b) = (a.parse::<usize>().ok()?, b.parse::<usize>().map_or(last, |b| b.min(last)));
                    let sends = !line.contains(NO_RANGES) && (b == 0 || (bare && !line.contains(FIRST_BYTE)));
                    (sends && a <= b).then_some((a, b))
                });
                let asks = *now.lock();
                let refusal = match asks {
                    Asks::Nobody => None,
                    Asks::Area("Media") if auth.as_deref() == Some(GOOD) && line.contains(STALE) => Some("403 Forbidden".to_string()),
                    Asks::Area("Media") if auth.as_deref() == Some(GOOD) => None,
                    Asks::Area(area) => Some(format!("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"{area}\"")),
                    Asks::BusyAfter if auth.is_none() => Some("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"".to_string()),
                    Asks::Closed => Some("403 Forbidden".to_string()),
                    Asks::Token => Some("401 Unauthorized\r\nWWW-Authenticate: Bearer".to_string()),
                    Asks::Check => Some("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"\r\ncf-mitigated: challenge".to_string()),
                    Asks::MarkedCheck => Some("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"\r\nContent-Type: text/html".to_string()),
                    Asks::ClosedCheck => Some("403 Forbidden\r\ncf-mitigated: challenge".to_string()),
                    Asks::TakesOnce if !span.is_some_and(|(_, b)| b > 0) || (auth.as_deref() == Some(GOOD) && signed == 1) => None,
                    Asks::TakesLater if !span.is_some_and(|(_, b)| b > 0) || auth.as_deref() == Some(GOOD) => None,
                    Asks::TakesOnce | Asks::TakesLater => Some("401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"".to_string()),
                    Asks::Busy | Asks::BusyAfter => Some("503 Service Unavailable\r\nRetry-After: 60".to_string()),
                };
                let later = SLICE_SAYS.iter().find(|(mark, _)| line.contains(mark) && span.is_some_and(|(_, b)| b > 0));
                let refusal = refusal.or(later.map(|(_, says)| says.to_string()));
                let (head, body) = if let Some(refusal) = refusal {
                    let page: &[u8] = if matches!(asks, Asks::MarkedCheck) { CHECK_PAGE } else { &[] };
                    (format!("HTTP/1.1 {refusal}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", page.len()), page)
                } else if let Some((a, b)) = span {
                    (format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {a}-{b}/{}\r\n{kind}\r\n\r\n", b - a + 1, file.len()), &file[a..=b])
                } else {
                    (format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n{kind}\r\n\r\n", file.len()), file)
                };
                let _ = sock.write_all(head.as_bytes()).await;
                let _ = sock.write_all(body).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    (port, seen, asks)
}

fn tmpdir(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-sign-in-{}-{tag}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

async fn wait_for(d: &Arc<Downloads>, id: &str, state: State) {
    let t0 = Instant::now();
    while d.state_of(id) != Some(state) {
        assert!(t0.elapsed() < Duration::from_secs(30), "still {:?}", d.state_of(id));
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

/// A download the site has just asked for a sign-in.
async fn waiting(port: u16, dir: &Path, options: &str) -> (Arc<Downloads>, String) {
    let d = Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), options).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    assert_eq!(d.snapshots()[0]["error"]["code"], "AUTH_REQUIRED");
    assert_eq!(d.snapshots()[0]["error"]["http_status"], 401);
    (d, id)
}

/// The reply as Kotlin gets it.
async fn answer(d: &Arc<Downloads>, id: &str, port: u16, password: &str) -> Result<Value, EngineError> {
    let client = d.client_for_id(id).unwrap();
    let with = SignIn::any_scheme(&client, &format!("http://127.0.0.1:{port}"), "Media", "ann", password);
    d.sign_in_with(id, &client, Arc::new(with)).await.map(|said| serde_json::to_value(said).unwrap())
}

fn holds_one(d: &Arc<Downloads>, id: &str) -> bool {
    d.update(id, |_, l| l.sign_in.is_some()).unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_waiting_download_goes_on_once_the_site_takes_the_password() {
    let dir = tmpdir("ok");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap(), json!({ "private": false, "taken": true }));
    wait_for(&d, &id, State::Finished).await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), FILE);
    assert!(!holds_one(&d, &id), "a finished download holds no password");
    // Neither the list nor anything Maglev wrote down has it.
    d.save();
    let mut texts = vec![("the list".to_string(), Value::from(d.snapshots()).to_string())];
    let mut folders = vec![dir.clone()];
    while let Some(folder) = folders.pop() {
        for f in std::fs::read_dir(&folder).unwrap().flatten().map(|f| f.path()) {
            if f.is_dir() {
                folders.push(f);
            } else {
                texts.push((f.display().to_string(), String::from_utf8_lossy(&std::fs::read(&f).unwrap()).into_owned()));
            }
        }
    }
    let encoded = GOOD.strip_prefix("Basic ").unwrap();
    // "YW5u" is how every value for this name begins.
    for (place, text) in &texts {
        for sign in [PASSWORD, encoded, GOOD, "YW5u"] {
            assert!(!text.contains(sign), "{sign} is in {place}");
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_refused_password_reaches_the_site_once_and_changes_nothing() {
    let dir = tmpdir("wrong");
    let (port, seen) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    let shown = || (d.snapshots()[0]["state"].clone(), d.snapshots()[0]["error"].clone());
    let before = shown();
    let e = answer(&d, &id, port, "wrong").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::AuthRequired);
    assert_eq!(shown(), before);
    assert!(!holds_one(&d, &id));
    assert_eq!(seen.lock().iter().flatten().count(), 1);
    // The next tap is a new try, and may bring the right one.
    answer(&d, &id, port, PASSWORD).await.unwrap();
    wait_for(&d, &id, State::Finished).await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_site_that_asks_nobody_any_more_proves_nothing_about_the_password() {
    let dir = tmpdir("stopped-asking");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    *asks.lock() = Asks::Nobody;
    // A wrong one, which must not look like one that works.
    assert_eq!(answer(&d, &id, port, "wrong").await.unwrap(), json!({ "private": false, "taken": false }));
    wait_for(&d, &id, State::Finished).await;
    assert_eq!(seen.lock().iter().flatten().count(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_password_that_was_never_sent_is_not_called_refused() {
    let dir = tmpdir("not-sent");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    for now in [Asks::Area("Admin"), Asks::Closed] {
        *asks.lock() = now;
        assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(d.state_of(&id), Some(State::NeedsLink));
        assert!(!holds_one(&d, &id));
    }
    assert_eq!(seen.lock().iter().flatten().count(), 0);
    *asks.lock() = Asks::Area("Media");
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap(), json!({ "private": false, "taken": true }));
    wait_for(&d, &id, State::Finished).await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_removed_while_the_site_checks_gets_nothing() {
    let dir = tmpdir("removed");
    let (port, seen) = site(Duration::from_millis(600)).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    let (me, of) = (d.clone(), id.clone());
    let sending = tokio::spawn(async move { answer(&me, &of, port, PASSWORD).await });
    let t0 = Instant::now();
    while seen.lock().iter().flatten().count() == 0 {
        assert!(t0.elapsed() < Duration::from_secs(10));
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    d.remove(&id, true).unwrap();
    assert_eq!(sending.await.unwrap().unwrap_err().code, ErrorCode::NotFound);
    assert!(d.snapshots().is_empty());
    assert!(!dir.join("a.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn only_a_download_that_waits_for_a_sign_in_takes_one() {
    let dir = tmpdir("state");
    let (port, seen) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    let at = Asking { origin: format!("http://127.0.0.1:{port}"), realm: "Media".into() };
    let plain = d.sign_in(&id, &at, "ann", PASSWORD).await.unwrap_err();
    assert_eq!(plain.code, ErrorCode::InvalidArgument, "an address without encryption never gets one");
    assert_eq!(seen.lock().iter().flatten().count(), 0);
    answer(&d, &id, port, PASSWORD).await.unwrap();
    wait_for(&d, &id, State::Finished).await;
    assert_eq!(d.sign_in(&id, &at, "ann", PASSWORD).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(d.sign_in_asking("no-such-id").await.unwrap_err().code, ErrorCode::NotFound);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_added_a_moment_ago_is_asked_about_after_its_first_check() {
    let dir = tmpdir("just-added");
    let (port, seen) = site(Duration::ZERO).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), r#"{"segments":1}"#).unwrap().id;
    // Not "it doesn't wait for a sign-in". Nobody to name here, because the test site has no encryption.
    assert_eq!(d.sign_in_asking(&id).await.unwrap(), None);
    assert_eq!(d.state_of(&id), Some(State::NeedsLink));
    assert_eq!(seen.lock().iter().flatten().count(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_can_be_asked_about_before_it_is_a_download() {
    let dir = tmpdir("link");
    let (port, seen) = site(Duration::ZERO).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    // The link's own name and password stay out of the question.
    let link = format!("http://bob:x@127.0.0.1:{port}/a.bin");
    assert_eq!(d.link_sign_in_asking(&link, "{}").await.unwrap(), None);
    assert_eq!(seen.lock().clone(), [None]);
    assert!(d.snapshots().is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_from_private_browsing_says_so_with_the_answer() {
    let dir = tmpdir("private");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1,"stats":{"no_site":true}}"#).await;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap(), json!({ "private": true, "taken": true }));
    let _ = std::fs::remove_dir_all(&dir);
}

/// What the snapshot says about the browser's session, and what the record keeps of the prompt.
fn offers(d: &Arc<Downloads>, id: &str) -> (Value, bool) {
    (d.snapshots()[0]["session_wait"].clone(), d.update(id, |r, _| r.asks_password).unwrap())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_taken_password_ends_what_the_site_asked_for() {
    let dir = tmpdir("asked-ends");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    assert_eq!(offers(&d, &id), (Value::Null, true), "no Sign in beside the saved name");
    assert_eq!(answer(&d, &id, port, "wrong").await.unwrap_err().code, ErrorCode::AuthRequired);
    assert_eq!(offers(&d, &id), (Value::Null, true));
    answer(&d, &id, port, PASSWORD).await.unwrap();
    assert!(!offers(&d, &id).1);
    wait_for(&d, &id, State::Finished).await;
    assert_eq!(offers(&d, &id), (Value::Null, false));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn looking_for_a_saved_name_takes_away_a_sign_in_that_would_not_help() {
    let dir = tmpdir("asked-late");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    // As a list from before the prompt was noted.
    d.update(&id, |r, _| r.asks_password = false);
    assert_eq!(offers(&d, &id), (json!("open"), false));
    d.sign_in_asking(&id).await.unwrap();
    assert_eq!(offers(&d, &id), (Value::Null, true));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_busy_server_is_not_asked_for_a_name_before_its_time_is_over() {
    let dir = tmpdir("busy");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    d.update(&id, |r, _| r.asks_password = false);
    *asks.lock() = Asks::Busy;
    let tap = r#"{"session":true,"session_tap":true,"session_open":"one","headers":{"Cookie":"sid=1"}}"#;
    assert_eq!(d.refresh_url(&id, "", tap).await.unwrap_err().code, ErrorCode::HttpStatus);
    let before = seen.lock().len();
    let e = d.sign_in_asking(&id).await.unwrap_err();
    assert_eq!((e.code, e.http_status), (ErrorCode::HttpStatus, Some(503)));
    assert!(e.retry_after_secs.is_some_and(|s| s > 30));
    assert_eq!(seen.lock().len(), before);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_for_a_person_gets_no_password() {
    let dir = tmpdir("check");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    *asks.lock() = Asks::Check;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let id = d.add(&format!("http://127.0.0.1:{port}/a.bin"), r#"{"segments":1}"#).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    assert_eq!(d.snapshots()[0]["error"]["code"], "SITE_CHECK");
    // Add a link: the first probe met the check before the tap could ask. The tap says so, and the site hears nothing more.
    let before = seen.lock().len();
    assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck);
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::SiteCheck);
    assert_eq!(seen.lock().len(), before, "nothing was sent");
    assert_eq!(seen.lock().iter().flatten().count(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_marked_by_a_private_tab_says_so_with_the_answer() {
    let dir = tmpdir("private-link");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1,"private_tab":true}"#).await;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap(), json!({ "private": true, "taken": true }));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_that_comes_after_the_tap_gets_no_password() {
    for (tag, now) in [("check-header", Asks::Check), ("check-page", Asks::MarkedCheck)] {
        let dir = tmpdir(tag);
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
        *asks.lock() = now;
        // It names the very area, so only the check itself says that nobody takes a password here.
        assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
        assert_eq!(seen.lock().iter().flatten().count(), 0, "{tag}");
        assert_eq!(d.state_of(&id), Some(State::NeedsLink));
        assert!(!holds_one(&d, &id));
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// The error a download shows.
fn stopped_by(d: &Arc<Downloads>) -> Value {
    d.snapshots()[0]["error"]["code"].clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_in_front_of_the_sign_in_offers_the_page_of_the_site() {
    for (tag, now) in [("front-403", Asks::ClosedCheck), ("front-401", Asks::Check), ("front-page", Asks::MarkedCheck)] {
        // Found by the question that looks for a saved name, or only by the try after a tap.
        for by_tap in [false, true] {
            let dir = tmpdir(tag);
            let (port, seen, asks) = changing_site(Duration::ZERO).await;
            let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
            assert_eq!(offers(&d, &id), (Value::Null, true), "{tag}");
            *asks.lock() = now;
            if by_tap {
                assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
            } else {
                assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
            }
            assert_eq!(stopped_by(&d), "SITE_CHECK", "{tag}");
            assert_eq!(offers(&d, &id), (json!("open"), false), "{tag}");
            let before = seen.lock().len();
            assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
            assert_eq!(seen.lock().len(), before, "{tag}: it waits for no sign-in now, so nobody is asked");
            assert_eq!(seen.lock().iter().flatten().count(), 0, "{tag}");
            // You did the check on the page: the session it gave gets the file.
            *asks.lock() = Asks::Nobody;
            let tap = r#"{"session":true,"session_tap":true,"session_open":"one","headers":{"Cookie":"sid=1"}}"#;
            d.refresh_url(&id, "", tap).await.unwrap();
            wait_for(&d, &id, State::Finished).await;
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_in_front_of_a_video_site_link_asks_for_a_fresh_one() {
    let dir = tmpdir("front-read");
    let (port, _, asks) = changing_site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
    // The app reads such a page again by itself, and only for a refused or an expired link.
    d.update(&id, |r, _| r.from_read = true);
    *asks.lock() = Asks::ClosedCheck;
    assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck);
    assert_eq!(stopped_by(&d), "LINK_REFUSED");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_leaves_the_sign_in_of_a_download_that_no_session_can_go_with() {
    // From a private tab, and with a user name of its own in the link.
    for (tag, own, options) in [("kept-private", "", r#"{"segments":1,"private_tab":true}"#), ("kept-name", "bob:x@", r#"{"segments":1}"#)] {
        for by_tap in [false, true] {
            let dir = tmpdir(tag);
            let (port, seen, asks) = changing_site(Duration::ZERO).await;
            let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
            let id = d.add(&format!("http://{own}127.0.0.1:{port}/a.bin"), options).unwrap().id;
            wait_for(&d, &id, State::NeedsLink).await;
            let shown = || (d.snapshots()[0]["error"].clone(), offers(&d, &id));
            let before = shown();
            assert_eq!((before.0["code"].clone(), before.0["http_status"].clone()), (json!("AUTH_REQUIRED"), json!(401)), "{tag}");
            *asks.lock() = Asks::Check;
            let sent = seen.lock().iter().flatten().count();
            let met = if by_tap { answer(&d, &id, port, PASSWORD).await.unwrap_err() } else { d.sign_in_asking(&id).await.unwrap_err() };
            assert_eq!(met.code, ErrorCode::SiteCheck, "{tag}");
            assert_eq!(seen.lock().iter().flatten().count(), sent, "{tag}: no password for a check");
            assert_eq!(shown(), before, "{tag}: no page of the site is a way on");
            // The check is gone. The question goes through (the test site has no encryption, so it names nobody), and a tap works.
            *asks.lock() = Asks::Area("Media");
            assert_eq!(d.sign_in_asking(&id).await.unwrap(), None, "{tag}");
            answer(&d, &id, port, PASSWORD).await.unwrap();
            wait_for(&d, &id, State::Finished).await;
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

/// How often the site got the saved password.
fn sent(seen: &Seen) -> usize {
    seen.lock().iter().flatten().filter(|a| a.as_str() == GOOD).count()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_met_while_it_runs_with_a_saved_password_leaves_the_sign_in() {
    for (tag, now) in [("run-403", Asks::ClosedCheck), ("run-401", Asks::Check), ("run-page", Asks::MarkedCheck)] {
        // Met by the look at the link, or by the request for the file.
        for named in [false, true] {
            let dir = tmpdir(tag);
            let (port, seen, asks) = changing_site(Duration::ZERO).await;
            let (d, id) = waiting(port, &dir, r#"{"segments":1,"private_tab":true}"#).await;
            // It takes the password and stays paused, so the check is there before its next request.
            d.update(&id, |r, _| r.resume_paused = true);
            answer(&d, &id, port, PASSWORD).await.unwrap();
            wait_for(&d, &id, State::Paused(PauseReason::User)).await;
            assert!(holds_one(&d, &id), "{tag}");
            if named {
                d.update(&id, |r, _| r.name = "a.bin".to_string());
            }
            *asks.lock() = now;
            let before = sent(&seen);
            d.resume(&id).unwrap();
            wait_for(&d, &id, State::NeedsLink).await;
            assert_eq!(sent(&seen), before, "{tag}: no password for a check");
            assert!(!holds_one(&d, &id), "{tag}");
            let error = d.snapshots()[0]["error"].clone();
            assert_eq!((error["code"].clone(), error["http_status"].clone()), (json!("AUTH_REQUIRED"), json!(401)), "{tag}");
            assert_eq!(offers(&d, &id).0, Value::Null, "{tag}: no session of the browser");
            let session = r#"{"session":true,"session_tap":true,"session_open":"one","headers":{"Cookie":"sid=1"}}"#;
            assert_eq!(d.refresh_url(&id, "", session).await.unwrap_err().code, ErrorCode::InvalidState, "{tag}");
            // The check stays for a while: the question says so, and changes nothing.
            assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
            assert_eq!(stopped_by(&d), "AUTH_REQUIRED", "{tag}");
            let asked = seen.lock().len();
            tokio::time::sleep(Duration::from_millis(300)).await;
            assert_eq!(seen.lock().len(), asked, "{tag}: it asks nobody by itself");
            *asks.lock() = Asks::Area("Media");
            assert_eq!(d.sign_in_asking(&id).await.unwrap(), None, "{tag}");
            answer(&d, &id, port, PASSWORD).await.unwrap();
            wait_for(&d, &id, State::Finished).await;
            assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), FILE, "{tag}");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_met_while_it_runs_still_offers_the_page_where_that_is_a_way_on() {
    // The taken password stands in for the user name in the second link, so the browser's session can go with it from then on.
    for (tag, own) in [("run-page-way", ""), ("run-name-way", "bob:x@")] {
        let dir = tmpdir(tag);
        let (port, _, asks) = changing_site(Duration::ZERO).await;
        let d = opened(&dir);
        let id = d.add(&format!("http://{own}127.0.0.1:{port}/a.bin"), r#"{"segments":1}"#).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        d.update(&id, |r, _| r.resume_paused = true);
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Paused(PauseReason::User)).await;
        *asks.lock() = Asks::ClosedCheck;
        d.resume(&id).unwrap();
        wait_for(&d, &id, State::NeedsLink).await;
        assert_eq!(stopped_by(&d), "SITE_CHECK", "{tag}");
        assert_eq!(offers(&d, &id).0, json!("open"), "{tag}");
        // After the check the session meets the sign-in, and the saved name is there again.
        *asks.lock() = Asks::Area("Media");
        let session = r#"{"session":true,"session_tap":true,"session_open":"one","headers":{"Cookie":"sid=1"}}"#;
        assert_eq!(d.refresh_url(&id, "", session).await.unwrap_err().code, ErrorCode::AuthRequired, "{tag}");
        assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

fn opened(dir: &Path) -> Arc<Downloads> {
    Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, Vec::new())
}

/// Maglev closed and started again: what was in memory only is gone.
fn reopened(d: Arc<Downloads>, dir: &Path) -> Arc<Downloads> {
    d.save();
    d.shutdown();
    drop(d);
    opened(dir)
}

/// The error's code and status, and what is offered.
fn shown(d: &Arc<Downloads>, id: &str) -> (Value, Value, (Value, bool)) {
    let error = d.snapshots()[0]["error"].clone();
    (error["code"].clone(), error["http_status"].clone(), offers(d, id))
}

/// Downloads that lose something to a restart, though their link stays whole: a private tab's cookie, the link's own user
/// name, and a cookie of the normal browser.
const LOSES: [(&str, &str, &str); 3] = [
    ("private", "", r#"{"segments":1,"private_tab":true,"headers":{"Cookie":"sid=1"}}"#),
    ("name", "bob:x@", r#"{"segments":1}"#),
    ("cookie", "", r#"{"segments":1,"headers":{"Cookie":"sid=1"}}"#),
];

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_restart_keeps_the_sign_in_that_the_site_asked_for() {
    for (tag, own, options) in LOSES {
        let dir = tmpdir(&format!("kept-over-{tag}"));
        let (port, seen) = site(Duration::ZERO).await;
        let d = opened(&dir);
        let id = d.add(&format!("http://{own}127.0.0.1:{port}/a.bin"), options).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{tag}");
        let asked = seen.lock().len();
        let d = reopened(d, &dir);
        assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{tag}");
        assert_eq!(seen.lock().len(), asked, "{tag}: a restart asks nobody");
        assert_eq!(d.sign_in_asking(&id).await.unwrap(), None, "{tag}");
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_link_brings_the_sign_in_back_after_a_restart() {
    for (tag, own, options) in LOSES {
        let dir = tmpdir(&format!("lost-{tag}"));
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        let link = format!("http://{own}127.0.0.1:{port}/a.bin");
        let d = opened(&dir);
        let id = d.add(&link, options).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        d.update(&id, |r, _| r.resume_paused = true);
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Paused(PauseReason::User)).await;
        let d = reopened(d, &dir);
        assert_eq!(d.state_of(&id), Some(State::NeedsLink), "{tag}");
        let lost = shown(&d, &id);
        assert_eq!((lost.0.clone(), lost.1.clone()), (json!("AUTH_REQUIRED"), Value::Null), "{tag}: no 401 says so");
        let before = sent(&seen);
        // A check says nothing about the sign-in, and another link nothing about this one.
        *asks.lock() = Asks::ClosedCheck;
        assert_eq!(d.refresh_url(&id, &link, "{}").await.unwrap_err().code, ErrorCode::SiteCheck, "{tag}");
        assert_eq!(shown(&d, &id), lost, "{tag}");
        *asks.lock() = Asks::Area("Media");
        assert_eq!(d.refresh_url(&id, &format!("{link}?b=2"), "{}").await.unwrap_err().code, ErrorCode::AuthRequired, "{tag}");
        assert_eq!(shown(&d, &id), lost, "{tag}");
        // Given twice, it is the same wait. The second time the download has that very link, and nothing is wrong with it. But
        // a user name in the link was sent too, and the site said no to it.
        for again in [false, true] {
            let said = d.refresh_url(&id, &link, "{}").await.map_err(|e| e.code);
            assert_eq!(said, if again && own.is_empty() { Ok(()) } else { Err(ErrorCode::AuthRequired) }, "{tag}");
            assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{tag}");
        }
        assert_eq!(sent(&seen), before, "{tag}: no password without a tap");
        answer(&d, &id, port, PASSWORD).await.unwrap();
        // You had paused it.
        wait_for(&d, &id, State::Paused(PauseReason::User)).await;
        d.resume(&id).unwrap();
        wait_for(&d, &id, State::Finished).await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// The link a download has, and whether it was cut.
fn link_of(d: &Arc<Downloads>, id: &str) -> (String, bool) {
    d.update(id, |r, _| (r.url.clone(), r.link_cut)).unwrap()
}

/// The download has met its file before: an ETag tells it from any other.
fn knows_its_file(d: &Arc<Downloads>, id: &str) {
    d.update(id, |r, _| {
        r.size = Some(FILE.len() as u64);
        r.validator = Some("\"v1\"".to_string());
    });
}

/// Gives the download a link whose site asks for a sign-in.
async fn give(d: &Arc<Downloads>, id: &str, link: &str, tag: &str) {
    assert_eq!(d.refresh_url(id, link, "{}").await.unwrap_err().code, ErrorCode::AuthRequired, "{tag} {link}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_whole_link_takes_the_place_of_one_that_a_restart_cut_when_the_file_can_be_told() {
    const SECRET: &str = "Kx9MothSecret";
    const FRESH: &str = "Zt4KilnFresh";
    let private = LOSES[0].2;
    // What stopped it first, and how it waits after the restart. The third is one whose link the phone keeps, but couldn't
    // give back.
    for (tag, options, first, code, given) in [
        ("cut-check", private, Asks::ClosedCheck, "SITE_CHECK", SECRET),
        ("cut-asked", private, Asks::Area("Media"), "AUTH_REQUIRED", FRESH),
        ("cut-kept", r#"{"segments":1}"#, Asks::Area("Media"), "LINK_EXPIRED", SECRET),
        ("cut-refused", private, Asks::Closed, "AUTH_REQUIRED", SECRET),
    ] {
        let dir = tmpdir(tag);
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        *asks.lock() = first;
        let site = format!("http://127.0.0.1:{port}");
        let bare = format!("{site}/a.bin");
        let d = opened(&dir);
        let id = d.add(&format!("{bare}?id=1&token={SECRET}"), options).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        let d = reopened(d, &dir);
        let now = || (shown(&d, &id), link_of(&d, &id));
        let before = now();
        assert_eq!((before.0 .0.clone(), before.1.clone()), (json!(code), (bare.clone(), true)), "{tag}");
        assert_ne!(before.0 .1, json!(401), "{tag}: nobody is asked about a cut link");
        *asks.lock() = Asks::Area("Media");
        let whole = format!("{bare}?id=1&token={given}");
        // Nothing says that this is the same file, and nothing could show later that it isn't.
        assert_eq!(d.refresh_url(&id, &whole, "{}").await.unwrap_err().code, ErrorCode::AddAgain, "{tag}");
        assert_eq!(now(), before, "{tag}");
        knows_its_file(&d, &id);
        // The cut link itself, one without a secret, and another address.
        for other in [bare.clone(), format!("{bare}?id=1"), format!("{bare}?id=1&token="), format!("{site}/b.bin?id=1&token={SECRET}")] {
            give(&d, &id, &other, tag).await;
            assert_eq!(now(), before, "{tag} {other}");
        }
        // One that Kotlin gives back is no link you gave.
        assert!(d.refresh_url(&id, &whole, r#"{"kept_link":true}"#).await.is_err(), "{tag}");
        assert_eq!(now(), before, "{tag}");

        give(&d, &id, &whole, tag).await;
        assert_eq!(now(), ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (whole.clone(), false)), "{tag}");
        // The secret is in memory only, but for the link that the phone keeps in its encrypted store.
        let written = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap() + &Value::from(d.snapshots()).to_string();
        assert!(!written.contains(SECRET) && !written.contains(FRESH), "{tag}");
        let links = d.kept_links_since(-1)["links"].clone();
        assert_eq!(links, if code == "LINK_EXPIRED" { json!({ (id.as_str()): whole }) } else { json!({}) }, "{tag}");
        assert_eq!(sent(&seen), 0, "{tag}");
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), FILE, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn the_list_says_nothing_about_the_query_it_cuts() {
    let saved = |query: &str| {
        let r = DlRecord { id: "dl_a".into(), url: format!("https://nas.test/get?{query}"), ..DlRecord::default() };
        serde_json::to_value(persisted(&r)).unwrap()
    };
    assert_eq!(saved("token=abc&pin=1234"), saved("key=B&pin=9&id=7"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_that_waits_for_its_sign_in_takes_a_fresh_link() {
    let dir = tmpdir("fresh");
    let (port, seen) = site(Duration::ZERO).await;
    let bare = format!("http://127.0.0.1:{port}/a.bin");
    let old = format!("{bare}?id=1&token={STALE}&expires=100");
    let d = opened(&dir);
    let id = d.add(&old, r#"{"segments":1}"#).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    // A good password, but the link has run out.
    assert!(answer(&d, &id, port, PASSWORD).await.is_err());
    let before = (shown(&d, &id), link_of(&d, &id));
    assert_eq!(before, ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (old, false)));
    // Another file, more or less in the query, a blank token, and another address. The whole link tells these apart, also when
    // the file is known.
    knows_its_file(&d, &id);
    for other in ["a.bin?id=2&token=New&expires=200", "a.bin?id=1&token=New&expires=200&part=2", "a.bin?token=New&expires=200", "a.bin?id=1&token=&expires=200", "a.bin?id=1", "a.bin", "b.bin?id=1&token=New&expires=200"] {
        give(&d, &id, &format!("http://127.0.0.1:{port}/{other}"), "fresh").await;
        assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{other}");
    }
    let fresh = format!("{bare}?id=1&token=New&expires=200");
    // Nothing is wrong with this one.
    d.refresh_url(&id, &fresh, "{}").await.unwrap();
    assert_eq!((shown(&d, &id), link_of(&d, &id)), (before.0, (fresh, false)));
    assert_eq!(sent(&seen), 1, "no password without a tap");
    answer(&d, &id, port, PASSWORD).await.unwrap();
    wait_for(&d, &id, State::Finished).await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_key_that_may_name_another_file_never_swaps_the_file() {
    let dir = tmpdir("key");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    let link = |key: &str| format!("http://127.0.0.1:{port}/a.bin?key={key}");
    let d = opened(&dir);
    let id = d.add(&link("A"), LOSES[0].2).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    assert_eq!(d.refresh_url(&id, &link("B"), "{}").await.unwrap_err().code, ErrorCode::AddAgain);
    assert_eq!(link_of(&d, &id), (link("A"), false));
    let d = reopened(d, &dir);
    for key in ["B", "A"] {
        assert_eq!(d.refresh_url(&id, &link(key), "{}").await.unwrap_err().code, ErrorCode::AddAgain, "{key}");
        assert!(link_of(&d, &id).1, "{key}: nothing is known about the file");
    }
    // With bytes of the file. The sign-in can tell, so the link is taken, also after a restart.
    knows_its_file(&d, &id);
    give(&d, &id, &link("B"), "known").await;
    assert_eq!(link_of(&d, &id), (link("B"), false));
    let d = reopened(d, &dir);
    give(&d, &id, &link("B"), "known").await;
    let part = part_path(&dir, "a.bin");
    std::fs::write(&part, &FILE[..5]).unwrap();
    d.update(&id, |r, _| {
        r.name = "a.bin".to_string();
        r.held = 5;
    });
    let now = || (shown(&d, &id), link_of(&d, &id), d.update(&id, |r, _| r.held).unwrap());
    let before = now();
    assert_eq!(before, ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (link("B"), false), 5));
    // The other file is there, with the password or for everyone.
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::FileChanged);
    assert_eq!(now(), before);
    assert!(!holds_one(&d, &id));
    *asks.lock() = Asks::Nobody;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::FileChanged);
    assert_eq!(d.refresh_url(&id, &link("B"), "{}").await.unwrap_err().code, ErrorCode::FileChanged);
    assert_eq!(now(), before);
    assert_eq!(std::fs::read(&part).unwrap(), &FILE[..5]);
    // The right one still gets through.
    *asks.lock() = Asks::Area("Media");
    std::fs::remove_file(&part).unwrap();
    d.update(&id, |r, _| r.held = 0);
    d.refresh_url(&id, &link("A"), "{}").await.unwrap();
    assert_eq!(link_of(&d, &id), (link("A"), false));
    assert_eq!(sent(&seen), 1);
    answer(&d, &id, port, PASSWORD).await.unwrap();
    wait_for(&d, &id, State::Finished).await;
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), FILE);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_link_leads_to_the_sign_in_after_a_web_page_and_from_an_old_list() {
    // The last one is from a list that didn't note whether a link was cut. Nothing was cut off this one.
    for (code, private, old_list) in [("LINK_EXPIRED", true, false), ("PAGE_INSTEAD", true, false), ("LINK_REFUSED", false, true)] {
        let dir = tmpdir(&format!("page-{code}"));
        let (port, _) = site(Duration::ZERO).await;
        let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
        d.update(&id, |r, _| {
            r.private_tab = private;
            r.link_cut = old_list;
            r.asks_password = false;
            let e = r.error.as_mut().unwrap();
            e.code = code.to_string();
            e.http_status = None;
        });
        let link = format!("http://127.0.0.1:{port}/a.bin");
        give(&d, &id, &link, code).await;
        assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{code}");
        assert_eq!(link_of(&d, &id), (link, false), "{code}");
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_met_first_gives_way_to_the_sign_in_with_the_same_link() {
    // From a private tab, and with a user name of its own in the link.
    // The last two: a refusal that nothing marks as a check. With a user name in the link, that name may be the reason.
    for (tag, own, options, now, code) in [
        ("first-private", "", r#"{"segments":1,"private_tab":true}"#, Asks::ClosedCheck, "SITE_CHECK"),
        ("first-name", "bob:x@", r#"{"segments":1}"#, Asks::ClosedCheck, "SITE_CHECK"),
        ("first-refused", "", r#"{"segments":1,"private_tab":true}"#, Asks::Closed, "LINK_REFUSED"),
        ("first-name-refused", "bob:x@", r#"{"segments":1}"#, Asks::Closed, "AUTH_REQUIRED"),
    ] {
        let dir = tmpdir(tag);
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        *asks.lock() = now;
        let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
        let link = format!("http://{own}127.0.0.1:{port}/a.bin");
        let id = d.add(&link, options).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        let first = shown(&d, &id);
        assert_eq!(first, (json!(code), json!(403), (Value::Null, false)), "{tag}");
        // The check is still there.
        assert_eq!(d.refresh_url(&id, &link, "{}").await.unwrap_err().code.as_str(), code, "{tag}");
        assert_eq!(shown(&d, &id), first, "{tag}");
        *asks.lock() = Asks::Area("Media");
        // Another link says nothing about this one.
        assert_eq!(d.refresh_url(&id, &format!("{link}?b"), "{}").await.unwrap_err().code, ErrorCode::AuthRequired, "{tag}");
        assert_eq!(shown(&d, &id), first, "{tag}");
        assert_eq!(d.refresh_url(&id, &link, "{}").await.unwrap_err().code, ErrorCode::AuthRequired, "{tag}");
        assert_eq!((stopped_by(&d), d.snapshots()[0]["error"]["http_status"].clone()), (json!("AUTH_REQUIRED"), json!(401)), "{tag}");
        assert_eq!(offers(&d, &id), (Value::Null, true), "{tag}");
        assert_eq!(sent(&seen), 0, "{tag}");
        assert_eq!(d.sign_in_asking(&id).await.unwrap(), None, "{tag}");
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_link_changes_no_wait_that_has_a_way_on_of_its_own() {
    // One that the site's page can help, and one from a video-site read, which gets a fresh link.
    for (tag, options, waits) in [
        ("way-page", r#"{"segments":1}"#, "SITE_CHECK"),
        ("way-read", r#"{"segments":1,"private_tab":true,"from_read":true,"page_url":"https://video.test/v/1"}"#, "LINK_REFUSED"),
    ] {
        let dir = tmpdir(tag);
        let (port, _, asks) = changing_site(Duration::ZERO).await;
        *asks.lock() = Asks::ClosedCheck;
        let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
        let link = format!("http://127.0.0.1:{port}/a.bin");
        let id = d.add(&link, options).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        let shown = || (d.snapshots()[0]["error"].clone(), offers(&d, &id));
        let before = shown();
        assert_eq!(before.0["code"], waits, "{tag}");
        *asks.lock() = Asks::Area("Media");
        assert_eq!(d.refresh_url(&id, &link, "{}").await.unwrap_err().code, ErrorCode::AuthRequired, "{tag}");
        assert_eq!(shown(), before, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_busy_answer_about_a_link_is_no_answer_and_is_left_alone_for_its_time() {
    let dir = tmpdir("busy-link");
    let (port, seen, asks) = changing_site(Duration::ZERO).await;
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let link = format!("http://127.0.0.1:{port}/a.bin");
    *asks.lock() = Asks::Busy;
    let met = d.link_sign_in_asking(&link, "{}").await.unwrap_err();
    assert_eq!((met.code, met.http_status, met.retry_after_secs), (ErrorCode::HttpStatus, Some(503), Some(60)));
    // The site would answer again, but its time still runs.
    *asks.lock() = Asks::Area("Media");
    let soon = d.link_sign_in_asking(&link, "{}").await.unwrap_err();
    assert_eq!((soon.code, soon.http_status), (ErrorCode::HttpStatus, Some(503)));
    assert!(soon.retry_after_secs.is_some_and(|s| s > 30));
    assert_eq!(seen.lock().len(), 1, "nothing was sent");
    // Another link has no wait.
    assert_eq!(d.link_sign_in_asking(&format!("{link}?b"), "{}").await.unwrap(), None);
    // Its time is over.
    d.busy_links.lock().values_mut().for_each(|until| *until = Instant::now());
    assert_eq!(d.link_sign_in_asking(&link, "{}").await.unwrap(), None);
    assert_eq!(seen.lock().len(), 3);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_busy_answer_during_a_sign_in_is_left_alone_for_its_time() {
    // Met by the question at the tap, by the try, or by the password itself.
    for (tag, now, by_question) in [("busy-question", Asks::Busy, true), ("busy-try", Asks::Busy, false), ("busy-password", Asks::BusyAfter, false)] {
        let dir = tmpdir(tag);
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        let (d, id) = waiting(port, &dir, r#"{"segments":1}"#).await;
        *asks.lock() = now;
        let met = if by_question { d.sign_in_asking(&id).await.unwrap_err() } else { answer(&d, &id, port, PASSWORD).await.unwrap_err() };
        assert_eq!((met.code, met.http_status, met.retry_after_secs), (ErrorCode::HttpStatus, Some(503), Some(60)), "{tag}");
        assert_eq!(stopped_by(&d), "AUTH_REQUIRED", "it still waits for the sign-in");
        // The next tap, with a site that would answer again.
        *asks.lock() = Asks::Area("Media");
        let before = seen.lock().len();
        let tapped = [d.sign_in_asking(&id).await.unwrap_err(), answer(&d, &id, port, PASSWORD).await.unwrap_err()];
        for e in tapped {
            assert_eq!((e.code, e.http_status), (ErrorCode::HttpStatus, Some(503)), "{tag}");
            assert!(e.retry_after_secs.is_some_and(|s| s > 30), "{tag}");
        }
        assert_eq!(seen.lock().len(), before, "{tag}: nothing was sent");
        // Its time is over.
        d.update(&id, |_, l| l.session.done());
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_that_a_site_refuses_without_a_prompt_changes_nothing() {
    // It waits after such a 401 itself, after a sign-in with a prompt, and after a check that no session can go with.
    for (tag, first, code) in [("token-same", Asks::Token, "AUTH_REQUIRED"), ("token-prompt", Asks::Area("Media"), "AUTH_REQUIRED"), ("token-check", Asks::ClosedCheck, "SITE_CHECK")] {
        let dir = tmpdir(tag);
        let (port, seen, asks) = changing_site(Duration::ZERO).await;
        *asks.lock() = first;
        let link = |token: &str| format!("http://127.0.0.1:{port}/a.bin?token={token}");
        let d = opened(&dir);
        let id = d.add(&link("One"), r#"{"segments":1,"private_tab":true}"#).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        let before = (shown(&d, &id), link_of(&d, &id));
        assert_eq!((before.0 .0.clone(), before.1.clone()), (json!(code), (link("One"), false)), "{tag}");
        *asks.lock() = Asks::Token;
        for token in ["Zero", "One"] {
            give(&d, &id, &link(token), tag).await;
            assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{tag} {token}");
        }
        // The site asks for a name and password now, so it is a sign-in, and the fresh link is taken.
        *asks.lock() = Asks::Area("Media");
        let _ = d.refresh_url(&id, &link("Two"), "{}").await;
        assert_eq!((shown(&d, &id), link_of(&d, &id)), ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (link("Two"), false)), "{tag}");
        assert_eq!(sent(&seen), 0, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn no_link_you_gave_ends_the_wait_when_it_leads_to_another_file() {
    // A time that names the recording, and a token that does.
    for (tag, own, other, alone) in [("other-time", "ts=1700000000&token=S", "ts=1700003600&token=S", false), ("other-token", "token=1700000000", "token=1700003600", true)] {
        let dir = tmpdir(tag);
        let (port, _) = site(Duration::ZERO).await;
        let link = |query: &str| format!("http://127.0.0.1:{port}/a.bin?cam=1&{query}");
        let d = opened(&dir);
        let id = d.add(&link(own), r#"{"segments":1}"#).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        if !alone {
            // Nothing is known about the file, so nothing could show later that this is another one.
            assert_eq!(d.refresh_url(&id, &link(other), "{}").await.unwrap_err().code, ErrorCode::AddAgain, "{tag}");
            assert_eq!(link_of(&d, &id), (link(own), false), "{tag}");
        }
        knows_its_file(&d, &id);
        d.refresh_url(&id, &link(other), "{}").await.unwrap();
        assert_eq!(link_of(&d, &id), (link(other), false), "{tag}");
        assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::FileChanged, "{tag}");
        assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), "{tag}: it waits on");
        assert_eq!(d.snapshots()[0]["link_unproven"], true, "{tag}: the page can say whose link it was");
        d.refresh_url(&id, &link(own), "{}").await.unwrap();
        answer(&d, &id, port, PASSWORD).await.unwrap();
        wait_for(&d, &id, State::Finished).await;
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), FILE, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_link_that_nothing_can_prove_says_to_add_the_download_again() {
    // Every new link of these sites differs in a value that can name the file.
    for (tag, own, new) in [("add-times", "st=1&se=2&sig=A", "st=3&se=4&sig=B"), ("add-session", "session=A", "session=B"), ("add-sign", "id=1&sign=A", "id=1&sign=B")] {
        let dir = tmpdir(tag);
        let (port, _) = site(Duration::ZERO).await;
        let link = |query: &str| format!("http://127.0.0.1:{port}/a.bin?{query}");
        let d = opened(&dir);
        let id = d.add(&link(own), r#"{"segments":1}"#).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        let before = (shown(&d, &id), link_of(&d, &id));
        assert_eq!(d.refresh_url(&id, &link(new), "{}").await.unwrap_err().code, ErrorCode::AddAgain, "{tag}");
        // These are only the wrong link.
        for other in [format!("{}&part=2", link(new)), format!("http://127.0.0.1:{port}/b.bin?{new}"), link("")] {
            give(&d, &id, &other, tag).await;
        }
        assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{tag}: nothing changed");
        // Once the file is known, the sign-in can tell.
        knows_its_file(&d, &id);
        d.refresh_url(&id, &link(new), "{}").await.unwrap();
        assert_eq!(link_of(&d, &id), (link(new), false), "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// Bytes on disk that the server can go on from, of a file of known size, and no ETag or date.
fn holds_bytes(d: &Arc<Downloads>, id: &str, size: u64, resumable: bool) {
    d.update(id, |r, _| {
        r.name = "a.bin".to_string();
        r.size = Some(size);
        r.validator = None;
        r.held = HELD as u64;
        r.resumable = resumable;
    });
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cut_link_comes_back_when_the_bytes_on_disk_can_tell_the_file() {
    let dir = tmpdir("cut-bytes");
    let (port, _) = site(Duration::ZERO).await;
    let whole = format!("http://127.0.0.1:{port}/a.bin?token=One");
    let d = opened(&dir);
    let id = d.add(&whole, LOSES[0].2).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    let d = reopened(d, &dir);
    let before = (shown(&d, &id), link_of(&d, &id));
    assert!(before.1 .1);
    let refused = |d: Arc<Downloads>, id: String, link: String| async move { d.refresh_url(&id, &link, "{}").await.unwrap_err().code };
    // Nothing is known, or the server can't go on from the bytes, so they would never be compared. No link helps.
    for bytes in [false, true] {
        if bytes {
            holds_bytes(&d, &id, long(false).len() as u64, false);
        }
        assert_eq!(refused(d.clone(), id.clone(), whole.clone()).await, ErrorCode::AddAgain, "{bytes}");
        assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{bytes}");
    }
    // Another address is only the wrong link.
    assert_eq!(refused(d.clone(), id.clone(), format!("http://127.0.0.1:{port}/b.bin?token=One")).await, ErrorCode::AuthRequired);
    // The file is longer than what the site has, so the sign-in finds another one and the bytes stay.
    holds_bytes(&d, &id, long(false).len() as u64, true);
    std::fs::write(part_path(&dir, "a.bin"), &long(false)[..HELD]).unwrap();
    assert_eq!(refused(d.clone(), id.clone(), whole.clone()).await, ErrorCode::AuthRequired);
    let taken = ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (whole.clone(), false));
    assert_eq!((shown(&d, &id), link_of(&d, &id)), taken);
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::FileChanged);
    assert_eq!((shown(&d, &id), link_of(&d, &id)), taken, "it waits on for the right link");
    assert_eq!(d.update(&id, |r, _| r.held), Some(HELD as u64));
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), &long(false)[..HELD]);
    let _ = std::fs::remove_dir_all(&dir);
}

/// A download of the file behind a link with `bare=1`. It holds bytes, was paused by you, and waits for its sign-in with the
/// link `given`, which you gave it. Whatever takes that link leaves it standing still, so it can be looked at.
async fn given_a_bare_link(dir: &Path, given: &str) -> (u16, Arc<Mutex<Asks>>, Arc<Downloads>, String) {
    let (port, _, asks) = changing_site(Duration::ZERO).await;
    let link = |query: &str| format!("http://127.0.0.1:{port}/a.bin?bare=1&{query}");
    let d = opened(dir);
    let id = d.add(&link("ts=1700000000&token=One"), r#"{"segments":1}"#).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    holds_bytes(&d, &id, long(false).len() as u64, true);
    std::fs::write(part_path(dir, "a.bin"), &long(false)[..HELD]).unwrap();
    d.update(&id, |r, _| r.resume_paused = true);
    d.refresh_url(&id, &link(given), "{}").await.unwrap();
    assert_eq!(link_of(&d, &id), (link(given), false));
    (port, asks, d, id)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_the_site_says_while_the_bytes_are_compared_is_no_network_fault() {
    // The password is good: the site took it a moment before. So its 401 or 403 is no no to the password.
    for (mark, by_name, by_link, status, wait) in [
        ("OnceRefused", ErrorCode::InvalidState, ErrorCode::LinkRefused, Some(403), None),
        ("OnceAsked", ErrorCode::InvalidState, ErrorCode::AuthRequired, Some(401), None),
        ("OnceGone", ErrorCode::HttpStatus, ErrorCode::HttpStatus, Some(410), None),
        ("OnceBusy", ErrorCode::HttpStatus, ErrorCode::HttpStatus, Some(429), Some(300)),
        // Not `AddAgain`: another try can get the file, and nobody should remove good bytes for a page.
        ("OncePage", ErrorCode::NotAFile, ErrorCode::NotAFile, None, None),
    ] {
        let dir = tmpdir(mark);
        let (port, asks, d, id) = given_a_bare_link(&dir, &format!("ts=1700000000&token={mark}")).await;
        let before = (shown(&d, &id), link_of(&d, &id));
        let e = answer(&d, &id, port, PASSWORD).await.unwrap_err();
        assert_eq!((e.code, e.retry_after_secs), (by_name, wait), "{mark}");
        *asks.lock() = Asks::Nobody;
        let e = d.refresh_url(&id, &before.1 .0, "{}").await.unwrap_err();
        assert_eq!((e.code, e.http_status), (by_link, status), "{mark}");
        assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{mark}");
        assert_eq!(d.snapshots()[0]["link_unproven"], true, "{mark}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_for_a_person_while_the_bytes_are_compared_is_told_as_one() {
    for (mark, status) in [("OnceChecked", 403), ("OnceCheckAsks", 401)] {
        for by_link in [false, true] {
            let tag = &format!("{mark}-{by_link}");
            let dir = tmpdir(tag);
            let (port, asks, d, id) = given_a_bare_link(&dir, &format!("ts=1700000000&token={mark}")).await;
            let before = (shown(&d, &id), link_of(&d, &id));
            let e = if by_link {
                *asks.lock() = Asks::Nobody;
                d.refresh_url(&id, &before.1 .0, "{}").await.unwrap_err()
            } else {
                answer(&d, &id, port, PASSWORD).await.unwrap_err()
            };
            assert_eq!((e.code, e.http_status), (ErrorCode::SiteCheck, Some(status)), "{tag}");
            // As after a check met by the first request: the tap on a name leaves the page of the site as the way on.
            let now = if by_link { before.0 } else { (json!("SITE_CHECK"), json!(status), (json!("open"), false)) };
            assert_eq!((shown(&d, &id), link_of(&d, &id)), (now, before.1), "{tag}");
            assert_eq!((d.update(&id, |r, _| r.held), &d.snapshots()[0]["link_unproven"]), (Some(HELD as u64), &json!(true)), "{tag}");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_password_that_the_site_took_for_one_slice_is_not_called_refused_at_the_next() {
    let dir = tmpdir("takes-once");
    let (port, asks, d, id) = given_a_bare_link(&dir, "ts=1700000000&token=Two").await;
    let before = (shown(&d, &id), link_of(&d, &id));
    *asks.lock() = Asks::TakesOnce;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!((shown(&d, &id), link_of(&d, &id)), before);
    assert!(!holds_one(&d, &id));
    // A wrong one that is asked for only then is still told as refused.
    assert_eq!(answer(&d, &id, port, "wrong").await.unwrap_err().code, ErrorCode::AuthRequired);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_password_that_the_site_takes_only_for_a_slice_is_told_as_taken() {
    let dir = tmpdir("takes-later");
    let (port, asks, d, id) = given_a_bare_link(&dir, "ts=1700000000&token=Two").await;
    *asks.lock() = Asks::TakesLater;
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap(), json!({ "private": false, "taken": true }));
    wait_for(&d, &id, State::Paused(PauseReason::User)).await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_few_kilobytes_on_disk_prove_no_file() {
    let dir = tmpdir("few-bytes");
    let (port, _, d, id) = given_a_bare_link(&dir, "ts=1700000000&token=Two").await;
    let link = |query: &str| format!("http://127.0.0.1:{port}/a.bin?bare=1&{query}");
    let other = link(&format!("ts={ELSEWHERE}&token=Two"));
    d.update(&id, |r, _| r.held = SLICE as u64 - 1);
    let before = (shown(&d, &id), link_of(&d, &id));
    // Both files begin alike, so these bytes would fit the other one too.
    assert_eq!(d.refresh_url(&id, &other, "{}").await.unwrap_err().code, ErrorCode::AddAgain);
    assert_eq!((shown(&d, &id), link_of(&d, &id)), before);
    // Nor do they prove a link that it took already.
    assert_eq!(answer(&d, &id, port, PASSWORD).await.unwrap_err().code, ErrorCode::AddAgain);
    d.update(&id, |r, _| {
        r.held = HELD as u64;
        r.link_unproven = false;
    });
    d.refresh_url(&id, &other, "{}").await.unwrap();
    assert_eq!(link_of(&d, &id), (other, false));
    assert_eq!(d.snapshots()[0]["link_unproven"], true);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_that_only_the_bytes_can_prove_is_compared_before_it_is_taken() {
    let other = |token: &str| format!("ts={ELSEWHERE}&token={token}");
    let own = |token: &str| format!("ts=1700000000&token={token}");
    for (tag, given, part_is_there, says) in [
        ("bytes-other", other("Two"), true, Some(ErrorCode::FileChanged)),
        // Nothing can be compared here, so nothing says that it is another file. Taken, it would start over with whatever comes.
        ("bytes-other-whole", other(NO_RANGES), true, Some(ErrorCode::AddAgain)),
        ("bytes-other-first", other(FIRST_BYTE), true, Some(ErrorCode::AddAgain)),
        ("bytes-own-whole", own(NO_RANGES), true, Some(ErrorCode::AddAgain)),
        ("bytes-own-gone", own("Two"), false, Some(ErrorCode::AddAgain)),
        ("bytes-own", own("Two"), true, None),
    ] {
        // With a saved password, and with the link once more after the site has stopped asking.
        for by_link in [false, true] {
            let tag = &format!("{tag}-{by_link}");
            let dir = tmpdir(tag);
            let (port, asks, d, id) = given_a_bare_link(&dir, &given).await;
            let link = link_of(&d, &id).0;
            let part = part_path(&dir, "a.bin");
            if !part_is_there {
                std::fs::remove_file(&part).unwrap();
            }
            let waits = ((json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)), (link.clone(), false));
            assert_eq!((shown(&d, &id), link_of(&d, &id)), waits, "{tag}");
            let said = if by_link {
                *asks.lock() = Asks::Nobody;
                d.refresh_url(&id, &link, "{}").await.map_err(|e| e.code)
            } else {
                answer(&d, &id, port, PASSWORD).await.map(|_| ()).map_err(|e| e.code)
            };
            assert_eq!(said.err(), says, "{tag}");
            if says.is_none() {
                wait_for(&d, &id, State::Paused(PauseReason::User)).await;
            } else {
                assert_eq!((shown(&d, &id), link_of(&d, &id)), waits, "{tag}: it waits on for the right link");
            }
            assert_eq!(d.snapshots()[0]["link_unproven"], says.is_some(), "{tag}");
            assert_eq!(d.update(&id, |r, _| r.held), Some(HELD as u64), "{tag}");
            if part_is_there {
                assert_eq!(std::fs::read(&part).unwrap(), &long(false)[..HELD], "{tag}");
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_part_file_that_cannot_be_read_is_no_reason_to_add_the_download_again() {
    /// Asks for the bytes with a saved password, or with the link once more after the site has stopped asking.
    async fn said(d: &Arc<Downloads>, id: &str, port: u16, by_link: bool) -> Result<(), EngineError> {
        if by_link {
            let link = link_of(d, id).0;
            return d.refresh_url(id, &link, "{}").await;
        }
        answer(d, id, port, PASSWORD).await.map(|_| ())
    }
    for by_link in [false, true] {
        for (tag, token) in [("unread", "Two"), ("unread-whole", NO_RANGES)] {
            let tag = &format!("{tag}-{by_link}");
            let dir = tmpdir(tag);
            let (port, asks, d, id) = given_a_bare_link(&dir, &format!("ts=1700000000&token={token}")).await;
            if by_link {
                *asks.lock() = Asks::Nobody;
            }
            let before = (shown(&d, &id), link_of(&d, &id));
            let home = d.update(&id, |r, _| r.folder.clone()).unwrap();
            // The card is out: nothing on it can be seen, and all of it is back with the card.
            d.update(&id, |r, _| r.folder = "/storage/0A1B-2C3D/Download/Maglev".into());
            let e = said(&d, &id, port, by_link).await.unwrap_err();
            assert_eq!((e.code, e.message), (ErrorCode::StorageUnavailable, error_message(DlError::StorageUnavailable, None)), "{tag}");
            d.update(&id, |r, _| r.folder = home.clone());
            // Something is there and can't be read.
            let part = part_path(&dir, "a.bin");
            std::fs::remove_file(&part).unwrap();
            std::fs::create_dir(&part).unwrap();
            if token != NO_RANGES {
                assert_eq!(said(&d, &id, port, by_link).await.unwrap_err().code, ErrorCode::StorageUnavailable, "{tag}");
            }
            std::fs::remove_dir(&part).unwrap();
            // It is cut short, so the bytes that the download counts on are gone.
            std::fs::write(&part, b"").unwrap();
            assert_eq!(said(&d, &id, port, by_link).await.unwrap_err().code, ErrorCode::AddAgain, "{tag}");
            assert_eq!((shown(&d, &id), link_of(&d, &id)), before, "{tag}: it waits on");
            assert_eq!((d.update(&id, |r, _| r.held), &d.snapshots()[0]["link_unproven"]), (Some(HELD as u64), &json!(true)), "{tag}");
            std::fs::write(&part, &long(false)[..HELD]).unwrap();
            let last = said(&d, &id, port, by_link).await.map_err(|e| e.code);
            if token == NO_RANGES {
                assert_eq!(last, Err(ErrorCode::AddAgain), "{tag}");
            } else {
                assert_eq!(last, Ok(()), "{tag}: the card is back");
                wait_for(&d, &id, State::Paused(PauseReason::User)).await;
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_whole_link_from_an_old_list_is_the_downloads_own_also_with_a_cookie() {
    // An old list marks a download with a cookie as it marks one whose link it cut.
    for (tag, query, own) in [("old-whole", "?id=7", true), ("old-plain", "", false)] {
        let dir = tmpdir(tag);
        let (port, _) = site(Duration::ZERO).await;
        let link = format!("http://127.0.0.1:{port}/a.bin{query}");
        let d = opened(&dir);
        let id = d.add(&link, r#"{"segments":1}"#).unwrap().id;
        wait_for(&d, &id, State::NeedsLink).await;
        d.update(&id, |r, _| {
            r.link_cut = true;
            r.needs_login = true;
            r.asks_password = false;
            r.error.as_mut().unwrap().http_status = None;
        });
        let e = d.refresh_url(&id, &link, "{}").await.unwrap_err().code;
        // Without a query the list can't say whether it cut one.
        assert_eq!((e, link_of(&d, &id)), (if own { ErrorCode::AuthRequired } else { ErrorCode::AddAgain }, (link.clone(), !own)), "{tag}");
        assert_eq!(shown(&d, &id).1, if own { json!(401) } else { Value::Null }, "{tag}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_you_gave_starts_the_tries_with_a_session_again() {
    let dir = tmpdir("tries");
    let (port, _, asks) = changing_site(Duration::ZERO).await;
    let link = |token: &str| format!("http://127.0.0.1:{port}/a.bin?token={token}");
    let d = opened(&dir);
    let id = d.add(&link("One"), r#"{"segments":1}"#).unwrap().id;
    wait_for(&d, &id, State::NeedsLink).await;
    // Three noes to the first link. The sign-in moved from the site's page to a prompt meanwhile.
    d.update(&id, |r, _| {
        r.session_tries = 3;
        r.asks_password = false;
    });
    assert_eq!(offers(&d, &id).0, json!("over"));
    d.refresh_url(&id, &link("Two"), "{}").await.unwrap();
    // A check comes in front. The site has said nothing yet about the new link with a session.
    *asks.lock() = Asks::ClosedCheck;
    assert_eq!(d.sign_in_asking(&id).await.unwrap_err().code, ErrorCode::SiteCheck);
    assert_eq!((stopped_by(&d), offers(&d, &id).0), (json!("SITE_CHECK"), json!("open")));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_that_waits_for_its_sign_in_offers_no_start_over() {
    let dir = tmpdir("no-start-over");
    let (port, _) = site(Duration::ZERO).await;
    let (d, id) = waiting(port, &dir, r#"{"segments":1,"private_tab":true}"#).await;
    // Its resume got the whole file with nothing to prove it, and then the site began to ask.
    d.update(&id, |r, _| {
        r.held = 5;
        r.unproven_whole = true;
        r.asks_password = false;
        let e = r.error.as_mut().unwrap();
        e.code = "LINK_EXPIRED".to_string();
        e.http_status = None;
    });
    assert_eq!(d.snapshots()[0]["unproven_whole"], true);
    give(&d, &id, &format!("http://127.0.0.1:{port}/a.bin"), "same").await;
    assert_eq!(shown(&d, &id), (json!("AUTH_REQUIRED"), json!(401), (Value::Null, true)));
    assert_eq!(d.snapshots()[0]["unproven_whole"], false, "Start over would drop the bytes and meet the sign-in");
    assert_eq!(d.update(&id, |r, _| r.held), Some(5));
    // The mark was about that link, so another one doesn't take it over.
    d.update(&id, |r, _| r.url.push_str("?token=One"));
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/a.bin?token=Two"), "{}").await.unwrap();
    assert_eq!(d.update(&id, |r, _| r.unproven_whole), Some(false));
    let _ = std::fs::remove_dir_all(&dir);
}

/// The site took the password and is slow to answer. A second question beside the first would send the password again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_slow_site_gets_the_password_once() {
    let (port, seen) = site(PROBE_QUIET + Duration::from_secs(3)).await;
    let client = build_client(None, LanScope::LanOrigin).unwrap();
    let with = SignIn::any_scheme(&client, &format!("http://127.0.0.1:{port}"), "Media", "ann", PASSWORD);
    let hdrs = LinkHeaders { sign_in: Some(Arc::new(with)), ..LinkHeaders::default() };
    let url = format!("http://127.0.0.1:{port}/a.bin");
    let answer = first_answer(&client, client.get(url.as_str()), &hdrs.picker(&url)).await;
    assert!(answer.is_ok_and(|r| r.status().is_success()));
    // The question, and the same one with the password.
    assert_eq!(*seen.lock(), [None, Some(GOOD.to_string())]);
}
