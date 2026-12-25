//! File health: probing the files on disk, judging them and the user's answers.

use super::*;
use super::control::{being_read, longer_saved_file_error, Admitted};
use super::gate::{add_to_gate, remember_had};
use crate::file_health::is_own;

/// Before a second look at files that seem gone.
pub(super) const LOOK_AGAIN: Duration = if cfg!(test) { Duration::ZERO } else { Duration::from_secs(1) };

/// What became of a torrent that waits for its folder when it was asked to go on.
pub(super) enum LetGo {
    Waits(Shut),
    /// The folder is open, but its files can't be judged this moment. Asked again soon.
    NotYet,
    Goes,
}

/// The unfinished files that changed or turned up while the folder was closed.
#[derive(Default)]
struct TurnedUp {
    /// Not Maglev's, whatever a check says.
    theirs: Vec<u32>,
    /// Asked about if a check finds nothing of the torrent in them.
    look: Vec<u32>,
    /// What is held is only known after a check.
    check: bool,
}

/// The files a torrent downloads, by path and length.
pub(super) fn included_files(h: &Handle20) -> Vec<(String, u64)> {
    included_indices(h).into_iter().map(|(_, name, len)| (name.to_string_lossy().into_owned(), len)).collect()
}

/// The files a torrent downloads: index, path in its folder and length.
fn included_indices(h: &Handle20) -> Vec<(usize, PathBuf, u64)> {
    let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
    h.with_metadata(|md| {
        md.file_infos
            .iter()
            .enumerate()
            .filter(|(i, fi)| !fi.attrs.padding && only.as_ref().is_none_or(|o| o.contains(i)))
            .map(|(i, fi)| (i, fi.relative_filename.clone(), fi.len))
            .collect()
    })
    .unwrap_or_default()
}

impl MaglevEngine {
    // ---- health: files, storage, no peers ----------------------------

    /// What the torrent knows about each file and what is on disk. A skipped or padding file is never
    /// looked up on disk.
    fn probe_files(&self, h: &Handle20, stats: &TorrentStats) -> Vec<FileProbe> {
        let folder = h.output_folder().to_path_buf();
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        h.with_metadata(|md| {
            md.file_infos
                .iter()
                .enumerate()
                .map(|(i, fi)| {
                    let included = only.as_ref().map(|o| o.contains(&i)).unwrap_or(true);
                    let on_disk = if included && !fi.attrs.padding {
                        stat_path(&folder.join(&fi.relative_filename))
                    } else {
                        OnDisk::Unknown
                    };
                    FileProbe {
                        index: i as u32,
                        included,
                        padding: fi.attrs.padding,
                        had_data: stats.file_progress.get(i).copied().unwrap_or(0) > 0,
                        on_disk,
                    }
                })
                .collect::<Vec<FileProbe>>()
        })
        .unwrap_or_default()
    }

    /// The probes and the per-file states of a torrent, or `None` when it can't be judged right now:
    /// it is still checking, has no verified data yet, or its folder can't be read.
    pub(super) fn judge_files(
        &self,
        id: &str,
        h: &Handle20,
        stats: &TorrentStats,
    ) -> Option<(Vec<FileProbe>, Vec<(u32, FileState)>)> {
        if !matches!(rq_state(stats), RqState::Live | RqState::Paused) || stats.file_progress.is_empty() {
            return None;
        }
        let had_progress = self
            .meta
            .lock()
            .get(id)
            .map(|m| m.max_progress_bytes > 0)
            .unwrap_or(false);
        // Files found gone when the engine started have no verified bytes left in librqbit's count, but
        // they did have data: they stay missing until the user chooses.
        let lost = self.lost_files(id);
        if !had_progress && stats.progress_bytes == 0 && lost.is_empty() {
            return None;
        }
        if !folder_scannable(h.output_folder()) {
            return None;
        }
        let mut probes = self.probe_files(h, stats);
        for p in probes.iter_mut().filter(|p| lost.contains(&p.index)) {
            p.had_data = true;
        }
        let mut snapshot = self.filehealth.lock().get(id).map(|s| s.by_index());
        // Only a size change counts as changed. A file that kept its size but got a new
        // modified time (media scanner, file manager, player) gets its stamp refreshed in this pass.
        if let Some(snap) = snapshot.as_ref() {
            if let Some(next) = refresh_mtimes(&probes, stats.finished, snap) {
                let mut store = self.filehealth.lock();
                store.set(id, &next);
                if let Err(e) = store.save() {
                    warn!("could not save the file snapshot: {e}");
                }
                snapshot = Some(next);
            }
        }
        let states = classify_files(&probes, stats.finished, snapshot.as_ref());
        Some((probes, states))
    }

    /// Drops the open handle of every included file that is gone from disk, so the next write makes
    /// the file again instead of writing into the deleted file.
    pub(super) fn close_absent_handles(&self, h: &Handle20) {
        let stats = h.stats();
        for p in self.probe_files(h, &stats) {
            if p.included && !p.padding && p.on_disk == OnDisk::Absent {
                if let Err(e) = h.close_file(p.index as usize) {
                    warn!("could not close the handle of file {}: {e:#}", p.index);
                }
            }
        }
    }

    /// Takes the size and time of every included file that exists and stores them in the sidecar.
    pub(super) fn snapshot_files(&self, id: &str, h: &Handle20) {
        let stamps = self.collect_file_stamps(h);
        self.save_file_snapshot(id, &stamps);
    }

    /// Recheck reads file metadata before waiting for the tick lock.
    pub(super) fn collect_file_stamps(&self, h: &Handle20) -> BTreeMap<u32, FileStamp> {
        let folder = h.output_folder().to_path_buf();
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        h.with_metadata(|md| {
            md.file_infos
                .iter()
                .enumerate()
                .filter(|(i, fi)| {
                    !fi.attrs.padding && only.as_ref().map(|o| o.contains(i)).unwrap_or(true)
                })
                .filter_map(|(i, fi)| match stat_path(&folder.join(&fi.relative_filename)) {
                    OnDisk::Present(stamp) => Some((i as u32, stamp)),
                    _ => None,
                })
                .collect::<BTreeMap<u32, FileStamp>>()
        })
        .unwrap_or_default()
    }

    /// Remembers which files are there as a torrent's folder closes. The first look counts: later ones would take in what
    /// turned up meanwhile. Nothing is noted with the card out, or a list with no file in it would make every file of the
    /// torrent look new when the card is back.
    pub(super) fn note_closed_files(&self, id: &str, h: &Handle20) {
        if self.meta.lock().get(id).is_none_or(|m| m.closed_files.is_some() || !waits_for_storage(m)) {
            return;
        }
        let stay = crate::folder_access::stay_of(h.output_folder());
        let stamps = self.collect_file_stamps(h);
        if crate::http_dl::rules::card_is_out(h.output_folder()) || crate::folder_access::stay_of(h.output_folder()) != stay {
            return;
        }
        self.meta.lock().update(id, |m| {
            if waits_for_storage(m) && m.closed_files.is_none() {
                m.closed_files = Some(stamps);
                m.closed_at_ms = now_ms();
            }
        });
        self.save_meta();
    }

    /// Compares an unfinished torrent's files with those noted as its folder closed. Reads files, so no lock may be held.
    fn turned_up(&self, id: &str, h: &Handle20, stats: &TorrentStats) -> TurnedUp {
        let mut found = TurnedUp::default();
        let Some((before, closed_at)) = self.meta.lock().get(id).and_then(|m| Some((m.closed_files.clone()?, m.closed_at_ms))) else {
            return found;
        };
        // Empty after an error and during a check: nobody can say then what is held.
        let known = !stats.file_progress.is_empty();
        let folder = h.output_folder().to_path_buf();
        let files: Vec<(u64, PathBuf)> = h
            .with_metadata(|md| md.file_infos.iter().map(|fi| (fi.len, folder.join(&fi.relative_filename))).collect())
            .unwrap_or_default();
        for (i, now) in self.collect_file_stamps(h) {
            let Some((len, path)) = files.get(i as usize) else { continue };
            let held = stats.file_progress.get(i as usize).copied().unwrap_or(0);
            let then = before.get(&i);
            if then == Some(&now) || now.size == 0 || (known && held >= *len) || (then.is_none() && held > 0) {
                continue;
            }
            if known && held == 0 && now.size != *len {
                // Maglev gives its files their full length, so this is somebody else's, and a check would lengthen it.
                if !crate::types::file_is_blank(path) {
                    found.theirs.push(i);
                }
                continue;
            }
            found.check = true;
            // A file of the full length that was written before the folder closed is Maglev's own, unseen while it was closed.
            if then.is_some() || now.size != *len || now.mtime_ms >= closed_at {
                found.look.push(i);
            }
        }
        found
    }

    /// Takes the size and date of the unfinished files that Maglev writes, so that they are known again after a card was
    /// pulled out (`is_own`). Looks at files, so no lock may be held. Returns how many files were looked at: a whole one never
    /// is, or a phone that only shares would look at all it has every ten seconds.
    pub(super) fn mark_own_files(self: &Arc<Self>) -> usize {
        self.read_anew_all();
        let mut looked = 0;
        for h in self.handles() {
            let id = h.info_hash().as_string();
            let stats = h.stats();
            let rq = rq_state(&stats);
            if self.moves.lock().contains_key(&id) || stats.file_progress.is_empty() || !matches!(rq, RqState::Live | RqState::Paused) {
                continue;
            }
            // Nothing that is still to be judged or asked about is Maglev's.
            let settled = self.meta.lock().get(&id).filter(|m| {
                m.health.is_none() && m.gate.is_empty() && !m.check_first && m.pending.is_none() && m.last_error.is_none()
            }).map(|m| (m.own.clone(), m.own_seen_ms, !m.had.is_empty()));
            let Some((own, seen_ms, had)) = settled else { continue };
            // A stopped one is looked at once: what the check of its add left is Maglev's.
            if rq == RqState::Paused && seen_ms > 0 && !had {
                continue;
            }
            if real_finished(&h, &stats) && own.is_empty() && !had {
                // Its card may come and go now, and a file ticked later is new to Maglev all the same.
                self.own_in.lock().remove(&id);
                continue;
            }
            let folder = h.output_folder().to_path_buf();
            let (at, stay) = (now_ms(), crate::folder_access::stay_of(&folder));
            let (stamps, looks) = self.unfinished_stamps(&h, &stats);
            looked += looks;
            if crate::http_dl::rules::card_is_out(&folder) || crate::folder_access::stay_of(&folder) != stay {
                continue;
            }
            // The card was away between two looks and nobody told: a file that isn't Maglev's is asked about before more is
            // written.
            let before = self.own_in.lock().insert(id.clone(), (folder.clone(), stay));
            // When a card last came or went. After a move the torrent is on another one, and none was away.
            let came = before.filter(|(at, b)| *at == folder && *b != stay).and_then(|_| crate::folder_access::drives_changed_ms(&folder));
            if came.is_some_and(|came| stamps.iter().any(|(i, (now, len))| now.size > 0 && !is_own(now, own.get(i), seen_ms, came, *len))) {
                let held = self.meta.lock().update(&id, |m| {
                    let free = m.health.is_none() && self.owns_handle(&h);
                    if free {
                        hold_for_storage(m, Shut::Card);
                        m.closed_at_ms = came.unwrap_or(m.closed_at_ms);
                    }
                    free
                });
                if held == Some(true) {
                    self.save_meta();
                    let _ = self.run(OP_TIMEOUT, self.enforce_transfer_holds());
                    // The card is in again, so nobody has to wait for Android to say so.
                    let _ = self.let_go(&id, h.info_hash());
                }
                continue;
            }
            let next: BTreeMap<u32, FileStamp> = stamps.into_iter().map(|(i, (now, _))| (i, now)).collect();
            let new_file = next.keys().any(|i| !own.contains_key(i));
            self.meta.lock().update(&id, |m| {
                // A handle that was replaced meanwhile can be of another folder.
                if m.health.is_none() && m.gate.is_empty() && !m.check_first && self.owns_handle(&h) {
                    m.own = next;
                    m.own_seen_ms = at;
                    m.had.clear();
                }
            });
            // The tick saves the rest within half a minute.
            if new_file {
                self.save_meta();
            }
        }
        let there: HashSet<String> = self.handles().iter().map(|h| h.info_hash().as_string()).collect();
        self.own_in.lock().retain(|id, _| there.contains(id));
        looked
    }

    /// The included files that are there and not whole, by size and date, with their full length, and how many files were
    /// looked at for it.
    fn unfinished_stamps(&self, h: &Handle20, stats: &TorrentStats) -> (BTreeMap<u32, (FileStamp, u64)>, usize) {
        let folder = h.output_folder().to_path_buf();
        let whole = |i: usize, len: u64| stats.file_progress.get(i).is_some_and(|held| *held >= len);
        let files: Vec<(u32, PathBuf, u64)> = included_indices(h)
            .into_iter()
            .filter(|(i, _, len)| !whole(*i, *len))
            .map(|(i, name, len)| (i as u32, folder.join(name), len))
            .collect();
        let looks = files.len();
        let stamps = files
            .into_iter()
            .filter_map(|(i, path, len)| match stat_path(&path) {
                OnDisk::Present(now) => Some((i, (now, len))),
                _ => None,
            })
            .collect();
        (stamps, looks)
    }

    /// The unfinished files that are there and that Maglev doesn't know as its own.
    fn strange_files(&self, id: &str, h: &Handle20, stats: &TorrentStats) -> Vec<u32> {
        let (own, seen, closed) = self.meta.lock().get(id).map(|m| (m.own.clone(), m.own_seen_ms, m.closed_at_ms)).unwrap_or_default();
        self.unfinished_stamps(h, stats)
            .0
            .into_iter()
            .filter(|(i, (now, len))| now.size > 0 && !is_own(now, own.get(i), seen, closed, *len))
            .map(|(i, _)| i)
            .collect()
    }

    /// Tries again to load the torrents whose card refused the last load. Their row shows that error, so Kotlin, which asks
    /// for the ones that only wait, leaves them out.
    pub(super) fn settle_failed_loads(self: &Arc<Self>) {
        let ids: Vec<String> = self.meta.lock().data.torrents.iter()
            .filter(|(_, m)| waits_for_storage(m) && m.last_error.is_some())
            .map(|(id, _)| id.clone())
            .collect();
        if ids.is_empty() || self.shutting_down.load(Ordering::SeqCst) || self.reloading.swap(true, Ordering::SeqCst) {
            return;
        }
        let me = self.clone();
        self.handle.spawn_blocking(move || {
            let _reset = ScanReset(&me.reloading);
            for id in ids {
                if let Ok((id, hash)) = Self::parse_id(&id) {
                    let _ = me.let_go(&id, hash);
                }
            }
        });
    }

    /// Retry on a torrent whose files were to be read first and were not: it waits again, so that `let_go` begins anew.
    pub(super) fn wait_for_reading(&self, id: &str, hash: Id20) {
        if self.find(hash).is_none() || self.read_in.lock().contains_key(id) {
            return;
        }
        self.meta.lock().update(id, |m| {
            if m.check_first && m.health.is_none() && m.last_error.is_some() {
                hold_for_storage(m, Shut::Card);
            }
        });
    }

    /// Retry on a torrent outside the session. It is loaded with the same questions as one that waited for its folder.
    pub(super) fn retry_outside(self: &Arc<Self>, id: &str, hash: Id20) -> Result<(), EngineError> {
        let known = self.meta.lock().get(id).is_some_and(|m| m.host_ticket.is_none() && m.pending.is_none());
        if !known || self.session.deferred_is_recheck(id) != Some(false) {
            return self.retry_saved(id, hash, None);
        }
        let folder = self.session.deferred_folders().into_iter().find(|(key, _)| key == id).map(|(_, folder)| folder);
        match self.go_on_held(id, hash, folder)? {
            LetGo::Goes => Ok(()),
            LetGo::Waits(why) => Err(shut_error(why)),
            LetGo::NotYet => Err(being_read()),
        }
    }

    /// Starts a stopped torrent in librqbit after an error. One with files still to be judged is only read again, stopped:
    /// the gate says whether it may run.
    pub(super) async fn start_after_error(&self, id: &str, h: &Handle20) -> Result<(), String> {
        if !self.meta.lock().get(id).is_some_and(|m| m.check_first || !m.gate.is_empty()) {
            return self.session.unpause(h).await.map_err(|e| format!("{e:#}"));
        }
        let had = files_with_data(&self.session_dir, id, h.output_folder());
        self.meta.lock().update(id, |m| remember_had(m, had));
        self.save_meta();
        self.session.check_again(h).map_err(|e| format!("{e:#}"))
    }

    /// The torrent's folder is still closed. Asked every few seconds, so it is saved only when it is news.
    pub(super) fn still_waits(&self, id: &str, why: Shut, h: Option<&Handle20>) {
        let access = why == Shut::Access;
        let news = self.meta.lock().update(id, |m| {
            // What an earlier load was refused for says nothing while the folder is closed.
            let refused = waits_for_storage(m) && m.last_error.take().is_some();
            if super::gate::to_be_read(m) {
                hold_for_storage(m, why);
                return true;
            }
            waits_for_storage(m) && (std::mem::replace(&mut m.access_off, access) != access || refused)
        });
        if news == Some(true) {
            self.save_meta();
        }
        if let Some(h) = h {
            self.note_closed_files(id, h);
        }
    }

    /// Lets go of a torrent that waits for its folder, in the session or outside it, if the folder is really open. Its
    /// files are looked at without a lock, and what was seen counts only if the folder was open the whole time. Where that
    /// isn't enough to tell whose a file is, everything is read again first and the gate decides (`run_gates`).
    pub(super) fn let_go(self: &Arc<Self>, id: &str, hash: Id20) -> Result<LetGo, EngineError> {
        self.reject_if_in_a_move(id)?;
        if self.must_go_back_first(id) {
            return Ok(LetGo::NotYet);
        }
        let outside = self.session.deferred_folders().into_iter().find(|(key, _)| key == id).map(|(_, folder)| folder);
        let Some(h) = self.find(hash).filter(|_| outside.is_none()) else {
            return self.go_on_held(id, hash, outside);
        };
        let folder = h.output_folder().to_path_buf();
        let stay = crate::folder_access::stay_of(&folder);
        if let Some(why) = shut(&folder) {
            self.still_waits(id, why, Some(&h));
            return Ok(LetGo::Waits(why));
        }
        let check_first = self.meta.lock().get(id).is_some_and(|m| m.check_first);
        if matches!(rq_state(&h.stats()), RqState::Initializing { .. }) && !Session::recheck_ready(&h) {
            // A short check has ended by then, and nothing else waits for it.
            let _ = self.run(Duration::from_secs(2), h.wait_until_initialized());
        }
        let stats = h.stats();
        let rq = rq_state(&stats);
        // A check that a pause cut off stays where it was, and has read nothing that counts.
        let cut_off = matches!(rq, RqState::Initializing { .. }) && Session::recheck_ready(&h);
        let stopped = cut_off || matches!(rq, RqState::Paused | RqState::Error);
        if !stopped {
            // Being checked, or not stopped yet: asked about again soon.
            return Ok(LetGo::NotYet);
        }
        // A file that was still to be judged and is gone is asked about as gone.
        let look = || {
            let known: Vec<u32> = self.meta.lock().get(id)
                .map(|m| m.gate.iter().chain(&m.had).chain(&m.lost_files).copied().collect()).unwrap_or_default();
            let mut gone = self.missing_files_now(id, &h);
            gone.extend(self.still_gone(id, &h, &known));
            gone.sort_unstable();
            gone.dedup();
            gone
        };
        let mut gone = look();
        if !gone.is_empty() {
            // While Android takes a card away its folder can be there for a moment with nothing in it.
            std::thread::sleep(LOOK_AGAIN);
            gone = look();
        }
        let whole = rq == RqState::Paused && !check_first && real_finished(&h, &stats);
        let mut turned = if whole { TurnedUp::default() } else { self.turned_up(id, &h, &stats) };
        if !whole {
            // The list is not there after a card was pulled out, and it can be of a card that was already back.
            turned.look.extend(self.strange_files(id, &h, &stats));
            turned.check |= !turned.look.is_empty();
        }
        if !turned.theirs.is_empty() {
            // The check leaves a file with data and no right piece as it is, so all are judged together. Only a file that
            // is too long can't be checked: the question then names every file that may be somebody else's.
            if gone.is_empty() && longer_file_in(&folder, &included_files(&h)) {
                turned.theirs.append(&mut turned.look);
            } else {
                turned.look.append(&mut turned.theirs);
                turned.check = true;
            }
        }
        turned.check |= rq == RqState::Error || cut_off || check_first;
        turned.check &= turned.theirs.is_empty();
        let had = if turned.check { files_with_data(&self.session_dir, id, &folder) } else { Vec::new() };
        if turned.check {
            // Files that held checked pieces before: with none left now, somebody has put another file there.
            let only = h.only_files();
            turned.look.extend(had.iter().copied()
                .filter(|i| only.as_ref().is_none_or(|o| o.contains(&(*i as usize)))));
            // A ticked file that Maglev never took is asked about too. The storage writes nothing to it meanwhile.
            turned.look.extend(self.not_ours(id, &h).into_iter()
                .filter(|i| only.as_ref().is_none_or(|o| o.contains(i))).map(|i| i as u32));
            turned.look.sort_unstable();
            turned.look.dedup();
            // There is nothing to ask about at a name that nothing has.
            let absent = self.still_gone(id, &h, &turned.look);
            turned.look.retain(|i| !absent.contains(i));
        }
        // A check gives every file the torrent's length, and a longer one would lose its end.
        // With files gone that question comes first. The check follows the answer, and `check_first` keeps the torrent stopped.
        let reads = turned.check && gone.is_empty();
        let longer = reads && longer_file_in(&folder, &included_files(&h));
        if let Some(why) = shut(&folder) {
            self.still_waits(id, why, None);
            return Ok(LetGo::Waits(why));
        }
        if crate::folder_access::stay_of(&folder) != stay {
            return Ok(LetGo::NotYet);
        }
        // Keeps the planner, a recheck and a removal away until the check runs.
        let mut reserved = None;
        let mut failed = longer.then(longer_saved_file_error);
        {
            let _tick = self.run(OP_TIMEOUT, self.tick_lock.lock())?;
            self.reject_if_moving(id)?;
            let mut meta = self.meta.lock();
            if self.admitting.lock().contains_key(id) || !self.owns_handle(&h) || !meta.get(id).is_some_and(|m| waits_for_storage(m) || self.reads_anew_soon(id, &h, m)) {
                return Ok(LetGo::NotYet);
            }
            meta.update(id, |m| {
                m.access_off = false;
                m.closed_files = None;
                m.stalled_since_ms = None;
                m.health = None;
                if !turned.theirs.is_empty() {
                    m.health = Some(HEALTH_FILES_MISMATCH.to_string());
                    m.mismatch.extend(turned.theirs.iter().copied());
                    m.mismatch.sort_unstable();
                    m.mismatch.dedup();
                } else if longer {
                    let e = longer_saved_file_error();
                    m.last_error = Some(ErrorInfo { code: e.code, message: e.message });
                } else if reads {
                    m.last_error = None;
                }
                if turned.check {
                    // Also with a file that is too long: the others are still to be asked about once it is gone.
                    m.check_first = true;
                    add_to_gate(m, turned.look.iter().copied());
                    remember_had(m, had);
                }
                if gone.is_empty() {
                    m.lost_files.clear();
                    let before = m.tag_before.take();
                    m.health = m.health.take().or(before);
                } else {
                    ask_about_lost(m, &gone);
                }
                if m.health.is_some() {
                    m.queued = false;
                    if m.paused_by.as_deref() == Some(HEALTH_STORAGE_UNAVAILABLE) {
                        m.paused_by = m.health.clone();
                    }
                }
            });
            if reads && !longer {
                self.read_in.lock().insert(id.to_string(), stay);
                self.gate_looks.lock().remove(id);
                reserved = Some(super::add::AdmissionGuard::new(self, id));
            }
        }
        if reserved.is_some() {
            // The check deletes the record of checked pieces first. An end in between must leave the lists that take its place.
            self.save_meta();
            if let Err(e) = self.run(OP_TIMEOUT, async { self.session.check_again(&h) })? {
                let (code, message) = classify_runtime_error(&format!("{e:#}"));
                warn!("could not check {id} again: {e:#}");
                let why = shut(&folder);
                self.read_in.lock().remove(id);
                self.meta.lock().update(id, |m| match why {
                    Some(why) => hold_for_storage(m, why),
                    None => m.last_error = Some(ErrorInfo { code, message: message.clone() }),
                });
                failed = Some(EngineError::new(code, message)).filter(|_| why.is_none());
            }
        }
        drop(reserved);
        self.save_meta();
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        failed.map_or(Ok(LetGo::Goes), Err)
    }

    /// Recheck must still own the handle when it publishes these stamps.
    pub(super) fn save_file_snapshot(&self, id: &str, stamps: &BTreeMap<u32, FileStamp>) {
        self.note_proven(id, stamps, false);
        let mut store = self.filehealth.lock();
        store.set(id, stamps);
        if let Err(e) = store.save() {
            warn!("could not save the file snapshot: {e}");
        }
    }

    /// Brings the snapshot in line after Maglev changed files itself (Remove file or Move), but only for
    /// a torrent that already has one. A snapshot describes a finished torrent: when the change left it
    /// unfinished (removing a file clears the pieces it shares with its neighbours, so the neighbours
    /// are downloaded and rewritten again) the snapshot is dropped, and the tick takes a new one on the
    /// next finished edge. Otherwise our own rewrites would show up as "Files changed".
    pub(super) fn refresh_file_snapshot(&self, id: &str, h: &Handle20) {
        let has = self.filehealth.lock().has(id);
        if !has {
            return;
        }
        let stats = h.stats();
        if real_finished(h, &stats) && matches!(rq_state(&stats), RqState::Live | RqState::Paused) {
            self.snapshot_files(id, h);
        } else {
            self.forget_file_snapshot(id);
        }
    }

    pub(super) fn forget_file_snapshot(&self, id: &str) {
        let mut store = self.filehealth.lock();
        if store.remove(id) {
            if let Err(e) = store.save() {
                warn!("could not save the file snapshot: {e}");
            }
        }
    }

    pub(super) fn set_meta_health(&self, id: &str, tag: Option<&str>) {
        self.meta.lock().update(id, |m| {
            // A different hold may have arrived during the recheck. File
            // cleanup, including ClearMissing, cannot release that owner.
            if !scan_owns(m.health.as_deref()) {
                return;
            }
            m.health = tag.map(str::to_string);
            if tag != Some(HEALTH_FILES_MISSING) {
                m.lost_files.clear();
                m.had.clear();
                m.missing.clear();
            }
        });
        self.save_meta();
    }

    /// A scan's verdict, written only if it still describes the torrent. A Recheck or Pick a folder forgets
    /// the torrent and adds it back (a new handle) under the tick lock, then clears the tag; a verdict on the
    /// old handle would undo that. Holding the tick lock here, the handle is either still the one judged (no
    /// re-add has started) or a new one (the verdict is dropped). The tag must also be the one the scan read.
    /// Lock order: tick lock, then the session's handle lookup, then the meta lock; no file work.
    async fn set_health_if_current(
        &self,
        id: &str,
        judged: &Handle20,
        read: Option<&str>,
        tag: Option<&str>,
    ) -> bool {
        let _tick = self.tick_lock.lock().await;
        let same_handle = self.find(judged.info_hash()).is_some_and(|cur| Arc::ptr_eq(&cur, judged));
        if !same_handle {
            return false;
        }
        let mut written = false;
        self.meta.lock().update(id, |m| {
            if m.health.as_deref() != read {
                return;
            }
            m.health = tag.map(str::to_string);
            if tag != Some(HEALTH_FILES_MISSING) {
                m.lost_files.clear();
                m.missing.clear();
            }
            written = true;
        });
        drop(_tick);
        if written {
            self.save_meta();
        }
        written
    }

    /// Holds a torrent for the access to its folder, under the same conditions as a verdict of the scan.
    async fn hold_for_access_if_current(&self, id: &str, judged: &Handle20) -> bool {
        let mut held = false;
        {
            let _tick = self.tick_lock.lock().await;
            if !self.find(judged.info_hash()).is_some_and(|cur| Arc::ptr_eq(&cur, judged)) {
                return false;
            }
            self.meta.lock().update(id, |m| {
                if scan_owns(m.health.as_deref()) {
                    hold_for_access(m);
                    held = true;
                }
            });
        }
        if held {
            self.save_meta();
            self.tick_soon().await;
        }
        held
    }

    /// The ones of `files` that the torrent downloads and that are not in its folder.
    pub(super) fn still_gone(&self, id: &str, h: &Handle20, files: &[u32]) -> Vec<u32> {
        let only = h.only_files();
        let mut gone = gone_of(&self.session_dir, id, h.output_folder(), files);
        gone.retain(|i| only.as_ref().is_none_or(|o| o.contains(&(*i as usize))));
        gone
    }

    /// The files found gone at engine start, while the torrent still waits for the user's choice, or for its folder first.
    pub(super) fn lost_files(&self, id: &str) -> Vec<u32> {
        self.meta
            .lock()
            .get(id)
            .filter(|m| m.health.as_deref() == Some(HEALTH_FILES_MISSING) || waits_for_storage(m))
            .map(|m| m.lost_files.iter().chain(&m.had).copied().collect())
            .unwrap_or_default()
    }

    /// `scan_file_health()`: looks at the files of every torrent and sets or clears
    /// `files_missing` and `files_changed`. Returns how many torrents changed. Scans never overlap.
    pub async fn scan_file_health(&self) -> usize {
        if self.scanning.swap(true, Ordering::SeqCst) {
            return 0;
        }
        let _reset = ScanReset(&self.scanning);
        let mut changed = 0;
        for h in self.handles() {
            if self.shutting_down.load(Ordering::SeqCst) {
                break;
            }
            let id = h.info_hash().as_string();
            if self.scan_one(&id, &h).await {
                changed += 1;
            }
        }
        changed
    }

    pub(super) async fn scan_one(&self, id: &str, h: &Handle20) -> bool {
        if self.moves.lock().contains_key(id) {
            return false;
        }
        let health = match self.meta.lock().get(id) {
            Some(m) => m.health.clone(),
            None => return false,
        };
        // Storage and no-peers tags belong to other owners.
        if !scan_owns(health.as_deref()) {
            return false;
        }
        let stats = h.stats();
        self.look_at_unticked(id, h);
        if matches!(self.look_at_dates(id, h, &stats).await, super::changed::Looked::Asked) {
            self.tick_soon().await;
            return true;
        }
        let Some((probes, states)) = self.judge_files(id, h, &stats) else {
            return false;
        };
        // The stamps can't say this: they are dropped once the torrent isn't whole any more.
        let short = super::move_on::waits_for_answer(h, &stats).then_some(HEALTH_FILES_CHANGED);
        let found = rollup(&states).or(short);
        // Without the access a file can look gone that is still there, and no new one can be made. That is no reason to
        // give up its bytes, so the torrent waits and is looked at again once the folder opens.
        if found == Some(HEALTH_FILES_MISSING) && crate::folder_access::must_wait_lately(h.output_folder()) {
            return self.hold_for_access_if_current(id, h).await;
        }
        for p in probes
            .iter()
            .filter(|p| p.included && !p.padding && p.on_disk == OnDisk::Absent)
        {
            if let Err(e) = h.close_file(p.index as usize) {
                warn!("could not close the handle of file {}: {e:#}", p.index);
            }
        }
        let missing: Vec<u32> = states
            .iter()
            .filter(|(_, s)| *s == FileState::Missing)
            .map(|(i, _)| *i)
            .collect();
        // Files this scan couldn't look at: a file counted as gone before stays counted only if it is one of these.
        let unknown: Vec<u32> = probes
            .iter()
            .filter(|p| p.included && !p.padding && p.on_disk == OnDisk::Unknown)
            .map(|p| p.index)
            .collect();
        match health_change(health.as_deref(), found) {
            HealthChange::Keep => {
                // Still missing: the count is what this scan found, so a file that went since the last scan joins it
                // and one that was put back leaves it.
                if health.as_deref() == Some(HEALTH_FILES_MISSING) && found == Some(HEALTH_FILES_MISSING) {
                    self.remember_missing(id, &missing, &unknown);
                }
                false
            }
            HealthChange::Set(tag) => {
                if !self.set_health_if_current(id, h, health.as_deref(), Some(tag)).await {
                    return false;
                }
                if tag == HEALTH_FILES_MISSING {
                    self.remember_missing(id, &missing, &unknown);
                }
                self.tick_soon().await;
                true
            }
            HealthChange::ClearChanged => {
                if !self.set_health_if_current(id, h, health.as_deref(), None).await {
                    return false;
                }
                self.tick_soon().await;
                true
            }
            HealthChange::ClearMissing => {
                // Every missing file is back. Check the torrent again, then let the planner resume it.
                let rechecked =
                    tokio::time::timeout(DELETE_TIMEOUT, self.recheck_async(id, h.info_hash(), h, None, None, false)).await;
                match rechecked {
                    Ok(Ok(())) => {
                        self.set_meta_health(id, None);
                        self.tick_soon().await;
                        true
                    }
                    _ => {
                        warn!("could not recheck {id} after its files came back");
                        false
                    }
                }
            }
        }
    }

    /// Counts files found gone while `files_missing` holds the torrent, so the snapshot can say how many ("2 files
    /// missing") for files deleted while Maglev was open too. Only the count (`missing`) is written, never
    /// `lost_files`, and only while the tag still holds: a Recheck that cleared it must not get the count back.
    /// `unknown` are the files the scan couldn't look at (see `refresh_missing`).
    pub(super) fn remember_missing(&self, id: &str, missing: &[u32], unknown: &[u32]) {
        let mut changed = false;
        self.meta.lock().update(id, |m| {
            changed = refresh_missing(m, missing, unknown);
        });
        if changed {
            self.save_meta();
        }
    }

    /// `nativeScanFileHealth`: one scan now (Kotlin calls it when the app comes to the front).
    pub fn scan_file_health_now(&self) -> Result<ScanResult, EngineError> {
        let changed = self.run(DELETE_TIMEOUT, self.scan_file_health())?;
        Ok(ScanResult { changed })
    }

    /// `nativeFileHealth`: the state of every included file. A torrent that can't be judged right now
    /// (checking, nothing downloaded yet, folder not readable) reports every file `ok`.
    pub fn file_health(&self, id: &str) -> Result<FileHealthReport, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        if self.moves.lock().contains_key(&id) {
            return Err(EngineError::new(
                ErrorCode::InvalidState,
                "This torrent is moving. Wait for the move to finish.",
            ));
        }
        let stats = h.stats();
        let states: Vec<(u32, FileState)> = match self.judge_files(&id, &h, &stats) {
            Some((_, states)) => states,
            None => self
                .probe_files(&h, &stats)
                .iter()
                .filter(|p| p.included && !p.padding)
                .map(|p| (p.index, FileState::Ok))
                .collect(),
        };
        Ok(FileHealthReport {
            files: states
                .into_iter()
                .map(|(index, state)| FileHealthEntry { index, state })
                .collect(),
        })
    }

    /// `nativeSetHealth`: `tag` is a health tag, or `""` to clear it.
    /// Clearing `storage_full` goes through the resume admission like a Resume: without room for this torrent and the
    /// other writers on its volume the tag stays and the answer says `held`. Kotlin's free-space poll asks only for
    /// torrents that fit together; this check, under the admission lock, is what makes that hold when a resume or
    /// another clear lands between its reading and this call.
    pub fn set_health(self: &Arc<Self>, id: &str, tag: &str) -> Result<Admitted, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let reads = |m: &TorrentMeta| self.find(hash).is_some_and(|h| self.reads_anew_soon(&id, &h, m));
        if tag.trim().is_empty() && self.meta.lock().get(&id).is_some_and(|m| waits_for_storage(m) || reads(m)) {
            return self.let_go(&id, hash).map(|_| Admitted::GO);
        }
        // A moving torrent is paused by the move and its files are being copied. Clearing a full disk
        // here would restart it in the middle of the copy (the copy frees space on the source).
        self.reject_if_moving(&id)?;
        let tag = tag.trim();
        if !tag.is_empty() && !is_health_tag(tag) {
            return Err(EngineError::new(
                ErrorCode::InvalidArgument,
                "That isn't a known health state",
            ));
        }
        if tag.is_empty() && self.must_go_back_first(&id) {
            return Err(EngineError::internal("This torrent is changing. Try again in a moment."));
        }
        // Recheck removes and replaces the handle under the tick lock. Look it up only
        // after that handoff, and keep the lock through any disk-error restart so a tick
        // cannot restore the old error. Lock order is tick, admission, then metadata.
        let clear_lock = if tag.is_empty() {
            let tick = self.run(OP_TIMEOUT, self.tick_lock.lock())?;
            self.reject_if_moving(&id)?;
            Some(tick)
        } else {
            None
        };
        let h = self.find(hash);
        let admission = (tag.is_empty() || tag == HEALTH_STORAGE_FULL).then(|| self.downloads.admission());
        let clearing_full = {
            let mut meta = self.meta.lock();
            if !meta.contains(&id) {
                match &h {
                    Some(hh) => meta.insert(&id, default_meta(hh, now_secs())),
                    None => return Err(EngineError::not_found()),
                }
            }
            tag.is_empty() && meta.get(&id).is_some_and(|m| m.health.as_deref() == Some(HEALTH_STORAGE_FULL))
        };
        if clearing_full {
            // A failed re-add can leave the row without a handle. No destination or
            // remaining byte count is available to justify lifting its hold.
            let Some(hh) = &h else {
                return Ok(Admitted { held: true, for_others: false });
            };
            let room = self.torrent_resume_room(&id, hh);
            if room.held {
                return Ok(room);
            }
        }
        // Files that are still gone keep their question, and so does a torrent that isn't loaded, because nobody can look then.
        if tag.is_empty() && self.meta.lock().get(&id).is_some_and(|m| m.health.as_deref() == Some(HEALTH_FILES_MISSING)) {
            let gone = h.as_ref().map(|hh| self.missing_files_now(&id, hh));
            if gone.as_ref().is_none_or(|gone| !gone.is_empty()) {
                if let Some(gone) = gone {
                    self.meta.lock().update(&id, |m| ask_about_lost(m, &gone));
                    self.save_meta();
                }
                return Ok(Admitted::GO);
            }
        }
        let previous: Option<String> = self
            .meta
            .lock()
            .update(&id, |m| {
                m.access_off = false;
                // Android says twice that a card goes, and the first look at the files counts.
                if tag != HEALTH_STORAGE_UNAVAILABLE {
                    m.closed_files = None;
                } else if !waits_for_storage(m) {
                    forget_closed(m);
                }
                let before = m.health.take();
                m.health = if tag.is_empty() { None } else { Some(tag.to_string()) };
                // The room is back: whatever error the hold sat on must not keep the planner off the torrent now,
                // or it would never start again. One that still applies comes back when it runs.
                if tag.is_empty() && before.as_deref() == Some(HEALTH_STORAGE_FULL) {
                    m.last_error = None;
                }
                if tag.is_empty() && before.as_deref() == Some(HEALTH_FILES_MISSING) {
                    m.lost_files.clear();
                    m.missing.clear();
                }
                // Keep trying (and any health change) starts the stall clock over.
                m.stalled_since_ms = None;
                before
            })
            .flatten();
        drop(admission);

        if tag.is_empty() {
            match previous.as_deref() {
                Some(HEALTH_NO_PEERS) => self.restart_lookup(&id),
                Some(HEALTH_STORAGE_FULL) => {
                    if let Some(hh) = &h {
                        self.restart_after_disk_full(&id, hh)?;
                    }
                }
                _ => {}
            }
        } else if tag == HEALTH_NO_PEERS {
            if let Some(t) = self.pending_tasks.lock().remove(&id) {
                t.abort();
            }
        }
        self.save_meta();
        // Both passes take the tick lock themselves.
        drop(clear_lock);
        if tag.is_empty() {
            let _ = self.run(OP_TIMEOUT, self.tick_soon());
        } else {
            // Applying a hold must not fill any slot it frees.
            self.run(OP_TIMEOUT, self.enforce_transfer_holds())?;
            // Only now, stopped, does it change no file of its own any more.
            if let Some(hh) = h.as_ref().filter(|_| tag == HEALTH_STORAGE_UNAVAILABLE) {
                self.note_closed_files(&id, hh);
            }
        }
        Ok(Admitted::GO)
    }

    /// `nativeReleaseToHealth`: hands a user-paused torrent with a storage health tag (SD card gone, disk full)
    /// back to that tag without starting it. Storage coming back then starts it by itself, as if the user had
    /// never paused it. A plain resume can't do this: it refuses while the card is gone, and it treats a full
    /// disk as freed. Any other torrent is left as it is. The value says whether the torrent was handed back.
    pub fn release_to_health(&self, id: &str) -> Result<bool, EngineError> {
        let (id, _) = Self::parse_id(id)?;
        let released = self
            .meta
            .lock()
            .update(&id, |m| {
                let storage = matches!(
                    m.health.as_deref(),
                    Some(HEALTH_STORAGE_FULL) | Some(HEALTH_STORAGE_UNAVAILABLE)
                );
                if storage && m.paused_by.as_deref() == Some(PAUSED_BY_USER) {
                    m.paused_by = m.health.clone();
                    m.queued = false;
                    true
                } else {
                    false
                }
            })
            .unwrap_or(false);
        if released {
            self.save_meta();
            let _ = self.run(OP_TIMEOUT, self.tick_soon());
        }
        Ok(released)
    }

    /// Starts a magnet's metadata lookup again with a fresh ten minute clock. Not for one the user paused: it never
    /// gives up, so the hourly retry would leave it looking without end. Resume starts its lookup (`resume_with`).
    pub(super) fn restart_lookup(self: &Arc<Self>, id: &str) {
        let mut failed = false;
        let pending = self
            .meta
            .lock()
            .update(id, |m| {
                if m.paused_by.as_deref() == Some(PAUSED_BY_USER) {
                    return None;
                }
                m.resolving_since_ms = Some(now_ms());
                if let Some(p) = m.pending.as_mut() {
                    failed = p.error.take().is_some();
                }
                m.pending.clone()
            })
            .flatten();
        if let Some(p) = pending {
            // A lookup writes its error last, so one that failed is over even while its task is still registered.
            let running = !failed && self.pending_tasks.lock().contains_key(id);
            if !running {
                self.spawn_pending(id.to_string(), p);
            }
        }
    }

    /// A torrent that librqbit stopped with a write error needs a restart once the space is back.
    /// A user-paused or seed-limit stopped one stays as it is until the user resumes it.
    fn restart_after_disk_full(&self, id: &str, h: &Handle20) -> Result<(), EngineError> {
        // A torrent the user paused, or a finished one stopped by a seed limit or "Stop when done", stays as it is:
        // restarting it would download or share against the user's choice.
        let held = self
            .meta
            .lock()
            .get(id)
            .map(|m| matches!(m.paused_by.as_deref(), Some(PAUSED_BY_USER) | Some(PAUSED_BY_SEED_LIMIT)))
            .unwrap_or(false);
        // A move owns the torrent until it ends; the move's re-add starts it again.
        let moving = self.moves.lock().contains_key(id);
        if rq_state(&h.stats()) != RqState::Error || held || moving {
            return Ok(());
        }
        let restarted = self.run(OP_TIMEOUT, async {
            let r = self.start_after_error(id, h).await;
            if r.is_ok() {
                self.repause_if_held(id, h).await;
            }
            r
        })?;
        if let Err(e) = restarted {
            let (code, message) = classify_runtime_error(&e);
            warn!("could not restart {id} after the disk had space again: {e}");
            self.meta.lock().update(id, |m| {
                if code == ErrorCode::DiskFull {
                    m.health = Some(HEALTH_STORAGE_FULL.to_string());
                } else {
                    m.last_error = Some(ErrorInfo { code, message });
                }
            });
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn storage_poll_cannot_release_a_recheck_without_a_handle() {
        let base = std::env::temp_dir().join(format!("maglev-health-recheck-{}-{}", std::process::id(), now_ms()));
        let session = base.join("session");
        let dl = base.join("dl");
        std::fs::create_dir_all(&session).unwrap();
        std::fs::create_dir_all(&dl).unwrap();
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
        let path = base.join("local.torrent");
        std::fs::write(
            &path,
            b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee",
        )
        .unwrap();
        let id = engine.add_torrent(&path.to_string_lossy(), r#"{"paused":true}"#).unwrap().id;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        // Stop at Recheck's delete boundary. A failed re-add leaves exactly this state
        // when the delayed poll acquires the tick lock, without relying on thread timing.
        engine.run(OP_TIMEOUT, async {
            let _tick = engine.tick_lock.lock().await;
            engine.meta.lock().update(&id, control::hold_for_room).unwrap();
            engine.session.delete(TorrentIdOrHash::Hash(hash), false).await.unwrap();
        }).unwrap();
        assert!(engine.find(hash).is_none());
        let room = engine.set_health(&id, "").unwrap();
        let held = engine.meta.lock().get(&id).map(|m| (m.health.clone(), m.paused_by.clone(), m.queued));
        let _ = engine.shutdown();
        let _ = std::fs::remove_dir_all(&base);
        assert!(room.held);
        assert!(!room.for_others);
        assert_eq!(held, Some((Some(HEALTH_STORAGE_FULL.into()), Some(HEALTH_STORAGE_FULL.into()), false)));
    }
}
