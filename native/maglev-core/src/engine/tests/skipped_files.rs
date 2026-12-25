//! Files the person left out of a torrent. No file here ends on a piece, so the wanted one shares pieces with its
//! neighbours.

use super::*;

const LEN: usize = 20_000;
const PIECE: usize = 16_384;

pub(super) fn bytes_of(n: u8) -> Vec<u8> {
    (0..LEN).map(|i| (i % 251) as u8 ^ n).collect()
}

fn torrent() -> Vec<u8> {
    let files: Vec<(String, Vec<u8>)> = [("a.bin", 1), ("b.bin", 2), ("c.bin", 3)].map(|(f, n)| (f.to_string(), bytes_of(n))).to_vec();
    torrent_of(&files)
}

pub(super) fn torrent_of(files: &[(String, Vec<u8>)]) -> Vec<u8> {
    let whole: Vec<u8> = files.iter().flat_map(|f| f.1.clone()).collect();
    let mut t = b"d4:infod5:filesl".to_vec();
    for (name, bytes) in files {
        t.extend_from_slice(format!("d6:lengthi{}e4:pathl{}:{name}ee", bytes.len(), name.len()).as_bytes());
    }
    let pieces: Vec<&[u8]> = whole.chunks(PIECE).collect();
    t.extend_from_slice(format!("e4:name4:Show12:piece lengthi{PIECE}e6:pieces{}:", pieces.len() * 20).as_bytes());
    for p in pieces {
        t.extend_from_slice(&sha1_of(p));
    }
    t.extend_from_slice(b"ee");
    t
}

pub(super) struct Added {
    pub(super) engine: Arc<MaglevEngine>,
    pub(super) base: std::path::PathBuf,
    pub(super) dir: std::path::PathBuf,
    pub(super) id: String,
}

impl Added {
    /// Adds the torrent with `only` ticked over what is already in its folder, and waits for the check.
    pub(super) fn new(name: &str, there: &[(&str, Vec<u8>)], only: &[usize]) -> Self {
        Self::with(name, torrent(), there, only)
    }

    pub(super) fn with(name: &str, torrent: Vec<u8>, there: &[(&str, Vec<u8>)], only: &[usize]) -> Self {
        let (engine, base) = debrid_test_engine(name);
        let dl = base.join("dl");
        let dir = dl.join("Show");
        std::fs::create_dir_all(&dir).unwrap();
        for (f, bytes) in there {
            std::fs::write(dir.join(f), bytes).unwrap();
        }
        let path = base.join("s.torrent");
        std::fs::write(&path, torrent).unwrap();
        let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false, "only_files": only });
        let added = engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).unwrap();
        let this = Self { engine, base, dir, id: added.id };
        wait_added(&this.engine, MaglevEngine::parse_id(&this.id).unwrap().1).expect("added");
        this.judged();
        this
    }

    /// Ends Maglev, changes what is on the disk, and starts it again.
    pub(super) fn restart(&mut self, meanwhile: impl FnOnce(&Self)) {
        self.engine.shutdown().unwrap();
        meanwhile(self);
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let (session, dl) = (self.engine.session_dir.clone(), self.base.join("dl"));
        self.engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
        self.judged();
    }

    pub(super) fn handle(&self) -> Handle20 {
        self.engine.find(MaglevEngine::parse_id(&self.id).unwrap().1).expect("listed")
    }

    pub(super) fn judged(&self) {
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

    pub(super) fn read(&self, name: &str) -> Vec<u8> {
        std::fs::read(self.dir.join(name)).unwrap()
    }

    fn kept(&self) -> std::path::PathBuf {
        self.engine.session_dir.join("parts").join(&self.id)
    }

    pub(super) fn end(self) {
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

// 1.7 wrote a skipped file that is smaller than a piece whole, and the start of the one after it, because the wanted file's
// last piece holds them. It kept no record. The wanted file has a wrong piece in its middle here, which only a check of
// every piece finds, so a torrent that still counts as finished wasn't read whole.
#[test]
fn a_torrent_of_1_7_with_a_small_file_left_out_is_not_read_whole() {
    let bytes = |n: u8, len: usize| -> Vec<u8> { (0..len).map(|i| (i % 249) as u8 ^ n).collect() };
    let files = [("a.bin".to_string(), bytes(1, 100_000)), ("b.txt".to_string(), bytes(2, 5_000)), ("c.bin".to_string(), bytes(3, LEN))];
    let there: Vec<(&str, Vec<u8>)> = files.iter().map(|f| (f.0.as_str(), f.1.clone())).collect();
    let mut t = Added::with("skipped-1-7", torrent_of(&files), &there, &[0]);
    assert!(t.handle().stats().finished);
    let mut wrong = files[0].1.clone();
    wrong[3 * PIECE + 5] ^= 0xff;
    let shared = 7 * PIECE - 105_000;
    t.restart(|t| {
        std::fs::remove_dir_all(t.kept()).unwrap();
        std::fs::write(t.dir.join("a.bin"), &wrong).unwrap();
        std::fs::write(t.dir.join("c.bin"), &files[2].1[..shared]).unwrap();
    });
    assert!(t.handle().stats().finished, "the first start after the update");
    assert_eq!(t.handle().maglev_not_ours(), [1].into_iter().collect());
    assert!(t.kept().join("6").exists(), "the shared piece is kept apart from the small file");

    // Android ends Maglev after the record is written and before the piece is copied.
    t.restart(|t| std::fs::remove_file(t.kept().join("6")).unwrap());
    assert!(t.handle().stats().finished, "the next start goes on with the saved list");
    assert!(t.kept().join("6").exists());

    // From here on nothing of the person's file is needed.
    t.restart(|t| std::fs::write(t.dir.join("b.txt"), vec![9; 5_000]).unwrap());
    assert!(t.handle().stats().finished);
    assert_eq!(t.read("b.txt"), vec![9; 5_000]);

    // The wrong piece is really there: a check of every piece finds it.
    t.engine.recheck(&t.id, true).unwrap();
    t.judged();
    assert!(!t.handle().stats().finished);
    t.end();
}

// Nobody else puts files into the folder where Maglev keeps a download until it is copied to a picked one.
#[test]
fn a_skipped_file_in_maglevs_own_folder_is_maglevs() {
    let t = Added::new("skipped-staged", &[("a.bin", bytes_of(1)), ("b.bin", vec![9; LEN])], &[0]);
    let saved = std::fs::read_to_string(t.engine.session_dir.join("session.json")).unwrap();
    for (n, folder, theirs) in [
        (0, "Android/data/com.maglev/files/Download/Staging/Show", vec![]),
        (1, "Android/data/com.other/files/Show", vec![1, 2]),
        (2, "Download/Staging/Show", vec![1, 2]),
    ] {
        let (dir, session) = (t.base.join(folder), t.base.join(format!("session-{n}")));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(&session).unwrap();
        std::fs::write(dir.join("b.bin"), vec![9; LEN]).unwrap();
        let mut db: serde_json::Value = serde_json::from_str(&saved).unwrap();
        for row in db["torrents"].as_object_mut().unwrap().values_mut() {
            row["output_folder"] = dir.to_str().unwrap().into();
        }
        std::fs::write(session.join("session.json"), db.to_string()).unwrap();
        std::fs::write(session.join(format!("{}.torrent", t.id)), torrent()).unwrap();
        super::super::not_ours::recover(&session, &t.engine.meta.lock());
        let record = librqbit::maglev_not_ours::read_record(&librqbit::maglev_not_ours::dir_in(&session, &t.id)).unwrap();
        assert_eq!(record, Some(theirs.into_iter().collect()), "{folder}");
    }
    t.end();
}

// The files are made while no lock is held. What is left to do under it is one record, however many files there are.
#[test]
fn ticking_thousands_of_files_does_one_thing_under_the_lock() {
    const FILES: usize = 5_000;
    let files: Vec<(String, Vec<u8>)> = (0..FILES).map(|i| (format!("f{i:05}"), vec![i as u8; 10])).collect();
    let t = Added::with("skipped-many", torrent_of(&files), &[], &[0]);
    let h = t.handle();
    let all: HashSet<usize> = (0..FILES).collect();
    {
        let _tick = t.engine.handle.block_on(t.engine.tick_lock.lock());
        assert!(!t.engine.make_files(&h, &all).unwrap(), "none was there");
    }
    let made = h.maglev_not_ours_work();
    assert!(made >= FILES as u64 - 1, "{made}");
    assert_eq!(h.maglev_not_ours().len(), FILES - 1, "made, and not taken yet");
    t.engine.take_files(&t.id, &h, &all).unwrap();
    assert_eq!(h.maglev_not_ours_work() - made, 1, "one record and no file");
    assert!(h.maglev_not_ours().is_empty());
    assert!(t.dir.join("f04999").exists());
    t.end();
}

/// b.bin is wanted, a.bin was unticked while Maglev's: deleted by hand, and the person's own file put there.
fn unticked_and_replaced(name: &str) -> Added {
    let t = Added::new(name, &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2)), ("c.bin", bytes_of(3))], &[0, 1, 2]);
    t.engine.set_included_files(&t.id, "[1,2]").unwrap();
    std::fs::remove_file(t.dir.join("a.bin")).unwrap();
    std::fs::write(t.dir.join("a.bin"), b"my own").unwrap();
    t
}

#[test]
fn a_file_put_where_an_unticked_one_was_deleted_by_hand_outlives_the_removal_with_files() {
    let t = unticked_and_replaced("unticked-remove");
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(t.read("a.bin"), b"my own");
    assert!(!t.dir.join("b.bin").exists());
    t.end();
}

#[test]
fn a_file_put_where_an_unticked_one_was_is_asked_about_when_it_is_ticked() {
    let t = unticked_and_replaced("unticked-tick");
    t.engine.set_included_files(&t.id, "[0,1,2]").unwrap();
    t.judged();
    assert_eq!(t.read("a.bin"), b"my own");
    let m = t.engine.meta.lock().get(&t.id).cloned().unwrap();
    assert_eq!((m.health.as_deref(), m.mismatch), (Some(HEALTH_FILES_MISMATCH), vec![0]));
    t.end();
}

#[test]
fn an_unticked_file_replaced_while_maglev_was_closed_is_the_persons() {
    let mut t = Added::new("unticked-closed", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2)), ("c.bin", bytes_of(3))], &[0, 1, 2]);
    t.engine.set_included_files(&t.id, "[1,2]").unwrap();
    t.restart(|t| std::fs::write(t.dir.join("a.bin"), b"my own").unwrap());
    assert!(t.handle().maglev_not_ours().contains(&0));
    t.engine.delete(&t.id, true).unwrap();
    assert_eq!(t.read("a.bin"), b"my own");
    t.end();
}

#[test]
fn an_unticked_file_that_nobody_touched_goes_with_the_torrent() {
    let mut t = Added::new("unticked-ours", &[("a.bin", bytes_of(1)), ("b.bin", bytes_of(2)), ("c.bin", bytes_of(3))], &[0, 1, 2]);
    t.engine.set_included_files(&t.id, "[1,2]").unwrap();
    t.restart(|_| ());
    t.engine.delete(&t.id, true).unwrap();
    assert!(!t.dir.join("a.bin").exists());
    t.end();
}

#[test]
fn the_second_of_two_names_that_differ_only_in_case_is_left_out() {
    let files = vec![("Cover.jpg".to_string(), bytes_of(1)), ("cover.jpg".to_string(), bytes_of(2)), ("b.bin".to_string(), bytes_of(3))];
    let t = Added::with("twins", torrent_of(&files), &[], &[0, 1, 2]);
    assert_eq!(t.handle().only_files().map(|mut o| { o.sort_unstable(); o }), Some(vec![0, 2]));
    let err = t.engine.set_included_files(&t.id, "[0,1,2]").unwrap_err();
    assert_eq!(err.code, ErrorCode::Unsupported);
    t.end();
}
