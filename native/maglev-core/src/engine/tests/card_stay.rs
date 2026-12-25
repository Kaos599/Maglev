//! One stay of a card and the next: what another drive, an end of Maglev and a phone that only shares do to it.

use super::*;

/// Waits until the torrent downloads again by itself, and looks all the time that nobody says its card is missing.
fn goes_on_and_never_says_the_card_is_missing(engine: &Arc<MaglevEngine>, id: &str) {
    until_row(engine, id, "goes on", |r| {
        assert_ne!(r["health"], HEALTH_STORAGE_UNAVAILABLE, "the card is in");
        assert_ne!(r["paused_by"], HEALTH_STORAGE_UNAVAILABLE, "nor does it wait for one");
        assert!(r["error"].is_null(), "{}", r["error"]);
        r["state"] == "DOWNLOADING"
    });
}

fn stop_and_change(engine: Arc<MaglevEngine>, base: &Path, id: &str, change: impl FnOnce(&mut TorrentMeta)) {
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    engine.shutdown().unwrap();
    drop(engine);
    let mut saved = MetaStore::load(&base.join("session"));
    saved.update(id, change).unwrap();
    saved.save().unwrap();
}

// Maglev ends while it reads a torrent on a card. Loading it reads everything, and that is the reading it waits for. With
// the record still there, nothing is read by loading it, so the reading begins then.
#[test]
fn a_reading_that_an_end_of_maglev_cut_off_is_done_once_and_no_card_is_missing() {
    for record_left in [false, true] {
        let (engine, base, _card, id, show) = on_a_card(if record_left { "stay-cut-record" } else { "stay-cut" });
        stop_and_change(engine, &base, &id, |m| {
            m.check_first = true;
            m.health = None;
            m.paused_by = Some(HEALTH_STORAGE_UNAVAILABLE.into());
            m.queued = false;
            m.gate = vec![0];
            m.had = vec![0];
        });
        let record = base.join("session").join(format!("{id}.bitv"));
        if !record_left {
            std::fs::remove_file(&record).unwrap();
        }
        assert_eq!(super::super::gate::readings_at_start(&base.join("session"), &MetaStore::load(&base.join("session"))).len(), usize::from(!record_left));
        let engine = start_again(&base);
        // Nobody lets it go: Kotlin asks only for torrents that say their folder is closed.
        goes_on_and_never_says_the_card_is_missing(&engine, &id);
        let row = engine.meta.lock().get(&id).cloned().unwrap();
        assert!(!row.check_first && row.gate.is_empty() && row.mismatch.is_empty());
        assert_eq!(std::fs::read(show.join("a.bin")).unwrap(), vec![1u8; 16_384]);
        engine.shutdown().unwrap();
        let _ = std::fs::remove_dir_all(&base);
    }
}

// The card went during a reading, so the row waited as Maglev ended. The card is back at the start. The torrent is read when
// it is let go, not before that and again after it.
#[test]
fn a_torrent_that_waited_with_no_record_is_not_read_before_it_is_let_go() {
    let (engine, base, _card, id, _) = on_a_card("stay-waited");
    stop_and_change(engine, &base, &id, |m| {
        hold_for_storage(m, Shut::Card);
        m.check_first = true;
        m.had = vec![0];
    });
    std::fs::remove_file(base.join("session").join(format!("{id}.bitv"))).unwrap();
    let engine = start_again(&base);
    assert!(engine.session.is_restore_deferred(&id), "loading it would read everything");
    engine.set_health(&id, "").unwrap();
    until_row(&engine, &id, "goes on", |r| r["health"].is_null() && r["state"] == "DOWNLOADING");
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

// Another drive comes and goes beside the card while Maglev writes. That is no news about this card. Its own coming and
// going is, also between two looks.
#[cfg(any(target_os = "linux", target_os = "android"))]
#[test]
fn another_drive_says_nothing_about_this_card() {
    let (engine, base, card, id, show) = on_a_card("stay-stick");
    let folder = base.join("cards/SD");
    let stick = base.join("cards/STICK");
    std::fs::write(show.join("b.bin"), vec![2u8; 4_096]).unwrap();
    engine.mark_own_files();
    let stay = crate::folder_access::stay_of(&folder);
    for there in [true, false] {
        std::thread::sleep(Duration::from_millis(50));
        if there { std::fs::create_dir(&stick).unwrap() } else { std::fs::remove_dir(&stick).unwrap() }
        // Written on since, and a file begun since the last look.
        std::thread::sleep(Duration::from_millis(50));
        std::fs::write(show.join("b.bin"), vec![2u8; if there { 8_192 } else { 12_288 }]).unwrap();
        std::fs::write(show.join("c.bin"), vec![3u8; if there { 4_096 } else { 8_192 }]).unwrap();
        engine.mark_own_files();
        let row = engine.meta.lock().get(&id).cloned().unwrap();
        assert_eq!(row.health, None, "the card never went");
        assert!(!row.check_first && row.own.contains_key(&2));
        assert_eq!(crate::folder_access::stay_of(&folder), stay);
    }
    card.pull();
    card.put_back();
    assert_ne!(crate::folder_access::stay_of(&folder), stay, "a new stay");
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

// A whole file is never looked at for a mark, so a phone that only shares does no work for it.
#[test]
fn only_unfinished_files_are_looked_at_for_marks() {
    let (engine, base, _card, id, show) = on_a_card("stay-looks");
    assert_eq!(engine.mark_own_files(), 2, "two of the three files are still to come");
    engine.pause(&id).unwrap();
    for n in 1..3u8 {
        std::fs::write(show.join(["a.bin", "b.bin", "c.bin"][n as usize]), vec![n + 1; 16_384]).unwrap();
    }
    engine.recheck(&id, true).unwrap();
    until_row(&engine, &id, "whole", |r| r["progress_bytes"] == 49_152 && r["state"] != "CHECKING");
    engine.resume(&id).unwrap();
    until_row(&engine, &id, "runs again", |r| r["state"] != "PAUSED" && r["state"] != "QUEUED");
    for _ in 0..2 {
        assert_eq!(engine.mark_own_files(), 0);
    }
    assert!(!engine.own_in.lock().contains_key(&id), "a file ticked later is new to Maglev, whatever its card did");
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

// The lists that take the place of the record are saved before the check deletes it.
#[test]
fn what_was_held_is_saved_before_a_check_deletes_the_record() {
    let src = include_str!("../health.rs");
    let body = &src[src.find("fn let_go(").expect("let_go")..];
    let check = body.find("session.check_again(&h)").expect("the check");
    let kept = body.find("remember_had(m, had)").expect("the list");
    assert!(body[kept..check].contains("self.save_meta();"));
}
