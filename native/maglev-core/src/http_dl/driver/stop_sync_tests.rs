//! A stopped download's resume record claims only bytes that are on storage: the part file is synced first, then the
//! position is saved, and neither holds up the list. `specs/sidecar-flush` models the order.

use std::sync::mpsc::{channel, Receiver, Sender};

use super::tests::{gap_download, stop_saved, temp_files};
use super::*;

const LONG: Duration = Duration::from_secs(5);

/// `gap_download` (`dl_a`, 1000 bytes, 600 held) whose last periodic write, long synced, claims 100 bytes. With
/// `split`, its 600 bytes are in three parts that run right now, and the record on disk is from before the third one took
/// over the tail of the first.
fn stopped_download(tag: &str, split: bool) -> (tokio::runtime::Runtime, PathBuf, Arc<Downloads>) {
    let (rt, dir, d, file) = gap_download(tag);
    let mut side = Sidecar::new("https://x.test/a.bin", "a.bin", Some(1000), Some("\"v\"".into()));
    side.set_single_pos(100);
    if split {
        side.segments = vec![Segment { start: 0, end: 499, pos: 50 }, Segment { start: 500, end: 999, pos: 550 }];
        let shared = PartsShared::new(file, after_a_takeover(), 1000, "\"v\"".into(), 0, Arc::default());
        d.update("dl_a", |_, live| live.parts = Some(Arc::new(shared)));
    }
    side.save(&sidecar_path(&dir, "a.bin")).unwrap();
    (rt, dir, d)
}

/// 600 bytes, 50 of them in a tail that has changed hands.
fn after_a_takeover() -> Vec<Segment> {
    let at = |start, end, pos| Segment { start, end, pos };
    vec![at(0, 299, 250), at(500, 999, 800), at(300, 499, 350)]
}

fn saved(dir: &Path) -> Option<u64> {
    Sidecar::load(&sidecar_path(dir, "a.bin")).map(|s| s.held())
}

fn saves(dir: &Path, bytes: u64) -> bool {
    let t0 = Instant::now();
    while saved(dir) != Some(bytes) {
        if t0.elapsed() > LONG {
            return false;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    true
}

/// The transfer has read its place from the record, which claims 100 bytes, while the list said 600.
fn goes_back_to_the_record(d: &Arc<Downloads>) {
    let t0 = Instant::now();
    while d.snapshots()[0]["downloaded"] != 100 {
        assert!(t0.elapsed() < LONG, "the transfer never went back to the record");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// A card so slow that the next sync ends only when the test says so: `began` answers once the sync was asked for.
fn slow_card(d: &Arc<Downloads>) -> (Receiver<()>, Sender<()>) {
    let (began_tx, began) = channel();
    let (end, end_rx) = channel::<()>();
    *d.stop_sync_test.lock() = Some(Box::new(move || {
        let _ = began_tx.send(());
        let _ = end_rx.recv_timeout(LONG * 4);
    }));
    (began, end)
}

#[test]
fn every_stop_syncs_the_part_file_before_it_saves_the_position() {
    for stop in ["pause", "rule", "disk full", "shutdown"] {
        for split in [false, true] {
            let (_rt, dir, d) = stopped_download("stop_order", split);
            let (tx, at_sync) = channel();
            let (d2, dir2) = (d.clone(), dir.clone());
            *d.stop_sync_test.lock() = Some(Box::new(move || {
                let _ = tx.send((saved(&dir2), d2.inner.try_lock_for(LONG).is_some()));
            }));
            match stop {
                "pause" => d.pause("dl_a").unwrap(),
                "rule" => drop(d.dispatch_tagged("dl_a", Event::GovBlock(PauseReason::Network), Some("wifi_only"))),
                "disk full" => drop(d.dispatch("dl_a", Event::Enospc)),
                _ => d.shutdown(),
            }
            assert!(saves(&dir, 600), "{stop}, split {split}: the position was never saved, still {:?}", saved(&dir));
            let (before, unlocked) = at_sync
                .try_recv()
                .unwrap_or_else(|_| panic!("{stop}, split {split}: 600 bytes were saved and the part file was never synced"));
            assert_eq!(before, Some(100), "{stop}, split {split}: saved before the sync");
            assert!(unlocked, "{stop}, split {split}: the sync held the list");
            if split {
                let segments = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap().segments;
                assert_eq!(segments, after_a_takeover(), "{stop}: the tail that changed hands is not in the record");
            }
            assert_eq!(temp_files(&dir), Vec::<String>::new());
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

// The row is paused and the list answers while the card is still busy; a tap on Resume in that time keeps the bytes.
#[test]
fn a_slow_card_holds_up_neither_the_pause_nor_the_list_and_a_resume_keeps_the_bytes() {
    let (_rt, dir, d) = stopped_download("stop_slow", false);
    let (began, end) = slow_card(&d);
    d.pause("dl_a").unwrap();
    assert_eq!(d.snapshots()[0]["state"], "paused");
    began.recv_timeout(LONG).expect("the pause never synced the part file");
    assert_eq!(d.snapshots()[0]["downloaded"], 600);
    assert_eq!(saved(&dir), Some(100), "saved before the sync ended");
    d.dispatch("dl_a", Event::UserResume);
    d.pause("dl_a").unwrap();
    assert_eq!(saved(&dir), Some(100));
    end.send(()).unwrap();
    assert!(saves(&dir, 600), "the resume lost the stop's position: {:?}", saved(&dir));
    let _ = std::fs::remove_dir_all(&dir);
}

// The resumed transfer reads its offset from the record, so it saves the stop itself first instead of going back to the
// last periodic write. The pause's own write, still on its way, changes nothing after that.
#[test]
fn a_resumed_transfer_goes_on_from_where_the_pause_stopped() {
    let (_rt, dir, d) = stopped_download("stop_resume", false);
    let (began, end) = slow_card(&d);
    d.pause("dl_a").unwrap();
    began.recv_timeout(LONG).expect("the pause never synced the part file");
    d.dispatch("dl_a", Event::UserResume);
    d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
    assert!(saves(&dir, 600), "the transfer went back to {:?}", saved(&dir));
    d.dispatch("dl_a", Event::Remove { delete_files: true });
    end.send(()).unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(saved(&dir), None, "a removed download's record came back");
    assert_eq!(temp_files(&dir), Vec::<String>::new());
    let _ = std::fs::remove_dir_all(&dir);
}

// An aborted transfer stops only at its next await. It may open its part when the resumed one has been started already
// and waits for it. A pause before the resumed one has opened the part itself must still find that nothing is open, or it
// would save the old position over a part that is being made anew.
#[test]
fn an_older_run_that_opens_its_part_late_does_not_speak_for_the_resumed_one() {
    let (_rt, dir, d) = stopped_download("stop_late_open", false);
    let turn = d.update("dl_a", |_, live| live.turn.clone()).unwrap();
    let older = turn.try_lock_owned().unwrap();
    let (began, end) = slow_card(&d);
    d.pause("dl_a").unwrap();
    began.recv_timeout(LONG).expect("the pause never synced the part file");
    d.dispatch("dl_a", Event::UserResume);
    d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
    d.update("dl_a", |_, live| live.opening = false);
    // The resumed run saves the open stop as its first step.
    let (tx, first_step) = channel();
    let d2 = d.clone();
    *d.stop_sync_test.lock() = Some(Box::new(move || {
        let _ = tx.send(d2.update("dl_a", |_, live| live.opening));
    }));
    drop(older);
    assert_eq!(first_step.recv_timeout(LONG).expect("the resumed run never started"), Some(true));
    d.dispatch("dl_a", Event::Remove { delete_files: true });
    end.send(()).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
}

// A pause and a resume while the finishing transfer waits for its last sync: the pause's record is staged and not in
// place yet when the file is finished, and it must not turn up next to it afterwards.
#[test]
fn a_stop_still_open_when_the_file_finishes_leaves_no_record() {
    let (_rt, dir, d) = stopped_download("stop_finish", false);
    let file = OpenOptions::new().read(true).write(true).open(part_path(&dir, "a.bin")).unwrap();
    d.update("dl_a", |rec, _| rec.held = 1000);
    // The finishing transfer has the turn, so the resumed one waits behind it.
    let turn = d.update("dl_a", |_, live| live.turn.clone()).unwrap();
    let _finishing = turn.try_lock_owned().unwrap();
    let (staged_tx, staged) = channel();
    let (end, end_rx) = channel::<()>();
    d.in_side_gap(move || {
        let _ = staged_tx.send(());
        let _ = end_rx.recv_timeout(LONG * 4);
    });
    d.pause("dl_a").unwrap();
    staged.recv_timeout(LONG).expect("the pause never staged its record");
    d.dispatch("dl_a", Event::UserResume);
    d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
    d.finish("dl_a", &file);
    assert_eq!(d.state_of("dl_a"), Some(State::Finished));
    assert_eq!(saved(&dir), None);
    end.send(()).unwrap();
    // The staged file goes when the late write is over, renamed into place or dropped.
    let t0 = Instant::now();
    while !temp_files(&dir).is_empty() {
        assert!(t0.elapsed() < LONG, "the pause's write never ended");
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(saved(&dir), None, "a finished download's record came back");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_part_file_that_cannot_be_synced_leaves_the_older_position() {
    let (_rt, dir, d) = stopped_download("stop_unsynced", false);
    std::fs::remove_file(part_path(&dir, "a.bin")).unwrap();
    d.shutdown();
    assert_eq!(saved(&dir), Some(100));
    let _ = std::fs::remove_dir_all(&dir);
}

/// The part file of `dl_a`, on a card that fails the next sync.
fn failing_card(d: &Downloads, dir: &Path) -> File {
    *d.sync_fails_test.lock() = Some(libc::EIO);
    OpenOptions::new().read(true).write(true).open(part_path(dir, "a.bin")).unwrap()
}

/// A volume without sync refuses both attempts. /dev/null returns a different error on macOS.
pub(super) fn no_sync_here(d: &Downloads, dir: &Path) -> File {
    d.sync_unsupported_test.store(true, Ordering::Relaxed);
    OpenOptions::new().read(true).write(true).open(part_path(dir, "a.bin")).unwrap()
}

/// The file was not finished: it still has its part name, and its record claims what it did before.
fn assert_unfinished(dir: &Path) {
    assert!(part_path(dir, "a.bin").exists() && !final_path(dir, "a.bin").exists(), "the file got its final name");
    assert_eq!(saved(dir), Some(100));
}

// The write of a running transfer. Android reports a failed sync once and drops the bytes it was for, so the next sync,
// which reports nothing, proves nothing: neither the next write nor a pause may save the position. The transfer that
// starts next goes back to the older record, and from then on a sync counts again.
#[test]
fn after_a_failed_sync_no_position_is_saved_until_the_transfer_goes_back_to_the_record() {
    let (_rt, dir, d) = stopped_download("flush_unsynced", false);
    let path = sidecar_path(&dir, "a.bin");
    let mut side = Sidecar::load(&path).unwrap();
    d.flush_side("dl_a", &mut side, &path, &failing_card(&d, &dir), 600, true);
    assert_eq!(saved(&dir), Some(100));
    let good = OpenOptions::new().write(true).open(part_path(&dir, "a.bin")).unwrap();
    d.flush_side("dl_a", &mut side, &path, &good, 600, true);
    assert_eq!(saved(&dir), Some(100), "the next write believed a sync that came after a failed one");
    d.pause("dl_a").unwrap();
    stop_saved(&d, "dl_a");
    assert_eq!(saved(&dir), Some(100), "the pause believed a sync that came after a failed one");
    d.dispatch("dl_a", Event::UserResume);
    d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
    goes_back_to_the_record(&d);
    let t0 = Instant::now();
    // The transfer steps the download while it asks for the link, which drops a write that was on its way.
    while saved(&dir) != Some(300) {
        assert!(t0.elapsed() < LONG * 2, "a sync still doesn't count: {:?}", saved(&dir));
        d.flush_side("dl_a", &mut side, &path, &good, 300, true);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

// The last sync fails: the file may not be on storage to its last byte, so it is not finished and the older record stays.
#[test]
fn a_file_whose_last_sync_fails_is_not_finished() {
    let (_rt, dir, d) = stopped_download("finish_unsynced", false);
    d.update("dl_a", |rec, _| rec.held = 1000);
    d.finish("dl_a", &failing_card(&d, &dir));
    assert_eq!(d.state_of("dl_a"), Some(State::Error(DlError::StorageUnavailable)));
    assert_unfinished(&dir);
    let _ = std::fs::remove_dir_all(&dir);
}

// A full disk stays "storage full": the download waits for room, and the place that pause notes is not saved either.
#[test]
fn a_disk_that_fills_up_in_the_last_sync_pauses_the_download_for_room() {
    let (_rt, dir, d) = stopped_download("finish_full", false);
    d.update("dl_a", |rec, _| rec.held = 1000);
    let file = OpenOptions::new().read(true).write(true).open(part_path(&dir, "a.bin")).unwrap();
    *d.sync_fails_test.lock() = Some(libc::ENOSPC);
    d.finish("dl_a", &file);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    stop_saved(&d, "dl_a");
    assert_unfinished(&dir);
    // Asked again before the transfer has gone back to the record, it gives the same answer.
    assert_eq!(d.sync_bytes("dl_a", || file.sync_all()), Err(Event::Enospc));
    let _ = std::fs::remove_dir_all(&dir);
}

// Pause and Resume while the last sync runs: the resumed transfer waits for its turn, and a failure of that sync must not
// end it. It goes back to the record by itself.
#[test]
fn a_last_sync_that_fails_does_not_stop_the_transfer_resumed_meanwhile() {
    let (_rt, dir, d) = stopped_download("finish_resumed", false);
    let file = OpenOptions::new().read(true).write(true).open(part_path(&dir, "a.bin")).unwrap();
    let turn = d.update("dl_a", |_, live| live.turn.clone()).unwrap();
    let _finishing = turn.try_lock_owned().unwrap();
    d.pause("dl_a").unwrap();
    stop_saved(&d, "dl_a");
    d.dispatch("dl_a", Event::UserResume);
    d.dispatch("dl_a", Event::SlotFree { gov_allows: true });
    d.update("dl_a", |rec, _| rec.held = 1000);
    *d.sync_fails_test.lock() = Some(libc::EIO);
    d.finish("dl_a", &file);
    assert_eq!(d.state_of("dl_a"), Some(State::Downloading));
    assert!(part_path(&dir, "a.bin").exists() && !final_path(&dir, "a.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

// The last look at a link with no ETag syncs the file before it asks the server. A failure there is the only report of
// it: the finish's own sync would report nothing.
#[test]
fn a_failed_sync_before_the_last_look_is_not_dropped() {
    let (rt, dir, d) = stopped_download("look_unsynced", false);
    d.update("dl_a", |rec, _| (rec.held, rec.validator) = (1000, None));
    let (client, bad) = (d.client_for_id("dl_a").unwrap(), failing_card(&d, &dir));
    let looked = rt.block_on(async { tokio::time::timeout(LONG, d.finish_checked("dl_a", &client, &bad, true)).await });
    assert!(looked.is_ok(), "it went on to ask the server");
    assert_eq!(d.state_of("dl_a"), Some(State::Error(DlError::StorageUnavailable)));
    assert_unfinished(&dir);
    let _ = std::fs::remove_dir_all(&dir);
}

// Pause, then add a link at once, on a slow card. Only the same file has to wait for the pause's record, and not for ever:
// without the record the answer just can't offer to go on with it.
#[test]
fn a_look_for_the_same_file_waits_only_for_that_download_and_not_for_long() {
    let (_rt, dir, d) = stopped_download("stop_lookup", false);
    let (began, end) = slow_card(&d);
    d.pause("dl_a").unwrap();
    began.recv_timeout(LONG).expect("the pause never synced the part file");
    let look = |name: &str| {
        let t0 = Instant::now();
        let hit = d.download_conflict(&format!("https://x.test/{name}"), &json!({"name": name, "sort": false}).to_string()).unwrap();
        (hit["conflict"].clone(), t0.elapsed())
    };
    let (other, waited) = look("other.bin");
    assert!(other.is_null() && waited < LOOKUP_SYNC_WAIT, "{other} after {waited:?}");
    let (same, waited) = look("a.bin");
    assert_eq!((&same["id"], &same["resumable"]), (&json!("dl_a"), &json!(false)));
    assert!(waited >= LOOKUP_SYNC_WAIT && waited < LONG, "waited {waited:?}");
    end.send(()).unwrap();
    assert_eq!(look("a.bin").0["resumable"], true, "it waits for a record that is on its way");
    let _ = std::fs::remove_dir_all(&dir);
}

// Shut down waits only so long for the card. What comes after that is dropped, since the next start may already be
// writing the same record.
#[test]
fn shut_down_gives_a_slow_card_up_and_nothing_lands_later() {
    let (_rt, dir, d) = stopped_download("stop_shutdown", false);
    let (_began, end) = slow_card(&d);
    let t0 = Instant::now();
    d.shutdown();
    assert!(t0.elapsed() < Duration::from_secs(10), "waited {:?}", t0.elapsed());
    end.send(()).unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(saved(&dir), Some(100));
    assert_eq!(temp_files(&dir), Vec::<String>::new());
    let _ = std::fs::remove_dir_all(&dir);
}

// The phone goes from mobile data to Wi-Fi: the transfer starts again at once, from where it stood and not from the last
// 2 s write. The test holds the turn, so the new transfer waits and only the save touches the record.
#[test]
fn a_change_of_network_syncs_the_part_file_and_then_saves_the_position() {
    for split in [false, true] {
        let (_rt, dir, d) = stopped_download("switch_order", split);
        let turn = d.update("dl_a", |_, live| live.turn.clone()).unwrap();
        let _before = turn.try_lock_owned().unwrap();
        let (tx, at_sync) = channel();
        let (d2, dir2) = (d.clone(), dir.clone());
        *d.stop_sync_test.lock() = Some(Box::new(move || {
            let _ = tx.send((saved(&dir2), d2.inner.try_lock_for(LONG).is_some()));
        }));
        d.network_changed();
        assert_eq!(d.state_of("dl_a"), Some(State::Downloading));
        assert!(saves(&dir, 600), "split {split}: the position was never saved, still {:?}", saved(&dir));
        let (before, unlocked) = at_sync.try_recv().unwrap_or_else(|_| panic!("split {split}: the part file was never synced"));
        assert_eq!(before, Some(100), "split {split}: saved before the sync");
        assert!(unlocked, "split {split}: the sync held the list");
        // A second change before the new transfer has started keeps the place of the first.
        d.network_changed();
        assert_eq!(saved(&dir), Some(600), "split {split}");
        assert_eq!(temp_files(&dir), Vec::<String>::new());
        d.dispatch("dl_a", Event::Remove { delete_files: true });
        let _ = std::fs::remove_dir_all(&dir);
    }
}

// The card takes longer for one sync than the periodic write is apart. The new transfer waits for it, as a resumed one does:
// its own bytes have to get past the same sync, and giving up would only fetch the bytes since the last record again. The
// list stays unlocked, or the first look at it below would wait for ever.
#[test]
fn a_change_of_network_waits_for_a_slow_card_and_keeps_every_byte() {
    let (_rt, dir, d) = stopped_download("switch_slow", false);
    // A sync holds this for as long as the card takes.
    let gate = d.update("dl_a", |_, live| live.sync_error.clone()).unwrap();
    let syncing = gate.lock();
    d.network_changed();
    std::thread::sleep(Duration::from_millis(2500));
    assert_eq!(d.update("dl_a", |_, live| live.stopped.is_some()), Some(true), "the place was given up");
    assert_eq!(saved(&dir), Some(100), "saved before the sync ended");
    drop(syncing);
    assert!(saves(&dir, 600), "the position was never saved, still {:?}", saved(&dir));
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(d.snapshots()[0]["downloaded"], 600, "the transfer went back to the older record");
    assert_eq!(saved(&dir), Some(600));
    // The new transfer runs by now and saves the list, so a temp file can be one that is just being written. That one gets
    // its real name or is deleted. One that was left behind stays.
    let t0 = Instant::now();
    while !temp_files(&dir).is_empty() {
        assert!(t0.elapsed() < LONG, "left behind: {:?}", temp_files(&dir));
        std::thread::sleep(Duration::from_millis(5));
    }
    d.dispatch("dl_a", Event::Remove { delete_files: true });
    let _ = std::fs::remove_dir_all(&dir);
}

// A server that can't go on from the middle has no place to save. A write that was on its way still counts then.
#[test]
fn a_change_of_network_with_no_place_to_save_drops_no_write_on_its_way() {
    let (_rt, dir, d) = stopped_download("switch_no_place", false);
    let turn = d.update("dl_a", |_, live| live.turn.clone()).unwrap();
    let _before = turn.try_lock_owned().unwrap();
    d.update("dl_a", |rec, _| rec.resumable = false);
    let (ticket, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    d.network_changed();
    assert_eq!(d.side_ticket("dl_a", |_| ()).unwrap().0, ticket);
    assert_eq!(d.update("dl_a", |_, live| live.stopped.is_some()), Some(false));
    let _ = std::fs::remove_dir_all(&dir);
}

// The network changes before the transfer has stopped for its failed sync. The place it notes can't be saved, since a later
// sync proves nothing, and the new transfer goes back to the older record.
#[test]
fn a_change_of_network_after_a_failed_sync_goes_back_to_the_older_record() {
    let (_rt, dir, d) = stopped_download("switch_unsynced", false);
    let path = sidecar_path(&dir, "a.bin");
    let mut side = Sidecar::load(&path).unwrap();
    let file = OpenOptions::new().write(true).open(part_path(&dir, "a.bin")).unwrap();
    *d.sync_fails_test.lock() = Some(libc::EIO);
    assert_eq!(d.flush_side("dl_a", &mut side, &path, &file, 600, true), Some(Event::StorageGone));
    d.network_changed();
    goes_back_to_the_record(&d);
    assert_eq!(saved(&dir), Some(100), "the change of network believed a sync that came after a failed one");
    d.dispatch("dl_a", Event::Remove { delete_files: true });
    let _ = std::fs::remove_dir_all(&dir);
}

// A transfer can wait a long while before it reads the record, here for the address of a host that doesn't answer. The list
// still counts the bytes of the failed sync then, so a pause and a new link in that time must not have a sync believed.
#[test]
fn a_failed_sync_stays_noted_until_the_count_is_back_at_the_record() {
    let (_rt, dir, d) = stopped_download("note_waits", false);
    let file = OpenOptions::new().write(true).open(part_path(&dir, "a.bin")).unwrap();
    d.update("dl_a", |rec, _| rec.allow_lan = true);
    *d.sync_fails_test.lock() = Some(libc::EIO);
    assert_eq!(d.sync_bytes("dl_a", || file.sync_data()), Err(Event::StorageGone));
    d.network_changed();
    let t0 = Instant::now();
    while d.update("dl_a", |_, live| live.attempts) == Some(0) {
        assert!(t0.elapsed() < LONG * 4, "the transfer never looked the host up");
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(d.snapshots()[0]["downloaded"], 600);
    assert_eq!(d.sync_bytes("dl_a", || file.sync_data()), Err(Event::StorageGone), "a sync counts again with the lost bytes still counted");
    d.dispatch("dl_a", Event::Remove { delete_files: true });
    let _ = std::fs::remove_dir_all(&dir);
}

// A file system that refuses every sync has lost nothing: the download goes on and its file is finished. No position is
// saved there, since nothing says the bytes are on storage.
#[test]
fn where_nothing_can_be_synced_the_file_is_finished_and_no_position_saved() {
    let (_rt, dir, d) = stopped_download("no_sync", false);
    let (path, file) = (sidecar_path(&dir, "a.bin"), no_sync_here(&d, &dir));
    let mut side = Sidecar::load(&path).unwrap();
    assert_eq!(d.flush_side("dl_a", &mut side, &path, &file, 600, true), None, "the download was stopped");
    assert_eq!(saved(&dir), Some(100));
    d.update("dl_a", |rec, _| rec.held = 1000);
    d.finish("dl_a", &file);
    assert_eq!(d.state_of("dl_a"), Some(State::Finished));
    assert!(final_path(&dir, "a.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

// The same answer once, and then none: the bytes were lost, and the second answer must not hide it.
#[test]
fn a_refusal_that_is_not_repeated_is_a_failed_sync() {
    let (_rt, dir, d) = stopped_download("refused_once", false);
    let file = OpenOptions::new().write(true).open(part_path(&dir, "a.bin")).unwrap();
    *d.sync_fails_test.lock() = Some(libc::EOPNOTSUPP);
    assert_eq!(d.sync_bytes("dl_a", || file.sync_data()), Err(Event::StorageGone));
    assert_eq!(d.sync_bytes("dl_a", || file.sync_data()), Err(Event::StorageGone));
    let _ = std::fs::remove_dir_all(&dir);
}
