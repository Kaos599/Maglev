//! A move that meets files that aren't Maglev's. Pieces are 16 KiB, and so is every file of the torrent.

use super::*;
use crate::move_note::{self, MoveNote, MovePlan};
use crate::relocate::{execute_moves, plan_moves, Mark, MoveProgress, NAMES_TAKEN};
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

    // Once the name is free, a second Move there finishes: the file that stayed is known again.
    std::fs::remove_file(new.join("b.bin")).unwrap();
    start(&engine, &id, &dest);
    moved(&engine);
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert!(h.output_folder() == new && !h.maglev_read_only());
    assert_eq!(std::fs::read(new.join("a.bin")).unwrap(), ours(0));
    assert_eq!(std::fs::read(new.join("c.bin")).unwrap(), ours(2));
    assert_eq!(std::fs::read(old.join("a.bin")).unwrap(), theirs());
    assert!(!move_note::exists(&engine.session_dir, &id));
    end(engine, base);
}

/// A finished torrent whose move to `<base>/<card>/Show` Android cut off after the first file.
struct Cut {
    engine: Arc<MaglevEngine>,
    base: PathBuf,
    id: String,
    old: PathBuf,
    new: PathBuf,
}

impl Cut {
    /// Ends Maglev with a.bin in the new folder. `then` is what else happened before the stop, or since.
    fn new(name: &str, then: impl FnOnce(&Self, &mut MoveNote)) -> Self {
        let (engine, base, id, h) = finished_torrent(name);
        let old = h.output_folder().to_path_buf();
        drop(h);
        let new = base.join("card/Show");
        std::fs::create_dir_all(&new).unwrap();
        engine.shutdown().unwrap();
        let cut = Self { engine, base, id, old, new };
        let rels: Vec<PathBuf> = NAMES.iter().map(PathBuf::from).collect();
        let moves = plan_moves(&cut.old, &cut.new, &rels);
        let plan = MovePlan {
            names: Default::default(), renamed: Default::default(),
            from: cut.old.clone(),
            to: cut.new.clone(),
            own_folder: true,
            stay: false,
            read_only: false,
            saved: SavedElsewhere::new(),
            files: moves.iter().map(|m| (m.rel.clone(), Mark::at(&m.from).ok())).collect(),
        };
        let mut note = MoveNote::start(&cut.engine.session_dir, &cut.id, plan).unwrap();
        execute_moves(&moves[..1], &MoveProgress::default(), false, &mut note, Vec::new()).unwrap();
        then(&cut, &mut note);
        cut
    }

    fn start(&mut self) {
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let (session, dl) = (self.engine.session_dir.clone(), self.base.join("dl"));
        self.engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
        self.engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    }

    fn health(&self) -> Option<String> {
        self.engine.meta.lock().get(&self.id).and_then(|m| m.health.clone())
    }

    fn noted(&self) -> bool {
        move_note::exists(&self.engine.session_dir, &self.id)
    }

    /// All is in the new folder, the torrent is whole there, and nobody was asked anything.
    fn is_finished(&self) {
        until("the move is finished", || !self.noted() && self.engine.moves.lock().is_empty());
        assert_eq!((last_error(&self.engine, &self.id), self.health()), (None, None));
        let h = self.engine.find(MaglevEngine::parse_id(&self.id).unwrap().1).expect("loaded");
        assert_eq!(h.output_folder(), self.new);
        self.engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        assert!(h.stats().finished);
        for (n, name) in NAMES.iter().enumerate() {
            assert_eq!(std::fs::read(self.new.join(name)).unwrap(), ours(n), "{name}");
        }
        assert!(!self.old.exists(), "nothing is left in the old folder");
    }
}

#[test]
fn a_move_that_was_cut_off_is_finished_at_the_next_start() {
    let copy = |cut: &Cut, note: &mut MoveNote, len: usize| {
        note.going(Path::new("b.bin"), &Mark::at(&cut.old.join("b.bin")).unwrap()).unwrap();
        std::fs::write(cut.new.join("b.bin"), &ours(1)[..len]).unwrap();
    };
    let stops: [(&str, &dyn Fn(&Cut, &mut MoveNote)); 5] = [
        ("between two files", &|_, _| {}),
        ("a reserved name", &|cut, note| copy(cut, note, 0)),
        ("a half copy", &|cut, note| copy(cut, note, 9_000)),
        ("before the old file went", &|cut, note| copy(cut, note, 16_384)),
        ("on the way back", &|cut, note| {
            note.back(Path::new("a.bin")).unwrap();
            std::fs::write(cut.old.join("a.bin"), &ours(0)[..9_000]).unwrap();
        }),
    ];
    for (n, (what, then)) in stops.into_iter().enumerate() {
        println!("{what}");
        let mut cut = Cut::new(&format!("move-cut-{n}"), then);
        cut.start();
        cut.is_finished();
        end(cut.engine, cut.base);
    }
}

#[test]
fn a_cut_off_move_that_meets_a_file_of_somebody_else_goes_back() {
    let mut cut = Cut::new("move-cut-theirs", |cut, _| std::fs::write(cut.new.join("b.bin"), theirs()).unwrap());
    cut.start();
    until("the way back ends", || !cut.noted() && cut.engine.moves.lock().is_empty());
    assert_eq!(last_error(&cut.engine, &cut.id).as_deref(), Some(NAMES_TAKEN));
    assert_eq!(cut.health(), None, "no file is missing");
    let h = cut.engine.find(MaglevEngine::parse_id(&cut.id).unwrap().1).expect("loaded");
    assert!(h.output_folder() == cut.old && !h.maglev_read_only());
    for (n, name) in NAMES.iter().enumerate() {
        assert_eq!(std::fs::read(cut.old.join(name)).unwrap(), ours(n), "{name}");
    }
    assert_eq!(std::fs::read(cut.new.join("b.bin")).unwrap(), theirs());
    end(cut.engine, cut.base);
}

#[test]
fn a_cut_off_move_waits_for_its_card_and_then_goes_on() {
    let mut cut = Cut::new("move-cut-card", |_, _| {});
    let card = crate::folder_access::tests::Card::new(&cut.base.join("card"));
    card.pull();
    cut.start();
    assert_eq!(cut.health().as_deref(), Some(HEALTH_STORAGE_UNAVAILABLE), "the card is asked for, not the files");
    cut.engine.settle_move_ons();
    assert!(cut.engine.move_storage(&cut.id, cut.base.to_str().unwrap()).is_err());
    assert!(cut.noted() && cut.old.join("b.bin").exists());
    card.put_back();
    // What Kotlin says when a card is back.
    let _ = cut.engine.set_health(&cut.id, "");
    cut.is_finished();
    end(cut.engine, cut.base);
}

#[test]
fn a_torrent_removed_in_the_middle_of_a_move_loses_no_file() {
    let mut cut = Cut::new("move-cut-removed", |_, _| {});
    let card = crate::folder_access::tests::Card::new(&cut.base.join("card"));
    card.pull();
    cut.start();
    cut.engine.delete(&cut.id, false).unwrap();
    assert!(!cut.noted());
    card.put_back();
    cut.engine.settle_move_ons();
    assert_eq!(std::fs::read(cut.new.join("a.bin")).unwrap(), ours(0));
    assert_eq!(std::fs::read(cut.old.join("b.bin")).unwrap(), ours(1));
    end(cut.engine, cut.base);
}

// A note that can't be read proves nothing. The torrent is loaded as it was, and both folders stay as they are.
#[test]
fn a_broken_note_of_a_move_changes_no_file() {
    let mut cut = Cut::new("move-cut-broken", |_, _| {});
    let note = cut.engine.session_dir.join("moving").join(format!("{}.json", cut.id));
    std::fs::write(&note, b"{").unwrap();
    cut.start();
    assert!(!cut.noted() && cut.engine.find(MaglevEngine::parse_id(&cut.id).unwrap().1).is_some());
    assert_eq!(cut.health().as_deref(), Some(HEALTH_FILES_MISSING));
    assert_eq!(std::fs::read(cut.new.join("a.bin")).unwrap(), ours(0));
    assert_eq!(std::fs::read(cut.old.join("b.bin")).unwrap(), ours(1));
    end(cut.engine, cut.base);
}

// The person deleted a film, and moves the torrent before saying what to do about it.
#[test]
fn a_deleted_film_is_still_asked_about_after_a_move() {
    let (engine, base, id, old, hash) = finished_then_b_deleted("move-asks");
    let dest = base.join("elsewhere");
    let new = dest.join("Show");
    start(&engine, &id, &dest);
    moved(&engine);
    assert_eq!(last_error(&engine, &id), None);
    let h = engine.find(hash).unwrap();
    assert_eq!(h.output_folder(), new);
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    for _ in 0..3 {
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        engine.run(OP_TIMEOUT, engine.scan_file_health()).unwrap();
        assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_MISSING));
    }
    assert!(!new.join("b.bin").exists() && !old.join("b.bin").exists(), "never made again without an answer");
    assert_eq!(std::fs::read(new.join("c.bin")).unwrap(), ours(2));
    end(engine, base);
}

#[test]
fn a_film_deleted_while_a_move_was_cut_off_is_asked_about() {
    let mut cut = Cut::new("move-cut-deleted", |cut, _| std::fs::remove_file(cut.old.join("c.bin")).unwrap());
    cut.start();
    until("the move is finished", || !cut.noted() && cut.engine.moves.lock().is_empty());
    assert_eq!(cut.health().as_deref(), Some(HEALTH_FILES_MISSING));
    assert!(!cut.new.join("c.bin").exists() && !cut.old.join("c.bin").exists(), "never made again without an answer");
    assert_eq!(std::fs::read(cut.new.join("a.bin")).unwrap(), ours(0));
    assert_eq!(std::fs::read(cut.new.join("b.bin")).unwrap(), ours(1));
    end(cut.engine, cut.base);
}

// A look at Maglev's own files tells a card that was away by its stay. The one of another folder says nothing about that.
#[test]
fn a_torrent_moved_to_another_card_does_not_wait_for_it() {
    let (engine, base, _card, id, _) = on_a_card("move-other-card");
    let other = base.join("other/SD");
    let _second = crate::folder_access::tests::Card::new(&other);
    engine.mark_own_files();
    start(&engine, &id, &other);
    moved(&engine);
    assert_eq!(last_error(&engine, &id), None);
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    engine.meta.lock().update(&id, |m| {
        m.own.clear();
        m.own_seen_ms = 1;
    });
    engine.mark_own_files();
    assert_eq!(engine.meta.lock().get(&id).unwrap().health, None);
    end(engine, base);
}
