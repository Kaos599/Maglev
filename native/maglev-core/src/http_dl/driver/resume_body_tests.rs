use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const ID: &str = "dl_resume";
const NAME: &str = "fixture.bin";
const ETAG: &str = "\"fixture\"";
/// A date the record knows to be older than the answer that named it (`DlRecord::date_strong`).
const SETTLED_DATE: &str = "Wed, 01 Jan 2025 06:07:08 GMT";
const PART: &[u8] = b"orig";
const BODY: &[u8] = b"original";

struct Fixture {
    dir: PathBuf,
    downloads: Arc<Downloads>,
    listener: TcpListener,
}

impl Fixture {
    async fn start(bounded: bool) -> Self {
        Self::with_validator(bounded, Some(ETAG)).await
    }

    async fn with_validator(bounded: bool, validator: Option<&str>) -> Self {
        Self::setup(bounded, validator, None).await
    }

    async fn setup(bounded: bool, validator: Option<&str>, share: Option<&str>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let host = if bounded { "googlevideo.com" } else { "127.0.0.1" };
        let local = format!("http://{host}:{}/videoplayback", addr.port());
        let url = if let Some(key) = share {
            share_link::test_first::serve(key, &local);
            format!("https://drive.google.com/file/d/{key}/view?usp=sharing")
        } else {
            local
        };
        let dir = std::env::temp_dir().join(format!("maglev-resume-body-{}-{}", std::process::id(), addr.port()));
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(part_path(&dir, NAME), PART).unwrap();
        let mut side = Sidecar::new(&url, NAME, Some(BODY.len() as u64), validator.map(str::to_owned));
        side.set_single_pos(PART.len() as u64);
        side.save(&sidecar_path(&dir, NAME)).unwrap();

        let downloads = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
        // Resolve even the production bounded-range host to the loopback fixture.
        let client = librqbit::maglev_tls::client_builder().no_proxy().resolve(host, addr).build().unwrap();
        downloads.clients.lock().insert((None, LanScope::for_host(&host_of(&url), false, &[]), true), Client::plain(client), 16);
        {
            let mut inner = downloads.inner.lock();
            inner.records.insert(ID.into(), DlRecord {
                id: ID.into(),
                validator_target: Some(target_key(&url)),
                url,
                folder: dir.to_string_lossy().into_owned(),
                name: NAME.into(),
                state: State::Downloading,
                size: Some(BODY.len() as u64),
                held: PART.len() as u64,
                validator: validator.map(str::to_owned),
                resumable: true,
                date_strong: validator == Some(SETTLED_DATE),
                ..DlRecord::default()
            });
            downloads.start_task(inner.live.entry(ID.into()).or_default(), ID, false);
        }
        Self { dir, downloads, listener }
    }

    async fn request(&self) -> (TcpStream, String) {
        tokio::time::timeout(Duration::from_secs(8), async {
            let (mut socket, _) = self.listener.accept().await.unwrap();
            let mut headers = Vec::new();
            while !headers.ends_with(b"\r\n\r\n") {
                headers.push(socket.read_u8().await.unwrap());
                assert!(headers.len() < 8192);
            }
            (socket, String::from_utf8(headers).unwrap().to_ascii_lowercase())
        }).await.expect("transfer request")
    }

    async fn ignored_range(&self, bounded: bool) -> TcpStream {
        let (mut socket, request) = self.request().await;
        let range = if bounded { "bytes=4-7" } else { "bytes=4-" };
        assert!(request.contains(&format!("\r\nrange: {range}\r\n")), "{request}");
        assert!(request.contains(&format!("\r\nif-range: {ETAG}\r\n")), "{request}");
        socket.write_all(format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nETag: {ETAG}\r\nConnection: close\r\n\r\n",
            BODY.len()
        ).as_bytes()).await.unwrap();
        socket
    }

    /// The record on disk once a pause has saved where it stopped: it does that after `pause` returned.
    fn saved(&self) -> Sidecar {
        super::super::tests::stop_saved(&self.downloads, ID);
        Sidecar::load(&sidecar_path(&self.dir, NAME)).unwrap()
    }

    fn assert_partial(&self) {
        let bytes = std::fs::read(part_path(&self.dir, NAME)).unwrap();
        let saved = self.saved().resume_offset();
        let held = self.downloads.update(ID, |r, _| r.held).unwrap();
        assert_eq!((bytes.as_slice(), saved, held), (PART, PART.len() as u64, PART.len() as u64));
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.downloads.remove(ID, false);
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn empty_reply_keeps_partial(bounded: bool) {
    let fixture = Fixture::start(bounded).await;
    fixture.ignored_range(bounded).await.shutdown().await.unwrap();
    let (_socket, retry) = fixture.request().await;
    fixture.downloads.pause(ID).unwrap();
    fixture.assert_partial();
    let range = if bounded { "bytes=4-7" } else { "bytes=4-" };
    assert!(retry.contains(&format!("\r\nrange: {range}\r\n")), "{retry}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn empty_single_resume_keeps_bytes_and_offset() {
    empty_reply_keeps_partial(false).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn empty_bounded_resume_keeps_bytes_and_offset() {
    empty_reply_keeps_partial(true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn nonempty_restart_finishes_from_the_same_response() {
    for bounded in [false, true] {
        let fixture = Fixture::start(bounded).await;
        let mut socket = fixture.ignored_range(bounded).await;
        socket.write_all(&BODY[..3]).await.unwrap();
        tokio::select! {
            _ = tokio::time::sleep(SPEED_QUIET + Duration::from_millis(100)) => {}
            request = fixture.request() => panic!("replacement opened a second GET: {}", request.1),
        }
        socket.write_all(&BODY[3..]).await.unwrap();
        socket.shutdown().await.unwrap();
        tokio::time::timeout(Duration::from_secs(8), async {
            while fixture.downloads.state_of(ID) != Some(State::Finished) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.expect("replacement should finish from the original response");
        assert_eq!(fixture.downloads.inner.lock().records[ID].notice.as_deref(), Some(WHOLE_FILE_NOTICE));
        assert_eq!(std::fs::read(final_path(&fixture.dir, NAME)).unwrap(), BODY);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn broken_replacement_resumes_from_bytes_delivered_on_the_first_get() {
    for bounded in [false, true] {
        let fixture = Fixture::start(bounded).await;
        let mut socket = fixture.ignored_range(bounded).await;
        socket.write_all(&BODY[..5]).await.unwrap();
        socket.shutdown().await.unwrap();

        let (retry_socket, retry) = fixture.request().await;
        let range = if bounded { "bytes=5-7" } else { "bytes=5-" };
        assert!(retry.contains(&format!("\r\nrange: {range}\r\n")), "{retry}");
        drop(retry_socket);
        let (_socket, retry) = fixture.request().await;
        assert!(retry.contains(&format!("\r\nrange: {range}\r\n")), "{retry}");
        fixture.downloads.pause(ID).unwrap();
        let bytes = std::fs::read(part_path(&fixture.dir, NAME)).unwrap();
        let side = fixture.saved();
        assert_eq!((&bytes[..5], side.resume_offset()), (&BODY[..5], 5));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stopping_while_first_byte_is_delayed_keeps_the_partial() {
    for bounded in [false, true] {
        for remove in [false, true] {
            let fixture = Fixture::start(bounded).await;
            let mut socket = fixture.ignored_range(bounded).await;
            fixture.downloads.update(ID, |_, live| live.bps = 123);
            tokio::select! {
                _ = async {
                    while fixture.downloads.update(ID, |_, live| live.bps) == Some(123) {
                        tokio::time::sleep(Duration::from_millis(10)).await;
                    }
                } => {}
                request = fixture.request() => panic!("quiet response opened a second GET: {}", request.1),
            }
            assert_eq!(fixture.downloads.state_of(ID), Some(State::Downloading));
            fixture.assert_partial();
            if remove {
                fixture.downloads.remove(ID, false).unwrap();
            } else {
                fixture.downloads.pause(ID).unwrap();
            }
            let _ = socket.write_all(BODY).await;
            let mut received = Vec::new();
            let _ = tokio::time::timeout(Duration::from_secs(2), socket.read_to_end(&mut received))
                .await.expect("stopped transfer should close its response");
            let bytes = std::fs::read(part_path(&fixture.dir, NAME)).unwrap();
            let side = fixture.saved();
            assert_eq!((bytes.as_slice(), side.resume_offset()), (PART, PART.len() as u64));
        }
    }
}

impl Fixture {
    /// Serve the bare-link overlap check, then a whole response without a length.
    async fn bare_response(&self, bytes: &[u8]) {
        let (mut check, request) = self.request().await;
        assert!(request.contains("range: bytes=0-3\r\n"), "{request}");
        check.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/8\r\nContent-Length: 4\r\nConnection: close\r\n\r\norig").await.unwrap();
        let (mut socket, request) = self.request().await;
        assert!(request.contains("range: bytes=4-7\r\n"), "{request}");
        let mut response = b"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n".to_vec();
        response.extend_from_slice(bytes);
        socket.write_all(&response).await.unwrap();
        socket.shutdown().await.unwrap();
    }

    async fn wait_for_stop(&self) {
        tokio::time::timeout(Duration::from_secs(4), async {
            while matches!(self.downloads.state_of(ID), Some(State::Downloading | State::Verifying)) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.expect("transfer should stop");
    }
}

impl Fixture {
    /// Answers the resume with the bytes that are missing, in a chunked body that breaks off instead of ending.
    async fn rest_that_breaks_off(&self) {
        let (mut socket, request) = self.request().await;
        assert!(request.contains("\r\nrange: bytes=4-\r\n"), "{request}");
        socket.write_all(format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes 4-7/8\r\nETag: {ETAG}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n4\r\ninal\r\n"
        ).as_bytes()).await.unwrap();
        socket.shutdown().await.unwrap();
    }

    fn finished_bytes(&self) -> Option<Vec<u8>> {
        std::fs::read(final_path(&self.dir, NAME)).ok()
    }
}

// The bytes of a failed sync may be gone from the part file, and only a new request brings them back. The transfer stops
// at once, and the next one asks for everything since the older record again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_failed_sync_stops_the_transfer_and_the_next_one_fetches_those_bytes_again() {
    let fixture = Fixture::start(false).await;
    *fixture.downloads.sync_fails_test.lock() = Some(libc::ENOSPC);
    fixture.rest_that_breaks_off().await;
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(fixture.saved().resume_offset(), 4);
    fixture.downloads.dispatch(ID, Event::GovClear(PauseReason::Storage));
    fixture.downloads.dispatch(ID, Event::SlotFree { gov_allows: true });
    let (mut socket, request) = fixture.request().await;
    assert!(request.contains("\r\nrange: bytes=4-\r\n"), "{request}");
    socket.write_all(format!(
        "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes 4-7/8\r\nContent-Length: 4\r\nETag: {ETAG}\r\nConnection: close\r\n\r\ninal"
    ).as_bytes()).await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Finished));
    assert_eq!(fixture.finished_bytes().as_deref(), Some(BODY));
}

// Every byte came and then the connection broke, so the next request is answered 416. That is the end of the download
// like any other: finished once its last sync worked, and stopped with the storage's error when it did not.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_416_for_a_whole_file_finishes_it_only_after_its_last_sync() {
    for fails in [false, true] {
        let fixture = Fixture::start(false).await;
        fixture.rest_that_breaks_off().await;
        let (mut socket, request) = fixture.request().await;
        assert!(request.contains("\r\nrange: bytes=8-\r\n"), "{request}");
        *fixture.downloads.sync_fails_test.lock() = fails.then_some(libc::EIO);
        socket.write_all(b"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */8\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
        fixture.wait_for_stop().await;
        let want = if fails { State::Error(DlError::StorageUnavailable) } else { State::Finished };
        assert_eq!(fixture.downloads.state_of(ID), Some(want));
        assert_eq!(fixture.finished_bytes().as_deref(), (!fails).then_some(BODY));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn oversized_first_chunk_keeps_partial() {
    let fixture = Fixture::with_validator(true, None).await;
    fixture.bare_response(b"original!").await;
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::FileChanged)));
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn storage_rejection_keeps_partial() {
    let fixture = Fixture::start(false).await;
    let mut socket = fixture.ignored_range(false).await;
    *fixture.downloads.space_test.lock() = Some(Space { free: 0, total: 1024 });
    socket.write_all(BODY).await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Paused(PauseReason::Storage)));
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn short_whole_response_charges_backoff_before_rechecking() {
    let fixture = Fixture::with_validator(true, None).await;
    fixture.bare_response(b"ori").await;
    // Sample the file and its resume record during the real backoff. Pausing here
    // would itself save the in-memory count and hide a missing EOF checkpoint.
    tokio::select! {
        _ = async {
            while fixture.downloads.update(ID, |r, l| (r.held, l.stalled)) != Some((3, true)) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        } => {}
        request = fixture.request() => panic!("request before backoff: {}", request.1),
    }
    let part = std::fs::read(part_path(&fixture.dir, NAME)).unwrap();
    let saved = Sidecar::load(&sidecar_path(&fixture.dir, NAME)).unwrap();
    assert_eq!((&part[..3], saved.resume_offset()), (&b"ori"[..], 3));
    let (_socket, request) = fixture.request().await;
    let charged = fixture.downloads.update(ID, |_, l| l.stalls + l.attempts).unwrap();
    assert_eq!(charged, 1, "{request}");
    assert!(request.contains("range: bytes=0-2\r\n"), "{request}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pause_and_resume_during_staging_invalidates_the_old_task() {
    let fixture = Fixture::start(false).await;
    let mut socket = fixture.ignored_range(false).await;
    let downloads = fixture.downloads.clone();
    let (sent, received) = tokio::sync::oneshot::channel();
    fixture.downloads.in_side_gap(move || {
        downloads.pause(ID).unwrap();
        downloads.resume(ID).unwrap();
        sent.send(()).unwrap();
    });
    socket.write_all(BODY).await.unwrap();
    tokio::time::timeout(Duration::from_secs(4), received).await.unwrap().unwrap();
    let (_socket, request) = fixture.request().await;
    assert!(request.contains("range: bytes=4-\r\n"), "{request}");
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_restart_beaten_by_a_newer_record_writes_nothing_under_the_same_task() {
    let fixture = Fixture::start(false).await;
    let mut socket = fixture.ignored_range(false).await;
    let turn = fixture.downloads.inner.lock().live[ID].turn.clone();
    let downloads = fixture.downloads.clone();
    let (sent, received) = tokio::sync::oneshot::channel();
    // The task still owns the transfer, so only the answer of `restart_whole` tells it to stop.
    fixture.downloads.in_side_gap(move || {
        downloads.update(ID, |_, live| live.sidecar_changed());
        sent.send(()).unwrap();
    });
    socket.write_all(b"REPLACED").await.unwrap();
    tokio::time::timeout(Duration::from_secs(4), received).await.unwrap().unwrap();
    let _ended = tokio::time::timeout(Duration::from_secs(8), turn.lock()).await.expect("the task should end");
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn tight_space_counts_only_the_committed_prefix() {
    use crate::storage_guard::RESERVE_FLOOR_BYTES;
    for free in [3, 4] {
        let fixture = Fixture::start(false).await;
        let mut socket = fixture.ignored_range(false).await;
        let part = part_path(&fixture.dir, NAME);
        let file = OpenOptions::new().write(true).open(&part).unwrap();
        file.set_len(BODY.len() as u64).unwrap();
        *fixture.downloads.space_test.lock() = Some(Space { free: RESERVE_FLOOR_BYTES + free, total: 2 * RESERVE_FLOOR_BYTES });
        socket.write_all(BODY).await.unwrap();
        fixture.wait_for_stop().await;
        if free == 3 {
            assert_eq!(fixture.downloads.state_of(ID), Some(State::Paused(PauseReason::Storage)));
            assert_eq!(&std::fs::read(&part).unwrap()[..4], PART);
            assert_eq!(fixture.saved().resume_offset(), 4);
        } else {
            assert_eq!(fixture.downloads.state_of(ID), Some(State::Finished));
            assert_eq!(std::fs::read(final_path(&fixture.dir, NAME)).unwrap(), BODY);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn failed_resize_restores_original_sidecar() {
    let fixture = Fixture::start(false).await;
    let (_socket, _) = fixture.request().await;
    let file = File::open(part_path(&fixture.dir, NAME)).unwrap();
    let owner = fixture.downloads.inner.lock().live[ID].task.as_ref().unwrap().id();
    let before = std::fs::read(sidecar_path(&fixture.dir, NAME)).unwrap();
    assert!(fixture.downloads.restart_whole(ID, owner, &file, Some(8), 4).is_err());
    assert_eq!(std::fs::read(sidecar_path(&fixture.dir, NAME)).unwrap(), before);
    fixture.assert_partial();
    assert!(fixture.downloads.inner.lock().records[ID].notice.is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn staged_offsets_are_distinct_and_success_rejects_an_old_ticket() {
    let fixture = Fixture::start(false).await;
    let mut socket = fixture.ignored_range(false).await;
    let path = sidecar_path(&fixture.dir, NAME);
    let previous = Sidecar::load(&path).unwrap();
    let (ticket, ()) = fixture.downloads.side_ticket(ID, |_| ()).unwrap();
    let dir = fixture.dir.clone();
    let (send, receive) = tokio::sync::oneshot::channel();
    fixture.downloads.in_side_gap(move || {
        let mut offsets: Vec<_> = std::fs::read_dir(dir).unwrap()
            .filter_map(|entry| {
                let path = entry.unwrap().path();
                if path.extension()?.to_str()? != "tmp" { return None; }
                Some(Sidecar::load(&path)?.resume_offset())
            }).collect();
        offsets.sort_unstable();
        send.send(offsets).unwrap();
    });
    socket.write_all(&BODY[..2]).await.unwrap();
    assert_eq!(tokio::time::timeout(Duration::from_secs(4), receive).await.unwrap().unwrap(), [0, 4]);
    tokio::time::timeout(Duration::from_secs(4), async {
        while fixture.downloads.inner.lock().records[ID].held != 0 {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.unwrap();
    assert!(!fixture.downloads.save_side(ID, ticket, &previous, &path));
    assert_eq!(Sidecar::load(&path).unwrap().resume_offset(), 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pause_after_publish_stops_buffered_writes() {
    let fixture = Fixture::start(false).await;
    let mut socket = fixture.ignored_range(false).await;
    let downloads = fixture.downloads.clone();
    let turn = downloads.inner.lock().live[ID].turn.clone();
    let (send, receive) = tokio::sync::oneshot::channel();
    fixture.downloads.in_side_gap(move || {
        let running = downloads.clone();
        downloads.in_side_gap(move || {
            running.pause(ID).unwrap();
            send.send(()).unwrap();
        });
    });
    socket.write_all(BODY).await.unwrap();
    tokio::time::timeout(Duration::from_secs(8), receive).await.unwrap().unwrap();
    let _finished = tokio::time::timeout(Duration::from_secs(8), turn.lock()).await.unwrap();
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Paused(PauseReason::User)));
    assert_eq!(std::fs::read(part_path(&fixture.dir, NAME)).unwrap(), b"orig\0\0\0\0");
    assert_eq!(fixture.saved().resume_offset(), 0);
}

impl Fixture {
    /// A share read resolves a fresh address, separate from the later request for bytes.
    async fn share_read(&self, generation: u32) {
        let (mut socket, request) = self.request().await;
        assert!(request.contains(&format!("?gen={generation} ")), "{request}");
        assert!(!request.contains("\r\nrange:"), "{request}");
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Disposition: attachment; filename=\"fixture.bin\"\r\nContent-Type: application/octet-stream\r\nContent-Length: 8\r\nConnection: close\r\n\r\noriginal").await.unwrap();
    }

    async fn expire(&self, generation: u32) {
        let (mut socket, request) = self.request().await;
        assert!(request.contains(&format!("?gen={generation} ")), "{request}");
        assert!(request.contains("range: bytes=4-\r\n"), "{request}");
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 4\r\nConnection: close\r\n\r\npage").await.unwrap();
    }

    /// Wait for a committed report across the real reporting interval before disconnecting.
    async fn replay(&self, from: usize, to: usize) {
        let (mut socket, request) = self.request().await;
        assert!(request.contains(&format!("range: bytes={from}-\r\n")), "{request}");
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 8\r\nETag: \"fixture\"\r\nConnection: close\r\n\r\no").await.unwrap();
        tokio::time::timeout(Duration::from_secs(8), async {
            while self.downloads.inner.lock().records[ID].held != 0 {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            tokio::time::sleep(REPORT_EVERY + Duration::from_millis(50)).await;
            socket.write_all(&BODY[1..to]).await.unwrap();
            while self.downloads.inner.lock().records[ID].held != to as u64 {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.expect("prefix report");
        socket.shutdown().await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn equal_replacement_on_fresh_address_allows_another_refresh() {
    let fixture = Fixture::setup(false, Some(ETAG), Some("resumeEqualPrefix01")).await;
    fixture.share_read(1).await;
    fixture.expire(1).await;
    fixture.share_read(2).await;
    fixture.replay(4, 4).await;
    fixture.expire(2).await;
    fixture.share_read(3).await;
    let mut socket = fixture.ignored_range(false).await;
    socket.write_all(BODY).await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(std::fs::read(final_path(&fixture.dir, NAME)).unwrap(), BODY);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn empty_replacement_on_fresh_address_cannot_refresh_again() {
    let fixture = Fixture::setup(false, Some(ETAG), Some("resumeEmptyPrefix01")).await;
    fixture.share_read(1).await;
    fixture.expire(1).await;
    fixture.share_read(2).await;
    fixture.ignored_range(false).await.shutdown().await.unwrap();
    fixture.expire(2).await;
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::ShareChanged)));
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn repeated_reports_at_the_peak_exhaust_network_retries() {
    let fixture = Fixture::start(false).await;
    // A one-byte limit makes the stall floor zero. Seed the final retry to avoid minutes of backoff.
    fixture.downloads.update(ID, |rec, live| {
        rec.down_limit_bps = 1;
        live.attempts = MAX_ATTEMPTS;
    });
    fixture.replay(4, 4).await;
    assert_eq!(fixture.downloads.update(ID, |_, l| l.attempts), Some(MAX_ATTEMPTS));
    tokio::time::timeout(Duration::from_secs(10), async {
        while fixture.downloads.state_of(ID) == Some(State::Downloading) {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.unwrap();
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::Network)));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shorter_then_equal_reports_keep_the_budget_until_new_bytes() {
    let fixture = Fixture::start(false).await;
    fixture.downloads.update(ID, |_, live| live.attempts = 3);
    fixture.replay(4, 2).await;
    assert_eq!(fixture.downloads.update(ID, |_, l| l.attempts), Some(3));
    fixture.replay(2, 4).await;
    assert_eq!(fixture.downloads.update(ID, |_, l| l.attempts), Some(3));
    fixture.replay(4, 5).await;
    assert_eq!(fixture.downloads.update(ID, |_, l| l.attempts), Some(0));
    assert!(fixture.downloads.update(ID, |_, l| l.stalls).unwrap() >= 2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn replaying_a_reported_prefix_twice_exhausts_the_remaining_stall_budget() {
    let fixture = Fixture::start(false).await;
    fixture.replay(4, 4).await;
    // Skip the intervening exponential sleeps after observing one real stall retry.
    let (mut socket, request) = fixture.request().await;
    assert!(request.contains("range: bytes=4-\r\n"));
    fixture.downloads.update(ID, |_, live| {
        assert_eq!(live.stalls, 1);
        live.stalls = MAX_STALL_ATTEMPTS;
    });
    socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nETag: \"fixture\"\r\nConnection: close\r\n\r\no").await.unwrap();
    tokio::time::sleep(REPORT_EVERY + Duration::from_millis(100)).await;
    socket.write_all(b"rig").await.unwrap();
    socket.shutdown().await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::Stalled)));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn healthy_replay_window_does_not_forgive_stalls_until_progress() {
    let fixture = Fixture::start(false).await;
    let (_socket, _) = fixture.request().await;
    fixture.downloads.update(ID, |_, live| live.stalls = 2);
    for advanced in [false, true] {
        let now = Instant::now();
        let mut clock = StallClock::new(now - Duration::from_secs(61));
        clock.on_bytes(now, 1024 * 1024);
        assert!(!fixture.downloads.check_body_stall(ID, 0, &mut clock, advanced));
        let stalls = fixture.downloads.update(ID, |_, l| l.stalls);
        assert_eq!(stalls, Some(if advanced { 0 } else { 2 }));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pause_during_short_eof_checkpoint_keeps_the_written_prefix() {
    let fixture = Fixture::with_validator(true, None).await;
    let downloads = fixture.downloads.clone();
    let turn = downloads.inner.lock().live[ID].turn.clone();
    let (send, receive) = tokio::sync::oneshot::channel();
    // Arm the checkpoint hook after the two restart publication hooks.
    fixture.downloads.in_side_gap(move || {
        let publishing = downloads.clone();
        downloads.in_side_gap(move || {
            let running = publishing.clone();
            publishing.in_side_gap(move || {
                running.pause(ID).unwrap();
                send.send(()).unwrap();
            });
        });
    });
    fixture.bare_response(b"ori").await;
    tokio::time::timeout(Duration::from_secs(8), receive).await.unwrap().unwrap();
    let _finished = tokio::time::timeout(Duration::from_secs(8), turn.lock()).await.unwrap();
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Paused(PauseReason::User)));
    assert_eq!(fixture.downloads.update(ID, |rec, _| rec.held), Some(3));
    assert_eq!(fixture.saved().resume_offset(), 3);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_same_second_revision_never_appends_to_a_date_only_checkpoint() {
    const DATE: &str = "Mon, 01 Jan 2024 00:00:00 GMT";
    let fixture = Fixture::with_validator(false, Some(DATE)).await;
    let (mut socket, request) = fixture.request().await;
    assert!(!request.contains("range:"), "{request}");
    socket.write_all(format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 8\r\nETag: W/\"new\"\r\nLast-Modified: {DATE}\r\nConnection: close\r\n\r\nrevision"
    ).as_bytes()).await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Finished));
    assert_eq!(fixture.finished_bytes().as_deref(), Some(&b"revision"[..]));

    // YouTube's files never come in one long request, so there the saved bytes tell the revisions apart.
    let fixture = Fixture::with_validator(true, Some(DATE)).await;
    let (mut look, request) = fixture.request().await;
    assert!(request.contains("range: bytes=0-3\r\n"), "{request}");
    look.write_all(format!(
        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/8\r\nLast-Modified: {DATE}\r\nContent-Length: 4\r\nConnection: close\r\n\r\nrevi"
    ).as_bytes()).await.unwrap();
    fixture.wait_for_stop().await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::FileChanged)));
    fixture.assert_partial();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_date_only_media_link_can_request_one_whole_bounded_body() {
    const DATE: &str = "Mon, 01 Jan 2024 00:00:00 GMT";
    let fixture = Fixture::with_validator(true, Some(DATE)).await;
    let (_socket, resume) = fixture.request().await;
    assert!(resume.contains("range: bytes=0-3\r\n"), "the saved bytes are compared first: {resume}");
    let client = fixture.downloads.client_for_id(ID).unwrap();
    let (builder, _, ranged, _, _, chunked) = fixture.downloads.build_get(ID, &client, 4).unwrap();
    let req = builder.build().unwrap();
    assert_eq!(req.headers()[RANGE], "bytes=4-7");
    assert!(ranged && chunked && !req.headers().contains_key(IF_RANGE));
    let (builder, _, append, _, _, chunked) = fixture.downloads.build_get(ID, &client, 0).unwrap();
    let req = builder.build().unwrap();
    assert_eq!(req.headers()[RANGE], "bytes=0-7");
    assert!(!append && !chunked);
}

/// The link leads to another signed target with the same strong ETag and size. `saved`: what that target has where the part
/// file holds bytes already.
async fn resume_on_another_target(saved: &[u8]) -> Fixture {
    let fixture = Fixture::start(false).await;
    let (mut first, _) = fixture.request().await;
    first.write_all(b"HTTP/1.1 302 Found\r\nLocation: /videoplayback?other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
    let (mut next, request) = fixture.request().await;
    assert!(request.starts_with("get /videoplayback?other "));
    assert!(request.contains("range: bytes=4-\r\n"));
    next.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/8\r\nETag: \"fixture\"\r\nContent-Length: 4\r\nConnection: close\r\n\r\ninal").await.unwrap();
    let (mut look, request) = fixture.request().await;
    assert!(request.starts_with("get /videoplayback?other ") && request.contains("range: bytes=0-3\r\n"), "{request}");
    look.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/8\r\nETag: \"fixture\"\r\nContent-Length: 4\r\nConnection: close\r\n\r\n").await.unwrap();
    look.write_all(saved).await.unwrap();
    fixture.wait_for_stop().await;
    fixture
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn equal_tag_on_another_target_with_other_bytes_cannot_extend_a_saved_prefix() {
    let fixture = resume_on_another_target(b"xxxx").await;
    assert_eq!(fixture.downloads.state_of(ID), Some(State::Error(DlError::FileChanged)));
    fixture.assert_partial();
    assert!(!final_path(&fixture.dir, NAME).exists());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_signed_target_with_the_same_bytes_goes_on_from_the_saved_prefix() {
    let fixture = resume_on_another_target(PART).await;
    assert_eq!(fixture.finished_bytes().as_deref(), Some(BODY));
}

/// Every address serves one request, so the comparison is refused. The next range begins with the saved bytes, and `body` is what
/// that address has from the second byte on.
async fn resume_on_addresses_good_for_one_request(body: &[u8]) -> Fixture {
    let fixture = Fixture::start(false).await;
    let (mut link, _) = fixture.request().await;
    link.write_all(b"HTTP/1.1 302 Found\r\nLocation: /videoplayback?id=2\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
    let (mut first, request) = fixture.request().await;
    assert!(request.contains("range: bytes=4-\r\n"), "{request}");
    first.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/8\r\nETag: \"fixture\"\r\nContent-Length: 4\r\nConnection: close\r\n\r\ninal").await.unwrap();
    let (mut look, request) = fixture.request().await;
    assert!(request.contains("range: bytes=0-3\r\n"), "{request}");
    look.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
    let (mut link, _) = fixture.request().await;
    link.write_all(b"HTTP/1.1 302 Found\r\nLocation: /videoplayback?id=3\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
    let (mut next, request) = fixture.request().await;
    assert!(request.starts_with("get /videoplayback?id=3 ") && request.contains("range: bytes=1-\r\n"), "{request}");
    next.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 1-7/8\r\nETag: \"fixture\"\r\nContent-Length: 7\r\nConnection: close\r\n\r\n").await.unwrap();
    next.write_all(body).await.unwrap();
    fixture.wait_for_stop().await;
    fixture
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_address_good_for_one_request_proves_itself_with_the_bytes_before_the_gap() {
    let same = resume_on_addresses_good_for_one_request(b"riginal").await;
    assert_eq!(same.finished_bytes().as_deref(), Some(BODY));
    let other = resume_on_addresses_good_for_one_request(b"rixinal").await;
    assert_eq!(other.downloads.state_of(ID), Some(State::Error(DlError::FileChanged)));
    other.assert_partial();
}

/// A fresh signature, or a query that an older record never saved, is no other target: the rest joins with no further request.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_target_that_differs_in_its_signature_needs_no_comparison() {
    let query = "?id=1&Expires=2&Signature=b";
    for older in [false, true] {
        let fixture = Fixture::start(false).await;
        let (mut first, _) = fixture.request().await;
        let url = fixture.downloads.update(ID, |r, _| r.url.clone()).unwrap();
        let before = if older { None } else { Some(target_key(&format!("{url}?id=1&Expires=1&Signature=a"))) };
        fixture.downloads.update(ID, |r, _| {
            r.final_url = Some(r.url.clone());
            r.validator_target = before;
        });
        first.write_all(format!("HTTP/1.1 302 Found\r\nLocation: /videoplayback{query}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
        let (mut next, request) = fixture.request().await;
        assert!(request.contains("range: bytes=4-\r\n"), "{request}");
        next.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/8\r\nETag: \"fixture\"\r\nContent-Length: 4\r\nConnection: close\r\n\r\ninal").await.unwrap();
        fixture.wait_for_stop().await;
        assert_eq!(fixture.finished_bytes().as_deref(), Some(BODY), "older: {older}");
        let after = fixture.downloads.update(ID, |r, _| r.validator_target).unwrap();
        assert_eq!(after, Some(target_key(&format!("{url}{query}"))), "older: {older}");
    }
}

/// A tag without quotes is no proof in `If-Range`, so its bytes are compared before the resume and again at the end.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_unquoted_tag_resumes_by_comparing_the_bytes() {
    let fixture = Fixture::with_validator(false, Some("bare-tag")).await;
    for (range, span, body) in [("bytes=0-3", "0-3", "orig"), ("bytes=4-", "4-7", "inal"), ("bytes=0-7", "0-7", "original")] {
        let (mut socket, request) = fixture.request().await;
        assert!(request.contains(&format!("\r\nrange: {range}\r\n")) && !request.contains("if-range"), "{request}");
        socket.write_all(format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {span}/8\r\nETag: bare-tag\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()
        ).as_bytes()).await.unwrap();
    }
    fixture.wait_for_stop().await;
    assert_eq!(fixture.finished_bytes().as_deref(), Some(BODY));
}

/// A server with only a date. The saved bytes are compared first, and the rest has to carry the very date and size.
async fn resume_by_date(saved: &[u8], date: &str) -> Fixture {
    let fixture = Fixture::with_validator(false, Some(SETTLED_DATE)).await;
    let (mut look, request) = fixture.request().await;
    assert!(request.contains("range: bytes=0-3\r\n"), "{request}");
    look.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/8\r\nContent-Length: 4\r\nConnection: close\r\n\r\n").await.unwrap();
    look.write_all(saved).await.unwrap();
    if saved == PART {
        let (mut next, request) = fixture.request().await;
        assert!(request.contains("range: bytes=4-\r\n") && !request.contains("if-range"), "{request}");
        next.write_all(format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/8\r\nLast-Modified: {date}\r\nContent-Length: 4\r\nConnection: close\r\n\r\ninal").as_bytes()).await.unwrap();
    }
    fixture.wait_for_stop().await;
    fixture
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_settled_date_resumes_only_onto_equal_bytes_of_the_same_date() {
    let same = resume_by_date(PART, SETTLED_DATE).await;
    assert_eq!(same.finished_bytes().as_deref(), Some(BODY));
    for (saved, date) in [(PART, "Thu, 02 Jan 2025 00:00:00 GMT"), (b"xxxx".as_slice(), SETTLED_DATE)] {
        let other = resume_by_date(saved, date).await;
        assert_eq!(other.downloads.state_of(ID), Some(State::Error(DlError::FileChanged)));
        other.assert_partial();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_storage_budget_preserves_the_prefix_and_remembers_whole_response_size() {
    let fixture = Fixture::start(false).await;
    let (_socket, _) = fixture.request().await;
    let d = &fixture.downloads;
    let file = OpenOptions::new().read(true).write(true).open(part_path(&fixture.dir, NAME)).unwrap();
    let owner = d.inner.lock().live[ID].task.as_ref().unwrap().id();
    d.update(ID, |r, _| r.size = None);
    let gib = 1024 * 1024 * 1024;
    *d.space_test.lock() = Some(Space { free: gib + 3, total: 64 * gib });
    assert!(!d.restart_whole(ID, owner, &file, Some(8), 4).unwrap());
    fixture.assert_partial();
    assert_eq!(d.update(ID, |r, _| r.size), Some(Some(8)));
    d.govern();
    assert_eq!(d.state_of(ID), Some(State::Paused(PauseReason::Storage)));
    *d.space_test.lock() = Some(Space { free: gib + 4, total: 64 * gib });
    assert_eq!(d.resume_admission(ID), Admitted::GO);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_storage_budget_keeps_chunked_restart_held_without_inventing_a_size() {
    let fixture = Fixture::start(false).await;
    let (_socket, _) = fixture.request().await;
    let d = &fixture.downloads;
    let file = OpenOptions::new().read(true).write(true).open(part_path(&fixture.dir, NAME)).unwrap();
    let owner = d.inner.lock().live[ID].task.as_ref().unwrap().id();
    d.update(ID, |r, _| r.size = None);
    let gib = 1024 * 1024 * 1024;
    *d.space_test.lock() = Some(Space { free: gib + 1, total: 64 * gib });
    assert!(!d.restart_whole(ID, owner, &file, None, 4).unwrap());
    fixture.assert_partial();
    d.govern();
    assert_eq!(d.state_of(ID), Some(State::Paused(PauseReason::Storage)));
    assert!(d.resume_admission(ID).held);
    assert_eq!(d.update(ID, |r, _| r.size), Some(None));
    *d.space_test.lock() = Some(Space { free: gib + 4, total: 64 * gib });
    assert_eq!(d.resume_admission(ID), Admitted::GO);
}
