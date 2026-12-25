//! Moving on: a finished torrent in Maglev's own folder goes on sharing from its saved copy, and the first copy is freed.
//!
//! The order is the whole safety of it. Every piece of the saved copy is read back and matches. A note is on disk. The
//! torrent's saved row names the picked folder, which is one file put in place in one step. Only then, and after the
//! saved files are looked at once more, are the first files deleted. Where anything is not sure, both copies stay.

use super::*;
use crate::takeover::{claim, claim_key, piece_ok, Layout, Source as PieceSource};
use serde::Deserialize;
use std::io;
use std::os::unix::fs::MetadataExt;

/// Room the switch needs for the note and the session. Without it a torrent that shares could end up not loaded.
const SWITCH_ROOM: u64 = 16 * 1024 * 1024;

/// What a file looked like. Within one run of Maglev all of it has to be the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Look {
    size: u64,
    mtime: (i64, i64),
    ctime: (i64, i64),
    dev: u64,
    ino: u64,
}

impl Look {
    fn at(path: &Path) -> io::Result<Look> {
        let m = std::fs::symlink_metadata(path)?;
        if !m.is_file() {
            return Err(io::Error::other("not a file"));
        }
        Ok(Look {
            size: m.len(),
            mtime: (m.mtime(), m.mtime_nsec()),
            ctime: (m.ctime(), m.ctime_nsec()),
            dev: m.dev(),
            ino: m.ino(),
        })
    }

    /// A restart or a card put back can number the same file anew, so only size and date count across one.
    fn same_after_start(&self, now: &Look) -> bool {
        self.size == now.size && (self.mtime == now.mtime || crate::relocate::other_zone(self.mtime, now.mtime))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct SavedFile {
    rel: PathBuf,
    look: Look,
}

/// On disk from before the switch until the first copy is freed: which files Maglev still owes a delete, and what the
/// saved ones looked like when every piece of them matched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Note {
    staged: PathBuf,
    saved: PathBuf,
    /// The staged folder was made for this torrent alone.
    own_folder: bool,
    /// Nothing proves that Maglev made the saved files. The torrent then only reads them, for good.
    #[serde(default)]
    unproven: bool,
    files: Vec<SavedFile>,
}

fn notes_dir(session_dir: &Path) -> PathBuf {
    session_dir.join("move-on")
}

fn note_path(session_dir: &Path, id: &str) -> PathBuf {
    notes_dir(session_dir).join(format!("{id}.json"))
}

fn sync_dir(dir: &Path) {
    let _ = std::fs::File::open(dir).and_then(|d| d.sync_all());
}

impl Note {
    fn load(session_dir: &Path, id: &str) -> Option<Note> {
        serde_json::from_slice(&std::fs::read(note_path(session_dir, id)).ok()?).ok()
    }

    fn save(&self, session_dir: &Path, id: &str) -> io::Result<()> {
        write_atomic(&note_path(session_dir, id), &serde_json::to_vec(self)?)?;
        sync_dir(&notes_dir(session_dir));
        Ok(())
    }

    fn drop_from(session_dir: &Path, id: &str) {
        let _ = std::fs::remove_file(note_path(session_dir, id));
    }

    /// The saved files as they were when they were read, as far as this can be told after a restart.
    fn saved_looks_the_same(&self) -> bool {
        self.files.iter().all(|f| Look::at(&self.saved.join(&f.rel)).is_ok_and(|now| f.look.same_after_start(&now)))
    }

    /// Nothing about the saved files changed since they were read in this run.
    fn saved_is_as_read(&self) -> bool {
        self.files.iter().all(|f| Look::at(&self.saved.join(&f.rel)).is_ok_and(|now| now == f.look))
    }

    /// Something of the first copy is left. With nothing left there is no first copy to go back to.
    fn staged_has_any(&self) -> bool {
        self.files.iter().any(|f| Look::at(&self.staged.join(&f.rel)).is_ok_and(|now| now.size > 0 && now.size == f.look.size))
    }

    fn staged_has_all(&self) -> bool {
        self.files.iter().all(|f| Look::at(&self.staged.join(&f.rel)).is_ok_and(|now| now.size == f.look.size))
    }
}

/// Is there a note for this torrent? Its files are then in two places, and nothing else may change where it points.
pub(super) fn has_note(session_dir: &Path, id: &str) -> bool {
    note_path(session_dir, id).exists()
}

/// The note of a torrent that has moved on: what its saved files looked like when they were read whole. It says nothing about
/// any other folder, and goes when the torrent is removed.
fn moved_path(session_dir: &Path, id: &str) -> PathBuf {
    notes_dir(session_dir).join(format!("{id}.moved"))
}

fn note_ids(session_dir: &Path) -> Vec<String> {
    ids_of(session_dir, ".json")
}

fn ids_of(session_dir: &Path, end: &str) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(notes_dir(session_dir)) else { return Vec::new() };
    entries
        .flatten()
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(end)).map(str::to_string))
        .filter(|id| id.len() == 40)
        .collect()
}

/// The saved files can't be judged now, and nothing may be given up for that: Android closed their folder, or the card they
/// are on is out. A torrent whose first copy is all there can go on from it while the card is away.
fn wait_for_saved(note: &Note) -> bool {
    crate::folder_access::must_wait(&note.saved)
        || (crate::http_dl::rules::card_is_out(&note.saved) && !note.staged_has_all())
}

/// Puts notes straight before librqbit opens a file, and answers which torrents have one left. Those are saved as paused, so
/// none runs before its saved copy was read again. Every other note ends here:
/// - one that can't be read, whose torrent is gone, or whose torrent has another folder says nothing any more;
/// - a row that still names the first folder never switched;
/// - when a saved file changed or is gone, the row goes back to the first copy. Files of it that were freed already are
///   then missing, and the person is asked. With nothing left of it the row stays, and the saved files are only read.
pub(super) fn recover(session_dir: &Path) -> HashSet<String> {
    let mut open = HashSet::new();
    let ids = note_ids(session_dir);
    let path = session_dir.join("session.json");
    let db = std::fs::read(&path).ok().and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok());
    let Some(mut db) = db.filter(|_| !ids.is_empty()) else { return open };
    let mut ended = Vec::new();
    let mut changed = false;
    for id in ids {
        let row = db.get_mut("torrents").and_then(|t| t.as_object_mut()).and_then(|rows| {
            rows.values_mut().find(|r| r["info_hash"].as_str().is_some_and(|h| h.eq_ignore_ascii_case(&id)))
        });
        let (Some(note), Some(row)) = (Note::load(session_dir, &id), row.and_then(|r| r.as_object_mut())) else {
            warn!("the note of {id} says nothing any more; both copies stay");
            ended.push(id);
            continue;
        };
        if row.get("output_folder").and_then(|f| f.as_str()).map(Path::new) != Some(note.saved.as_path()) {
            ended.push(id);
            continue;
        }
        // Files can look gone in a folder Android closed. The torrent waits, and this is looked at when it opens.
        if wait_for_saved(&note) || note.saved_looks_the_same() {
            changed |= row.insert("is_paused".into(), true.into()) != Some(true.into());
            open.insert(id);
            continue;
        }
        let staged = note.staged.to_str().filter(|_| note.staged_has_any());
        // Without its record of pieces the files are read whole before anything is taken for granted.
        if let Err(e) = std::fs::remove_file(session_dir.join(format!("{id}.bitv"))) {
            if e.kind() != io::ErrorKind::NotFound {
                open.insert(id);
                continue;
            }
        }
        if let Some(staged) = staged {
            row.insert("output_folder".into(), staged.into());
            row.remove("read_only_files");
        } else {
            row.insert("read_only_files".into(), true.into());
        }
        changed = true;
        ended.push(id);
    }
    if changed {
        let saved = serde_json::to_vec(&db).map_err(io::Error::from).and_then(|raw| write_atomic(&path, &raw));
        if let Err(e) = saved {
            warn!("could not put the torrents that were moving on straight: {e}");
            open.extend(ended);
            return open;
        }
        sync_dir(session_dir);
    }
    for id in ended {
        Note::drop_from(session_dir, &id);
    }
    open
}

/// What reading a saved copy showed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Seen {
    Whole,
    Differs,
    /// A piece can't be read, or the files changed meanwhile. It may work another time.
    Unsure,
    /// This storage can't say whether it kept the bytes, so the first copy is never given up for them.
    NeverSure,
    /// Maglev is closing, or the read has to rest. It goes on at the same piece.
    Stopped,
}

/// A long read is not tried for ever: this often, further and further apart, and then both copies stay.
const READ_TRIES: u32 = 3;
const READ_WAITS: [Duration; 2] = [Duration::from_secs(600), Duration::from_secs(3600)];

/// How often a read looks whether it has to rest.
const READ_LOOKS: Duration = Duration::from_secs(1);

/// On disk, so a start doesn't begin the tries again.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Tries {
    count: u32,
    files: Vec<SavedFile>,
}

fn tries_path(session_dir: &Path, id: &str) -> PathBuf {
    notes_dir(session_dir).join(format!("{id}.tries"))
}

impl Tries {
    /// The tries at these very files, 0 for any others.
    fn at(session_dir: &Path, id: &str, files: &[SavedFile]) -> u32 {
        let tries = std::fs::read(tries_path(session_dir, id)).ok().and_then(|raw| serde_json::from_slice::<Tries>(&raw).ok());
        tries
            .filter(|t| {
                t.files.len() == files.len()
                    && t.files.iter().zip(files).all(|(a, b)| a.rel == b.rel && a.look.same_after_start(&b.look))
            })
            .map_or(0, |t| t.count)
    }
}

/// The files a read was at, and its next piece.
pub(crate) type ReadPlace = (Vec<SavedFile>, usize);

/// A saved copy that was read back, or found different, and what its files looked like.
#[derive(Clone)]
pub(crate) struct SavedRead {
    /// Where the first copy was when the read began. The person can move the torrent during a long read, and the files in
    /// the folder they chose are not a first copy to free.
    staged: PathBuf,
    saved: PathBuf,
    files: Vec<SavedFile>,
    whole: bool,
}

impl SavedRead {
    fn is_for(&self, plan: &Plan) -> bool {
        self.staged == plan.staged && self.saved == plan.saved
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MoveOnResult {
    /// Every piece of the saved copy matches.
    Whole,
    /// The torrent shares from the saved copy and the first one is freed.
    Moved,
    /// The saved copy is not the torrent's any more. Both stay.
    Differs,
    /// Not now: nothing was changed, or a note says what is left to do.
    Later,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct MoveOnAnswer {
    pub result: MoveOnResult,
}

/// The start of 2020. No torrent of Maglev is older: a phone whose clock was never set says 1970.
const CLOCK_IS_SET: i64 = 1_577_836_800;

/// So many seconds a copy that was made after the finish can look older than it. The finish is noted by the engine's pass, up
/// to a second after the copy could begin, both times are cut to whole seconds, and a FAT card keeps even seconds only. A
/// small torrent is copied within that time.
const NOTED_LATE: i64 = 3;

/// Whether the files may be taken for a torrent that finished at `finished_at` without a proof that Maglev made them. An
/// earlier version recorded a file the person already had like one it wrote itself. Its copies were written after the
/// torrent finished, and a file it found there was older. A time that is unknown, from a clock that was not set or in the
/// future says nothing.
///
/// What `NOTED_LATE` gives away is a file of the person's with the very same bytes, written in those last seconds of the
/// download. It loses nothing by that: files taken without a proof are only read, and stay when the torrent is removed.
fn written_after(files: &[SavedFile], finished_at: i64, now: i64) -> bool {
    finished_at >= CLOCK_IS_SET && files.iter().all(|f| f.look.mtime.0 + NOTED_LATE >= finished_at && f.look.mtime.0 <= now)
}

/// The torrent only reads its files and can't share them as they are now: a piece doesn't match any more. It needs the
/// person's answer then, since a download would write over a file that may be theirs.
pub(super) fn waits_for_answer(h: &Handle20, stats: &TorrentStats) -> bool {
    h.maglev_read_only()
        && match rq_state(stats) {
            RqState::Live | RqState::Paused => !real_finished(h, stats) && !nothing_selected(h),
            RqState::Error => {
                stats.error.as_deref().is_some_and(|e| e.contains(librqbit::storage::filesystem::READ_ONLY_FILES))
            }
            _ => false,
        }
}

/// The folder has files Maglev may not write over, so a new download needs another one.
pub(super) fn folder_is_read_only(h: &Handle20) -> Result<(), EngineError> {
    if h.maglev_read_only() {
        return Err(old_files_stay());
    }
    Ok(())
}

pub(super) fn old_files_stay() -> EngineError {
    EngineError::new(ErrorCode::Permission, "That folder holds the old files. Pick a different folder.")
}

/// Two folders that hold one another, however they are spelled.
pub(super) fn overlap(a: &Path, b: &Path) -> bool {
    let real = |p: &Path| PathBuf::from(claim_key(&p.canonicalize().unwrap_or_else(|_| p.to_path_buf())));
    let (a, b) = (real(a), real(b));
    a.starts_with(&b) || b.starts_with(&a)
}

struct Plan {
    layout: Layout,
    staged: PathBuf,
    saved: PathBuf,
    own_folder: bool,
    /// Path, length, padding, in torrent order.
    files: Vec<(PathBuf, u64, bool)>,
}

impl Plan {
    fn real_files(&self) -> impl Iterator<Item = (&PathBuf, u64)> + '_ {
        self.files.iter().filter(|f| !f.2).map(|f| (&f.0, f.1))
    }

    /// None when a saved file is gone, is no file, or has another length.
    fn looks(&self) -> Option<Vec<SavedFile>> {
        self.real_files()
            .map(|(rel, len)| {
                let look = Look::at(&self.saved.join(rel)).ok().filter(|l| l.size == len)?;
                Some(SavedFile { rel: rel.clone(), look })
            })
            .collect()
    }

    /// Reads the pieces of the saved copy from `from` on, and says where it ended.
    fn read_pieces(&self, from: usize, mut stop: impl FnMut() -> bool) -> (Seen, usize) {
        let sources: Vec<PieceSource> = self
            .files
            .iter()
            .map(|(rel, _, padding)| if *padding { PieceSource::Zeros } else { PieceSource::Own(self.saved.join(rel)) })
            .collect();
        let mut buf = Vec::new();
        for p in from..self.layout.hashes.len() {
            if stop() {
                return (Seen::Stopped, p);
            }
            match piece_ok(&self.layout, &sources, p, &mut buf) {
                Some(true) => {}
                Some(false) => return (Seen::Differs, p),
                None => return (Seen::Unsure, p),
            }
        }
        (Seen::Whole, self.layout.hashes.len())
    }

    /// Whether the bytes that were read are on the storage itself, and librqbit can open the files.
    fn kept_by_storage(&self) -> Seen {
        let mut seen = Seen::Whole;
        for (rel, _) in self.real_files() {
            let path = self.saved.join(rel);
            // librqbit opens every file to read and write, also to share it.
            if !can_open_for_write(&path) {
                return Seen::Unsure;
            }
            let Ok(file) = std::fs::File::open(&path) else { return Seen::Unsure };
            match crate::meta::ask_sync(|| file.sync_all()) {
                Ok(crate::meta::Synced::OnStorage) => {}
                Ok(crate::meta::Synced::NoSyncHere) => seen = Seen::NeverSure,
                Err(_) => return Seen::Unsure,
            }
        }
        seen
    }
}

impl MaglevEngine {
    /// What moving on would touch, or None while this torrent must stay as it is.
    fn move_on_plan(&self, id: &str, h: &Handle20, staged: &Path, saved: &Path) -> Option<Plan> {
        if self.moves.lock().contains_key(id) || self.admitting.lock().contains_key(id) || !saved.is_absolute() {
            return None;
        }
        // Its files may be the person's, so they are no first copy to free.
        if h.maglev_read_only() {
            return None;
        }
        let ready = self.meta.lock().get(id).is_some_and(|m| {
            m.health.is_none() && m.gate.is_empty() && m.pending.is_none() && m.last_error.is_none() && m.host_ticket.is_none()
        });
        let stats = h.stats();
        if !ready || !matches!(rq_state(&stats), RqState::Live | RqState::Paused) || !real_finished(h, &stats) {
            return None;
        }
        // A piece can reach into a skipped file, and that one was never saved.
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        let all = h.with_metadata(|m| {
            m.file_infos.iter().enumerate().all(|(i, f)| f.attrs.padding || only.as_ref().is_none_or(|o| o.contains(&i)))
        });
        if !all.unwrap_or(false) || crate::folder_access::must_wait(saved) {
            return None;
        }
        Self::plan_between(h, staged, saved)
    }

    /// The files in both places, when they can be told from the torrent and the two folders are apart.
    fn plan_between(h: &Handle20, staged: &Path, saved: &Path) -> Option<Plan> {
        let (bytes, files) = h
            .with_metadata(|m| {
                let files: Vec<(PathBuf, u64, bool)> =
                    m.file_infos.iter().map(|f| (f.relative_filename.clone(), f.len, f.attrs.padding)).collect();
                (m.torrent_bytes.clone(), files)
            })
            .ok()?;
        let layout = Layout::from_torrent(&bytes)?;
        let total: u64 = files.iter().map(|f| f.1).sum();
        let same_files = layout.files.len() == files.len()
            && layout.files.iter().zip(&files).all(|(a, b)| a.len == b.1 && a.padding == b.2);
        let plain = |rel: &Path| rel.components().all(|c| matches!(c, std::path::Component::Normal(_)));
        if total == 0
            || !same_files
            || layout.hashes.len() as u64 != total.div_ceil(layout.piece_len)
            || !files.iter().all(|f| f.2 || (f.0.file_name().is_some() && plain(&f.0)))
            || overlap(staged, saved)
        {
            return None;
        }
        let own_folder = subfolder_for(&h.name().unwrap_or_default(), files.len())
            .is_some_and(|name| staged.file_name().is_some_and(|f| f == name.as_str()));
        Some(Plan { layout, staged: staged.to_path_buf(), saved: saved.to_path_buf(), own_folder, files })
    }

    /// Reads the saved copy, only to read. An answer stands for as long as the files look the same, so a copy that
    /// differs is not read again and again.
    fn read_saved(&self, id: &str, plan: &Plan) -> Seen {
        let Some(before) = plan.looks() else { return Seen::Differs };
        let known = self.saved_reads.lock().get(id).filter(|r| r.is_for(plan) && r.files == before).map(|r| r.whole);
        if let Some(whole) = known {
            return if whole { Seen::Whole } else { Seen::Differs };
        }
        let from = self.read_places.lock().remove(id).filter(|(files, _)| *files == before).map_or(0, |(_, at)| at);
        let paused = self.paused_by_person(id);
        let mut next_look = Instant::now();
        let (mut seen, at) = plan.read_pieces(from, || {
            if self.shutting_down.load(Ordering::SeqCst) {
                return true;
            }
            if Instant::now() < next_look {
                return false;
            }
            next_look = Instant::now() + READ_LOOKS;
            self.read_must_rest(id, paused)
        });
        if seen == Seen::Stopped && at > 0 {
            self.read_places.lock().insert(id.to_string(), (before.clone(), at));
        }
        if seen == Seen::Whole {
            seen = plan.kept_by_storage();
        }
        if matches!(seen, Seen::Whole | Seen::Differs) && plan.looks().as_ref() != Some(&before) {
            seen = Seen::Unsure;
        }
        match seen {
            Seen::Whole | Seen::Differs => {
                let (staged, saved) = (plan.staged.clone(), plan.saved.clone());
                let read = SavedRead { staged, saved, files: before, whole: seen == Seen::Whole };
                self.saved_reads.lock().insert(id.to_string(), read);
            }
            Seen::Unsure => self.count_try(id, before, 1),
            Seen::NeverSure => self.count_try(id, before, READ_TRIES),
            Seen::Stopped => {}
        }
        seen
    }

    /// None when the torrent is not in the list.
    fn paused_by_person(&self, id: &str) -> Option<bool> {
        self.meta.lock().get(id).map(|m| m.paused_by.as_deref() == Some(PAUSED_BY_USER))
    }

    /// A long read makes way for a video that plays, for the person's battery rules unless they let this torrent run anyway,
    /// and for a torrent that was paused or removed since it began (`paused`: what `paused_by_person` said then).
    fn read_must_rest(&self, id: &str, paused: Option<bool>) -> bool {
        let power = self.blocked.lock().iter().any(|t| t == "battery" || t == "charging_only");
        let anyway = self.meta.lock().get(id).is_some_and(|m| m.allowed_anyway);
        let now = self.paused_by_person(id);
        stream_active() || (power && !anyway) || (now != paused && now != Some(false))
    }

    fn count_try(&self, id: &str, files: Vec<SavedFile>, tries: u32) {
        let count = Tries::at(&self.session_dir, id, &files) + tries;
        let wait = READ_WAITS[(count.max(1) as usize - 1).min(READ_WAITS.len() - 1)];
        self.read_waits.lock().insert(id.to_string(), Instant::now() + wait);
        let saved = serde_json::to_vec(&Tries { count, files }).map_err(io::Error::from);
        if let Err(e) = saved.and_then(|raw| write_atomic(&tries_path(&self.session_dir, id), &raw)) {
            warn!("could not count a failed read of {id}: {e}");
        }
    }

    /// The answer without a read: not yet, or not again.
    fn read_not_now(&self, id: &str, files: &[SavedFile]) -> Option<MoveOnResult> {
        if Tries::at(&self.session_dir, id, files) >= READ_TRIES {
            return Some(MoveOnResult::Differs);
        }
        let waits = self.read_waits.lock().get(id).is_some_and(|at| Instant::now() < *at);
        waits.then_some(MoveOnResult::Later)
    }

    fn may_take_unproven(&self, id: &str, files: &[SavedFile]) -> bool {
        let finished_at = self.meta.lock().get(id).map_or(0, |m| m.timing.finished_at);
        written_after(files, finished_at, now_secs())
    }

    /// `nativeCheckSaved`: reads every piece of the torrent's copy in `folder` back. Nothing is changed. Blocking, and long for
    /// a big torrent. `unproven`: nothing proves that Maglev made these files (see `written_after`).
    pub fn check_saved(&self, id: &str, folder: &str, unproven: bool) -> Result<MoveOnAnswer, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let Some(plan) = self.move_on_plan(&id, &h, h.output_folder(), Path::new(folder)) else {
            return Ok(MoveOnAnswer { result: MoveOnResult::Later });
        };
        let looks = plan.looks();
        let result = match looks {
            // Asked first: a file of the person is not even read.
            Some(files) if unproven && !self.may_take_unproven(&id, &files) => MoveOnResult::Differs,
            Some(files) => self.read_not_now(&id, &files).unwrap_or_else(|| match self.read_saved(&id, &plan) {
                Seen::Whole => MoveOnResult::Whole,
                Seen::Differs | Seen::NeverSure => MoveOnResult::Differs,
                Seen::Unsure | Seen::Stopped => MoveOnResult::Later,
            }),
            None => MoveOnResult::Differs,
        };
        Ok(MoveOnAnswer { result })
    }

    /// True when another download has one of these files, or may have. An add that has not opened its files yet waits for
    /// the claim on them.
    fn others_use(&self, id: &str, plan: &Plan) -> bool {
        let paths: Vec<PathBuf> =
            plan.real_files().flat_map(|(rel, _)| [plan.staged.join(rel), plan.saved.join(rel)]).collect();
        !self.used_elsewhere(id, &paths, &SavedElsewhere::new()).is_empty()
    }

    /// The same for the first copy alone. Once the torrent shares from the saved one, that one may have a second user: it is
    /// read whole before the first copy goes, and every removal asks who else uses a file.
    fn others_use_first(&self, id: &str, plan: &Plan) -> bool {
        let paths: Vec<PathBuf> = plan.real_files().map(|(rel, _)| plan.staged.join(rel)).collect();
        !self.used_elsewhere(id, &paths, &SavedElsewhere::new()).is_empty()
    }

    /// Marks the torrent as moving, which keeps the planner, Resume, Remove and a second run away from it.
    fn mark_moving_on(self: &Arc<Self>, id: &str, h: &Handle20) -> Option<MoveGuard> {
        let stats = h.stats();
        let entry = MoveEntry {
            private_discovery: self.meta.lock().get(id).is_some_and(|m| m.private_discovery),
            progress: Arc::new(MoveProgress::new(stats.total_bytes)),
            name: h.name().unwrap_or_else(|| "Unnamed torrent".to_string()),
            total_bytes: stats.total_bytes,
            progress_bytes: stats.progress_bytes,
            finished: real_finished(h, &stats),
            folder: h.output_folder().to_string_lossy().into_owned(),
        };
        let mut moves = self.moves.lock();
        if moves.contains_key(id) {
            return None;
        }
        moves.insert(id.to_string(), Arc::new(entry));
        Some(MoveGuard { engine: self.clone(), id: id.to_string() })
    }

    /// Points the torrent at `folder`. Its saved row changes in one step, and it is never without one. `read`: the note
    /// of the pieces just read there, so librqbit tries a few instead of reading all of them again. When it can't be added
    /// there it is added back where it was, and the answer is the error.
    /// `only_read`: the files there are never written, see `Note::unproven`.
    async fn repoint(
        &self, id: &str, h: &Handle20, folder: &Path, read: Option<&Note>, only_read: bool,
    ) -> Result<Handle20, EngineError> {
        let hash = h.info_hash();
        let bytes = h
            .with_metadata(|m| m.torrent_bytes.clone())
            .map_err(|_| EngineError::internal("This torrent has no info to check yet"))?;
        let pieces = Layout::from_torrent(&bytes).map(|l| l.hashes.len()).unwrap_or(0);
        while !Session::recheck_ready(h) {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let _tick = self.tick_lock.lock().await;
        let _admission = {
            let _meta = self.meta.lock();
            if self.admitting.lock().contains_key(id) || !self.owns_handle(h) {
                return Err(EngineError::internal("This torrent is changing. Try again in a moment."));
            }
            super::add::AdmissionGuard::new(self, id)
        };
        // Another run of the engine may own the session by the time this is done.
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err(EngineError::not_initialized());
        }
        // The wait for the lock can be long, and librqbit cuts a file that grew meanwhile to the torrent's length.
        if read.is_some_and(|note| !note.saved_is_as_read()) {
            return Err(EngineError::internal("The saved files changed. They were left as they are."));
        }
        let private = self.meta.lock().get(id).is_some_and(|m| m.private_discovery);
        let old = h.output_folder().to_path_buf();
        self.session.detach_for_recheck(h, false, false).await.map_err(|e| {
            let (code, message) = classify_runtime_error(&format!("{e:#}"));
            EngineError::new(code, message)
        })?;
        let mut failed = None;
        let places = [
            (folder, read.is_some(), only_read),
            (old.as_path(), false, h.maglev_read_only()),
        ];
        for (to, whole, read_only_files) in places {
            if whole {
                self.write_full_bitfield(id, pieces);
            } else {
                let _ = std::fs::remove_file(self.session_dir.join(format!("{id}.bitv")));
            }
            let opts = AddTorrentOptions {
                preferred_id: Some(h.id()),
                restore_hash: Some(hash),
                // A file deleted at this moment is found missing. It is never made again.
                keep_missing_files: true,
                read_only_files,
                // Only a saved copy with the torrent's own names is taken.
                disk_names: whole.then(Default::default),
                ..Self::readd_options(&bytes, h.only_files(), to.to_string_lossy().into_owned(), None, private)
            };
            match self.session.add_torrent(AddTorrent::from_bytes(bytes.clone()), Some(opts)).await {
                Ok(AddTorrentResponse::Added(_, new)) => {
                    self.apply_readd_settings(id, &new);
                    self.forget_file_snapshot(id);
                    self.forget_proven(id);
                    self.meta.lock().update(id, |m| {
                        m.unticked.clear();
                        m.user_gen = m.user_gen.wrapping_add(1);
                        start_missing_recheck(m);
                        m.queued = m.paused_by.is_none();
                    });
                    self.save_meta();
                    self.session.finish_retry(hash);
                    return match failed {
                        Some(e) => Err(e),
                        None => Ok(new),
                    };
                }
                Ok(_) => failed = Some(EngineError::internal("This torrent is changing. Try again in a moment.")),
                Err(e) => {
                    warn!("could not point {id} at its other copy: {e:#}");
                    failed = failed.or(Some(classify_add_error(&format!("{e:#}"))));
                }
            }
        }
        Err(failed.unwrap_or_else(|| EngineError::internal("Couldn't move the files. Try again.")))
    }

    fn write_full_bitfield(&self, id: &str, pieces: usize) {
        let mut bits = vec![0xffu8; pieces.div_ceil(8)];
        if let (Some(last), rest @ 1..) = (bits.last_mut(), pieces % 8) {
            *last = 0xffu8 << (8 - rest);
        }
        // Without it every piece is read once more, which is only slower.
        if let Err(e) = write_atomic(&self.session_dir.join(format!("{id}.bitv")), &bits) {
            warn!("could not save the pieces of {id}: {e}");
        }
    }

    /// The folder in the torrent's row on disk.
    fn saved_row_folder(&self, id: &str) -> Option<PathBuf> {
        let db: serde_json::Value = serde_json::from_slice(&std::fs::read(self.session_dir.join("session.json")).ok()?).ok()?;
        db.get("torrents")?.as_object()?.values()
            .find(|r| r["info_hash"].as_str().is_some_and(|h| h.eq_ignore_ascii_case(id)))?
            .get("output_folder")?.as_str().map(PathBuf::from)
    }

    /// `nativeShareFromSaved`: after `check_saved` said `whole`, shares from `folder` and frees the first copy.
    /// `unproven` files are only read from then on, and stay when the torrent is removed with its files.
    pub fn share_from_saved(self: &Arc<Self>, id: &str, folder: &str, unproven: bool) -> Result<MoveOnAnswer, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let later = Ok(MoveOnAnswer { result: MoveOnResult::Later });
        let Some(plan) = self.move_on_plan(&id, &h, h.output_folder(), Path::new(folder)) else { return later };
        // Claimed before it is asked who else uses the files: an add that comes after the answer waits for the claim.
        let Some(_claim) = self.claim_both(&plan) else { return later };
        let Some(note) = self.note_for(&id, &plan, unproven, stream_active()) else { return later };
        let Some(_moving) = self.mark_moving_on(&id, &h) else { return later };
        if !crate::http_dl::driver::free_space(&self.session_dir).is_some_and(|free| free >= SWITCH_ROOM) {
            return Err(EngineError::new(ErrorCode::DiskFull, "Storage is full. Free up some space, then try again."));
        }
        note.save(&self.session_dir, &id).map_err(|e| {
            let (code, message) = move_error(&e);
            EngineError::new(code, message)
        })?;
        self.unsettled.lock().insert(id.clone());
        let moved = match self.handle.block_on(self.repoint(&id, &h, &plan.saved, Some(&note), note.unproven)) {
            Ok(moved) => moved,
            Err(e) => {
                // A row that already names the saved folder still needs its note.
                if self.saved_row_folder(&id).as_deref() == Some(plan.staged.as_path()) {
                    self.settled(&id);
                }
                return Err(e);
            }
        };
        Ok(MoveOnAnswer { result: self.finish_move_on(&id, &moved, &note) })
    }

    /// The note for a saved copy that this run of Maglev read whole and that still looks the same. None while a video plays,
    /// while another download uses one of the files, and when the first copy is not whole or is the same file.
    fn note_for(&self, id: &str, plan: &Plan, unproven: bool, playing: bool) -> Option<Note> {
        let read = self.saved_reads.lock().get(id).filter(|r| r.whole && r.is_for(plan)).cloned()?;
        if playing || plan.looks().as_ref() != Some(&read.files) || self.others_use(id, plan) {
            return None;
        }
        if unproven && !self.may_take_unproven(id, &read.files) {
            return None;
        }
        let (staged, saved) = (plan.staged.clone(), plan.saved.clone());
        let note = Note { staged, saved, own_folder: plan.own_folder, unproven, files: read.files };
        let two_files = note.files.iter().all(|f| {
            Look::at(&note.staged.join(&f.rel)).is_ok_and(|s| s.size == f.look.size && (s.dev, s.ino) != (f.look.dev, f.look.ino))
        });
        two_files.then_some(note)
    }

    fn claim_both(&self, plan: &Plan) -> Option<crate::takeover::Claim> {
        claim(plan.real_files().flat_map(|(rel, _)| [claim_key(&plan.staged.join(rel)), claim_key(&plan.saved.join(rel))]).collect())
    }

    /// The torrent points at the saved copy. Frees the first copy when librqbit agrees that it is whole, and goes back to
    /// the first copy when it isn't.
    fn finish_move_on(&self, id: &str, h: &Handle20, note: &Note) -> MoveOnResult {
        let checked = self.handle.block_on(async { tokio::time::timeout(RECHECK_SETTLE, h.wait_until_initialized()).await });
        if !matches!(checked, Ok(Ok(()))) || self.shutting_down.load(Ordering::SeqCst) {
            return MoveOnResult::Later;
        }
        if !note.saved_is_as_read() || !real_finished(h, &h.stats()) {
            self.go_back(id, h, note);
            return MoveOnResult::Differs;
        }
        self.save_file_snapshot(id, &self.collect_file_stamps(h));
        self.free_or_go_back(id, h, note)
    }

    fn free_or_go_back(&self, id: &str, h: &Handle20, note: &Note) -> MoveOnResult {
        let result = self.free_first_copy(id, note);
        if result == MoveOnResult::Later && !note.saved_is_as_read() && !wait_for_saved(note) {
            self.go_back(id, h, note);
            return MoveOnResult::Differs;
        }
        result
    }

    /// The note is done with, and the torrent may run again.
    fn settled(&self, id: &str) {
        Note::drop_from(&self.session_dir, id);
        if self.unsettled.lock().remove(id) {
            self.meta.lock().update(id, |m| m.queued = m.paused_by.is_none());
        }
    }

    /// Back to the first copy. What was freed of it is missing there, and Maglev may download that again, since the folder is
    /// its own. With nothing left of it the torrent stays with the saved files and only reads them.
    fn go_back(&self, id: &str, h: &Handle20, note: &Note) {
        self.saved_reads.lock().remove(id);
        if self.shutting_down.load(Ordering::SeqCst) {
            return;
        }
        let (folder, only_read) = if note.staged_has_any() { (&note.staged, false) } else { (&note.saved, true) };
        match self.handle.block_on(self.repoint(id, h, folder, None, only_read)) {
            Ok(_) => self.settled(id),
            Err(e) => warn!("could not leave the saved copy of {id}: {e}"),
        }
    }

    /// Deletes the first copy. Only called in the run of Maglev that read the saved copy, with its looks in `note`. The saved
    /// row has to be on the disk itself, or a power cut could bring back a row that names deleted files.
    fn free_first_copy(&self, id: &str, note: &Note) -> MoveOnResult {
        let on_disk = std::fs::File::open(self.session_dir.join("session.json")).and_then(|f| f.sync_all()).is_ok();
        sync_dir(&self.session_dir);
        if !on_disk || self.shutting_down.load(Ordering::SeqCst) || self.saved_row_folder(id).as_deref() != Some(note.saved.as_path()) {
            return MoveOnResult::Later;
        }
        if !delete_first_files(note, |f, now| f.look == *now) {
            if !note.saved_is_as_read() {
                return MoveOnResult::Later;
            }
            // Trying again would be refused again. The torrent is whole where it is.
            warn!("some of the first copy of {id} can't be deleted; it stays");
        }
        // Without it a later removal couldn't tell a file the person changed since, so the note stays until this works.
        if let Err(e) = std::fs::rename(note_path(&self.session_dir, id), moved_path(&self.session_dir, id)) {
            warn!("could not keep what the saved files of {id} look like: {e}");
            return MoveOnResult::Later;
        }
        sync_dir(&notes_dir(&self.session_dir));
        self.settled(id);
        let _ = std::fs::remove_file(tries_path(&self.session_dir, id));
        self.saved_reads.lock().remove(id);
        MoveOnResult::Moved
    }

    /// The files of a torrent that moved on whose size or date is not what it was when Maglev read them whole, by index. They
    /// may be the person's work now, so a removal leaves them. The file snapshot can't say this: it takes on the date of a file
    /// that kept its size. A file Maglev itself wrote again since counts as changed too, and stays. Empty for a torrent that
    /// never moved on, or that has another folder by now.
    pub(super) fn changed_since_moved(&self, id: &str, h: &Handle20) -> HashSet<usize> {
        let folder = h.output_folder();
        let mut then: Option<HashMap<PathBuf, Look>> = None;
        for path in [note_path(&self.session_dir, id), moved_path(&self.session_dir, id)] {
            let raw = match std::fs::read(&path) {
                Ok(raw) => raw,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(_) => Vec::new(),
            };
            match serde_json::from_slice::<Note>(&raw) {
                Ok(note) if note.saved.as_path() != folder => {}
                Ok(note) => {
                    then = Some(note.files.into_iter().map(|f| (f.rel, f.look)).collect());
                    break;
                }
                // It moved on, and nothing tells what its files were. All of them stay.
                Err(_) => {
                    then = Some(HashMap::new());
                    break;
                }
            }
        }
        let Some(then) = then else { return HashSet::new() };
        h.with_metadata(|m| {
            let files = m.file_infos.iter().enumerate().filter(|(_, f)| !f.attrs.padding);
            files
                .filter(|(_, f)| match Look::at(&folder.join(&f.relative_filename)) {
                    Ok(now) => !then.get(&f.relative_filename).is_some_and(|look| look.same_after_start(&now)),
                    Err(e) => e.kind() != io::ErrorKind::NotFound,
                })
                .map(|(i, _)| i)
                .collect()
        })
        .unwrap_or_default()
    }

    /// Goes on with what a stop left: reads the saved copy again and frees the first one, or goes back to it. Then the first
    /// copies of torrents that were removed. On a thread of its own, one run at a time.
    pub(crate) fn settle_move_ons(self: &Arc<Self>) {
        self.go_on_moving();
        let ids = note_ids(&self.session_dir);
        let left = ids_of(&self.session_dir, LEFT);
        if (ids.is_empty() && left.is_empty())
            || self.shutting_down.load(Ordering::SeqCst)
            || self.settling.swap(true, Ordering::SeqCst)
        {
            return;
        }
        let me = self.clone();
        self.handle.spawn_blocking(move || {
            let _reset = ScanReset(&me.settling);
            for id in ids {
                me.settle_move_on(&id);
            }
            for id in left {
                // A torrent that is still in the list waits for its turn here, paused, so those come first.
                if note_ids(&me.session_dir).is_empty() {
                    me.settle_left_copy(&id);
                }
            }
        });
    }

    /// None and `Later` leave the note for the next time: the torrent is being checked or changed, a video plays, Android
    /// closed the folder, the card is out, or a read failed and is tried again. Every other case ends it.
    fn settle_move_on(self: &Arc<Self>, id: &str) -> Option<MoveOnResult> {
        let h = self.find(Self::parse_id(id).ok()?.1)?;
        if self.shutting_down.load(Ordering::SeqCst) || self.admitting.lock().contains_key(id) {
            return None;
        }
        if self.moves.lock().contains_key(id) || !has_note(&self.session_dir, id) {
            return None;
        }
        let note = Note::load(&self.session_dir, id).filter(|note| h.output_folder() == note.saved);
        let Some(note) = note else {
            // A switch can have begun since the look above, and then this is its note.
            let _moving = self.mark_moving_on(id, &h)?;
            if self.owns_handle(&h) {
                self.settled(id);
            }
            return Some(MoveOnResult::Differs);
        };
        if wait_for_saved(&note) {
            return Some(MoveOnResult::Later);
        }
        let stats = h.stats();
        let state = rq_state(&stats);
        if matches!(state, RqState::Initializing { .. }) {
            return None;
        }
        let whole = state != RqState::Error && (real_finished(&h, &stats) || nothing_selected(&h)) && note.saved_looks_the_same();
        let plan = Self::plan_between(&h, &note.staged, &note.saved).filter(|_| whole);
        let Some(plan) = plan.filter(|plan| !self.others_use_first(id, plan)) else {
            let _moving = self.mark_moving_on(id, &h)?;
            self.go_back(id, &h, &note);
            return Some(MoveOnResult::Differs);
        };
        if stream_active() {
            return Some(MoveOnResult::Later);
        }
        // Not marked as moving while it reads, which can take long: the person can still remove the torrent.
        let seen = match plan.looks().and_then(|files| self.read_not_now(id, &files)) {
            Some(MoveOnResult::Later) => return Some(MoveOnResult::Later),
            // It failed too often.
            Some(_) => Seen::Differs,
            None => self.read_saved(id, &plan),
        };
        let _moving = self.mark_moving_on(id, &h)?;
        if seen == Seen::Stopped || !self.owns_handle(&h) || !has_note(&self.session_dir, id) {
            return None;
        }
        // The folder can have closed during the read, and one failed read says nothing about the files. Going back from here
        // would download them again, or leave them only read for good.
        if matches!(seen, Seen::Unsure | Seen::NeverSure) || wait_for_saved(&note) {
            return Some(MoveOnResult::Later);
        }
        if seen != Seen::Whole {
            self.go_back(id, &h, &note);
            return Some(MoveOnResult::Differs);
        }
        let _claim = self.claim_both(&plan)?;
        // Another download can have come to the first copy during the read. The next look sends the torrent back.
        if self.others_use_first(id, &plan) {
            return Some(MoveOnResult::Later);
        }
        let read = self.saved_reads.lock().get(id).filter(|r| r.whole && r.is_for(&plan)).cloned()?;
        Some(self.free_or_go_back(id, &h, &Note { files: read.files, ..note }))
    }

    /// A held torrent is let go once its folder opens, but not onto a saved copy that changed while its first copy is
    /// still there: it goes back to that one first.
    pub(super) fn must_go_back_first(self: &Arc<Self>, id: &str) -> bool {
        // Nor onto half of its files, when a move was cut off.
        if self.is_unfinished(id) {
            self.go_on_moving();
            return true;
        }
        let Some(note) = Note::load(&self.session_dir, id) else { return false };
        let back = self.saved_row_folder(id).as_deref() == Some(note.saved.as_path())
            && !note.saved_looks_the_same();
        self.settle_move_ons();
        back
    }

    /// The first copy of a torrent that already shares from its saved one. Asked before the torrent is removed, since what
    /// its pieces are goes with it.
    pub(super) fn first_copy(&self, id: &str) -> Option<FirstCopy> {
        let note = Note::load(&self.session_dir, id)?;
        let h = self.find(Self::parse_id(id).ok()?.1).filter(|h| h.output_folder() == note.saved)?;
        let plan = Self::plan_between(&h, &note.staged, &note.saved)?;
        let torrent = h.with_metadata(|m| m.torrent_bytes.to_vec()).ok()?;
        Some(FirstCopy { note, plan, torrent })
    }

    /// The torrent is removed while its first copy is still there. With its files, that copy goes too, unless another download
    /// came to use it. Without, the saved copy is the one kept, and the first (`left`) goes only after every piece of the
    /// saved one was read.
    pub(super) fn forget_move_on(self: &Arc<Self>, id: &str, delete_files: bool, left: Option<FirstCopy>) {
        self.unsettled.lock().remove(id);
        if delete_files {
            if let Some(note) = Note::load(&self.session_dir, id) {
                let first: Vec<PathBuf> = note.files.iter().map(|f| note.staged.join(&f.rel)).collect();
                let claimed = claim(first.iter().map(|path| claim_key(path)).collect());
                if claimed.is_some() && self.used_elsewhere(id, &first, &SavedElsewhere::new()).is_empty() {
                    delete_first_files(&note, |_, _| true);
                }
            }
        }
        let left = left.filter(|_| !delete_files);
        // Before the note goes, so that Maglev can end at any moment and one of the two is there.
        let kept = left.as_ref().map(|left| left.save(&self.session_dir, id));
        Note::drop_from(&self.session_dir, id);
        let _ = std::fs::remove_file(moved_path(&self.session_dir, id));
        let Some(left) = left else { return self.forget_reads(id) };
        if let Some(Err(e)) = kept {
            // As on a full phone, which needs the room most. It is tried once.
            warn!("could not note the first copy of {id}: {e}");
            FirstCopy::drop_from(&self.session_dir, id);
            let (me, id) = (self.clone(), id.to_string());
            self.handle.spawn_blocking(move || {
                me.free_left_copy(&id, left);
                me.forget_reads(&id);
            });
            return;
        }
        self.settle_move_ons();
    }

    /// The first copy of a torrent that was removed. Its record ends with every answer that another look wouldn't change.
    fn settle_left_copy(&self, id: &str) {
        if let Some(left) = FirstCopy::load(&self.session_dir, id) {
            if self.free_left_copy(id, left) == MoveOnResult::Later {
                return;
            }
        }
        FirstCopy::drop_from(&self.session_dir, id);
        self.forget_reads(id);
    }

    fn forget_reads(&self, id: &str) {
        self.saved_reads.lock().remove(id);
        self.read_places.lock().remove(id);
        self.read_waits.lock().remove(id);
        let _ = std::fs::remove_file(tries_path(&self.session_dir, id));
    }

    /// Frees the first copy of a torrent that is not in the list any more, once its saved copy was read whole. In any doubt
    /// both stay, also when the torrent was added again.
    fn free_left_copy(&self, id: &str, left: FirstCopy) -> MoveOnResult {
        let FirstCopy { note, plan, .. } = left;
        // The removal itself still holds the torrent, and to the look below that is one being added again. A read done
        // before is answered at once, so this can come first.
        while super::add::AdmissionGuard::is_removing(self, id) {
            if self.shutting_down.load(Ordering::SeqCst) {
                return MoveOnResult::Later;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let back = || {
            Self::parse_id(id).is_ok_and(|(_, hash)| self.find(hash).is_some())
                || self.session.is_restore_deferred(id)
                || self.meta.lock().contains(id)
                || self.admitting.lock().contains_key(id)
        };
        // What is read from here on is noted under its id, so nothing is read for a torrent that is back.
        if back() {
            return MoveOnResult::Differs;
        }
        let closed = || crate::folder_access::must_wait(&note.saved) || crate::http_dl::rules::card_is_out(&note.saved);
        if closed() {
            return MoveOnResult::Later;
        }
        if let Some(answer) = plan.looks().and_then(|files| self.read_not_now(id, &files)) {
            return answer;
        }
        let seen = self.read_saved(id, &plan);
        if matches!(seen, Seen::Stopped | Seen::Unsure) || closed() {
            return MoveOnResult::Later;
        }
        let read = self.saved_reads.lock().get(id).filter(|r| r.whole && r.is_for(&plan)).cloned();
        let Some(read) = read.filter(|_| seen == Seen::Whole) else { return MoveOnResult::Differs };
        let Some(_claim) = self.claim_both(&plan) else { return MoveOnResult::Later };
        if self.shutting_down.load(Ordering::SeqCst) {
            return MoveOnResult::Later;
        }
        if back() || self.others_use_first("", &plan) {
            return MoveOnResult::Differs;
        }
        if delete_first_files(&Note { files: read.files, ..note }, |f, now| f.look == *now) {
            MoveOnResult::Moved
        } else {
            MoveOnResult::Differs
        }
    }
}

/// See `MaglevEngine::first_copy`.
pub(super) struct FirstCopy {
    note: Note,
    plan: Plan,
    torrent: Vec<u8>,
}

/// On disk from the removal of a torrent that keeps its files until its first copy is freed: the note, and the torrent beside
/// it, since only that says which pieces make a whole copy.
const LEFT: &str = ".left";

fn left_paths(session_dir: &Path, id: &str) -> (PathBuf, PathBuf) {
    let dir = notes_dir(session_dir);
    (dir.join(format!("{id}{LEFT}")), dir.join(format!("{id}{LEFT}.torrent")))
}

impl FirstCopy {
    /// The note comes second, so where it is the torrent is too.
    fn save(&self, session_dir: &Path, id: &str) -> io::Result<()> {
        let (note, torrent) = left_paths(session_dir, id);
        write_atomic(&torrent, &self.torrent)?;
        write_atomic(&note, &serde_json::to_vec(&self.note)?)?;
        sync_dir(&notes_dir(session_dir));
        Ok(())
    }

    /// None when either can't be read, or they are not about the same files. Both copies then stay.
    fn load(session_dir: &Path, id: &str) -> Option<FirstCopy> {
        let (note, torrent) = left_paths(session_dir, id);
        let note: Note = serde_json::from_slice(&std::fs::read(note).ok()?).ok()?;
        let torrent = std::fs::read(torrent).ok()?;
        let layout = Layout::from_torrent(&torrent)?;
        let files = layout.files.iter().map(|f| (PathBuf::from(&f.rel), f.len, f.padding)).collect();
        let plan = Plan { layout, staged: note.staged.clone(), saved: note.saved.clone(), own_folder: note.own_folder, files };
        let same = plan.real_files().map(|(rel, _)| rel).eq(note.files.iter().map(|f| &f.rel));
        same.then_some(FirstCopy { note, plan, torrent })
    }

    fn drop_from(session_dir: &Path, id: &str) {
        let (note, torrent) = left_paths(session_dir, id);
        let _ = std::fs::remove_file(note);
        let _ = std::fs::remove_file(torrent);
    }
}

/// Deletes the staged files of `note` one by one. `may` is asked before each with the saved file as it is right now; a no, or a
/// saved file that is gone, ends it and keeps the rest. False when any stays. A person's file is out of reach: only plain
/// files inside the staged folder count, and never one that is the saved file under another name.
fn delete_first_files(note: &Note, may: impl Fn(&SavedFile, &Look) -> bool) -> bool {
    let root = match note.staged.canonicalize() {
        Ok(root) => root,
        Err(e) => return e.kind() == io::ErrorKind::NotFound,
    };
    let gone = Look { size: 0, mtime: (0, 0), ctime: (0, 0), dev: 0, ino: 0 };
    let look = |f: &SavedFile| Look::at(&note.saved.join(&f.rel)).unwrap_or(gone);
    if overlap(&note.staged, &note.saved) || !note.files.iter().all(|f| may(f, &look(f))) {
        return false;
    }
    let mut all = true;
    for f in &note.files {
        let path = note.staged.join(&f.rel);
        let first = match Look::at(&path) {
            Ok(first) => first,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(_) => return false,
        };
        let inside = path.parent().and_then(|p| p.canonicalize().ok()).is_some_and(|p| p.starts_with(&root));
        let saved = look(f);
        if !inside || (first.dev, first.ino) == (saved.dev, saved.ino) || !may(f, &saved) {
            return false;
        }
        all &= std::fs::remove_file(&path).is_ok();
    }
    let rels: Vec<PathBuf> = note.files.iter().map(|f| f.rel.clone()).collect();
    remove_empty_dirs(&note.staged, &rels, note.own_folder);
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{finished_torrent, three_file_torrent};
    use crate::folder_access::tests::Shared;

    const NAMES: [&str; 3] = ["a.bin", "b.bin", "c.bin"];

    struct Fixture {
        engine: Arc<MaglevEngine>,
        base: PathBuf,
        id: String,
        staged: PathBuf,
        saved: PathBuf,
        unproven: bool,
    }

    impl Fixture {
        /// A finished torrent in its first folder, and a whole copy of it in another.
        fn new(name: &str) -> Self {
            let (engine, base, id, h) = finished_torrent(name);
            let staged = h.output_folder().to_path_buf();
            let saved = base.join("picked").join("Films");
            std::fs::create_dir_all(&saved).unwrap();
            for name in NAMES {
                std::fs::copy(staged.join(name), saved.join(name)).unwrap();
            }
            Fixture { engine, base, id, staged, saved, unproven: false }
        }

        /// The saved files have no proof, and the torrent finished `secs` seconds ago.
        fn unproven(&mut self, secs: i64) {
            self.unproven = true;
            self.engine.meta.lock().update(&self.id, |m| m.timing.finished_at = now_secs() - secs).unwrap();
        }

        /// The saved file was last changed `secs` seconds ago.
        fn changed(&self, name: &str, secs: i64) {
            let at = std::time::UNIX_EPOCH + Duration::from_secs((now_secs() - secs) as u64);
            std::fs::OpenOptions::new().write(true).open(self.saved.join(name)).unwrap().set_modified(at).unwrap();
        }

        fn health(&self) -> Option<String> {
            self.engine.meta.lock().get(&self.id).and_then(|m| m.health.clone())
        }

        fn handle(&self) -> Handle20 {
            let h = self.engine.find(MaglevEngine::parse_id(&self.id).unwrap().1).expect("in the session");
            self.engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
            h
        }

        fn check(&self) -> MoveOnResult {
            self.check_in(&self.saved)
        }

        /// A video another test plays makes every read of this process rest, so "later" is asked again then.
        fn check_in(&self, folder: &Path) -> MoveOnResult {
            let deadline = Instant::now() + Duration::from_secs(60);
            loop {
                let result = self.engine.check_saved(&self.id, folder.to_str().unwrap(), self.unproven).unwrap().result;
                if result != MoveOnResult::Later || !stream_active() || Instant::now() > deadline {
                    return result;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
        }

        /// A video another test plays at this moment counts for the whole process, so "later" is asked again.
        fn share(&self) -> MoveOnResult {
            let deadline = Instant::now() + Duration::from_secs(60);
            loop {
                let result = self.engine.share_from_saved(&self.id, self.saved.to_str().unwrap(), self.unproven).unwrap().result;
                if result != MoveOnResult::Later || Instant::now() > deadline {
                    return result;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
        }

        fn plan(&self) -> Option<Plan> {
            self.engine.move_on_plan(&self.id, &self.handle(), &self.staged, &self.saved)
        }

        fn note(&self) -> Note {
            assert_eq!(self.check(), MoveOnResult::Whole);
            self.engine.note_for(&self.id, &self.plan().unwrap(), self.unproven, false).unwrap()
        }

        /// As far as the switch, with nothing after it.
        fn switched(&self) {
            let (note, h) = (self.note(), self.handle());
            note.save(&self.engine.session_dir, &self.id).unwrap();
            self.engine.handle.block_on(self.engine.repoint(&self.id, &h, &self.saved, Some(&note), note.unproven)).unwrap();
            self.handle();
        }

        fn restart(&mut self) {
            self.engine.shutdown().unwrap();
            let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
            let dir = |name: &str| self.base.join(name).to_str().unwrap().to_string();
            self.engine = MaglevEngine::new(cfg, &dir("session"), &dir("dl")).unwrap();
            self.engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
        }

        fn until(&self, what: &str, f: impl Fn() -> bool) {
            let deadline = Instant::now() + Duration::from_secs(60);
            while !f() {
                assert!(Instant::now() < deadline, "{what}");
                self.engine.settle_move_ons();
                std::thread::sleep(Duration::from_millis(100));
            }
        }

        /// The files a removal leaves because they changed.
        fn theirs(&self) -> HashSet<usize> {
            self.engine.changed_since_moved(&self.id, &self.handle())
        }

        fn left(&self) -> Vec<String> {
            ids_of(&self.engine.session_dir, LEFT)
        }

        fn noted(&self) -> bool {
            has_note(&self.engine.session_dir, &self.id)
        }

        fn whole(dir: &Path) -> bool {
            NAMES.iter().enumerate().all(|(n, name)| std::fs::read(dir.join(name)).is_ok_and(|b| b == vec![n as u8 + 1; 16_384]))
        }

        /// The torrent is finished and stays so, with its files in `dir`.
        fn shares_from(&self, dir: &Path) {
            let h = self.handle();
            assert_eq!(h.output_folder(), dir);
            assert_eq!(self.engine.saved_row_folder(&self.id).as_deref(), Some(dir));
            assert!(real_finished(&h, &h.stats()) && Self::whole(dir));
        }

        fn end(self) {
            let _ = self.engine.shutdown();
            let _ = std::fs::remove_dir_all(&self.base);
        }
    }

    #[test]
    fn a_finished_torrent_moves_on_and_its_first_copy_is_freed() {
        let mut f = Fixture::new("move-on");
        std::fs::write(f.staged.join("b.srt"), b"added by hand").unwrap();
        assert_eq!(f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result, MoveOnResult::Later, "not read yet");
        assert_eq!(f.check(), MoveOnResult::Whole);
        assert!(Fixture::whole(&f.staged), "reading changes nothing");
        assert_eq!(f.share(), MoveOnResult::Moved);
        f.shares_from(&f.saved);
        assert!(NAMES.iter().all(|name| !f.staged.join(name).exists()) && f.staged.join("b.srt").exists(), "only the torrent's own files go");
        assert!(!f.noted() && f.engine.moves.lock().is_empty());
        f.restart();
        f.shares_from(&f.saved);
        f.end();
    }

    #[test]
    fn a_saved_copy_that_is_not_whole_changes_nothing() {
        type Spoil = fn(&Path);
        let cases: [(&str, Spoil); 3] = [
            // The same size and the wrong bytes: a size alone would have freed the only good copy.
            ("edited", |p| std::fs::write(p, vec![9; 16_384]).unwrap()),
            ("gone", |p| std::fs::remove_file(p).unwrap()),
            ("cut", |p| std::fs::write(p, vec![2; 100]).unwrap()),
        ];
        for (name, spoil) in cases {
            let f = Fixture::new(&format!("move-on-{name}"));
            spoil(&f.saved.join("b.bin"));
            let theirs = std::fs::read(f.saved.join("b.bin")).ok();
            assert_eq!(f.check(), MoveOnResult::Differs, "{name}");
            let answer = f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result;
            assert_eq!(answer, MoveOnResult::Later, "{name}");
            // And the same after it was read whole.
            for (n, file) in NAMES.iter().enumerate() {
                std::fs::write(f.saved.join(file), vec![n as u8 + 1; 16_384]).unwrap();
            }
            assert_eq!(f.check(), MoveOnResult::Whole, "{name}: a mended copy is read again");
            spoil(&f.saved.join("b.bin"));
            let answer = f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result;
            assert_eq!(answer, MoveOnResult::Later, "{name}");
            assert_eq!(std::fs::read(f.saved.join("b.bin")).ok(), theirs, "{name}");
            f.shares_from(&f.staged);
            assert!(!f.noted());
            f.end();
        }
    }

    #[test]
    fn what_another_use_needs_is_left_alone() {
        let f = Fixture::new("move-on-uses");
        assert_eq!(f.check(), MoveOnResult::Whole);
        let plan = f.plan().unwrap();
        assert!(f.engine.note_for(&f.id, &plan, false, true).is_none(), "a video plays");

        // The first folder under another name is one copy, not two.
        let link = f.base.join("link");
        std::os::unix::fs::symlink(&f.staged, &link).unwrap();
        assert_eq!(f.engine.check_saved(&f.id, link.to_str().unwrap(), false).unwrap().result, MoveOnResult::Later);
        let hard = f.base.join("hard");
        std::fs::create_dir_all(&hard).unwrap();
        for name in NAMES {
            std::fs::hard_link(f.staged.join(name), hard.join(name)).unwrap();
        }
        assert_eq!(f.check_in(&hard), MoveOnResult::Whole);
        assert_eq!(f.engine.share_from_saved(&f.id, hard.to_str().unwrap(), false).unwrap().result, MoveOnResult::Later);

        // A second torrent has the same files in the picked folder.
        assert_eq!(f.check(), MoveOnResult::Whole);
        let mut bytes = three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]));
        let at = bytes.windows(6).position(|w| w == b"4:Show").unwrap();
        drop(bytes.splice(at..at + 6, *b"5:Films"));
        let file = f.base.join("second.torrent");
        std::fs::write(&file, bytes).unwrap();
        let opts = serde_json::json!({ "output_folder": f.saved.parent().unwrap(), "sort": false, "paused": true }).to_string();
        let second = f.engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
        assert!(f.engine.others_use(&f.id, &plan));
        assert_eq!(f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result, MoveOnResult::Later);
        f.engine.delete(&second, false).unwrap();

        // A skipped file was never saved, and a piece can reach into it.
        f.engine.set_included_files(&f.id, "[0,1]").unwrap();
        assert_eq!(f.check(), MoveOnResult::Later);
        assert!(Fixture::whole(&f.staged) && Fixture::whole(&f.saved));
        f.end();
    }

    #[test]
    fn a_folder_android_closed_and_a_full_phone_change_nothing() {
        let f = Fixture::new("move-on-closed");
        assert_eq!(f.check(), MoveOnResult::Whole);
        let shared = Shared::new(&f.saved);
        if shared.close() {
            assert_eq!(f.check(), MoveOnResult::Later);
            assert_eq!(f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result, MoveOnResult::Later);
        }
        shared.open();
        drop(shared);
        // The note can't be written, as on a full phone.
        std::fs::write(notes_dir(&f.engine.session_dir), b"").unwrap();
        assert_eq!(f.check(), MoveOnResult::Whole);
        let deadline = Instant::now() + Duration::from_secs(60);
        while f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).is_ok() {
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(200));
        }
        f.shares_from(&f.staged);
        assert!(Fixture::whole(&f.saved) && f.engine.moves.lock().is_empty());
        f.end();
    }

    #[test]
    fn a_stop_before_the_switch_leaves_the_torrent_where_it_was() {
        let mut f = Fixture::new("move-on-stop-note");
        f.note().save(&f.engine.session_dir, &f.id).unwrap();
        f.restart();
        assert!(!f.noted());
        f.shares_from(&f.staged);
        assert!(Fixture::whole(&f.saved));
        f.end();
    }

    #[test]
    fn a_stop_after_the_switch_or_in_the_middle_of_freeing_is_finished_later() {
        for freed in [0, 1, 3] {
            let mut f = Fixture::new(&format!("move-on-stop-switch-{freed}"));
            if freed == 1 {
                f.unproven(100);
            }
            f.switched();
            for name in &NAMES[..freed] {
                std::fs::remove_file(f.staged.join(name)).unwrap();
            }
            f.restart();
            f.until("the first copy is freed", || !f.noted());
            assert!(!f.staged.exists());
            f.shares_from(&f.saved);
            assert_eq!(f.handle().maglev_read_only(), f.unproven);
            f.end();
        }
    }

    #[test]
    fn a_saved_file_changed_after_the_switch_sends_the_torrent_back() {
        for (name, closed) in [("edited", true), ("gone", true), ("edited", false), ("gone", false)] {
            let mut f = Fixture::new(&format!("move-on-back-{name}-{closed}"));
            if name == "edited" {
                f.unproven(100);
            }
            f.switched();
            let spoil = |p: PathBuf| if name == "gone" { std::fs::remove_file(p).unwrap() } else { std::fs::write(p, vec![9; 16_384]).unwrap() };
            if closed {
                f.engine.shutdown().unwrap();
                spoil(f.saved.join("b.bin"));
                f.restart();
            } else {
                spoil(f.saved.join("b.bin"));
                assert!(f.engine.recheck(&f.id, true).is_err(), "a check would download over their file");
                f.until("the torrent goes back", || !f.noted());
            }
            assert!(!f.noted());
            f.shares_from(&f.staged);
            assert!(!f.handle().maglev_read_only(), "its own copy can be written again");
            let theirs = std::fs::read(f.saved.join("b.bin")).ok();
            assert_eq!(theirs, (name == "edited").then(|| vec![9; 16_384]), "their file is left as they left it");
            f.end();
        }
    }

    #[test]
    fn a_saved_file_that_grew_while_the_switch_waited_is_not_cut() {
        let f = Fixture::new("move-on-grew");
        let (note, h) = (f.note(), f.handle());
        std::fs::write(f.saved.join("b.bin"), vec![9; 40_000]).unwrap();
        assert!(f.engine.handle.block_on(f.engine.repoint(&f.id, &h, &f.saved, Some(&note), false)).is_err());
        assert_eq!(std::fs::read(f.saved.join("b.bin")).unwrap(), vec![9; 40_000]);
        f.shares_from(&f.staged);
        f.end();
    }

    // Some of the first copy is gone and then a saved file changes: what is left of the first copy is the only good one.
    #[test]
    fn nothing_more_is_deleted_once_a_saved_file_changed() {
        let f = Fixture::new("move-on-half");
        let note = f.note();
        std::fs::remove_file(f.staged.join("a.bin")).unwrap();
        std::fs::write(f.saved.join("c.bin"), vec![9; 16_384]).unwrap();
        assert!(!delete_first_files(&note, |file, now| file.look == *now));
        assert!(f.staged.join("b.bin").exists() && f.staged.join("c.bin").exists());
        f.end();
    }

    // An earlier version recorded a file the person already had like one it wrote. Only the date tells them apart.
    #[test]
    fn files_without_proof_older_than_the_finish_are_not_taken() {
        // Seconds since the torrent finished, and since one of the three files was changed.
        for (name, finished, changed) in
            [("theirs", 100, 200), ("just before", 100, 104), ("no clock", now_secs(), 50), ("unknown", 100, 50), ("future", -1000, 50), ("file from the future", 100, -1000)]
        {
            let mut f = Fixture::new("move-on-older");
            f.changed("a.bin", 50);
            f.changed("b.bin", changed);
            f.changed("c.bin", 50);
            // The bytes match, so only the missing proof can be the reason.
            assert_eq!(f.check(), MoveOnResult::Whole, "{name}");
            // Once more in the switch itself: the finish can't be taken from an answer about proven files.
            f.unproven(finished);
            if name == "unknown" {
                f.engine.meta.lock().update(&f.id, |m| m.timing.finished_at = 0).unwrap();
            }
            assert!(f.engine.note_for(&f.id, &f.plan().unwrap(), true, false).is_none(), "{name}");
            assert_eq!(f.check(), MoveOnResult::Differs, "{name}");
            assert_eq!(f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), true).unwrap().result, MoveOnResult::Later, "{name}");
            f.shares_from(&f.staged);
            assert!(Fixture::whole(&f.saved) && !f.noted(), "{name}");
            f.end();
        }
    }

    // The finish is noted a moment after a small torrent was copied already, and a card can round the time down.
    #[test]
    fn files_without_proof_copied_as_the_torrent_finished_are_taken() {
        for late in [0, 1, 2] {
            let mut f = Fixture::new(&format!("move-on-same-second-{late}"));
            f.unproven(100);
            for name in NAMES {
                f.changed(name, 100 + late);
            }
            assert_eq!(f.check(), MoveOnResult::Whole, "{late}");
            assert_eq!(f.share(), MoveOnResult::Moved, "{late}");
            assert!(!f.staged.exists() && Fixture::whole(&f.saved), "{late}: one copy is left");
            f.end();
        }
    }

    // A copy of an earlier version, or the person's own file saved again with the same bytes after the torrent finished.
    // Nothing tells which, so it is shared and never written or deleted.
    #[test]
    fn files_taken_without_proof_stay_when_the_torrent_is_removed_with_its_files() {
        for restart in [false, true] {
            let mut f = Fixture::new(&format!("move-on-unproven-{restart}"));
            f.unproven(100);
            assert_eq!(f.check(), MoveOnResult::Whole);
            assert_eq!(f.share(), MoveOnResult::Moved);
            assert!(!f.staged.exists(), "the space is back");
            if restart {
                f.restart();
            }
            f.shares_from(&f.saved);
            assert!(f.handle().maglev_read_only() && f.engine.detail(&f.id).unwrap().keeps_files);
            assert_eq!(f.engine.remove_files(&f.id, "[1]").unwrap()["freed_bytes"], 0);
            assert!(Fixture::whole(&f.saved));
            f.engine.delete(&f.id, true).unwrap();
            assert!(Fixture::whole(&f.saved), "they stay, as they did before the torrent moved on");
            f.end();
        }
    }

    #[test]
    fn files_taken_without_proof_are_never_written_when_they_changed() {
        let mut f = Fixture::new("move-on-unproven-changed");
        f.unproven(100);
        assert_eq!(f.check(), MoveOnResult::Whole);
        assert_eq!(f.share(), MoveOnResult::Moved);
        std::fs::write(f.saved.join("b.bin"), vec![9; 16_384]).unwrap();
        f.engine.recheck(&f.id, true).unwrap();
        f.until("the torrent asks", || {
            f.engine.run(OP_TIMEOUT, f.engine.tick_soon()).unwrap();
            f.health().as_deref() == Some(HEALTH_FILES_CHANGED)
        });
        assert!(f.handle().maglev_read_only());
        // Looking at the files again must not let it go while a piece is missing.
        let h = f.handle();
        f.engine.run(OP_TIMEOUT, f.engine.scan_one(&f.id, &h)).unwrap();
        assert_eq!(f.health().as_deref(), Some(HEALTH_FILES_CHANGED));
        assert!(f.engine.resume(&f.id).is_err());
        assert_eq!(f.engine.resolve_files(&f.id, "again", "[1]", "").unwrap_err().code, ErrorCode::Permission);
        assert_eq!(std::fs::read(f.saved.join("b.bin")).unwrap(), vec![9; 16_384]);
        f.engine.delete(&f.id, true).unwrap();
        assert_eq!(std::fs::read(f.saved.join("b.bin")).unwrap(), vec![9; 16_384]);
        assert!(f.saved.join("a.bin").exists() && f.saved.join("c.bin").exists());
        f.end();
    }

    #[test]
    fn files_taken_without_proof_are_copied_when_the_torrent_is_moved() {
        let mut f = Fixture::new("move-on-unproven-move");
        f.unproven(100);
        assert_eq!(f.check(), MoveOnResult::Whole);
        assert_eq!(f.share(), MoveOnResult::Moved);
        // Not on to a third copy either: that would free these files.
        let third = f.base.join("third");
        std::fs::create_dir_all(&third).unwrap();
        for name in NAMES {
            std::fs::copy(f.saved.join(name), third.join(name)).unwrap();
        }
        assert_eq!(f.check_in(&third), MoveOnResult::Later);
        let dest = f.base.join("elsewhere");
        std::fs::create_dir_all(&dest).unwrap();
        f.engine.move_storage(&f.id, dest.to_str().unwrap()).unwrap();
        f.until("the move ends", || f.engine.moves.lock().is_empty());
        let h = f.handle();
        assert!(h.output_folder().starts_with(&dest) && !h.maglev_read_only(), "the new copy is Maglev's own");
        assert!(Fixture::whole(h.output_folder()) && Fixture::whole(&f.saved));
        f.end();
    }

    // The saved copy was read while the files were in Maglev's own folder. Then the person moved the torrent somewhere.
    #[test]
    fn a_torrent_moved_after_the_read_keeps_the_files_where_the_person_put_them() {
        let f = Fixture::new("move-on-moved-away");
        assert_eq!(f.check(), MoveOnResult::Whole);
        let dest = f.base.join("elsewhere");
        std::fs::create_dir_all(&dest).unwrap();
        f.engine.move_storage(&f.id, dest.to_str().unwrap()).unwrap();
        f.until("the move ends", || f.engine.moves.lock().is_empty());
        let there = f.handle().output_folder().to_path_buf();
        assert!(there.starts_with(&dest));
        assert!(f.engine.move_on_plan(&f.id, &f.handle(), &there, &f.saved).is_some(), "only the read stands in the way");
        let answer = f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), f.unproven).unwrap().result;
        assert_eq!(answer, MoveOnResult::Later);
        f.shares_from(&there);
        assert!(Fixture::whole(&f.saved) && !f.noted());
        f.end();
    }

    // Another torrent of the same release came to the first folder while the first copy was still owed a delete.
    #[test]
    fn a_first_copy_another_torrent_uses_stays_when_this_one_goes() {
        let f = Fixture::new("move-on-first-shared");
        f.switched();
        let mut bytes = three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]));
        // The same files in the same folder, and another info hash.
        let end = bytes.len() - 2;
        drop(bytes.splice(end..end, *b"6:source5:other"));
        let file = f.base.join("second.torrent");
        std::fs::write(&file, bytes).unwrap();
        let opts = serde_json::json!({ "output_folder": f.staged.parent().unwrap(), "sort": false, "paused": true }).to_string();
        let second = f.engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
        assert_ne!(second, f.id);
        let theirs = f.engine.find(MaglevEngine::parse_id(&second).unwrap().1).unwrap();
        assert_eq!(theirs.output_folder(), f.staged);
        f.engine.delete(&f.id, true).unwrap();
        assert!(Fixture::whole(&f.staged) && !f.noted());
        f.end();
    }

    // The second torrent of the same release finished after the first moved on, found its files in the picked folder and took
    // them as saved. Its staged copy was then freed, so what the first one shares is all it has.
    #[test]
    fn files_another_torrent_took_as_saved_stay_when_this_one_goes() {
        for how in ["remove", "some files", "stop", "move", "alone"] {
            let f = Fixture::new(&format!("move-on-shared-{how}"));
            let mut bytes = three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]));
            let at = bytes.windows(6).position(|w| w == b"4:Show").unwrap();
            drop(bytes.splice(at..at + 6, *b"5:Other"));
            let file = f.base.join("second.torrent");
            std::fs::write(&file, bytes).unwrap();
            let opts = serde_json::json!({ "output_folder": f.base.join("staged"), "sort": false, "paused": true }).to_string();
            let second = f.engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
            assert_eq!(f.check(), MoveOnResult::Whole);
            assert_eq!(f.share(), MoveOnResult::Moved);
            // Kotlin's record of the second one, spelled as another app would.
            let theirs: Vec<PathBuf> = NAMES.iter().map(|n| f.saved.join("..").join("Films").join(n.to_uppercase())).collect();
            let saved = SavedElsewhere::from([(second.clone(), theirs)]);
            match how {
                "remove" => f.engine.delete_unshared(&f.id, true, &saved).unwrap(),
                "some files" => {
                    assert_eq!(f.engine.remove_unshared_files(&f.id, "[1]", &saved).unwrap()["freed_bytes"], 0);
                }
                "stop" => f.engine.resolve_unshared_files(&f.id, "stop", "[1]", "", &saved).unwrap(),
                "move" => {
                    let dest = f.base.join("elsewhere");
                    std::fs::create_dir_all(&dest).unwrap();
                    f.engine.move_unshared(&f.id, dest.to_str().unwrap(), &saved).unwrap();
                    f.until("the move ends", || f.engine.moves.lock().is_empty());
                    assert!(Fixture::whole(f.handle().output_folder()) && f.handle().output_folder().starts_with(&dest));
                }
                _ => {
                    // A record that outlived its torrent keeps nothing.
                    f.engine.delete(&second, false).unwrap();
                    f.engine.delete_unshared(&f.id, true, &saved).unwrap();
                }
            }
            assert_eq!(Fixture::whole(&f.saved), how != "alone", "{how}");
            f.end();
        }
    }

    #[test]
    fn a_torrent_with_an_open_note_waits_until_its_saved_copy_was_read() {
        let f = Fixture::new("move-on-waits");
        let tick = || f.engine.run(OP_TIMEOUT, f.engine.tick_soon()).unwrap();
        f.engine.unsettled.lock().insert(f.id.clone());
        for _ in 0..3 {
            tick();
            assert!(!is_running(rq_state(&f.handle().stats())));
        }
        f.engine.settled(&f.id);
        f.until("it runs again", || {
            tick();
            is_running(rq_state(&f.handle().stats()))
        });
        f.end();
    }

    // Maglev was ended while it freed the first copy, and then the person changed a saved file.
    #[test]
    fn a_half_freed_copy_and_a_changed_file_end_without_a_write_to_it() {
        for (freed, closed) in [(1, true), (1, false), (3, true), (3, false)] {
            let mut f = Fixture::new(&format!("move-on-half-freed-{freed}-{closed}"));
            f.switched();
            f.engine.unsettled.lock().insert(f.id.clone());
            for name in &NAMES[..freed] {
                std::fs::remove_file(f.staged.join(name)).unwrap();
            }
            if closed {
                f.engine.shutdown().unwrap();
            }
            std::fs::write(f.saved.join("c.bin"), vec![9; 16_384]).unwrap();
            if closed {
                f.restart();
            }
            f.until("the note ends", || !f.noted());
            f.until("the torrent may run", || !f.engine.unsettled.lock().contains(&f.id));
            let h = f.handle();
            assert_eq!(h.maglev_read_only(), freed == 3);
            assert_eq!(h.output_folder(), if freed == 3 { &f.saved } else { &f.staged });
            assert!(!real_finished(&h, &h.stats()), "a file is missing or changed, and that is not hidden");
            for _ in 0..3 {
                f.engine.run(OP_TIMEOUT, f.engine.tick_soon()).unwrap();
            }
            assert_eq!(std::fs::read(f.saved.join("c.bin")).unwrap(), vec![9; 16_384]);
            assert_eq!(f.staged.join("c.bin").exists(), freed == 1, "what is left of the first copy stays");
            assert!(f.saved.join("a.bin").exists() && f.saved.join("b.bin").exists());
            f.end();
        }
    }

    #[test]
    fn a_note_that_says_nothing_ends_and_both_copies_stay() {
        for closed in [true, false] {
            let mut f = Fixture::new(&format!("move-on-unreadable-{closed}"));
            f.switched();
            std::fs::write(note_path(&f.engine.session_dir, &f.id), b"{").unwrap();
            let other = "0".repeat(40);
            std::fs::write(note_path(&f.engine.session_dir, &other), b"{").unwrap();
            if closed {
                f.restart();
                assert!(!has_note(&f.engine.session_dir, &other), "its torrent is gone");
            }
            f.until("the note ends", || !f.noted());
            assert!(Fixture::whole(&f.staged));
            f.shares_from(&f.saved);
            f.engine.recheck(&f.id, true).unwrap();
            f.end();
        }
    }

    #[test]
    fn a_file_skipped_while_the_note_is_open_does_not_keep_it_open() {
        let mut f = Fixture::new("move-on-skipped");
        f.switched();
        f.engine.set_included_files(&f.id, "[0,1]").unwrap();
        assert!(f.engine.remove_files(&f.id, "[1]").is_err(), "nothing of the saved copy goes before the first one did");
        f.restart();
        f.until("the first copy is freed", || !f.noted());
        assert!(!f.staged.exists() && Fixture::whole(&f.saved));
        f.end();
    }

    #[test]
    fn a_saved_copy_that_cannot_be_read_is_not_read_for_ever() {
        let mut f = Fixture::new("move-on-unread");
        let looks = || f.plan().unwrap().looks().unwrap();
        for _ in 1..READ_TRIES {
            f.engine.count_try(&f.id, looks(), 1);
            assert_eq!(f.check(), MoveOnResult::Later, "not again right away");
            assert!(f.engine.saved_reads.lock().is_empty(), "and nothing was read");
            f.engine.read_waits.lock().clear();
        }
        f.engine.count_try(&f.id, looks(), 1);
        f.engine.read_waits.lock().clear();
        assert_eq!(f.check(), MoveOnResult::Differs);
        f.restart();
        f.handle();
        assert_eq!(f.check(), MoveOnResult::Differs, "a start doesn't begin again");
        assert!(Fixture::whole(&f.staged) && Fixture::whole(&f.saved));
        // Other files are another matter.
        f.changed("a.bin", 5000);
        assert_eq!(f.check(), MoveOnResult::Whole);
        f.end();
    }

    #[test]
    fn removing_a_torrent_that_is_moving_on_leaves_one_copy_or_none() {
        for with_files in [false, true] {
            let f = Fixture::new(&format!("move-on-remove-{with_files}"));
            f.switched();
            f.engine.delete(&f.id, with_files).unwrap();
            assert!(!f.noted());
            f.until("the first copy goes", || !f.staged.exists());
            assert_eq!(Fixture::whole(&f.saved), !with_files);
            f.end();
        }
    }

    // After a restart nothing in this run has read the saved copy, and a card can keep a date that says nothing.
    #[test]
    fn removing_a_torrent_frees_its_first_copy_only_after_a_read() {
        let f = Fixture::new("move-on-remove-read");
        f.switched();
        std::fs::write(f.saved.join("c.bin"), vec![9; 16_384]).unwrap();
        let mut note = Note::load(&f.engine.session_dir, &f.id).unwrap();
        for file in &mut note.files {
            file.look = Look::at(&f.saved.join(&file.rel)).unwrap();
        }
        note.save(&f.engine.session_dir, &f.id).unwrap();
        f.engine.saved_reads.lock().clear();
        f.engine.delete(&f.id, false).unwrap();
        f.until("the first copy is judged", || f.left().is_empty());
        assert!(Fixture::whole(&f.staged), "it is the only good copy");
        assert_eq!(std::fs::read(f.saved.join("c.bin")).unwrap(), vec![9; 16_384]);
        f.end();
    }

    // Maglev ends right after the removal, before it read anything.
    #[test]
    fn a_first_copy_left_by_a_removal_is_judged_after_a_start() {
        for changed in [false, true] {
            let mut f = Fixture::new(&format!("move-on-left-{changed}"));
            f.switched();
            f.engine.settling.store(true, Ordering::SeqCst);
            f.engine.delete(&f.id, false).unwrap();
            assert_eq!(f.left(), [f.id.clone()]);
            assert!(Fixture::whole(&f.staged) && Fixture::whole(&f.saved));
            if changed {
                std::fs::write(f.saved.join("c.bin"), vec![9; 16_384]).unwrap();
            }
            f.restart();
            f.until("the first copy is judged", || f.left().is_empty());
            assert_eq!(f.staged.exists(), changed, "it goes only while the saved one is whole");
            assert_eq!(Fixture::whole(&f.saved), !changed);
            f.end();
        }
    }

    // After the switch the saved files are the only ones, and what the person did to one of them since is theirs.
    #[test]
    fn a_file_changed_after_moving_on_stays_when_the_torrent_is_removed_with_its_files() {
        for restart in [false, true] {
            let mut f = Fixture::new(&format!("move-on-changed-{restart}"));
            f.changed("a.bin", 500);
            assert!(f.theirs().is_empty(), "it never moved on");
            assert_eq!(f.check(), MoveOnResult::Whole);
            assert_eq!(f.share(), MoveOnResult::Moved);
            assert!(f.theirs().is_empty());
            std::fs::write(f.saved.join("b.bin"), vec![9; 16_384]).unwrap();
            f.changed("b.bin", 50);
            // The look at the files takes the new date into the snapshot, since the size is the same.
            let h = f.handle();
            f.engine.run(OP_TIMEOUT, f.engine.scan_one(&f.id, &h)).unwrap();
            drop(h);
            if restart {
                f.restart();
            }
            assert_eq!(f.theirs(), HashSet::from([1]));
            f.engine.delete(&f.id, true).unwrap();
            assert_eq!(std::fs::read(f.saved.join("b.bin")).unwrap(), vec![9; 16_384]);
            assert!(!f.saved.join("a.bin").exists() && !f.saved.join("c.bin").exists(), "the others are Maglev's");
            assert!(!moved_path(&f.engine.session_dir, &f.id).exists());
            f.end();
        }
    }

    #[test]
    fn what_the_saved_files_looked_like_counts_for_their_folder_only() {
        let f = Fixture::new("move-on-looks");
        assert_eq!(f.check(), MoveOnResult::Whole);
        assert_eq!(f.share(), MoveOnResult::Moved);
        std::fs::remove_file(f.saved.join("c.bin")).unwrap();
        assert!(f.theirs().is_empty(), "a file that is gone is nobody's to keep");
        std::fs::write(f.saved.join("c.bin"), vec![3; 20_000]).unwrap();
        assert_eq!(f.theirs(), HashSet::from([2]));
        let marker = moved_path(&f.engine.session_dir, &f.id);
        let note = std::fs::read(&marker).unwrap();
        std::fs::write(&marker, b"{").unwrap();
        assert_eq!(f.theirs(), HashSet::from([0, 1, 2]), "nothing tells them apart, so all stay");
        let mut elsewhere: Note = serde_json::from_slice(&note).unwrap();
        elsewhere.saved = f.base.join("another");
        std::fs::write(&marker, serde_json::to_vec(&elsewhere).unwrap()).unwrap();
        assert!(f.theirs().is_empty(), "the torrent has another folder now");
        f.end();
    }

    // The first copy is gone and only the note was left when the storage failed for a moment.
    #[test]
    fn a_failed_read_after_the_switch_is_tried_again_before_anything_is_given_up() {
        for heals in [true, false] {
            let f = Fixture::new(&format!("move-on-unsure-{heals}"));
            f.switched();
            for name in NAMES {
                std::fs::remove_file(f.staged.join(name)).unwrap();
            }
            let looks = || Note::load(&f.engine.session_dir, &f.id).unwrap().files;
            f.engine.count_try(&f.id, looks(), 1);
            f.engine.saved_reads.lock().clear();
            for _ in 0..3 {
                assert_ne!(f.engine.settle_move_on(&f.id), Some(MoveOnResult::Differs));
            }
            assert!(f.noted() && !f.handle().maglev_read_only());
            if heals {
                f.engine.read_waits.lock().clear();
            } else {
                f.engine.count_try(&f.id, looks(), READ_TRIES);
            }
            f.until("the note ends", || !f.noted());
            assert_eq!(f.handle().output_folder(), f.saved);
            assert_eq!(f.handle().maglev_read_only(), !heals);
            assert!(Fixture::whole(&f.saved));
            f.end();
        }
    }

    // Going back would download the freed part again, and the torrent could never move on after that.
    #[test]
    fn a_second_user_of_the_saved_files_does_not_stop_the_rest_of_the_free() {
        let f = Fixture::new("move-on-saved-shared");
        f.switched();
        std::fs::remove_file(f.staged.join("a.bin")).unwrap();
        let mut bytes = three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]));
        let at = bytes.windows(6).position(|w| w == b"4:Show").unwrap();
        drop(bytes.splice(at..at + 6, *b"5:Films"));
        let file = f.base.join("second.torrent");
        std::fs::write(&file, bytes).unwrap();
        let opts = serde_json::json!({ "output_folder": f.saved.parent().unwrap(), "sort": false, "paused": true }).to_string();
        let second = f.engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
        f.until("the note ends", || !f.noted());
        f.shares_from(&f.saved);
        assert!(!f.staged.exists() && !f.handle().maglev_read_only());
        // And the shared files stay when the first of the two is removed with its files.
        f.engine.delete(&f.id, true).unwrap();
        assert!(Fixture::whole(&f.saved) && f.engine.find(MaglevEngine::parse_id(&second).unwrap().1).is_some());
        f.end();
    }

    #[test]
    fn a_read_rests_for_the_battery_rules_and_goes_on_where_it_was() {
        let f = Fixture::new("move-on-rests");
        for rule in ["battery", "charging_only"] {
            f.engine.set_transfers_allowed(false, rule).unwrap();
            assert_eq!(f.check(), MoveOnResult::Later, "{rule}");
            assert!(f.engine.saved_reads.lock().is_empty() && !tries_path(&f.engine.session_dir, &f.id).exists());
            f.engine.meta.lock().update(&f.id, |m| (m.allowed_anyway, m.allowed_anyway_seeding) = (true, true)).unwrap();
            assert_eq!(f.check(), MoveOnResult::Whole, "{rule}: the person let it run anyway");
            f.engine.meta.lock().update(&f.id, |m| (m.allowed_anyway, m.allowed_anyway_seeding) = (false, false)).unwrap();
            f.engine.saved_reads.lock().clear();
            f.engine.set_transfers_allowed(true, rule).unwrap();
        }
        assert!(f.engine.read_must_rest(&"0".repeat(40), Some(false)), "the torrent was removed");
        f.engine.meta.lock().update(&f.id, |m| m.paused_by = Some(PAUSED_BY_USER.into())).unwrap();
        assert!(f.engine.read_must_rest(&f.id, Some(false)), "paused since the read began");

        let plan = f.plan().unwrap();
        let mut asked = 0;
        let ended = plan.read_pieces(0, || {
            asked += 1;
            asked > 2
        });
        assert_eq!(ended, (Seen::Stopped, 2));
        assert_eq!(plan.read_pieces(2, || false), (Seen::Whole, 3));
        let place = || (f.id.clone(), (plan.looks().unwrap(), 2));
        f.engine.read_places.lock().extend([place()]);
        assert_eq!(f.check(), MoveOnResult::Whole);
        assert!(f.engine.read_places.lock().is_empty());
        // A file changed meanwhile, so what was read before counts for nothing.
        f.engine.saved_reads.lock().clear();
        f.engine.read_places.lock().extend([place()]);
        std::fs::write(f.saved.join("a.bin"), vec![9; 16_384]).unwrap();
        assert_eq!(f.check(), MoveOnResult::Differs);
        f.end();
    }
}
