//! Moving on: a finished torrent in Maglev's own folder goes on sharing from its saved copy, and the first copy is freed.
//!
//! The order is the whole safety of it. Every piece of the saved copy is read back and matches. A note is on disk. The
//! torrent's saved row names the picked folder, which is one file put in place in one step. Only then, and after the
//! saved files are looked at once more, are the first files deleted. Where anything is not sure, both copies stay.

use super::*;
use crate::relocate::{copy_file_chunked, FileMove, MoveFailure};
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
        self.size == now.size && self.mtime == now.mtime
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct SavedFile {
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

    fn staged_is_there(&self) -> bool {
        self.files.iter().all(|f| Look::at(&self.staged.join(&f.rel)).is_ok_and(|now| now.size == f.look.size))
    }
}

/// Is there a note for this torrent? Its files are then in two places, and nothing else may change where it points.
pub(super) fn has_note(session_dir: &Path, id: &str) -> bool {
    note_path(session_dir, id).exists()
}

fn note_ids(session_dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(notes_dir(session_dir)) else { return Vec::new() };
    entries
        .flatten()
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".json")).map(str::to_string))
        .filter(|id| id.len() == 40)
        .collect()
}

/// Puts notes straight before librqbit opens a file. A row that still names the first folder never switched, so its note
/// goes. A row that names the saved folder goes back to the first copy when a saved file changed or is gone.
pub(super) fn recover(session_dir: &Path) {
    let ids = note_ids(session_dir);
    if ids.is_empty() {
        return;
    }
    let path = session_dir.join("session.json");
    let Some(mut db) = std::fs::read(&path).ok().and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok()) else {
        return;
    };
    for id in ids {
        let Some(note) = Note::load(session_dir, &id) else { continue };
        let row = db.get_mut("torrents").and_then(|t| t.as_object_mut()).and_then(|rows| {
            rows.values_mut().find(|r| r["info_hash"].as_str().is_some_and(|h| h.eq_ignore_ascii_case(&id)))
        });
        let Some(row) = row else { continue };
        let folder = row["output_folder"].as_str().map(PathBuf::from);
        if folder.as_deref() == Some(note.staged.as_path()) {
            Note::drop_from(session_dir, &id);
            continue;
        }
        if folder.as_deref() != Some(note.saved.as_path())
            // Files can look gone in a folder Android closed. The torrent waits, and this is looked at when it opens.
            || crate::folder_access::must_wait(&note.saved)
            || note.saved_looks_the_same()
            || !note.staged_is_there()
        {
            continue;
        }
        let Some(staged) = note.staged.to_str() else { continue };
        row["output_folder"] = staged.into();
        if let Some(row) = row.as_object_mut() {
            row.remove("read_only_files");
        }
        // Without its record of pieces the first copy is read whole before anything is taken for granted.
        match std::fs::remove_file(session_dir.join(format!("{id}.bitv"))) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return,
            _ => {}
        }
        let saved = serde_json::to_vec(&db).map_err(io::Error::from).and_then(|raw| write_atomic(&path, &raw));
        if let Err(e) = saved {
            warn!("could not go back to the first copy of {id}: {e}");
            return;
        }
        sync_dir(session_dir);
        Note::drop_from(session_dir, &id);
    }
}

/// A saved copy that was read back, or found different, and what its files looked like.
#[derive(Clone)]
pub(crate) struct SavedRead {
    saved: PathBuf,
    files: Vec<SavedFile>,
    whole: bool,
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

/// Whether the files may be taken for a torrent that finished at `finished_at` without a proof that Maglev made them. An
/// earlier version recorded a file the person already had like one it wrote itself. Its copies were written after the
/// torrent finished, and a file it found there was older. A time that is unknown or in the future says nothing.
fn written_after(files: &[SavedFile], finished_at: i64, now: i64) -> bool {
    finished_at > 0 && files.iter().all(|f| f.look.mtime.0 > finished_at && f.look.mtime.0 <= now)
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
        return Err(EngineError::new(ErrorCode::Permission, "That folder holds the old files. Pick a different folder."));
    }
    Ok(())
}

/// Two folders that hold one another, however they are spelled.
fn overlap(a: &Path, b: &Path) -> bool {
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

    /// Reads every piece of the saved copy. None when a file can't be read right now or Maglev is closing.
    fn every_piece_matches(&self, stop: &AtomicBool) -> Option<bool> {
        let sources: Vec<PieceSource> = self
            .files
            .iter()
            .map(|(rel, _, padding)| if *padding { PieceSource::Zeros } else { PieceSource::Own(self.saved.join(rel)) })
            .collect();
        let mut buf = Vec::new();
        for p in 0..self.layout.hashes.len() {
            if stop.load(Ordering::SeqCst) {
                return None;
            }
            if !piece_ok(&self.layout, &sources, p, &mut buf)? {
                return Some(false);
            }
        }
        Some(true)
    }
}

impl MaglevEngine {
    /// What moving on would touch, or None while this torrent must stay as it is.
    fn move_on_plan(&self, id: &str, h: &Handle20, staged: &Path, saved: &Path) -> Option<Plan> {
        if self.moves.lock().contains_key(id) || self.admitting.lock().contains_key(id) || !saved.is_absolute() {
            return None;
        }
        let ready = self.meta.lock().get(id).is_some_and(|m| {
            m.health.is_none() && m.gate.is_empty() && m.pending.is_none() && m.last_error.is_none() && m.host_ticket.is_none()
        });
        let stats = h.stats();
        if !ready || !matches!(rq_state(&stats), RqState::Live | RqState::Paused) || !real_finished(h, &stats) {
            return None;
        }
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        let (bytes, files, all) = h
            .with_metadata(|m| {
                let files: Vec<(PathBuf, u64, bool)> =
                    m.file_infos.iter().map(|f| (f.relative_filename.clone(), f.len, f.attrs.padding)).collect();
                // A piece can reach into a skipped file, and that one was never saved.
                let all = files.iter().enumerate().all(|(i, f)| f.2 || only.as_ref().is_none_or(|o| o.contains(&i)));
                (m.torrent_bytes.clone(), files, all)
            })
            .ok()?;
        let layout = Layout::from_torrent(&bytes)?;
        let total: u64 = files.iter().map(|f| f.1).sum();
        let same_files = layout.files.len() == files.len()
            && layout.files.iter().zip(&files).all(|(a, b)| a.len == b.1 && a.padding == b.2);
        let plain = |rel: &Path| rel.components().all(|c| matches!(c, std::path::Component::Normal(_)));
        if !all
            || total == 0
            || !same_files
            || layout.hashes.len() as u64 != total.div_ceil(layout.piece_len)
            || !files.iter().all(|f| f.2 || (f.0.file_name().is_some() && plain(&f.0)))
            || overlap(staged, saved)
            || crate::folder_access::must_wait(saved)
        {
            return None;
        }
        let own_folder = subfolder_for(&h.name().unwrap_or_default(), files.len())
            .is_some_and(|name| staged.file_name().is_some_and(|f| f == name.as_str()));
        Some(Plan { layout, staged: staged.to_path_buf(), saved: saved.to_path_buf(), own_folder, files })
    }

    /// Reads the saved copy, only to read. An answer stands for as long as the files look the same, so a copy that
    /// differs is not read again and again.
    fn read_saved(&self, id: &str, plan: &Plan) -> MoveOnResult {
        let Some(before) = plan.looks() else { return MoveOnResult::Differs };
        let known = self.saved_reads.lock().get(id).filter(|r| r.saved == plan.saved && r.files == before).map(|r| r.whole);
        let whole = match known {
            Some(whole) => whole,
            None => {
                let Some(whole) = plan.every_piece_matches(&self.shutting_down) else { return MoveOnResult::Later };
                let on_disk = !whole || before.iter().all(|f| {
                    let path = plan.saved.join(&f.rel);
                    // librqbit opens every file to read and write, also to share it.
                    can_open_for_write(&path) && std::fs::File::open(&path).and_then(|f| f.sync_all()).is_ok()
                });
                if !on_disk || plan.looks().as_ref() != Some(&before) {
                    return MoveOnResult::Later;
                }
                self.saved_reads.lock().insert(id.to_string(), SavedRead { saved: plan.saved.clone(), files: before, whole });
                whole
            }
        };
        if whole { MoveOnResult::Whole } else { MoveOnResult::Differs }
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
        let result = match self.move_on_plan(&id, &h, h.output_folder(), Path::new(folder)) {
            // Asked first: a file of the person is not even read.
            Some(plan) if unproven && !plan.looks().is_some_and(|files| self.may_take_unproven(&id, &files)) => {
                MoveOnResult::Differs
            }
            Some(plan) => self.read_saved(&id, &plan),
            None => MoveOnResult::Later,
        };
        Ok(MoveOnAnswer { result })
    }

    /// True when another download has one of these files, or may have. An add that has not opened its files yet waits for
    /// the claim on them.
    fn others_use(&self, id: &str, plan: &Plan) -> bool {
        let near = |folder: &Path| overlap(folder, &plan.staged) || overlap(folder, &plan.saved);
        let ours: HashSet<String> = plan
            .real_files()
            .flat_map(|(rel, _)| [claim_key(&plan.staged.join(rel)), claim_key(&plan.saved.join(rel))])
            .collect();
        let hit = |path: &Path| ours.contains(&claim_key(path));
        let torrent = self.handles().iter().filter(|h| h.info_hash().as_string() != id).any(|h| {
            let folder = h.output_folder().to_path_buf();
            near(&folder)
                && h.with_metadata(|m| m.file_infos.iter().any(|f| !f.attrs.padding && hit(&folder.join(&f.relative_filename))))
                    .unwrap_or(true)
        });
        torrent
            || self.session.deferred_folders().iter().any(|(other, folder)| other != id && near(folder))
            || self.downloads.snapshots().iter().any(|d| {
                let part = |key: &str| d.get(key).and_then(|v| v.as_str());
                match (part("folder"), part("name")) {
                    (Some(folder), Some(name)) => hit(&Path::new(folder).join(name)),
                    _ => false,
                }
            })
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
    async fn repoint(&self, id: &str, h: &Handle20, folder: &Path, read: Option<&Note>) -> Result<Handle20, EngineError> {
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
            (folder, read.is_some(), read.is_some_and(|note| note.unproven)),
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
                ..Self::readd_options(&bytes, h.only_files(), to.to_string_lossy().into_owned(), None, private)
            };
            match self.session.add_torrent(AddTorrent::from_bytes(bytes.clone()), Some(opts)).await {
                Ok(AddTorrentResponse::Added(_, new)) => {
                    self.apply_readd_settings(id, &new);
                    self.forget_file_snapshot(id);
                    self.meta.lock().update(id, |m| {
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
        let Some(note) = self.note_for(&id, &plan, unproven, stream_active()) else { return later };
        let Some(_moving) = self.mark_moving_on(&id, &h) else { return later };
        let Some(_claim) = self.claim_both(&plan) else { return later };
        if !crate::http_dl::driver::free_space(&self.session_dir).is_some_and(|free| free >= SWITCH_ROOM) {
            return Err(EngineError::new(ErrorCode::DiskFull, "Storage is full. Free up some space, then try again."));
        }
        note.save(&self.session_dir, &id).map_err(|e| {
            let (code, message) = move_error(&e);
            EngineError::new(code, message)
        })?;
        let moved = match self.handle.block_on(self.repoint(&id, &h, &plan.saved, Some(&note))) {
            Ok(moved) => moved,
            Err(e) => {
                // A row that already names the saved folder still needs its note.
                if self.saved_row_folder(&id).as_deref() == Some(plan.staged.as_path()) {
                    Note::drop_from(&self.session_dir, &id);
                }
                return Err(e);
            }
        };
        Ok(MoveOnAnswer { result: self.finish_move_on(&id, &moved, &note) })
    }

    /// The note for a saved copy that this run of Maglev read whole and that still looks the same. None while a video plays,
    /// while another download uses one of the files, and when the first copy is not whole or is the same file.
    fn note_for(&self, id: &str, plan: &Plan, unproven: bool, playing: bool) -> Option<Note> {
        let read = self.saved_reads.lock().get(id).filter(|r| r.whole && r.saved == plan.saved).cloned()?;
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
        self.free_first_copy(id, note)
    }

    fn go_back(&self, id: &str, h: &Handle20, note: &Note) {
        self.saved_reads.lock().remove(id);
        if self.shutting_down.load(Ordering::SeqCst) {
            return;
        }
        if !note.staged_is_there() {
            warn!("the saved copy of {id} changed and its first copy is not whole; nothing is touched");
            return;
        }
        if let Err(e) = self.handle.block_on(self.repoint(id, h, &note.staged, None)) {
            warn!("could not go back to the first copy of {id}: {e}");
        }
        if self.saved_row_folder(id).as_deref() == Some(note.staged.as_path()) {
            Note::drop_from(&self.session_dir, id);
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
            return MoveOnResult::Later;
        }
        Note::drop_from(&self.session_dir, id);
        self.saved_reads.lock().remove(id);
        MoveOnResult::Moved
    }

    /// Goes on with what a stop left: reads the saved copy again and frees the first one, or goes back to it. On a thread
    /// of its own, one run at a time.
    pub(crate) fn settle_move_ons(self: &Arc<Self>) {
        let ids = note_ids(&self.session_dir);
        if ids.is_empty() || self.shutting_down.load(Ordering::SeqCst) || self.settling.swap(true, Ordering::SeqCst) {
            return;
        }
        let me = self.clone();
        self.handle.spawn_blocking(move || {
            let _reset = ScanReset(&me.settling);
            for id in ids {
                me.settle_move_on(&id);
            }
        });
    }

    fn settle_move_on(self: &Arc<Self>, id: &str) -> Option<MoveOnResult> {
        let note = Note::load(&self.session_dir, id)?;
        let h = self.find(Self::parse_id(id).ok()?.1)?;
        if h.output_folder() != note.saved || self.shutting_down.load(Ordering::SeqCst) {
            return None;
        }
        if crate::folder_access::must_wait(&note.saved) {
            return Some(MoveOnResult::Later);
        }
        let stats = h.stats();
        let short = matches!(rq_state(&stats), RqState::Live | RqState::Paused) && !real_finished(&h, &stats);
        if short || !note.saved_looks_the_same() {
            let _moving = self.mark_moving_on(id, &h)?;
            self.go_back(id, &h, &note);
            return Some(MoveOnResult::Differs);
        }
        let plan = self.move_on_plan(id, &h, &note.staged, &note.saved)?;
        let result = self.read_saved(id, &plan);
        if result == MoveOnResult::Later {
            return Some(result);
        }
        if result == MoveOnResult::Whole && (stream_active() || self.others_use(id, &plan)) {
            return Some(MoveOnResult::Later);
        }
        let _moving = self.mark_moving_on(id, &h)?;
        let _claim = self.claim_both(&plan)?;
        if result == MoveOnResult::Differs {
            self.go_back(id, &h, &note);
            return Some(result);
        }
        let read = self.saved_reads.lock().get(id).cloned()?;
        Some(self.free_first_copy(id, &Note { files: read.files, ..note }))
    }

    /// A held torrent is let go once its folder opens, but not onto a saved copy that changed while its first copy is
    /// still there: it goes back to that one first.
    pub(super) fn must_go_back_first(self: &Arc<Self>, id: &str) -> bool {
        let Some(note) = Note::load(&self.session_dir, id) else { return false };
        let back = self.saved_row_folder(id).as_deref() == Some(note.saved.as_path())
            && !note.saved_looks_the_same()
            && note.staged_is_there();
        self.settle_move_ons();
        back
    }

    /// The torrent is removed while its first copy is still there. With its files, that copy goes too. Without, the saved copy
    /// is the one kept, and the first goes only when the saved one is as it was when every piece of it matched. The change
    /// time counts here: nothing reads the files again after this, and an edit that puts the date back still moves it.
    pub(super) fn forget_move_on(&self, id: &str, delete_files: bool) {
        self.saved_reads.lock().remove(id);
        let Some(note) = Note::load(&self.session_dir, id) else { return };
        delete_first_files(&note, |f, now| delete_files || (f.look.same_after_start(now) && f.look.ctime == now.ctime));
        Note::drop_from(&self.session_dir, id);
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

/// `execute_moves` for files that must stay where they are: each is copied. After a failure the copies are gone again.
pub(super) fn execute_copies(moves: &[FileMove], progress: &MoveProgress) -> Result<Vec<FileMove>, MoveFailure> {
    let mut done: Vec<FileMove> = Vec::with_capacity(moves.len());
    for m in moves {
        if !m.from.is_file() {
            continue;
        }
        let parent = m.to.parent().map_or(Ok(()), std::fs::create_dir_all);
        if let Err(error) = parent.and_then(|_| copy_file_chunked(&m.from, &m.to, progress)) {
            remove_copies(&done);
            return Err(MoveFailure { error, done: Vec::new() });
        }
        done.push(m.clone());
    }
    Ok(done)
}

/// Deletes what `execute_copies` made. The files they were made from are where they were.
pub(super) fn remove_copies(done: &[FileMove]) {
    for m in done {
        if let Err(e) = std::fs::remove_file(&m.to) {
            warn!("could not delete a copy: {e}");
        }
    }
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
            self.engine.check_saved(&self.id, self.saved.to_str().unwrap(), self.unproven).unwrap().result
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
            self.engine.handle.block_on(self.engine.repoint(&self.id, &h, &self.saved, Some(&note))).unwrap();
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
        assert_eq!(f.engine.check_saved(&f.id, hard.to_str().unwrap(), false).unwrap().result, MoveOnResult::Whole);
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
        assert!(f.engine.handle.block_on(f.engine.repoint(&f.id, &h, &f.saved, Some(&note))).is_err());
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
            [("theirs", 100, 200), ("same second", 100, 100), ("unknown", now_secs(), 50), ("future", -1000, 50), ("file from the future", 100, -1000)]
        {
            let mut f = Fixture::new("move-on-older");
            f.changed("a.bin", 50);
            f.changed("b.bin", changed);
            f.changed("c.bin", 50);
            // The bytes match, so only the missing proof can be the reason.
            assert_eq!(f.check(), MoveOnResult::Whole, "{name}");
            // Once more in the switch itself: the finish can't be taken from an answer about proven files.
            f.unproven(finished);
            assert!(f.engine.note_for(&f.id, &f.plan().unwrap(), true, false).is_none(), "{name}");
            assert_eq!(f.check(), MoveOnResult::Differs, "{name}");
            assert_eq!(f.engine.share_from_saved(&f.id, f.saved.to_str().unwrap(), true).unwrap().result, MoveOnResult::Later, "{name}");
            f.shares_from(&f.staged);
            assert!(Fixture::whole(&f.saved) && !f.noted(), "{name}");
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
        let dest = f.base.join("elsewhere");
        std::fs::create_dir_all(&dest).unwrap();
        f.engine.move_storage(&f.id, dest.to_str().unwrap()).unwrap();
        f.until("the move ends", || f.engine.moves.lock().is_empty());
        let h = f.handle();
        assert!(h.output_folder().starts_with(&dest) && !h.maglev_read_only(), "the new copy is Maglev's own");
        assert!(Fixture::whole(h.output_folder()) && Fixture::whole(&f.saved));
        f.end();
    }

    #[test]
    fn removing_a_torrent_that_is_moving_on_leaves_one_copy_or_none() {
        for with_files in [false, true] {
            let f = Fixture::new(&format!("move-on-remove-{with_files}"));
            f.switched();
            f.engine.delete(&f.id, with_files).unwrap();
            assert!(!f.staged.exists() && !f.noted());
            assert_eq!(Fixture::whole(&f.saved), !with_files);
            f.end();
        }
    }
}
