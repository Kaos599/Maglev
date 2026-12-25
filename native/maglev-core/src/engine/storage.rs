//! Moving a torrent's files to another folder.

use super::*;
use crate::move_note::{self, MoveNote, MovePlan};
use crate::relocate::{is_taken, turned_up, FileMove, Mark, Moved, NAMES_TAKEN};
use crate::takeover::{claim, claim_key, Claim, Layout};

/// How a move ended that did not get all files to the new folder.
enum Stopped {
    /// The torrent goes on at its old folder.
    Failed(EngineError),
    /// Some files are in the new folder and can't go back now, because a folder is closed. The move goes on once it opens.
    Shut(Shut),
    /// The same, because there is no room.
    Full,
    /// Maglev ends. The next start goes on.
    Ending,
}

impl From<EngineError> for Stopped {
    fn from(e: EngineError) -> Self {
        Stopped::Failed(e)
    }
}

/// A torrent whose move was cut off, as the start finds it.
pub(super) struct Unfinished {
    pub id: String,
    pub hash: Id20,
    pub from: PathBuf,
    pub to: PathBuf,
}

/// The moves that a stop cut off. Their torrents are not loaded until the files are together. The note of a torrent that is
/// gone or has its new folder already says nothing any more.
pub(super) fn unfinished_moves(session_dir: &Path) -> Vec<Unfinished> {
    let ids = move_note::ids(session_dir);
    let raw = if ids.is_empty() { None } else { std::fs::read(session_dir.join("session.json")).ok() };
    let Some(db) = raw.and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok()) else { return Vec::new() };
    let row_folder = |id: &str| {
        let rows = db.get("torrents")?.as_object()?;
        let row = rows.values().find(|r| r["info_hash"].as_str().is_some_and(|h| h.eq_ignore_ascii_case(id)))?;
        row["output_folder"].as_str().map(PathBuf::from)
    };
    let mut open = Vec::new();
    for id in ids {
        let note = MoveNote::read(session_dir, &id).filter(|n| row_folder(&id).is_some_and(|f| f == n.plan.from));
        match (note, Id20::from_str(&id)) {
            (Some(n), Ok(hash)) => open.push(Unfinished { id, hash, from: n.plan.from, to: n.plan.to }),
            _ => move_note::forget(session_dir, &id),
        }
    }
    open
}

/// Whether another try can end with all files in one folder: the rest fits into the new one and its names are free, or what
/// was moved fits back.
fn has_room(note: &MoveNote) -> bool {
    let (moved, left): (Vec<&PathBuf>, Vec<&PathBuf>) = note.plan.files.iter().map(|(rel, _)| rel).partition(|rel| note.holds(rel));
    let old: Vec<PathBuf> = left.iter().map(|rel| note.plan.from.join(rel)).collect();
    let new = |rels: &[&PathBuf]| rels.iter().map(|rel| note.plan.place(rel)).collect::<Vec<_>>();
    let forward = !lacks_room(&old, &note.plan.to) && !new(&left).iter().any(|p| is_taken(p));
    forward || !lacks_room(&new(&moved), &note.plan.from)
}

/// Whether one of the files doesn't fit into `folder`, when they have to be copied there.
fn lacks_room(files: &[PathBuf], folder: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let near = folder.ancestors().find_map(|d| d.metadata().ok()).map(|m| m.dev());
    // One file at a time, because each frees its old place.
    let biggest = files.iter().filter_map(|f| f.metadata().ok()).filter(|m| Some(m.dev()) != near).map(|m| m.len()).max();
    biggest.is_some_and(|len| crate::http_dl::driver::free_space(folder).is_some_and(|free| free < len))
}

impl MaglevEngine {
    // ---- move storage ---------------------------------------------------------------------------------

    #[cfg(test)]
    pub fn move_storage(self: &Arc<Self>, id: &str, dest_dir: &str) -> Result<(), EngineError> {
        self.move_unshared(id, dest_dir, &SavedElsewhere::new())
    }

    /// `nativeMoveStorage`: checks the request, then moves the files on a background thread and returns at once. When another
    /// download needs one of them, all are copied instead. `saved`: see `SavedElsewhere`.
    pub fn move_unshared(self: &Arc<Self>, id: &str, dest_dir: &str, saved: &SavedElsewhere) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let h = match self.find(hash) {
            Some(h) => h,
            None => {
                let pending = self
                    .meta
                    .lock()
                    .get(&id)
                    .map(|m| m.pending.is_some())
                    .unwrap_or(false);
                return Err(if pending {
                    EngineError::new(
                        ErrorCode::Unsupported,
                        "Wait until this torrent has its info, then move it",
                    )
                } else {
                    EngineError::not_found()
                });
            }
        };
        self.reject_if_moving(&id)?;
        self.reject_if_unfinished(&id)?;
        if super::move_on::has_note(&self.session_dir, &id) {
            self.settle_move_ons();
            return Err(EngineError::new(ErrorCode::Unsupported, "This torrent is moving. Wait for the move to finish."));
        }
        let state = {
            let stats = h.stats();
            let m = self
                .meta
                .lock()
                .get(&id)
                .cloned()
                .unwrap_or_else(|| default_meta(&h, now_secs()));
            self.snapshot(&id, &h, &m, &stats)
        };
        if matches!(state.state, TorrentState::Checking | TorrentState::Initializing) {
            return Err(EngineError::new(
                ErrorCode::Unsupported,
                "Wait until the torrent has been checked, then move it",
            ));
        }
        // The answer is about files in this folder.
        if self.meta.lock().get(&id).is_some_and(|m| m.health.as_deref() == Some(HEALTH_FILES_MISMATCH)) {
            return Err(EngineError::new(
                ErrorCode::Unsupported,
                "Some files here are different. Choose what to do with them first.",
            ));
        }
        // What the person put at the name of an unticked file stays where it is.
        self.look_at_unticked(&id, &h);
        let dest = dest_dir.trim();
        if dest.is_empty() {
            return Err(EngineError::new(
                ErrorCode::InvalidSource,
                "Pick a folder to move this torrent to",
            ));
        }
        let dest = PathBuf::from(dest);

        // What has the names of these files is the person's, or may be. It stays where it is.
        let theirs = self.not_ours(&id, &h);
        let only_files = h.only_files();
        let ticked = |i: usize| only_files.as_ref().is_none_or(|only| only.contains(&i));
        let (name, file_count, files, torrent_bytes) = h
            .with_metadata(|md| {
                (
                    h.name().unwrap_or_default(),
                    md.file_infos.len(),
                    md.file_infos
                        .iter()
                        .enumerate()
                        .filter(|(i, fi)| !fi.attrs.padding && !theirs.contains(i))
                        .map(|(i, fi)| (fi.relative_filename.clone(), ticked(i)))
                        .collect::<Vec<(PathBuf, bool)>>(),
                    md.torrent_bytes.clone(),
                )
            })
            .map_err(|_| EngineError::internal("This torrent has no info to move yet"))?;
        let old_folder = h.output_folder().to_path_buf();
        let new_folder = destination_folder(&dest, &name, file_count);
        let own_folder = subfolder_for(&name, file_count).is_some();
        // Files of an earlier move whose way back was taken are still in its new folder.
        if let Some(note) = MoveNote::read(&self.session_dir, &id) {
            if note.plan.to != new_folder {
                return Err(EngineError::new(ErrorCode::Unsupported, "The last move didn't finish. Move to the same folder again first."));
            }
            self.unsettled.lock().insert(id.clone());
            self.go_on_moving();
            return Ok(());
        }
        check_destination(&dest, &old_folder, &new_folder, own_folder)?;

        // A skipped file that is gone here has nothing in the new folder either: what has its name there is the person's.
        self.leave_gone_files(&id, &h, 0..file_count);

        // Only files that exist move. One that is ticked and gone counts for the names too: the torrent makes it again in
        // the new folder, and would take what is there for its own.
        let wanted: HashSet<&PathBuf> = files.iter().filter(|(_, ticked)| *ticked).map(|(rel, _)| rel).collect();
        let rels: Vec<PathBuf> = files.iter().map(|(rel, _)| rel.clone()).collect();
        // The new folder can be on another storage, with other names.
        let here = crate::disk_names::saved(&self.session_dir, &id, &old_folder)
            .map_err(|_| EngineError::internal("Couldn't move the files. Try again."))?;
        let names = crate::disk_names::plan_for(&torrent_bytes, &new_folder);
        let renamed = crate::disk_names::renamed(&torrent_bytes, &here, &names);
        let moves: Vec<FileMove> = plan_renames(&old_folder, &new_folder, &rels, &renamed)
            .into_iter()
            .filter(|m| m.from.is_file() || wanted.contains(&m.rel))
            .collect();
        // Held until the move is over, both places: a torrent or a file link that comes to one of these files waits, or is
        // refused. Taken before the others are asked, so none can come in between.
        let held = moves.iter().flat_map(|m| [claim_key(&m.from), claim_key(&m.to)]).collect();
        let Some(held) = claim(held) else {
            return Err(EngineError::new(ErrorCode::InvalidState, "Another transfer is using these files."));
        };
        if moves.iter().any(|m| is_taken(&m.to)) {
            return Err(EngineError::new(ErrorCode::Unsupported, NAMES_TAKEN));
        }
        probe_writable(&new_folder).map_err(|e| {
            let (code, message) = move_error(&e);
            crate::folder_access::refusal(&new_folder, EngineError::new(code, message))
        })?;
        let total: u64 = moves
            .iter()
            .filter_map(|m| std::fs::metadata(&m.from).ok())
            .map(|md| md.len())
            .sum();

        let progress = Arc::new(MoveProgress::new(total));
        let entry = Arc::new(MoveEntry {
            private_discovery: state.private_discovery,
            progress: progress.clone(),
            name: if name.is_empty() {
                "Unnamed torrent".to_string()
            } else {
                name
            },
            total_bytes: state.total_bytes,
            progress_bytes: state.progress_bytes,
            finished: state.finished,
            folder: old_folder.to_string_lossy().into_owned(),
        });
        {
            let mut mv = self.moves.lock();
            if mv.contains_key(&id) {
                return Err(EngineError::new(
                    ErrorCode::Unsupported,
                    "This torrent is moving. Wait for the move to finish.",
                ));
            }
            mv.insert(id.clone(), entry);
        }
        let guard = MoveGuard { engine: self.clone(), id: id.clone() };
        let read_only = h.maglev_read_only();
        let copy = read_only || !self.files_to_keep(&id, &h, None, saved).is_empty();
        // A failed earlier move leaves an error on the torrent; a new attempt starts clean.
        self.meta.lock().update(&id, |m| m.last_error = None);

        // On disk before the first file is touched, so that a stop can be told from files of somebody else.
        let plan = MovePlan {
            from: old_folder.clone(),
            to: new_folder.clone(),
            own_folder,
            stay: copy,
            read_only,
            saved: saved.clone(),
            files: moves.iter().map(|m| (m.rel.clone(), Mark::at(&m.from).ok())).collect(),
            names,
            renamed,
        };
        let note = MoveNote::start(&self.session_dir, &id, plan).map_err(|e| {
            let (code, message) = move_error(&e);
            EngineError::new(code, message)
        })?;

        let job = MoveJob {
            id: id.clone(),
            hash,
            only_files,
            torrent_bytes,
            old_folder,
            new_folder,
            own_folder,
            rels,
            moves,
            copy,
            read_only,
            progress,
        };
        let me = self.clone();
        // A blocking thread: the copy is long blocking I/O, and the task never needs to be `Send`.
        self.handle.spawn_blocking(move || {
            let _guard = guard;
            // Let go before the torrent stops being shown as moving, so the next move finds its files free.
            let _held: Claim = held;
            me.handle.block_on(me.run_move(job, note, Vec::new()));
        });
        Ok(())
    }

    /// Whether a stop cut off this torrent's move and it has not gone on yet.
    pub(super) fn is_unfinished(&self, id: &str) -> bool {
        self.unsettled.lock().contains(id) && move_note::exists(&self.session_dir, id)
    }

    /// Nothing else may load, check or move such a torrent. Its files are in two folders.
    pub(super) fn reject_if_unfinished(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        if self.is_unfinished(id) {
            self.go_on_moving();
            return Err(EngineError::new(ErrorCode::Unsupported, "This torrent is moving. Wait for the move to finish."));
        }
        Ok(())
    }

    /// Goes on with the moves that were cut off, each on a thread of its own. One whose folder is closed or full waits.
    pub(super) fn go_on_moving(self: &Arc<Self>) {
        for id in move_note::ids(&self.session_dir) {
            if self.shutting_down.load(Ordering::SeqCst) {
                return;
            }
            let Some(note) = MoveNote::read(&self.session_dir, &id).filter(|_| self.is_unfinished(&id)) else { continue };
            if self.moves.lock().contains_key(&id) || self.admitting.lock().contains_key(&id) {
                continue;
            }
            if let Some(why) = shut(&note.plan.from).or_else(|| shut(&note.plan.to)) {
                if self.meta.lock().get(&id).is_some_and(|m| !waits_for_storage(m)) {
                    self.meta.lock().update(&id, |m| hold_for_storage(m, why));
                    self.save_meta();
                }
                continue;
            }
            let full = self.meta.lock().get(&id).is_some_and(|m| m.health.as_deref() == Some(HEALTH_STORAGE_FULL));
            if full && !has_room(&note) {
                continue;
            }
            let Some(guard) = self.mark_unfinished(&id, &note) else { continue };
            let me = self.clone();
            drop(self.handle.spawn_blocking(move || {
                let guard = guard;
                me.finish_move(&guard.id);
            }));
        }
    }

    /// The torrent is shown as moving, though it may not be loaded.
    fn mark_unfinished(self: &Arc<Self>, id: &str, note: &MoveNote) -> Option<MoveGuard> {
        let row = self.meta.lock().get(id).cloned().unwrap_or_default();
        let last = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned());
        let name = row.saved_name.clone().filter(|n| !n.is_empty())
            .or_else(|| if note.plan.own_folder { last(&note.plan.to) } else { note.plan.files.first().and_then(|(rel, _)| last(rel)) });
        let layout = std::fs::read(self.session_dir.join(format!("{id}.torrent"))).ok()
            .and_then(|raw| Layout::on_disk(&raw, &self.session_dir, id, &note.plan.from));
        let only = saved_selection(&self.session_dir, id);
        let total: u64 = layout.iter().flat_map(|l| l.files.iter().enumerate())
            .filter(|(i, f)| !f.padding && only.as_ref().is_none_or(|o| o.contains(i)))
            .map(|(_, f)| f.len)
            .sum();
        let entry = MoveEntry {
            private_discovery: row.private_discovery,
            progress: Arc::new(MoveProgress::default()),
            name: name.unwrap_or_else(|| "Unnamed torrent".to_string()),
            total_bytes: total,
            progress_bytes: row.max_progress_bytes.min(total),
            finished: total > 0 && row.max_progress_bytes >= total,
            folder: note.plan.from.to_string_lossy().into_owned(),
        };
        let mut moves = self.moves.lock();
        if moves.contains_key(id) {
            return None;
        }
        moves.insert(id.to_string(), Arc::new(entry));
        Some(MoveGuard { engine: self.clone(), id: id.to_string() })
    }

    /// Finds out what the stop left, file by file, and runs the rest of the move. The torrent need not be loaded: its saved
    /// row and its `.torrent` say all that is needed.
    fn finish_move(self: &Arc<Self>, id: &str) {
        let Ok((_, hash)) = Self::parse_id(id) else { return };
        let Some(mut note) = MoveNote::open(&self.session_dir, id) else { return };
        let bytes = std::fs::read(self.session_dir.join(format!("{id}.torrent"))).ok();
        let Some((bytes, layout)) = bytes.and_then(|b| Layout::on_disk(&b, &self.session_dir, id, &note.plan.from).map(|l| (b, l))) else {
            // It can't be loaded in either folder. The row says so, and both folders stay as they are.
            warn!("can't go on with the move of {id}: its torrent file can't be read");
            self.unsettled.lock().remove(id);
            return;
        };
        let only_files = match self.find(hash) {
            Some(h) => h.only_files(),
            None => saved_selection(&self.session_dir, id),
        };
        let ticked = |i: usize| only_files.as_ref().is_none_or(|only| only.contains(&i));
        let record = librqbit::maglev_not_ours::read_record(&librqbit::maglev_not_ours::dir_in(&self.session_dir, id)).ok().flatten();
        let theirs = |i: usize| record.as_ref().map_or(!ticked(i), |r| r.contains(&i));
        let files: Vec<(PathBuf, bool)> = layout.files.iter().enumerate()
            .filter(|(i, f)| !f.padding && (note.knows(Path::new(&f.rel)) || !theirs(*i)))
            .map(|(i, f)| (PathBuf::from(&f.rel), ticked(i)))
            .collect();
        let wanted: HashSet<PathBuf> = files.iter().filter(|(_, ticked)| *ticked).map(|(rel, _)| rel.clone()).collect();
        let rels: Vec<PathBuf> = files.into_iter().map(|(rel, _)| rel).collect();
        let (old_folder, new_folder) = (note.plan.from.clone(), note.plan.to.clone());
        let mut moves = plan_renames(&old_folder, &new_folder, &rels, &note.plan.renamed);
        let Some(_held) = claim(moves.iter().flat_map(|m| [claim_key(&m.from), claim_key(&m.to)]).collect()) else { return };
        let sources: Vec<PathBuf> = moves.iter().map(|m| m.from.clone()).filter(|p| p.is_file()).collect();
        let copy = note.plan.stay || note.plan.read_only || !self.used_elsewhere(id, &sources, &note.plan.saved).is_empty();
        let done: Vec<Moved> = moves.iter().filter_map(|m| note.pick_up(m, copy)).collect();
        if shut(&old_folder).or_else(|| shut(&new_folder)).is_some() {
            // A card that goes takes its files with it, so what was seen says nothing.
            return;
        }
        let put: HashSet<&PathBuf> = done.iter().map(|d| &d.file().rel).collect();
        moves.retain(|m| put.contains(&m.rel) || m.from.is_file() || wanted.contains(&m.rel));
        let left = moves.iter().filter(|m| !put.contains(&m.rel)).filter_map(|m| m.from.metadata().ok()).map(|m| m.len()).sum();
        let progress = Arc::new(MoveProgress::new(left));
        if let Some(e) = self.moves.lock().get_mut(id) {
            *e = Arc::new(MoveEntry { progress: progress.clone(), ..(**e).clone() });
        }
        let job = MoveJob {
            id: id.to_string(),
            hash,
            only_files,
            torrent_bytes: bytes.into(),
            old_folder,
            new_folder,
            own_folder: note.plan.own_folder,
            rels,
            moves,
            copy,
            read_only: note.plan.read_only,
            progress,
        };
        self.handle.block_on(self.run_move(job, note, done));
    }

    /// The torrent is removed for good. With its files, the ones a move that didn't finish put in the new folder go too,
    /// unless another download uses them.
    pub(super) fn forget_moving(&self, id: &str, delete_files: bool) {
        if let Some(note) = MoveNote::read(&self.session_dir, id).filter(|_| delete_files) {
            let rels: Vec<PathBuf> = note.plan.files.iter().map(|(rel, _)| rel.clone()).filter(|rel| note.holds(rel)).collect();
            let rels: Vec<PathBuf> = rels.iter().map(|rel| crate::disk_names::new_name(&note.plan.renamed, rel)).collect();
            let paths: Vec<PathBuf> = rels.iter().map(|rel| note.plan.to.join(rel)).collect();
            if let Some(_held) = claim(paths.iter().map(|p| claim_key(p)).collect()) {
                let used = self.used_elsewhere(id, &paths, &note.plan.saved);
                for (_, path) in paths.iter().enumerate().filter(|(i, _)| !used.contains(i)) {
                    if let Err(e) = std::fs::remove_file(path) {
                        warn!("a moved file of a removed torrent stays: {e}");
                    }
                }
                remove_empty_dirs(&note.plan.to, &rels, note.plan.own_folder);
            }
        }
        move_note::forget(&self.session_dir, id);
    }

    /// The check after a move begins a new record of checked pieces, so what the old one says about each file is kept first:
    /// which ones held data, and which of those are in neither folder. The person deleted these, and is asked about them
    /// before one is made again.
    fn remember_before_move(&self, job: &MoveJob, plan: &MovePlan) {
        let bits = std::fs::read(self.session_dir.join(format!("{}.bitv", job.id))).unwrap_or_default();
        let Some(layout) = Layout::on_disk(&job.torrent_bytes, &self.session_dir, &job.id, &job.old_folder) else { return };
        let whole = bitfield_complete(&bits, layout.hashes.len() as u32);
        let ticked = |i: usize| job.only_files.as_ref().is_none_or(|only| only.contains(&i));
        let gone = |rel: &str| {
            let new = job.new_folder.join(crate::disk_names::new_name(&plan.renamed, Path::new(rel)));
            [job.old_folder.join(rel), new].iter().all(|p| stat_path(p) == OnDisk::Absent)
        };
        let (mut had, mut lost) = (Vec::new(), Vec::new());
        for (i, f) in layout.files.iter().enumerate().filter(|(i, f)| !f.padding && f.len > 0 && ticked(*i)) {
            let pieces = (f.offset / layout.piece_len) as u32..(f.offset + f.len).div_ceil(layout.piece_len) as u32;
            let held = whole && may_have_had_data(&bits, true, pieces);
            if gone(&f.rel) {
                lost.push((i as u32, held));
            } else if held {
                had.push(i as u32);
            }
        }
        if shut(&job.old_folder).or_else(|| shut(&job.new_folder)).is_some() {
            return;
        }
        self.meta.lock().update(&job.id, |m| {
            let asked = m.health.as_deref() == Some(HEALTH_FILES_MISSING);
            let known = |i: &u32| m.lost_files.contains(i) || m.had.contains(i) || (asked && m.missing.contains(i));
            // With no whole record nobody can say which files had data, so each one that is gone is asked about.
            let unsure = !whole && m.max_progress_bytes > 0;
            let lost: Vec<u32> = lost.iter().filter(|(i, held)| *held || unsure || known(i)).map(|(i, _)| *i).collect();
            super::gate::remember_had(m, had.into_iter().chain(lost.iter().copied()));
            m.lost_files = lost;
        });
        self.save_meta();
    }

    /// Runs the move and records the outcome in the torrent's metadata. `done`: what an earlier run moved.
    async fn run_move(&self, job: MoveJob, mut note: MoveNote, done: Vec<Moved>) {
        self.remember_before_move(&job, &note.plan);
        let outcome = self.do_move(&job, &mut note, done).await;
        {
            let mut meta = self.meta.lock();
            let waits = |m: &TorrentMeta| waits_for_storage(m) || m.health.as_deref() == Some(HEALTH_STORAGE_FULL);
            // What a move that was cut off waited for is over.
            let released = |m: &mut TorrentMeta| {
                if !waits(m) {
                    return;
                }
                if m.paused_by == m.health {
                    m.paused_by = None;
                }
                m.health = m.tag_before.take();
                m.access_off = false;
                m.closed_files = None;
            };
            // Files that were gone before the move are still asked about, and a copy has a date that Maglev has yet to see.
            let settled = |m: &mut TorrentMeta| {
                m.unticked.clear();
                m.own_seen_ms = 0;
                m.closed_at_ms = 0;
                let lost = std::mem::take(&mut m.lost_files);
                if !lost.is_empty() {
                    ask_about_lost(m, &lost);
                }
            };
            match &outcome {
                Ok(()) => {
                    meta.update(&job.id, |m| {
                        released(m);
                        m.last_error = None;
                        m.max_progress_bytes = 0;
                        m.queued = m.paused_by.is_none() && m.health.is_none();
                        m.sorted_into = None;
                        m.sort_fallback = false;
                        settled(m);
                    });
                }
                Err(Stopped::Failed(e)) => {
                    meta.update(&job.id, |m| {
                        released(m);
                        m.last_error = Some(ErrorInfo {
                            code: e.code,
                            message: e.message.clone(),
                        });
                        m.queued = false;
                        settled(m);
                    });
                }
                Err(Stopped::Shut(why)) => {
                    meta.update(&job.id, |m| hold_for_storage(m, *why));
                }
                Err(Stopped::Full) => {
                    meta.update(&job.id, |m| {
                        released(m);
                        m.last_error = None;
                        m.tag_before = m.health.take();
                        m.health = Some(HEALTH_STORAGE_FULL.to_string());
                        if m.paused_by.is_none() {
                            m.paused_by = m.health.clone();
                        }
                        m.queued = false;
                    });
                }
                Err(Stopped::Ending) => return,
            }
        }
        if matches!(outcome, Err(Stopped::Shut(_) | Stopped::Full)) {
            self.unsettled.lock().insert(job.id.clone());
        } else {
            self.unsettled.lock().remove(&job.id);
        }
        self.save_meta();
        match outcome {
            Ok(()) => {
                // The files are in the new folder: take their size and time again.
                if let Some(h) = self.find(job.hash) {
                    self.refresh_file_snapshot(&job.id, &h);
                }
            }
            Err(Stopped::Failed(e)) => warn!("move failed: {e}"),
            Err(_) => warn!("the move of {} waits for its folders", job.id),
        }
        // The MOVING marker is removed when the guard drops, after the outcome is saved.
    }

    /// Moves the torrent's files and points it at the new folder: pause, rename each file (copy and remove across
    /// volumes), swap, then check. A failure moves the files back. The note goes once all files are in one folder.
    /// `tick_lock` is held only around the initial pause and the swap, never across the blocking copy or rollback, so
    /// rule changes keep reaching other torrents right away.
    async fn do_move(&self, job: &MoveJob, note: &mut MoveNote, done: Vec<Moved>) -> Result<(), Stopped> {
        let earlier: HashSet<PathBuf> = done.iter().map(|d| d.file().to.clone()).collect();
        {
            let _tick = self.tick_lock.lock().await;
            // The user-visible state (paused_by, queued) stays in the metadata; only the handle is stopped.
            // A Recheck between the start of the move and this lock replaces the handle, so pause the one
            // the session holds now, not the one saved when the move started.
            match self.find(job.hash) {
                Some(h) => self.ensure_paused(&h).await,
                None if self.session.is_restore_deferred(&job.id) => {}
                None => {
                    note.end();
                    return Err(EngineError::not_found().into());
                }
            }
        }
        // A copy gets a new date. The files that are as Maglev left them are noted with it, the others keep their old note.
        let files: Vec<(u32, PathBuf)> = self
            .find(job.hash)
            .and_then(|h| h.with_metadata(|m| m.file_infos.iter().enumerate().map(|(i, f)| (i as u32, f.relative_filename.clone())).collect()).ok())
            .unwrap_or_default();
        let same = self.proven_in(&job.id, &files, &job.old_folder);
        // Files that may be the person's, or that another download needs, stay where they are, and the torrent goes on with
        // copies of its own.
        let moved = execute_moves(&job.moves, &job.progress, job.copy, note, done);
        if moved.is_ok() {
            let now: BTreeMap<u32, FileStamp> = files
                .iter()
                .filter(|(i, _)| same.contains(i))
                .filter_map(|(i, rel)| match stat_path(&note.plan.place(rel)) {
                    OnDisk::Present(now) => Some((*i, now)),
                    _ => None,
                })
                .collect();
            self.note_proven(&job.id, &now, true);
        }
        let (done, err) = match moved {
            Err(fail) => {
                warn!("move stopped: {}", fail.error);
                let (code, message) = move_error(&fail.error);
                (fail.done, EngineError::new(code, message))
            }
            Ok(done) => match self.load_at(job, &job.new_folder, Some(&note.plan.names), Some(&done), false, false).await {
                Ok(()) => {
                    // The files are at the new folder and the torrent points there. Tidy up the old one.
                    note.end();
                    if !job.copy {
                        remove_empty_dirs(&job.old_folder, &job.rels, job.own_folder);
                    }
                    return Ok(());
                }
                Err(e) => (done, e),
            },
        };
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err(Stopped::Ending);
        }
        // Another download can have come to a file while the move was cut off. That one stays, whole. Since then the names
        // are held.
        let there: Vec<PathBuf> = earlier.into_iter().collect();
        let used: HashSet<PathBuf> =
            self.used_elsewhere(&job.id, &there, &note.plan.saved).into_iter().map(|i| there[i].clone()).collect();
        let (stay, back): (Vec<Moved>, Vec<Moved>) = done.into_iter().partition(|d| used.contains(&d.file().to));
        let mut stuck = rollback(&back, note);
        if !job.copy {
            stuck.extend(stay.iter().map(|d| d.file().clone()));
        }
        let new_rels: Vec<PathBuf> = job.rels.iter().map(|rel| crate::disk_names::new_name(&note.plan.renamed, rel)).collect();
        remove_empty_dirs(&job.new_folder, &new_rels, job.own_folder);
        // Another file came to have an old name, so the moved one stayed in the new folder. The torrent would find that the
        // other one doesn't match and download over it, so from here on it only reads there.
        let taken = stuck.iter().any(|m| is_taken(&m.from));
        if stuck.is_empty() {
            note.end();
        } else if let Some(why) = shut(&job.old_folder).or_else(|| shut(&job.new_folder)) {
            return Err(Stopped::Shut(why));
        } else if !taken && lacks_room(&stuck.iter().map(|m| m.to.clone()).collect::<Vec<_>>(), &job.old_folder) {
            return Err(Stopped::Full);
        }
        if self.find(job.hash).is_none() || taken {
            if let Err(e) = self.load_at(job, &job.old_folder, None, None, job.read_only || taken, !stuck.is_empty()).await {
                warn!("could not add the torrent back after a failed move: {e}");
            }
        }
        Err(err.into())
    }

    /// Points the torrent at `folder`, loaded or not. Its saved row changes in one step and is never gone, so a stop at any
    /// moment leaves it with one of its two folders. `done`: the files a move just put there. When this fails after the
    /// torrent was taken out, it waits outside the session with its old row.
    async fn load_at(
        &self, job: &MoveJob, folder: &Path, names: Option<&crate::disk_names::Names>, done: Option<&[Moved]>, read_only: bool,
        keep_missing: bool,
    ) -> Result<(), EngineError> {
        // A check that runs can still write what it found, so it ends first.
        while self.find(job.hash).is_some_and(|h| !Session::recheck_ready(&h)) {
            if self.shutting_down.load(Ordering::SeqCst) {
                return Err(EngineError::not_initialized());
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let _tick = self.tick_lock.lock().await;
        let _admission = {
            let _meta = self.meta.lock();
            if self.admitting.lock().contains_key(&job.id) {
                return Err(EngineError::internal("This torrent is changing. Try again in a moment."));
            }
            super::add::AdmissionGuard::new(self, &job.id)
        };
        // Another run of the engine may own the session by now.
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err(EngineError::not_initialized());
        }
        if done.is_some_and(|done| turned_up(&job.moves, done)) {
            return Err(EngineError::new(ErrorCode::Internal, NAMES_TAKEN));
        }
        if let Some(h) = self.find(job.hash) {
            self.session.detach_for_recheck(&h, false, false).await.map_err(|e| {
                let (code, message) = classify_runtime_error(&format!("{e:#}"));
                EngineError::new(code, message)
            })?;
        }
        let row = self.session.deferred_id(&job.id).ok_or_else(EngineError::not_found)?;
        // The file may not say it is private, so the restriction has to come from the torrent's record.
        let (private, asks) =
            self.meta.lock().get(&job.id).map_or((false, false), |m| (m.private_discovery, !m.lost_files.is_empty()));
        let opts = AddTorrentOptions {
            preferred_id: Some(row),
            // With this a file that is too long is refused. One that is only read is never cut.
            restore_hash: (!read_only).then_some(job.hash),
            read_only_files: read_only,
            disk_names: names.cloned(),
            keep_missing_files: keep_missing || asks,
            ..Self::readd_options(&job.torrent_bytes, job.only_files.clone(), folder.to_string_lossy().into_owned(), None, private)
        };
        match self.session.add_torrent(AddTorrent::from_bytes(job.torrent_bytes.clone()), Some(opts)).await {
            Ok(AddTorrentResponse::Added(_, new)) => {
                self.apply_readd_settings(&job.id, &new);
                self.session.finish_retry(job.hash);
                Ok(())
            }
            Ok(_) => Err(EngineError::internal("Couldn't move the files. Try again.")),
            Err(e) => {
                let e = classify_add_error(&format!("{e:#}"));
                Err(match e.code {
                    ErrorCode::DiskFull | ErrorCode::Permission => e,
                    _ => EngineError::new(ErrorCode::Internal, "Couldn't move the files. Try again."),
                })
            }
        }
    }
}
