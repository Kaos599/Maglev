//! Files the person left out of a torrent. No file here ends on a piece, so the wanted one shares pieces with its
//! neighbours.

use super::*;

const LEN: usize = 20_000;
const PIECE: usize = 16_384;

fn bytes_of(n: u8) -> Vec<u8> {
    (0..LEN).map(|i| (i % 251) as u8 ^ n).collect()
}

fn torrent() -> Vec<u8> {
    let whole: Vec<u8> = [1u8, 2, 3].iter().flat_map(|n| bytes_of(*n)).collect();
    let mut t = b"d4:infod5:filesl".to_vec();
    for name in ["a.bin", "b.bin", "c.bin"] {
        t.extend_from_slice(format!("d6:lengthi{LEN}e4:pathl5:{name}ee").as_bytes());
    }
    let pieces: Vec<&[u8]> = whole.chunks(PIECE).collect();
    t.extend_from_slice(format!("e4:name4:Show12:piece lengthi{PIECE}e6:pieces{}:", pieces.len() * 20).as_bytes());
    for p in pieces {
        t.extend_from_slice(&sha1_of(p));
    }
    t.extend_from_slice(b"ee");
    t
}

struct Added {
    engine: Arc<MaglevEngine>,
    base: std::path::PathBuf,
    dir: std::path::PathBuf,
    id: String,
}

impl Added {
    /// Adds the torrent with `only` ticked over what is already in its folder, and waits for the check.
    fn new(name: &str, there: &[(&str, Vec<u8>)], only: &[usize]) -> Self {
        let (engine, base) = debrid_test_engine(name);
        let dl = base.join("dl");
        let dir = dl.join("Show");
        std::fs::create_dir_all(&dir).unwrap();
        for (f, bytes) in there {
            std::fs::write(dir.join(f), bytes).unwrap();
        }
        let path = base.join("s.torrent");
        std::fs::write(&path, torrent()).unwrap();
        let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false, "only_files": only });
        let added = engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).unwrap();
        let this = Self { engine, base, dir, id: added.id };
        wait_added(&this.engine, MaglevEngine::parse_id(&this.id).unwrap().1).expect("added");
        this.judged();
        this
    }

    fn handle(&self) -> Handle20 {
        self.engine.find(MaglevEngine::parse_id(&self.id).unwrap().1).expect("listed")
    }

    fn judged(&self) {
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            let _ = self.engine.run(OP_TIMEOUT, self.engine.tick());
            let open = self.engine.meta.lock().get(&self.id).is_none_or(|m| !m.gate.is_empty());
            let state = self.engine.find(MaglevEngine::parse_id(&self.id).unwrap().1).map(|h| rq_state(&h.stats()));
            if !open && matches!(state, Some(RqState::Paused | RqState::Live)) {
                return;
            }
            assert!(Instant::now() < deadline, "the check never ended");
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    fn read(&self, name: &str) -> Vec<u8> {
        std::fs::read(self.dir.join(name)).unwrap()
    }

    fn kept(&self) -> std::path::PathBuf {
        self.engine.session_dir.join("parts").join(&self.id)
    }

    fn end(self) {
        let _ = self.engine.shutdown();
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

#[test]
fn a_skipped_file_that_was_there_outlives_the_removal_with_files() {
    let t = Added::new("skipped-remove", &[("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN])], &[0]);
    t.engine.delete(&t.id, true).unwrap();
    assert!(!t.dir.join("a.bin").exists(), "the torrent's own file goes");
    assert_eq!(t.read("b.bin"), vec![9; LEN], "the person's file stays, and so does its folder");
    assert!(!t.kept().exists(), "nothing is left in Maglev's folder");
    t.end();
}

#[test]
fn a_file_answered_with_skip_them_outlives_the_removal_with_files() {
    let t = Added::new("skipped-answer", &[("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN])], &[0, 1]);
    assert_eq!(t.engine.meta.lock().get(&t.id).unwrap().mismatch, vec![1]);
    t.engine.resolve_files(&t.id, "skip_mismatch", "[]", "").unwrap();
    assert!(t.handle().maglev_not_ours().contains(&1));
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(t.read("b.bin"), vec![9; LEN]);
    assert!(!t.dir.join("a.bin").exists());
    t.end();
}

#[test]
fn a_file_with_an_open_question_outlives_the_removal_with_files() {
    let t = Added::new("skipped-open", &[("a.bin", bytes_of(1)), ("b.bin", vec![9; 500])], &[0, 1]);
    assert_eq!(t.read("b.bin"), vec![9; 500], "a shorter file is not made longer before the answer");
    let to = t.base.join("other");
    let refused = t.engine.move_storage(&t.id, &to.to_string_lossy()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported, "the answer comes before a Move");
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(t.read("b.bin"), vec![9; 500]);
    t.end();
}

// The piece a.bin shares with b.bin is there, because the person's b.bin has the right bytes. From then on it is read
// from Maglev's own folder, whatever happens to b.bin, also after a check of every piece.
#[test]
fn a_shared_piece_is_kept_apart_from_the_skipped_file() {
    let t = Added::new("skipped-piece", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2))], &[0]);
    assert!(t.handle().stats().finished, "nothing has to be downloaded");
    assert!(t.kept().join("1").exists());
    std::fs::write(t.dir.join("b.bin"), vec![9; LEN]).unwrap();
    t.engine.recheck(&t.id, true).unwrap();
    t.judged();
    assert!(t.handle().stats().finished, "the wanted file is still whole");
    assert_eq!(t.read("b.bin"), vec![9; LEN]);
    t.end();
}

#[test]
fn a_skipped_file_that_is_there_is_asked_about_when_it_is_ticked() {
    let t = Added::new("skipped-tick", &[("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN])], &[0]);
    t.engine.set_included_files(&t.id, "[0,1]").unwrap();
    t.judged();
    {
        let meta = t.engine.meta.lock();
        let m = meta.get(&t.id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_MISMATCH));
        assert_eq!(m.mismatch, vec![1]);
    }
    assert_eq!(t.read("b.bin"), vec![9; LEN], "nothing is written before the answer");
    t.end();
}

#[test]
fn a_skipped_file_that_is_not_there_is_made_with_the_kept_bytes_when_it_is_ticked() {
    let t = Added::new("skipped-new", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2))], &[0]);
    std::fs::remove_file(t.dir.join("b.bin")).unwrap();
    t.engine.set_included_files(&t.id, "[0,1]").unwrap();
    let made = t.read("b.bin");
    let shared = 2 * PIECE - LEN;
    assert_eq!(made[..shared], bytes_of(2)[..shared], "the piece a.bin needs is still whole");
    assert!(t.handle().maglev_not_ours() == [2].into_iter().collect());
    t.end();
}

// A torrent of an earlier version has no record. What is surely Maglev's own leftover goes with it, the rest stays.
#[test]
fn a_torrent_without_a_record_keeps_every_skipped_file_that_may_be_the_persons() {
    let t = Added::new("skipped-old", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2))], &[0]);
    let session = t.engine.session_dir.clone();
    // The end of a.bin's last piece and nothing else, written after the add. c.bin has another length.
    std::fs::write(t.dir.join("b.bin"), &bytes_of(2)[..2 * PIECE - LEN]).unwrap();
    std::fs::write(t.dir.join("c.bin"), vec![7; 300]).unwrap();
    std::fs::remove_file(t.kept().join("files.json")).unwrap();
    super::super::not_ours::recover(&session, &t.engine.meta.lock());
    let record = librqbit::maglev_not_ours::read_record(&t.kept()).unwrap().expect("a record");
    assert_eq!(record, [2].into_iter().collect());
    t.end();
}

// Remove file deletes Maglev's copy. What the person puts at the name afterwards is theirs.
#[test]
fn a_file_put_where_a_removed_one_was_is_the_persons() {
    let t = Added::new("skipped-removed", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2))], &[0, 1]);
    t.engine.remove_files(&t.id, "[1]").unwrap();
    assert!(t.handle().maglev_not_ours().contains(&1));
    assert!(!t.dir.join("b.bin").exists());
    std::fs::write(t.dir.join("b.bin"), vec![9; LEN]).unwrap();
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(t.read("b.bin"), vec![9; LEN]);
    assert!(!t.dir.join("a.bin").exists());
    t.end();
}

#[test]
fn a_second_tick_keeps_the_question_about_the_first_file() {
    let there = [("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN]), ("c.bin", vec![8; LEN])];
    let t = Added::new("skipped-two-ticks", &there, &[0]);
    t.engine.set_included_files(&t.id, "[0,1]").unwrap();
    // As it is while the first check still goes on.
    t.engine.meta.lock().update(&t.id, |m| {
        m.gate = vec![1];
        m.mismatch.clear();
        m.health = None;
    });
    t.engine.set_included_files(&t.id, "[0,1,2]").unwrap();
    t.judged();
    assert_eq!(t.engine.meta.lock().get(&t.id).unwrap().mismatch, vec![1, 2]);
    assert_eq!((t.read("b.bin"), t.read("c.bin")), (vec![9; LEN], vec![8; LEN]));
    t.end();
}

#[test]
fn a_different_file_in_the_picked_folder_is_asked_about() {
    let t = Added::new("skipped-folder", &[("a.bin", bytes_of(1))], &[0]);
    let other = t.base.join("other");
    std::fs::create_dir_all(other.join("Show")).unwrap();
    for (name, n) in [("a.bin", 9), ("b.bin", 8)] {
        std::fs::write(other.join("Show").join(name), vec![n; LEN]).unwrap();
    }
    t.engine.resolve_files(&t.id, "folder", "[]", other.to_str().unwrap()).unwrap();
    t.judged();
    {
        let meta = t.engine.meta.lock();
        let m = meta.get(&t.id).unwrap();
        assert_eq!((m.health.as_deref(), &m.mismatch), (Some(HEALTH_FILES_MISMATCH), &vec![0]));
    }
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(std::fs::read(other.join("Show/a.bin")).unwrap(), vec![9; LEN]);
    assert_eq!(std::fs::read(other.join("Show/b.bin")).unwrap(), vec![8; LEN]);
    t.end();
}

#[test]
fn without_a_readable_record_every_skipped_file_is_the_persons() {
    for broken in [false, true] {
        let t = Added::new(&format!("skipped-unread-{broken}"), &[("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN])], &[0]);
        let record = t.kept().join("files.json");
        std::fs::remove_file(&record).unwrap();
        if broken {
            std::fs::write(&record, "[1,").unwrap();
        }
        t.engine.recheck(&t.id, true).unwrap();
        t.judged();
        assert_eq!(t.handle().maglev_not_ours(), [1, 2].into_iter().collect());
        t.engine.delete(&t.id, true).unwrap();
        assert_eq!(t.read("b.bin"), vec![9; LEN]);
        t.end();
    }
}
