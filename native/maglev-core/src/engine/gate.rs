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

/// Adds files to those a check has to be asked about. The list is never replaced: a file can be on it that nothing else
/// remembers, because a check deletes the record of checked pieces before it reads.
pub(super) fn add_to_gate(m: &mut TorrentMeta, files: impl IntoIterator<Item = u32>) {
    m.gate.extend(files);
    m.gate.sort_unstable();
    m.gate.dedup();
    m.ready = None;
}

/// Keeps which files had checked pieces, before a reading that deletes the record of them (`TorrentMeta::had`).
pub(super) fn remember_had(m: &mut TorrentMeta, files: impl IntoIterator<Item = u32>) {
    m.had.extend(files);
    m.had.sort_unstable();
    m.had.dedup();
}

/// The gate that is looked at, and the verdict once there is one. Each look has a place of its own for it, so a slow look at
/// files that the torrent has left says nothing about the ones it has now.
type GateLook = (Vec<u32>, Arc<Mutex<Option<GateVerdict>>>);
pub(super) type GateLooks = Mutex<HashMap<String, GateLook>>;

/// How long a pass waits for files to be read, for all torrents together. A big file of zeros is read to its end, which
/// takes minutes on a card: the pass goes on without that torrent then, and a later one finds the verdict.
const GATE_WAIT: Duration = Duration::from_millis(300);

/// Is every piece still to be read, or being read, before this torrent may go on? Its row waits for no folder then.
pub(super) fn to_be_read(m: &TorrentMeta) -> bool {
    m.check_first && m.health.is_none() && m.last_error.is_none() && m.pending.is_none()
}

fn has_record(session_dir: &Path, id: &str) -> bool {
    session_dir.join(format!("{id}.bitv")).is_file()
}

/// The torrents whose reading was cut off as Maglev ended, with the stay of their card. The record of checked pieces is gone,
/// so librqbit reads all of it as it loads them, and that is the reading they wait for. Asked before the session is opened.
pub(super) fn readings_at_start(session_dir: &Path, meta: &MetaStore) -> HashMap<String, crate::folder_access::Stay> {
    let open = |folder: &Path| {
        let stay = crate::folder_access::stay_of(folder);
        (!crate::http_dl::rules::card_is_out(folder)).then_some(stay)
    };
    waiting_for_folder(session_dir, open)
        .into_iter()
        .filter(|(id, ..)| !has_record(session_dir, id) && meta.get(id).is_some_and(to_be_read))
        .map(|(id, _, stay)| (id, stay))
        .collect()
}

/// The saved torrents that still waited for their folder as Maglev ended and have no record of checked pieces. Loaded now they
/// would be read to the end while their row says that the card is out, and then again when they are let go. So they are
/// left out until then.
pub(super) fn unread_while_waiting(session_dir: &Path, meta: &MetaStore) -> Vec<(String, Id20, Shut)> {
    let mut out = waiting_for_folder(session_dir, |_| Some(Shut::Card));
    out.retain(|(id, ..)| !has_record(session_dir, id) && meta.get(id).is_some_and(waits_for_storage));
    for (id, _, why) in &mut out {
        if meta.get(id).is_some_and(waits_for_access) {
            *why = Shut::Access;
        }
    }
    out
}

impl MaglevEngine {
    /// Did the card go since the reading of this torrent's files began, or did none begin? What was read then says nothing,
    /// also when the card is back by now, so everything is read anew.
    fn closed_meanwhile(&self, id: &str, h: &Handle20) -> bool {
        let folder = h.output_folder();
        let stay = crate::folder_access::stay_of(folder);
        // No card: Android ends the app when it takes the access away, and a new start looks at the folder first.
        if stay.is_none() || (!crate::http_dl::rules::card_is_out(folder) && self.read_in.lock().get(id) == Some(&stay)) {
            return false;
        }
        self.read_anew(id, h);
        true
    }

    /// A torrent on a card whose reading has yet to begin, or has to begin anew.
    pub(super) fn reads_anew_soon(&self, id: &str, h: &Handle20, m: &TorrentMeta) -> bool {
        to_be_read(m) && !self.read_in.lock().contains_key(id) && crate::http_dl::rules::card_root(h.output_folder()).is_some()
    }

    /// Begins the readings that are due. The torrents were stopped all the time, and nobody was told anything.
    pub(super) fn read_anew_all(self: &Arc<Self>) {
        for h in self.handles() {
            let id = h.info_hash().as_string();
            if self.shutting_down.load(Ordering::SeqCst) {
                return;
            }
            // The old reading has yet to end. The next pass begins the new one.
            let busy = matches!(rq_state(&h.stats()), RqState::Initializing { .. }) && !Session::recheck_ready(&h);
            if !busy && self.meta.lock().get(&id).is_some_and(|m| self.reads_anew_soon(&id, &h, m)) {
                if let Err(e) = self.let_go(&id, h.info_hash()) {
                    warn!("could not read {id} again: {}", e.message);
                }
            }
        }
    }

    /// Forgets a reading. With the folder closed the torrent waits for it again. With the folder open nothing is missing, so
    /// the row says nothing of the kind, and `read_anew_all` begins the next reading.
    fn read_anew(&self, id: &str, h: &Handle20) {
        self.read_in.lock().remove(id);
        self.gate_looks.lock().remove(id);
        if let Some(why) = shut(h.output_folder()) {
            self.meta.lock().update(id, |m| hold_for_storage(m, why));
            self.save_meta();
        }
    }

    /// The verdict on a gate, or `None` while its files are still being read.
    async fn look_for_gate(
        &self, id: &str, gate: &[u32], verified: Vec<u64>, lengths: Vec<u64>, paths: Vec<PathBuf>, until: Instant,
    ) -> Option<GateVerdict> {
        let length = move |i: u32| lengths.get(i as usize).copied().unwrap_or(0);
        if gate.iter().all(|i| verified.get(*i as usize).copied().unwrap_or(0) > 0) {
            return Some(judge_gate(gate, &verified, &length, &|_| true));
        }
        let take = |looks: &mut HashMap<String, GateLook>| {
            let place = looks.get(id).filter(|(g, _)| g == gate).map(|(_, place)| place.clone())?;
            let verdict = place.lock().take();
            if verdict.is_some() {
                looks.remove(id);
            }
            verdict
        };
        let place = Arc::new(Mutex::new(None));
        {
            let mut looks = self.gate_looks.lock();
            if let Some(verdict) = take(&mut looks) {
                return Some(verdict);
            }
            if looks.get(id).is_some_and(|(g, _)| g == gate) {
                return None;
            }
            looks.insert(id.to_string(), (gate.to_vec(), place.clone()));
        }
        // A file of zeros that another download needs only waits for its turn.
        let used = self.needed_by_others(id, gate, &verified, &paths);
        let gate = gate.to_vec();
        let reading = tokio::task::spawn_blocking(move || {
            let verdict = judge_gate(&gate, &verified, &length, &|i| !used.contains(&i) && paths.get(i as usize).is_none_or(|p| file_is_blank(p)));
            *place.lock() = Some(verdict);
        });
        match tokio::time::timeout(until.saturating_duration_since(Instant::now()), reading).await {
            Ok(Ok(())) => take(&mut self.gate_looks.lock()),
            Ok(Err(_)) => {
                self.gate_looks.lock().remove(id);
                None
            }
            Err(_) => None,
        }
    }

    /// An earlier snapshot may still own an Arc after a failed store or a same-hash retry.
    pub(super) fn owns_handle(&self, h: &Handle20) -> bool {
        self.session.get(TorrentIdOrHash::Id(h.id())).is_some_and(|current| Arc::ptr_eq(&current, h))
    }

    /// Judges every torrent whose check has ended and that still has a `gate`. Returns the ids still waiting for
    /// their check: the planner must not touch those. Runs under the tick lock, before the planner, and reads no file there
    /// (`look_for_gate`).
    pub(super) async fn run_gates(&self, handles: &[Handle20]) -> HashSet<String> {
        // Sample after taking the handle snapshot. Anything still being added stays
        // visible to metadata cleanup, but neither file checks nor rules may start it.
        let mut waiting: HashSet<String> = self.admitting.lock().keys().cloned().collect();
        let until = Instant::now() + GATE_WAIT;
        if !self.gate_looks.lock().is_empty() {
            // The same torrent added again is looked at anew.
            let there: HashSet<String> = handles.iter().map(|h| h.info_hash().as_string()).collect();
            self.gate_looks.lock().retain(|id, _| there.contains(id));
        }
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
            let Some((gate, check_first, closed, missing)) = self.meta.lock().get(&id).map(|m| {
                // A reading that could not begin has judged nothing. Retry begins it again.
                let closed = waits_for_storage(m) || (m.check_first && m.last_error.is_some());
                (m.gate.clone(), m.check_first, closed, m.health.as_deref() == Some(HEALTH_FILES_MISSING))
            }) else {
                continue;
            };
            if gate.is_empty() && !check_first {
                continue;
            }
            // Its files can't be judged in a folder that is closed for now, or that refused the reading.
            if closed {
                waiting.insert(id);
                continue;
            }
            // The person is asked about gone files before the others are read, so nothing has been read yet.
            if check_first && missing && !self.read_in.lock().contains_key(&id) {
                waiting.insert(id);
                continue;
            }
            let folder = h.output_folder().to_path_buf();
            if check_first && self.closed_meanwhile(&id, h) {
                // Nothing may write before the files are judged.
                if matches!(rq_state(&h.stats()), RqState::Live) {
                    self.ensure_paused(h).await;
                }
                waiting.insert(id);
                continue;
            }
            let stats = h.stats();
            let checked = matches!(rq_state(&stats), RqState::Paused | RqState::Live);
            if !checked || stats.file_progress.is_empty() {
                waiting.insert(id);
                continue;
            }
            let files: Vec<(PathBuf, u64)> = h
                .with_metadata(|m| {
                    m.file_infos.iter().map(|fi| (fi.relative_filename.clone(), fi.len)).collect()
                })
                .unwrap_or_default();
            let of = included_file_count(h);
            let paths: Vec<PathBuf> = files.iter().map(|f| folder.join(&f.0)).collect();
            let Some(verdict) = self.look_for_gate(&id, &gate, stats.file_progress, files.into_iter().map(|f| f.1).collect(), paths.clone(), until).await else {
                waiting.insert(id);
                continue;
            };
            // Reading takes time, and a file that isn't there can't be a different one.
            if check_first
                && (self.closed_meanwhile(&id, h)
                    || verdict.mismatch.iter().any(|i| paths.get(*i as usize).is_none_or(|p| !p.is_file())))
            {
                self.read_anew(&id, h);
                waiting.insert(id);
                continue;
            }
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
            m.check_first = false;
            m.had.clear();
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
        self.read_in.lock().remove(&id);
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
