//! Files of a finished torrent that the person changed or replaced: nothing is written into one before they answered.

use super::skipped_files::{bytes_of, torrent_of, Added};
use super::*;

/// Finished, with the long.bin of six pieces between two small files.
fn finished(name: &str) -> Added {
    let there = [("a.bin", bytes_of(1)), ("long.bin", long()), ("c.bin", bytes_of(3))];
    let t = Added::with(name, torrent_of(&there.clone().map(|(n, b)| (n.to_string(), b))), &there, &[0, 1, 2]);
    until(&t, "noted as whole", |t| t.engine.proven.lock().has(&t.id));
    t
}

fn long() -> Vec<u8> {
    bytes_of(2).repeat(5)
}

fn until(t: &Added, what: &str, done: impl Fn(&Added) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(30);
    while !done(t) {
        assert!(Instant::now() < deadline, "never {what}");
        let _ = t.engine.run(OP_TIMEOUT, t.engine.tick());
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn row(t: &Added) -> TorrentMeta {
    t.engine.meta.lock().get(&t.id).cloned().unwrap()
}

fn asked(t: &Added, files: &[u32]) {
    until(t, "asked", |t| row(t).health.as_deref() == Some(HEALTH_FILES_MISMATCH));
    assert_eq!(row(t).mismatch, files);
    assert!(!is_running(rq_state(&t.handle().stats())) || { t.engine.run(OP_TIMEOUT, t.engine.tick()).unwrap(); !is_running(rq_state(&t.handle().stats())) });
}

/// long.bin with one byte changed. The date is a later one whatever the file system can tell apart.
fn change(t: &Added, at: usize) -> Vec<u8> {
    let mut bytes = long();
    bytes[at] ^= 0xff;
    put(t, "long.bin", &bytes);
    bytes
}

fn put(t: &Added, name: &str, bytes: &[u8]) {
    std::fs::write(t.dir.join(name), bytes).unwrap();
    date(t, name, 60);
}

fn date(t: &Added, name: &str, later: u64) {
    let f = std::fs::File::options().write(true).open(t.dir.join(name)).unwrap();
    f.set_modified(std::time::SystemTime::now() + Duration::from_secs(later)).unwrap();
}

#[test]
fn a_file_changed_while_maglev_was_closed_is_asked_about_and_stays() {
    // In the first piece, which every start reads, and in one that a start only samples.
    for (n, at) in [0, 70_000].into_iter().enumerate() {
        let mut t = finished(&format!("changed-closed-{n}"));
        let mut theirs = Vec::new();
        t.restart(|t| theirs = change(t, at));
        asked(&t, &[1]);
        assert!(t.read("long.bin") == theirs, "written before the answer");
        t.engine.resolve_files(&t.id, "skip_mismatch", "[]", "").unwrap();
        assert!(t.read("long.bin") == theirs);
        assert_eq!(row(&t).health, None);
        t.end();
    }
}

#[test]
fn a_changed_file_is_asked_about_after_a_recheck() {
    let t = finished("changed-recheck");
    let theirs = change(&t, 70_000);
    t.engine.recheck(&t.id, true).unwrap();
    asked(&t, &[1]);
    assert!(t.read("long.bin") == theirs);
    // Maglev's again: the changed file goes and is downloaded.
    t.engine.resolve_files(&t.id, "replace_mismatch", "[]", "").unwrap();
    assert!(t.read("long.bin") != theirs);
    assert_eq!(row(&t).health, None);
    t.end();
}

#[test]
fn a_file_changed_while_it_is_shared_is_found_by_the_scan() {
    let t = finished("changed-scan");
    let theirs = change(&t, 70_000);
    until(&t, "found", |t| {
        let _ = t.engine.scan_file_health_now();
        row(t).health.is_some()
    });
    asked(&t, &[1]);
    assert!(t.read("long.bin") == theirs);
    t.end();
}

#[test]
fn a_shorter_file_is_not_made_longer_before_the_answer() {
    let mut t = finished("changed-shorter");
    t.restart(|t| put(t, "long.bin", &long()[..50_000]));
    until(&t, "noticed", |t| row(t).health.is_some());
    assert_eq!(t.read("long.bin").len(), 50_000);
    if row(&t).health.as_deref() == Some(HEALTH_FILES_CHANGED) {
        t.engine.recheck(&t.id, true).unwrap();
    }
    asked(&t, &[1]);
    assert_eq!(t.read("long.bin").len(), 50_000);
    t.end();
}

#[test]
fn a_longer_file_is_asked_about_at_a_start_and_after_a_recheck() {
    let theirs = [long(), b"more".to_vec()].concat();
    let mut t = finished("changed-longer");
    t.restart(|t| put(t, "long.bin", &theirs));
    asked(&t, &[1]);
    assert!(t.read("long.bin") == theirs);
    t.engine.resolve_files(&t.id, "skip_mismatch", "[]", "").unwrap();
    assert!(t.read("long.bin") == theirs);
    t.end();
    let t = finished("changed-longer-recheck");
    put(&t, "long.bin", &theirs);
    t.engine.recheck(&t.id, true).unwrap();
    asked(&t, &[1]);
    assert!(t.read("long.bin") == theirs);
    t.end();
}

#[test]
fn another_version_put_back_for_a_missing_file_is_asked_about() {
    let mut t = finished("changed-put-back");
    t.restart(|t| std::fs::remove_file(t.dir.join("long.bin")).unwrap());
    until(&t, "missing", |t| row(t).health.as_deref() == Some(HEALTH_FILES_MISSING));
    let theirs = change(&t, 0);
    until(&t, "asked", |t| {
        let _ = t.engine.scan_file_health_now();
        row(t).health.as_deref() == Some(HEALTH_FILES_MISMATCH)
    });
    assert!(t.read("long.bin") == theirs);
    t.end();
}

#[test]
fn a_new_date_alone_asks_nothing() {
    let mut t = finished("changed-date");
    t.restart(|t| ["a.bin", "long.bin", "c.bin"].iter().for_each(|n| date(t, n, 3_600)));
    let noted = |t: &Added| t.engine.proven.lock().get(&t.id).map(|s| s.by_index()).unwrap();
    let now = stat_path(&t.dir.join("long.bin"));
    until(&t, "noted with the new date", |t| OnDisk::Present(noted(t)[&1]) == now);
    let _ = t.engine.scan_file_health_now();
    assert_eq!((row(&t).health, row(&t).mismatch), (None, vec![]));
    t.end();
}

#[test]
fn a_fault_of_the_storage_is_repaired_without_a_question() {
    let t = finished("changed-fault");
    let before = std::fs::metadata(t.dir.join("long.bin")).unwrap().modified().unwrap();
    change(&t, 70_000);
    std::fs::File::options().write(true).open(t.dir.join("long.bin")).unwrap().set_modified(before).unwrap();
    t.engine.recheck(&t.id, true).unwrap();
    until(&t, "let go", |t| t.engine.proven.lock().get(&t.id).is_none_or(|s| !s.by_index().contains_key(&1)));
    assert_eq!((row(&t).health, row(&t).mismatch), (None, vec![]));
    t.end();
}

#[test]
fn a_torrent_that_never_finished_asks_nothing() {
    let there = [("a.bin", bytes_of(1)), ("long.bin", long()[..].to_vec()), ("c.bin", bytes_of(3))];
    let whole = torrent_of(&there.clone().map(|(n, b)| (n.to_string(), b)));
    let mut t = Added::with("changed-unfinished", whole, &there[..2], &[0, 1, 2]);
    t.restart(|t| drop(change(t, 70_000)));
    let _ = t.engine.run(OP_TIMEOUT, t.engine.tick());
    assert!(!t.engine.proven.lock().has(&t.id));
    assert_eq!((row(&t).health, row(&t).mismatch), (None, vec![]));
    t.end();
}

#[test]
fn replace_takes_no_file_that_came_after_the_question() {
    let t = finished("changed-replace");
    change(&t, 70_000);
    t.engine.recheck(&t.id, true).unwrap();
    asked(&t, &[1]);
    until(&t, "noted", |t| !row(t).asked.is_empty());
    std::fs::write(t.dir.join("long.bin"), b"another one").unwrap();
    assert_eq!(t.engine.resolve_files(&t.id, "replace_mismatch", "[]", "").unwrap_err().code, ErrorCode::Unsupported);
    assert_eq!(t.read("long.bin"), b"another one");
    t.engine.resolve_files(&t.id, "replace_mismatch", "[]", "").unwrap();
    t.end();
}

// The first torrent waits with a file of zeros at the name. The second one doesn't take it.
#[test]
fn a_file_of_zeros_that_another_torrent_waits_for_is_asked_about() {
    let first = Added::with("two-one-path", torrent_of(&[("a.bin".into(), bytes_of(1))]), &[], &[0]);
    assert_eq!(first.read("a.bin"), vec![0; bytes_of(1).len()]);
    let path = first.base.join("second.torrent");
    std::fs::write(&path, torrent_of(&[("a.bin".into(), bytes_of(2))])).unwrap();
    let opts = serde_json::json!({ "output_folder": first.base.join("dl").to_string_lossy(), "sort": false });
    let id = first.engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).unwrap().id;
    let deadline = Instant::now() + Duration::from_secs(30);
    while first.engine.meta.lock().get(&id).is_none_or(|m| m.health.as_deref() != Some(HEALTH_FILES_MISMATCH)) {
        assert!(Instant::now() < deadline, "the second torrent was let in");
        let _ = first.engine.run(OP_TIMEOUT, first.engine.tick());
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!(first.engine.resolve_files(&id, "replace_mismatch", "[]", "").is_err());
    first.end();
}
