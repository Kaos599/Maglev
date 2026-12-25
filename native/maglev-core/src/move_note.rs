//! The note a Move keeps on disk while it runs, so that one Android cut off can be finished.
//!
//! It is written before the first file is touched and goes when all files are in one folder. The first line is the plan, with
//! what every file looked like. Then comes a line before each file, one for each copy before its old file is deleted, and one
//! before a file goes back. After a stop only what these lines prove counts as Maglev's: a renamed file and a finished copy
//! by size and date, a half copy by being the start of the file beside it. Everything else is somebody else's and stays.
//! A note that is missing or can't be read proves nothing. Model: `specs/all-files-access/MoveFiles.tla`.

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Result, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::disk_names::{new_name, Names};
use crate::relocate::{FileMove, Mark, Moved, COPY_CHUNK};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct MovePlan {
    pub from: PathBuf,
    pub to: PathBuf,
    /// The folders were made for this torrent alone.
    pub own_folder: bool,
    /// The files stay in the old folder and are copied.
    pub stay: bool,
    /// The torrent only read its files in the old folder.
    pub read_only: bool,
    /// What Kotlin said about other downloads' files when the Move began.
    pub saved: HashMap<String, Vec<PathBuf>>,
    /// Every file that moves, inside the folder, and what it looked like. Without a look it was not there.
    pub files: Vec<(PathBuf, Option<Mark>)>,
    /// The names in the new folder that aren't the torrent's own, for `AddTorrentOptions::disk_names`. Decided once, so a
    /// move that goes on after a stop or an update ends under the same names.
    #[serde(default)]
    pub names: Names,
    /// The path in the new folder of each file that has another one there. The key is its path in the old folder.
    #[serde(default)]
    pub renamed: HashMap<PathBuf, PathBuf>,
}

impl MovePlan {
    /// Where a file of the old folder is in the new one.
    pub fn place(&self, rel: &Path) -> PathBuf {
        self.to.join(new_name(&self.renamed, rel))
    }
}

#[derive(Serialize, Deserialize)]
enum Step {
    /// The file is about to be moved, and its new name was free a moment ago.
    Going(PathBuf, Mark),
    /// The copy is whole and on the storage. Its old file is still there.
    Made(PathBuf, Mark),
    /// The file is about to go back, and its old name was free a moment ago.
    Back(PathBuf),
}

#[derive(Debug, Default)]
struct Seen {
    look: Option<Mark>,
    going: bool,
    made: Option<Mark>,
    back: bool,
}

#[derive(Debug)]
pub(crate) struct MoveNote {
    pub plan: MovePlan,
    seen: HashMap<PathBuf, Seen>,
    path: PathBuf,
    /// None when it is only read.
    file: Option<File>,
    len: u64,
}

fn dir(session: &Path) -> PathBuf {
    session.join("moving")
}

fn path_of(session: &Path, id: &str) -> PathBuf {
    dir(session).join(format!("{id}.json"))
}

pub(crate) fn exists(session: &Path, id: &str) -> bool {
    path_of(session, id).exists()
}

/// The torrents with a note.
pub(crate) fn ids(session: &Path) -> Vec<String> {
    let entries = std::fs::read_dir(dir(session)).into_iter().flatten().flatten();
    entries
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".json")).map(str::to_string))
        .filter(|id| id.len() == 40)
        .collect()
}

pub(crate) fn forget(session: &Path, id: &str) {
    let _ = std::fs::remove_file(path_of(session, id));
}

impl MoveNote {
    /// Writes the note of a new Move. No file may be touched when this fails.
    pub fn start(session: &Path, id: &str, plan: MovePlan) -> Result<Self> {
        let path = path_of(session, id);
        let mut line = serde_json::to_vec(&plan)?;
        line.push(b'\n');
        crate::meta::write_atomic(&path, &line)?;
        let _ = File::open(dir(session)).and_then(|d| d.sync_all());
        let file = OpenOptions::new().append(true).open(&path)?;
        Ok(Self::with(plan, path, Some(file), line.len() as u64))
    }

    #[cfg(test)]
    pub fn nowhere() -> Self {
        let plan = MovePlan {
            from: PathBuf::new(), to: PathBuf::new(), own_folder: false, stay: false, read_only: false, saved: HashMap::new(),
            files: Vec::new(), names: Names::new(), renamed: HashMap::new(),
        };
        Self::with(plan, PathBuf::new(), None, 0)
    }

    fn with(plan: MovePlan, path: PathBuf, file: Option<File>, len: u64) -> Self {
        let seen = plan.files.iter().map(|(rel, look)| (rel.clone(), Seen { look: *look, ..Seen::default() })).collect();
        Self { plan, seen, path, file, len }
    }

    /// The note as it is on disk, for a look. None when there is none, or none that can be read.
    pub fn read(session: &Path, id: &str) -> Option<Self> {
        let path = path_of(session, id);
        let raw = std::fs::read(&path).ok()?;
        let mut lines = raw.split_inclusive(|b| *b == b'\n').take_while(|l| l.ends_with(b"\n"));
        let first = lines.next()?;
        let plan: MovePlan = serde_json::from_slice(first).ok()?;
        let mut note = Self::with(plan, path, None, first.len() as u64);
        for line in lines {
            // A stop can leave the last line cut. What it would have said was not done yet.
            let Ok(step) = serde_json::from_slice::<Step>(line) else { break };
            note.take_in(step);
            note.len += line.len() as u64;
        }
        Some(note)
    }

    /// The same, to go on with it. Only while no Move of this torrent runs.
    pub fn open(session: &Path, id: &str) -> Option<Self> {
        let mut note = Self::read(session, id)?;
        let file = OpenOptions::new().append(true).open(&note.path).ok()?;
        file.set_len(note.len).ok()?;
        note.file = Some(file);
        Some(note)
    }

    /// All files are in one folder again.
    pub fn end(&mut self) {
        if self.file.take().is_some() {
            if let Err(e) = std::fs::remove_file(&self.path) {
                warn!("could not delete the note of a move: {e}");
            }
        }
    }

    fn take_in(&mut self, step: Step) {
        match step {
            Step::Going(rel, look) => {
                self.seen.insert(rel, Seen { look: Some(look), going: true, made: None, back: false });
            }
            Step::Made(rel, mark) => self.seen.entry(rel).or_default().made = Some(mark),
            Step::Back(rel) => self.seen.entry(rel).or_default().back = true,
        }
    }

    fn add(&mut self, step: Step, sync: bool) -> Result<()> {
        if let Some(file) = &mut self.file {
            let mut line = serde_json::to_vec(&step)?;
            line.push(b'\n');
            let written = file.write_all(&line).and_then(|()| if sync { file.sync_data() } else { Ok(()) });
            if let Err(e) = written {
                // Half a line would hide every later one.
                let _ = file.set_len(self.len);
                return Err(e);
            }
            self.len += line.len() as u64;
        }
        self.take_in(step);
        Ok(())
    }

    pub fn going(&mut self, rel: &Path, look: &Mark) -> Result<()> {
        self.add(Step::Going(rel.to_path_buf(), *look), false)
    }

    /// On the storage before this returns, because the old file goes next.
    pub fn made(&mut self, rel: &Path, copy: &Mark) -> Result<()> {
        self.add(Step::Made(rel.to_path_buf(), *copy), true)
    }

    pub fn back(&mut self, rel: &Path) -> Result<()> {
        self.add(Step::Back(rel.to_path_buf()), false)
    }

    pub fn knows(&self, rel: &Path) -> bool {
        self.seen.contains_key(rel)
    }

    /// Whether the file in the new folder is the one this Move put there.
    pub fn holds(&self, rel: &Path) -> bool {
        let (Some(seen), Some(to)) = (self.seen.get(rel), regular(&self.plan.to.join(rel))) else { return false };
        seen.put(&to, regular(&self.plan.from.join(rel)).as_ref()) || linked(&self.plan.from.join(rel), &self.plan.to.join(rel))
    }

    /// What a stop left of one file. Some when it is whole in the new folder and Maglev's. Its old file is gone then, unless
    /// the files `stay` or somebody else's has the name. A half copy goes, on either side. The caller holds both names.
    pub fn pick_up(&mut self, file: &FileMove, stay: bool) -> Option<Moved> {
        let seen = self.seen.get(&file.rel)?;
        let to = regular(&file.to)?;
        let from = regular(&file.from);
        if linked(&file.from, &file.to) && from.is_some_and(|f| seen.look.is_some_and(|l| l.same_after_stop(&f))) {
            // One file with two names, from a rename that is made of a link and an unlink.
            let _ = std::fs::remove_file(&file.from);
            return Some(Moved::found(file, to, None));
        }
        if seen.put(&to, from.as_ref()) {
            let Some(from) = from else { return Some(Moved::found(file, to, stay.then(|| seen.look.unwrap_or(to)))) };
            let known = seen.look.is_some_and(|l| l.same_after_stop(&from));
            if stay {
                return Some(Moved::found(file, to, Some(if known { from } else { seen.look.unwrap_or(to) })));
            }
            let half_back = || seen.back && start_of(&file.from, &file.to).is_ok_and(|a| a != Alike::No);
            if known || half_back() {
                remove_same(&file.from, &from);
            }
            return Some(Moved::found(file, to, None));
        }
        let from = from.filter(|_| seen.going)?;
        match start_of(&file.to, &file.from).unwrap_or(Alike::No) {
            Alike::No => None,
            Alike::Start => {
                remove_same(&file.to, &to);
                None
            }
            Alike::Whole => {
                File::open(&file.to).and_then(|f| f.sync_all()).ok()?;
                if !stay {
                    self.made(&file.rel, &to).ok()?;
                    remove_same(&file.from, &from);
                }
                Some(Moved::found(file, to, stay.then_some(from)))
            }
        }
    }
}

impl Seen {
    /// `to` is the copy that was noted, or the renamed file. With a file of the same look at the old name it was not renamed.
    fn put(&self, to: &Mark, from: Option<&Mark>) -> bool {
        let is = |known: &Option<Mark>, now: &Mark| known.is_some_and(|k| k.same_after_stop(now));
        is(&self.made, to) || (is(&self.look, to) && !from.is_some_and(|f| is(&self.look, f)))
    }
}

fn regular(path: &Path) -> Option<Mark> {
    path.symlink_metadata().ok().filter(|m| m.is_file()).map(|m| Mark::of(&m))
}

fn linked(a: &Path, b: &Path) -> bool {
    let (Ok(a), Ok(b)) = (a.symlink_metadata(), b.symlink_metadata()) else { return false };
    a.is_file() && a.nlink() > 1 && (a.dev(), a.ino()) == (b.dev(), b.ino())
}

fn remove_same(path: &Path, mark: &Mark) {
    let gone = Mark::at(path).and_then(|now| {
        if now == *mark { std::fs::remove_file(path) } else { Err(std::io::Error::other("the file changed")) }
    });
    if let Err(e) = gone {
        warn!("a file of a move that was cut off stays: {e}");
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Alike {
    Whole,
    Start,
    No,
}

/// Fills `buf` as far as the file goes.
fn read_full(file: &mut File, buf: &mut [u8]) -> Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        match file.read(&mut buf[n..])? {
            0 => break,
            more => n += more,
        }
    }
    Ok(n)
}

/// Whether `half` is a copy of `whole` that was cut off, so that nothing is lost with it. A power cut can leave zeros where the
/// last bytes were not on the storage yet.
fn start_of(half: &Path, whole: &Path) -> Result<Alike> {
    let (mut a, mut b) = (File::open(half)?, File::open(whole)?);
    let (la, lb) = (a.metadata()?.len(), b.metadata()?.len());
    if la > lb {
        return Ok(Alike::No);
    }
    let (mut x, mut y) = (vec![0u8; COPY_CHUNK], vec![0u8; COPY_CHUNK]);
    let mut same = true;
    loop {
        let n = read_full(&mut a, &mut x)?;
        if n == 0 {
            break;
        }
        let mut from = 0;
        if same {
            let m = read_full(&mut b, &mut y[..n])?;
            from = x[..n].iter().zip(&y[..m]).position(|(p, q)| p != q).unwrap_or(m);
            same = from == n;
        }
        if !same && x[from..n].iter().any(|v| *v != 0) {
            return Ok(Alike::No);
        }
    }
    Ok(if same && la == lb { Alike::Whole } else { Alike::Start })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::relocate::{execute_moves, plan_moves, rollback, MoveProgress};

    const ID: &str = "0123456789012345678901234567890123456789";

    struct Move {
        base: PathBuf,
        moves: Vec<FileMove>,
    }

    impl Move {
        fn new(name: &str, files: &[(&str, &[u8])]) -> Self {
            let base = std::env::temp_dir().join(format!("maglev-move-note-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&base);
            for d in ["old", "new"] {
                std::fs::create_dir_all(base.join(d)).unwrap();
            }
            for (name, bytes) in files {
                std::fs::write(base.join("old").join(name), bytes).unwrap();
            }
            let rels: Vec<PathBuf> = files.iter().map(|f| f.0.into()).collect();
            let moves = plan_moves(&base.join("old"), &base.join("new"), &rels);
            Self { base, moves }
        }

        fn start(&self) -> MoveNote {
            let files = self.moves.iter().map(|m| (m.rel.clone(), Mark::at(&m.from).ok())).collect();
            let plan = MovePlan {
                names: Default::default(), renamed: Default::default(),
                from: self.base.join("old"), to: self.base.join("new"), own_folder: true, stay: false, read_only: false,
                saved: HashMap::new(), files,
            };
            MoveNote::start(&self.base, ID, plan).unwrap()
        }

        fn stopped(&self) -> MoveNote {
            MoveNote::open(&self.base, ID).expect("a note")
        }

        /// A copy of the first file as a move over two storages makes it, up to but without the delete of the old file.
        fn copied(&self, note: &mut MoveNote) {
            let m = &self.moves[0];
            note.going(&m.rel, &Mark::at(&m.from).unwrap()).unwrap();
            crate::relocate::copy_file_chunked(&m.from, &m.to, &MoveProgress::default()).unwrap();
        }

        /// What is at the old and the new name of the first file.
        fn both(&self) -> (Option<Vec<u8>>, Option<Vec<u8>>) {
            (std::fs::read(&self.moves[0].from).ok(), std::fs::read(&self.moves[0].to).ok())
        }

        fn end(self) {
            let _ = std::fs::remove_dir_all(&self.base);
        }
    }

    fn bytes(b: &[u8]) -> Option<Vec<u8>> {
        Some(b.to_vec())
    }

    #[test]
    fn a_renamed_file_is_known_again_and_goes_back() {
        let t = Move::new("renamed", &[("a", b"aaaa"), ("b", b"bb")]);
        let mut note = t.start();
        execute_moves(&t.moves[..1], &MoveProgress::default(), false, &mut note, Vec::new()).unwrap();
        drop(note);
        let mut note = t.stopped();
        assert!(note.holds(Path::new("a")) && !note.holds(Path::new("b")));
        let done: Vec<Moved> = t.moves.iter().filter_map(|m| note.pick_up(m, false)).collect();
        assert_eq!(done.len(), 1);
        let done = execute_moves(&t.moves, &MoveProgress::default(), false, &mut note, done).unwrap();
        assert_eq!(done.len(), 2, "the rest follows, and the first is not moved twice");
        assert!(rollback(&done, &mut note).is_empty());
        assert_eq!(t.both(), (bytes(b"aaaa"), None));
        note.end();
        assert!(!exists(&t.base, ID));
        t.end();
    }

    #[test]
    fn a_half_copy_goes_and_the_old_file_stays() {
        // Cut short, given zeros by a power cut, reserved and still empty.
        for half in [&b"aa"[..], b"a\0\0\0", b""] {
            let t = Move::new("half", &[("a", b"aaaa")]);
            let mut note = t.start();
            t.copied(&mut note);
            std::fs::write(&t.moves[0].to, half).unwrap();
            drop(note);
            assert!(t.stopped().pick_up(&t.moves[0], false).is_none());
            assert_eq!(t.both(), (bytes(b"aaaa"), None), "{half:?}");
            t.end();
        }
    }

    #[test]
    fn a_whole_copy_is_kept_and_its_old_file_goes() {
        for noted in [false, true] {
            let t = Move::new("whole", &[("a", b"aaaa")]);
            let mut note = t.start();
            t.copied(&mut note);
            if noted {
                note.made(Path::new("a"), &Mark::at(&t.moves[0].to).unwrap()).unwrap();
            }
            drop(note);
            assert!(t.stopped().pick_up(&t.moves[0], false).is_some());
            assert_eq!(t.both(), (None, bytes(b"aaaa")));
            // Android ends Maglev again.
            assert!(t.stopped().pick_up(&t.moves[0], false).is_some(), "noted before the old file went");
            t.end();
        }
    }

    #[test]
    fn a_whole_copy_beside_a_file_that_stays_leaves_it() {
        let t = Move::new("stays", &[("a", b"aaaa")]);
        let mut note = t.start();
        t.copied(&mut note);
        drop(note);
        let mut note = t.stopped();
        let done = vec![note.pick_up(&t.moves[0], true).unwrap()];
        assert_eq!(t.both(), (bytes(b"aaaa"), bytes(b"aaaa")));
        assert!(rollback(&done, &mut note).is_empty());
        assert_eq!(t.both(), (bytes(b"aaaa"), None));
        t.end();
    }

    #[test]
    fn a_file_of_another_owner_is_never_taken_for_a_copy() {
        for theirs in [&b"zzzz"[..], b"aaaaz", b"ab"] {
            let t = Move::new("theirs", &[("a", b"aaaa")]);
            let mut note = t.start();
            t.copied(&mut note);
            std::fs::write(&t.moves[0].to, theirs).unwrap();
            assert!(t.stopped().pick_up(&t.moves[0], false).is_none());
            assert_eq!(t.both(), (bytes(b"aaaa"), bytes(theirs)));
            assert!(!t.stopped().holds(Path::new("a")));
            t.end();
        }
        // Not even one with the same start: this name's turn had not come.
        let t = Move::new("no-turn", &[("a", b"aaaa")]);
        t.start();
        std::fs::write(&t.moves[0].to, b"aa").unwrap();
        assert!(t.stopped().pick_up(&t.moves[0], false).is_none());
        assert_eq!(t.both(), (bytes(b"aaaa"), bytes(b"aa")));
        t.end();
    }

    #[test]
    fn a_file_that_came_to_the_old_name_stays() {
        let t = Move::new("old-name", &[("a", b"aaaa")]);
        let mut note = t.start();
        let done = execute_moves(&t.moves, &MoveProgress::default(), false, &mut note, Vec::new()).unwrap();
        std::fs::write(&t.moves[0].from, b"zz").unwrap();
        assert_eq!(rollback(&done, &mut note).len(), 1);
        drop(note);
        assert!(t.stopped().pick_up(&t.moves[0], false).is_some());
        assert_eq!(t.both(), (bytes(b"zz"), bytes(b"aaaa")));
        t.end();
    }

    #[test]
    fn a_way_back_that_was_cut_off_leaves_one_file() {
        for half in [&b"a"[..], b"aaaa"] {
            let t = Move::new("back", &[("a", b"aaaa")]);
            let mut note = t.start();
            execute_moves(&t.moves, &MoveProgress::default(), false, &mut note, Vec::new()).unwrap();
            note.back(Path::new("a")).unwrap();
            std::fs::write(&t.moves[0].from, half).unwrap();
            assert!(t.stopped().pick_up(&t.moves[0], false).is_some());
            assert_eq!(t.both(), (None, bytes(b"aaaa")));
            t.end();
        }
    }

    #[test]
    fn a_broken_note_proves_nothing_and_a_cut_line_only_itself() {
        let t = Move::new("broken", &[("a", b"aaaa"), ("b", b"bb")]);
        let mut note = t.start();
        t.copied(&mut note);
        let path = path_of(&t.base, ID);
        let whole = std::fs::read(&path).unwrap();
        std::fs::write(&path, [&whole[..], b"{\"Made\":[\"a\""].concat()).unwrap();
        let mut note = t.stopped();
        note.made(Path::new("a"), &Mark::at(&t.moves[0].to).unwrap()).unwrap();
        assert!(t.stopped().holds(Path::new("a")), "a line after a cut one is read");
        for broken in [&whole[..20], b""] {
            std::fs::write(&path, broken).unwrap();
            assert!(MoveNote::open(&t.base, ID).is_none());
        }
        t.end();
    }
}
