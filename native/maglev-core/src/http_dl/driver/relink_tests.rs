//! A new link for a paused download: the same file keeps its bytes and stays paused, another file or a server
//! that can't continue changes nothing, Start over drops the old bytes, and `needs_link` is as it was.
use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const LEN: usize = 4000;

/// Every ranged request the server saw: (path, Range header). Tests filter by their own path.
static RANGES: std::sync::Mutex<Vec<(String, String)>> = std::sync::Mutex::new(Vec::new());

/// Paths that sent `If-Range` on a ranged request, so a test can see a plain `Range` was used.
static IF_RANGES: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
/// What `/bare-bytes.bin` is filled with and how long `/bare-total.bin` is now: a test changes them to play a
/// server whose file changes after the link was accepted.
static BARE_FILL: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(7);
static BARE_LEN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(LEN);

/// `/same.bin`: the stored file (ETag "v1"), resumable. `/other.bin`: another file (other size and ETag).
/// `/stuck.bin`: the stored file, but the server can't continue (no ranges). `/lm.bin`: a mirror that sends a
/// weak ETag and the stored Last-Modified. `/lm-other.bin`: the same size with another Last-Modified and other
/// bytes. `/mirror.bin`: another host's copy of the stored file (same bytes, another ETag); `/mirror-diff.bin`:
/// the same size and another ETag with other bytes; `/mirror-bare.bin`: the same bytes with no ETag or date;
/// `/mirror-stuck.bin`: another ETag and no ranges. `/split-mirror.bin` is `/mirror.bin` for the split test,
/// `/unsynced-mirror.bin` for the one whose part file can't be synced.
/// The stored bytes are all 7; a file of other bytes is all 9. Any other path is the stored file.
async fn answer(mut sock: TcpStream) -> std::io::Result<()> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 2048];
    loop {
        let n = sock.read(&mut chunk).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    let path = text.split_whitespace().nth(1).unwrap_or("/").to_string();
    // `/slow-…`: the stored file, answered late, so a test can act while a link to it is probed.
    if path.starts_with("/slow-") {
        tokio::time::sleep(std::time::Duration::from_millis(600)).await;
    }
    let range = text
        .lines()
        .find(|l| l.to_ascii_lowercase().starts_with("range:"))
        .map(|l| l.split_once(':').map(|x| x.1.trim().to_string()).unwrap_or_default());
    if let Some(r) = &range {
        RANGES.lock().unwrap().push((path.clone(), r.clone()));
        if text.lines().any(|l| l.to_ascii_lowercase().starts_with("if-range:")) {
            IF_RANGES.lock().unwrap().push(path.clone());
        }
    }
    if path == "/late-size.bin" && range.as_deref() == Some("bytes=0-0") {
        sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n").await?;
        return sock.shutdown().await;
    }
    let (len, tag, ranges, fill) = match path.as_str() {
        "/other.bin" => (LEN + 7, "ETag: \"v2\"", true, 7u8),
        "/stuck.bin" => (LEN, "ETag: \"v1\"", false, 7),
        "/lm.bin" => (LEN, "ETag: W/\"weak\"\r\nLast-Modified: Wed, 01 Jan 2025 00:00:00 GMT", true, 7),
        "/lm-other.bin" => (LEN, "ETag: W/\"weak\"\r\nLast-Modified: Thu, 02 Jan 2025 00:00:00 GMT", true, 9),
        "/mirror.bin" | "/split-mirror.bin" | "/unsynced-mirror.bin" => (LEN, "ETag: \"m1\"", true, 7),
        "/duplicate-good.bin" => (LEN, "ETag: \"m1\"", true, 7),
        "/duplicate-diff.bin" => (LEN, "ETag: \"v1\"", true, 9),
        "/mirror-diff.bin" => (LEN, "ETag: \"m2\"", true, 9),
        "/mirror-bare.bin" => (LEN, "", true, 7),
        "/bare-bytes.bin" => (LEN, "", true, BARE_FILL.load(std::sync::atomic::Ordering::SeqCst)),
        "/bare-total.bin" => (BARE_LEN.load(std::sync::atomic::Ordering::SeqCst), "", true, 7),
        "/mirror-stuck.bin" => (LEN, "ETag: \"m3\"", false, 7),
        _ => (LEN, "ETag: \"v1\"", true, 7),
    };
    let tag_line = if tag.is_empty() { String::new() } else { format!("{tag}\r\n") };
    // `bytes=S-E` or `bytes=S-`, as asked; a transfer from 0 sends no Range and gets the whole file.
    let asked = range.as_deref().and_then(|r| r.strip_prefix("bytes=")).and_then(|r| {
        let (a, b) = r.split_once('-')?;
        let start: usize = a.parse().ok()?;
        let end: usize = if b.is_empty() { len - 1 } else { b.parse::<usize>().ok()?.min(len - 1) };
        Some((start, end))
    });
    let (head, n) = match asked {
        Some((a, b)) if ranges && a <= b => (
            format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {a}-{b}/{len}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n{tag_line}Connection: close\r\n\r\n", b - a + 1),
            b - a + 1,
        ),
        _ => (
            format!("HTTP/1.1 200 OK\r\nContent-Length: {len}\r\nContent-Type: application/octet-stream\r\n{tag_line}Connection: close\r\n\r\n"),
            len,
        ),
    };
    sock.write_all(head.as_bytes()).await?;
    let _ = sock.write_all(&vec![fill; n]).await;
    sock.shutdown().await
}

async fn serve() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        loop {
            let Ok((sock, _)) = listener.accept().await else { return };
            tokio::spawn(async move {
                let _ = answer(sock).await;
            });
        }
    });
    port
}

fn tmp(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-relink-{}-{tag}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// A download of `/old.bin` with 1000 of its 4000 bytes on disk.
fn put(d: &Arc<Downloads>, dir: &Path, port: u16, state: State) {
    std::fs::write(part_path(dir, "a.bin"), vec![7u8; 1000]).unwrap();
    let rec = DlRecord {
        id: "dl_a".into(),
        url: format!("http://127.0.0.1:{port}/old.bin"),
        name: "a.bin".into(),
        folder: dir.to_string_lossy().into_owned(),
        state,
        paused_tag: matches!(state, State::Paused(_)).then(|| "user".to_string()),
        size: Some(LEN as u64),
        validator: Some("\"v1\"".into()),
        resumable: true,
        held: 1000,
        ..DlRecord::default()
    };
    let mut inner = d.inner.lock();
    inner.live.insert("dl_a".into(), Live::default());
    inner.records.insert("dl_a".into(), rec);
}

fn rec(d: &Arc<Downloads>) -> DlRecord {
    d.inner.lock().records.get("dl_a").cloned().unwrap()
}

fn build(dir: &Path, blocked: &[&str]) -> Arc<Downloads> {
    let tags = blocked.iter().map(|t| t.to_string()).collect();
    Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, tags)
}

#[tokio::test]
async fn backup_restore_requires_an_instance_before_commit() {
    let dir = tmp("restore-token");
    let d = build(&dir, &[]);
    let opts = r#"{"paused":true,"restore_from_backup":true}"#;
    let added = d.add("https://files.example/seed", opts).unwrap();
    let path = dir.join(STORE_FILE);
    let original = std::fs::read(&path).unwrap();
    {
        let _save = manager::SAVE_LOCK.lock();
        let mut rec = d.inner.lock().records.remove(&added.id).unwrap();
        rec.instance_candidate = None;
        rec.transfer_instance = None;
        let mut empty = Inner::default();
        let error = d.commit_restored(&mut empty, rec, Live::default()).unwrap_err();
        assert_eq!(error.code, ErrorCode::Internal);
        assert!(empty.records.is_empty() && empty.live.is_empty());
        assert_eq!(std::fs::read(path).unwrap(), original);
    }
    drop(d);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn backup_restore_refuses_a_failed_write_and_retries_without_a_ghost_row() {
    let dir = tmp("restore-write");
    let d = build(&dir, &[]);
    let opts = r#"{"paused":true,"restore_from_backup":true}"#;
    let old = d.add("https://files.example/old", opts).unwrap();
    let previous = d.inner.lock().news.clone();
    let path = dir.join(STORE_FILE);
    let saved = dir.join("previous.json");
    std::fs::rename(&path, &saved).unwrap();
    // The temporary file can flush, but its rename over this directory must fail.
    std::fs::create_dir(&path).unwrap();
    let url = "https://files.example/new";
    assert_eq!(d.add(url, opts).unwrap_err().code, ErrorCode::Internal);
    {
        let inner = d.inner.lock();
        assert_eq!(inner.records.len(), 1);
        assert_eq!(inner.live.len(), 1);
        assert!(inner.records.contains_key(&old.id) && inner.live.contains_key(&old.id));
        assert!(inner.news == previous && !inner.news_dirty);
    }
    std::fs::remove_dir(&path).unwrap();
    std::fs::rename(&saved, &path).unwrap();
    let added = d.add(url, opts).unwrap();
    let wire = crate::error::result_envelope(Ok(added.clone()));
    let receipt: serde_json::Value = serde_json::from_str(&wire).unwrap();
    assert_eq!(receipt["transferInstance"].as_str(), added.transfer_instance.as_deref());
    assert_eq!(receipt["id"], added.id);
    assert!(added.transfer_instance.is_some());
    assert_eq!(d.add(url, opts).unwrap_err().code, ErrorCode::Duplicate);
    let news = d.inner.lock().news.clone();
    assert!(news != previous);
    drop(d);

    let restarted = build(&dir, &[]);
    let inner = restarted.inner.lock();
    assert_eq!(inner.records.len(), 2);
    assert!(inner.news == news);
    for receipt in [old, added] {
        let row = &inner.records[&receipt.id];
        assert_eq!(row.transfer_instance, receipt.transfer_instance);
        assert_eq!(row.state, State::Paused(PauseReason::User));
        assert!(inner.live[&receipt.id].task.is_none());
    }
    drop(inner);
    drop(restarted);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_download_takes_a_link_to_the_same_file_and_stays_paused_with_its_bytes() {
    let (dir, port) = (tmp("same"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let opts = r#"{"headers":{"Cookie":"sid=1","Referer":"https://page.test/p"},"page_url":"https://page.test/p"}"#;
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), opts).await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(r.url.ends_with("/same.bin"), "{}", r.url);
    assert_eq!(r.held, 1000);
    assert_eq!(r.validator.as_deref(), Some("\"v1\""));
    assert_eq!(r.page_url.as_deref(), Some("https://page.test/p"));
    assert!(r.needs_login, "a cookie is only in memory, so a restart asks for a link again");
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    // The browser's headers go with the link.
    let live_cookie = d.inner.lock().live.get("dl_a").and_then(|l| l.cookie.clone());
    assert_eq!(live_cookie.as_deref(), Some("sid=1"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn another_file_leaves_a_paused_download_as_it_was() {
    let (dir, port) = (tmp("other"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, FILE_CHANGED_MSG);
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    assert!(r.error.is_none());
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_server_that_cannot_continue_is_refused_like_another_file() {
    let (dir, port) = (tmp("stuck"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/stuck.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, CANT_CONTINUE_MSG);
    let r = rec(&d);
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn refreshed_confirmed_link_keeps_its_bytes_while_its_destination_is_full() {
    let (dir, port) = (tmp("confirmed-full"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
    *d.space_test.lock() = Some(Space { free: 8 << 30, total: 64 << 30 });
    d.set_target_snapshot(TARGET_NOT_STAGING, TargetSpaces {
        free: HashMap::from([("download:tree-a".into(), 0)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into())]),
        ..Default::default()
    });

    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap();

    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::Storage));
    assert_eq!(r.held, 1000);
    assert!(r.url.ends_with("/same.bin"));
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn confirmed_link_start_over_waits_for_its_destination_before_probing_again() {
    let (dir, port) = (tmp("confirmed-start-over-full"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
    *d.space_test.lock() = Some(Space { free: 8 << 30, total: 64 << 30 });
    d.set_target_snapshot(TARGET_NOT_STAGING, TargetSpaces {
        free: HashMap::from([("download:tree-a".into(), 0)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into())]),
        ..Default::default()
    });

    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap();

    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::Storage));
    assert_eq!(r.held, 0);
    assert_eq!(r.delivery_tree.as_deref(), Some("tree-a"));
    assert!(r.url.ends_with("/other.bin"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_rechecks_destination_when_the_size_becomes_known() {
    let port = serve().await;
    for (label, path, blocked) in [
        ("start-over-probe-size", "old.bin", &[][..]),
        ("start-over-deferred-probe-size", "old.bin", &["wifi_only"][..]),
        ("start-over-response-size", "late-size.bin", &[][..]),
    ] {
        let dir = tmp(label);
        let d = build(&dir, blocked);
        put(&d, &dir, port, State::NeedsLink);
        d.update("dl_a", |r, _| {
            r.unproven_whole = true;
            r.delivery_tree = Some("tree-a".into());
            r.url = format!("http://127.0.0.1:{port}/{path}");
        });
        let total = 64 << 30;
        *d.space_test.lock() = Some(Space { free: 8 << 30, total });
        let reserve = crate::storage_guard::reserve_bytes(total) as i64;
        let snapshot = |free| TargetSpaces {
            free: HashMap::from([("download:tree-a".into(), free)]),
            drives: HashMap::from([("download:tree-a".into(), "a".into())]),
            ..Default::default()
        };
        d.set_target_snapshot(8 << 30, snapshot(reserve + LEN as i64 - 1));

        d.retry("dl_a").unwrap();
        if !blocked.is_empty() {
            assert_eq!(rec(&d).state, State::Paused(PauseReason::Network));
            assert_eq!(rec(&d).size, None);
            d.set_blocked(&[]);
        }

        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let r = rec(&d);
                if matches!(r.state, State::Paused(_) | State::Finished | State::Error(_) | State::NeedsLink) {
                    assert_eq!(r.state, State::Paused(PauseReason::Storage), "{label}");
                    assert_eq!(r.size, Some(LEN as u64), "{label}");
                    assert_eq!(r.held, 0, "{label}");
                    let len = std::fs::metadata(part_path(&dir, &r.name)).map_or(0, |m| m.len());
                    assert_eq!(len, 0, "{label}");
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.unwrap_or_else(|_| panic!("{label}: Start over should pause when the size becomes known"));

        d.set_target_snapshot(0, snapshot(reserve + LEN as i64));
        assert_eq!(wait_for(&d, State::Finished).await.held, LEN as u64);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// A download you paused (by hand, or with Stop Maglev) that a restart sent to wait for its link: the fresh link (the
/// app reads a video-site page again as soon as it opens) is taken with the bytes, and the download stays paused.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_paused_before_the_restart_takes_its_new_link_and_stays_paused() {
    let (dir, port) = (tmp("paused-before"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.resume_paused = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"from_read":true}"#).await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert_eq!(r.paused_tag.as_deref(), Some("user"));
    assert!(r.url.ends_with("/same.bin"), "{}", r.url);
    assert_eq!(r.held, 1000);
    assert!(!r.resume_paused, "the mark is spent with the link");
    assert!(!r.start_paused, "the hold it took with the link is spent by the pause");
    // Another file is refused as before, and the mark goes with the wait.
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.resume_paused = true);
    assert_eq!(d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap_err().code, ErrorCode::FileChanged);
    assert!(!rec(&d).resume_paused);
    // The same link added again as a plain Download (Kotlin's `giveWaitingLink` sends `start`) is you starting it: it
    // runs, and the mark goes with the link, so nothing leaves it paused with no Not started mark.
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.resume_paused = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"start":true}"#).await.unwrap();
    let r = rec(&d);
    assert!(!matches!(r.state, State::Paused(_) | State::NeedsLink), "{:?}", r.state);
    assert!(!r.resume_paused && !r.start_paused);
    d.pause("dl_a").unwrap();
    // Added again with Add to queue, it stays paused, and the mark goes too.
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.resume_paused = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"paused":true}"#).await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(!r.resume_paused && !r.start_paused);
    let _ = std::fs::remove_dir_all(&dir);
}

/// The whole way through a restart: a download you paused, whose link lived in memory only, waits for its link with
/// the mark after Android closes Maglev. The page read's link leaves it paused; a plain Download of the link starts it.
/// A pause while it waits (Stop Maglev's pause owed from a stop that couldn't pause) sets the same mark.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_paused_across_a_restart_stays_paused_for_the_page_read_and_runs_for_a_plain_add() {
    let (dir, port) = (tmp("paused-restart"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| {
        r.needs_login = true;
        r.from_read = true;
    });
    d.save();
    drop(d);
    let d = build(&dir, &[]);
    let r = rec(&d);
    assert_eq!(r.state, State::NeedsLink);
    assert!(r.resume_paused);
    // The row says Paused while the app reads the page again, not Link expired.
    assert_eq!(d.snapshots()[0]["keeps_pause"], true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"from_read":true}"#).await.unwrap();
    assert_eq!(rec(&d).state, State::Paused(PauseReason::User));
    assert_eq!(d.snapshots()[0]["keeps_pause"], false);

    // Running when Android closed Maglev (a stop whose pause was refused): it waits with no mark, until the pause
    // owed from the stop marks it. Then the page read leaves it paused too.
    d.update("dl_a", |r, _| {
        r.state = State::Downloading;
        r.needs_login = true;
    });
    d.save();
    drop(d);
    let d = build(&dir, &[]);
    assert!(!rec(&d).resume_paused);
    d.pause("dl_a").unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::NeedsLink);
    assert!(r.resume_paused);
    // Resume (and Resume all) takes the mark away and saves that; the wait goes on. Pause all marks it again.
    d.resume("dl_a").unwrap();
    assert_eq!(rec(&d).state, State::NeedsLink);
    assert!(!rec(&d).resume_paused);
    assert_eq!(d.snapshots()[0]["keeps_pause"], false);
    d.pause("dl_a").unwrap();
    d.pause("dl_a").unwrap();
    assert!(rec(&d).resume_paused);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"from_read":true}"#).await.unwrap();
    assert_eq!(rec(&d).state, State::Paused(PauseReason::User));

    // Paused again across a restart, then added again as a plain Download: it runs.
    d.update("dl_a", |r, _| r.needs_login = true);
    d.save();
    drop(d);
    let d = build(&dir, &[]);
    assert!(rec(&d).resume_paused);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"start":true}"#).await.unwrap();
    let r = rec(&d);
    assert!(!matches!(r.state, State::Paused(_) | State::NeedsLink), "{:?}", r.state);
    assert!(!r.resume_paused && !r.start_paused);
    d.pause("dl_a").unwrap();
    let _ = std::fs::remove_dir_all(&dir);
}

/// A download that waited for its link while it held `start_paused`, given its link again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_plain_re_add_clears_the_hold_and_does_not_pause_while_add_to_queue_keeps_it() {
    let (dir, port) = (tmp("hold"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.start_paused = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(!r.start_paused, "the hold is spent with the link");
    assert_ne!(r.state, State::Paused(PauseReason::User));
    let _ = std::fs::remove_dir_all(&dir);

    let (dir, port) = (tmp("hold_queue"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| r.start_paused = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), r#"{"paused":true}"#).await.unwrap();
    let r = rec(&d);
    assert!(!r.start_paused);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    let _ = std::fs::remove_dir_all(&dir);
}

async fn wait_for(d: &Arc<Downloads>, want: State) -> DlRecord {
    let t0 = Instant::now();
    loop {
        let r = rec(d);
        if r.state == want {
            return r;
        }
        assert!(t0.elapsed() < Duration::from_secs(30), "timed out in {:?}", r.state);
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_under_a_rule_drops_the_old_file_and_probes_when_the_rule_clears() {
    let (dir, port) = (tmp("restart"), serve().await);
    // The battery rule holds it, so the start over ends paused for that rule and nothing is fetched yet.
    let d = build(&dir, &["battery"]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    made(&d, &dir);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::Battery));
    assert_eq!(r.paused_tag.as_deref(), Some("battery"));
    assert!(r.url.ends_with("/other.bin"));
    assert_eq!(r.held, 0);
    // The new file's facts, and no name: the transfer probes before it writes.
    assert_eq!(r.size, Some((LEN + 7) as u64));
    assert_eq!(r.validator.as_deref(), Some("\"v2\""));
    assert!(r.resumable);
    assert_eq!(r.name, "");
    assert!(!part_path(&dir, "a.bin").exists());
    // The rule clears: it probes, takes the new file's name, and downloads it whole.
    d.set_blocked(&[]);
    let r = wait_for(&d, State::Finished).await;
    assert_eq!(r.name, "other.bin");
    assert_eq!(std::fs::metadata(dir.join("other.bin")).unwrap().len(), (LEN + 7) as u64);
    assert!(!dir.join("a.bin").exists(), "the new file must not take the old file's name");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_runs_the_new_file_under_its_own_name() {
    let (dir, port) = (tmp("restart-run"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap();
    let r = wait_for(&d, State::Finished).await;
    assert_eq!(r.name, "other.bin");
    assert_eq!(std::fs::metadata(dir.join("other.bin")).unwrap().len(), (LEN + 7) as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_keeps_a_name_the_user_typed() {
    let (dir, port) = (tmp("restart-typed"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.inner.lock().records.get_mut("dl_a").unwrap().requested_name = Some("mine.bin".into());
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap();
    let r = wait_for(&d, State::Finished).await;
    assert_eq!(r.name, "mine.bin");
    let _ = std::fs::remove_dir_all(&dir);
}

/// The race the one-lock commit closes: the download left its pause after the link was checked.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_on_a_download_resumed_meanwhile_changes_nothing() {
    let (dir, port) = (tmp("restart-race"), serve().await);
    let d = build(&dir, &["battery"]);
    put(&d, &dir, port, State::Queued);
    let url = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/other.bin")).unwrap();
    let opts = DownloadOptions::default();
    let bind = NewLinkBind { clean: &url, final_url: url.as_str(), target: target_key(url.as_str()), auth: None, opts: &opts, allow_lan: false, pinned: vec![] };
    let info = ProbeInfo { size: Some((LEN + 7) as u64), validator: Some("\"v2\"".into()), resumable: true, probe_was_206: true };
    let reply = ProbeReply { info, ranges_ok: true, name: "other.bin".into(), final_url: url.to_string(), target: target_key(url.as_str()), content_type: None, date_strong: false };
    let e = d.start_over("dl_a", &bind, &reply).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    let r = rec(&d);
    assert_eq!(r.state, State::Queued);
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    assert_eq!(r.name, "a.bin");
    assert!(part_path(&dir, "a.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_that_never_knew_its_size_or_etag_does_not_keep_its_bytes_on_a_new_link() {
    let (dir, port) = (tmp("unknown"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| {
        r.size = None;
        r.validator = None;
    });
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, CANT_CONTINUE_MSG);
    assert!(rec(&d).url.ends_with("/old.bin"));
    // A size alone is no proof by itself: another file of that size is a different file.
    d.update("dl_a", |r, _| r.size = Some(LEN as u64));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror-diff.bin"), "").await.unwrap_err();
    assert_eq!(e.message, FILE_CHANGED_MSG);
    assert!(rec(&d).url.ends_with("/old.bin"));
    // With no bytes there is nothing to keep: it takes the link and the file's facts from it.
    d.update("dl_a", |r, _| {
        r.held = 0;
        r.size = None;
    });
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(r.url.ends_with("/other.bin"));
    assert_eq!(r.size, Some((LEN + 7) as u64));
    assert_eq!(r.validator.as_deref(), Some("\"v2\""));
    assert_eq!(r.state, State::Paused(PauseReason::User));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_mirror_with_a_weak_etag_matches_on_last_modified() {
    let (dir, port) = (tmp("lm"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.validator = Some("Wed, 01 Jan 2025 00:00:00 GMT".into()));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, FILE_CHANGED_MSG);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(r.url.ends_with("/lm.bin"));
    assert_eq!(r.held, 1000);
    assert!(r.resumable);
    assert!(r.parts_ok);
    let _ = std::fs::remove_dir_all(&dir);
}

/// The Range headers the server saw for one path.
fn ranges_of(path: &str) -> Vec<String> {
    RANGES.lock().unwrap().iter().filter(|(p, _)| p == path).map(|(_, r)| r.clone()).collect()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_mirror_with_another_etag_and_the_same_bytes_keeps_its_progress() {
    let (dir, port) = (tmp("mirror"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror.bin"), "").await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(r.url.ends_with("/mirror.bin"), "{}", r.url);
    assert_eq!(r.held, 1000, "the bytes so far stay");
    assert_eq!(r.validator.as_deref(), Some("\"m1\""));
    assert!(r.resumable);
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    // The resume record carries the new validator, so the transfer continues from the held bytes.
    let sc = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap();
    assert_eq!(sc.validator.as_deref(), Some("\"m1\""));
    assert_eq!(sc.resume_offset(), 1000);
    // 1000 bytes on disk: one slice of the 1000 bytes (plus the probe's own 0-0).
    let asked = ranges_of("/mirror.bin");
    assert!(asked.contains(&"bytes=0-999".to_string()), "{asked:?}");
    assert!(asked.iter().all(|r| r == "bytes=0-0" || r == "bytes=0-999"), "{asked:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

// The part file can be read, so its bytes are compared, but not opened to sync it: the 600 bytes the older record claims
// are the ones the new link goes on from, not 0.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_link_goes_on_from_the_older_record_when_the_part_file_cannot_be_synced() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, port) = (tmp("mirror-unsynced"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let (part, side) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"));
    let mut old = Sidecar::new(&format!("http://127.0.0.1:{port}/old.bin"), "a.bin", Some(LEN as u64), Some("\"v1\"".into()));
    old.set_single_pos(600);
    old.save(&side).unwrap();
    std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o444)).unwrap();
    assert!(open_to_sync(&part).is_err(), "this user writes to a read-only file (root)");
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/unsynced-mirror.bin"), "").await.unwrap();
    let sc = Sidecar::load(&side).unwrap();
    assert_eq!((sc.validator.as_deref(), sc.resume_offset()), (Some("\"m1\""), 600));
    std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o644)).unwrap();
    d.resume("dl_a").unwrap();
    wait_for(&d, State::Finished).await;
    assert_eq!(std::fs::read(final_path(&dir, "a.bin")).unwrap(), vec![7u8; LEN]);
    let asked = ranges_of("/unsynced-mirror.bin");
    assert!(asked.contains(&"bytes=600-".to_string()), "{asked:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_size_with_other_bytes_is_a_different_file_and_asks() {
    let (dir, port) = (tmp("mirror-diff"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror-diff.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, FILE_CHANGED_MSG);
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    assert_eq!(r.validator.as_deref(), Some("\"v1\""));
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    assert!(!sidecar_path(&dir, "a.bin").exists(), "nothing is recorded for a link that was refused");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_with_no_etag_keeps_its_bytes_when_the_new_link_has_the_same_ones() {
    let (dir, port) = (tmp("bare-record"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.validator = None);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(r.url.ends_with("/mirror.bin"));
    assert_eq!(r.held, 1000);
    assert_eq!(r.validator.as_deref(), Some("\"m1\""));
    assert_eq!(Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap().resume_offset(), 1000);
    // The same record against other bytes still asks.
    let (dir2, port2) = (tmp("bare-record-diff"), serve().await);
    let d2 = build(&dir2, &[]);
    put(&d2, &dir2, port2, State::Paused(PauseReason::User));
    d2.update("dl_a", |r, _| r.validator = None);
    let e = d2.refresh_url("dl_a", &format!("http://127.0.0.1:{port2}/mirror-diff.bin"), "").await.unwrap_err();
    assert_eq!(e.message, FILE_CHANGED_MSG);
    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&dir2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_with_no_etag_or_date_keeps_its_progress_when_the_bytes_match_and_resumes_with_a_plain_range() {
    let (dir, port) = (tmp("bare"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror-bare.bin"), "").await.unwrap();
    let r = rec(&d);
    assert_eq!(r.state, State::Paused(PauseReason::User));
    assert!(r.url.ends_with("/mirror-bare.bin"));
    assert_eq!(r.held, 1000);
    assert_eq!(r.validator, None);
    assert!(r.resumable, "the bytes vouch for the link, so it continues from them");
    // The record on disk has no validator either, which is what lets a resume trust it.
    let sc = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap();
    assert_eq!(sc.validator, None);
    assert_eq!(sc.resume_offset(), 1000);
    // Resume: the transfer continues from byte 1000 and finishes the same file.
    d.resume("dl_a").unwrap();
    wait_for(&d, State::Finished).await;
    let bytes = std::fs::read(final_path(&dir, "a.bin")).unwrap();
    assert_eq!(bytes.len(), LEN);
    assert!(bytes.iter().all(|b| *b == 7));
    let asked = ranges_of("/mirror-bare.bin");
    assert!(asked.contains(&"bytes=1000-".to_string()), "{asked:?}");
    assert!(!IF_RANGES.lock().unwrap().iter().any(|p| p == "/mirror-bare.bin"), "no validator, no If-Range");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_with_no_etag_whose_bytes_change_before_a_later_resume_asks_and_writes_nothing() {
    let (dir, port) = (tmp("bare-bytes"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/bare-bytes.bin"), "").await.unwrap();
    assert_eq!(rec(&d).held, 1000);
    // The server's file changes (same size) after the link was accepted.
    BARE_FILL.store(9, std::sync::atomic::Ordering::SeqCst);
    d.resume("dl_a").unwrap();
    let r = wait_for(&d, State::Error(DlError::FileChanged)).await;
    assert_eq!(r.held, 1000);
    // The old bytes are as they were and nothing of the changed file is after them.
    let part = std::fs::read(part_path(&dir, "a.bin")).unwrap();
    assert_eq!(part.len(), 1000);
    assert!(part.iter().all(|b| *b == 7), "no mixed bytes");
    assert!(!ranges_of("/bare-bytes.bin").contains(&"bytes=1000-".to_string()), "the file was never asked to continue");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_with_no_etag_whose_total_size_changes_before_a_later_resume_asks() {
    let (dir, port) = (tmp("bare-total"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/bare-total.bin"), "").await.unwrap();
    assert_eq!(rec(&d).held, 1000);
    // The same first bytes, but the file is longer now.
    BARE_LEN.store(LEN + 500, std::sync::atomic::Ordering::SeqCst);
    d.resume("dl_a").unwrap();
    wait_for(&d, State::Error(DlError::FileChanged)).await;
    let part = std::fs::read(part_path(&dir, "a.bin")).unwrap();
    assert_eq!(part.len(), 1000);
    assert!(!ranges_of("/bare-total.bin").contains(&"bytes=1000-".to_string()));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_that_cannot_serve_ranges_cannot_continue_and_is_not_compared() {
    let (dir, port) = (tmp("mirror-stuck"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/mirror-stuck.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert_eq!(e.message, CANT_CONTINUE_MSG);
    let r = rec(&d);
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_different_size_is_a_different_file_and_nothing_is_compared() {
    let (dir, port) = (tmp("size"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap_err();
    assert_eq!(e.message, FILE_CHANGED_MSG);
    assert!(ranges_of("/other.bin").iter().all(|r| r == "bytes=0-0"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_split_download_compares_only_the_bytes_that_are_written() {
    let (dir, port) = (tmp("split"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    // Four parts of 1000 bytes: part 0 is done, part 1 has written nothing, part 2 has 500 bytes, part 3
    // nothing. The unwritten stretches hold junk, which must never be compared.
    let mut file = vec![1u8; LEN];
    file[..1000].fill(7);
    file[2000..2500].fill(7);
    std::fs::write(part_path(&dir, "a.bin"), &file).unwrap();
    let segs = vec![
        Segment { start: 0, end: 999, pos: 1000 },
        Segment { start: 1000, end: 1999, pos: 1000 },
        Segment { start: 2000, end: 2999, pos: 2500 },
        Segment { start: 3000, end: 3999, pos: 3000 },
    ];
    let mut sc = Sidecar::new("http://127.0.0.1/old.bin", "a.bin", Some(LEN as u64), Some("\"v1\"".into()));
    sc.segments = segs.clone();
    sc.save(&sidecar_path(&dir, "a.bin")).unwrap();
    d.update("dl_a", |r, _| r.held = 1500);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/split-mirror.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(r.url.ends_with("/split-mirror.bin"));
    assert_eq!(r.held, 1500);
    let asked = ranges_of("/split-mirror.bin");
    let fetched: Vec<(u64, u64)> = asked
        .iter()
        .filter(|r| r.as_str() != "bytes=0-0")
        .map(|r| {
            let (a, b) = r.strip_prefix("bytes=").unwrap().split_once('-').unwrap();
            (a.parse().unwrap(), b.parse::<u64>().unwrap() + 1)
        })
        .collect();
    assert!(!fetched.is_empty());
    for f in &fetched {
        assert!(
            f.1 <= 1000 || (f.0 >= 2000 && f.1 <= 2500),
            "asked for {f:?}, which holds bytes that are not written yet"
        );
    }
    // The split layout and the new validator are what a resume finds.
    let side = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap();
    assert_eq!(side.validator.as_deref(), Some("\"m1\""));
    assert_eq!(side.segments, segs);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn bytes_that_changed_while_the_link_was_compared_refuse_the_swap() {
    let (dir, port) = (tmp("moved"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let info = ProbeInfo { size: Some(LEN as u64), validator: Some("\"m1\"".into()), resumable: true, probe_was_206: true };
    let plan = {
        let g = d.inner.lock();
        let (rec, live) = (g.records.get("dl_a").unwrap(), g.live.get("dl_a").unwrap());
        OverlapPlan::take(rec, live, &info).unwrap()
    };
    assert!(plan.still_holds(&rec(&d)));
    d.update("dl_a", |r, _| r.held = 1200);
    assert!(!plan.still_holds(&rec(&d)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_device_the_user_allowed_stays_allowed_for_a_new_link_to_it() {
    let (dir, port) = (tmp("lan"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.allow_lan = true);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap();
    assert!(rec(&d).allow_lan, "the same host keeps the permission");
    // Another host was never allowed: the permission does not travel there.
    d.refresh_url("dl_a", &format!("http://localhost:{port}/same.bin"), "").await.unwrap();
    assert!(!rec(&d).allow_lan);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_through_a_pasted_link_is_for_a_paused_download_only() {
    let (dir, port) = (tmp("restart-nl"), serve().await);
    let d = build(&dir, &[]);
    // A stream never starts over (its segments are proven one by one): it takes a fresh link, and nothing changes.
    put(&d, &dir, port, State::NeedsLink);
    d.inner.lock().records.get_mut("dl_a").unwrap().stream =
        Some(StreamRec { kind: StreamKind::Hls, variant_id: "v".into(), audio_id: None, segments_done: 1, segments_total: 4, chunks: 6 });
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/index.m3u8"), r#"{"restart":true}"#).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    assert_eq!(rec(&d).state, State::NeedsLink);
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    d.inner.lock().records.get_mut("dl_a").unwrap().stream = None;
    // Waiting for a link with nothing held: nothing to start over from.
    put(&d, &dir, port, State::NeedsLink);
    d.inner.lock().records.get_mut("dl_a").unwrap().held = 0;
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    assert_eq!(rec(&d).state, State::NeedsLink);
    // With bytes held it is refused too: only a paused download starts over through a pasted link, and the bytes stay.
    put(&d, &dir, port, State::NeedsLink);
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    assert_eq!(rec(&d).state, State::NeedsLink);
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_on_its_own_link_only_for_a_whole_file_no_link_can_prove() {
    let (dir, port) = (tmp("retry-nl"), serve().await);
    let d = build(&dir, &[]);
    let offered = |d: &Arc<Downloads>| d.snapshots()[0]["unproven_whole"] == true;
    // An ordinary wait (a page, a 404): Retry is refused as before, and the bytes stay for a new link.
    put(&d, &dir, port, State::NeedsLink);
    assert!(!offered(&d));
    assert_eq!(d.retry("dl_a").unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(rec(&d).state, State::NeedsLink);
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    // The link sent the file whole with nothing to prove it, but the saved link may be cut or run out: a sign-in,
    // cookie or secret query, a debrid link, a video-site read's link, a stream. Not offered, and refused.
    type Mark = fn(&mut DlRecord);
    let cut: [(&str, Mark); 4] = [
        ("needs_login", |r| r.needs_login = true),
        ("secret_link", |r| r.secret_link = true),
        ("from_read", |r| r.from_read = true),
        ("stream", |r| {
            r.stream = Some(StreamRec { kind: StreamKind::Hls, variant_id: "v".into(), audio_id: None, segments_done: 1, segments_total: 4, chunks: 6 })
        }),
    ];
    for (what, mark) in cut {
        put(&d, &dir, port, State::NeedsLink);
        {
            let mut inner = d.inner.lock();
            let r = inner.records.get_mut("dl_a").unwrap();
            r.unproven_whole = true;
            mark(r);
        }
        assert!(!offered(&d), "{what}");
        assert_eq!(d.retry("dl_a").unwrap_err().code, ErrorCode::InvalidState, "{what}");
        assert_eq!(rec(&d).state, State::NeedsLink, "{what}");
        assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000, "{what}");
    }
    // A plain link that sent the file whole: offered, and Start over drops the bytes and downloads it from 0.
    put(&d, &dir, port, State::NeedsLink);
    made(&d, &dir);
    d.inner.lock().records.get_mut("dl_a").unwrap().unproven_whole = true;
    assert!(offered(&d));
    d.retry("dl_a").unwrap();
    assert!(!part_path(&dir, "a.bin").exists());
    assert!(!offered(&d));
    // The old name went with the bytes: the probe named the file again and it downloaded whole.
    let r = wait_for(&d, State::Finished).await;
    assert_eq!(r.name, "old.bin");
    assert_eq!(std::fs::metadata(dir.join("old.bin")).unwrap().len(), LEN as u64);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn needs_link_works_as_before() {
    // Another file: FILE_CHANGED, the bytes kept for Restart.
    let (dir, port) = (tmp("nl-other"), serve().await);
    let d = build(&dir, &["battery"]);
    put(&d, &dir, port, State::NeedsLink);
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    let r = rec(&d);
    assert_eq!(r.state, State::Error(DlError::FileChanged));
    assert_eq!(r.held, 1000);
    // The same file: back in the queue (the battery rule then holds it).
    put(&d, &dir, port, State::NeedsLink);
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap();
    let r = rec(&d);
    assert!(matches!(r.state, State::Queued | State::Paused(_)), "{:?}", r.state);
    assert!(r.url.ends_with("/same.bin"));
    assert_eq!(r.held, 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_running_download_is_refused_untouched() {
    let (dir, port) = (tmp("running"), serve().await);
    let d = build(&dir, &[]);
    for s in [State::Queued, State::Downloading, State::Finished, State::Error(DlError::Network)] {
        put(&d, &dir, port, s);
        let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidState);
        assert!(rec(&d).url.ends_with("/old.bin"));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_stream_does_not_take_an_unconfirmed_link() {
    let (dir, port) = (tmp("stream"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.inner.lock().records.get_mut("dl_a").unwrap().stream = Some(StreamRec {
        kind: StreamKind::Hls,
        variant_id: "v".into(),
        audio_id: None,
        segments_done: 1,
        segments_total: 4,
        chunks: 6,
    });
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin"), "").await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    let _ = std::fs::remove_dir_all(&dir);
}

// ---- files already in the folder ------------------------------------------------------------------------------

fn only(d: &Arc<Downloads>) -> DlRecord {
    d.inner.lock().records.values().next().cloned().unwrap()
}

async fn wait_until(d: &Arc<Downloads>, f: impl Fn(&DlRecord) -> bool) -> DlRecord {
    let t0 = Instant::now();
    loop {
        let r = only(d);
        if f(&r) {
            return r;
        }
        assert!(t0.elapsed() < Duration::from_secs(30), "timed out in {:?}", r.state);
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_finished_file_that_matches_the_link_waits_for_keep_or_download_again() {
    let (dir, port) = (tmp("fin-same"), serve().await);
    std::fs::write(dir.join("same.bin"), vec![7u8; LEN]).unwrap();
    let d = build(&dir, &[]);
    d.add(&format!("http://127.0.0.1:{port}/same.bin"), &format!(r#"{{"folder":"{}"}}"#, dir.display())).unwrap();
    let r = wait_until(&d, |r| r.existing.is_some()).await;
    let e = r.existing.clone().unwrap();
    assert_eq!((r.name.as_str(), e.own, e.checked, e.size), ("same.bin", true, true, Some(LEN as u64)));
    wait_for_paused(&d).await;
    // A resume does not skip the question.
    d.resume(&r.id).unwrap();
    assert!(matches!(only(&d).state, State::Paused(_)));
    d.resolve_existing(&r.id, "keep").unwrap();
    let done = only(&d);
    assert_eq!((done.state, done.existing.is_none(), done.name.as_str()), (State::Finished, true, "same.bin"));
    // The list says the file was kept, not fetched, so a list's Undo leaves it on disk.
    assert!(done.kept_existing);
    assert_eq!(d.snapshots().iter().find(|row| row["id"] == done.id.as_str()).map(|row| row["kept_existing"].clone()), Some(serde_json::json!(true)));
    assert_eq!(std::fs::read(dir.join("same.bin")).unwrap(), vec![7u8; LEN]);
    let _ = std::fs::remove_dir_all(&dir);
}

async fn wait_for_paused(d: &Arc<Downloads>) {
    wait_until(d, |r| matches!(r.state, State::Paused(_))).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn download_again_saves_under_a_new_name_and_leaves_the_old_file() {
    let (dir, port) = (tmp("fin-again"), serve().await);
    std::fs::write(dir.join("same.bin"), vec![7u8; LEN]).unwrap();
    let d = build(&dir, &[]);
    d.add(&format!("http://127.0.0.1:{port}/same.bin"), &format!(r#"{{"folder":"{}"}}"#, dir.display())).unwrap();
    let r = wait_until(&d, |r| r.existing.is_some()).await;
    wait_for_paused(&d).await;
    d.resolve_existing(&r.id, "again").unwrap();
    let done = wait_until(&d, |r| r.state == State::Finished).await;
    assert_eq!(done.name, "same (1).bin");
    assert!(dir.join("same.bin").is_file() && dir.join("same (1).bin").is_file());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_file_of_the_same_name_and_size_with_other_bytes_is_never_taken_for_the_link() {
    let (dir, port) = (tmp("fin-diff"), serve().await);
    std::fs::write(dir.join("same.bin"), vec![9u8; LEN]).unwrap();
    let d = build(&dir, &[]);
    d.add(&format!("http://127.0.0.1:{port}/same.bin"), &format!(r#"{{"folder":"{}"}}"#, dir.display())).unwrap();
    let done = wait_until(&d, |r| r.state == State::Finished).await;
    assert_eq!(done.name, "same (1).bin");
    assert_eq!(std::fs::read(dir.join("same.bin")).unwrap(), vec![9u8; LEN]);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn maglevs_own_part_of_the_same_link_is_continued_under_its_name() {
    let (dir, port) = (tmp("part-adopt"), serve().await);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    std::fs::write(part_path(&dir, "same.bin"), vec![7u8; LEN]).unwrap();
    let mut sc = Sidecar::new(&url, "same.bin", Some(LEN as u64), Some("\"v1\"".into()));
    sc.set_single_pos(1000);
    sc.save(&sidecar_path(&dir, "same.bin")).unwrap();
    let d = build(&dir, &[]);
    d.add(&url, &format!(r#"{{"folder":"{}"}}"#, dir.display())).unwrap();
    let done = wait_until(&d, |r| r.state == State::Finished).await;
    assert_eq!(done.name, "same.bin");
    assert!(done.existing.is_none());
    // The part was there before the add, so a list's Undo keeps the file.
    assert!(done.kept_existing);
    let ranges: Vec<String> = RANGES.lock().unwrap().iter().filter(|(p, _)| p == "/same.bin").map(|x| x.1.clone()).collect();
    assert!(ranges.iter().any(|r| r.starts_with("bytes=1000-")), "{ranges:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_playlist_add_skips_a_finished_video_file_without_asking() {
    let (dir, port) = (tmp("skip"), serve().await);
    std::fs::write(dir.join("clip.mp4"), vec![1u8; 10]).unwrap();
    let d = build(&dir, &[]);
    let opts = format!(r#"{{"folder":"{}","sort":false,"name":"clip.mp4","video":{{"origin":"youtube:a","key":"1080","skip_existing":true}}}}"#, dir.display());
    let e = d.add(&format!("http://127.0.0.1:{port}/same.bin"), &opts).unwrap_err();
    assert_eq!(e.code, ErrorCode::Duplicate);
    assert!(d.inner.lock().records.is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

// ---- another app's shorter file, taken over through the folder the user allowed --------------------------------

/// Opens read-only and deletes by path, as the provider's own process can.
struct PathIo;
impl crate::takeover::ProviderIo for PathIo {
    fn open(&mut self, path: &str) -> Option<File> {
        File::open(path).ok()
    }
    fn delete(&mut self, path: &str) -> bool {
        std::fs::remove_file(path).is_ok()
    }
}

/// A download of `/same.bin` held for another app's file of 1000 of its 4000 bytes, and left inert (no state that a
/// pump would start) so the test sees the files as the take-over leaves them.
fn held_for_theirs(dir: &Path, port: u16) -> Arc<Downloads> {
    std::fs::write(dir.join("same.bin"), vec![7u8; 1000]).unwrap();
    let d = build(dir, &[]);
    let rec = DlRecord {
        id: "dl_a".into(),
        url: format!("http://127.0.0.1:{port}/same.bin"),
        name: "same.bin".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Error(DlError::Network),
        size: Some(LEN as u64),
        validator: Some("\"v1\"".into()),
        resumable: true,
        existing: Some(crate::http_dl::existing::Existing {
            kind: crate::http_dl::existing::Kind::Part,
            own: false,
            checked: false,
            size: Some(LEN as u64),
            height: None,
            duration_secs: None,
            tracks: Vec::new(),
        }),
        ..DlRecord::default()
    };
    let mut inner = d.inner.lock();
    inner.live.insert("dl_a".into(), Live::default());
    inner.records.insert("dl_a".into(), rec);
    drop(inner);
    d
}

/// Gives the held download an id of its own: a claim is one per process, and the tests beside this one hold theirs.
fn held_as(id: &str, dir: &Path, port: u16) -> Arc<Downloads> {
    let d = held_for_theirs(dir, port);
    let mut inner = d.inner.lock();
    let mut r = inner.records.remove("dl_a").unwrap();
    r.id = id.into();
    inner.records.insert(id.into(), r);
    inner.live.insert(id.into(), Live::default());
    drop(inner);
    d
}

// Two Continues for one file at once: the second is refused while the first runs, so neither deletes what the other
// still needs, and the file's bytes end in Maglev's part.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_continues_of_one_file_never_lose_it() {
    struct Overlap {
        d: Arc<Downloads>,
        opens: u32,
        second: Option<Result<(), EngineError>>,
    }
    impl crate::takeover::ProviderIo for Overlap {
        fn open(&mut self, path: &str) -> Option<File> {
            self.opens += 1;
            // The second open is the look before the delete: another Continue runs right then.
            if self.opens == 2 {
                self.second = Some(self.d.take_over_part("dl_a", &mut PathIo));
            }
            File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            std::fs::remove_file(path).is_ok()
        }
    }
    let (dir, port) = (tmp("take-two"), serve().await);
    let d = held_for_theirs(&dir, port);
    let d2 = d.clone();
    let (first, second) = tokio::task::spawn_blocking(move || {
        let mut io = Overlap { d: d2.clone(), opens: 0, second: None };
        (d2.take_over_part("dl_a", &mut io), io.second)
    })
    .await
    .unwrap();
    assert!(second.is_some_and(|r| r.is_err()), "the second Continue waits for the first");
    first.unwrap();
    assert_eq!(std::fs::read(part_path(&dir, "same.bin")).unwrap(), vec![7u8; 1000], "the bytes are in Maglev's part");
    assert!(!dir.join("same.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

// Added with Add to queue, then started with Continue while its turn is still to come. Android closing Maglev right then
// must not bring it back as one that was never started: Resume all would leave it out.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_queued_download_you_continue_is_saved_as_started() {
    let (dir, port) = (tmp("take-queued"), serve().await);
    let d = held_as("dl_queued", &dir, port);
    d.update("dl_queued", |r, _| r.queued = true);
    let d2 = d.clone();
    tokio::task::spawn_blocking(move || d2.take_over_part("dl_queued", &mut PathIo)).await.unwrap().unwrap();
    assert_eq!(d.update("dl_queued", |r, _| r.queued), Some(false));
    drop(d);
    let d = build(&dir, &["wifi_only"]);
    assert_eq!(d.update("dl_queued", |r, _| r.queued), Some(false), "the saved list says so too");
    let _ = std::fs::remove_dir_all(&dir);
}

// A Continue that couldn't be done started nothing, so the download still waits for its first start.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_queued_download_whose_continue_fails_still_waits() {
    let (dir, port) = (tmp("take-queued-fails"), serve().await);
    let d = held_as("dl_queued_fails", &dir, port);
    d.update("dl_queued_fails", |r, _| r.queued = true);
    std::fs::write(part_path(&dir, "same.bin"), b"someone's").unwrap();
    let d2 = d.clone();
    assert!(tokio::task::spawn_blocking(move || d2.take_over_part("dl_queued_fails", &mut PathIo)).await.unwrap().is_err());
    assert_eq!(d.update("dl_queued_fails", |r, _| r.queued), Some(true));
    let _ = std::fs::remove_dir_all(&dir);
}

// A part at the download's name that isn't provably Maglev's leftover copy is never deleted to make room.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_part_that_is_not_maglevs_leftover_is_left_alone() {
    let (dir, port) = (tmp("take-part"), serve().await);
    let d = held_for_theirs(&dir, port);
    std::fs::write(part_path(&dir, "same.bin"), b"someone's").unwrap();
    let d2 = d.clone();
    let r = tokio::task::spawn_blocking(move || d2.take_over_part("dl_a", &mut PathIo)).await.unwrap();
    assert!(r.is_err());
    assert_eq!(std::fs::read(part_path(&dir, "same.bin")).unwrap(), b"someone's");
    assert_eq!(std::fs::read(dir.join("same.bin")).unwrap(), vec![7u8; 1000]);
    let _ = std::fs::remove_dir_all(&dir);
}

// Android closing Maglev after a Continue saved its record and before its copy took the part's name leaves the record
// and the copy under this download's temp name. The next Continue carries on from there, and Start over clears both.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_continue_cut_short_before_its_rename_can_be_tried_again() {
    let (dir, port) = (tmp("take-cut"), serve().await);
    let leftovers = |dir: &Path| {
        let temp = crate::takeover::temp_path(&part_path(dir, "same.bin"), &crate::takeover::run_tag("dl_a"));
        std::fs::write(&temp, vec![7u8; 1000]).unwrap();
        let mut sc = Sidecar::new(&format!("http://127.0.0.1:{port}/same.bin"), "same.bin", Some(LEN as u64), Some("\"v1\"".into()));
        sc.set_single_pos(1000);
        sc.save(&sidecar_path(dir, "same.bin")).unwrap();
        temp
    };
    let d = held_for_theirs(&dir, port);
    let temp = leftovers(&dir);
    let d2 = d.clone();
    tokio::task::spawn_blocking(move || d2.take_over_part("dl_a", &mut PathIo)).await.unwrap().unwrap();
    assert_eq!(std::fs::read(part_path(&dir, "same.bin")).unwrap(), vec![7u8; 1000]);
    assert!(sidecar_path(&dir, "same.bin").exists());
    assert!(!temp.exists());
    assert!(!dir.join("same.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);

    let (dir, port2) = (tmp("take-cut-over"), port);
    let d = held_for_theirs(&dir, port2);
    let temp = leftovers(&dir);
    d.resolve_existing("dl_a", "start_over").unwrap();
    assert!(!sidecar_path(&dir, "same.bin").exists());
    assert!(!temp.exists());
    assert_eq!(std::fs::read(dir.join("same.bin")).unwrap(), vec![7u8; 1000], "the other app's file stays");
    let _ = std::fs::remove_dir_all(&dir);
}

// A Continue cut short after its copy and before the delete leaves Maglev's part and record beside the other app's
// file. Start over removes them (the original still holds those bytes) and saves under a new name.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_clears_a_leftover_copy_beside_the_original() {
    let (dir, port) = (tmp("take-left"), serve().await);
    let d = held_for_theirs(&dir, port);
    std::fs::write(part_path(&dir, "same.bin"), vec![7u8; 1000]).unwrap();
    let mut sc = Sidecar::new(&format!("http://127.0.0.1:{port}/same.bin"), "same.bin", Some(LEN as u64), Some("\"v1\"".into()));
    sc.set_single_pos(1000);
    sc.tail = publication::tail_of(&File::open(part_path(&dir, "same.bin")).unwrap(), &sc);
    sc.save(&sidecar_path(&dir, "same.bin")).unwrap();
    d.resolve_existing("dl_a", "start_over").unwrap();
    assert!(!part_path(&dir, "same.bin").exists());
    assert!(!sidecar_path(&dir, "same.bin").exists());
    assert_eq!(std::fs::read(dir.join("same.bin")).unwrap(), vec![7u8; 1000], "the other app's file stays");
    assert_ne!(rec(&d).name, "same.bin");
    let _ = std::fs::remove_dir_all(&dir);
}


// ---- a link read from another page --------------------------------------------------------------------------------

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn needs_link_keeps_its_page_when_the_new_link_is_another_file() {
    // Paste new link on a video-site download, with another video's page: the engine refuses the file, so the page the
    // download refreshes from stays its own.
    let (dir, port) = (tmp("nl-page"), serve().await);
    let d = build(&dir, &["battery"]);
    put(&d, &dir, port, State::NeedsLink);
    d.inner.lock().records.get_mut("dl_a").unwrap().page_url = Some("https://page.test/video/1".into());
    let opts = r#"{"page_url":"https://page.test/video/2","from_read":true}"#;
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), opts).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    let r = rec(&d);
    assert_eq!(r.page_url.as_deref(), Some("https://page.test/video/1"));
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn needs_link_that_never_knew_its_file_starts_the_new_link_from_the_first_byte() {
    // No size and no ETag or date were ever known, so the new link can't be compared and is taken (as it always was),
    // but the bytes on disk can't be continued either: the transfer starts at 0, so another video is never appended.
    let (dir, port) = (tmp("nl-unknown"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.size = None;
        r.validator = None;
        r.resumable = false;
    }
    // The stored bytes are all 7; this file is all 9.
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), "").await.unwrap();
    let r = wait_until(&d, |r| r.state == State::Finished).await;
    let saved = std::fs::read(final_path(&dir, &r.name)).unwrap();
    assert_eq!(saved.len(), LEN);
    assert!(saved.iter().all(|b| *b == 9), "old bytes were kept in front of the new file");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stream_never_continues_its_segments_from_another_page() {
    // Two clips of one length split into the same number of segments: the count can't tell them apart, the page can.
    let (dir, port) = (tmp("nl-stream-page"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.page_url = Some("https://page.test/video/1".into());
        r.stream = Some(StreamRec { kind: StreamKind::Hls, variant_id: "v".into(), audio_id: None, segments_done: 1, segments_total: 4, chunks: 6 });
    }
    let opts = r#"{"page_url":"https://page.test/video/2","from_read":true}"#;
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/index.m3u8"), opts).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    let r = rec(&d);
    assert_eq!(r.state, State::NeedsLink);
    assert_eq!(r.page_url.as_deref(), Some("https://page.test/video/1"));
    assert_eq!(r.stream.as_ref().map(|s| s.segments_done), Some(1));
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn needs_link_that_never_knew_its_size_refuses_a_link_from_another_video() {
    // No size and no ETag: `link_matches` can't tell the files apart, so the page does. The bytes, the link and the
    // page stay, and the download still waits for a link to its own video.
    let (dir, port) = (tmp("nl-unknown-page"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.size = None;
        r.validator = None;
        r.page_url = Some("https://page.test/video/1".into());
    }
    let opts = r#"{"page_url":"https://page.test/video/2","from_read":true}"#;
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), opts).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    let r = rec(&d);
    assert_eq!(r.state, State::NeedsLink);
    assert_eq!(r.page_url.as_deref(), Some("https://page.test/video/1"));
    assert!(r.url.ends_with("/old.bin"));
    assert_eq!(r.held, 1000);
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), 1000);
    // The same page spelled another way is the same video: the link is taken.
    let opts = r#"{"page_url":"https://www.page.test/video/1/?utm_source=share","from_read":true}"#;
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), opts).await.unwrap();
    assert!(rec(&d).url.ends_with("/lm-other.bin"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn needs_link_refuses_another_video_by_the_read_id() {
    let (dir, port) = (tmp("nl-video-id"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.size = None;
        r.validator = None;
        r.page_url = Some("https://page.test/video/1".into());
        r.video = Some(crate::http_dl::existing::VideoMark { origin: "Site:1".into(), ..Default::default() });
    }
    let opts = r#"{"page_url":"https://page.test/video/1","from_read":true,"video":{"origin":"Site:2"}}"#;
    let e = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), opts).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileChanged);
    assert!(rec(&d).url.ends_with("/old.bin"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stream_takes_its_own_page_spelled_another_way() {
    // The saved page and the pasted share link are one video: the page check lets it through to the playlist.
    let (dir, port) = (tmp("nl-stream-same-page"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.page_url = Some("https://www.youtube.com/watch?v=abc".into());
        r.stream = Some(StreamRec { kind: StreamKind::Hls, variant_id: "v".into(), audio_id: None, segments_done: 1, segments_total: 4, chunks: 6 });
    }
    let opts = r#"{"page_url":"https://youtu.be/abc?si=x","from_read":true}"#;
    let res = d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/index.m3u8"), opts).await;
    assert!(!matches!(&res, Err(e) if e.code == ErrorCode::FileChanged), "{res:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_with_no_id_takes_the_short_link_of_its_own_video() {
    // An older record names no video; the TikTok app's vm. link is its own video, which the read's id says.
    let (dir, port) = (tmp("nl-short-link"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.size = None;
        r.validator = None;
        r.page_url = Some("https://www.tiktok.com/@a/video/1".into());
    }
    let opts = r#"{"page_url":"https://vm.tiktok.com/x","from_read":true,"video":{"origin":"TikTok:1"}}"#;
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/lm-other.bin"), opts).await.unwrap();
    let r = rec(&d);
    assert!(r.url.ends_with("/lm-other.bin"));
    assert_eq!(r.video.as_ref().map(|v| v.origin.as_str()), Some("TikTok:1"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_refused_relink_keeps_the_audio_link_of_the_one_that_won() {
    // The download left `needs_link` while the second relink was being read: it is refused, and its audio link must
    // not replace the winner's, or the video would be joined with the wrong sound.
    let (dir, port) = (tmp("refused-parts"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Queued);
    let won = PartsSpec {
        video: crate::http_dl::stream::PartLink { url: format!("http://127.0.0.1:{port}/won-video.mp4"), size: Some(10) },
        audio: crate::http_dl::stream::PartLink { url: format!("http://127.0.0.1:{port}/won-audio.m4a"), size: Some(5) },
    };
    {
        let mut inner = d.inner.lock();
        inner.records.get_mut("dl_a").unwrap().stream =
            Some(StreamRec { kind: StreamKind::Parts, variant_id: "parts".into(), audio_id: None, segments_done: 0, segments_total: 0, chunks: 0 });
        inner.live.get_mut("dl_a").unwrap().two_files = Some(won.clone());
    }
    let before = rec(&d);
    let late = format!(r#"{{"parts":{{"video":{{"url":"http://127.0.0.1:{port}/late-video.mp4"}},"audio":{{"url":"http://127.0.0.1:{port}/late-audio.m4a"}}}}}}"#);
    let opts = parse_options(&late).unwrap();
    let (clean, auth) = parse_http_url(&format!("http://127.0.0.1:{port}/late-video.mp4")).unwrap();
    let e = d.refresh_stream_url("dl_a", clean, auth, opts, &|| true, (State::NeedsLink, &before.url, 0)).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    let after = rec(&d);
    assert_eq!(after.url, before.url);
    assert_eq!(after.state, before.state);
    assert_eq!(d.inner.lock().live.get("dl_a").unwrap().two_files.as_ref(), Some(&won));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_pasted_while_a_kept_link_is_probed_wins_and_the_kept_link_changes_nothing() {
    // A restart couldn't give this download its kept link (the Keystore failed for a moment). Kotlin gives it back
    // later; while that link is probed you paste a link to the same file. Yours is taken, and the kept link, checked
    // again in the step that would take it, is refused and changes nothing.
    let (dir, port) = (tmp("kept-race"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_a").unwrap();
        r.url = format!("http://127.0.0.1:{port}/slow-a.bin");
        r.paused_tag = None;
        r.keep_link = true;
        r.error = Some(not_kept_info());
    }
    assert!(lost_kept_link(&rec(&d)));
    let given = {
        let d = d.clone();
        tokio::spawn(async move {
            d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/slow-a.bin?token=kept"), r#"{"kept_link":true}"#).await
        })
    };
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/same.bin?token=pasted"), r#"{"paused":true}"#).await.unwrap();
    let e = given.await.unwrap().unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidState);
    let r = rec(&d);
    assert_ne!(r.state, State::NeedsLink);
    assert!(r.url.contains("token=pasted"), "{}", r.url);
    assert_eq!(r.held, 1000);
    assert!(!lost_kept_link(&r));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_link_is_not_sent_while_the_card_is_out() {
    // Kotlin gives the link back again and again until it is taken. A link that is good for a few requests only would be
    // used up by the time the card is in.
    let (dir, port) = (tmp("kept-card-out"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    d.update("dl_a", |r, _| {
        r.url = format!("http://127.0.0.1:{port}/kept-card-out.bin");
        r.folder = "/storage/0A1B-2C3D/Download/Maglev".into();
        r.keep_link = true;
        r.error = Some(not_kept_info());
    });
    let link = format!("http://127.0.0.1:{port}/kept-card-out.bin?token=kept");
    let asked = || RANGES.lock().unwrap().iter().filter(|(path, _)| path.starts_with("/kept-card-out.bin")).count();
    let e = d.refresh_url("dl_a", &link, r#"{"kept_link":true}"#).await.unwrap_err();
    assert_eq!((e.code, e.message), (ErrorCode::StorageUnavailable, error_message(DlError::StorageUnavailable, None)));
    assert_eq!(asked(), 0);
    assert!(lost_kept_link(&rec(&d)), "it waits on for the link");
    d.update("dl_a", |r, _| r.folder = dir.to_string_lossy().into_owned());
    d.refresh_url("dl_a", &link, r#"{"kept_link":true}"#).await.unwrap();
    assert!(asked() > 0);
    assert!(!lost_kept_link(&rec(&d)));
    let _ = std::fs::remove_dir_all(&dir);
}

fn planned(d: &Downloads, url: &str, options: &str) -> String {
    let mut opts: Value = serde_json::from_str(options).unwrap();
    opts["duplicate_plan"] = d.download_conflict(url, options).unwrap()["plan"].clone();
    assert!(opts["duplicate_plan"].is_string());
    opts.to_string()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_for_a_card_that_is_out_waits_for_the_card() {
    // Nothing can be made on the card, also not the folder for this type. That is no reason to turn the link down.
    let (dir, port) = (tmp("new-card-out"), serve().await);
    let d = build(&dir, &[]);
    let url = format!("http://127.0.0.1:{port}/new-card-out.bin");
    let opts = r#"{"duplicate_action":"check", "name":"one.mp4", "sort":true, "folder":"/storage/0A1B-2C3D/Lane"}"#;
    let id = d.add(&url, &planned(&d, &url, opts)).unwrap().id;
    for _ in 0..200 {
        if d.state_of(&id) == Some(State::Paused(PauseReason::Storage)) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    let r = d.inner.lock().records.get(&id).cloned().unwrap();
    assert_eq!(r.state, State::Paused(PauseReason::Storage));
    assert_eq!(r.paused_tag.as_deref(), Some(crate::scheduler::HEALTH_STORAGE_UNAVAILABLE), "not full, and not a refusal");
    assert!(!waits_for_access(&r), "a missing card is not a missing access");
    let sub = r.sorted_into.clone().expect("its type folder is known");
    assert_eq!(Path::new(&r.folder), Path::new("/storage/0A1B-2C3D/Lane").join(sub));
    assert!(!r.sort_fallback);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_guard_checks_filename_before_probe_and_does_not_mutate() {
    let dir = tmp("duplicate-guard");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Paused(PauseReason::User));
    let opts = r#"{"duplicate_action":"check", "name":"a.bin", "sort":false}"#;
    let error = d.add("https://example.test/fresh", &planned(&d, "https://example.test/fresh", opts)).unwrap_err();
    assert_eq!(error.code, ErrorCode::Duplicate);
    assert_eq!(error.id.as_deref(), Some("dl_a"));
    assert_eq!(rec(&d).held, 1000);
    assert_eq!(d.inner.lock().records.len(), 1);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_racing_starts_claim_one_name() {
    let dir = tmp("duplicate-race");
    let d = build(&dir, &["wifi_only"]);
    let opts = r#"{"duplicate_action":"check", "name":"one.bin", "sort":true}"#;
    let first = planned(&d, "https://example.test/a", opts);
    let second = planned(&d, "https://example.test/b", opts);
    let barrier = std::sync::Barrier::new(2);
    std::thread::scope(|s| {
        let other = s.spawn(|| { barrier.wait(); d.add("https://example.test/b", &second) });
        barrier.wait();
        let a = d.add("https://example.test/a", &first);
        let b = other.join().unwrap();
        assert_ne!(a.is_ok(), b.is_ok());
        assert_eq!(a.err().or(b.err()).unwrap().code, ErrorCode::Duplicate);
    });
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_replacement_is_bound_to_file_and_state() {
    let dir = tmp("duplicate-replace");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/fresh?signature=synthetic-query-712";
    let mut opts = json!({"name":"a.bin", "sort":false, "duplicate_action":"replace"});
    let check = |o: &Value| d.download_conflict(url, &o.to_string()).unwrap()["conflict"].clone();
    let file = dir.join("a.bin");
    std::fs::write(&file, b"first").unwrap();
    let hit = check(&opts);
    assert_eq!(hit["state"], "file");
    assert!(!hit.to_string().contains("synthetic-query-712"));
    opts["duplicate_ticket"] = hit["ticket"].clone();
    std::fs::write(&file, b"second").unwrap();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(&file).unwrap(), b"second");
    put(&d, &dir, 1, State::Finished);
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    d.update("dl_a", |r, _| r.state = State::Downloading);
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(&file).unwrap(), b"second");
    d.update("dl_a", |r, _| r.state = State::Finished);
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    assert_eq!(check(&opts)["replaceable"], false);
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(&file).unwrap(), b"second");
    assert_eq!(rec(&d).state, State::Finished);
    assert!(part_path(&dir, "a.bin").exists());
    let _ = std::fs::remove_dir_all(dir);
}

// A stopped reservation with no payload is the only replaceable fixture.
fn put_empty_reservation(d: &Arc<Downloads>, dir: &Path) {
    put(d, dir, 1, State::Paused(PauseReason::User));
    std::fs::remove_file(part_path(dir, "a.bin")).unwrap();
    d.update("dl_a", |r, _| r.held = 0);
}

#[tokio::test]
async fn duplicate_substitution_before_lookup_cannot_authorize_deletion() {
    let dir = tmp("duplicate-substitution");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Paused(PauseReason::User));
    let path = part_path(&dir, "a.bin");
    std::fs::rename(&path, dir.join("original")).unwrap();
    std::fs::write(&path, vec![9; 1000]).unwrap();
    let url = "https://example.test/fresh";
    let mut opts = json!({"name":"a.bin","sort":false,"duplicate_action":"replace"});
    let lookup = d.download_conflict(url, &opts.to_string()).unwrap();
    let hit = &lookup["conflict"];
    assert_eq!(hit["resumable"], true);
    assert_eq!(hit["replaceable"], false);
    opts["duplicate_ticket"] = hit["ticket"].clone();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(rec(&d).held, 1000);
    opts["duplicate_action"] = json!("keep");
    opts["duplicate_plan"] = lookup["plan"].clone();
    let added = d.add(url, &opts.to_string()).unwrap();
    assert_eq!(d.inner.lock().records[&added.id].requested_name.as_deref(), Some("a (1).bin"));
    assert_eq!(std::fs::read(path).unwrap(), vec![9; 1000]);
    assert_eq!(std::fs::read(dir.join("original")).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_zero_progress_cannot_refresh_into_foreign_work_files() {
    let (dir, port) = (tmp("duplicate-empty-refresh"), serve().await);
    let d = build(&dir, &[]);
    put_empty_reservation(&d, &dir);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let before = rec(&d);
    let options = r#"{"name":"a.bin","sort":false}"#;
    for path in [part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin")] {
        let clear = d.download_conflict(&url, options).unwrap();
        assert_eq!(clear["conflict"]["resumable"], true);
        std::fs::write(&path, b"somebody else's data").unwrap();
        let occupied = d.download_conflict(&url, options).unwrap();
        // Neither a stale ticket nor one issued after substitution permits automatic resume.
        for lookup in [&clear, &occupied] {
            let opts = json!({"name":"a.bin","sort":false,"duplicate_plan":lookup["plan"],
                "duplicate_ticket":lookup["conflict"]["ticket"]});
            let err = d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidState);
            assert_eq!(rec(&d).url, before.url);
            assert_eq!(rec(&d).state, before.state);
            assert_eq!(std::fs::read(&path).unwrap(), b"somebody else's data");
        }
        assert_eq!(occupied["conflict"]["resumable"], false);
        std::fs::remove_file(path).unwrap();
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_keep_skips_numbered_sidecar_and_pending_work_name() {
    let dir = tmp("duplicate-keep-sidecar");
    let d = build(&dir, &["wifi_only"]);
    put_empty_reservation(&d, &dir);
    let side = sidecar_path(&dir, "a (1).bin");
    std::fs::write(&side, b"unrelated").unwrap();
    let mut other = rec(&d);
    other.id = "dl_b".into();
    other.name = "a (2).bin.maglev-dl.json".into();
    d.inner.lock().records.insert(other.id.clone(), other);
    let url = "https://example.test/new";
    let opts = planned(&d, url, r#"{"name":"a.bin","sort":false,"duplicate_action":"keep"}"#);
    let added = d.add(url, &opts).unwrap();
    assert_eq!(d.inner.lock().records[&added.id].requested_name.as_deref(), Some("a (3).bin"));
    assert_eq!(std::fs::read(side).unwrap(), b"unrelated");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn duplicate_keep_checks_for_a_late_sidecar_through_completion() {
    let (dir, port) = (tmp("duplicate-late-keep"), serve().await);
    let d = build(&dir, &["wifi_only"]);
    std::fs::write(dir.join("a.bin"), b"original").unwrap();
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let opts = planned(&d, &url, r#"{"name":"a.bin","sort":false,"duplicate_action":"keep"}"#);
    d.add(&url, &opts).unwrap();
    assert_eq!(only(&d).requested_name.as_deref(), Some("a (1).bin"));
    let side = sidecar_path(&dir, "a (1).bin");
    std::fs::write(&side, b"late file").unwrap();
    d.set_blocked(&[]);
    let done = wait_until(&d, |r| r.state == State::Finished).await;
    assert_ne!(done.name, "a (1).bin");
    assert_eq!(std::fs::read(dir.join(done.name)).unwrap(), vec![7; LEN]);
    assert_eq!(std::fs::read(side).unwrap(), b"late file");
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), b"original");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn duplicate_keep_rechecks_after_probe_pause_and_restart() {
    let (dir, port) = (tmp("duplicate-paused-keep"), serve().await);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let d = build(&dir, &[]);
    let opts = planned(&d, &url, r#"{"name":"a.bin","sort":false,"paused":true,"duplicate_action":"keep"}"#);
    let added = d.add(&url, &opts).unwrap();
    wait_for_paused(&d).await;
    assert_eq!(only(&d).name, "a.bin");
    assert!(d.save());
    drop(d);
    let path = sidecar_path(&dir, "a.bin");
    let mut foreign = Sidecar::new("https://other.example/a.bin", "a.bin", Some(LEN as u64), None);
    foreign.set_single_pos(1000);
    foreign.save(&path).unwrap();
    let d = build(&dir, &[]);
    assert_eq!(only(&d).held, 0);
    d.resume(&added.id).unwrap();
    let done = wait_until(&d, |r| r.state == State::Finished).await;
    assert_eq!(done.name, "a (1).bin");
    assert_eq!(Sidecar::load(&path), Some(foreign));
    assert_eq!(std::fs::read(dir.join(done.name)).unwrap(), vec![7; LEN]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_keep_writer_persists_its_new_name_before_progress() {
    let dir = tmp("duplicate-keep-writer");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/queued";
    let opts = planned(&d, url, r#"{"name":"a.bin","sort":false,"duplicate_action":"keep"}"#);
    let added = d.add(url, &opts).unwrap();
    d.update(&added.id, |r, _| {
        r.name = "a.bin".into();
        r.state = State::Downloading;
        r.size = Some(LEN as u64);
    });
    let original = sidecar_path(&dir, "a.bin");
    std::fs::write(&original, b"other").unwrap();
    assert!(d.start_kept_copy(&added.id));
    let writer = only(&d);
    assert_eq!(writer.name, "a (1).bin");
    let mut own = Sidecar::new(url, &writer.name, writer.size, None);
    own.set_single_pos(1000);
    std::fs::write(part_path(&dir, &writer.name), vec![7; 1000]).unwrap();
    let (ticket, ()) = d.side_ticket(&added.id, |_| ()).unwrap();
    assert!(d.save_side(&added.id, ticket, &own, &sidecar_path(&dir, &writer.name)));
    drop(d);
    let d = build(&dir, &["wifi_only"]);
    assert_eq!(only(&d).name, writer.name);
    assert_eq!(only(&d).held, 1000);
    assert_eq!(std::fs::read(original).unwrap(), b"other");
    let _ = std::fs::remove_dir_all(dir);
}

/// A running transfer that opened its own part, at the point where a Range request was answered with the same file in full.
fn whole_resume(dir: &Path, kept: bool) -> (Arc<Downloads>, File, PathBuf, Sidecar) {
    let d = build(dir, &["wifi_only"]);
    put(&d, dir, 1234, State::Downloading);
    let part = part_path(dir, "a.bin");
    let file = OpenOptions::new().read(true).write(true).open(part).unwrap();
    file.set_len(LEN as u64).unwrap();
    let identity = publication::identity(&file).unwrap();
    d.update("dl_a", |r, live| {
        r.keep_started = kept;
        r.part_identity = Some(identity);
        r.part_created = true;
        live.task = Some(tokio::spawn(std::future::pending()));
    });
    assert!(d.save());
    let r = rec(&d);
    let path = sidecar_path(dir, &r.name);
    let mut old = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    old.set_single_pos(r.held);
    let (ticket, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    assert!(d.save_side("dl_a", ticket, &old, &path));
    let old = Sidecar::load(&path).unwrap();
    let headers = Headers { content_length: r.size, etag: r.validator.clone(), ..Headers::default() };
    let Reply::Event(ev) = judge_get(200, &headers, r.held, r.size, r.validator.as_deref(), true) else {
        panic!("expected a whole-file restart");
    };
    assert_eq!(ev, Event::Got200OnResume);
    (d, file, path, old)
}

/// The first bytes of that whole answer are here, and the transfer that asked for them starts from 0.
fn restart(d: &Arc<Downloads>, file: &File) -> Result<bool, Event> {
    let owner = d.inner.lock().live["dl_a"].task.as_ref().unwrap().id();
    d.restart_whole("dl_a", owner, file, Some(LEN as u64), LEN as u64)
}

#[tokio::test]
async fn duplicate_whole_restart_retires_progress_before_preallocation() {
    for kept in [false, true] {
        let dir = tmp("duplicate-whole-crash");
        let (d, file, path, old) = whole_resume(&dir, kept);
        // The old writer is already flushed and waiting to rename when the reset runs.
        let (ticket, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
        let reset = d.clone();
        d.in_side_gap(move || assert!(restart(&reset, &file).unwrap()));
        assert!(!d.save_side("dl_a", ticket, &old, &path));
        assert!(d.side_gap_test.lock().is_none());
        assert_eq!(Sidecar::load(&path).unwrap().resume_offset(), 0);
        assert_eq!((rec(&d).held, rec(&d).notice.as_deref()), (0, Some(WHOLE_FILE_NOTICE)));
        // The old bytes are written over in place, so until then only the record at 0 keeps them from counting.
        assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), [vec![7u8; 1000], vec![0u8; LEN - 1000]].concat());
        drop(d);
        // No pause, shutdown or first body flush intervenes.
        let d = build(&dir, &["wifi_only"]);
        assert_eq!(rec(&d).held, 0);
        assert!(matches!(d.prepare_part("dl_a"), Ok((_, 0))));
        assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![0; LEN], "the next transfer starts on an empty part");
        if kept {
            old.save(&path).unwrap();
            assert!(Downloads::owned_checkpoint(&rec(&d)).is_err());
        }
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test]
async fn duplicate_whole_restart_write_failure_preserves_prefix() {
    for fail_list in [false, true] {
        let dir = tmp("duplicate-whole-failure");
        let (d, file, side, _) = whole_resume(&dir, fail_list);
        let target = if fail_list { dir.join(STORE_FILE) } else { side };
        // A directory at the target refuses atomic replacement, even for privileged tests.
        std::fs::remove_file(&target).unwrap();
        std::fs::create_dir(&target).unwrap();
        assert!(restart(&d, &file).is_err());
        assert_eq!(read_local(&part_path(&dir, "a.bin"), 0, 1000).unwrap(), vec![7; 1000]);
        assert_eq!(file.metadata().unwrap().len(), LEN as u64);
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test]
async fn duplicate_restore_finishes_interrupted_zero_publication() {
    let dir = tmp("duplicate-zero-gap");
    let (d, file, side, old) = whole_resume(&dir, true);
    let list = dir.join(STORE_FILE);
    let before = rec(&d);
    let saved = std::fs::read(&list).unwrap();
    // Stop between the real sidecar rename and list publication, before the part is sized or written.
    std::fs::remove_file(&list).unwrap();
    std::fs::create_dir(&list).unwrap();
    assert_eq!(restart(&d, &file), Err(Event::StorageGone));
    assert!(Downloads::owned_checkpoint(&before).is_err());
    drop((d, file));
    std::fs::remove_dir(&list).unwrap();
    std::fs::write(&list, saved).unwrap();

    for _ in 0..2 {
        let d = build(&dir, &["wifi_only"]);
        let restored = rec(&d);
        assert_eq!((restored.keep_generation, restored.held), (Some(1), 0));
        assert!(own_part(&restored));
        let stored = parse_store(&std::fs::read(&list).unwrap());
        assert_eq!(stored.records[0].keep_generation, Some(1));
        assert_eq!(stored.records[0].held, 0);
        assert_eq!(read_local(&part_path(&dir, "a.bin"), 0, 1000).unwrap(), vec![7; 1000]);
    }
    let d = build(&dir, &["wifi_only"]);
    assert!(matches!(d.prepare_part("dl_a"), Ok((_, 0))));
    old.save(&side).unwrap();
    assert!(Downloads::owned_checkpoint(&rec(&d)).is_err());
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_restore_rejects_other_successor_checkpoints() {
    let dir = tmp("duplicate-zero-gap-refused");
    let (d, file, side, old) = whole_resume(&dir, true);
    let before = rec(&d);
    drop((d, file));
    for case in ["positive", "split", "foreign", "skipped", "validator", "url", "layout"] {
        let mut next = before.clone();
        Downloads::retire_checkpoint(&mut next);
        let mut sc = old.clone();
        sc.set_single_pos(0);
        match case {
            "positive" => sc.set_single_pos(1),
            "split" => sc.segments = segments::plan_split(LEN as u64, 2),
            "foreign" => next.id.push_str("_other"),
            "skipped" => Downloads::retire_checkpoint(&mut next),
            "validator" => sc.validator = None,
            "url" => sc.url = "https://other.example/a.bin".into(),
            "layout" => sc.segments[0].end -= 1,
            _ => unreachable!(),
        }
        sc.origin = Downloads::keep_stamp(&next, &sc.segments);
        sc.save(&side).unwrap();
        let d = build(&dir, &["wifi_only"]);
        let restored = rec(&d);
        assert_eq!((restored.keep_generation, restored.held), (None, 1000), "{case}");
        assert!(!own_part(&restored), "{case}");
        assert_eq!(Sidecar::load(&side), Some(sc), "{case}");
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_keep_progress_survives_pause_substitution_and_restart() {
    for split in [false, true] {
        for restart in [false, true] {
            let dir = tmp("duplicate-kept-progress");
            let url = "https://example.test/kept";
            let d = build(&dir, &["wifi_only"]);
            let opts = planned(&d, url, r#"{"name":"a.bin","sort":false,"duplicate_action":"keep"}"#);
            let id = d.add(url, &opts).unwrap().id;
            let total = if split { segments::MIN_SPLIT_BYTES } else { LEN as u64 };
            d.update(&id, |r, _| {
                r.name = "a.bin".into();
                r.state = State::Downloading;
                r.size = Some(total);
                r.validator = Some("\"v1\"".into());
                r.resumable = true;
                r.parts_ok = split;
                r.segments = if split { 2 } else { 1 };
            });
            assert!(d.start_kept_copy(&id));
            let part = part_path(&dir, "a.bin");
            let side = sidecar_path(&dir, "a.bin");
            let mut own = Sidecar::new(url, "a.bin", Some(total), Some("\"v1\"".into()));
            if split {
                own.segments = segments::plan_split(total, 2);
                own.segments[0].pos += 400;
                own.segments[1].pos += 600;
            } else {
                own.set_single_pos(1000);
            }
            std::fs::write(&part, vec![7; 1000]).unwrap();
            let file = std::fs::OpenOptions::new().write(true).open(&part).unwrap();
            file.set_len(total).unwrap();
            if split {
                write_all_at(&file, &vec![7; 600], total / 2).unwrap();
            }
            drop(file);
            let (ticket, ()) = d.side_ticket(&id, |_| ()).unwrap();
            assert!(d.save_side(&id, ticket, &own, &side));
            let own = Sidecar::load(&side).unwrap();
            d.update(&id, |r, _| r.held = 1000);
            d.pause(&id).unwrap();
            super::tests::stop_saved(&d, &id);
            assert!(d.save());
            let mut edited = own.clone();
            if split {
                edited.segments[0].pos -= 100;
                edited.segments[1].pos += 100;
                assert_eq!(edited.held(), own.held());
            } else {
                edited.set_single_pos(1100);
            }
            // A different Keep both transfer has a consistent layout of its own.
            let mut other = only(&d);
            other.id.push_str("_other");
            let mut twin = edited.clone();
            twin.origin = Downloads::keep_stamp(&other, &twin.segments);
            let mut unmarked = edited.clone();
            unmarked.origin = None;
            let mut different = own.clone();
            different.url = "https://other.example/other".into();
            let mut d = d;
            for bytes in [
                serde_json::to_vec(&twin).unwrap(),
                serde_json::to_vec(&edited).unwrap(),
                serde_json::to_vec(&unmarked).unwrap(),
                serde_json::to_vec(&different).unwrap(),
                b"other document".to_vec(),
            ] {
                std::fs::write(&side, &bytes).unwrap();
                if restart {
                    drop(d);
                    d = build(&dir, &["wifi_only"]);
                }
                assert_eq!(only(&d).held, 1000);
                assert!(Downloads::owned_checkpoint(&only(&d)).is_err());
                let row = only(&d);
                // The opening of the part refuses too, when the record is exchanged after the claim.
                assert!(matches!(d.open_download_part(&id, &part, false), Err(Event::ValidatorChanged)));
                d.resume(&id).unwrap();
                assert_eq!((only(&d).held, only(&d).name.as_str()), (0, "a (1).bin"));
                d.update(&id, |r, _| *r = row);
                assert_eq!(std::fs::read(&side).unwrap(), bytes);
                assert_eq!(std::fs::metadata(&part).unwrap().len(), total);
                assert_eq!(read_local(&part, 0, 1000).unwrap(), vec![7; 1000]);
                if split {
                    assert_eq!(read_local(&part, total / 2, 600).unwrap(), vec![7; 600]);
                }
                d.update(&id, |r, _| r.state = State::Paused(PauseReason::User));
                if restart { assert!(d.save()); }
            }
            // A synced checkpoint may be newer than the last list write.
            own.save(&side).unwrap();
            if restart { d.update(&id, |r, _| r.held = 900); }
            assert!(d.save());
            let d = if restart {
                drop(d);
                build(&dir, &["wifi_only"])
            } else { d };
            assert_eq!(only(&d).held, 1000);
            d.resume(&id).unwrap();
            d.update(&id, |r, _| r.state = State::Downloading);
            assert!(d.start_kept_copy(&id));
            match d.choose_parts(&id) {
                Parts::Split { segs, fresh: false } if split => assert_eq!(segs, own.segments),
                Parts::Single if !split => {
                    assert!(matches!(d.prepare_part(&id), Ok((_, 1000))));
                    assert_eq!(Sidecar::load(&side).unwrap().resume_offset(), 1000);
                }
                _ => panic!("lost the original resume layout"),
            }
            // A deliberate restart retains the row but retires the old receipt.
            d.update_side(&id, |r, _| Downloads::reset_partial(r));
            own.save(&side).unwrap();
            assert!(Downloads::owned_checkpoint(&only(&d)).is_err());
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn duplicate_refresh_preserves_unrelated_sidecars_despite_matching_bytes() {
    let (dir, port) = (tmp("duplicate-foreign-side"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let before = rec(&d);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let side = sidecar_path(&dir, &before.name);
    let lookup = || d.download_conflict(&url, r#"{"name":"a.bin","sort":false}"#).unwrap();
    let refresh = |hit: &Value| json!({"name":"a.bin","sort":false,
        "duplicate_plan":hit["plan"],"duplicate_ticket":hit["conflict"]["ticket"]}).to_string();
    let mut original = Sidecar::new(&before.url, &before.name, before.size, before.validator.clone());
    original.set_single_pos(before.held);
    original.save(&side).unwrap();
    let checked = lookup();
    assert_eq!(checked["conflict"]["resumable"], true);
    let mut unrelated = original.clone();
    unrelated.url = "https://other.example/a.bin".into();
    for bytes in [b"unreadable".to_vec(), serde_json::to_vec(&unrelated).unwrap()] {
        std::fs::write(&side, &bytes).unwrap();
        let occupied = lookup();
        for hit in [&checked, &occupied] {
            let err = d.refresh_url("dl_a", &url, &refresh(hit)).await.unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidState);
            assert_eq!(rec(&d).url, before.url);
            assert_eq!(std::fs::read(&side).unwrap(), bytes);
            assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
        }
        assert_eq!(occupied["conflict"]["resumable"], false);
    }
    // Poll the refresh first so it checks the original ticket before the server wait.
    original.save(&side).unwrap();
    let opts = refresh(&lookup());
    let (late, ()) = tokio::join!(
        biased;
        d.refresh_url("dl_a", &url, &opts),
        async { unrelated.save(&side).unwrap() },
    );
    assert_eq!(late.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(Sidecar::load(&side), Some(unrelated));
    assert_eq!(rec(&d).url, before.url);
    original.save(&side).unwrap();
    d.refresh_url("dl_a", &url, &refresh(&lookup())).await.unwrap();
    assert_eq!(Sidecar::load(&side).unwrap().url, url);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_empty_ticket_rechecks_both_work_paths() {
    for suffix in [".part", ".maglev-dl.json"] {
        let dir = tmp("duplicate-empty-race");
        let d = build(&dir, &["wifi_only"]);
        put_empty_reservation(&d, &dir);
        let url = "https://example.test/fresh";
        let mut opts = json!({"name":"a.bin","sort":false,"duplicate_action":"replace"});
        let check = |o: &Value| d.download_conflict(url, &o.to_string()).unwrap()["conflict"].clone();
        assert_eq!(check(&opts)["replaceable"], true);
        opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
        let path = dir.join(format!("a.bin{suffix}"));
        std::fs::write(&path, b"foreign").unwrap();
        assert_eq!(check(&opts)["replaceable"], false);
        assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
        assert_eq!(std::fs::read(path).unwrap(), b"foreign");
        assert_eq!(rec(&d).held, 0);
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_cookie_and_relink_need_a_current_decision() {
    let (dir, port) = (tmp("duplicate-relink"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    for state in [State::NeedsLink, State::Error(DlError::Network), State::Paused(PauseReason::User)] {
        d.update("dl_a", |r, _| { r.state = state; r.validator = Some("\"v1\"".into()); });
        // Reset the persisted validator along with the record for each independent state.
        let r = rec(&d);
        let mut side = Sidecar::new(&sidecar_url(&r), &r.name, r.size, r.validator.clone());
        side.set_single_pos(r.held);
        side.save(&sidecar_path(&dir, &r.name)).unwrap();
        let mut opts = json!({"name":"a.bin", "sort":false, "headers":{"Cookie":"sid=1"}});
        for path in ["duplicate-diff.bin", "duplicate-good.bin"] {
            let url = format!("http://127.0.0.1:{port}/{path}");
            let hit = d.download_conflict(&url, &opts.to_string()).unwrap()["conflict"].clone();
            opts["duplicate_plan"] = d.download_conflict(&url, &opts.to_string()).unwrap()["plan"].clone();
            opts["duplicate_ticket"] = hit["ticket"].clone();
            let before = rec(&d);
            let res = d.refresh_url("dl_a", &url, &opts.to_string()).await;
            if path == "duplicate-diff.bin" {
                assert_eq!(res.unwrap_err().code, ErrorCode::FileChanged);
                assert_eq!(rec(&d).url, before.url);
                assert_eq!(rec(&d).state, state);
            } else {
                res.unwrap();
                assert_eq!(rec(&d).state, State::Paused(PauseReason::User));
                assert_eq!(d.inner.lock().live["dl_a"].cookie.as_deref(), Some("sid=1"));
                assert_eq!(d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap_err().code, ErrorCode::InvalidState);
            }
            assert_eq!(rec(&d).held, 1000);
            assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7;1000]);
        }
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_keep_both_reserves_disk_and_pending_names_and_allows_rename() {
    let dir = tmp("duplicate-number");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Paused(PauseReason::User));
    std::fs::write(dir.join("a (1).bin"), b"mine").unwrap();
    let url = rec(&d).url;
    let mut opts = json!({"name":"a.bin", "sort":false, "duplicate_action":"keep"});
    opts["duplicate_plan"] = d.download_conflict(&url, &opts.to_string()).unwrap()["plan"].clone();
    for n in [2, 3] {
        let add = d.add(&url, &opts.to_string()).unwrap();
        assert_eq!(d.inner.lock().records[&add.id].requested_name, Some(format!("a ({n}).bin")));
    }
    opts["name"] = json!("rename.bin");
    assert_eq!(d.download_conflict(&url, &opts.to_string()).unwrap()["conflict"]["id"], "dl_a");
    assert!(d.download_conflict(&(url.clone()+"?other"), &opts.to_string()).unwrap()["conflict"].is_null());
    let other = d.add(&url, &planned(&d, &url, &opts.to_string())).unwrap();
    assert_eq!(d.inner.lock().records[&other.id].requested_name.as_deref(), Some("rename.bin"));
    assert_eq!(std::fs::read(dir.join("a (1).bin")).unwrap(), b"mine");
    assert_eq!(rec(&d).held, 1000);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_resume_rechecks_after_network_wait() {
    let (dir, port) = (tmp("duplicate-stale"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let url = format!("http://127.0.0.1:{port}/slow-duplicate.bin");
    let mut opts = json!({"name":"a.bin", "sort":false});
    let lookup = d.download_conflict(&url, &opts.to_string()).unwrap();
    opts["duplicate_plan"] = lookup["plan"].clone();
    opts["duplicate_ticket"] = lookup["conflict"]["ticket"].clone();
    let copy = d.clone();
    let check = tokio::spawn(async move { copy.refresh_url("dl_a", &url, &opts.to_string()).await });
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    d.update("dl_a", |r, _| r.state = State::Downloading);
    assert_eq!(check.await.unwrap().unwrap_err().code, ErrorCode::InvalidState);
    assert!(rec(&d).url.ends_with("/old.bin"));
    assert_eq!(rec(&d).state, State::Downloading);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_stopping_writer_and_unclaimed_part_are_protected() {
    let dir = tmp("duplicate-writer");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Paused(PauseReason::User));
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin", "sort":false, "duplicate_action":"replace"});
    let check = |o: &Value| d.download_conflict(url, &o.to_string()).unwrap()["conflict"].clone();
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    let turn = d.inner.lock().live["dl_a"].turn.clone();
    let writer = turn.lock().await;
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    drop(writer);
    d.update("dl_a", |r, _| { r.name.clear(); r.requested_name = Some("a.bin".into()); r.held = 0; });
    assert_eq!(check(&opts)["replaceable"], false);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7;1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_sorted_disk_is_protected_and_only_empty_reservations_can_be_replaced() {
    let dir = tmp("duplicate-sorted");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/fresh";
    let mut opts = json!({"name":"a.bin", "sort":true, "category":"Collection", "duplicate_action":"check"});
    let check = |o: &Value| d.download_conflict(url, &o.to_string()).unwrap()["conflict"].clone();
    let folder = dir.join("Collection");
    assert!(check(&opts).is_null());
    opts["duplicate_plan"] = d.download_conflict(url, &opts.to_string()).unwrap()["plan"].clone();
    assert!(!folder.exists());
    std::fs::create_dir(&folder).unwrap();
    let file = folder.join("a.bin");
    std::fs::write(&file, b"old").unwrap();
    assert_eq!(check(&opts)["state"], "file");
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    opts["duplicate_action"] = json!("replace");
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    opts["duplicate_staged"] = json!(true);
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(&file).unwrap(), b"old");
    opts["duplicate_staged"] = json!(false);
    assert_eq!(check(&opts)["replaceable"], false);
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(&file).unwrap(), b"old");
    opts["sort"] = json!(false);
    put_empty_reservation(&d, &dir);
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    d.add(url, &opts.to_string()).unwrap();
    assert!(!part_path(&dir, "a.bin").exists());
    assert!(!d.inner.lock().records.contains_key("dl_a"));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_provider_lookup_is_relative_and_does_not_expose_link() {
    let dir = tmp("duplicate-provider");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/secret?token=private";
    let opts = json!({"name":"../a.bin", "folder":dir, "sort":true, "category":"Collection", "duplicate_staged":true});
    let result = d.download_conflict(url, &opts.to_string()).unwrap();
    assert_eq!(result["lookup"], "Collection/a.bin");
    assert!(!result.to_string().contains("private"));
    assert!(!result.to_string().contains("secret"));
    assert!(!dir.join("Collection").exists());
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_failed_install_preserves_the_original() {
    let dir = tmp("duplicate-save-failure");
    let d = build(&dir, &["wifi_only"]);
    put_empty_reservation(&d, &dir);
    let url = "https://example.test/fresh";
    let mut opts = json!({"name":"a.bin","sort":false,"duplicate_action":"replace"});
    opts["duplicate_ticket"] = d.download_conflict(url, &opts.to_string()).unwrap()["conflict"]["ticket"].clone();
    std::fs::create_dir(dir.join(STORE_FILE)).unwrap();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::InvalidState);
    assert!(!part_path(&dir, "a.bin").exists());
    assert_eq!(rec(&d).held, 0);
    assert_eq!(d.inner.lock().records.len(), 1);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_resume_rejects_a_new_destination_owner() {
    let (dir, port) = (tmp("duplicate-owner"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let url = format!("http://127.0.0.1:{port}/slow-claim.bin");
    d.update("dl_a", |r, _| r.url = url.clone());
    let mut opts = json!({"name":"proposed.bin","sort":false});
    let lookup = d.download_conflict(&url, &opts.to_string()).unwrap();
    opts["duplicate_plan"] = lookup["plan"].clone();
    opts["duplicate_ticket"] = lookup["conflict"]["ticket"].clone();
    let copy = d.clone();
    let check = tokio::spawn(async move { copy.refresh_url("dl_a", &url, &opts.to_string()).await });
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let mut other = rec(&d);
    other.id = "dl_b".into();
    other.url = "https://example.test/other".into();
    other.name = "proposed.bin".into();
    d.inner.lock().records.insert(other.id.clone(), other);
    assert_eq!(check.await.unwrap().unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(rec(&d).held, 1000);
    assert_eq!(rec(&d).state, State::Paused(PauseReason::User));
    let _ = std::fs::remove_dir_all(dir);
}

// Interrupt this thread only, immediately after publishing the new list and before add's usual save.
thread_local! {
    pub(super) static INTERRUPT_REPLACE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[tokio::test]
async fn duplicate_restart_after_install_restores_the_replacement() {
    let dir = tmp("duplicate-interruption");
    let d = build(&dir, &["wifi_only"]);
    put_empty_reservation(&d, &dir);
    assert!(d.save());
    let url = "https://example.test/fresh";
    let mut opts = json!({"name":"a.bin","sort":false,"duplicate_action":"replace"});
    opts["duplicate_ticket"] = d.download_conflict(url, &opts.to_string()).unwrap()["conflict"]["ticket"].clone();
    INTERRUPT_REPLACE.set(true);
    let stopped = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| d.add(url, &opts.to_string())));
    assert!(stopped.is_err() && !INTERRUPT_REPLACE.get());
    assert!(!part_path(&dir, "a.bin").exists());
    drop(d);
    let restored = build(&dir, &["wifi_only"]);
    let inner = restored.inner.lock();
    assert_eq!(inner.records.len(), 1);
    let new = inner.records.values().next().unwrap();
    assert_ne!(new.id, "dl_a");
    assert_eq!(new.url, url);
    assert_eq!(new.requested_name.as_deref(), Some("a.bin"));
    drop(inner);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_preflight_rejects_known_size_change_without_bytes_or_validator() {
    let (dir, port) = (tmp("duplicate-empty"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::NeedsLink);
    // Keep the reservation clear so this test reaches the remote size check.
    std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
    d.update("dl_a", |r, _| { r.held = 0; r.validator = None; });
    let before = rec(&d);
    let url = format!("http://127.0.0.1:{port}/other.bin");
    let mut opts = json!({"name":"a.bin","sort":false});
    let lookup = d.download_conflict(&url, &opts.to_string()).unwrap();
    opts["duplicate_plan"] = lookup["plan"].clone();
    opts["duplicate_ticket"] = lookup["conflict"]["ticket"].clone();
    let err = d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::FileChanged);
    let after = rec(&d);
    assert_eq!((after.url, after.size, after.state), (before.url, before.size, before.state));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_preflight_checks_parent_and_reserves_actual_fallback() {
    let dir = tmp("duplicate-fallback");
    let d = build(&dir, &["wifi_only"]);
    std::fs::write(dir.join("Collection"), b"blocking file").unwrap();
    let original = dir.join("a.bin");
    std::fs::write(&original, b"original").unwrap();
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin","sort":true,"category":"Collection","duplicate_action":"check"});
    opts["duplicate_plan"] = d.download_conflict(url, &opts.to_string()).unwrap()["plan"].clone();
    let hit = d.download_conflict(url, &opts.to_string()).unwrap()["conflict"].clone();
    assert_eq!(hit["state"], "file");
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    opts["duplicate_action"] = json!("keep");
    let added = d.add(url, &opts.to_string()).unwrap();
    let r = d.inner.lock().records[&added.id].clone();
    assert_eq!(r.requested_name.as_deref(), Some("a (1).bin"));
    assert!(r.sort_fallback && !r.sort_pending);
    assert_eq!(PathBuf::from(&r.folder), dir);
    assert_eq!(std::fs::read(original).unwrap(), b"original");
    // The obstruction disappears while the new record is waiting. Its reservation stays put.
    std::fs::remove_file(dir.join("Collection")).unwrap();
    opts["duplicate_action"] = json!("replace");
    opts["duplicate_ticket"] = hit["ticket"].clone();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), b"original");
    let flat = r#"{"name":"a (1).bin","sort":false,"duplicate_action":"check"}"#;
    assert_eq!(d.add("https://example.test/third", &planned(&d, "https://example.test/third", flat)).unwrap_err().code, ErrorCode::Duplicate);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_preflight_freezes_the_sorted_reservation_before_transfer() {
    let dir = tmp("duplicate-freeze");
    let d = build(&dir, &["wifi_only"]);
    let opts = r#"{"name":"a.bin","sort":true,"category":"Collection","duplicate_action":"check"}"#;
    let added = d.add("https://example.test/new", &planned(&d, "https://example.test/new", opts)).unwrap();
    let r = d.inner.lock().records[&added.id].clone();
    assert!(!r.sort_pending && !r.sort_fallback);
    assert_eq!(PathBuf::from(&r.folder), dir.join("Collection"));
    assert_eq!(r.sorted_into.as_deref(), Some("Collection"));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_plan_rechecks_clear_and_keep_when_the_type_folder_changes() {
    let dir = tmp("duplicate-plan");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin","sort":true,"category":"Collection","duplicate_action":"check"});
    let poll = d.download_conflict(url, &opts.to_string()).unwrap();
    assert!(poll["conflict"].is_null());
    opts["duplicate_plan"] = poll["plan"].clone();
    std::fs::write(dir.join("Collection"), b"blocked").unwrap();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    std::fs::write(dir.join("a.bin"), b"old").unwrap();
    let poll = d.download_conflict(url, &opts.to_string()).unwrap();
    assert_eq!(poll["conflict"]["state"], "file");
    opts["duplicate_action"] = json!("keep");
    opts["duplicate_plan"] = poll["plan"].clone();
    std::fs::remove_file(dir.join("Collection")).unwrap();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert!(d.inner.lock().records.is_empty());
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), b"old");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_plan_requires_the_same_picked_tree_even_with_shared_staging() {
    let dir = tmp("duplicate-tree");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin","duplicate_action":"check","duplicate_staged":true,"duplicate_tree":"tree-one"});
    let poll = d.download_conflict(url, &opts.to_string()).unwrap();
    assert!(!poll.to_string().contains("tree-one"));
    opts["duplicate_plan"] = poll["plan"].clone();
    opts["duplicate_tree"] = json!("tree-two");
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    opts["duplicate_plan"] = Value::Null;
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert!(d.inner.lock().records.is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_plan_staged_fallback_copies_to_the_checked_parent() {
    let dir = tmp("duplicate-copy");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/new";
    std::fs::write(dir.join("Collection"), b"blocked").unwrap();
    let opts = json!({"name":"a.bin","sort":true,"category":"Collection","duplicate_action":"check",
        "folder":dir,"duplicate_staged":true,"duplicate_tree":"picked"}).to_string();
    assert_eq!(d.download_conflict(url, &opts).unwrap()["lookup"], "a.bin");
    let added = d.add(url, &planned(&d, url, &opts)).unwrap();
    let r = d.inner.lock().records[&added.id].clone();
    assert!(r.sort_fallback);
    assert_eq!(r.sorted_into, None, "SAF copy must use the checked parent");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_tree_queued_add_keeps_its_destination_after_restart() {
    let dir = tmp("duplicate-tree-restart");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/a.bin";
    let opts = json!({"name":"a.bin","paused":true,"duplicate_action":"check",
        "duplicate_staged":true,"duplicate_tree":"tree-a","sort":false}).to_string();
    let added = d.add(url, &planned(&d, url, &opts)).unwrap();
    assert!(d.save());
    drop(d);
    let restored = build(&dir, &["wifi_only"]);
    assert_eq!(restored.snapshots()[0]["delivery_tree"], "tree-a");
    restored.update(&added.id, |r, _| { r.state = State::Finished; });
    assert_eq!(restored.snapshots()[0]["delivery_tree"], "tree-a");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_tree_refresh_requires_the_original_plan_and_preserves_bytes() {
    let (dir, port) = (tmp("duplicate-tree-refresh"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    let url = format!("http://127.0.0.1:{port}/duplicate-good.bin");
    let mut opts = json!({"name":"a.bin","sort":false,"duplicate_staged":true,"duplicate_tree":"tree-a",
        "headers":{"Cookie":"sid=1"}});
    let read = d.download_conflict(&url, &opts.to_string()).unwrap();
    opts["duplicate_ticket"] = read["conflict"]["ticket"].clone();
    let original = rec(&d).url;
    opts["duplicate_tree"] = json!("tree-b");
    let other = d.download_conflict(&url, &opts.to_string()).unwrap();
    for (tree, plan) in [
        ("tree-b", read["plan"].clone()),
        ("tree-b", other["plan"].clone()), // An old ticket cannot be paired with a new plan either.
        ("tree-a", Value::Null),
    ] {
        opts["duplicate_tree"] = json!(tree);
        opts["duplicate_plan"] = plan;
        assert_eq!(d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(rec(&d).url, original);
        assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    }
    opts["duplicate_plan"] = read["plan"].clone();
    d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap();
    assert_eq!(d.snapshots()[0]["delivery_tree"], "tree-a");
    opts["duplicate_tree"] = json!("tree-b");
    let other = d.download_conflict(&url, &opts.to_string()).unwrap();
    assert_eq!(other["conflict"]["resumable"], false);
    opts["duplicate_plan"] = other["plan"].clone();
    opts["duplicate_ticket"] = other["conflict"]["ticket"].clone();
    assert_eq!(d.refresh_url("dl_a", &url, &opts.to_string()).await.unwrap_err().code, ErrorCode::InvalidState);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_tree_foreign_name_checks_provider_before_any_fallback() {
    let dir = tmp("duplicate-other-tree");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Finished);
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
    let old = rec(&d).url;
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin","folder":dir,"sort":false,"paused":true,
        "duplicate_action":"check","duplicate_staged":true,"duplicate_tree":"tree-b"});
    let check = |url: &str| d.download_conflict(url, &opts.to_string()).unwrap();
    for staged in [false, true] {
        if staged { std::fs::write(dir.join("a.bin"), b"still copying").unwrap(); }
        let other = check(url);
        assert_eq!(other["lookup"], "a.bin");
        assert_eq!(other["conflict"]["state"], "staging");
        assert_eq!(other["conflict"]["replaceable"], false);
        assert_eq!(other["conflict"]["resumable"], false);
        let link = check(&old);
        assert_eq!(link["lookup"], "a.bin");
        assert_eq!(link["conflict"]["id"], "dl_a");
        assert_eq!(link["conflict"]["state"], "finished");
        assert_eq!(d.add(url, &planned(&d, url, &opts.to_string())).unwrap_err().code, ErrorCode::Duplicate);
    }
    opts["duplicate_action"] = json!("keep");
    let kept = d.add(url, &planned(&d, url, &opts.to_string())).unwrap();
    assert_eq!(d.inner.lock().records[&kept.id].requested_name.as_deref(), Some("a (1).bin"));
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), b"still copying");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_tree_same_name_rows_follow_the_selected_tree() {
    let dir = tmp("duplicate-tree-pair");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Finished);
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
    let mut b = rec(&d);
    let url = b.url.clone();
    b.id = "dl_b".into();
    b.url = "https://example.test/b".into();
    b.delivery_tree = Some("tree-b".into());
    d.inner.lock().records.insert(b.id.clone(), b);
    for (tree, id) in [("tree-a", "dl_a"), ("tree-b", "dl_b")] {
        let opts = json!({"name":"a.bin","folder":dir,"sort":false,"duplicate_staged":true,"duplicate_tree":tree});
        let hit = d.download_conflict(&url, &opts.to_string()).unwrap();
        assert_eq!(hit["conflict"]["id"], id);
        assert_eq!(hit["conflict"]["replaceable"], false);
        assert!(hit.get("lookup").is_none());
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_tree_foreign_reservation_cannot_mask_a_numbered_exact_link() {
    let dir = tmp("duplicate-numbered-link");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
    let url = "https://example.test/b";
    let mut b = rec(&d);
    b.id = "dl_b".into();
    b.name = "a (1).bin".into();
    b.url = url.into();
    b.delivery_tree = Some("tree-b".into());
    b.added_at += 1;
    std::fs::write(part_path(&dir, &b.name), vec![8u8; 1000]).unwrap();
    d.inner.lock().records.insert(b.id.clone(), b);
    let mut opts = json!({"name":"a.bin","folder":dir,"sort":false,"duplicate_staged":true,"duplicate_tree":"tree-b"});
    for shared_url in [false, true] {
        if shared_url {
            d.update("dl_a", |r, _| r.url = url.into());
        }
        let hit = d.download_conflict(url, &opts.to_string()).unwrap();
        assert_eq!(hit["lookup"], "a.bin");
        assert_eq!(hit["conflict"]["id"], "dl_b");
        assert_eq!(hit["conflict"]["resumable"], true);
        assert_eq!(hit["conflict"]["replaceable"], false);
        opts["duplicate_ticket"] = hit["conflict"]["ticket"].clone();
        opts["duplicate_plan"] = hit["plan"].clone();
        let decision = parse_options(&opts.to_string()).unwrap();
        let inner = d.inner.lock();
        assert!(d.current_decision(&inner, "dl_b", url, &dir, &decision));
        assert!(!d.current_decision(&inner, "dl_a", url, &dir, &decision));
        assert_eq!(d.claim(&inner, url, &dir, &decision, "keep").unwrap(), "a (2).bin");
    }
    let decision = parse_options(&opts.to_string()).unwrap();
    d.update("dl_a", |r, _| r.delivery_tree = Some("tree-b".into()));
    assert!(!d.current_decision(&d.inner.lock(), "dl_b", url, &dir, &decision));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn duplicate_tree_signed_link_after_restart_still_requires_matching_bytes() {
    let port = serve().await;
    for fill in [9u8, 7] {
        let dir = tmp("duplicate-signed-restart");
        let d = build(&dir, &[]);
        put(&d, &dir, port, State::Paused(PauseReason::User));
        d.update("dl_a", |r, _| r.delivery_tree = Some("tree-a".into()));
        let mut b = rec(&d);
        b.id = "dl_b".into();
        b.name = "a (1).bin".into();
        b.url = format!("http://127.0.0.1:{port}/signed.bin?token=old");
        b.needs_login = true;
        b.delivery_tree = Some("tree-b".into());
        let part = part_path(&dir, &b.name);
        std::fs::write(&part, vec![fill; 1000]).unwrap();
        d.inner.lock().records.insert(b.id.clone(), b);
        assert!(d.save());
        drop(d);

        let d = build(&dir, &[]);
        let url = format!("http://127.0.0.1:{port}/signed.bin?token=new");
        let restored = || d.inner.lock().records["dl_b"].clone();
        assert_eq!(restored().state, State::NeedsLink);
        assert_eq!(restored().url, safe_url(&url));
        let mut opts = json!({"name":"a.bin","folder":dir,"sort":false,"duplicate_staged":true,"duplicate_tree":"tree-b"});
        let unrelated = url.replace("signed.bin", "different.bin");
        let other = d.download_conflict(&unrelated, &opts.to_string()).unwrap();
        assert_eq!(other["conflict"]["state"], "staging");
        let hit = d.download_conflict(&url, &opts.to_string()).unwrap();
        assert_eq!(hit["lookup"], "a.bin");
        assert_eq!(hit["conflict"]["id"], "dl_b");
        assert_eq!(hit["conflict"]["resumable"], true);
        assert_eq!(hit["conflict"]["replaceable"], false);
        opts["duplicate_plan"] = hit["plan"].clone();
        opts["duplicate_ticket"] = hit["conflict"]["ticket"].clone();
        let result = d.refresh_url("dl_b", &url, &opts.to_string()).await;
        if fill == 7 {
            result.unwrap();
            assert_eq!(restored().url, url);
        } else {
            assert_eq!(result.unwrap_err().code, ErrorCode::FileChanged);
            assert_eq!(restored().state, State::NeedsLink);
            assert_eq!(restored().url, safe_url(&url));
        }
        assert_eq!(std::fs::read(&part).unwrap(), vec![fill; 1000]);
        assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test]
async fn duplicate_offline_queue_never_probes_even_if_the_hold_clears_before_add() {
    let dir = tmp("duplicate-offline-queue");
    let d = build(&dir, &["wifi_only"]);
    let url = "https://example.test/offline.bin";
    let opts = planned(&d, url, r#"{"name":"offline.bin","sort":false,"paused":true,"duplicate_action":"check"}"#);
    d.blocked.lock().clear();
    let added = d.add(url, &opts).unwrap();
    {
        let inner = d.inner.lock();
        assert_eq!(inner.records[&added.id].state, State::Paused(PauseReason::User));
        assert!(inner.live[&added.id].task.is_none());
    }
    assert_eq!(d.add(url, &opts).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(d.inner.lock().records.len(), 1);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_queued_link_shows_the_size_the_app_saw_until_the_server_answers() {
    let (dir, port) = (tmp("seen-size"), serve().await);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let d = build(&dir, &[]);
    let opts = planned(&d, &url, r#"{"name":"seen.bin","sort":false,"paused":true,"queued":true,"duplicate_action":"check","seen_size":524288}"#);
    let id = d.add(&url, &opts).unwrap().id;
    assert_eq!(d.snapshots()[0]["size"], 524288);
    {
        // To every decision the size is still unknown, as for a link added without one.
        let inner = d.inner.lock();
        let row = &inner.records[&id];
        assert_eq!((row.size, row.resumable, row.held), (None, false, 0));
        assert_eq!(inner.write_budget(row), (None, 0));
    }
    drop(d);

    // It is there after a restart too, and the file the server really has takes its place.
    let d = build(&dir, &[]);
    assert_eq!(only(&d).state, State::Paused(PauseReason::User));
    assert_eq!(d.snapshots()[0]["size"], 524288);
    d.resume(&id).unwrap();
    let r = wait_until(&d, |r| r.state == State::Finished).await;
    assert_eq!((r.size, r.seen_size, r.held), (Some(LEN as u64), None, LEN as u64));
    assert_eq!(d.snapshots()[0]["size"], LEN);
    assert_eq!(std::fs::metadata(final_path(&dir, &r.name)).unwrap().len(), LEN as u64);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_size_the_app_saw_goes_with_an_answer_that_has_none_a_refusal_or_a_new_link() {
    let (dir, port) = (tmp("seen-size-gone"), serve().await);
    let d = build(&dir, &[]);
    let url = format!("http://127.0.0.1:{port}/same.bin");
    let opts = planned(&d, &url, r#"{"name":"seen.bin","sort":false,"paused":true,"duplicate_action":"check","seen_size":524288}"#);
    let id = d.add(&url, &opts).unwrap().id;
    let info = ProbeInfo { size: None, validator: None, resumable: false, probe_was_206: false };
    let reply = ProbeReply { info, ranges_ok: false, name: "seen.bin".into(), final_url: url.clone(), target: target_key(&url), content_type: None, date_strong: false };
    assert_eq!(d.update(&id, |r, live| Downloads::before_new_facts(r, live, &reply)), Some(true));
    assert_eq!(d.snapshots()[0]["size"], Value::Null);

    // No network says nothing about the file. A refusal is an answer.
    for (status, left) in [(None, Some(524288)), (Some(404), None)] {
        d.update(&id, |r, _| {
            r.state = State::Resolving;
            r.seen_size = Some(524288);
            r.status = status;
        });
        d.dispatch(&id, if status.is_some() { Event::ProbeStatus } else { Event::NetErr });
        assert!(matches!(only(&d).state, State::Error(_)));
        assert_eq!(only(&d).seen_size, left, "{status:?}");
    }

    // The size belonged to the old link, and a file of another size is no reason to turn the new one down.
    d.update(&id, |r, _| {
        r.state = State::Paused(PauseReason::User);
        r.seen_size = Some(524288);
    });
    d.refresh_url(&id, &format!("http://127.0.0.1:{port}/other.bin"), "").await.unwrap();
    let r = only(&d);
    assert_eq!((r.size, r.seen_size), (Some((LEN + 7) as u64), None));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn a_size_that_cannot_be_one_is_ignored_and_the_link_is_still_added() {
    let dir = tmp("seen-size-bad");
    let d = build(&dir, &["wifi_only"]);
    for (i, bad) in [json!(-1), json!(0), json!(1.5), json!("12"), json!(null), json!(u64::MAX)].into_iter().enumerate() {
        let opts = json!({"name": format!("{i}.bin"), "sort": false, "paused": true, "seen_size": bad});
        let id = d.add(&format!("https://example.test/{i}.bin"), &opts.to_string()).unwrap().id;
        assert_eq!(d.inner.lock().records[&id].seen_size, None, "{opts}");
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_replacement_must_not_unlink_another_downloads_final_name() {
    let dir = tmp("duplicate-other-final");
    let d = build(&dir, &["wifi_only"]);
    put_empty_reservation(&d, &dir);
    let url = "https://example.test/new";
    let mut opts = json!({"name":"a.bin", "sort":false, "duplicate_action":"replace"});
    let check = |o: &Value| d.download_conflict(url, &o.to_string()).unwrap()["conflict"].clone();
    assert_eq!(check(&opts)["replaceable"], true);
    opts["duplicate_ticket"] = check(&opts)["ticket"].clone();
    let mut other = rec(&d);
    other.id = "dl_b".into();
    other.name = "a.bin.part".into();
    other.state = State::Finished;
    d.inner.lock().records.insert(other.id.clone(), other);
    assert_eq!(check(&opts)["replaceable"], false);
    std::fs::write(part_path(&dir, "a.bin"), vec![7; 1000]).unwrap();
    assert_eq!(d.add(url, &opts.to_string()).unwrap_err().code, ErrorCode::Duplicate);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    assert_eq!(d.inner.lock().records.len(), 2);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_start_over_preserves_substituted_paths_and_retires_identity() {
    let dir = tmp("duplicate-start-over-substitution");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Paused(PauseReason::User));
    let part = part_path(&dir, "a.bin");
    let side = sidecar_path(&dir, "a.bin");
    let file = File::open(&part).unwrap();
    let identity = publication::identity(&file).unwrap();
    drop(file);
    d.update("dl_a", |r, _| r.part_identity = Some(identity));
    std::fs::rename(&part, dir.join("old-owned")).unwrap();
    std::fs::write(&part, b"foreign part").unwrap();
    let r = rec(&d);
    let mut foreign_side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    foreign_side.set_single_pos(r.held);
    foreign_side.save(&side).unwrap();
    let foreign_checkpoint = std::fs::read(&side).unwrap();
    d.resume("dl_a").unwrap();
    assert_eq!(rec(&d).name, "a (1).bin");
    d.update("dl_a", |row, _| *row = r);
    d.update_side("dl_a", |r, _| Downloads::reset_partial(r));
    let reset = rec(&d);
    assert!(reset.keep_pending && !reset.keep_started && reset.part_identity.is_none());
    assert_eq!(reset.held, 0);
    assert_eq!(reset.name, "a.bin");
    assert!(d.save());
    drop(d);
    let d = build(&dir, &["wifi_only"]);
    let mut restored = rec(&d);
    assert!(restored.keep_pending && restored.part_identity.is_none());
    restored.name = "a.bin".into();
    d.update("dl_a", |r, _| { r.name = restored.name; r.state = State::Downloading; });
    assert!(d.start_kept_copy("dl_a"));
    assert_ne!(rec(&d).name, "a.bin");
    let file = d.open_download_part("dl_a", &part_path(&dir, &rec(&d).name), true).unwrap();
    assert_eq!(file.metadata().unwrap().len(), 0);
    drop(file);
    assert_eq!(std::fs::read(part).unwrap(), b"foreign part");
    assert_eq!(std::fs::read(side).unwrap(), foreign_checkpoint);
    assert_eq!(std::fs::read(dir.join("old-owned")).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn duplicate_legacy_resume_migrates_valid_checkpoint() {
    let dir = tmp("duplicate-legacy-migration");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Paused(PauseReason::User));
    let r = rec(&d);
    let part = part_path(&dir, "a.bin");
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(r.held);
    side.save(&sidecar_path(&dir, &r.name)).unwrap();
    assert!(d.resume("dl_a").is_ok());
    let file = d.open_download_part("dl_a", &part, false).unwrap();
    assert_eq!(rec(&d).part_identity, Some(publication::identity(&file).unwrap()));
    assert_eq!(std::fs::read(part).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn video_continue_migrates_checkpoint_with_changed_media_url() {
    let dir = tmp("video-checkpoint-migration");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Downloading);
    d.update("dl_a", |r, _| {
        r.video = Some(crate::http_dl::existing::VideoMark {
            origin: "youtube:clip".into(), key: "1080".into(), ..Default::default()
        });
        r.kept_existing = true;
        r.final_url = Some("https://new.example/media/new.bin".into());
    });
    let r = rec(&d);
    let mut side = Sidecar::new("https://old.example/old/file.bin", &r.name, r.size, r.validator.clone())
        .with_origin(sidecar_origin(&r));
    side.set_single_pos(r.held);
    side.save(&sidecar_path(&dir, &r.name)).unwrap();
    let part = publication::read_regular(&part_path(&dir, &r.name)).unwrap();
    let mut unverified = r.clone();
    unverified.kept_existing = false;
    assert!(!publication::legacy_identity(&unverified, &part, false));
    unverified.kept_existing = true;
    unverified.video.as_mut().unwrap().origin = "youtube:other".into();
    assert!(!publication::legacy_identity(&unverified, &part, false));
    let file = d.open_download_part("dl_a", &part_path(&dir, &r.name), false).unwrap();
    assert_eq!(rec(&d).part_identity, Some(publication::identity(&file).unwrap()));
    assert_eq!(std::fs::read(part_path(&dir, &r.name)).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn nonresumable_legacy_part_restarts_beside_unidentified_bytes() {
    let dir = tmp("nonresumable-legacy");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Downloading);
    d.update("dl_a", |r, _| { r.resumable = false; r.validator = None; });
    assert_eq!(d.claim_part("dl_a"), Ok(false));
    let (file, held) = d.prepare_part("dl_a").unwrap();
    assert_eq!(held, 0);
    assert_ne!(rec(&d).name, "a.bin");
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    drop(file);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn legacy_start_over_preserves_substitution_with_matching_checkpoint() {
    let dir = tmp("legacy-substitution");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Paused(PauseReason::User));
    let r = rec(&d);
    let part = part_path(&dir, &r.name);
    std::fs::write(&part, vec![9; 1000]).unwrap();
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(r.held);
    side.save(&sidecar_path(&dir, &r.name)).unwrap();
    let checkpoint = std::fs::read(sidecar_path(&dir, &r.name)).unwrap();
    d.update_side("dl_a", |r, _| Downloads::reset_partial(r));
    assert_eq!(std::fs::read(part).unwrap(), vec![9; 1000]);
    assert_eq!(std::fs::read(sidecar_path(&dir, &r.name)).unwrap(), checkpoint);
    assert!(rec(&d).keep_pending);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn migrated_legacy_identity_does_not_authorize_deletion() {
    let dir = tmp("legacy-migrated-reset");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Downloading);
    let r = rec(&d);
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(r.held);
    side.save(&sidecar_path(&dir, &r.name)).unwrap();
    drop(d.open_download_part("dl_a", &part_path(&dir, &r.name), false).unwrap());
    assert!(rec(&d).part_identity.is_some());
    assert!(!rec(&d).part_created);
    d.update_side("dl_a", |r, _| Downloads::reset_partial(r));
    assert_eq!(std::fs::read(part_path(&dir, &r.name)).unwrap(), vec![7; 1000]);
    assert!(sidecar_path(&dir, &r.name).is_file());
    assert!(rec(&d).keep_pending);
    let _ = std::fs::remove_dir_all(dir);
}

/// What a remounted card or a restarted phone does to the identity saved for a part file.
fn renumber(d: &Arc<Downloads>, dir: &Path) {
    let (dev, ino) = publication::identity(&File::open(part_path(dir, "a.bin")).unwrap()).unwrap();
    d.update("dl_a", |r, _| {
        r.part_identity = Some((dev + 1, ino + 1));
        r.part_created = true;
    });
}

fn checkpoint(d: &Arc<Downloads>, dir: &Path) {
    let r = rec(d);
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(r.held);
    side.tail = File::open(part_path(dir, &r.name)).ok().and_then(|f| publication::tail_of(&f, &side));
    side.save(&sidecar_path(dir, &r.name)).unwrap();
}

#[tokio::test]
async fn a_paused_download_resumes_after_its_file_identity_changed() {
    let dir = tmp("identity-resume");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Paused(PauseReason::User));
    checkpoint(&d, &dir);
    renumber(&d, &dir);
    d.resume("dl_a").unwrap();
    d.update("dl_a", |r, _| r.state = State::Downloading);
    let (file, held) = d.prepare_part("dl_a").unwrap();
    assert_eq!(held, 1000, "it goes on from the saved position");
    let r = rec(&d);
    assert_eq!(r.part_identity, Some(publication::identity(&file).unwrap()));
    assert!(!r.part_created, "the right to delete it is gone");
    drop(file);
    d.update_side("dl_a", |r, _| Downloads::reset_partial(r));
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap()[..1000], vec![7; 1000][..]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn a_part_that_no_longer_fits_its_record_stays_and_the_download_takes_another_name() {
    let dir = tmp("identity-refuse");
    // Shorter than the record says, other bytes, then a record of another version of the file.
    for (bytes, etag) in [(vec![7; 999], "\"v1\""), (vec![8; 1000], "\"v1\""), (vec![7; 1000], "\"v2\"")] {
        let d = build(&dir, &["wifi_only"]);
        put(&d, &dir, 1234, State::Paused(PauseReason::User));
        checkpoint(&d, &dir);
        renumber(&d, &dir);
        std::fs::write(part_path(&dir, "a.bin"), &bytes).unwrap();
        d.update("dl_a", |r, _| r.validator = Some(etag.into()));
        d.resume("dl_a").unwrap();
        assert_eq!((rec(&d).held, rec(&d).name.as_str()), (0, "a (1).bin"), "{etag}");
        assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), bytes, "{etag}");
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_resumed_download_finishes_on_storage_without_links_or_rename_flags() {
    let (dir, port) = (tmp("refusing-storage"), serve().await);
    let _limits = crate::moves::refusing::storage(&dir, libc::EINVAL, libc::EPERM);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/same.bin"));
    checkpoint(&d, &dir);
    renumber(&d, &dir);
    d.resume("dl_a").unwrap();
    for _ in 0..200 {
        if matches!(rec(&d).state, State::Finished | State::Error(_)) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    assert_eq!(rec(&d).state, State::Finished, "{:?}", rec(&d).error);
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![7; LEN]);
    assert!(!part_path(&dir, "a.bin").exists());
    let _ = std::fs::remove_dir_all(dir);
}

async fn ended(d: &Arc<Downloads>) -> DlRecord {
    for _ in 0..200 {
        if matches!(rec(d).state, State::Finished | State::Error(_)) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    rec(d)
}

#[tokio::test]
async fn a_resume_with_the_card_out_says_so_and_keeps_the_download() {
    let dir = tmp("identity-card-out");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Paused(PauseReason::User));
    checkpoint(&d, &dir);
    renumber(&d, &dir);
    d.update("dl_a", |r, _| r.folder = "/storage/0A1B-2C3D/Download/Maglev".into());
    for kept in [false, true] {
        d.update("dl_a", |r, _| r.keep_started = kept);
        let e = d.resume("dl_a").unwrap_err();
        assert_eq!(e.code.as_str(), "STORAGE_UNAVAILABLE");
        assert_eq!(e.message, error_message(DlError::StorageUnavailable, None));
        assert_eq!(rec(&d).state, State::Paused(PauseReason::User), "Resume works once the card is back");
        assert_eq!(rec(&d).held, 1000);
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_download_that_cannot_resume_starts_again_after_its_identity_changed() {
    let (dir, port) = (tmp("identity-no-ranges"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| { r.url = format!("http://127.0.0.1:{port}/stuck.bin"); r.resumable = false; });
    renumber(&d, &dir);
    d.resume("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!(r.state, State::Finished, "{:?}", r.error);
    assert_eq!(std::fs::read(dir.join(&r.name)).unwrap(), vec![7; LEN]);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000], "nothing proves the old bytes are ours");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_download_whose_part_was_deleted_starts_again() {
    let (dir, port) = (tmp("identity-part-gone"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/same.bin"));
    checkpoint(&d, &dir);
    renumber(&d, &dir);
    std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
    d.resume("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!(r.state, State::Finished, "{:?}", r.error);
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![7; LEN]);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_paused_download_without_its_saved_record_starts_again_beside_the_old_part() {
    let (dir, port) = (tmp("identity-no-record"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/same.bin"));
    renumber(&d, &dir);
    d.resume("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!(r.state, State::Finished, "{:?}", r.error);
    assert_eq!(std::fs::read(dir.join(&r.name)).unwrap(), vec![7; LEN]);
    assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

// Android closed Maglev after the part's name was reserved: the record and an empty part are there.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_continue_cut_short_on_a_reserved_name_can_be_tried_again() {
    let (dir, port) = (tmp("take-reserved"), serve().await);
    let d = held_as("dl_reserved", &dir, port);
    std::fs::write(part_path(&dir, "same.bin"), b"").unwrap();
    let mut sc = Sidecar::new(&format!("http://127.0.0.1:{port}/same.bin"), "same.bin", Some(LEN as u64), Some("\"v1\"".into()));
    sc.set_single_pos(1000);
    sc.save(&sidecar_path(&dir, "same.bin")).unwrap();
    let d2 = d.clone();
    tokio::task::spawn_blocking(move || d2.take_over_part("dl_reserved", &mut PathIo)).await.unwrap().unwrap();
    assert_eq!(std::fs::read(part_path(&dir, "same.bin")).unwrap(), vec![7u8; 1000]);
    let _ = std::fs::remove_dir_all(&dir);
}

// The part was deleted while its record still names a position. Android closes Maglev right after the new part got its
// full size: the zeros in it must never be read as the bytes the record stood for.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stop_after_a_new_part_is_sized_never_resumes_over_zeros() {
    for split in [false, true] {
        let (dir, port) = (tmp("sized-stop"), serve().await);
        let d = build(&dir, &["wifi_only"]);
        put(&d, &dir, port, State::Downloading);
        d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/same.bin"));
        let r = rec(&d);
        let mut old = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
        if split {
            old.segments = segments::plan_split(LEN as u64, 2);
            old.segments[0].pos = 1000;
            old.segments[1].pos += 500;
        } else {
            old.set_single_pos(1000);
        }
        old.save(&sidecar_path(&dir, "a.bin")).unwrap();
        renumber(&d, &dir);
        std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
        {
            let _stop = crate::moves::refusing::stop_after_sizing(&dir);
            assert!(matches!(d.choose_parts("dl_a"), Parts::Single));
            assert!(d.prepare_part("dl_a").is_err());
            assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), LEN as u64);
        }
        d.update("dl_a", |r, _| { r.state = State::Paused(PauseReason::User); r.paused_tag = Some("user".into()); });
        assert!(d.save());
        drop(d);
        let d = build(&dir, &[]);
        d.resume("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!(r.state, State::Finished, "split={split} {:?}", r.error);
        assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN], "split={split}: every byte came from the server");
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_split_part_is_sized_only_after_the_old_position_is_gone() {
    let dir = tmp("sized-stop-split");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Downloading);
    std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
    let r = rec(&d);
    let side = sidecar_path(&dir, "a.bin");
    // The record of an earlier version of the file, which the saved list may still name.
    let mut old = Sidecar::new(&r.url, &r.name, r.size, Some("\"v0\"".into()));
    old.set_single_pos(1000);
    old.save(&side).unwrap();
    let client = d.client_for_id("dl_a").unwrap();
    let _stop = crate::moves::refusing::stop_after_sizing(&dir);
    let end = d.run_parts("dl_a", &client, segments::plan_split(LEN as u64, 2), true, "127.0.0.1", false).await;
    assert!(matches!(end, segments::PartsEnd::Stop));
    assert_eq!(std::fs::metadata(part_path(&dir, "a.bin")).unwrap().len(), LEN as u64);
    let now = Sidecar::load(&side).unwrap();
    assert_eq!((now.held(), now.validator), (0, r.validator));
    let _ = std::fs::remove_dir_all(dir);
}

// A pause, a rule or the shutdown can come while a new part gets its size, which takes a while on slow storage. What is
// saved then must not be the position the deleted part had.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pause_while_a_new_part_is_sized_never_saves_the_old_position() {
    for split in [false, true] {
        let (dir, port) = (tmp("sized-pause"), serve().await);
        let d = build(&dir, &["wifi_only"]);
        put(&d, &dir, port, State::Downloading);
        d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/same.bin"));
        checkpoint(&d, &dir);
        renumber(&d, &dir);
        std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
        let d2 = d.clone();
        crate::moves::refusing::once_sized(&dir, move || d2.pause("dl_a").unwrap());
        if split {
            let client = d.client_for_id("dl_a").unwrap();
            d.run_parts("dl_a", &client, segments::plan_split(LEN as u64, 2), true, "127.0.0.1", false).await;
        } else {
            tokio::task::block_in_place(|| d.prepare_part("dl_a")).unwrap();
        }
        assert_eq!(rec(&d).state, State::Paused(PauseReason::User));
        super::tests::stop_saved(&d, "dl_a");
        assert_eq!(Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap().held(), 0, "split={split}");
        d.set_blocked(&[]);
        d.resume("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!(r.state, State::Finished, "split={split} {:?}", r.error);
        assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN], "split={split}: every byte came from the server");
        let _ = std::fs::remove_dir_all(dir);
    }
}

// Parts that go on over one connection are cut back to the bytes that are there from the start on. The sum of all the
// parts is more than that, and saved as one position it would skip the holes between them.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pause_after_parts_become_one_never_saves_their_sum() {
    let dir = tmp("collapse-pause");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Downloading);
    std::fs::write(part_path(&dir, "a.bin"), vec![7u8; LEN]).unwrap();
    let r = rec(&d);
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.segments = segments::plan_split(LEN as u64, 2);
    side.segments[0].pos = 400;
    side.segments[1].pos += 600;
    side.save(&sidecar_path(&dir, "a.bin")).unwrap();
    assert!(matches!(tokio::task::block_in_place(|| d.choose_parts("dl_a")), Parts::Single));
    d.pause("dl_a").unwrap();
    super::tests::stop_saved(&d, "dl_a");
    let now = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap();
    assert_eq!((now.resume_offset(), rec(&d).held), (400, 400));
    let _ = std::fs::remove_dir_all(dir);
}

// The probe found a new version of the file, or the saved record is gone. A pause before the transfer has looked at its
// part must not vouch for the old bytes under the new version.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pause_before_the_part_is_opened_saves_nothing_about_it() {
    for changed in [false, true] {
        let dir = tmp("unopened-pause");
        let d = build(&dir, &[]);
        put(&d, &dir, 1234, State::Queued);
        let side = sidecar_path(&dir, "a.bin");
        if changed {
            checkpoint(&d, &dir);
            d.update("dl_a", |r, _| r.validator = Some("\"v2\"".into()));
        }
        let before = std::fs::read(&side).ok();
        // An older task still at work: the new one waits for it and has opened nothing yet.
        let turn = d.update("dl_a", |_, l| l.turn.clone()).unwrap();
        let _turn = turn.lock_owned().await;
        d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
        assert_eq!(rec(&d).state, State::Downloading);
        d.pause("dl_a").unwrap();
        super::tests::stop_saved(&d, "dl_a");
        assert_eq!(std::fs::read(&side).ok(), before, "changed={changed}");
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// All of `a.bin` is downloaded, and the card dropped out between the two moves that give it its name: the whole file is
/// in the folder made for that. The card is back.
fn cut_off_in_its_finish(d: &Arc<Downloads>, dir: &Path, port: u16, kept: bool, state: State) -> (PathBuf, publication::Identity) {
    put(d, dir, port, state);
    let part = part_path(dir, "a.bin");
    std::fs::write(&part, vec![7u8; LEN]).unwrap();
    let identity = publication::identity(&File::open(&part).unwrap()).unwrap();
    d.update("dl_a", |r, _| {
        r.url = format!("http://127.0.0.1:{port}/same.bin");
        r.held = LEN as u64;
        r.part_identity = Some(identity);
        r.part_created = true;
        r.keep_started = kept;
    });
    let r = rec(d);
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(LEN as u64);
    side.origin = Downloads::keep_stamp(&r, &side.segments);
    side.save(&sidecar_path(dir, "a.bin")).unwrap();
    let (slot, _) = files::final_recovery_dir(&r).unwrap();
    std::fs::create_dir(&slot).unwrap();
    std::fs::rename(&part, slot.join("part")).unwrap();
    (slot, identity)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_finish_the_card_cut_off_is_finished_and_not_downloaded_again() {
    for kept in [false, true] {
        for state in [State::Error(DlError::Permission), State::Paused(PauseReason::User)] {
            let what = format!("kept={kept} {state:?}");
            let (dir, port) = (tmp("finish-cut"), serve().await);
            let d = build(&dir, &[]);
            let (slot, identity) = cut_off_in_its_finish(&d, &dir, port, kept, state);
            if matches!(state, State::Error(_)) { d.retry("dl_a").unwrap(); } else { d.resume("dl_a").unwrap(); }
            let r = ended(&d).await;
            assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{what} {:?}", r.error);
            let file = File::open(dir.join("a.bin")).unwrap();
            assert_eq!(publication::identity(&file).unwrap(), identity, "{what}: the file that was already there");
            assert!(!slot.exists(), "{what}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

// Storage doesn't let the finished file out of its folder yet. Nothing starts over meanwhile.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_finish_that_cannot_be_taken_up_yet_never_starts_over() {
    use std::os::unix::fs::PermissionsExt;
    for kept in [false, true] {
        let (dir, port) = (tmp("finish-blocked"), serve().await);
        let d = build(&dir, &[]);
        let (slot, identity) = cut_off_in_its_finish(&d, &dir, port, kept, State::Error(DlError::Permission));
        std::fs::set_permissions(&slot, std::fs::Permissions::from_mode(0o555)).unwrap();
        for _ in 0..2 {
            d.retry("dl_a").unwrap();
            let r = ended(&d).await;
            assert_eq!((r.state, r.part_identity), (State::Error(DlError::Permission), Some(identity)), "kept={kept}");
            assert_eq!(std::fs::read(slot.join("part")).unwrap().len(), LEN);
        }
        std::fs::set_permissions(&slot, std::fs::Permissions::from_mode(0o755)).unwrap();
        d.retry("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "kept={kept} {:?}", r.error);
        assert_eq!(publication::identity(&File::open(dir.join(&r.name)).unwrap()).unwrap(), identity);
        let _ = std::fs::remove_dir_all(dir);
    }
}

// Another file took the part's name meanwhile and may stay there for good. The finished file gets a free name.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cut_off_finish_whose_part_name_is_taken_is_finished_from_where_it_is() {
    for kept in [false, true] {
        for state in [State::Error(DlError::Permission), State::Paused(PauseReason::User)] {
            let what = format!("kept={kept} {state:?}");
            let (dir, port) = (tmp("finish-taken"), serve().await);
            let d = build(&dir, &[]);
            let (slot, identity) = cut_off_in_its_finish(&d, &dir, port, kept, state);
            let part = part_path(&dir, "a.bin");
            std::fs::write(&part, b"theirs").unwrap();
            if matches!(state, State::Error(_)) { d.retry("dl_a").unwrap(); } else { d.resume("dl_a").unwrap(); }
            let r = ended(&d).await;
            assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{what} {:?}", r.error);
            let file = File::open(dir.join(&r.name)).unwrap();
            assert_eq!(publication::identity(&file).unwrap(), identity, "{what}: not downloaded again");
            assert_eq!(std::fs::read(&part).unwrap(), b"theirs", "{what}");
            assert!(!slot.exists() && !sidecar_path(&dir, "a.bin").exists(), "{what}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// A kept copy with 1000 bytes in its own part, and its record at `pos`.
fn kept_part(d: &Arc<Downloads>, dir: &Path, url: String, final_url: Option<String>, pos: u64, state: State) {
    put(d, dir, 1234, state);
    let identity = publication::identity(&File::open(part_path(dir, "a.bin")).unwrap()).unwrap();
    d.update("dl_a", |r, _| {
        r.url = url;
        r.final_url = final_url;
        r.keep_started = true;
        r.part_identity = Some(identity);
        r.part_created = true;
    });
    let r = rec(d);
    let mut side = Sidecar::new(&sidecar_url(&r), &r.name, r.size, r.validator.clone());
    side.set_single_pos(pos);
    side.origin = Downloads::keep_stamp(&r, &side.segments);
    side.save(&sidecar_path(dir, "a.bin")).unwrap();
}

// The network changed before the first save: the record says 0 and memory more.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_copy_stopped_before_its_first_save_goes_on() {
    for renumbered in [false, true] {
        let (dir, port) = (tmp("kept-unsaved"), serve().await);
        let d = build(&dir, &[]);
        let url = format!("http://127.0.0.1:{port}/same.bin");
        kept_part(&d, &dir, url.clone(), None, 0, State::Downloading);
        if renumbered { renumber(&d, &dir); }
        // A record at 0 knows no bytes: only the file's number can show whose it is.
        assert_eq!(d.claim_part("dl_a"), Ok(false));
        assert_eq!((rec(&d).held, rec(&d).name.as_str()), (0, if renumbered { "a (1).bin" } else { "a.bin" }));
        d.update("dl_a", |r, _| r.name = "a.bin".into());
        kept_part(&d, &dir, url, None, 0, State::Paused(PauseReason::User));
        if renumbered { renumber(&d, &dir); }
        d.resume("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!(r.state, State::Finished, "renumbered={renumbered} {:?}", r.error);
        assert_eq!(std::fs::read(dir.join(&r.name)).unwrap(), vec![7; LEN]);
        let _ = std::fs::remove_dir_all(dir);
    }
}

// A mirror can assign the same tag to different bytes. So the bytes on disk are compared with a new target even if the tag
// matches, and only equal ones are kept.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_copy_sent_to_another_mirror_still_ends() {
    for path in ["/kept-moved.bin", "/mirror.bin", "/mirror-stuck.bin"] {
        let (dir, port) = (tmp("kept-mirror"), serve().await);
        let d = build(&dir, &[]);
        let old = Some("https://old.example/a.bin".to_string());
        kept_part(&d, &dir, format!("http://127.0.0.1:{port}{path}"), old, 1000, State::Error(DlError::Network));
        // The list and the record both name the old mirror's address.
        d.retry("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!(r.state, State::Finished, "{path} {:?}", r.error);
        assert_eq!(std::fs::read(dir.join(&r.name)).unwrap(), vec![7; LEN], "{path}");
        if path == "/kept-moved.bin" {
            let asked = ranges_of(path);
            assert!(asked.iter().any(|range| range == "bytes=0-999"), "joined on the tag alone: {asked:?}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_copy_never_goes_on_with_other_bytes_under_the_same_tag() {
    let (dir, port) = (tmp("kept-mirror-other"), serve().await);
    let d = build(&dir, &[]);
    let old = Some("https://old.example/a.bin".to_string());
    kept_part(&d, &dir, format!("http://127.0.0.1:{port}/duplicate-diff.bin"), old, 1000, State::Error(DlError::Network));
    d.retry("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!((r.state, r.held), (State::Error(DlError::FileChanged), 1000));
    assert_eq!(std::fs::read(part_path(&dir, &r.name)).unwrap(), vec![7; 1000]);
    let _ = std::fs::remove_dir_all(dir);
}

// No record was ever made for this part, so none was lost: it is this download's to start again in, under its own name.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_server_that_learns_to_continue_leaves_no_second_part() {
    for kept in [false, true] {
        let (dir, port) = (tmp("learns-ranges"), serve().await);
        let d = build(&dir, &[]);
        put(&d, &dir, port, State::Downloading);
        std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
        d.update("dl_a", |r, _| {
            r.url = format!("http://127.0.0.1:{port}/same.bin");
            r.resumable = false;
            r.held = 0;
            r.keep_started = kept;
        });
        let (file, _) = d.prepare_part("dl_a").unwrap();
        write_all_at(&file, &[7; 1000], 0).unwrap();
        drop(file);
        d.update("dl_a", |r, _| { r.held = 1000; r.state = State::Error(DlError::Network); });
        d.retry("dl_a").unwrap();
        let r = ended(&d).await;
        assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "kept={kept} {:?}", r.error);
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![7; LEN], "kept={kept}");
        assert!(!part_path(&dir, "a.bin").exists(), "kept={kept}");
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// FAT and exFAT give a file another number when the card is put back.
fn own_part(r: &DlRecord) -> bool {
    matches!(publication::whose(r, &part_path(Path::new(&r.folder), &r.name)), Whose::Own(_)) || publication::older_part(r)
}

/// The row made its part itself, and the record beside it says so.
fn made(d: &Arc<Downloads>, dir: &Path) {
    let identity = publication::identity(&File::open(part_path(dir, "a.bin")).unwrap()).unwrap();
    d.update("dl_a", |r, _| { r.part_identity = Some(identity); r.part_created = true; });
    checkpoint(d, dir);
}

fn put_back_in(slot: &Path) -> publication::Identity {
    let (pinned, copy) = (slot.join("part"), slot.join("copy"));
    std::fs::copy(&pinned, &copy).unwrap();
    std::fs::rename(&copy, &pinned).unwrap();
    publication::identity(&File::open(&pinned).unwrap()).unwrap()
}

// The card gave the finished file another number, and nothing else says whose it is: a server without ranges leaves no
// record, and a link that was checked again can have another address or ETag than the record. The file stays, where the
// person can see it, and the download still comes to an end.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cut_off_finish_nobody_can_recognise_is_shown_and_downloaded_again() {
    for kept in [false, true] {
        for why in ["no ranges", "new address", "new ETag"] {
            for state in [State::Error(DlError::Permission), State::Error(DlError::FileChanged), State::Paused(PauseReason::User)] {
                let what = format!("kept={kept} {why} {state:?}");
                let (dir, port) = (tmp("finish-unknown"), serve().await);
                let d = build(&dir, &[]);
                let (slot, _) = cut_off_in_its_finish(&d, &dir, port, kept, state);
                let now = put_back_in(&slot);
                d.update("dl_a", |r, _| match why {
                    "no ranges" => { r.url = format!("http://127.0.0.1:{port}/stuck.bin"); r.resumable = false; }
                    "new address" => { r.url = format!("http://127.0.0.1:{port}/moved.bin"); }
                    _ => r.validator = Some("\"v2\"".into()),
                });
                if why == "no ranges" { std::fs::remove_file(sidecar_path(&dir, "a.bin")).unwrap(); }
                if matches!(state, State::Error(_)) { d.retry("dl_a").unwrap(); } else { d.resume("dl_a").unwrap(); }
                let mut r = ended(&d).await;
                // The ETag the row had is not the server's: that is a changed file, with its own Start over.
                if r.state == State::Error(DlError::FileChanged) {
                    d.retry("dl_a").unwrap();
                    r = ended(&d).await;
                }
                assert_eq!(r.state, State::Finished, "{what} {:?}", r.error);
                assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN], "{what}");
                assert!(!slot.exists(), "{what}");
                let left = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap())
                    .find(|e| File::open(e.path()).and_then(|f| publication::identity(&f)).ok() == Some(now))
                    .unwrap_or_else(|| panic!("{what}: the file is gone"));
                let name = left.file_name().into_string().unwrap();
                assert!(name.starts_with('a') && name.ends_with(".bin") && name != r.name, "{what}: {name}");
                assert_eq!(std::fs::metadata(left.path()).unwrap().len(), LEN as u64, "{what}");
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

// Remove is the last moment anything leads to the hidden folder.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_removed_download_leaves_nothing_in_a_hidden_folder() {
    for known in [true, false] {
        for taken in [false, true] {
            for delete in [false, true] {
                let what = format!("known={known} taken={taken} delete={delete}");
                let dir = tmp("finish-removed");
                let d = build(&dir, &["wifi_only"]);
                let (slot, _) = cut_off_in_its_finish(&d, &dir, 1234, false, State::Error(DlError::Permission));
                let part = part_path(&dir, "a.bin");
                if !known {
                    put_back_in(&slot);
                    std::fs::remove_file(sidecar_path(&dir, "a.bin")).unwrap();
                }
                if taken { std::fs::write(&part, b"theirs").unwrap(); }
                d.remove("dl_a", delete).unwrap();
                assert!(!slot.exists(), "{what}");
                let whole = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap())
                    .filter(|e| e.metadata().unwrap().len() == LEN as u64 && e.file_name().to_string_lossy().starts_with('a'))
                    .count();
                assert_eq!(whole, usize::from(!known || !delete), "{what}: deleted only when it is provably this download's");
                if taken { assert_eq!(std::fs::read(&part).unwrap(), b"theirs", "{what}"); }
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

// Storage gives a deleted file's number to the next new file, so the number alone doesn't say whose file has the part's
// name. With the saved record gone too, whatever is there stays and the download goes on under a free name.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_part_whose_record_is_gone_is_never_deleted_or_written_over() {
    for start_over in [false, true] {
        let (dir, port) = (tmp("no-record-known"), serve().await);
        let d = build(&dir, &[]);
        let state = if start_over { State::Error(DlError::FileChanged) } else { State::Paused(PauseReason::User) };
        put(&d, &dir, port, state);
        let part = part_path(&dir, "a.bin");
        let identity = publication::identity(&File::open(&part).unwrap()).unwrap();
        d.update("dl_a", |r, _| {
            r.url = format!("http://127.0.0.1:{port}/same.bin");
            r.part_identity = Some(identity);
            r.part_created = true;
        });
        assert!(!sidecar_path(&dir, "a.bin").exists());
        if start_over { d.retry("dl_a").unwrap(); } else { d.resume("dl_a").unwrap(); }
        let r = ended(&d).await;
        assert_eq!(r.state, State::Finished, "start_over={start_over} {:?}", r.error);
        assert_ne!(r.name, "a.bin");
        assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN]);
        assert_eq!(std::fs::read(&part).unwrap(), vec![7; 1000], "start_over={start_over}: left as it was");
        assert_eq!(publication::identity(&File::open(&part).unwrap()).unwrap(), identity);
        let _ = std::fs::remove_dir_all(dir);
    }
}

// "Keep both" went on for a while, then its part or its record was deleted. Resume starts from 0 and writes over nothing.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_copy_without_its_part_or_record_starts_from_zero_under_a_free_name() {
    for ours in [false, true] {
        for lost in ["part", "record", "both"] {
            for restart in [false, true] {
                let what = format!("{lost} ours={ours} restart={restart}");
                let (dir, port) = (tmp("kept-gone"), serve().await);
                let mut d = build(&dir, &["wifi_only"]);
                put(&d, &dir, port, State::Paused(PauseReason::User));
                let (part, side) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"));
                let identity = publication::identity(&File::open(&part).unwrap()).unwrap();
                d.update("dl_a", |r, _| {
                    r.url = format!("http://127.0.0.1:{port}/same.bin");
                    r.keep_started = true;
                    r.part_identity = Some(identity);
                    r.part_created = ours;
                    r.part_migrated = !ours;
                });
                let r = rec(&d);
                let mut own = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
                own.set_single_pos(1000);
                own.origin = Downloads::keep_stamp(&r, &own.segments);
                own.save(&side).unwrap();
                assert!(own_part(&r), "{what}");
                let saved = std::fs::read(&side).unwrap();
                if lost != "record" { std::fs::remove_file(&part).unwrap(); }
                if lost != "part" { std::fs::remove_file(&side).unwrap(); }
                assert!(d.save());
                if restart {
                    drop(d);
                    d = build(&dir, &["wifi_only"]);
                }
                d.set_blocked(&[]);
                d.resume("dl_a").unwrap_or_else(|e| panic!("{what}: {}", e.message));
                let r = ended(&d).await;
                assert_eq!(r.state, State::Finished, "{what} {:?}", r.error);
                assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN], "{what}");
                if lost == "part" { assert_eq!(std::fs::read(&side).unwrap(), saved, "{what}"); }
                if lost == "record" { assert_eq!(std::fs::read(&part).unwrap(), vec![7; 1000], "{what}"); }
                assert_eq!(r.name == "a.bin", lost == "both", "{what}: {}", r.name);
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

// "Keep both", with Android closing Maglev at any point after the last byte. The list on disk still says downloading.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_copy_killed_at_any_step_of_its_finish_goes_home_by_itself() {
    for step in ["record at 0", "record whole", "captured", "published", "record removed"] {
        for split in [false, true] {
            let what = format!("{step} split={split}");
            let (dir, port) = (tmp("kept-killed"), serve().await);
            let d = build(&dir, &["wifi_only"]);
            kept_part(&d, &dir, format!("http://127.0.0.1:{port}/same.bin"), None, 0, State::Downloading);
            let (part, side, done) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"), dir.join("a.bin"));
            write_all_at(&std::fs::OpenOptions::new().write(true).open(&part).unwrap(), &vec![7; LEN], 0).unwrap();
            let mut r = rec(&d);
            r.held = 0;
            let mut sc = Sidecar::load(&side).unwrap();
            if split { sc.segments = segments::plan_split(LEN as u64, 2); }
            if step != "record at 0" { for s in &mut sc.segments { s.pos = s.end + 1; } }
            sc.origin = Downloads::keep_stamp(&r, &sc.segments);
            sc.save(&side).unwrap();
            d.update("dl_a", |r, _| r.held = 0);
            assert!(d.save());
            let identity = r.part_identity.unwrap();
            match step {
                "captured" => {
                    let (slot, _) = files::final_recovery_dir(&r).unwrap();
                    std::fs::create_dir(&slot).unwrap();
                    std::fs::rename(&part, slot.join("part")).unwrap();
                }
                "published" => std::fs::rename(&part, &done).unwrap(),
                "record removed" => { std::fs::rename(&part, &done).unwrap(); std::fs::remove_file(&side).unwrap(); }
                _ => {}
            }
            drop(d);
            let d = build(&dir, &[]);
            d.pump();
            let r = ended(&d).await;
            assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{what} {:?}", r.error);
            assert!(std::fs::read(&done).unwrap() == vec![7; LEN], "{what}");
            if step != "record at 0" {
                assert_eq!(publication::identity(&File::open(&done).unwrap()).unwrap(), identity, "{what}: not downloaded again");
            }
            let left: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap())
                .filter(|n| n != "a.bin" && !n.starts_with("maglev-downloads")).collect();
            assert!(left.is_empty(), "{what}: {left:?}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// What is in the folder besides the list and the finished file.
fn left_beside(dir: &Path, name: &str) -> Vec<String> {
    let mut left: Vec<_> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n != name && !n.starts_with("maglev-downloads")).collect();
    left.sort();
    left
}

fn plain_part(d: &Arc<Downloads>, dir: &Path) {
    let side = sidecar_path(dir, "a.bin");
    let mut sc = Sidecar::load(&side).unwrap();
    sc.origin = None;
    sc.save(&side).unwrap();
    d.update("dl_a", |r, _| r.keep_started = false);
}

// The link is checked again while the card is out, and answers with another address or ETag. Nothing of it may be taken
// over, or the untouched part is refused for good once the card is back.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_try_again_with_the_card_out_changes_nothing_and_the_next_one_works() {
    for path in ["/mirror.bin", "/kept-elsewhere.bin"] {
        for kept in [true, false] {
            let what = format!("{path} kept={kept}");
            let (dir, port) = (tmp("try-card-out"), serve().await);
            let d = build(&dir, &[]);
            kept_part(&d, &dir, format!("http://127.0.0.1:{port}{path}"), Some("https://old.example/a.bin".into()), 1000, State::Error(DlError::StorageUnavailable));
            if !kept { plain_part(&d, &dir); }
            let home = rec(&d);
            d.update("dl_a", |r, _| r.folder = "/storage/0A1B-2C3D/Download/Maglev".into());
            assert!(d.retry("dl_a").is_err(), "{what}: retry requires the original card");
            let r = ended(&d).await;
            assert_eq!(r.state, State::Error(DlError::StorageUnavailable), "{what}");
            assert_eq!((&r.validator, &r.final_url, r.size, r.held, &r.name), (&home.validator, &home.final_url, home.size, 1000, &home.name), "{what}");
            d.update("dl_a", |r, _| r.folder = home.folder.clone());
            d.retry("dl_a").unwrap_or_else(|e| panic!("{what}: {}", e.message));
            let r = ended(&d).await;
            assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{what} {:?}", r.error);
            assert!(std::fs::read(dir.join("a.bin")).unwrap() == vec![7; LEN], "{what}");
            assert!(left_beside(&dir, "a.bin").is_empty(), "{what}: {:?}", left_beside(&dir, "a.bin"));
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_that_cant_be_saved_stops_a_try_again_before_anything_changes() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, session, port) = (tmp("try-read-only"), tmp("try-read-only-list"), serve().await);
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &session, &dir, None, vec![]);
    kept_part(&d, &dir, format!("http://127.0.0.1:{port}/kept-elsewhere.bin"), Some("https://old.example/a.bin".into()), 1000, State::Error(DlError::Network));
    let before = rec(&d);
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let _ = d.retry("dl_a");
    let r = ended(&d).await;
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(matches!(r.state, State::Error(_)));
    assert_eq!((&r.final_url, r.held, &r.name), (&before.final_url, 1000, &before.name));
    d.retry("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{:?}", r.error);
    assert!(left_beside(&dir, "a.bin").is_empty(), "{:?}", left_beside(&dir, "a.bin"));
    let _ = std::fs::remove_dir_all(dir);
    let _ = std::fs::remove_dir_all(session);
}

// The record beside the name says 0, so it knows no bytes that could show whose the file is.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn another_file_at_the_parts_name_is_never_emptied() {
    for kept in [true, false] {
        for paused in [true, false] {
            let what = format!("kept={kept} paused={paused}");
            let (dir, port) = (tmp("foreign-part"), serve().await);
            let d = build(&dir, &[]);
            let state = if paused { State::Paused(PauseReason::User) } else { State::Error(DlError::Network) };
            kept_part(&d, &dir, format!("http://127.0.0.1:{port}/same.bin"), None, 0, state);
            if !kept { plain_part(&d, &dir); }
            std::fs::write(dir.join("new"), vec![1u8; 500]).unwrap();
            std::fs::rename(dir.join("new"), part_path(&dir, "a.bin")).unwrap();
            if paused { d.resume("dl_a").map(|_| ()) } else { d.retry("dl_a").map(|_| ()) }.unwrap_or_else(|e| panic!("{what}: {}", e.message));
            let r = ended(&d).await;
            assert_eq!(r.state, State::Finished, "{what} {:?}", r.error);
            assert_ne!(r.name, "a.bin", "{what}");
            assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN], "{what}");
            assert!(std::fs::read(part_path(&dir, "a.bin")).unwrap() == vec![1; 500], "{what}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

#[tokio::test]
async fn remove_with_files_deletes_the_downloads_own_file_and_not_another_of_the_same_length() {
    for size in [6usize, LEN] {
        let dir = tmp("foreign-remove");
        let d = build(&dir, &["wifi_only"]);
        let (slot, _) = cut_off_in_its_finish(&d, &dir, 1234, false, State::Error(DlError::Permission));
        std::fs::write(part_path(&dir, "a.bin"), vec![1u8; size]).unwrap();
        d.remove("dl_a", true).unwrap();
        assert!(!slot.exists(), "{size}");
        assert!(std::fs::read(part_path(&dir, "a.bin")).unwrap() == vec![1; size], "{size}");
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_whole_file_is_not_downloaded_again_from_a_server_without_ranges() {
    let (dir, port) = (tmp("whole-no-ranges"), serve().await);
    let d = build(&dir, &[]);
    let (slot, identity) = cut_off_in_its_finish(&d, &dir, port, false, State::Error(DlError::Permission));
    write_all_at(&std::fs::OpenOptions::new().write(true).open(slot.join("part")).unwrap(), &vec![5u8; LEN], 0).unwrap();
    std::fs::remove_file(sidecar_path(&dir, "a.bin")).unwrap();
    d.update("dl_a", |r, _| { r.url = format!("http://127.0.0.1:{port}/stuck.bin"); r.resumable = false; });
    d.retry("dl_a").unwrap();
    let r = ended(&d).await;
    assert_eq!((r.state, r.name.as_str()), (State::Finished, "a.bin"), "{:?}", r.error);
    assert_eq!(publication::identity(&File::open(dir.join("a.bin")).unwrap()).unwrap(), identity);
    assert!(std::fs::read(dir.join("a.bin")).unwrap() == vec![5; LEN]);
    assert!(left_beside(&dir, "a.bin").is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

// Such a server can't go on from the middle, and its part has a record all the same: it shows whose the part is.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_over_on_a_server_without_ranges_leaves_nothing_of_the_old_file() {
    for typed in [false, true] {
        for restart in [false, true] {
            let what = format!("typed={typed} restart={restart}");
            let (dir, port) = (tmp("no-ranges-over"), serve().await);
            let mut d = build(&dir, &["battery"]);
            put(&d, &dir, port, State::Downloading);
            std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
            d.update("dl_a", |r, _| {
                r.url = format!("http://127.0.0.1:{port}/stuck.bin");
                r.resumable = false;
                r.held = 0;
                r.requested_name = typed.then(|| "a.bin".into());
            });
            let (file, _) = d.prepare_part("dl_a").unwrap();
            write_all_at(&file, &[7; 1000], 0).unwrap();
            drop(file);
            d.update("dl_a", |r, _| r.held = 1000);
            d.pause("dl_a").unwrap();
            if restart {
                assert!(d.save());
                drop(d);
                d = build(&dir, &["battery"]);
            }
            d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/other.bin"), r#"{"restart":true}"#).await.unwrap();
            assert!(!part_path(&dir, "a.bin").exists(), "{what}");
            d.set_blocked(&[]);
            d.pump();
            let r = ended(&d).await;
            let name = if typed { "a.bin" } else { "other.bin" };
            assert_eq!((r.state, r.name.as_str()), (State::Finished, name), "{what} {:?}", r.error);
            assert_eq!(std::fs::metadata(dir.join(name)).unwrap().len(), LEN as u64 + 7);
            assert!(left_beside(&dir, name).is_empty(), "{what}: {:?}", left_beside(&dir, name));
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// The saved list as version 1.7 wrote it, without the mark this version puts on every row, read again by this version.
fn read_as_older(d: Arc<Downloads>, dir: &Path) -> Arc<Downloads> {
    assert!(d.save());
    drop(d);
    let path = dir.join(STORE_FILE);
    let mut list: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    for row in list["downloads"].as_array_mut().unwrap() {
        row.as_object_mut().unwrap().remove("from_older");
    }
    std::fs::write(&path, list.to_string()).unwrap();
    build(dir, &["wifi_only"])
}

fn hidden_folders(dir: &Path) -> usize {
    std::fs::read_dir(dir).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with(".maglev-")).count()
}

fn write_later(path: &Path) {
    set_written(path, std::time::SystemTime::now() + std::time::Duration::from_secs(3600));
}

fn set_written(path: &Path, at: std::time::SystemTime) {
    OpenOptions::new().write(true).open(path).unwrap().set_modified(at).unwrap();
}

/// Try again after "the file changed on the server": the download starts over, and waits for Wi-Fi with nothing opened yet.
fn start_over(d: &Arc<Downloads>) {
    d.update("dl_a", |r, _| r.state = State::Error(DlError::FileChanged));
    d.retry("dl_a").unwrap();
    assert_eq!((rec(d).held, rec(d).part_identity), (0, None));
}

// Up to 1.7 a server without ranges left a part of the full size and no record beside it.
#[tokio::test]
async fn an_older_part_without_a_record_starts_over_in_place_only_when_it_is_proven() {
    for case in ["ours", "opened, then closed", "another size", "written after the update", "older than the row",
        "bytes up to its end", "unreadable record", "never begun", "not an older row", "4096 blank bytes", "4095 blank bytes"] {
        for end in ["go on", "remove", "start over"] {
            let what = format!("{case} {end}");
            let full = LEN + 4096;
            let begun = match case { "4096 blank bytes" => LEN, "4095 blank bytes" => LEN + 1, _ => 1000 };
            let dir = tmp("older-unrecorded");
            let d = build(&dir, &["wifi_only"]);
            put(&d, &dir, 1234, State::Downloading);
            let part = part_path(&dir, "a.bin");
            let mut bytes = vec![7u8; begun];
            bytes.resize(if case == "another size" { full - 1 } else { full }, 0);
            if case == "bytes up to its end" { bytes.fill(7); }
            std::fs::write(&part, &bytes).unwrap();
            if case == "written after the update" { write_later(&part); }
            if case == "unreadable record" { std::fs::write(sidecar_path(&dir, "a.bin"), b"{").unwrap(); }
            d.update("dl_a", |r, _| {
                (r.size, r.held) = (Some(full as u64), begun as u64);
                r.resumable = false;
                r.validator = None;
                if case == "older than the row" { r.added_at = now_secs() + 3600; }
                if case == "never begun" { (r.state, r.held) = (State::Queued, 0); }
            });
            let mut d = if case == "not an older row" { d } else { read_as_older(d, &dir) };
            let before = publication::identity(&File::open(&part).unwrap()).unwrap();
            if case == "opened, then closed" {
                drop(d.open_download_part("dl_a", &part, true).unwrap());
                drop(d);
                d = build(&dir, &["wifi_only"]);
            }
            let ours = matches!(case, "ours" | "opened, then closed" | "4096 blank bytes");
            if end == "remove" {
                d.remove("dl_a", true).unwrap();
                assert_eq!(part.exists(), !ours, "{what}");
            } else if end == "start over" {
                start_over(&d);
                assert_eq!((part.exists(), rec(&d).keep_pending), (!ours, !ours), "{what}");
            } else {
                d.update("dl_a", |r, _| r.state = State::Downloading);
                assert_eq!(d.claim_part("dl_a"), Ok(false), "{what}");
                let (file, held) = d.prepare_part("dl_a").unwrap();
                assert_eq!((held, rec(&d).name == "a.bin"), (0, ours), "{what}");
                assert_eq!(publication::identity(&file).unwrap() == before, ours, "{what}");
            }
            if !ours { assert_eq!(std::fs::read(&part).unwrap(), bytes, "{what}"); }
            assert_eq!(hidden_folders(&dir), 0, "{what}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

// Killed near the end of a range, or with every byte in and only the last rename missing: no second copy, no second room.
// A file that was put there after the older version's last save is explained by neither the record nor that version.
#[tokio::test]
async fn an_older_part_with_a_fitting_record_goes_on_in_place_whatever_is_past_its_positions() {
    for (pos, written) in [(0, "before the record"), (1000, "before the record"), (LEN, "before the record"),
        (0, "long after the record"), (1000, "long after the record"), (1000, "after the update")] {
        for end in ["go on", "remove", "start over", "go on, then start over"] {
            let what = format!("pos={pos} {written} {end}");
            let dir = tmp("older-recorded");
            let d = build(&dir, &["wifi_only"]);
            put(&d, &dir, 1234, State::Downloading);
            let (part, side_path) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"));
            std::fs::write(&part, vec![7u8; LEN]).unwrap();
            if written == "after the update" { write_later(&part); }
            d.update("dl_a", |r, _| r.held = pos as u64);
            let r = rec(&d);
            let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
            side.set_single_pos(pos as u64);
            side.save(&side_path).unwrap();
            if written == "long after the record" {
                set_written(&side_path, std::time::SystemTime::now() - std::time::Duration::from_secs(300));
            }
            let d = read_as_older(d, &dir);
            let ours = written == "before the record";
            let before = publication::identity(&File::open(&part).unwrap()).unwrap();
            if end == "remove" {
                d.remove("dl_a", true).unwrap();
                assert_eq!(part.exists(), !ours, "{what}");
            } else if end == "start over" {
                start_over(&d);
                assert_eq!((part.exists(), rec(&d).keep_pending), (!ours, !ours), "{what}");
            } else {
                d.update("dl_a", |r, _| r.state = State::Downloading);
                assert_eq!(d.claim_part("dl_a"), Ok(ours && pos == LEN), "{what}");
                let file = d.open_download_part("dl_a", &part, pos == 0).unwrap();
                assert_eq!(rec(&d).name, "a.bin", "{what}");
                assert_eq!(publication::identity(&file).unwrap() == before, ours, "{what}");
                assert_eq!(hidden_folders(&dir), usize::from(!ours), "{what}: the first file of a copy is never dropped");
                if end == "go on, then start over" {
                    // Bytes that arrived since are no sign of another app: the file has its number now.
                    if ours { write_later(&part); }
                    start_over(&d);
                    assert_eq!(part.exists(), !ours, "{what}");
                    assert_eq!(hidden_folders(&dir), usize::from(!ours), "{what}");
                }
            }
            if !ours && !end.starts_with("go on") { assert_eq!(std::fs::read(&part).unwrap(), vec![7u8; LEN], "{what}"); }
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

// A new link saves the record again. Its time is new then, and must not prove a file that the first record didn't: one that
// another app wrote long after it, whole or with a blank end.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_link_does_not_prove_an_older_part_that_was_not_proven() {
    for link in ["same.bin", "mirror.bin"] {
        for file in ["ours", "another app's, whole", "another app's, unfinished"] {
            for end in ["start over", "go on"] {
                // There the record keeps the old link and the download takes a free name.
                if end == "go on" && link == "same.bin" && file == "another app's, whole" { continue; }
                let what = format!("{link} {file} {end}");
                let (dir, port) = (tmp("older-new-link"), serve().await);
                let d = build(&dir, &["wifi_only"]);
                put(&d, &dir, port, State::Paused(PauseReason::User));
                let (part, side_path) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"));
                let mut bytes = vec![7u8; LEN];
                if file == "another app's, unfinished" { bytes[1000..].fill(0); }
                std::fs::write(&part, &bytes).unwrap();
                let r = rec(&d);
                let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
                side.set_single_pos(1000);
                side.save(&side_path).unwrap();
                let ours = file == "ours";
                if !ours { set_written(&side_path, std::time::SystemTime::now() - std::time::Duration::from_secs(300)); }
                let d = read_as_older(d, &dir);
                d.set_blocked(&["battery".to_string()]);
                d.refresh_url("dl_a", &format!("http://127.0.0.1:{port}/{link}"), "").await.unwrap();
                assert!(rec(&d).url.ends_with(link) && rec(&d).held == 1000, "{what}");
                d.set_blocked(&["wifi_only".to_string()]);
                if end == "start over" {
                    start_over(&d);
                    assert_eq!((part.exists(), rec(&d).keep_pending), (!ours, !ours), "{what}");
                } else {
                    let before = publication::identity(&File::open(&part).unwrap()).unwrap();
                    d.update("dl_a", |r, _| r.state = State::Downloading);
                    assert_eq!(d.claim_part("dl_a"), Ok(false), "{what}");
                    let opened = d.open_download_part("dl_a", &part, false).unwrap();
                    let copied = file == "another app's, whole";
                    assert_eq!(publication::identity(&opened).unwrap() == before, !copied, "{what}");
                    assert_eq!(hidden_folders(&dir), usize::from(copied), "{what}");
                }
                if !ours && end == "start over" { assert_eq!(std::fs::read(&part).unwrap(), bytes, "{what}"); }
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

// Up to 1.7 two rows of one link could end up with the same name, one finished and one halfway. A finished row has no part.
#[tokio::test]
async fn download_again_leaves_the_part_of_another_older_row() {
    let dir = tmp("older-finished");
    let d = build(&dir, &["wifi_only"]);
    put(&d, &dir, 1234, State::Finished);
    let (part, side_path) = (part_path(&dir, "a.bin"), sidecar_path(&dir, "a.bin"));
    std::fs::write(&part, vec![7u8; LEN]).unwrap();
    let r = rec(&d);
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.set_single_pos(1000);
    side.save(&side_path).unwrap();
    let d = read_as_older(d, &dir);
    d.redownload("dl_a", &rec(&d).transfer_instance.unwrap()).unwrap();
    assert_eq!(std::fs::read(&part).unwrap(), vec![7u8; LEN]);
    assert_eq!(Sidecar::load(&side_path).map(|sc| sc.held()), Some(1000));
    assert!(rec(&d).keep_pending, "the new download takes a free name");
    let _ = std::fs::remove_dir_all(dir);
}

// From mobile data to Wi-Fi with 600 bytes more in the part than the last 2 s write had saved: the transfer goes on from
// the last byte, and the server isn't asked for those 600 again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_change_of_network_asks_only_for_the_bytes_that_are_missing() {
    let (dir, port) = (tmp("switched"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Downloading);
    let own = publication::identity(&File::open(part_path(&dir, "a.bin")).unwrap()).unwrap();
    d.update("dl_a", |r, _| {
        r.url = format!("http://127.0.0.1:{port}/switched.bin");
        r.part_identity = Some(own);
        r.part_created = true;
        r.held = 400;
    });
    checkpoint(&d, &dir);
    d.update("dl_a", |r, _| r.held = 1000);
    d.network_changed();
    let r = ended(&d).await;
    assert_eq!(r.state, State::Finished, "{:?}", r.error);
    assert!(std::fs::read(dir.join(&r.name)).unwrap() == vec![7; LEN]);
    let asked: Vec<String> =
        RANGES.lock().unwrap().iter().filter(|(path, _)| path == "/switched.bin").map(|(_, range)| range.clone()).collect();
    assert!(!asked.is_empty() && asked.iter().all(|range| range.starts_with("bytes=1000-")), "{asked:?}");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_complete_date_only_split_checkpoint_is_replaced_by_one_response() {
    let (dir, port) = (tmp("legacy-date-split"), serve().await);
    let d = build(&dir, &[]);
    put(&d, &dir, port, State::Paused(PauseReason::User));
    d.update("dl_a", |r, _| {
        r.url = format!("http://127.0.0.1:{port}/lm.bin");
        r.validator = Some("Wed, 01 Jan 2025 00:00:00 GMT".into());
        r.held = LEN as u64;
    });
    let r = rec(&d);
    let path = part_path(&dir, &r.name);
    let mut mixed = vec![7u8; LEN];
    mixed[LEN / 2..].fill(9);
    std::fs::write(&path, mixed).unwrap();
    let mut side = Sidecar::new(&r.url, &r.name, r.size, r.validator.clone());
    side.segments = segments::plan_split(LEN as u64, 2);
    for part in &mut side.segments {
        part.pos = part.end + 1;
    }
    side.tail = publication::tail_of(&File::open(&path).unwrap(), &side);
    side.save(&sidecar_path(&dir, &r.name)).unwrap();
    assert_eq!(d.claim_part("dl_a"), Ok(false));
    assert_eq!(rec(&d).held, LEN as u64);
    d.resume("dl_a").unwrap();
    wait_for(&d, State::Finished).await;
    assert_eq!(std::fs::read(final_path(&dir, &r.name)).unwrap(), vec![7u8; LEN]);
    let _ = std::fs::remove_dir_all(&dir);
}
