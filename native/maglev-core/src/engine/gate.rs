//! The gate between librqbit's check and the first byte written: files of Maglev's own that were in the torrent's
//! folder when it was added are judged once the check has ended, and the torrent waits for the user's answer when
//! some of them match nothing. Without it librqbit writes the torrent's pieces over them as soon as it starts.

use super::*;

/// What the check made of the files that were there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct GateVerdict {
    /// Files whose every byte was verified.
    pub ready: u32,
    /// Files with data in them and no verified piece: somebody else's file of the same name, or a piece's worth
    /// of damage that spoils the only piece they can be checked on.
    pub mismatch: Vec<u32>,
}

/// Judges `gate` (file indices) from per-file verified bytes. A file with some verified bytes matches, whole or
/// partial: its other pieces download. A file with none and only zero bytes is a file a torrent made and never
/// wrote to, so there is nothing to lose in it. Any other byte with no verified piece is a mismatch. `blank` is
/// asked only for those files, because it reads the file.
pub(super) fn judge_gate(
    gate: &[u32],
    verified: &[u64],
    length: &dyn Fn(u32) -> u64,
    blank: &dyn Fn(u32) -> bool,
) -> GateVerdict {
    let mut v = GateVerdict { ready: 0, mismatch: Vec::new() };
    for &i in gate {
        let got = verified.get(i as usize).copied().unwrap_or(0);
        if got > 0 {
            if got >= length(i) {
                v.ready += 1;
            }
        } else if !blank(i) {
            v.mismatch.push(i);
        }
    }
    v
}

impl MaglevEngine {
    /// An earlier snapshot may still own an Arc after a failed store or a same-hash retry.
    pub(super) fn owns_handle(&self, h: &Handle20) -> bool {
        self.session.get(TorrentIdOrHash::Id(h.id())).is_some_and(|current| Arc::ptr_eq(&current, h))
    }

    /// Judges every torrent whose check has ended and that still has a `gate`. Returns the ids still waiting for
    /// their check: the planner must not touch those. Runs under the tick lock, before the planner.
    pub(super) async fn run_gates(&self, handles: &[Handle20]) -> HashSet<String> {
        // Sample after taking the handle snapshot. Anything still being added stays
        // visible to metadata cleanup, but neither file checks nor rules may start it.
        let mut waiting: HashSet<String> = self.admitting.lock().keys().cloned().collect();
        {
            let meta = self.meta.lock();
            for h in handles {
                let id = h.info_hash().as_string();
                if meta.get(&id).is_some_and(|m| m.host_ticket.is_some()) {
                    waiting.insert(id);
                }
            }
        }
        for h in handles {
            let id = h.info_hash().as_string();
            if waiting.contains(&id) {
                continue;
            }
            if !self.owns_handle(h) {
                waiting.insert(id);
                continue;
            }
            let (gate, closed) = self.meta.lock().get(&id).map(|m| (m.gate.clone(), waits_for_storage(m))).unwrap_or_default();
            if gate.is_empty() {
                continue;
            }
            // Its files can't be judged in a folder that is closed for now.
            if closed {
                waiting.insert(id);
                continue;
            }
            let stats = h.stats();
            let checked = matches!(rq_state(&stats), RqState::Paused | RqState::Live);
            if !checked || stats.file_progress.is_empty() {
                waiting.insert(id);
                continue;
            }
            let folder = h.output_folder().to_path_buf();
            let files: Vec<(PathBuf, u64)> = h
                .with_metadata(|m| {
                    m.file_infos.iter().map(|fi| (fi.relative_filename.clone(), fi.len)).collect()
                })
                .unwrap_or_default();
            let of = included_file_count(h);
            let verified = stats.file_progress.clone();
            let judged = gate.clone();
            let verdict = tokio::task::spawn_blocking(move || {
                judge_gate(
                    &judged,
                    &verified,
                    &|i| files.get(i as usize).map(|f| f.1).unwrap_or(0),
                    &|i| files.get(i as usize).is_none_or(|f| file_is_blank(&folder.join(&f.0))),
                )
            })
            .await;
            let Ok(verdict) = verdict else {
                waiting.insert(id);
                continue;
            };
            if !self.publish_gate_verdict(h, &gate, of, &verdict) {
                waiting.insert(id);
            }
        }
        waiting
    }

    pub(super) fn publish_gate_verdict(&self, h: &Handle20, gate: &[u32], of: u32, verdict: &GateVerdict) -> bool {
        let id = h.info_hash().as_string();
        let mut meta = self.meta.lock();
        // Remove reserves under this lock before touching the session. Check
        // both the reservation and handle identity at the point of publication.
        if self.admitting.lock().contains_key(&id) || !self.owns_handle(h)
            || !meta.get(&id).is_some_and(|m| m.gate.as_slice() == gate)
        {
            return false;
        }
        meta.update(&id, |m| {
            m.gate.clear();
            m.ready = Some(ReadyFiles { ready: verdict.ready, of });
            // Joined with another app's files a take-over left (set at the add), so one answer covers both.
            m.mismatch.extend(verdict.mismatch.iter().copied());
            m.mismatch.sort_unstable();
            m.mismatch.dedup();
            if !m.mismatch.is_empty() {
                m.health = Some(HEALTH_FILES_MISMATCH.to_string());
                m.queued = false;
            }
        });
        drop(meta);
        self.save_meta();
        true
    }
}

/// How many files the torrent downloads: the included ones that are not padding.
fn included_file_count(h: &Handle20) -> u32 {
    let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
    h.with_metadata(|m| {
        m.file_infos
            .iter()
            .enumerate()
            .filter(|(i, fi)| !fi.attrs.padding && only.as_ref().is_none_or(|o| o.contains(i)))
            .count() as u32
    })
    .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_with_a_verified_piece_matches_and_a_foreign_one_with_none_is_asked_about() {
        let verified = [100u64, 40, 0, 0, 0];
        let len = |i: u32| [100u64, 100, 100, 100, 100][i as usize];
        // 0 whole, 1 partial, 2 holds data, 3 is zeros (made by a torrent, never written), 4 is not in the gate.
        let blank = |i: u32| i == 3;
        let v = judge_gate(&[0, 1, 2, 3], &verified, &len, &blank);
        assert_eq!(v, GateVerdict { ready: 1, mismatch: vec![2] });
        let none = judge_gate(&[], &verified, &len, &|_| false);
        assert_eq!(none, GateVerdict { ready: 0, mismatch: vec![] });
    }

    #[test]
    fn a_blank_file_is_not_read_when_a_piece_of_it_verified() {
        let v = judge_gate(&[0], &[10], &|_| 100, &|_| panic!("read a file that already matched"));
        assert_eq!(v, GateVerdict { ready: 0, mismatch: vec![] });
    }
}
