//! Adding a link again can find a partial file without a download in the list.
use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::time::{sleep, timeout};

const SIZE: u64 = 12 * MIB;
const HELD: u64 = 9 * MIB;
const NEED: u64 = SIZE - HELD;
const NAME: &str = "adopt.bin";
const TAG: &str = "\"adopt-v1\"";
const STORAGE: State = State::Paused(PauseReason::Storage);

struct Fixture {
    dir: PathBuf,
    part: PathBuf,
    checkpoint: PathBuf,
    side: Sidecar,
    bytes: Vec<u8>,
    listener: TcpListener,
    downloads: Arc<Downloads>,
}

impl Fixture {
    /// The file is large enough for a fresh download to split even in Auto.
    async fn new() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let dir = tmp(&format!("adopt-{}", addr.port()));
        let part = part_path(&dir, NAME);
        let checkpoint = sidecar_path(&dir, NAME);
        let bytes = (0..251).cycle().take(SIZE as usize).collect::<Vec<u8>>();
        std::fs::write(&part, &bytes[..HELD as usize]).unwrap();
        let mut side = Sidecar::new(&format!("http://{addr}/{NAME}"), NAME, Some(SIZE), Some(TAG.into()));
        side.set_single_pos(HELD);
        side.tail = publication::tail_of(&File::open(&part).unwrap(), &side);
        assert!(side.tail.is_some());
        side.save(&checkpoint).unwrap();
        let downloads = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
        Self { dir, part, checkpoint, side, bytes, listener, downloads }
    }

    /// Keep the production reserve calculation with a deterministic volume reading.
    fn space(&self, available: u64) {
        *self.downloads.space_test.lock() = Some(Space { free: GIB + available, total: 64 * GIB });
    }

    /// Allow one probe, followed only by the exact missing suffix.
    async fn respond(&self, start: u64) {
        timeout(Duration::from_secs(5), async {
            let (mut socket, _) = self.listener.accept().await.unwrap();
            let mut headers = Vec::new();
            while !headers.ends_with(b"\r\n\r\n") {
                headers.push(socket.read_u8().await.unwrap());
                assert!(headers.len() < 8192);
            }
            let headers = String::from_utf8(headers).unwrap().to_ascii_lowercase();
            let end = if start == 0 {
                assert!(headers.contains("\r\nrange: bytes=0-0\r\n"), "{headers}");
                1
            } else {
                assert!(headers.contains(&format!("\r\nrange: bytes={start}-\r\n")), "{headers}");
                assert!(headers.contains(&format!("\r\nif-range: {TAG}\r\n")), "{headers}");
                SIZE
            };
            socket.write_all(format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes {start}-{}/{SIZE}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nETag: {TAG}\r\nConnection: close\r\n\r\n",
                end - 1, end - start,
            ).as_bytes()).await.unwrap();
            socket.write_all(&self.bytes[start as usize..end as usize]).await.unwrap();
        }).await.expect("expected a range request");
    }

    /// Use the same add entry point as a normal link download.
    async fn add(&self, segments: u32, paused: bool) -> String {
        let opts = serde_json::json!({"segments": segments, "paused": paused});
        let id = self.downloads.add(&self.side.url, &opts.to_string()).unwrap().id;
        self.respond(0).await;
        id
    }

    /// Waiting for space or a user action must not send an extra GET.
    async fn expect(&self, id: &str, state: State) {
        timeout(Duration::from_secs(5), async {
            while self.downloads.state_of(id) != Some(state) {
                tokio::select! {
                    _ = self.listener.accept() => panic!("unexpected request while waiting for {state:?}"),
                    _ = sleep(Duration::from_millis(10)) => (),
                }
            }
        }).await.unwrap_or_else(|_| panic!("expected {state:?}, got {:?}", self.downloads.state_of(id)));
    }

    /// The list, network totals and saved file should agree about which bytes were reused.
    async fn finish(&self, id: &str) {
        self.respond(HELD).await;
        self.expect(id, State::Finished).await;
        assert!(std::fs::read(self.dir.join(NAME)).unwrap() == self.bytes);
        let charged = self.downloads.update(id, |r, _| {
            (r.timing.session_bytes, r.timing.bytes_wifi + r.timing.bytes_mobile)
        });
        assert_eq!(charged, Some((NEED, NEED)));
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn exact_room_for_the_suffix_and_ample_room_both_charge_only_new_bytes() {
    for (segments, available) in [(0, NEED), (1, NEED), (8, NEED), (8, SIZE)] {
        let f = Fixture::new().await;
        f.space(available);
        let id = f.add(segments, false).await;
        f.finish(&id).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn storage_hold_clears_with_one_more_byte_above_the_reserve() {
    let f = Fixture::new().await;
    f.space(NEED - 1);
    let id = f.add(0, false).await;
    f.expect(&id, STORAGE).await;
    assert!(!f.downloads.resume_admission(&id).for_others);
    f.space(NEED);
    f.downloads.pump();
    f.finish(&id).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn other_writers_keep_their_reservations() {
    let f = Fixture::new().await;
    let folder = f.dir.clone();
    f.downloads.set_torrent_writers(Box::new(move || vec![Writer {
        folder: folder.clone(), remaining: 1, total: 7, pending_drive: None,
    }]));
    f.space(NEED);
    let id = f.add(8, false).await;
    f.expect(&id, STORAGE).await;
    assert!(f.downloads.resume_admission(&id).for_others);
    f.space(NEED + 1);
    f.downloads.pump();
    f.finish(&id).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_destination_still_needs_the_entire_staged_copy() {
    let f = Fixture::new().await;
    f.space(NEED);
    f.downloads.set_target_free((GIB + SIZE - 1) as i64);
    let id = f.add(0, false).await;
    f.expect(&id, STORAGE).await;
    f.downloads.set_target_free((GIB + SIZE) as i64);
    f.finish(&id).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_shared_volume_must_hold_the_suffix_and_the_finished_copy() {
    let f = Fixture::new().await;
    f.space(NEED + SIZE - 1);
    let drives = HashMap::from([(String::new(), "internal".into())]);
    f.downloads.set_target_snapshot((2 * GIB) as i64, TargetSpaces { drives, ..Default::default() });
    let id = f.add(0, false).await;
    f.expect(&id, STORAGE).await;
    f.space(NEED + SIZE);
    f.downloads.pump();
    f.finish(&id).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stale_tail_earns_no_credit_at_add() {
    let f = Fixture::new().await;
    f.space(NEED);
    let changed = vec![0xab; HELD as usize];
    std::fs::write(&f.part, &changed).unwrap();
    let id = f.add(0, false).await;
    f.expect(&id, STORAGE).await;
    assert_eq!(f.downloads.update(&id, |r, _| r.held), Some(0));
    assert!(std::fs::read(&f.part).unwrap() == changed);
}

/// Change the saved files after inspection but before a manual or automatic start.
async fn lost_credit(manual: bool, change: impl FnOnce(&mut Fixture)) {
    let mut f = Fixture::new().await;
    f.space(NEED - 1);
    let id = f.add(8, manual).await;
    f.expect(&id, if manual { State::Paused(PauseReason::User) } else { STORAGE }).await;
    assert_eq!(f.downloads.update(&id, |r, _| r.held), Some(HELD));
    change(&mut f);
    let at_resume = std::fs::read(&f.part).unwrap();
    let record = std::fs::read(&f.checkpoint).ok();
    f.space(NEED);
    if manual {
        assert!(f.downloads.resume(&id).unwrap().held);
    }
    f.downloads.pump();
    f.expect(&id, STORAGE).await;
    assert_eq!(f.downloads.update(&id, |r, _| r.held), Some(0));
    assert!(std::fs::read(&f.part).unwrap() == at_resume);
    assert_eq!(std::fs::read(&f.checkpoint).ok(), record);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn missing_record_or_changed_bytes_cost_the_full_size() {
    lost_credit(true, |f| std::fs::remove_file(&f.checkpoint).unwrap()).await;
    lost_credit(false, |f| std::fs::write(&f.part, vec![0xab; HELD as usize]).unwrap()).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn losing_the_saved_tail_cannot_make_changed_bytes_reusable() {
    lost_credit(true, |f| {
        std::fs::write(&f.part, vec![0xab; HELD as usize]).unwrap();
        f.side.tail = None;
        f.side.save(&f.checkpoint).unwrap();
    }).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_open_ended_checkpoint_cannot_replace_the_known_length() {
    lost_credit(true, |f| {
        f.side.total = None;
        f.side.segments[0].end = u64::MAX;
        f.side.save(&f.checkpoint).unwrap();
    }).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_part_lost_between_claim_and_open_cannot_be_recreated_with_suffix_space() {
    let f = Fixture::new().await;
    f.space(NEED);
    let id = f.add(1, true).await;
    f.expect(&id, State::Paused(PauseReason::User)).await;
    assert_eq!(f.downloads.claim_part(&id), Ok(false));
    assert_eq!(f.downloads.update(&id, |r, _| r.held), Some(HELD));
    let record = std::fs::read(&f.checkpoint).unwrap();
    std::fs::remove_file(&f.part).unwrap();
    assert!(matches!(f.downloads.prepare_part(&id), Err(Event::ValidatorChanged)));
    assert!(!f.part.exists());
    assert_eq!(std::fs::read(&f.checkpoint).unwrap(), record);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_same_count_in_disjoint_ranges_is_not_the_inspected_prefix() {
    lost_credit(false, |f| {
        std::fs::write(&f.part, &f.bytes).unwrap();
        f.side.segments = segments::plan_split(SIZE, 2);
        f.side.segments[0].pos = SIZE / 4;
        f.side.segments[1].pos = SIZE;
        assert_eq!(f.side.held(), HELD);
        f.side.tail = publication::tail_of(&File::open(&f.part).unwrap(), &f.side);
        f.side.save(&f.checkpoint).unwrap();
    }).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_split_checkpoint_after_claim_cannot_shorten_the_credited_prefix() {
    for segments in [1, 8] {
        let mut f = Fixture::new().await;
        f.space(NEED);
        let id = f.add(segments, true).await;
        f.expect(&id, State::Paused(PauseReason::User)).await;
        assert_eq!(f.downloads.claim_part(&id), Ok(false));

        // An external writer replaces the checkpoint between the claim and layout selection.
        std::fs::write(&f.part, &f.bytes).unwrap();
        f.side.segments = segments::plan_split(SIZE, 2);
        f.side.segments[0].pos = SIZE / 4;
        f.side.segments[1].pos = SIZE;
        f.side.tail = publication::tail_of(&File::open(&f.part).unwrap(), &f.side);
        f.side.save(&f.checkpoint).unwrap();
        let record = std::fs::read(&f.checkpoint).unwrap();

        assert!(matches!(f.downloads.choose_parts(&id), Parts::Single));
        assert_eq!(f.downloads.update(&id, |r, _| r.held), Some(HELD));
        assert!(matches!(f.downloads.prepare_part(&id), Err(Event::ValidatorChanged)));
        assert_eq!(std::fs::read(&f.checkpoint).unwrap(), record);
        assert!(std::fs::read(&f.part).unwrap() == f.bytes);
    }
}
