//! A move that meets files that aren't Maglev's. Pieces are 16 KiB, and so is every file of the torrent.

use super::*;
use crate::relocate::NAMES_TAKEN;
use crate::takeover::{claim, claim_key};

const NAMES: [&str; 3] = ["a.bin", "b.bin", "c.bin"];

fn ours(n: usize) -> Vec<u8> {
    vec![n as u8 + 1; 16_384]
}

/// Longer than the file of the torrent, so a torrent that takes it for its own cuts it.
fn theirs() -> Vec<u8> {
    vec![9; 20_000]
}

fn until(what: &str, f: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(60);
    while !f() {
        assert!(Instant::now() < deadline, "{what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Starts the move once the torrent is checked.
fn start(engine: &Arc<MaglevEngine>, id: &str, dest: &Path) {
    until("the torrent is checked", || match engine.move_storage(id, dest.to_str().unwrap()) {
        Ok(()) => true,
        Err(e) if e.message.starts_with("Wait until the torrent has been checked") => false,
        Err(e) => panic!("{e}"),
    });
}

fn moved(engine: &Arc<MaglevEngine>) {
    until("the move ends", || engine.moves.lock().is_empty());
}

fn last_error(engine: &MaglevEngine, id: &str) -> Option<String> {
    engine.meta.lock().get(id).and_then(|m| m.last_error.as_ref().map(|e| e.message.clone()))
}

fn free(paths: &[PathBuf]) -> bool {
    claim(paths.iter().map(|p| claim_key(p)).collect()).is_some()
}

fn end(engine: Arc<MaglevEngine>, base: PathBuf) {
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn a_file_the_person_kept_stays_when_the_torrent_moves() {
    let kept = vec![9u8; 16_384];
    let (engine, base, id, old) =
        add_over_existing("move-kept", &[("a.bin", ours(0)), ("b.bin", kept.clone()), ("c.bin", ours(2))]);
    engine.resolve_files(&id, "skip_mismatch", "[]", "").unwrap();
    let dest = base.join("elsewhere");
    let new = dest.join("Show");
    // A file with the name of the skipped one is no reason to refuse: nothing of Maglev's goes there.
    std::fs::create_dir_all(&new).unwrap();
    std::fs::write(new.join("b.bin"), theirs()).unwrap();
    start(&engine, &id, &dest);
    moved(&engine);
    assert_eq!(last_error(&engine, &id), None);
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert_eq!(h.output_folder(), new);
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(std::fs::read(old.join("b.bin")).unwrap(), kept);
    assert_eq!(std::fs::read(new.join("b.bin")).unwrap(), theirs());
    for n in [0, 2] {
        assert_eq!(std::fs::read(new.join(NAMES[n])).unwrap(), ours(n));
        assert!(!old.join(NAMES[n]).exists());
    }
    end(engine, base);
}

#[test]
fn a_move_holds_its_files_until_it_is_over() {
    let (engine, base, id, h) = finished_torrent("move-holds");
    let old = h.output_folder().to_path_buf();
    let dest = base.join("elsewhere");
    let new = dest.join("Show");
    let all: Vec<PathBuf> = NAMES.iter().flat_map(|n| [old.join(n), new.join(n)]).collect();

    // Somebody else has one of the files, in either folder.
    for name in [old.join("c.bin"), new.join("c.bin")] {
        let other = claim(vec![claim_key(&name)]).unwrap();
        let e = engine.move_storage(&id, dest.to_str().unwrap()).unwrap_err();
        assert_eq!((e.code, e.message.as_str()), (ErrorCode::InvalidState, "Another transfer is using these files."));
        assert!(engine.moves.lock().is_empty() && old.join("a.bin").exists());
        drop(other);
    }

    // The move waits for this lock before its first file.
    let tick = engine.handle.block_on(engine.tick_lock.lock());
    engine.move_storage(&id, dest.to_str().unwrap()).unwrap();
    for path in &all {
        assert!(!free(std::slice::from_ref(path)), "{path:?} is free during the move");
    }
    drop(tick);
    moved(&engine);
    assert!(free(&all));
    for (n, name) in NAMES.iter().enumerate() {
        assert_eq!(std::fs::read(new.join(name)).unwrap(), ours(n));
    }
    // And back, which finds its files free.
    start(&engine, &id, old.parent().unwrap());
    moved(&engine);
    assert_eq!(last_error(&engine, &id), None);
    assert!(old.join("a.bin").exists() && !new.exists());
    end(engine, base);
}

#[test]
fn a_file_that_turns_up_in_the_new_folder_ends_the_move() {
    let (engine, base, id, h) = finished_torrent("move-turns-up");
    let old = h.output_folder().to_path_buf();
    let dest = base.join("elsewhere");
    let new = dest.join("Show");
    let tick = engine.handle.block_on(engine.tick_lock.lock());
    engine.move_storage(&id, dest.to_str().unwrap()).unwrap();
    std::fs::write(new.join("b.bin"), theirs()).unwrap();
    drop(tick);
    moved(&engine);
    assert_eq!(last_error(&engine, &id).as_deref(), Some(NAMES_TAKEN));
    assert_eq!(std::fs::read(new.join("b.bin")).unwrap(), theirs());
    for (n, name) in NAMES.iter().enumerate() {
        assert_eq!(std::fs::read(old.join(name)).unwrap(), ours(n), "{name} is back");
    }
    assert!(!new.join("a.bin").exists());
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert!(h.output_folder() == old && !h.maglev_read_only());
    // The person is told at once when it is there from the start.
    let e = engine.move_storage(&id, dest.to_str().unwrap()).unwrap_err();
    assert_eq!((e.code, e.message.as_str()), (ErrorCode::Unsupported, NAMES_TAKEN));
    end(engine, base);
}

// b.bin is gone, so there is nothing of it to move. A file turns up at its new name, which ends the move after the other
// two were moved. By then another one has the old name of a.bin.
#[test]
fn a_way_back_that_is_taken_loses_nothing_and_writes_over_nothing() {
    let (engine, base, id, h) = finished_torrent("move-way-back");
    let old = h.output_folder().to_path_buf();
    drop(h);
    let dest = base.join("elsewhere");
    let new = dest.join("Show");
    let tick = engine.handle.block_on(engine.tick_lock.lock());
    std::fs::remove_file(old.join("b.bin")).unwrap();
    engine.move_storage(&id, dest.to_str().unwrap()).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    // The lock is handed out in the order it was asked for: the move pauses the torrent, then this has it while the files
    // move, and the move needs it again to point the torrent at the new folder.
    let (release, wait) = tokio::sync::oneshot::channel::<()>();
    let me = engine.clone();
    let second = engine.handle.spawn(async move {
        let _tick = me.tick_lock.lock().await;
        let _ = wait.await;
    });
    std::thread::sleep(Duration::from_millis(500));
    drop(tick);
    until("the files are moved", || new.join("c.bin").exists() && !old.join("a.bin").exists() && !old.join("c.bin").exists());
    std::fs::write(new.join("b.bin"), theirs()).unwrap();
    std::fs::write(old.join("a.bin"), theirs()).unwrap();
    release.send(()).unwrap();
    engine.run(OP_TIMEOUT, second).unwrap().unwrap();
    moved(&engine);

    assert_eq!(last_error(&engine, &id).as_deref(), Some(NAMES_TAKEN));
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert!(h.output_folder() == old && h.maglev_read_only(), "it only reads where another file has its name");
    let _ = engine.run(OP_TIMEOUT, h.wait_until_initialized());
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert_eq!(std::fs::read(old.join("a.bin")).unwrap(), theirs());
    assert_eq!(std::fs::read(new.join("b.bin")).unwrap(), theirs());
    assert_eq!(std::fs::read(new.join("a.bin")).unwrap(), ours(0), "whole at the new place");
    assert_eq!(std::fs::read(old.join("c.bin")).unwrap(), ours(2));
    end(engine, base);
}
