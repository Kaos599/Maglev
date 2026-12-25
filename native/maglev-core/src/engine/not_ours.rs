//! Files of a torrent that Maglev never took: left out at the add, or answered with Skip them. What is at their names is
//! the person's, now or later, so it is never written, moved or deleted. librqbit keeps the record and the bytes of
//! pieces such a file shares with a wanted one (hunk 36 in its MAGLEV_PATCH.md).

use super::*;
use crate::takeover::Layout;
use librqbit::maglev_not_ours::{dir_in, forget, read_record, write_record};
use std::os::unix::fs::MetadataExt;

/// The files an add leaves out.
pub(super) fn left_out(files: impl Iterator<Item = usize>, only_files: Option<&[usize]>) -> Vec<usize> {
    files.filter(|i| only_files.is_some_and(|o| !o.contains(i))).collect()
}

/// A skipped file of a torrent from before there was a record. It is surely Maglev's only when it can't be a copy of
/// anything: it was changed after the add and holds nothing but what the pieces of its neighbours have for it, `head`
/// bytes at its start and `tail` at its end, with a hole or no end behind them. A whole file, one of an unknown age and
/// one on a storage without holes stay.
fn surely_ours(path: &Path, len: u64, head: u64, tail: u64, added_at: i64) -> bool {
    /// What a file system may add to the blocks of a file with a hole.
    const SLACK: u64 = 128 * 1024;
    let Ok(m) = std::fs::symlink_metadata(path) else { return false };
    if !m.is_file() || m.nlink() > 1 || added_at <= 0 || m.mtime() < added_at {
        return false;
    }
    let edges = head + tail;
    let on_disk = m.blocks() * 512;
    m.len() == 0
        || (m.len() == head && head < len)
        || (m.len() == len && on_disk > 0 && on_disk <= edges + SLACK && edges + 2 * SLACK < len)
}

/// Whether this is a folder in Maglev's own storage, where it keeps files until they are copied to a picked folder.
fn own_staging(folder: &Path) -> bool {
    let app = folder.starts_with("/data") || folder.to_string_lossy().contains("/Android/data/");
    app && folder.ancestors().any(|p| p.ends_with("files/Download/Staging") || p.ends_with("files/Staging"))
}

/// Gives every saved torrent without a record one, before librqbit opens a file, and drops the records of torrents that
/// are gone. One in a closed folder gets none yet: its files can't be told apart now, and without a record all of them
/// count as the person's (`NotOurs::open`).
///
/// A partly downloaded file with holes in it stays out of `surely_ours` on purpose. Another torrent app that goes on with
/// the same torrent in the same folder leaves exactly such a file. In Maglev's own folder no other app puts files.
pub(super) fn recover(session_dir: &Path, meta: &MetaStore) {
    let raw = match std::fs::read(session_dir.join("session.json")) {
        Ok(raw) => raw,
        Err(_) => return,
    };
    let Ok(db) = serde_json::from_slice::<serde_json::Value>(&raw) else { return };
    let Some(rows) = db.get("torrents").and_then(|t| t.as_object()) else { return };
    let mut known = HashSet::new();
    for row in rows.values() {
        let Some(id) = row["info_hash"].as_str().map(str::to_ascii_lowercase) else { return };
        let dir = dir_in(session_dir, &id);
        known.insert(id.clone());
        if let Ok(Some(record)) = read_record(&dir) {
            leave_other_unticked(session_dir, meta, &id, row["output_folder"].as_str(), &dir, record);
            continue;
        }
        let only: Option<Vec<usize>> =
            row["only_files"].as_array().map(|o| o.iter().filter_map(|i| i.as_u64()).map(|i| i as usize).collect());
        let Some(folder) = row["output_folder"].as_str().map(Path::new) else { continue };
        let layout = std::fs::read(session_dir.join(format!("{id}.torrent"))).ok().and_then(|b| Layout::on_disk(&b, session_dir, &id, folder));
        let Some(layout) = layout else { continue };
        if crate::folder_access::must_wait(folder) {
            continue;
        }
        let staged = own_staging(folder);
        let added_at = meta.get(&id).map_or(0, |m| m.added_at);
        let piece = layout.piece_len;
        let files = layout.files.iter().enumerate().filter(|(_, f)| !f.padding).map(|(i, _)| i);
        let record = left_out(files, only.as_deref())
            .into_iter()
            .filter(|i| {
                let f = &layout.files[*i];
                let end = f.offset + f.len;
                let head = ((piece - f.offset % piece) % piece).min(f.len);
                let tail = (end % piece).min(f.len);
                !staged && !surely_ours(&folder.join(&f.rel), f.len, head, tail, added_at)
            })
            .collect();
        if let Err(e) = write_record(&dir, &record) {
            warn!("could not save which files of {id} were skipped: {e}");
        }
    }
    for entry in std::fs::read_dir(session_dir.join("parts")).into_iter().flatten().flatten() {
        if entry.file_name().to_str().is_some_and(|id| !known.contains(id)) {
            let _ = forget(&entry.path());
        }
    }
}

/// Before librqbit opens a file: an unticked file that was deleted or replaced while Maglev was closed is the person's.
fn leave_other_unticked(
    session_dir: &Path, meta: &MetaStore, id: &str, folder: Option<&str>, dir: &Path, mut record: std::collections::BTreeSet<usize>,
) {
    let (Some(m), Some(folder)) = (meta.get(id).filter(|m| !m.unticked.is_empty()), folder.map(Path::new)) else { return };
    // Files put back by a move that was cut off, and files behind a closed folder, only look gone.
    if shut(folder).is_some() || !folder_scannable(folder) || crate::move_note::MoveNote::read(session_dir, id).is_some() {
        return;
    }
    let layout = std::fs::read(session_dir.join(format!("{id}.torrent"))).ok().and_then(|b| Layout::on_disk(&b, session_dir, id, folder));
    let Some(layout) = layout else { return };
    let before = record.len();
    record.extend(m.unticked.keys().map(|i| *i as usize).filter(|i| {
        layout.files.get(*i).is_some_and(|f| is_theirs(m, *i as u32, f.len, stat_path(&folder.join(&f.rel)), m.unticked_open))
    }));
    if record.len() > before {
        if let Err(e) = write_record(dir, &record) {
            warn!("could not save which unticked files of {id} are gone: {e}");
        }
    }
}

/// Whether what is at the name of an unticked file isn't the file Maglev last saw there. `open`: the torrent could write into
/// it since, for a piece the file shares with a wanted one.
fn is_theirs(m: &TorrentMeta, file: u32, len: u64, on_disk: OnDisk, open: bool) -> bool {
    use crate::file_health::{is_own, is_proven};
    match on_disk {
        OnDisk::Unknown => false,
        OnDisk::Absent => true,
        OnDisk::Present(now) => m.unticked.get(&file).is_some_and(|mark| {
            !is_proven(mark, &now) && !(open && is_own(&now, Some(mark), m.unticked_seen_ms, 0, len))
        }),
    }
}

/// Whether two files of a torrent have names that differ only in case. Android's shared storage has one file for both.
fn same_name(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// What an add downloads, without the second of two files that would be one on the storage: each would write over the other,
/// and the torrent would never stay whole. The first one is kept. `files`: index and path of each file.
pub(super) fn without_twins(files: &[(usize, &str)], only_files: Option<Vec<usize>>) -> Option<Vec<usize>> {
    let mut names = HashSet::new();
    let wanted = |i: &usize| only_files.as_ref().is_none_or(|o| o.contains(i));
    let twins: HashSet<usize> = files.iter().filter(|(i, _)| wanted(i)).filter(|(_, p)| !names.insert(p.to_lowercase())).map(|(i, _)| *i).collect();
    if twins.is_empty() {
        return only_files;
    }
    Some(files.iter().map(|(i, _)| *i).filter(|i| wanted(i) && !twins.contains(i)).collect())
}

impl MaglevEngine {
    /// Looks whether the unticked files of a torrent are still the ones Maglev left there. The names of the others are the
    /// person's from now on: never written, moved or deleted, and asked about when they are ticked again.
    pub(super) fn look_at_unticked(&self, id: &str, h: &Handle20) {
        let Some(only) = h.only_files() else { return };
        let stats = h.stats();
        if self.moves.lock().contains_key(id) || stats.file_progress.is_empty() || h.maglev_read_only() {
            return;
        }
        let (theirs, folder) = (h.maglev_not_ours(), h.output_folder().to_path_buf());
        if shut(&folder).is_some() || !folder_scannable(&folder) {
            return;
        }
        let files: Vec<(u32, u64, PathBuf)> = h
            .with_metadata(|m| {
                let files = m.file_infos.iter().enumerate();
                files
                    .filter(|(i, f)| !f.attrs.padding && !only.contains(i) && !theirs.contains(i))
                    .map(|(i, f)| (i as u32, f.len, folder.join(&f.relative_filename)))
                    .collect()
            })
            .unwrap_or_default();
        let Some(m) = self.meta.lock().get(id).cloned() else { return };
        if files.is_empty() && m.unticked.is_empty() {
            return;
        }
        let at = now_ms();
        let open = !stats.finished;
        let (mut left, mut next) = (std::collections::BTreeSet::new(), BTreeMap::new());
        for (i, len, path) in files {
            let on_disk = stat_path(&path);
            if is_theirs(&m, i, len, on_disk, open || m.unticked_open) {
                left.insert(i as usize);
            } else if let OnDisk::Present(now) = on_disk {
                next.insert(i, now);
            }
        }
        if !left.is_empty() {
            if let Err(e) = h.maglev_leave_files(&left) {
                warn!("could not save which unticked files of {id} are gone: {e:#}");
                return;
            }
        }
        let news = next != m.unticked;
        self.meta.lock().update(id, |m| {
            m.unticked = next;
            m.unticked_seen_ms = at;
            m.unticked_open = open;
        });
        if news {
            self.save_meta();
        }
    }

    /// The files that stay whatever happens to the torrent: the ones Maglev never took, and the ones a question is open
    /// about.
    pub(super) fn not_ours(&self, id: &str, h: &Handle20) -> HashSet<usize> {
        let mut files: HashSet<usize> = h.maglev_not_ours().into_iter().collect();
        if let Some(m) = self.meta.lock().get(id) {
            files.extend(m.gate.iter().chain(&m.mismatch).map(|i| *i as usize));
        }
        // What an unfinished move put in its new folder left its old name to whoever takes it.
        if let Some(note) = crate::move_note::MoveNote::read(&self.session_dir, id).filter(|n| !n.plan.stay && n.plan.from == h.output_folder()) {
            let _ = h.with_metadata(|m| {
                files.extend(m.file_infos.iter().enumerate().filter(|(_, f)| note.holds(&f.relative_filename)).map(|(i, _)| i));
            });
        }
        files
    }

    /// Makes the files of `included` that Maglev never took, with no lock held, so that taking them is short. True when one
    /// of them is there already. It has to be checked then, and asked about when it matches nothing, as at an add. Refused
    /// when such a file can't be opened for writing, and when nothing could be made or taken now.
    pub(super) fn make_files(&self, h: &Handle20, included: &HashSet<usize>) -> Result<bool, EngineError> {
        let wanted: std::collections::BTreeSet<usize> = h.maglev_not_ours().into_iter().filter(|i| included.contains(i)).collect();
        if wanted.is_empty() {
            return Ok(false);
        }
        let folder = h.output_folder().to_path_buf();
        let twin = h
            .with_metadata(|m| {
                let name = |i: &usize| m.file_infos.get(*i).map(|f| f.relative_filename.to_string_lossy().into_owned());
                wanted.iter().any(|w| included.iter().any(|i| i != w && name(i).zip(name(w)).is_some_and(|(a, b)| same_name(&a, &b))))
            })
            .unwrap_or(false);
        if twin {
            return Err(EngineError::new(
                ErrorCode::Unsupported,
                "Two of those files have the same name here. Pick only one of them.",
            ));
        }
        let there: Vec<String> = h
            .with_metadata(|m| {
                wanted
                    .iter()
                    .filter_map(|i| m.file_infos.get(*i))
                    .filter(|f| std::fs::symlink_metadata(folder.join(&f.relative_filename)).is_ok())
                    .map(|f| f.relative_filename.to_string_lossy().into_owned())
                    .collect()
            })
            .map_err(|_| EngineError::not_found())?;
        if foreign_file_in(&folder, &there, &can_open_for_write) {
            return Err(foreign_folder_error());
        }
        if there.len() < wanted.len() {
            // A torrent that only reads its files would never fill it.
            super::move_on::folder_is_read_only(h)?;
            // librqbit takes no other selection during its check, unless the torrent is added again for one that is there.
            if there.is_empty() && matches!(rq_state(&h.stats()), RqState::Initializing { .. }) {
                return Err(EngineError::internal("Couldn't change the file selection right now. Try again in a moment."));
            }
        }
        match h.maglev_make_files(&wanted) {
            Ok(taken) => Ok(!taken.is_empty()),
            Err(e) => {
                h.maglev_unmake_files();
                Err(make_error(h, &e))
            }
        }
    }

    /// The files of `included` that Maglev never took become its own. One that isn't there is made. Returns the ones that
    /// are there: they are asked about with whatever the torrent is asked about already, once they were checked.
    pub(super) fn take_files(&self, id: &str, h: &Handle20, included: &HashSet<usize>) -> Result<Vec<u32>, EngineError> {
        let wanted: std::collections::BTreeSet<usize> = h.maglev_not_ours().into_iter().filter(|i| included.contains(i)).collect();
        if wanted.is_empty() {
            return Ok(Vec::new());
        }
        let there = h.maglev_take_files(&wanted).map_err(|e| make_error(h, &e))?;
        let gate: Vec<u32> = there.iter().map(|i| *i as u32).collect();
        self.take_and_ask(id, h, &gate)?;
        Ok(gate)
    }

    /// Files that are there and wanted become Maglev's, and none of them is written before it was judged.
    pub(super) fn take_and_ask(&self, id: &str, h: &Handle20, there: &[u32]) -> Result<(), EngineError> {
        if there.is_empty() {
            return Ok(());
        }
        // Saved before the record lets them go: after a stop in between they are still asked about.
        self.meta.lock().update(id, |m| super::gate::add_to_gate(m, there.iter().copied()));
        self.save_meta();
        h.maglev_take_as_they_are(&there.iter().map(|i| *i as usize).collect())
            .map_err(|_| EngineError::internal("Couldn't add those files back right now. Try again in a moment."))
    }

    /// The torrent is about to go to another folder. Nothing there is Maglev's: what isn't wanted stays the person's, and
    /// what is wanted and there is checked and asked about, as at an add. A wanted file that isn't there is taken only once
    /// the torrent is saved with the new folder (`settle_elsewhere`), because until then its name is one in the old folder.
    pub(super) fn look_elsewhere(
        &self, id: &str, h: &Handle20, folder: &Path, wanted: &HashSet<usize>,
    ) -> Result<Elsewhere, EngineError> {
        let files: Vec<(u32, String, u64, bool)> = h
            .with_metadata(|m| {
                // The names there, which are not the ones here when one of the two is a card.
                let names = crate::disk_names::saved_or_planned(&self.session_dir, id, folder, &m.torrent_bytes);
                let there = Layout::from_torrent(&m.torrent_bytes).map(|l| l.named(&names));
                let named = |i: usize| there.as_ref().and_then(|l| l.files.get(i)).map(|f| f.rel.clone());
                let real = m.file_infos.iter().enumerate().filter(|(_, f)| !f.attrs.padding);
                real.map(|(i, f)| {
                    let name = named(i).unwrap_or_else(|| f.relative_filename.to_string_lossy().into_owned());
                    (i as u32, name, f.len, wanted.contains(&i))
                }).collect()
            })
            .map_err(|_| EngineError::not_found())?;
        let left = files.iter().filter(|f| !f.3).map(|f| f.0 as usize).collect();
        if let Err(e) = h.maglev_leave_files(&left) {
            // Without a record every skipped file counts as the person's.
            warn!("could not save which files of {id} were skipped: {e:#}");
        }
        let looked: Vec<(u32, String, u64)> = files.into_iter().filter(|f| f.3).map(|f| (f.0, f.1, f.2)).collect();
        let (_, there) = existing_in(folder, &looked, &can_open_for_write);
        let before = self.meta.lock().get(id).map(|m| m.gate.clone()).unwrap_or_default();
        let not_ours = h.maglev_not_ours();
        let other = Elsewhere { taken: there.iter().map(|i| *i as usize).filter(|i| not_ours.contains(i)).collect(), there, before };
        self.take_and_ask(id, h, &other.there).inspect_err(|_| self.stay_here(id, h, &other))?;
        Ok(other)
    }

    /// The other folder didn't work out.
    pub(super) fn stay_here(&self, id: &str, h: &Handle20, other: &Elsewhere) {
        if let Err(e) = h.maglev_leave_files(&other.taken) {
            warn!("could not save which files of {id} were skipped: {e:#}");
        }
        self.meta.lock().update(id, |m| m.gate.clone_from(&other.before));
        self.save_meta();
    }

    /// The torrent has its new folder. What was open about the files in the old one goes, together with their folder. The
    /// caller holds the tick lock, so the new question can't have been judged yet.
    pub(super) fn settle_elsewhere(
        &self, id: &str, old: &Handle20, new: &Handle20, other: Elsewhere, wanted: &HashSet<usize>,
    ) -> Result<(), EngineError> {
        self.meta.lock().update(id, |m| {
            m.gate = other.there;
            // What was noted about files in the old folder says nothing about these.
            m.had.clear();
            m.own.clear();
            m.own_seen_ms = 0;
            m.closed_files = None;
            m.closed_at_ms = 0;
            m.lost_files.clear();
            m.missing.clear();
            m.check_first = false;
            m.old_folder = Some(old.output_folder().to_string_lossy().into_owned());
            m.mismatch.clear();
            m.asked.clear();
            m.unticked.clear();
            m.kept_aside.clear();
            m.ready = None;
            if m.health.as_deref() == Some(HEALTH_FILES_MISMATCH) {
                m.health = None;
            }
            if m.paused_by.as_deref() == Some(HEALTH_FILES_MISMATCH) {
                m.paused_by = None;
                m.queued = true;
            }
        });
        self.forget_proven(id);
        self.read_in.lock().remove(id);
        // One that turned up since the look is asked about too.
        self.take_files(id, new, wanted)?;
        Ok(())
    }

    /// These files are not wanted any more and gone from the folder, so what comes to have their names is the person's.
    /// `files` with the ones that are still there is fine: those stay as they are.
    pub(super) fn leave_gone_files(&self, id: &str, h: &Handle20, files: impl Iterator<Item = usize>) {
        let folder = h.output_folder().to_path_buf();
        let Some(only) = h.only_files() else { return };
        let gone = |p: PathBuf| std::fs::symlink_metadata(p).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound);
        let files: Vec<usize> = files.collect();
        let left: std::collections::BTreeSet<usize> = h
            .with_metadata(|m| {
                files
                    .iter()
                    .copied()
                    .filter(|i| !only.contains(i) && m.file_infos.get(*i).is_some_and(|f| !f.attrs.padding && gone(folder.join(&f.relative_filename))))
                    .collect()
            })
            .unwrap_or_default();
        if let Err(e) = h.maglev_leave_files(&left) {
            warn!("could not save which files of {id} are gone: {e:#}");
        }
    }

    /// The torrent is gone for good, and so is what it kept of its skipped files.
    pub(super) fn forget_not_ours(&self, id: &str) {
        if let Err(e) = forget(&dir_in(&self.session_dir, id)) {
            warn!("could not delete the kept pieces of a removed torrent: {e}");
        }
    }
}

/// What `look_elsewhere` found and changed.
pub(super) struct Elsewhere {
    /// Wanted files that are there.
    there: Vec<u32>,
    /// The ones of them that weren't Maglev's.
    taken: std::collections::BTreeSet<usize>,
    /// What was asked about in the old folder.
    before: Vec<u32>,
}

fn make_error(h: &Handle20, e: &impl std::fmt::Display) -> EngineError {
    let (code, message) = classify_runtime_error(&format!("{e:#}"));
    crate::folder_access::refusal(h.output_folder(), EngineError::new(code, message))
}
