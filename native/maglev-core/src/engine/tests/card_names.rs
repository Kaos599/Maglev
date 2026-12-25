//! A torrent with names a card can't hold. The tests run where every name works, so they look at the names on the disk.

use super::skipped_files::{bytes_of, torrent_of, Added};
use super::*;
use crate::folder_access::tests::Card;

fn torrent() -> Vec<u8> {
    let files: Vec<(String, Vec<u8>)> = [("a?.bin", 1), ("a*.bin", 2), ("ok.bin", 3)].map(|(f, n)| (f.to_string(), bytes_of(n))).to_vec();
    torrent_of(&files)
}

fn names(t: &Added) -> Vec<String> {
    t.handle()
        .with_metadata(|m| m.file_infos.iter().map(|f| f.relative_filename.to_string_lossy().into_owned()).collect())
        .unwrap()
}

fn on_disk(dir: &Path) -> Vec<String> {
    let entries = std::fs::read_dir(dir).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect());
    let mut found: Vec<String> = entries.unwrap_or_default();
    found.sort();
    found
}

const CLEAN: [&str; 3] = ["a_.bin", "a_ (1).bin", "ok.bin"];
const OWN: [&str; 3] = ["a?.bin", "a*.bin", "ok.bin"];

fn sorted(names: [&str; 3]) -> Vec<String> {
    let mut v = names.map(str::to_string).to_vec();
    v.sort();
    v
}

/// The whole torrent, its files already there under `names`.
fn whole(name: &str, names: [&str; 3]) -> Added {
    Added::with(name, torrent(), &[(names[0], bytes_of(1)), (names[1], bytes_of(2)), (names[2], bytes_of(3))], &[0, 1, 2])
}

#[test]
fn a_card_gets_clean_names_and_keeps_them() {
    let (engine, base) = debrid_test_engine("card-names");
    let dl = base.join("dl");
    let _card = Card::new(&dl);
    let path = base.join("s.torrent");
    std::fs::write(&path, torrent()).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false });
    let id = engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).unwrap().id;
    let mut t = Added { engine, dir: dl.join("Show"), base, id };
    wait_added(&t.engine, MaglevEngine::parse_id(&t.id).unwrap().1).expect("added");
    t.judged();
    assert_eq!(names(&t), CLEAN);
    assert_eq!(on_disk(&t.dir), sorted(CLEAN));
    let own = t.handle().with_metadata(|m| m.torrent_bytes.to_vec()).unwrap();
    let hash = librqbit::torrent_from_bytes(&own).unwrap().info_hash.as_string();
    assert_eq!(hash, t.id, "the torrent itself keeps its names");

    // The saved names count, whatever today's rule would say.
    let record = t.engine.session_dir.join("parts").join(&t.id).join("names.json");
    t.restart(|t| {
        let raw = std::fs::read_to_string(&record).unwrap();
        std::fs::write(&record, raw.replace("a_.bin", "b.bin")).unwrap();
        std::fs::rename(t.dir.join("a_.bin"), t.dir.join("b.bin")).unwrap();
    });
    assert_eq!(names(&t), ["b.bin", "a_ (1).bin", "ok.bin"]);
    assert_eq!(on_disk(&t.dir), sorted(["b.bin", "a_ (1).bin", "ok.bin"]), "no file was made anew");
    t.engine.delete(&t.id, true).unwrap();
    assert!(!t.dir.exists(), "every file goes under the name it has");
    assert!(!record.exists());
    t.end();
}

#[test]
fn the_phone_keeps_the_torrents_names() {
    let t = whole("phone-names", OWN);
    assert_eq!(names(&t), OWN);
    assert_eq!(on_disk(&t.dir), sorted(OWN));
    t.end();
}

#[test]
fn a_move_to_a_card_and_back_changes_the_names_with_the_files() {
    let t = whole("move-names", OWN);
    let there = t.base.join("card");
    let _card = Card::new(&there);
    let back = t.base.join("back");
    for (dest, expected) in [(&there, CLEAN), (&back, OWN)] {
        std::fs::create_dir_all(dest).unwrap();
        t.engine.move_storage(&t.id, &dest.to_string_lossy()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(30);
        while !t.engine.moves.lock().is_empty() {
            assert!(Instant::now() < deadline, "the move never ended");
            std::thread::sleep(Duration::from_millis(50));
        }
        t.judged();
        assert_eq!(names(&t), expected);
        assert_eq!(on_disk(&dest.join("Show")), sorted(expected));
        for (i, name) in expected.iter().enumerate() {
            assert_eq!(std::fs::read(dest.join("Show").join(name)).unwrap(), bytes_of(i as u8 + 1), "{name}");
        }
    }
    assert!(on_disk(&there).is_empty(), "nothing stays on the card");
    t.end();
}

#[test]
fn an_add_that_fails_leaves_nothing_in_the_folder() {
    let (engine, base) = debrid_test_engine("half-made");
    let dl = base.join("dl");
    std::fs::create_dir_all(&dl).unwrap();
    let path = base.join("s.torrent");
    std::fs::write(&path, torrent_of(&[("a.bin".into(), bytes_of(1)), (format!("{}.bin", "x".repeat(300)), bytes_of(2))])).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false });
    let e = engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).expect_err("the name is too long for any storage");
    assert!(!e.message.contains(&*dl.to_string_lossy()), "no inner path: {}", e.message);
    assert!(on_disk(&dl).is_empty());
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}
