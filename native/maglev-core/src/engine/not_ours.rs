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

/// Gives every saved torrent without a record one, before librqbit opens a file, and drops the records of torrents that
/// are gone.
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
        if matches!(read_record(&dir), Ok(Some(_))) {
            continue;
        }
        let only: Option<Vec<usize>> =
            row["only_files"].as_array().map(|o| o.iter().filter_map(|i| i.as_u64()).map(|i| i as usize).collect());
        let layout = std::fs::read(session_dir.join(format!("{id}.torrent"))).ok().and_then(|b| Layout::from_torrent(&b));
        let (Some(layout), Some(folder)) = (layout, row["output_folder"].as_str()) else { continue };
        let folder = Path::new(folder);
        let closed = crate::folder_access::must_wait(folder);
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
                closed || !surely_ours(&folder.join(&f.rel), f.len, head, tail, added_at)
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

impl MaglevEngine {
    /// The files that stay whatever happens to the torrent: the ones Maglev never took, and the ones a question is open
    /// about.
    pub(super) fn not_ours(&self, id: &str, h: &Handle20) -> HashSet<usize> {
        let mut files: HashSet<usize> = h.maglev_not_ours().into_iter().collect();
        if let Some(m) = self.meta.lock().get(id) {
            files.extend(m.gate.iter().chain(&m.mismatch).map(|i| *i as usize));
        }
        files
    }

    /// Whether ticking `included` wants a file that Maglev never took and that is there now. It has to be checked, and
    /// asked about when it matches nothing, as at an add. Refused when a file can't be opened for writing.
    pub(super) fn wants_a_file_that_is_there(&self, h: &Handle20, included: &HashSet<usize>) -> Result<bool, EngineError> {
        let wanted: Vec<usize> = h.maglev_not_ours().into_iter().filter(|i| included.contains(i)).collect();
        let folder = h.output_folder().to_path_buf();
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
        Ok(!there.is_empty())
    }

    /// The files of `included` that Maglev never took become its own. One that isn't there is made. Returns the ones that
    /// are there: they have to be checked before anything is written, so the caller holds the torrent back.
    pub(super) fn take_files(&self, id: &str, h: &Handle20, included: &[usize]) -> Result<Vec<u32>, EngineError> {
        let mut there = std::collections::BTreeSet::new();
        for i in h.maglev_not_ours().into_iter().filter(|i| included.contains(i)) {
            let taken = h.maglev_take_file(i).map_err(|e| {
                let (code, message) = classify_runtime_error(&format!("{e:#}"));
                crate::folder_access::refusal(h.output_folder(), EngineError::new(code, message))
            })?;
            if !taken {
                there.insert(i);
            }
        }
        if there.is_empty() {
            return Ok(Vec::new());
        }
        let gate: Vec<u32> = there.iter().map(|i| *i as u32).collect();
        // Saved before the record lets them go: after a stop in between they are still asked about.
        self.meta.lock().update(id, |m| {
            m.gate = gate.clone();
            m.ready = None;
        });
        self.save_meta();
        h.maglev_take_as_they_are(&there)
            .map_err(|_| EngineError::internal("Couldn't add those files back right now. Try again in a moment."))?;
        Ok(gate)
    }

    /// The torrent is gone for good, and so is what it kept of its skipped files.
    pub(super) fn forget_not_ours(&self, id: &str) {
        if let Err(e) = forget(&dir_in(&self.session_dir, id)) {
            warn!("could not delete the kept pieces of a removed torrent: {e}");
        }
    }
}
