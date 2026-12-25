//! Files of a finished torrent that the person changed or replaced. Nothing is written into one before the person has
//! answered. Which file that is follows from the size and date it had when every piece of it was right (`PROVEN_FILE`).

use super::*;
use crate::file_health::{is_file_health_tag, is_proven, judge_short, Short};
use crate::takeover::{piece_ok, Layout, Source};

/// How long a pass waits for files with a new date to be read. A later pass finds what a longer reading found.
const READ_WAIT: Duration = Duration::from_millis(300);

/// What reading the files with a new date found.
#[derive(Default)]
pub(super) struct Found {
    /// Every piece that could be read is right, with the date it has now.
    right: BTreeMap<u32, FileStamp>,
    wrong: Vec<u32>,
    /// A file has another size.
    sized: bool,
}

/// A reading that runs, and the folder it reads in. Nobody else holds it once it is out of the list, and it ends then.
pub(super) struct Reading {
    folder: PathBuf,
    found: Mutex<Option<Found>>,
}
pub(super) type Readings = Mutex<HashMap<String, Arc<Reading>>>;

pub(super) enum Looked {
    Reading,
    Fine { sized: bool },
    Asked,
}

struct Job {
    marks: BTreeMap<u32, FileStamp>,
    paths: Vec<PathBuf>,
    lengths: Vec<u64>,
    whole: Vec<bool>,
    theirs: std::collections::BTreeSet<usize>,
    bytes: Vec<u8>,
}

impl Job {
    fn run(self, stop: &dyn Fn() -> bool) -> Found {
        let mut found = Found::default();
        let mut touched = Vec::new();
        for (i, mark) in &self.marks {
            let at = *i as usize;
            if !self.whole.get(at).copied().unwrap_or(false) || self.theirs.contains(&at) {
                continue;
            }
            match stat_path(&self.paths[at]) {
                OnDisk::Present(now) if now.size != self.lengths[at] => found.sized = true,
                OnDisk::Present(now) if !is_proven(mark, &now) => touched.push((*i, now)),
                _ => {}
            }
        }
        if touched.is_empty() {
            return found;
        }
        let Some(layout) = Layout::from_torrent(&self.bytes).filter(|l| l.files.len() == self.paths.len()) else { return found };
        let sources: Vec<Source> = layout
            .files
            .iter()
            .zip(&self.paths)
            .map(|(f, path)| if f.padding { Source::Zeros } else { Source::Own(path.clone()) })
            .collect();
        let mut buf = Vec::new();
        for (i, now) in touched {
            let f = &layout.files[i as usize];
            let (mut right, mut wrong) = (false, false);
            for p in (f.offset / layout.piece_len)..(f.offset + f.len).div_ceil(layout.piece_len) {
                if stop() {
                    return Found::default();
                }
                let (from, to) = (p * layout.piece_len, (p + 1) * layout.piece_len);
                // Its share of a file that isn't Maglev's is kept elsewhere.
                if self.theirs.iter().filter_map(|t| layout.files.get(*t)).any(|t| t.offset < to && t.offset + t.len > from) {
                    continue;
                }
                match piece_ok(&layout, &sources, p as usize, &mut buf) {
                    Some(true) => right = true,
                    Some(false) => {
                        wrong = true;
                        break;
                    }
                    None => {}
                }
            }
            // Changed once more while it was read: the next look reads it again.
            if stat_path(&self.paths[i as usize]) != OnDisk::Present(now) {
                continue;
            }
            if wrong {
                found.wrong.push(i);
            } else if right {
                found.right.insert(i, now);
            }
        }
        found
    }
}

/// Files that are longer now than the torrent has them can't be opened for it without a cut, and librqbit refuses to load
/// the torrent. One that was whole before was changed by the person. It is left alone and asked about, so that the torrent
/// can be loaded and the question answered. Looks at `budget` files at most, because Maglev's start waits for it.
pub(super) fn leave_longer(session_dir: &Path, meta: &mut MetaStore, proven: &HealthStore, skip: &dyn Fn(&str) -> bool, mut budget: usize) {
    let db = std::fs::read(session_dir.join("session.json")).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    let Some(rows) = db.as_ref().and_then(|d| d.get("torrents")).and_then(|t| t.as_object()) else { return };
    let mut news = false;
    for row in rows.values() {
        let (Some(id), Some(folder)) = (row["info_hash"].as_str().map(str::to_ascii_lowercase), row["output_folder"].as_str()) else { continue };
        let Some(marks) = proven.get(&id).map(|s| s.by_index()).filter(|_| !skip(&id) && meta.contains(&id)) else { continue };
        let only: Option<Vec<u32>> = row.get("only_files").and_then(|o| serde_json::from_value(o.clone()).ok());
        let layout = std::fs::read(session_dir.join(format!("{id}.torrent"))).ok().and_then(|b| Layout::on_disk(&b, session_dir, &id, Path::new(folder)));
        let Some(layout) = layout else { continue };
        let mut longer = Vec::new();
        for i in marks.keys().filter(|i| only.as_ref().is_none_or(|o| o.contains(i))) {
            let Some(f) = layout.files.get(*i as usize).filter(|_| budget > 0) else { break };
            budget -= 1;
            if matches!(stat_path(&Path::new(folder).join(&f.rel)), OnDisk::Present(now) if now.size > f.len) {
                longer.push(*i);
            }
        }
        if longer.is_empty() {
            continue;
        }
        let dir = librqbit::maglev_not_ours::dir_in(session_dir, &id);
        // Without a record that can be read every skipped file counts as the person's, and it stays that way.
        let Ok(Some(mut record)) = librqbit::maglev_not_ours::read_record(&dir) else { continue };
        record.extend(longer.iter().map(|i| *i as usize));
        // Saved before the record: a file that is left alone without its question would never be whole.
        meta.update(&id, |m| ask(m, &longer));
        if meta.save().is_err() || librqbit::maglev_not_ours::write_record(&dir, &record).is_err() {
            warn!("could not note a longer file of {id}");
        }
        news = true;
    }
    if news {
        meta.mark_dirty();
    }
}

/// The question about files that are different.
pub(super) fn ask(m: &mut TorrentMeta, files: &[u32]) {
    m.mismatch.extend(files);
    m.mismatch.sort_unstable();
    m.mismatch.dedup();
    m.asked.clear();
    m.health = Some(HEALTH_FILES_MISMATCH.to_string());
    if m.paused_by.as_deref().is_some_and(is_file_health_tag) {
        m.paused_by = Some(HEALTH_FILES_MISMATCH.to_string());
    }
    m.queued = false;
}

impl MaglevEngine {
    fn save_marks(&self, change: impl FnOnce(&mut HealthStore) -> bool) {
        let mut store = self.proven.lock();
        if change(&mut store) {
            if let Err(e) = store.save() {
                warn!("could not save what the finished files look like: {e}");
            }
        }
    }

    /// Notes the files of a torrent that is whole. One that is noted keeps its note, because a quick start has not read it,
    /// unless every piece was read just now (`all_read`).
    pub(super) fn note_proven(&self, id: &str, stamps: &BTreeMap<u32, FileStamp>, all_read: bool) {
        self.save_marks(|store| {
            let before = store.get(id).map(|s| s.by_index()).unwrap_or_default();
            let mut next = before.clone();
            for (i, now) in stamps {
                if all_read || !next.contains_key(i) {
                    next.insert(*i, *now);
                }
            }
            let news = next != before;
            if news {
                store.set(id, &next);
            }
            news
        });
    }

    /// The torrent is gone, or has other files in another folder.
    pub(super) fn forget_proven(&self, id: &str) {
        self.readings.lock().remove(id);
        self.save_marks(|store| store.remove(id));
    }

    pub(super) fn drop_marks(&self, id: &str, files: &[u32]) {
        if files.is_empty() {
            return;
        }
        self.save_marks(|store| {
            let Some(mut marks) = store.get(id).map(|s| s.by_index()) else { return false };
            marks.retain(|i, _| !files.contains(i));
            if marks.is_empty() { store.remove(id); } else { store.set(id, &marks); }
            true
        });
    }

    /// The noted files that are the ones in `folder` now. After a Move they are noted with the date they have there.
    pub(super) fn proven_in(&self, id: &str, files: &[(u32, PathBuf)], folder: &Path) -> Vec<u32> {
        let marks = self.proven.lock().get(id).map(|s| s.by_index()).unwrap_or_default();
        files
            .iter()
            .filter(|(i, rel)| marks.get(i).is_some_and(|m| matches!(stat_path(&folder.join(rel)), OnDisk::Present(now) if is_proven(m, &now))))
            .map(|(i, _)| *i)
            .collect()
    }

    /// Files that are longer than the torrent has them and were whole once: the person's change, which is asked about.
    pub(super) fn longer_and_proven(&self, id: &str, files: &[(u32, PathBuf, u64)]) -> Vec<u32> {
        let marks = self.proven.lock().get(id).map(|s| s.by_index()).unwrap_or_default();
        files
            .iter()
            .filter(|(i, path, len)| marks.contains_key(i) && matches!(stat_path(path), OnDisk::Present(now) if now.size > *len))
            .map(|(i, ..)| *i)
            .collect()
    }

    fn job(&self, id: &str, h: &Handle20, stats: &TorrentStats) -> Option<Job> {
        let marks = self.proven.lock().get(id).map(|s| s.by_index())?;
        let folder = h.output_folder().to_path_buf();
        let (paths, lengths, bytes): (Vec<PathBuf>, Vec<u64>, Vec<u8>) = h
            .with_metadata(|m| {
                let files = m.file_infos.iter();
                (files.clone().map(|f| folder.join(&f.relative_filename)).collect(), files.map(|f| f.len).collect(), m.torrent_bytes.to_vec())
            })
            .ok()?;
        let held = |i: usize| stats.file_progress.get(i).copied().unwrap_or(0);
        let whole = lengths.iter().enumerate().map(|(i, len)| *len > 0 && held(i) >= *len).collect();
        Some(Job { marks, paths, lengths, whole, theirs: h.maglev_not_ours(), bytes })
    }

    /// Asks about `files`, when nothing else is asked about the torrent and it is still the one that was looked at.
    fn ask_about_files(&self, id: &str, h: &Handle20, files: &[u32]) -> bool {
        let asked = {
            let mut meta = self.meta.lock();
            if self.admitting.lock().contains_key(id) || !self.owns_handle(h) {
                return false;
            }
            meta.update(id, |m| {
                let free = matches!(m.health.as_deref(), None | Some(HEALTH_FILES_CHANGED));
                if free {
                    ask(m, files);
                }
                free
            }) == Some(true)
        };
        if asked {
            self.save_meta();
        }
        asked
    }

    /// The files that were proven whole and aren't whole after a check, before anything is written. True when the torrent
    /// has to wait: for an answer, or for the gate to read a file.
    pub(super) fn judge_short_files(&self, id: &str, h: &Handle20, stats: &TorrentStats) -> bool {
        let Some(job) = self.job(id, h, stats) else { return false };
        let only = h.only_files();
        let (mut done, mut asks, mut read) = (Vec::new(), Vec::new(), Vec::new());
        for (i, mark) in &job.marks {
            let at = *i as usize;
            if at >= job.paths.len() || job.theirs.contains(&at) || only.as_ref().is_some_and(|o| !o.contains(&at)) {
                done.push(*i);
                continue;
            }
            if job.whole[at] || job.lengths[at] == 0 {
                continue;
            }
            match judge_short(mark, stat_path(&job.paths[at]), stats.file_progress.get(at).copied().unwrap_or(0)) {
                Short::Repair => done.push(*i),
                Short::Ask => asks.push(*i),
                Short::Read => read.push(*i),
                Short::Wait => return true,
            }
        }
        // With the card out or the folder closed every file looks gone.
        if !(done.is_empty() && asks.is_empty() && read.is_empty()) && shut(h.output_folder()).is_some() {
            return true;
        }
        if !read.is_empty() {
            // Its own notes go only once the gate has them.
            self.meta.lock().update(id, |m| super::gate::add_to_gate(m, read.iter().copied()));
            self.save_meta();
        }
        let waits = !read.is_empty() || !asks.is_empty();
        if !asks.is_empty() {
            self.ask_about_files(id, h, &asks);
        }
        done.extend(read);
        self.drop_marks(id, &done);
        waits
    }

    /// Reads the files that count as whole and have a new date. Anything but the same bytes is asked about.
    pub(super) async fn look_at_dates(&self, id: &str, h: &Handle20, stats: &TorrentStats) -> Looked {
        let fine = Looked::Fine { sized: false };
        let free = self.meta.lock().get(id).is_some_and(|m| {
            matches!(m.health.as_deref(), None | Some(HEALTH_FILES_CHANGED)) && m.gate.is_empty() && !m.check_first
        });
        if !free || stats.file_progress.is_empty() || !matches!(rq_state(stats), RqState::Live | RqState::Paused) {
            return fine;
        }
        let folder = h.output_folder().to_path_buf();
        let known = self.readings.lock().get(id).filter(|r| r.folder == folder).cloned();
        let reading = match known {
            Some(reading) => reading,
            None => {
                let Some(job) = self.job(id, h, stats) else { return fine };
                let reading = Arc::new(Reading { folder, found: Mutex::new(None) });
                self.readings.lock().insert(id.to_string(), reading.clone());
                let theirs = reading.clone();
                let run = tokio::task::spawn_blocking(move || {
                    let found = job.run(&|| Arc::strong_count(&theirs) == 1);
                    *theirs.found.lock() = Some(found);
                });
                let _ = tokio::time::timeout(READ_WAIT, run).await;
                reading
            }
        };
        let Some(found) = reading.found.lock().take() else { return Looked::Reading };
        self.readings.lock().remove(id);
        if !found.right.is_empty() && self.owns_handle(h) {
            self.note_proven(id, &found.right, true);
        }
        if !found.wrong.is_empty() && self.ask_about_files(id, h, &found.wrong) {
            return Looked::Asked;
        }
        Looked::Fine { sized: found.sized }
    }

    /// Runs under the tick lock between the gates and the planner. Adds the torrents that may not run yet to `waiting`.
    pub(super) async fn ask_about_changed(&self, handles: &[Handle20], mut waiting: HashSet<String>) -> HashSet<String> {
        for h in handles {
            let id = h.info_hash().as_string();
            if waiting.contains(&id) || !self.owns_handle(h) {
                continue;
            }
            let stats = h.stats();
            let rq = rq_state(&stats);
            if !matches!(rq, RqState::Live | RqState::Paused) || stats.file_progress.is_empty() {
                continue;
            }
            self.note_asked(&id, h);
            let free = self.meta.lock().get(&id).is_some_and(|m| matches!(m.health.as_deref(), None | Some(HEALTH_FILES_CHANGED)));
            if !free || !self.proven.lock().has(&id) {
                continue;
            }
            // One that only reads its files is never written to, and is asked about when they don't match any more.
            if !h.maglev_read_only() && !stats.finished && self.judge_short_files(&id, h, &stats) {
                waiting.insert(id);
                continue;
            }
            // The first look of this run comes before the torrent is shared.
            if rq != RqState::Paused || self.dates_seen.lock().contains(&id) {
                continue;
            }
            match self.look_at_dates(&id, h, &stats).await {
                Looked::Reading | Looked::Asked => {
                    waiting.insert(id);
                }
                Looked::Fine { sized } => {
                    if sized {
                        self.meta.lock().update(&id, |m| {
                            if m.health.is_none() {
                                m.health = Some(HEALTH_FILES_CHANGED.to_string());
                                m.queued = false;
                            }
                        });
                    }
                    self.dates_seen.lock().insert(id);
                }
            }
        }
        waiting
    }

    /// What the files that are asked about look like, so that Replace deletes no other file.
    fn note_asked(&self, id: &str, h: &Handle20) {
        let files = self.meta.lock().get(id).filter(|m| m.health.as_deref() == Some(HEALTH_FILES_MISMATCH) && m.asked.is_empty()).map(|m| m.mismatch.clone());
        let Some(files) = files.filter(|f| !f.is_empty()) else { return };
        let stamps = self.stamps_of(h, &files);
        if stamps.is_empty() {
            return;
        }
        self.meta.lock().update(id, |m| {
            if m.mismatch == files {
                m.asked = stamps;
            }
        });
        self.save_meta();
    }

    fn stamps_of(&self, h: &Handle20, files: &[u32]) -> BTreeMap<u32, FileStamp> {
        let folder = h.output_folder().to_path_buf();
        let paths: Vec<PathBuf> = h.with_metadata(|m| m.file_infos.iter().map(|f| folder.join(&f.relative_filename)).collect()).unwrap_or_default();
        files
            .iter()
            .filter_map(|i| match stat_path(paths.get(*i as usize)?) {
                OnDisk::Present(now) => Some((*i, now)),
                _ => None,
            })
            .collect()
    }

    /// Refuses when another file has come to a name since the question. The question stays, and is about that file now.
    pub(super) fn still_the_asked_files(&self, id: &str, h: &Handle20, files: &[u32]) -> Result<(), EngineError> {
        let asked = self.meta.lock().get(id).map(|m| m.asked.clone()).unwrap_or_default();
        let now = self.stamps_of(h, files);
        if now.iter().all(|(i, now)| asked.get(i).is_none_or(|then| is_proven(then, now))) {
            return Ok(());
        }
        self.meta.lock().update(id, |m| m.asked = now);
        self.save_meta();
        Err(EngineError::new(ErrorCode::Unsupported, "Some files here are different. Choose what to do with them first."))
    }
}
