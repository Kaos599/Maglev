//! Moving a torrent's files to another folder.

use super::*;
use crate::relocate::{is_taken, turned_up, FileMove, Moved, NAMES_TAKEN};
use crate::takeover::{claim, claim_key, Claim};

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
        check_destination(&dest, &old_folder, &new_folder, own_folder)?;

        // A skipped file that is gone here has nothing in the new folder either: what has its name there is the person's.
        self.leave_gone_files(&id, &h, 0..file_count);

        // Only files that exist move. One that is ticked and gone counts for the names too: the torrent makes it again in
        // the new folder, and would take what is there for its own.
        let wanted: HashSet<&PathBuf> = files.iter().filter(|(_, ticked)| *ticked).map(|(rel, _)| rel).collect();
        let rels: Vec<PathBuf> = files.iter().map(|(rel, _)| rel.clone()).collect();
        let moves: Vec<FileMove> = plan_moves(&old_folder, &new_folder, &rels)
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
        let read_only = h.maglev_read_only();
        let copy = read_only || !self.files_to_keep(&id, &h, None, saved).is_empty();
        // A failed earlier move leaves an error on the torrent; a new attempt starts clean.
        self.meta.lock().update(&id, |m| m.last_error = None);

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
            let _guard = MoveGuard {
                engine: me.clone(),
                id: job.id.clone(),
            };
            // Let go before the torrent stops being shown as moving, so the next move finds its files free.
            let _held: Claim = held;
            me.handle.block_on(me.run_move(job));
        });
        Ok(())
    }

    /// Runs the move and records the outcome in the torrent's metadata.
    async fn run_move(&self, job: MoveJob) {
        let outcome = self.do_move(&job).await;
        {
            let mut meta = self.meta.lock();
            match &outcome {
                Ok(()) => {
                    meta.update(&job.id, |m| {
                        m.last_error = None;
                        m.max_progress_bytes = 0;
                        m.queued = m.paused_by.is_none();
                        m.sorted_into = None;
                        m.sort_fallback = false;
                    });
                }
                Err(e) => {
                    meta.update(&job.id, |m| {
                        m.last_error = Some(ErrorInfo {
                            code: e.code,
                            message: e.message.clone(),
                        });
                        m.queued = false;
                    });
                }
            }
        }
        self.save_meta();
        match outcome {
            Ok(()) => {
                // The files are in the new folder: take their size and time again.
                if let Some(h) = self.find(job.hash) {
                    self.refresh_file_snapshot(&job.id, &h);
                }
            }
            Err(e) => warn!("move failed: {e}"),
        }
        // The MOVING marker is removed when the guard drops, after the outcome is saved.
    }

    /// Moves the torrent's files and re-adds it at the new folder: pause, rename each file (copy and remove across
    /// volumes), forget and re-add, then check. A failure moves the files back. `tick_lock` is held only around
    /// the initial pause and the session delete/re-add swap — never across the blocking copy or rollback — so
    /// rule changes keep reaching other torrents right away.
    async fn do_move(&self, job: &MoveJob) -> Result<(), EngineError> {
        {
            let _tick = self.tick_lock.lock().await;
            // The user-visible state (paused_by, queued) stays in the metadata; only the handle is stopped.
            // A Recheck between the start of the move and this lock replaces the handle, so pause the one
            // the session holds now, not the one saved when the move started.
            match self.find(job.hash) {
                Some(h) => self.ensure_paused(&h).await,
                None => return Err(EngineError::not_found()),
            }
        }
        // Files that may be the person's, or that another download needs, stay where they are, and the torrent goes on with
        // copies of its own.
        let (done, listed, err) = match execute_moves(&job.moves, &job.progress, job.copy) {
            Err(fail) => {
                warn!("move stopped: {}", fail.error);
                let (code, message) = move_error(&fail.error);
                (fail.done, true, EngineError::new(code, message))
            }
            Ok(done) => match self.point_at_new_folder(job, &done).await {
                Ok(()) => {
                    // The files are at the new folder and the torrent points there. Tidy up the old one.
                    if !job.copy {
                        remove_empty_dirs(&job.old_folder, &job.rels, job.own_folder);
                    }
                    return Ok(());
                }
                Err((listed, e)) => (done, listed, e),
            },
        };
        let stuck = rollback(&done);
        remove_empty_dirs(&job.new_folder, &job.rels, job.own_folder);
        // Another file came to have an old name, so the moved one stayed in the new folder. The torrent would find that the
        // other one doesn't match and download over it, so from here on it only reads there.
        let taken = stuck.iter().any(|m| is_taken(&m.from));
        if !listed || taken {
            let _tick = self.tick_lock.lock().await;
            if listed {
                if let Err(e) = self.session.delete(TorrentIdOrHash::Hash(job.hash), false).await {
                    warn!("could not take the torrent off its old files after a failed move: {e:#}");
                }
            }
            let old = job.old_folder.to_string_lossy().into_owned();
            if let Err(back) = self
                .readd_at(&job.id, job.torrent_bytes.clone(), job.only_files.clone(), old, None, job.read_only || taken)
                .await
            {
                warn!("could not add the torrent back after a failed move: {back}");
            }
        }
        Err(err)
    }

    /// Same path as Recheck: forget the torrent, then add it back at the new folder. An error says whether the torrent is
    /// still in the session, at its old folder.
    async fn point_at_new_folder(&self, job: &MoveJob, done: &[Moved]) -> Result<(), (bool, EngineError)> {
        let _tick = self.tick_lock.lock().await;
        if turned_up(&job.moves, done) {
            return Err((true, EngineError::new(ErrorCode::Internal, NAMES_TAKEN)));
        }
        if let Err(e) = self.session.delete(TorrentIdOrHash::Hash(job.hash), false).await {
            let (code, message) = classify_runtime_error(&format!("{e:#}"));
            return Err((true, EngineError::new(code, message)));
        }
        let new = job.new_folder.to_string_lossy().into_owned();
        self.readd_at(&job.id, job.torrent_bytes.clone(), job.only_files.clone(), new, None, false).await.map_err(|e| {
            let e = match e.code {
                ErrorCode::DiskFull | ErrorCode::Permission => e,
                _ => EngineError::new(ErrorCode::Internal, "Couldn't move the files. Try again."),
            };
            (false, e)
        })
    }
}
