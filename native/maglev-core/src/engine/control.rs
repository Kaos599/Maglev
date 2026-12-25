//! Pause, resume, recheck, delete, the included files and their priorities.

use super::*;
use super::health::LetGo;
pub use crate::http_dl::rules::Admitted;
use crate::http_dl::driver::Writer;

/// The answer to a tap on a torrent whose files are being looked at after its folder was closed.
pub(super) fn being_read() -> EngineError {
    EngineError::new(ErrorCode::InvalidState, "Wait until the torrent has been checked.")
}

pub(super) fn longer_saved_file_error() -> EngineError {
    EngineError::new(
        ErrorCode::Permission,
        "A file in this torrent's folder is bigger than the torrent's file of the same name. Maglev left it alone.",
    )
}

fn delete_needs_access(some_gone: bool) -> EngineError {
    EngineError::new(ErrorCode::AllFilesAccessOff, if some_gone {
        "Maglev deleted some of these files, but needs access to your files to delete the rest. Allow it, then try again."
    } else {
        "Maglev needs access to your files to delete these. Allow it, then try again."
    })
}

/// Android can refuse to delete too while it keeps a folder closed. Tried while the torrent is still in the list, because
/// one that is gone from it could not be asked to delete its files again. An open folder is left to the removal itself.
/// `only`: the files to delete, all of them without it.
fn delete_from_closed_folder(h: &Handle20, only: Option<&HashSet<usize>>) -> Result<(), EngineError> {
    let folder = h.output_folder().to_path_buf();
    if h.maglev_read_only() || !crate::folder_access::must_wait(&folder) {
        return Ok(());
    }
    let files: Vec<PathBuf> = h
        .with_metadata(|m| {
            m.file_infos
                .iter()
                .enumerate()
                .filter(|(i, f)| !f.attrs.padding && only.is_none_or(|o| o.contains(i)))
                .map(|(_, f)| folder.join(&f.relative_filename))
                .collect()
        })
        .unwrap_or_default();
    delete_until_refused(files)
}

/// Files go one by one, so some can be gone when Android refuses one. The answer says which it is.
pub(super) fn delete_until_refused(files: Vec<PathBuf>) -> Result<(), EngineError> {
    let mut some_gone = false;
    for file in files {
        match std::fs::remove_file(&file) {
            Ok(()) => some_gone = true,
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => return Err(delete_needs_access(some_gone)),
            Err(_) => {}
        }
    }
    Ok(())
}

fn membership_busy() -> EngineError {
    EngineError::new(ErrorCode::Unsupported, "This torrent is changing. Try again in a moment.")
}

impl MaglevEngine {
    // ---- user actions ---------------------------------------------------------------------------

    /// Shared by an explicit pause and an add that missed Pause all while hidden.
    pub(super) fn mark_user_paused(m: &mut TorrentMeta) {
        // A torrent held for the user's folder choice is already stopped, and its tag is what
        // lets Pick a folder start it. Marking it user-paused would leave it stopped after that.
        let held = m.health.as_deref() == Some(HEALTH_FILES_FOREIGN) && m.pending.is_some();
        if !held {
            m.paused_by = Some(PAUSED_BY_USER.to_string());
        }
        m.queued = false;
        // A pause by the user ends "Resume anyway".
        m.allowed_anyway = false;
        m.allowed_anyway_seeding = false;
        m.user_gen = m.user_gen.wrapping_add(1);
    }

    pub fn pause(&self, id: &str) -> Result<(), EngineError> {
        self.run(OP_TIMEOUT, self.pause_async(id))?
    }

    pub(super) async fn pause_async(&self, id: &str) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        // A detached Recheck still has a metadata row where Pause all can
        // record the user's decision for the replacement (or its next retry).
        // So does one that waits outside the session for its folder.
        if self.meta.lock().get(&id).is_some_and(waits_for_storage) {
            self.reject_if_in_a_move(&id)?;
        } else {
            self.reject_moving_or_deferred(&id, true)?;
        }
        let h = self.find(hash);
        {
            let mut meta = self.meta.lock();
            if let Some(hh) = &h {
                if !meta.contains(&id) {
                    meta.insert(&id, default_meta(hh, now_secs()));
                }
            }
            let found = meta.update(&id, Self::mark_user_paused).is_some();
            if !found {
                return Err(EngineError::not_found());
            }
        }
        self.save_meta();
        if let Some(h) = h {
            // A scheduler start that won admission can still unpause the handle. Wait for
            // that handoff before checking physical state. The tap itself only advances an atomic.
            let _resume = self.scheduler_resume_lock.lock().await;
            self.pause_running_handle(&h).await?;
        }
        Ok(())
    }

    pub fn resume(self: &Arc<Self>, id: &str) -> Result<Admitted, EngineError> {
        self.resume_with(id, false)
    }

    /// "Resume anyway": resume, and exempt the torrent from the rule tags until it finishes,
    /// is removed or the user pauses it.
    pub fn resume_anyway(self: &Arc<Self>, id: &str) -> Result<Admitted, EngineError> {
        self.resume_with(id, true)
    }

    // Serialize deferred actions with each other and runtime shutdown. The peer lookup
    // has its own deadline. Dropping a future halfway through persistence is unsafe.
    pub(super) fn retry_saved(&self, id: &str, hash: Id20, replacement: Option<Bytes>) -> Result<(), EngineError> {
        self.retry_saved_with_ticket(id, hash, replacement, None)
    }

    /// `retry_saved` that, with `keep_missing`, makes no file again that is gone, and that says what the folder refused.
    pub(super) fn retry_saved_keeping(&self, id: &str, hash: Id20, keep_missing: bool) -> Result<(), EngineError> {
        self.load_saved(id, hash, None, None, Some(keep_missing))
    }

    pub(super) fn retry_saved_with_ticket(
        &self, id: &str, hash: Id20, replacement: Option<Bytes>, ticket: Option<&str>,
    ) -> Result<(), EngineError> {
        self.load_saved(id, hash, replacement, ticket, None)
    }

    fn load_saved(
        &self, id: &str, hash: Id20, replacement: Option<Bytes>, ticket: Option<&str>, keep_missing: Option<bool>,
    ) -> Result<(), EngineError> {
        let runtime = self.runtime.try_lock().ok_or_else(|| EngineError::internal("Try again in a moment."))?;
        if self.shutting_down.load(Ordering::SeqCst) || runtime.is_none() {
            return Err(EngineError::not_initialized());
        }
        if self.session.deferred_is_recheck(id) == Some(true) && self.admitting.lock().contains_key(id) {
            return Err(membership_busy());
        }
        let mut new_meta = false;
        {
            let mut meta = self.meta.lock();
            if self.shutting_down.load(Ordering::SeqCst) {
                return Err(EngineError::not_initialized());
            }
            if meta.get(id).is_some_and(|row| row.host_ticket.is_some()) {
                return Err(membership_busy());
            }
            if let Some(ticket) = ticket {
                new_meta = !meta.contains(id);
                if new_meta {
                    meta.insert(id, TorrentMeta { added_at: now_secs(), timing: Timing::new(), ..Default::default() });
                }
                meta.update(id, |row| row.host_ticket = Some(ticket.to_owned()));
                if let Err(e) = meta.save() {
                    warn!("could not save Restore ticket: {e}");
                    if new_meta {
                        meta.remove(id);
                    } else {
                        meta.update(id, |row| row.host_ticket = None);
                    }
                    return Err(EngineError::internal("Maglev couldn't save this torrent. Try again."));
                }
            }
        }
        let saved_pause = self.handle.block_on(self.session.retry_restore(hash, replacement, keep_missing == Some(true))).map_err(|err| {
            if ticket.is_some() {
                let mut meta = self.meta.lock();
                // The original deferred row still owns the saved torrent.
                meta.update(id, |row| row.host_ticket = None);
                if new_meta && meta.get(id).is_some_and(|row| row.user_gen == 0) {
                    meta.remove(id);
                }
                drop(meta);
                self.save_meta();
            }
            if err.downcast_ref::<std::io::Error>().is_some_and(|e| e.kind() == std::io::ErrorKind::FileTooLarge) {
                return longer_saved_file_error();
            }
            // The torrent's own record is there, so it was the folder that said no: read-only, full, or not ready yet.
            let refused = err.chain().any(|e| e.downcast_ref::<std::io::Error>().is_some());
            if keep_missing.is_some() && refused && saved_torrent_reads(&self.session_dir, id) {
                let (code, message) = classify_runtime_error(&format!("{err:#}"));
                return if matches!(code, ErrorCode::DiskFull | ErrorCode::Permission) {
                    EngineError::new(code, message)
                } else {
                    folder_error()
                };
            }
            EngineError::new(ErrorCode::MetadataTimeout, "Couldn’t load this torrent. Retry or open its .torrent file.")
        })?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        self.apply_saved_order(id, &h);
        self.apply_saved_limits(id, &h);
        self.apply_saved_trackers(id, &h);
        // A previously active row can be scheduled as soon as deferred ownership
        // ends, even when the caller only supplied metadata and never taps Resume.
        let has_selected_files = !nothing_selected(&h);
        let private = h.maglev_private().unwrap_or(true);
        let admission = self.downloads.admission();
        let can_start = {
            let mut meta = self.meta.lock();
            if !meta.contains(id) {
                let mut restored = default_meta(&h, now_secs());
                restored.paused_by = saved_pause.then(|| PAUSED_BY_USER.to_string());
                meta.insert(id, restored);
            }
            meta.update(id, |m| {
                m.pending = None;
                m.resolving_since_ms = None;
                // It has loaded, so a file that stopped the last try is no longer in the way.
                m.last_error = m.last_error.take().filter(|e| e.code != ErrorCode::Permission);
                // A record made for this Restore doesn't know yet. A later recheck or move reads the answer from it.
                m.private_discovery = m.private_discovery || private;
                if new_meta && saved_pause {
                    m.paused_by = Some(PAUSED_BY_USER.to_string());
                }
                // The handle starts physically paused. Publish its pending start as queued so Pause all
                // can stop it after handoff and before the first scheduler pass.
                m.queued = has_selected_files && m.paused_by.is_none() && m.health.is_none() && m.last_error.is_none();
                needs_install_admission(m)
            }).unwrap_or(false)
        };
        if can_start && self.torrent_resume_room(id, &h).held {
            self.meta.lock().update(id, hold_for_room);
        }
        self.session.finish_retry(hash);
        drop(admission);
        self.save_meta();
        Ok(())
    }

    fn resume_with(self: &Arc<Self>, id: &str, allow: bool) -> Result<Admitted, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.wait_for_reading(&id, hash);
        let reads = |m: &TorrentMeta| self.find(hash).is_some_and(|h| self.reads_anew_soon(&id, &h, m));
        let waits = self.meta.lock().get(&id).filter(|&m| waits_for_storage(m) || reads(m)).map(|m| m.user_gen);
        if let Some(tapped) = waits {
            let went = self.let_go(&id, hash)?;
            // That can take seconds. A Pause tapped meanwhile is the later word.
            if self.meta.lock().get(&id).is_some_and(|m| m.user_gen != tapped && m.paused_by.as_deref() == Some(PAUSED_BY_USER)) {
                return Ok(Admitted::GO);
            }
            // You asked for it, so it goes on by itself: once the folder opens, or once its files have been read.
            let reading = self.meta.lock().update(&id, |m| {
                // A question about its files is answered first, so a tap on Resume is refused below like any other.
                let reading = m.check_first && m.health.is_none();
                if m.paused_by.as_deref() == Some(PAUSED_BY_USER) && (waits_for_storage(m) || reading) {
                    m.paused_by = Some(HEALTH_STORAGE_UNAVAILABLE.to_string());
                    m.user_gen = m.user_gen.wrapping_add(1);
                }
                if allow && reading {
                    m.allowed_anyway = true;
                }
                reading
            }).unwrap_or(false);
            self.save_meta();
            match went {
                LetGo::Waits(why) => return Err(shut_error(why)),
                LetGo::NotYet => return Err(being_read()),
                LetGo::Goes if reading => {
                    let _ = self.run(OP_TIMEOUT, self.tick_soon());
                    return Ok(Admitted::GO);
                }
                LetGo::Goes => {}
            }
        } else if self.session.is_restore_deferred(&id) {
            self.reject_if_unfinished(&id)?;
            self.retry_outside(&id, hash)?;
        }
        self.reject_if_moving(&id)?;
        // Recheck replaces the handle under the tick lock. Wait for the current
        // handle before checking space, and keep the lock through an error restart
        // so the planner cannot put the old disk error back between those steps.
        let resume_lock = self.run(OP_TIMEOUT, self.tick_lock.lock())?;
        self.reject_if_moving(&id)?;
        if self.meta.lock().get(&id).is_some_and(|row| row.host_ticket.is_some()) {
            return Err(membership_busy());
        }
        let h = self.find(hash);
        // A health tag keeps a torrent stopped. Resume does not override it, except a
        // full disk: it goes below once the room check passes, and a new write error puts the tag back.
        let health = self.meta.lock().get(&id).and_then(|m| m.health.clone());
        match health.as_deref() {
            None => {}
            Some(HEALTH_STORAGE_FULL) => {}
            Some(HEALTH_FILES_MISSING) => {
                return Err(EngineError::new(
                    ErrorCode::FilesMissing,
                    "Some files are missing. Choose what to do with them first.",
                ))
            }
            Some(HEALTH_FILES_CHANGED) => {
                return Err(EngineError::new(
                    ErrorCode::Unsupported,
                    "Files were changed after downloading. Recheck them first.",
                ))
            }
            Some(HEALTH_FILES_FOREIGN) => {
                return Err(EngineError::new(
                    ErrorCode::Unsupported,
                    "Files from an earlier install are in this folder. Choose a folder first.",
                ))
            }
            Some(HEALTH_FILES_MISMATCH) => {
                return Err(EngineError::new(
                    ErrorCode::Unsupported,
                    "Some files here are different. Choose what to do with them first.",
                ))
            }
            // It closed since it was asked about above.
            Some(HEALTH_STORAGE_UNAVAILABLE) => {
                let access = self.meta.lock().get(&id).is_some_and(waits_for_access);
                return Err(shut_error(if access { Shut::Access } else { Shut::Card }));
            }
            Some(_) => {
                return Err(EngineError::new(
                    ErrorCode::Unsupported,
                    "No one is sharing this yet. Tap Keep trying.",
                ))
            }
        }
        if let Some(hh) = &h {
            let gone = self.missing_files_now(&id, hh);
            if !gone.is_empty() {
                // Needs your choice: stopped, nothing made again, until the user picks what to do.
                self.meta.lock().update(&id, |m| {
                    m.health = Some(HEALTH_FILES_MISSING.to_string());
                    grow_missing(m, &gone);
                    m.queued = false;
                });
                self.save_meta();
                return Err(EngineError::new(
                    ErrorCode::FilesMissing,
                    "Some downloaded files are missing. Recheck to download them again.",
                ));
            }
        }
        // Read before the metadata lock: the two locks are never held one inside the other.
        let sched = self.config.lock().scheduler();
        let stop_globally = sched.stop_when_done;
        // Resume admission: what the torrent still has to write, with what the other transfers on its volume will write on
        // their own, must leave the storage guard's reserve free. The check and the meta change it allows are one step
        // under the admission lock, so another resume or the free-space poll can't pass against the same reading.
        let admission = self.downloads.admission();
        let room = match &h {
            Some(hh) => self.torrent_resume_room(&id, hh),
            // A failed re-add gives us no way to measure the remaining bytes.
            // Keep the refusal intact, including on Resume anyway.
            None if self.meta.lock().get(&id).is_some_and(|m| m.health.as_deref() == Some(HEALTH_STORAGE_FULL)) => {
                return Ok(Admitted { held: true, for_others: false });
            }
            // A pending magnet can be queued before its metadata arrives.
            None => Admitted::GO,
        };
        {
            let mut meta = self.meta.lock();
            if let Some(hh) = &h {
                if !meta.contains(&id) {
                    meta.insert(&id, default_meta(hh, now_secs()));
                }
            }
            let stats = h.as_ref().map(|hh| hh.stats());
            let finished_now = match (&h, &stats) {
                (Some(hh), Some(s)) => real_finished(hh, s),
                _ => false,
            };
            let found = meta
                .update(&id, |m| {
                    m.last_error = None;
                    m.user_gen = m.user_gen.wrapping_add(1);
                    // "Stop when done" on a finished torrent: Resume has nothing left to download, and sharing is
                    // what the user turned off. It stays the finished stop (COMPLETED), and nothing is waived, so
                    // turning the switch off later still lets a Resume share.
                    if finished_now && stops_when_done(m.stop_when_done, stop_globally) {
                        m.paused_by = Some(PAUSED_BY_SEED_LIMIT.to_string());
                        m.queued = false;
                        return;
                    }
                    if allow {
                        m.allowed_anyway = true;
                        m.allowed_anyway_seeding = finished_now;
                    }
                    if room.held {
                        hold_for_room(m);
                        return;
                    }
                    if m.health.as_deref() == Some(HEALTH_STORAGE_FULL) {
                        m.health = None;
                    }
                    // The waiver is for sharing past a limit; a torrent with something left to download has not
                    // reached one, so its limits stay in force for when it finishes. The same `seed_limit` tag is
                    // also "Stop when done", which stops a torrent at its finish whatever it has shared, and the code
                    // cannot tell the two stops apart: the waiver applies only if the ratio or time limit in
                    // Settings is reached at the moment of Resume.
                    if m.paused_by.as_deref() == Some(PAUSED_BY_SEED_LIMIT) && finished_now {
                        let (progress, up_now) = stats.as_ref().map(|s| (s.progress_bytes, s.uploaded_bytes)).unwrap_or((0, 0));
                        let (uploaded, _, _) = uploaded_total(m.uploaded_base, m.last_uploaded_seen, up_now);
                        let ratio = if progress == 0 { 0.0 } else { uploaded as f64 / progress as f64 };
                        if ratio_or_time_limit_reached(ratio, (m.seeding_ms / 1000) as i64, &sched) {
                            m.limits_waived = true;
                        }
                    }
                    m.paused_by = None;
                    // A magnet still waiting for its info gets its ten minutes again, here and not below: a tick in
                    // between would find the old clock run out.
                    if m.pending.is_some() {
                        m.resolving_since_ms = Some(now_ms());
                    }
                    // Released into the queue; the planner decides whether it starts now.
                    m.queued = true;
                })
                .is_some();
            if !found {
                return Err(EngineError::not_found());
            }
        }
        drop(admission);
        self.save_meta();
        if room.held {
            // Held, not started: no restart, nothing written. Kotlin's free-space poll clears the tag once the room is
            // back (StorageHealth.hasRoom, the same rule) and the planner starts it then.
            drop(resume_lock);
            if let Some(hh) = &h {
                self.run(OP_TIMEOUT, self.ensure_paused(hh))?;
            }
            let _ = self.run(OP_TIMEOUT, self.tick_soon());
            return Ok(room);
        }
        if let Some(h) = h {
            self.run(OP_TIMEOUT, async {
                // A torrent in librqbit's error state needs a restart before the planner can see it as paused.
                let stats = h.stats();
                if rq_state(&stats) == RqState::Error {
                    // The restart gives every file the torrent's length, and a longer one would lose its end.
                    if longer_file_in(h.output_folder(), &super::health::included_files(&h)) {
                        return Err(longer_saved_file_error());
                    }
                    if let Err(e) = self.start_after_error(&id, &h).await {
                        let (code, message) = classify_runtime_error(&e);
                        return Err(EngineError::new(code, message));
                    }
                    self.repause_if_held(&id, &h).await;
                }
                Ok(())
            })??;
            // tick_soon takes the tick lock itself.
            drop(resume_lock);
            self.run(OP_TIMEOUT, self.tick_soon())?;
        } else {
            // A magnet whose lookup stopped while the user had it paused, or failed, starts it now. One that still runs
            // goes on.
            self.restart_lookup(&id);
            self.save_meta();
        }
        Ok(Admitted::GO)
    }

    /// Resume admission for a torrent (`rules::resume_room`): the bytes its included files still need, plus what the
    /// transfers writing on its volume now or next still need (`torrent_writer_rows`, `Downloads::writer_rows`), must
    /// leave the storage guard's reserve free on its folder's volume and cover the full staged selection on the target.
    /// Use the release level while the guard holds `storage_full`. Skipped only when the meta
    /// has no `paused_by` and no Storage full hold: nobody stopped that torrent, so the planner starts it whatever this
    /// resume does. Not on librqbit's state: a torrent the tick is pausing for a rule still runs for a moment, and its
    /// resume must be checked like any other. A finished torrent writes nothing. The caller holds the admission lock.
    pub(super) fn torrent_resume_room(&self, id: &str, h: &Handle20) -> Admitted {
        let stopped = self
            .meta
            .lock()
            .get(id)
            .map(|m| m.paused_by.is_some() || m.health.as_deref() == Some(HEALTH_STORAGE_FULL))
            .unwrap_or(false);
        // A deferred handle is stopped even when its saved row was active.
        if !stopped && !self.session.is_restore_deferred(id) {
            return Admitted::GO;
        }
        self.torrent_write_room(id, h)
    }

    /// Check the current handle even when the previous one was already allowed to run.
    /// The caller holds admission until the decision is applied.
    fn torrent_write_room(&self, id: &str, h: &Handle20) -> Admitted {
        let stats = h.stats();
        if real_finished(h, &stats) {
            return Admitted::GO;
        }
        let (total, progress) = torrent_selection(h, &stats);
        self.selection_room(id, h.output_folder(), total, progress)
    }

    /// Caller holds admission. A live change must count the proposed selection, even on a finished seed.
    fn selection_room(&self, id: &str, folder: &Path, total: u64, progress: u64) -> Admitted {
        let reopened = self.downloads.reopened_target(id, folder);
        let others = self.downloads.bound_debt(folder,
            self.torrent_writer_rows(Some(id)).iter().chain(self.downloads.writer_rows(None).iter()), reopened.as_ref());
        let guard = self.blocked.lock().iter().any(|t| t == crate::scheduler::TAG_STORAGE_FULL);
        self.downloads.resume_bound(folder, Some(total), progress, others, guard, reopened.as_ref())
    }

    /// The torrents that will write soon, with both storage debts, leaving out `exclude`: the unfinished
    /// ones in a download slot or next in line for one, in the planner's order (`added_at`, then id) and up to
    /// `max_active_downloads` (`scheduler::download_slots`). A torrent is in that line when nobody stopped it (running
    /// or queued), the storage guard paused it (`paused_by` storage_full with no health tag): the guard lets it go
    /// at the same free space a resume is checked against, and the planner then starts it without a check, or the
    /// engine's startup hold paused it. Startup restores previous writers after checking staged targets. Left out:
    /// one you paused, one a health tag holds (Storage full from a resume or a full disk, missing or changed files,
    /// no peers after the stall clock gave up), one in an error, and one held by another rule (Wi-Fi only, a schedule,
    /// battery): those write nothing until a resume, a check or a rule that may never clear lets them, and counting
    /// them would hold every resume on the volume back for as long as they wait. Also left out, as the tick leaves
    /// them out of the plan: one whose files are moving, one whose check of files already on disk hasn't ended (a
    /// non-empty `gate`) and one with no file ticked. Taking a slot here for one of those would push a real writer
    /// past `max_active_downloads` and out of the count. One that starts later on its own is the storage guard's to
    /// catch. Pending staged copies also need a completion check outside the slots.
    pub(crate) fn torrent_writer_rows(&self, exclude: Option<&str>) -> Vec<Writer> {
        let max = self.config.lock().scheduler().max_active_downloads;
        let handles = self.handles();
        let moving: HashSet<String> = self.moves.lock().keys().cloned().collect();
        // A completed copy is independent of scheduler slots and pause tags. Gather it
        // before filtering the line, without holding the metadata lock while reading stats.
        let mut pending = Vec::new();
        let mut finished = HashSet::new();
        for h in &handles {
            let id = h.info_hash().as_string();
            if Some(id.as_str()) == exclude {
                continue;
            }
            let folder = h.output_folder();
            let Some(drive) = self.downloads.pending_copy_drive(&id, folder, None) else { continue };
            let stats = h.stats();
            if real_finished(h, &stats) {
                let (total, _) = torrent_selection(h, &stats);
                pending.push(Writer { folder: folder.to_path_buf(), remaining: 0, total, pending_drive: Some(drive) });
                finished.insert(id);
            }
        }
        let mut line: Vec<(i64, String, Handle20)> = {
            let meta = self.meta.lock();
            handles
                .into_iter()
                .filter_map(|h| {
                    let id = h.info_hash().as_string();
                    if Some(id.as_str()) == exclude || finished.contains(&id) {
                        return None;
                    }
                    let planned = !moving.contains(&id) && !nothing_selected(&h);
                    let added_at = writer_line_key(meta.get(&id), planned)?;
                    Some((added_at, id, h))
                })
                .collect()
        };
        line.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
        pending.extend(crate::scheduler::download_slots(line, max, |(_, id, h)| {
            let stats = h.stats();
            if real_finished(h, &stats) || rq_state(&stats) == RqState::Error {
                None
            } else {
                let (total, progress) = torrent_selection(h, &stats);
                let pending_drive = self.downloads.reopened_target(id, h.output_folder()).map(|t| t.0);
                Some(Writer { pending_drive, folder: h.output_folder().to_path_buf(), remaining: total.saturating_sub(progress), total })
            }
        }));
        pending
    }

    /// Adds a torrent back (paused, reusing the files on disk) after a forget, and gives the new handle
    /// the saved download order and speed limits after Move. The caller holds the tick lock.
    #[cfg(test)]
    pub(super) async fn readd_at(
        &self,
        id: &str,
        bytes: Bytes,
        only_files: Option<Vec<usize>>,
        folder: String,
        recheck_key: Option<String>,
        read_only_files: bool,
    ) -> Result<(), EngineError> {
        // The file may not say it is private, so the restriction has to come from the torrent's record.
        let private = self.meta.lock().get(id).is_some_and(|m| m.private_discovery);
        let opts = AddTorrentOptions {
            read_only_files,
            ..Self::readd_options(&bytes, only_files, folder, recheck_key, private)
        };
        match self.session.add_torrent(AddTorrent::from_bytes(bytes), Some(opts)).await {
            Ok(AddTorrentResponse::Added(_, new_handle)) => {
                self.apply_readd_settings(id, &new_handle);
                Ok(())
            }
            Ok(_) => Ok(()),
            Err(e) => Err(classify_add_error(&format!("{e:#}"))),
        }
    }

    pub(super) fn readd_options(
        bytes: &[u8], only_files: Option<Vec<usize>>, folder: String, recheck_key: Option<String>,
        private_discovery: bool,
    ) -> AddTorrentOptions {
        AddTorrentOptions {
            private_discovery,
            maglev_recheck_key: recheck_key,
            paused: true,
            overwrite: true,
            only_files,
            output_folder: Some(folder),
            // The file's own `url-list`, filtered like at the first add instead of merged back in as it is.
            web_seeds: Some(super::add::web_seeds_for(&[], bytes)),
            replace_web_seeds: true,
            ..Default::default()
        }
    }

    pub(super) fn apply_readd_settings(&self, id: &str, h: &Handle20) {
        self.apply_saved_order(id, h);
        self.apply_saved_limits(id, h);
        self.apply_no_seed(id, h);
        self.apply_saved_trackers(id, h);
    }

    /// User actions are refused while a torrent's files are moving.
    ///
    /// A move holds the tick lock only to pause the torrent and to swap it to the new folder; the copy in
    /// between runs without it. So a caller that takes the tick lock and then touches a torrent's handle must
    /// call this again after the lock is taken: a check made before the wait can be stale by then, and an
    /// unpause or re-add during the copy would start the torrent writing to files that are being moved.
    pub(super) fn reject_if_moving(&self, id: &str) -> Result<(), EngineError> {
        self.reject_moving_or_deferred(id, false)
    }

    /// `reject_if_moving` for a torrent that may wait outside the session.
    pub(super) fn reject_if_in_a_move(&self, id: &str) -> Result<(), EngineError> {
        if self.moves.lock().contains_key(id) {
            return Err(EngineError::new(
                ErrorCode::Unsupported,
                "This torrent is moving. Wait for the move to finish.",
            ));
        }
        Ok(())
    }

    fn reject_moving_or_deferred(&self, id: &str, allow_recheck: bool) -> Result<(), EngineError> {
        if self.session.deferred_is_recheck(id).is_some_and(|recheck| !(allow_recheck && recheck)) {
            return Err(EngineError::new(
                ErrorCode::MetadataTimeout,
                "Retry this torrent or remove it and keep the files.",
            ));
        }
        self.reject_if_in_a_move(id)
    }

    /// A governance pass for callers that just changed something.
    pub(super) async fn tick_soon(&self) {
        self.tick().await;
    }

    /// `nativeRecheck`. `user` is true for the Recheck the user tapped, false for Kotlin's own check after it read
    /// a folder's files into staging: only the user's answers missing files and lets a held torrent go.
    pub fn recheck(self: &Arc<Self>, id: &str, user: bool) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        if self.meta.lock().get(&id).is_some_and(waits_for_storage) {
            // In a closed folder every file looks gone. An open one is let go, with its own question or its own check.
            let loaded = !self.session.is_restore_deferred(&id);
            match self.let_go(&id, hash)? {
                LetGo::Waits(why) => return Err(shut_error(why)),
                LetGo::NotYet => return Err(being_read()),
                LetGo::Goes => {}
            }
            let done = self.meta.lock().get(&id)
                .is_some_and(|m| m.health.is_some() || m.pending.is_some() || m.last_error.is_some() || (loaded && m.check_first));
            if done {
                return Ok(());
            }
        } else if user && self.session.is_restore_deferred(&id) {
            self.reject_if_unfinished(&id)?;
            self.retry_outside(&id, hash)?;
        }
        self.reject_if_moving(&id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        self.run(DELETE_TIMEOUT, self.recheck_async(&id, hash, &h, None, None, user))??;
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        Ok(())
    }

    /// Replace the handle (paused, reusing the files on disk), so librqbit checks every
    /// piece again. `folder` re-points the torrent at another output folder (the "Pick folder" fix);
    /// `None` keeps the current one. The file snapshot is dropped: a new one is taken when
    /// the torrent finishes again. `asked` is true only for a Recheck the user tapped: on a torrent that
    /// `files_missing` holds, the tag and the pause it left go as it is added back (`start_missing_recheck`), so the
    /// missing files download as the Recheck row promises. A pause by the user stays.
    pub(super) async fn recheck_async(
        &self,
        id: &str,
        hash: Id20,
        h: &Handle20,
        folder: Option<String>,
        only_files_override: Option<Vec<usize>>,
        asked: bool,
    ) -> Result<(), EngineError> {
        self.reject_if_moving(id)?;
        // Its first copy is still there. A check that finds the saved copy changed would download over it.
        // Another folder would leave that copy with nobody.
        if super::move_on::has_note(&self.session_dir, id) || self.is_unfinished(id) {
            return Err(membership_busy());
        }
        let bytes = h
            .with_metadata(|m| m.torrent_bytes.clone())
            .map_err(|_| EngineError::internal("This torrent has no info to check yet"))?;
        let only_files = only_files_override.or_else(|| h.only_files());
        let picked = folder.is_some();
        let elsewhere = folder.as_deref().is_some_and(|f| Path::new(f) != h.output_folder());
        let read_only_files = h.maglev_read_only() && !elsewhere;
        let folder = folder.unwrap_or_else(|| h.output_folder().to_string_lossy().into_owned());
        // The add below sets every included file to the torrent's length before checking a piece, so a longer
        // file of the same name would lose its end. Refused before the torrent is forgotten, so it stays as it was.
        let indexed: Vec<(u32, String, u64)> = h
            .with_metadata(|md| {
                md.file_infos
                    .iter()
                    .enumerate()
                    .filter(|(i, fi)| !fi.attrs.padding && only_files.as_ref().is_none_or(|o| o.contains(i)))
                    .map(|(i, fi)| (i as u32, fi.relative_filename.to_string_lossy().into_owned(), fi.len))
                    .collect()
            })
            .unwrap_or_default();
        // One that was whole here and is longer now was changed by the person. It is left alone and asked about.
        let grown = if picked {
            Vec::new()
        } else {
            let at: Vec<(u32, PathBuf, u64)> = indexed.iter().map(|(i, rel, len)| (*i, Path::new(&folder).join(rel), *len)).collect();
            self.longer_and_proven(id, &at)
        };
        // The add makes these anew, so what they looked like says nothing any more.
        let gone: Vec<u32> = indexed.iter().filter(|f| stat_path(&Path::new(&folder).join(&f.1)) == OnDisk::Absent).map(|f| f.0).collect();
        let included: Vec<(String, u64)> = indexed.into_iter().filter(|f| !grown.contains(&f.0)).map(|f| (f.1, f.2)).collect();
        if longer_file_in(Path::new(&folder), &included) {
            return Err(if picked {
                longer_folder_error()
            } else {
                longer_saved_file_error()
            });
        }
        // The record of these goes with the check below. Missing files that were asked about are answered by it.
        let had = if picked { Vec::new() } else { files_with_data(&self.session_dir, id, h.output_folder()) };
        self.meta.lock().update(id, |m| super::gate::remember_had(m, had));
        self.save_meta();
        let wanted: HashSet<usize> = match &only_files {
            Some(only) => only.iter().copied().collect(),
            None => (0..h.with_metadata(|m| m.file_infos.len()).unwrap_or(0)).collect(),
        };
        let wanted: HashSet<usize> = wanted.into_iter().filter(|i| !grown.contains(&(*i as u32))).collect();
        // Let any old checksum writer finish before invalidating its fast resume data.
        while !Session::recheck_ready(h) {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let (replacement, provisional) = {
            // Keep governance away until the saved replacement is admitted.
            let _tick = self.tick_lock.lock().await;
            self.reject_if_moving(id)?;
            let (_recheck, recheck_key) = {
                // Remove takes the metadata lock before reserving the hash.
                // Keep the row ours even when the session briefly has no handle.
                let mut meta = self.meta.lock();
                if self.admitting.lock().contains_key(id) {
                    return Err(membership_busy());
                }
                if !self.owns_handle(h) {
                    return Err(EngineError::not_found());
                }
                if !meta.contains(id) {
                    meta.insert(id, default_meta(h, now_secs()));
                }
                // The verified callback keeps this generation after the old handle is gone.
                let recheck_key = meta.news.recheck_key(id);
                (super::add::AdmissionGuard::new(self, id), recheck_key)
            };
            let all_skipped = only_files.as_ref().is_some_and(Vec::is_empty);
            self.session
                .detach_for_recheck(h, asked, all_skipped)
                .await
                .map_err(|e| {
                    let (code, message) = classify_runtime_error(&format!("{e:#}"));
                    EngineError::new(code, message)
                })?;
            #[cfg(test)]
            super::tests::pause_recheck_after_detach().await;
            // Files ticked just now that are there: checked with the rest, and asked about when they match nothing.
            let other = if elsewhere {
                Some(self.look_elsewhere(id, h, Path::new(&folder), &wanted)?)
            } else {
                self.take_files(id, h, &wanted)?;
                if !grown.is_empty() {
                    h.maglev_leave_files(&grown.iter().map(|i| *i as usize).collect())
                        .map_err(|_| EngineError::internal("Couldn't check this torrent right now. Try again in a moment."))?;
                }
                None
            };
            let at = PathBuf::from(&folder);
            let stay = crate::folder_access::stay_of(&at);
            // The file may not say it is private, so the restriction has to come from the torrent's record.
            let private = self.meta.lock().get(id).is_some_and(|m| m.private_discovery);
            let opts = AddTorrentOptions {
                preferred_id: Some(h.id()),
                restore_hash: Some(hash),
                read_only_files,
                disk_names: elsewhere.then(|| crate::disk_names::saved_or_planned(&self.session_dir, id, &at, &bytes)),
                ..Self::readd_options(&bytes, only_files, folder, recheck_key, private)
            };
            let added = self.session.add_torrent(AddTorrent::from_bytes(bytes), Some(opts)).await
                .inspect_err(|_| {
                    // It stays with its old folder, and with what was known there.
                    if let Some(other) = &other {
                        self.stay_here(id, h, other);
                    }
                    // The folder closed in the middle: it waits like any other and is loaded once the folder is open.
                    if let Some(why) = shut(&at) {
                        self.meta.lock().update(id, |m| hold_for_storage(m, why));
                        self.save_meta();
                    }
                })
                .map_err(|e| {
                    if e.downcast_ref::<std::io::Error>().is_some_and(|e| e.kind() == std::io::ErrorKind::FileTooLarge) {
                        return if picked { longer_folder_error() } else { longer_saved_file_error() };
                    }
                    classify_add_error(&format!("{e:#}"))
                })?;
            let AddTorrentResponse::Added(_, replacement) = added else {
                return Err(membership_busy());
            };
            self.apply_readd_settings(id, &replacement);
            // A file that couldn't be made there: the torrent stops with the reason, and Recheck tries again.
            let refused = other.and_then(|other| self.settle_elsewhere(id, h, &replacement, other, &wanted).err());
            // This check is the reading that a torrent with `check_first` waits for. An earlier look was at other files.
            self.gate_looks.lock().remove(id);
            if self.meta.lock().get(id).is_some_and(|m| m.check_first) {
                self.read_in.lock().insert(id.to_string(), stay);
            }
            self.drop_marks(id, &gone);
            // A later Recheck may publish as soon as we release the tick lock.
            self.forget_file_snapshot(id);
            let _admission = self.downloads.admission();
            let candidate = self.meta.lock().update(id, |m| {
                m.last_error = refused.map(|e| ErrorInfo { code: e.code, message: e.message });
                m.max_progress_bytes = 0;
                m.user_gen = m.user_gen.wrapping_add(1);
                if asked {
                    start_missing_recheck(m);
                }
                m.queued = m.paused_by.is_none();
                if !grown.is_empty() {
                    super::changed::ask(m, &grown);
                }
                needs_install_admission(m)
            }).unwrap_or(false);
            // A poll or Resume may have admitted the previous handle using pieces
            // this check will reject. Count all selected bytes until verification.
            let mut provisional = None;
            if candidate && self.torrent_write_room(id, &replacement).held {
                self.meta.lock().update(id, |m| {
                    if needs_install_admission(m) {
                        hold_for_room(m);
                        provisional = Some(m.user_gen);
                    }
                });
            }
            self.save_meta();
            self.session.finish_retry(hash);
            (replacement, provisional)
        };
        self.settle_after_check(id, &replacement, provisional).await;
        self.save_meta();
        Ok(())
    }

    /// Wait without the tick or admission lock. A timeout leaves a provisional
    /// storage hold for the normal free-space poll to check again.
    async fn settle_after_check(&self, id: &str, h: &Handle20, provisional: Option<u64>) {
        match tokio::time::timeout(RECHECK_SETTLE, h.wait_until_initialized()).await {
            Ok(Ok(())) => {}
            _ => return,
        }
        let stats = h.stats();
        if !matches!(rq_state(&stats), RqState::Live | RqState::Paused) {
            return;
        }
        let finished = real_finished(h, &stats);
        let stamps = finished.then(|| self.collect_file_stamps(h));
        let _tick = self.tick_lock.lock().await;
        if !self.find(h.info_hash()).is_some_and(|current| Arc::ptr_eq(&current, h)) {
            return;
        }
        if let Some(stamps) = stamps {
            // Every piece was read just now.
            self.note_proven(id, &stamps, true);
            self.save_file_snapshot(id, &stamps);
        }
        let _admission = provisional.map(|_| self.downloads.admission());
        let fits = provisional.is_some() && !self.torrent_write_room(id, h).held;
        self.meta.lock().update(id, |m| {
            // Only release the hold installed by this replacement. A later Resume,
            // pause or different health owner keeps its own decision.
            if fits && provisional == Some(m.user_gen)
                && m.health.as_deref() == Some(HEALTH_STORAGE_FULL)
                && m.paused_by.as_deref() == Some(HEALTH_STORAGE_FULL)
            {
                m.health = None;
            }
            settle_recheck(m, finished);
        });
    }

    pub(super) fn reserve_removal(&self, id: &str) -> Result<super::add::AdmissionGuard, EngineError> {
        // Before publication, removing the registration invalidates the inspector.
        // Once publication wins, do not interrupt its store or hold up other hashes.
        // Keep the hash reserved until its session entry and sidecars are gone.
        let meta = self.meta.lock();
        if self.admitting.lock().contains_key(id) || meta.get(id).is_some_and(|m| m.host_ticket.is_some()) {
            return Err(membership_busy());
        }
        let removal = super::add::AdmissionGuard::for_removal(self, id);
        if let Some(t) = self.pending_tasks.lock().remove(id) {
            t.abort();
        }
        Ok(removal)
    }

    #[cfg(test)]
    pub fn delete(self: &Arc<Self>, id: &str, delete_files: bool) -> Result<(), EngineError> {
        self.delete_unshared(id, delete_files, &SavedElsewhere::new())
    }

    /// Removes a torrent. A file another download needs stays, also with `delete_files`. `saved`: see `SavedElsewhere`.
    pub fn delete_unshared(self: &Arc<Self>, id: &str, delete_files: bool, saved: &SavedElsewhere) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.reject_if_in_a_move(&id)?;
        let deferred = self.session.is_restore_deferred(&id);
        let _runtime = if deferred {
            if delete_files {
                return Err(EngineError::new(ErrorCode::Unsupported, "Choose Keep files until the torrent can load."));
            }
            let guard = self.runtime.try_lock().ok_or_else(|| EngineError::internal("Try again in a moment."))?;
            if self.shutting_down.load(Ordering::SeqCst) || guard.is_none() {
                return Err(EngineError::not_initialized());
            }
            Some(guard)
        } else {
            self.reject_if_moving(&id)?;
            None
        };
        let _removal = self.reserve_removal(&id)?;
        if deferred {
            self.handle.block_on(self.session.forget_deferred(hash))
                .map_err(|_| EngineError::internal("Couldn’t remove this torrent. Try again."))?;
        }
        let had_handle = !deferred && self.find(hash).is_some();
        let left = self.first_copy(&id);
        let mut shared = None;
        if delete_files {
            if let Some(h) = self.find(hash) {
                self.look_at_unticked(&id, &h);
                let mut keep = if h.maglev_read_only() { HashSet::new() } else { self.files_to_keep(&id, &h, None, saved) };
                // librqbit leaves the files that were skipped; the ones a question is open about are only known here.
                let skipped: HashSet<usize> = h.maglev_not_ours().into_iter().collect();
                let asked: Vec<usize> = self.not_ours(&id, &h).difference(&skipped).copied().collect();
                if !h.maglev_read_only() {
                    keep.extend(asked);
                    keep.extend(self.changed_since_moved(&id, &h));
                    if !keep.is_empty() {
                        keep.extend(skipped);
                    }
                }
                let count = h.with_metadata(|m| m.file_infos.len()).unwrap_or(0);
                let ours: HashSet<usize> = (0..count).filter(|i| !keep.contains(i)).collect();
                delete_from_closed_folder(&h, Some(&ours))?;
                shared = (!keep.is_empty()).then_some((h, keep));
            }
        }
        if had_handle {
            self.run(DELETE_TIMEOUT, async {
                self.session
                    .remove_for_good(TorrentIdOrHash::Hash(hash), delete_files && shared.is_none())
                    .await
                    .map_err(|e| {
                        let raw = format!("{e:#}");
                        if raw.contains("could not delete files") {
                            EngineError::new(
                                ErrorCode::Permission,
                                "The torrent was removed, but some files couldn't be deleted",
                            )
                        } else {
                            let (code, message) = classify_runtime_error(&raw);
                            EngineError::new(code, message)
                        }
                    })
            })??;
        }
        let deleted = shared.map_or(Ok(()), |(h, keep)| super::shared_files::delete_but(&h, &keep));
        self.forget_move_on(&id, delete_files, left);
        self.forget_moving(&id, delete_files);
        let in_meta = self.meta.lock().remove(&id).is_some();
        let _ = std::fs::remove_file(held_torrent_path(&self.session_dir, &id));
        self.forget_take_over(&id);
        self.forget_priorities(&id);
        self.forget_limits(&id);
        self.forget_trackers(&id);
        self.forget_file_snapshot(&id);
        self.forget_proven(&id);
        self.forget_not_ours(&id);
        self.reannounce_limiter.lock().release(&id);
        self.peer_cache.lock().retain(|k, _| !k.starts_with(&format!("{id}|")));
        self.save_meta();
        if !deferred && !had_handle && !in_meta {
            return Err(EngineError::not_found());
        }
        deleted
    }

    pub fn set_included_files(self: &Arc<Self>, id: &str, indices_json: &str) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.reject_if_moving(&id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let indices: Vec<u32> = serde_json::from_str(indices_json)
            .map_err(|_| EngineError::internal("The file selection couldn't be read"))?;
        let set: HashSet<usize> = indices.into_iter().map(|i| i as usize).collect();
        self.look_at_unticked(&id, &h);
        if self.make_files(&h, &set)? {
            let only: Vec<usize> = set.iter().copied().collect();
            return self.run(DELETE_TIMEOUT, self.recheck_async(&id, hash, &h, None, Some(only), false))?;
        }
        let admission = self.downloads.admission();
        let stats = h.stats();
        let was_finished = stats.finished;
        self.check_expansion(&id, &h, h.only_files().as_deref(), &set, &stats).inspect_err(|_| h.maglev_unmake_files())?;
        self.take_files(&id, &h, &set)?;
        self.run(OP_TIMEOUT, async {
            self.session.update_only_files(&h, &set).await.map_err(|e| {
                let raw = format!("{e:#}");
                if raw.contains("invalid value") {
                    EngineError::new(ErrorCode::NotFound, "One of those files isn't in the torrent")
                } else {
                    EngineError::internal("Couldn't change the file selection right now. Try again in a moment.")
                }
            })
        })??;
        drop(admission);
        // What the files unticked just now look like.
        self.look_at_unticked(&id, &h);
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        self.reannounce_if_reopened(&id, &h, was_finished);
        Ok(())
    }

    /// Both selection APIs can reconnect peers in update_only_files. Hold admission
    /// through that call, but never block a shrink or a change of order for lack of space.
    fn check_expansion(
        &self, id: &str, h: &Handle20, current: Option<&[usize]>, included: &HashSet<usize>, stats: &TorrentStats,
    ) -> Result<(), EngineError> {
        let Some(indices) = current else { return Ok(()) };
        let folder = h.output_folder();
        if !self.downloads.staged_folder(folder) || included.is_subset(&indices.iter().copied().collect()) {
            return Ok(());
        }
        let proposed = h.with_metadata(|md| {
            torrent_bytes(md.file_infos.iter().enumerate().map(|(i, fi)| FileBytes {
                len: fi.len,
                padding: fi.attrs.padding,
                included: included.contains(&i),
                have: stats.file_progress.get(i).copied().unwrap_or(0),
            }))
        }).map_err(|_| EngineError::not_found())?;
        if self.selection_room(id, folder, proposed.total, proposed.progress).held {
            return Err(EngineError::new(ErrorCode::DiskFull, "Free up space or choose fewer files."));
        }
        Ok(())
    }

    // ---- file priority ----------------------------------------------------------------------------

    /// Saves the `first` files of a torrent to the sidecar.
    pub(super) fn remember_first_files(&self, id: &str, first: Vec<u32>) {
        let mut store = self.priorities.lock();
        store.set(id, first);
        if let Err(e) = store.save() {
            warn!("could not save file priorities: {e}");
        }
    }

    fn forget_priorities(&self, id: &str) {
        let mut store = self.priorities.lock();
        if store.remove(id) {
            if let Err(e) = store.save() {
                warn!("could not save file priorities: {e}");
            }
        }
    }

    /// Gives a handle the download order saved for `id`, if there is one.
    fn apply_saved_order(&self, id: &str, h: &Handle20) {
        let first: Option<Vec<u32>> = self.priorities.lock().get(id).map(|f| f.to_vec());
        let Some(first) = first else { return };
        let file_count = h.with_metadata(|m| m.file_infos.len()).unwrap_or(0);
        if file_count > 0 {
            h.set_file_priority_order(order_from_first(&first, file_count));
        }
    }

    /// Run once at start: torrents that librqbit restored get their saved order.
    pub(super) fn restore_priorities(&self) {
        for h in self.handles() {
            let id = h.info_hash().as_string();
            self.apply_saved_order(&id, &h);
        }
    }

    /// `nativeSetFilePriorities`: the include set and the download order change together.
    pub fn set_file_priorities(self: &Arc<Self>, id: &str, json: &str) -> Result<(), EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.reject_if_moving(&id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let entries = parse_priorities(json)?;
        let (valid, file_count): (Vec<usize>, usize) = h
            .with_metadata(|m| {
                (
                    m.file_infos
                        .iter()
                        .enumerate()
                        .filter(|(_, fi)| !fi.attrs.padding)
                        .map(|(i, _)| i)
                        .collect::<Vec<usize>>(),
                    m.file_infos.len(),
                )
            })
            .map_err(|_| EngineError::not_found())?;
        // Nothing is changed until the whole list has been checked.
        let plan = plan_priorities(&entries, &valid, file_count)?;
        if self.make_files(&h, &plan.included)? {
            let only: Vec<usize> = plan.included.iter().copied().collect();
            self.run(DELETE_TIMEOUT, self.recheck_async(&id, hash, &h, None, Some(only), false))??;
            // The handle is new, and the order goes on it.
            return self.set_file_priorities(&id, json);
        }

        let _admission = self.downloads.admission();
        let current = h.only_files();
        let stats = h.stats();
        let was_finished = stats.finished;
        if include_set_changed(current.as_deref(), &valid, &plan.included) {
            self.check_expansion(&id, &h, current.as_deref(), &plan.included, &stats).inspect_err(|_| h.maglev_unmake_files())?;
            self.take_files(&id, &h, &plan.included)?;
            self.run(OP_TIMEOUT, async {
                self.session
                    .update_only_files(&h, &plan.included)
                    .await
                    .map_err(|e| {
                        let raw = format!("{e:#}");
                        if raw.contains("invalid value") {
                            EngineError::new(
                                ErrorCode::InvalidSource,
                                "One of those files isn't in the torrent",
                            )
                        } else {
                            EngineError::internal(
                                "Couldn't change the file selection right now. Try again in a moment.",
                            )
                        }
                    })
            })??;
        }
        drop(_admission);
        // Only reached when the include set is in place, so the two never disagree.
        h.set_file_priority_order(plan.order);
        self.remember_first_files(&id, plan.first);
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        self.reannounce_if_reopened(&id, &h, was_finished);
        Ok(())
    }

    // ---- remove a file's data -----------------------------------------------------------------------

    /// Remove files, for files that are only read or that another download needs: they are skipped and stay on the phone.
    /// Their pieces are kept too, since one they share with a file that goes on being shared could not be written again.
    fn untick_only(
        &self, id: &str, h: &Handle20, remove: &HashSet<usize>, valid: &[usize],
    ) -> Result<serde_json::Value, EngineError> {
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        let left: HashSet<usize> = valid
            .iter()
            .copied()
            .filter(|i| !remove.contains(i) && only.as_ref().is_none_or(|o| o.contains(i)))
            .collect();
        self.run(DELETE_TIMEOUT, async {
            let _tick = self.tick_lock.lock().await;
            self.reject_if_moving(id)?;
            self.session.update_only_files(h, &left).await.map_err(|_| {
                EngineError::internal("Couldn't skip those files right now. Try again in a moment.")
            })
        })??;
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        Ok(serde_json::json!({ "freed_bytes": 0 }))
    }

    #[cfg(test)]
    pub fn remove_files(&self, id: &str, indices_json: &str) -> Result<serde_json::Value, EngineError> {
        self.remove_unshared_files(id, indices_json, &SavedElsewhere::new())
    }

    /// `nativeRemoveFiles`: the files stop downloading, their data is deleted
    /// from disk and the pieces that overlap them lose their have bits. Returns the verified bytes freed. A file another
    /// download needs is only skipped. `saved`: see `SavedElsewhere`.
    ///
    /// librqbit can only rewrite the chunk tracker and delete files safely while the torrent is paused, so a
    /// live torrent is paused first and started again afterwards. The tick lock is held for the whole round
    /// trip, as in `reannounce`, so the governance pass never sees the torrent paused. `paused_by`, `queued`
    /// and `added_at` are not touched. A torrent that is checking or in error is refused with `UNSUPPORTED`.
    pub fn remove_unshared_files(
        &self, id: &str, indices_json: &str, saved: &SavedElsewhere,
    ) -> Result<serde_json::Value, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.reject_if_moving(&id)?;
        if super::move_on::has_note(&self.session_dir, &id) || self.is_unfinished(&id) {
            return Err(membership_busy());
        }
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let indices: Vec<u32> = serde_json::from_str(indices_json)
            .map_err(|_| EngineError::new(ErrorCode::InvalidSource, "The file choices couldn't be read"))?;
        let (valid, file_count): (Vec<usize>, usize) = h
            .with_metadata(|m| {
                (
                    m.file_infos
                        .iter()
                        .enumerate()
                        .filter(|(_, fi)| !fi.attrs.padding)
                        .map(|(i, _)| i)
                        .collect::<Vec<usize>>(),
                    m.file_infos.len(),
                )
            })
            .map_err(|_| EngineError::not_found())?;
        // Nothing is changed until the whole request has been checked.
        let remove = plan_removal(&indices, &valid)?;
        if h.maglev_read_only() {
            return self.untick_only(&id, &h, &remove, &valid);
        }
        let mut keep = self.files_to_keep(&id, &h, Some(&remove), saved);
        keep.extend(self.not_ours(&id, &h).into_iter().filter(|i| remove.contains(i)));
        let remove: HashSet<usize> = remove.iter().copied().filter(|i| !keep.contains(i)).collect();
        if !keep.is_empty() {
            let skipped = self.untick_only(&id, &h, &keep, &valid)?;
            if remove.is_empty() {
                return Ok(skipped);
            }
        }
        // What the files take on disk now. A skipped file can hold preallocated bytes that no verified
        // piece accounts for, and "Freed" should count them.
        let folder = h.output_folder().to_path_buf();
        let on_disk: u64 = h
            .with_metadata(|md| {
                remove
                    .iter()
                    .filter_map(|i| md.file_infos.get(*i))
                    .map(|fi| match stat_path(&folder.join(&fi.relative_filename)) {
                        OnDisk::Present(s) => s.size,
                        _ => 0,
                    })
                    .sum::<u64>()
            })
            .unwrap_or(0);

        let busy = || {
            EngineError::new(
                ErrorCode::Unsupported,
                "Wait until the torrent has been checked, then remove files",
            )
        };
        self.look_at_unticked(&id, &h);
        // A refusal in the middle would leave the file on the phone and its box unticked.
        if matches!(h.stats().state, TorrentStatsState::Live | TorrentStatsState::Paused) {
            delete_from_closed_folder(&h, Some(&remove))?;
        }
        let freed = self.run(DELETE_TIMEOUT, async {
            let _tick = self.tick_lock.lock().await;
            // The state may have changed while this call waited for the lock.
            self.reject_if_moving(&id)?;
            let was_live = match h.stats().state {
                TorrentStatsState::Live => true,
                TorrentStatsState::Paused => false,
                _ => return Err(busy()),
            };
            if was_live {
                // librqbit restarts its upload counter when a torrent goes live again.
                // Fold what it has counted so far into the saved total first.
                let uploaded_now = h.stats().uploaded_bytes;
                self.meta.lock().update(&id, |m| {
                    let (_, base, last) =
                        uploaded_total(m.uploaded_base, m.last_uploaded_seen, uploaded_now);
                    m.uploaded_base = base;
                    m.last_uploaded_seen = last;
                });
                self.session.pause(&h).await.map_err(|e| {
                    let (code, message) = classify_runtime_error(&format!("{e:#}"));
                    EngineError::new(code, message)
                })?;
            }
            let removed = self.session.remove_files_data(&h, &remove).await;
            // Before the torrent runs again: a piece they share with a wanted file would be written at their names.
            self.leave_gone_files(&id, &h, remove.iter().copied());
            // The pieces a wanted file shared with them are downloaded again. One the person changed is asked about first.
            let asks = !h.maglev_read_only() && self.judge_short_files(&id, &h, &h.stats());
            // A torrent left with nothing selected has nothing to download: it stays paused, and the planner
            // leaves it alone until a file is ticked again.
            if was_live && !asks && !nothing_selected(&h) {
                if let Err(e) = self.session.unpause(&h).await {
                    warn!("remove_files could not restart the torrent: {e:#}");
                    // Leave it for the planner to start again instead of stuck paused.
                    self.meta.lock().update(&id, |m| {
                        if m.paused_by.is_none() {
                            m.queued = true;
                        }
                    });
                } else {
                    self.repause_if_held(&id, &h).await;
                }
            }
            removed.map_err(|e| {
                let raw = format!("{e:#}");
                if raw.contains("must be paused") {
                    return busy();
                }
                if raw.contains("invalid value") {
                    return EngineError::new(ErrorCode::InvalidSource, "One of those files isn't in the torrent");
                }
                let (code, message) = classify_runtime_error(&raw);
                if code == ErrorCode::Internal {
                    EngineError::new(code, "Couldn't delete those files. Try again in a moment.")
                } else {
                    EngineError::new(code, message)
                }
            })
        })??;

        // The files are skipped now; forget them in the "download first" list too.
        let first: Vec<u32> = self.priorities.lock().get(&id).map(|f| f.to_vec()).unwrap_or_default();
        let pruned: Vec<u32> = first
            .iter()
            .copied()
            .filter(|i| !remove.contains(&(*i as usize)))
            .collect();
        if pruned.len() != first.len() {
            h.set_file_priority_order(order_from_first(&pruned, file_count));
            self.remember_first_files(&id, pruned);
        }
        // Progress went down on purpose: the files_missing check must not read that as lost data.
        self.meta.lock().update(&id, |m| {
            m.max_progress_bytes = 0;
        });
        self.save_meta();
        self.refresh_file_snapshot(&id, &h);
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        Ok(serde_json::json!({ "freed_bytes": freed.max(on_disk) }))
    }
}


/// A restored or replaced handle that can start without a later Resume
/// or rule-lift admission must be checked before the planner sees it.
fn needs_install_admission(m: &TorrentMeta) -> bool {
    m.health.is_none()
        && matches!(m.paused_by.as_deref(), None | Some(super::STARTUP_HOLD | crate::scheduler::TAG_STORAGE_FULL))
}

/// Selected size and verified bytes. Staged admission needs both the full copy size and the bytes still to write.
fn torrent_selection(h: &Handle20, stats: &TorrentStats) -> (u64, u64) {
    // During the initial check librqbit counts each piece before it reads or
    // verifies it. Even a complete scan can leave every selected byte missing.
    if matches!(stats.state, TorrentStatsState::Initializing { .. }) {
        return (included_bytes(h), 0);
    }
    let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
    let exact = if stats.file_progress.is_empty() {
        None
    } else {
        h.with_metadata(|md| {
            torrent_bytes(md.file_infos.iter().enumerate().map(|(i, fi)| FileBytes {
                len: fi.len,
                padding: fi.attrs.padding,
                included: only.as_ref().map(|o| o.contains(&i)).unwrap_or(true),
                have: stats.file_progress.get(i).copied().unwrap_or(0),
            }))
        })
        .ok()
    };
    match exact {
        Some(b) => (b.total, b.progress),
        None => (stats.total_bytes, stats.progress_bytes.min(stats.total_bytes)),
    }
}

#[cfg(test)]
pub(super) fn torrent_remaining(h: &Handle20, stats: &TorrentStats) -> u64 {
    let (total, progress) = torrent_selection(h, stats);
    total.saturating_sub(progress)
}

/// A torrent's place in the planner's download line for `torrent_writer_rows`: its `added_at`, or `None` when it is not
/// in the line. `planned` is false for a torrent the tick leaves out of the plan for something outside its meta (its
/// files are moving, or no file is ticked). Out of the line too: one whose check of files already on disk hasn't ended
/// (`gate`), one a health tag holds, one in an error, and one paused by you or by a rule other than the storage guard
/// and the engine's startup hold.
/// A torrent not in the meta yet was paused by nobody, so the planner treats it as the newest.
pub(crate) fn writer_line_key(m: Option<&TorrentMeta>, planned: bool) -> Option<i64> {
    if !planned {
        return None;
    }
    let Some(m) = m else { return Some(i64::MAX) };
    let in_line = m.gate.is_empty()
        && m.health.is_none()
        && m.last_error.is_none()
        && matches!(m.paused_by.as_deref(), None | Some(crate::scheduler::TAG_STORAGE_FULL | super::STARTUP_HOLD));
    in_line.then_some(m.added_at)
}

/// A resume that found no room above the storage reserve: the torrent stays stopped as Storage full, held by its health
/// tag (the planner never starts a torrent with one), and writes nothing. `user_gen` moves on, so a tick planned before
/// this tap doesn't apply its old plan.
pub(super) fn hold_for_room(m: &mut TorrentMeta) {
    m.health = Some(HEALTH_STORAGE_FULL.to_string());
    m.paused_by = Some(HEALTH_STORAGE_FULL.to_string());
    // The row shows Storage full, not an error: an error left here would show first (derive_state reads it before
    // anything else), keep Resume all off the row and keep the planner off it after the free-space poll clears the
    // hold, so it would never start again. A real error that still applies (a folder it lost) comes back when the
    // torrent runs again.
    m.last_error = None;
    m.queued = false;
    m.user_gen = m.user_gen.wrapping_add(1);
}

#[cfg(test)]
mod resume_tests {
    use super::*;

    fn local_engine(name: &str) -> (Arc<MaglevEngine>, PathBuf) {
        let base = std::env::temp_dir().join(format!("maglev-resume-{name}-{}-{}", std::process::id(), now_ms()));
        let session = base.join("session");
        let dl = base.join("dl");
        std::fs::create_dir_all(&session).unwrap();
        std::fs::create_dir_all(&dl).unwrap();
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
        (engine, base)
    }

    #[test]
    fn manual_resume_cannot_release_a_recheck_hold_without_a_handle() {
        let (engine, base) = local_engine("recheck");
        let bytes = b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee";
        let path = base.join("local.torrent");
        std::fs::write(&path, bytes).unwrap();
        let id = engine.add_torrent(&path.to_string_lossy(), r#"{"paused":true}"#).unwrap().id;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        engine.set_target_free(0, Default::default());
        // Freeze Recheck after removal, as when the re-add fails. Neither action
        // can use the missing handle as evidence that the remaining bytes fit.
        engine.run(OP_TIMEOUT, async {
            let _tick = engine.tick_lock.lock().await;
            engine.meta.lock().update(&id, hold_for_room).unwrap();
            engine.session.delete(TorrentIdOrHash::Hash(hash), false).await.unwrap();
        }).unwrap();
        assert!(engine.find(hash).is_none());
        let normal = engine.resume(&id).unwrap();
        let exempt = engine.resume_anyway(&id).unwrap();
        let state = engine.meta.lock().get(&id).map(|m| {
            (m.health.clone(), m.paused_by.clone(), m.queued, m.allowed_anyway)
        });
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
        assert!(normal.held && exempt.held);
        assert_eq!(state, Some((Some(HEALTH_STORAGE_FULL.into()), Some(HEALTH_STORAGE_FULL.into()), false, false)));
    }

    #[test]
    fn stale_recheck_cannot_replace_the_current_file_snapshot() {
        use sha1w::ISha1;
        use std::task::Poll;

        let (engine, base) = local_engine("stale-stamps");
        let payload = vec![1; 16_384];
        let mut digest = sha1w::Sha1::new();
        digest.update(&payload);
        let mut bytes = b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:".to_vec();
        bytes.extend_from_slice(&digest.finish());
        bytes.extend_from_slice(b"ee");
        let path = base.join("local.torrent");
        std::fs::write(&path, &bytes).unwrap();
        let id = engine.add_torrent(&path.to_string_lossy(), r#"{"paused":true,"sort":false}"#).unwrap().id;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        let initial = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, initial.wait_until_initialized()).unwrap().unwrap();
        std::fs::write(initial.output_folder().join("a.bin"), &payload).unwrap();
        engine.recheck(&id, true).unwrap();
        let old = engine.find(hash).unwrap();
        assert!(real_finished(&old, &old.stats()));

        // Same pieces, distinct stamps without relying on the clock's resolution.
        let folder = base.join("replacement");
        std::fs::create_dir(&folder).unwrap();
        let file = folder.join("a.bin");
        std::fs::write(&file, payload).unwrap();
        engine.run(OP_TIMEOUT, async {
            // B owns the replacement lock. Poll A exactly to its lock wait, then
            // leave its future suspended while B installs a fresh handle and stamps.
            let tick = engine.tick_lock.lock().await;
            engine.forget_file_snapshot(&id);
            let mut a = Box::pin(engine.settle_after_check(&id, &old, None));
            let first = std::future::poll_fn(|cx| Poll::Ready(a.as_mut().poll(cx))).await;
            assert!(first.is_pending());
            let wrote_early = engine.filehealth.lock().has(&id);
            engine.session.delete(TorrentIdOrHash::Hash(hash), false).await.unwrap();
            engine.readd_at(&id, bytes.into(), None, folder.to_string_lossy().into_owned(), None, false).await.unwrap();
            drop(tick);
            let current = engine.find(hash).unwrap();
            assert!(!Arc::ptr_eq(&old, &current));
            current.wait_until_initialized().await.unwrap();
            assert!(real_finished(&current, &current.stats()));
            std::fs::File::open(&file).unwrap()
                .set_modified(std::time::UNIX_EPOCH + Duration::from_secs(1_600_000_000))
                .unwrap();
            engine.snapshot_files(&id, &current);
            let fresh = engine.filehealth.lock().get(&id).unwrap().by_index();
            assert_eq!(fresh[&0].mtime_ms, 1_600_000_000_000);
            a.await;
            assert_eq!(engine.filehealth.lock().get(&id).unwrap().by_index(), fresh);
            assert_eq!(HealthStore::load(&engine.session_dir).get(&id).unwrap().by_index(), fresh);
            assert!(!wrote_early, "settlement wrote before it owned the tick lock");
        }).unwrap();
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
    }

    fn recheck_after_poll(invalidate: bool) {
        use sha1w::ISha1;
        const PIECE: usize = 16_384;
        let (engine, base) = local_engine(if invalidate { "changed" } else { "verified" });
        let mut bytes = b"d4:infod6:lengthi65536e4:name5:a.bin12:piece lengthi16384e6:pieces80:".to_vec();
        let mut digest = sha1w::Sha1::new();
        digest.update(&vec![1; PIECE]);
        bytes.extend_from_slice(&digest.finish().repeat(4));
        bytes.extend_from_slice(b"ee");
        let path = base.join("local.torrent");
        std::fs::write(&path, bytes).unwrap();
        let id = engine.add_torrent(&path.to_string_lossy(), r#"{"paused":true,"sort":false}"#).unwrap().id;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        let h = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        let file = h.output_folder().join("a.bin");
        let mut data = vec![1; 4 * PIECE];
        data[3 * PIECE..].fill(0);
        std::fs::write(&file, data).unwrap();
        engine.recheck(&id, true).unwrap();
        let old = engine.find(hash).unwrap();
        assert_eq!(torrent_remaining(&old, &old.stats()), PIECE as u64);
        let space = crate::http_dl::driver::space_at(old.output_folder()).unwrap();
        // One shared volume must fit the complete staged copy and exactly one missing piece.
        let target = serde_json::from_value(serde_json::json!({
            "free": {}, "drives": {"": "internal"}
        })).unwrap();
        let free = crate::storage_guard::reserve_bytes(space.total) + (5 * PIECE) as u64;
        engine.set_target_free(free as i64, target);
        engine.meta.lock().update(&id, hold_for_room).unwrap();
        if invalidate {
            std::fs::write(&file, vec![0; 4 * PIECE]).unwrap();
        }
        // The poll can still count the old handle's three verified pieces.
        assert!(!engine.set_health(&id, "").unwrap().held);
        engine.recheck(&id, true).unwrap();
        let replacement = engine.find(hash).unwrap();
        let remaining = torrent_remaining(&replacement, &replacement.stats());
        let health = engine.meta.lock().get(&id).unwrap().health.clone();
        let paused = replacement.is_paused();
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
        if invalidate {
            assert_eq!(remaining, (4 * PIECE) as u64);
            assert_eq!(health.as_deref(), Some(HEALTH_STORAGE_FULL));
            assert!(paused);
        } else {
            assert_eq!(remaining, PIECE as u64);
            assert_eq!(health, None);
        }
    }

    #[test]
    fn recheck_after_poll_readmits_invalidated_pieces() {
        recheck_after_poll(true);
    }

    #[test]
    fn recheck_after_poll_releases_verified_pieces_that_fit() {
        recheck_after_poll(false);
    }

    #[test]
    fn manual_resume_keeps_pending_magnets_usable_without_a_handle() {
        let (engine, base) = local_engine("pending");
        let id = "1111111111111111111111111111111111111111";
        let pending: PendingAdd = serde_json::from_value(serde_json::json!({
            "source": format!("magnet:?xt=urn:btih:{id}"), "sequential": false
        })).unwrap();
        engine.meta.lock().insert(id, TorrentMeta {
            added_at: now_secs(),
            pending: Some(pending),
            paused_by: Some(PAUSED_BY_USER.into()),
            ..Default::default()
        });
        assert!(!engine.resume(id).unwrap().held);
        engine.pause(id).unwrap();
        assert!(!engine.resume_anyway(id).unwrap().held);
        {
            let meta = engine.meta.lock();
            let row = meta.get(id).unwrap();
            assert!(row.pending.is_some() && row.paused_by.is_none() && row.queued && row.allowed_anyway);
        }
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
    }
}
