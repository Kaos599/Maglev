//! Single-file video sidecar `origin` propagation across every driver writer and re-add continuation.

use std::sync::atomic::{AtomicBool, Ordering};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::*;
use crate::http_dl::driver::existing_run::Inspect;
use crate::http_dl::existing::{Kind, TrackUnit, VideoMark};

fn tmp(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-video-origin-{}-{tag}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn build(dir: &Path) -> Arc<Downloads> {
    Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, Default::default())
}

fn video_mark(origin: &str, key: &str) -> VideoMark {
    VideoMark { origin: origin.into(), key: key.into(), duration_sec: Some(120.0), height: Some(1080), skip_existing: false }
}

/// Deterministic video payload so byte-slice verification distinguishes matching vs non-matching files.
fn payload(len: usize) -> Vec<u8> {
    (0..len).map(|i| ((i * 31 + 17) % 251) as u8).collect()
}

/// HTTP server for single-file video tests:
/// - `/video-v1.mp4?...`: serves `data` with ETag `"v1"`, supports `Range`.
/// - `/video-v2.mp4?...`: serves `data` with ETag `"v2"`, supports `Range` (rotated signed link).
/// - `/cut-mid.mp4?...`: advertises `Content-Length: data.len()` with ETag `"v1"` and closes after `cut_at` bytes.
async fn serve_video(data: Vec<u8>, cut_at: usize, stall_parts: Arc<AtomicBool>) -> u16 {
    let data = Arc::new(data);
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        loop {
            let Ok((sock, _)) = listener.accept().await else { return };
            let data = data.clone();
            let stall_parts = stall_parts.clone();
            tokio::spawn(async move {
                let _ = handle_req(sock, &data, cut_at, &stall_parts).await;
            });
        }
    });
    port
}

async fn handle_req(mut sock: TcpStream, data: &[u8], cut_at: usize, stall_parts: &AtomicBool) -> std::io::Result<()> {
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
    let first_line = text.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or(raw_path);
    let range = text
        .lines()
        .find(|l| l.to_ascii_lowercase().starts_with("range:"))
        .and_then(|l| l.split_once(':').map(|x| x.1.trim().to_string()));

    let etag = if path == "/video-v2.mp4" { "\"v2\"" } else { "\"v1\"" };
    let total = data.len();

    if path == "/cut-mid.mp4" {
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\nETag: {etag}\r\nConnection: close\r\n\r\n"
        );
        sock.write_all(head.as_bytes()).await?;
        if method != "HEAD" {
            let n = cut_at.min(total);
            sock.write_all(&data[..n]).await?;
        }
        return sock.shutdown().await;
    }

    if path == "/stall-parts.mp4" && stall_parts.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_secs(30)).await;
        return Ok(());
    }

    let asked = range.as_deref().and_then(|r| r.strip_prefix("bytes=")).and_then(|r| {
        let (a, b) = r.split_once('-')?;
        let start: usize = a.parse().ok()?;
        let end: usize = if b.is_empty() { total - 1 } else { b.parse::<usize>().ok()?.min(total - 1) };
        (start <= end && start < total).then_some((start, end))
    });

    match asked {
        Some((a, b)) => {
            let slice = &data[a..=b];
            let head = format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {a}-{b}/{total}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\nETag: {etag}\r\nConnection: close\r\n\r\n",
                slice.len()
            );
            sock.write_all(head.as_bytes()).await?;
            if method != "HEAD" {
                sock.write_all(slice).await?;
            }
        }
        None => {
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\nETag: {etag}\r\nConnection: close\r\n\r\n"
            );
            sock.write_all(head.as_bytes()).await?;
            if method != "HEAD" {
                sock.write_all(data).await?;
            }
        }
    }
    sock.shutdown().await
}

#[test]
fn sidecar_for_record_sets_origin_for_video_and_omits_for_plain_link() {
    let rec = DlRecord {
        url: "https://cdn.example.test/v.mp4?token=SECRET_TOKEN".into(),
        name: "clip.mp4".into(),
        size: Some(1024),
        validator: Some("\"v1\"".into()),
        video: Some(video_mark("youtube:abc", "1080|mp4")),
        ..DlRecord::default()
    };
    let sc = sidecar_for_record(&rec, &sidecar_url(&rec), &rec.name, rec.size, rec.validator.clone());
    assert_eq!(sc.origin.as_deref(), Some("youtube:abc|1080|mp4"));
    assert_eq!(sc.url, "https://cdn.example.test/v.mp4");
    assert!(!sc.url.contains("SECRET_TOKEN"));

    let empty_origin = DlRecord { video: Some(VideoMark { origin: String::new(), key: "1080".into(), ..Default::default() }), ..rec.clone() };
    assert_eq!(sidecar_for_record(&empty_origin, &sidecar_url(&empty_origin), &empty_origin.name, empty_origin.size, None).origin, None);

    let plain = DlRecord { video: None, ..rec };
    assert_eq!(sidecar_for_record(&plain, &sidecar_url(&plain), &plain.name, plain.size, None).origin, None);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn prepare_part_and_write_record_sidecar_persist_video_origin() {
    let dir = tmp("prepare-and-pause");
    let d = build(&dir);

    let video_rec = DlRecord {
        id: "dl_vid".into(),
        url: "https://cdn.example.test/video.mp4?sig=TOP_SECRET".into(),
        name: "clip.mp4".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(8192),
        validator: Some("\"v1\"".into()),
        resumable: true,
        video: Some(video_mark("youtube:vid1", "1080|mp4")),
        ..DlRecord::default()
    };
    let plain_rec = DlRecord {
        id: "dl_plain".into(),
        url: "https://cdn.example.test/file.bin?sig=SECRET".into(),
        name: "file.bin".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(4096),
        validator: Some("\"p1\"".into()),
        resumable: true,
        video: None,
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_vid".into(), Live::default());
        inner.records.insert("dl_vid".into(), video_rec);
        inner.live.insert("dl_plain".into(), Live::default());
        inner.records.insert("dl_plain".into(), plain_rec);
    }

    // Initial part setup writes Sidecar.origin for the video and omits it for the plain link.
    let (_vf, held) = d.prepare_part("dl_vid").unwrap();
    assert_eq!(held, 0);
    let vid_side = Sidecar::load(&sidecar_path(&dir, "clip.mp4")).expect("video sidecar after prepare_part");
    assert_eq!(vid_side.origin.as_deref(), Some("youtube:vid1|1080|mp4"));
    assert_eq!(vid_side.url, "https://cdn.example.test/video.mp4");

    let (_pf, _) = d.prepare_part("dl_plain").unwrap();
    let plain_side = Sidecar::load(&sidecar_path(&dir, "file.bin")).expect("plain sidecar after prepare_part");
    assert_eq!(plain_side.origin, None);

    // Pause/shutdown flush via write_record_sidecar preserves Sidecar.origin and updates held.
    {
        let mut inner = d.inner.lock();
        inner.records.get_mut("dl_vid").unwrap().held = 2048;
        let rec = inner.records.get("dl_vid").unwrap().clone();
        let live = inner.live.get("dl_vid").unwrap();
        write_record_sidecar(&rec, live);

        inner.records.get_mut("dl_plain").unwrap().held = 1024;
        let prec = inner.records.get("dl_plain").unwrap().clone();
        let plive = inner.live.get("dl_plain").unwrap();
        write_record_sidecar(&prec, plive);
    }
    let vid_flushed = Sidecar::load(&sidecar_path(&dir, "clip.mp4")).expect("video sidecar after pause flush");
    assert_eq!(vid_flushed.origin.as_deref(), Some("youtube:vid1|1080|mp4"));
    assert_eq!(vid_flushed.resume_offset(), 2048);

    let plain_flushed = Sidecar::load(&sidecar_path(&dir, "file.bin")).expect("plain sidecar after pause flush");
    assert_eq!(plain_flushed.origin, None);
    assert_eq!(plain_flushed.resume_offset(), 1024);

    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stream_body_flush_persists_video_origin() {
    let data = payload(64 * 1024);
    let cut_at = 24 * 1024;
    let port = serve_video(data.clone(), cut_at, Arc::new(AtomicBool::new(false))).await;
    let dir = tmp("stream-flush");
    let d = build(&dir);

    let url = format!("http://127.0.0.1:{port}/cut-mid.mp4?sig=STREAM_SECRET");
    let rec = DlRecord {
        id: "dl_stream".into(),
        url: url.clone(),
        name: "streamed.mp4".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(data.len() as u64),
        validator: Some("\"v1\"".into()),
        resumable: true,
        video: Some(video_mark("youtube:str1", "1080|mp4")),
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_stream".into(), Live::default());
        inner.records.insert("dl_stream".into(), rec);
    }

    let (file, held) = d.prepare_part("dl_stream").unwrap();
    assert_eq!(held, 0);
    let resp = reqwest::Client::new().get(&url).send().await.unwrap();
    let mut clock = StallClock::new(Instant::now());
    let outcome = d.stream_body_with_base("dl_stream", resp, &file, 0, Some(data.len() as u64), &mut clock, 0).await;
    match outcome {
        Streamed::Broken(written) => assert_eq!(written, cut_at as u64),
        Streamed::Done(_) => panic!("expected broken stream after partial write, got Done"),
        Streamed::Stalled(_) => panic!("expected broken stream after partial write, got Stalled"),
        Streamed::Stopped => panic!("expected broken stream after partial write, got Stopped"),
    }

    let side = Sidecar::load(&sidecar_path(&dir, "streamed.mp4")).expect("sidecar after stream_body flush");
    assert_eq!(side.origin.as_deref(), Some("youtube:str1|1080|mp4"));
    assert_eq!(side.resume_offset(), cut_at as u64);
    assert!(!side.url.contains("STREAM_SECRET"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn run_parts_flush_persists_video_origin() {
    let total = 2 * 1024 * 1024usize;
    let data = payload(total);
    let stall = Arc::new(AtomicBool::new(true));
    let port = serve_video(data, total, stall.clone()).await;
    let dir = tmp("segments-flush");
    let d = build(&dir);

    let url = format!("http://127.0.0.1:{port}/stall-parts.mp4?sig=SEG_SECRET");
    let rec = DlRecord {
        id: "dl_seg".into(),
        url: url.clone(),
        name: "split.mp4".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(total as u64),
        validator: Some("\"v1\"".into()),
        resumable: true,
        parts_ok: true,
        segments: 2,
        video: Some(video_mark("youtube:seg1", "1080|mp4")),
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_seg".into(), Live::default());
        inner.records.insert("dl_seg".into(), rec);
    }

    let segs = segments::plan_split(total as u64, 2);
    let client = reqwest::Client::new();
    let d_run = d.clone();
    let handle = tokio::spawn(async move {
        d_run.run_parts("dl_seg", &client, segs, true, "127.0.0.1", false).await
    });

    // Wait until run_parts has written the initial split sidecar on disk, then pause it.
    let side_p = sidecar_path(&dir, "split.mp4");
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if Sidecar::load(&side_p).is_some_and(|s| s.is_split()) {
            break;
        }
        assert!(Instant::now() < deadline, "timed out waiting for split sidecar");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    let initial_side = Sidecar::load(&side_p).expect("split sidecar on disk");
    assert!(initial_side.is_split());
    assert_eq!(initial_side.origin.as_deref(), Some("youtube:seg1|1080|mp4"));
    assert!(!initial_side.url.contains("SEG_SECRET"));

    // Pausing invokes Effect::FlushSidecar -> write_record_sidecar; origin must stay intact.
    let _ = d.pause("dl_seg");
    let _ = tokio::time::timeout(Duration::from_secs(5), handle).await;
    let paused_side = Sidecar::load(&side_p).expect("split sidecar after pause");
    assert!(paused_side.is_split());
    assert_eq!(paused_side.origin.as_deref(), Some("youtube:seg1|1080|mp4"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn refresh_url_overlap_flush_preserves_video_origin() {
    let data = payload(8192);
    let held = 4096usize;
    let port = serve_video(data.clone(), held, Arc::new(AtomicBool::new(false))).await;
    let dir = tmp("refresh-origin");
    let d = build(&dir);

    std::fs::write(part_path(&dir, "clip.mp4"), &data[..held]).unwrap();
    let rec = DlRecord {
        id: "dl_ref".into(),
        url: format!("http://127.0.0.1:{port}/video-v1.mp4?sig=OLD_SECRET"),
        name: "clip.mp4".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Paused(PauseReason::User),
        paused_tag: Some("user".into()),
        size: Some(data.len() as u64),
        held: held as u64,
        validator: Some("\"v1\"".into()),
        resumable: true,
        video: Some(video_mark("youtube:ref1", "1080|mp4")),
        ..DlRecord::default()
    };
    let mut initial = sidecar_for_record(&rec, &sidecar_url(&rec), &rec.name, rec.size, rec.validator.clone());
    initial.set_single_pos(held as u64);
    initial.save(&sidecar_path(&dir, "clip.mp4")).unwrap();
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_ref".into(), Live::default());
        inner.records.insert("dl_ref".into(), rec);
    }

    // Refresh with a rotated signed URL and new validator ("v2"): overlap matches and apply_new_link rewrites the sidecar.
    let new_url = format!("http://127.0.0.1:{port}/video-v2.mp4?sig=NEW_SECRET");
    d.refresh_url("dl_ref", &new_url, r#"{"allow_lan":true}"#).await.unwrap();

    let side = Sidecar::load(&sidecar_path(&dir, "clip.mp4")).expect("sidecar after refresh_url");
    assert_eq!(side.origin.as_deref(), Some("youtube:ref1|1080|mp4"));
    assert_eq!(side.validator.as_deref(), Some("\"v2\""));
    assert_eq!(side.resume_offset(), held as u64);
    assert!(!side.url.contains("NEW_SECRET"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn re_add_partial_single_file_video_with_rotated_signed_url_holds_and_rejects_mismatches() {
    let data = payload(96 * 1024);
    let cut_at = 40 * 1024;
    let port = serve_video(data.clone(), cut_at, Arc::new(AtomicBool::new(false))).await;
    let dir = tmp("readd-video");
    let d = build(&dir);

    // 1. First download writes partial bytes and flushes sidecar via prepare_part + stream_body_with_base.
    let url_v1 = format!("http://127.0.0.1:{port}/cut-mid.mp4?sig=FIRST_SIGN");
    let first_rec = DlRecord {
        id: "dl_first".into(),
        url: url_v1.clone(),
        name: "talk.mp4".into(),
        folder: dir.to_string_lossy().into_owned(),
        state: State::Downloading,
        size: Some(data.len() as u64),
        validator: Some("\"v1\"".into()),
        resumable: true,
        video: Some(video_mark("youtube:talk42", "1080|mp4")),
        ..DlRecord::default()
    };
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_first".into(), Live::default());
        inner.records.insert("dl_first".into(), first_rec);
    }
    let (file, _) = d.prepare_part("dl_first").unwrap();
    let resp = reqwest::Client::new().get(&url_v1).send().await.unwrap();
    let mut clock = StallClock::new(Instant::now());
    let _ = d.stream_body_with_base("dl_first", resp, &file, 0, Some(data.len() as u64), &mut clock, 0).await;

    // Simulate user removing the download while keeping partial files on disk.
    {
        let mut inner = d.inner.lock();
        inner.records.remove("dl_first");
        inner.live.remove("dl_first");
    }

    let client = reqwest::Client::new();
    let url_v2 = format!("http://127.0.0.1:{port}/video-v2.mp4?sig=ROTATED_SIGN");
    let reply_v2 = ProbeReply {
        final_url: url_v2.clone(),
        name: "talk.mp4".into(),
        content_type: Some("video/mp4".into()),
        ranges_ok: true,
        info: ProbeInfo { size: Some(data.len() as u64), validator: Some("\"v2\"".into()), resumable: true, probe_was_206: true },
    };

    // 2. Re-adding the same video at a different quality must NOT adopt the partial file.
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_diff_q".into(), Live::default());
        inner.records.insert(
            "dl_diff_q".into(),
            DlRecord {
                id: "dl_diff_q".into(),
                url: url_v2.clone(),
                folder: dir.to_string_lossy().into_owned(),
                video: Some(video_mark("youtube:talk42", "720|mp4")),
                ..DlRecord::default()
            },
        );
    }
    assert!(matches!(d.inspect_link("dl_diff_q", &client, &reply_v2, "talk.mp4").await, Inspect::Fresh));

    // 3. Adding a plain link with the same filename must NOT adopt the partial video file.
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_plain".into(), Live::default());
        inner.records.insert(
            "dl_plain".into(),
            DlRecord {
                id: "dl_plain".into(),
                url: url_v2.clone(),
                folder: dir.to_string_lossy().into_owned(),
                video: None,
                ..DlRecord::default()
            },
        );
    }
    assert!(matches!(d.inspect_link("dl_plain", &client, &reply_v2, "talk.mp4").await, Inspect::Fresh));

    // 4. Re-adding the same video and quality with a rotated signed URL and new validator
    //    verifies the byte slice and holds with Kind::Part (own: true, checked: true).
    {
        let mut inner = d.inner.lock();
        inner.live.insert("dl_readd".into(), Live::default());
        inner.records.insert(
            "dl_readd".into(),
            DlRecord {
                id: "dl_readd".into(),
                url: url_v2.clone(),
                folder: dir.to_string_lossy().into_owned(),
                video: Some(video_mark("youtube:talk42", "1080|mp4")),
                ..DlRecord::default()
            },
        );
    }
    match d.inspect_link("dl_readd", &client, &reply_v2, "talk.mp4").await {
        Inspect::Hold(ex) => {
            assert_eq!(ex.kind, Kind::Part);
            assert!(ex.own);
            assert!(ex.checked);
            assert_eq!(ex.size, Some(data.len() as u64));
            assert_eq!(ex.tracks.len(), 1);
            assert_eq!(ex.tracks[0].role, "main");
            assert_eq!(ex.tracks[0].done, cut_at as u64);
            assert_eq!(ex.tracks[0].total, data.len() as u64);
            assert_eq!(ex.tracks[0].unit, TrackUnit::Bytes);
        }
        other => panic!("expected Inspect::Hold(Part), got {}", match other {
            Inspect::Fresh => "Fresh",
            Inspect::Different => "Different",
            Inspect::Adopt => "Adopt",
            Inspect::Hold(_) => "Hold",
        }),
    }

    // The sidecar validator was updated to the new link's validator while keeping origin intact.
    let updated_side = Sidecar::load(&sidecar_path(&dir, "talk.mp4")).expect("updated sidecar");
    assert_eq!(updated_side.origin.as_deref(), Some("youtube:talk42|1080|mp4"));
    assert_eq!(updated_side.validator.as_deref(), Some("\"v2\""));
    assert_eq!(updated_side.resume_offset(), cut_at as u64);

    // Continuing the held download resumes from the bytes already on disk (cut_at) rather than byte 0.
    {
        let mut inner = d.inner.lock();
        let r = inner.records.get_mut("dl_readd").unwrap();
        r.name = "talk.mp4".into();
        r.size = Some(data.len() as u64);
        r.validator = Some("\"v2\"".into());
        r.resumable = true;
    }
    let (_cont_file, cont_held) = d.prepare_part("dl_readd").unwrap();
    assert_eq!(cont_held, cut_at as u64);
    let cont_side = Sidecar::load(&sidecar_path(&dir, "talk.mp4")).expect("sidecar after continue prepare_part");
    assert_eq!(cont_side.origin.as_deref(), Some("youtube:talk42|1080|mp4"));
    assert_eq!(cont_side.resume_offset(), cut_at as u64);

    let _ = std::fs::remove_dir_all(&dir);
}
