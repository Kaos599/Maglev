//! Files that more than one download needs. Two torrents of one release can have the same file at the same place, and a
//! torrent whose files are found in the picked folder uses them as they are. A delete or a move of one asks here first, and
//! a file another one needs stays where it is.

use super::*;
use crate::takeover::{claim_key, Layout};
use std::os::unix::fs::MetadataExt;

/// Download id to the full paths of its files in picked folders. Kotlin saves those, so only it knows them.
pub type SavedElsewhere = HashMap<String, Vec<PathBuf>>;

pub(crate) fn parse_saved_elsewhere(json: &str) -> Result<SavedElsewhere, EngineError> {
    serde_json::from_str(json).map_err(|_| EngineError::new(ErrorCode::InvalidArgument, "The saved files couldn't be read"))
}

/// The files asked about, by every name they can have. Android's shared storage ignores case, and one folder can be reached
/// through several paths.
struct Asked {
    names: HashSet<String>,
    sizes: HashSet<u64>,
    keys: HashMap<String, Vec<usize>>,
    inodes: HashMap<(u64, u64), Vec<usize>>,
    used: HashSet<usize>,
}

fn leaf(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default()
}

impl Asked {
    fn new(paths: &[PathBuf]) -> Self {
        let mut a = Asked { names: HashSet::new(), sizes: HashSet::new(), keys: HashMap::new(), inodes: HashMap::new(), used: HashSet::new() };
        for (i, path) in paths.iter().enumerate() {
            a.names.insert(leaf(path));
            a.keys.entry(claim_key(path).to_lowercase()).or_default().push(i);
            if let Ok(m) = std::fs::metadata(path) {
                a.sizes.insert(m.len());
                a.inodes.entry((m.dev(), m.ino())).or_default().push(i);
            }
        }
        a
    }

    /// `path` is a file of another download. Most of them share neither the name nor the size, and the disk is not asked.
    fn other(&mut self, path: &Path, len: Option<u64>) {
        let named = self.names.contains(&leaf(path));
        if !named && len.is_some_and(|len| !self.sizes.contains(&len)) {
            return;
        }
        if named {
            self.used.extend(self.keys.get(&claim_key(path).to_lowercase()).into_iter().flatten());
        }
        if let Ok(m) = std::fs::metadata(path) {
            self.used.extend(self.inodes.get(&(m.dev(), m.ino())).into_iter().flatten());
        }
    }
}

impl MaglevEngine {
    /// The files of `gate` with no right piece that are there and that another download needs. Its own bytes are still to come,
    /// so such a file is not free to take, however empty it looks.
    pub(super) fn needed_by_others(&self, id: &str, gate: &[u32], verified: &[u64], paths: &[PathBuf]) -> HashSet<u32> {
        let (files, at): (Vec<u32>, Vec<PathBuf>) = gate
            .iter()
            .filter(|i| verified.get(**i as usize).copied().unwrap_or(0) == 0)
            .filter_map(|i| Some((*i, paths.get(*i as usize)?.clone())))
            .filter(|(_, path)| path.is_file())
            .unzip();
        self.used_elsewhere(id, &at, &SavedElsewhere::new()).into_iter().map(|n| files[n]).collect()
    }

    /// Which of `paths` another download than `id` needs, by position. One whose files can't be named counts for every
    /// path in its folder.
    pub(super) fn used_elsewhere(&self, id: &str, paths: &[PathBuf], saved: &SavedElsewhere) -> HashSet<usize> {
        if paths.is_empty() {
            return HashSet::new();
        }
        let mut asked = Asked::new(paths);
        let near = |asked: &mut Asked, folder: &Path| {
            for (i, path) in paths.iter().enumerate() {
                if path.parent().is_some_and(|p| super::move_on::overlap(p, folder)) {
                    asked.used.insert(i);
                }
            }
        };
        for h in self.handles() {
            if h.info_hash().as_string() == id {
                continue;
            }
            let folder = h.output_folder().to_path_buf();
            let known = h.with_metadata(|m| {
                for f in m.file_infos.iter().filter(|f| !f.attrs.padding) {
                    asked.other(&folder.join(&f.relative_filename), Some(f.len));
                }
            });
            if known.is_err() {
                near(&mut asked, &folder);
            }
        }
        // A torrent that couldn't load yet has its files all the same.
        for (other, folder) in self.session.deferred_folders() {
            if other == id {
                continue;
            }
            let bytes = std::fs::read(self.session_dir.join(format!("{other}.torrent"))).ok();
            match bytes.and_then(|b| Layout::on_disk(&b, &self.session_dir, &other, &folder)) {
                Some(layout) => {
                    for f in layout.files.iter().filter(|f| !f.padding) {
                        asked.other(&folder.join(&f.rel), Some(f.len));
                    }
                }
                None => near(&mut asked, &folder),
            }
        }
        // Nor do its rows name the files that an unfinished move put in the new folder.
        for other in crate::move_note::ids(&self.session_dir).iter().filter(|other| *other != id) {
            let Some(note) = crate::move_note::MoveNote::read(&self.session_dir, other) else { continue };
            for (rel, look) in &note.plan.files {
                asked.other(&note.plan.to.join(rel), look.map(|l| l.len()));
            }
        }
        let links = self.downloads.snapshots();
        let mut link_ids = HashSet::new();
        for d in &links {
            let part = |key: &str| d.get(key).and_then(|v| v.as_str());
            let Some(other) = part("id").filter(|other| *other != id) else { continue };
            link_ids.insert(other);
            if let (Some(folder), Some(name)) = (part("folder"), part("name").filter(|n| !n.is_empty())) {
                asked.other(&Path::new(folder).join(name), None);
            }
        }
        for (other, files) in saved.iter().filter(|(other, _)| *other != id) {
            // A record can outlive its download.
            let known = link_ids.contains(other.as_str())
                || self.meta.lock().contains(other)
                || self.session.is_restore_deferred(other)
                || Self::parse_id(other).is_ok_and(|(_, hash)| self.find(hash).is_some());
            if known {
                for path in files {
                    asked.other(path, None);
                }
            }
        }
        asked.used
    }

    /// The files of a torrent that another download needs, by their index. `only`: ask about these.
    pub(super) fn files_to_keep(
        &self, id: &str, h: &Handle20, only: Option<&HashSet<usize>>, saved: &SavedElsewhere,
    ) -> HashSet<usize> {
        let folder = h.output_folder().to_path_buf();
        let files: Vec<(usize, PathBuf)> = h
            .with_metadata(|m| {
                let files = m.file_infos.iter().enumerate();
                files
                    .filter(|(i, f)| !f.attrs.padding && only.is_none_or(|o| o.contains(i)))
                    .map(|(i, f)| (i, folder.join(&f.relative_filename)))
                    .collect()
            })
            .unwrap_or_default();
        let paths: Vec<PathBuf> = files.iter().map(|f| f.1.clone()).collect();
        self.used_elsewhere(id, &paths, saved).into_iter().map(|i| files[i].0).collect()
    }

    /// `nativeFilesInUse`: which of these files, that Kotlin is about to delete for `id`, another download needs.
    pub fn files_in_use(&self, id: &str, paths_json: &str, saved_json: &str) -> Result<serde_json::Value, EngineError> {
        let paths: Vec<PathBuf> = serde_json::from_str(paths_json)
            .map_err(|_| EngineError::new(ErrorCode::InvalidArgument, "The files couldn't be read"))?;
        let used = self.used_elsewhere(id, &paths, &parse_saved_elsewhere(saved_json)?);
        let in_use: Vec<&PathBuf> = paths.iter().enumerate().filter(|(i, _)| used.contains(i)).map(|(_, p)| p).collect();
        Ok(serde_json::json!({ "in_use": in_use }))
    }
}

/// Deletes the files of a torrent that just left the list, all but `keep`.
pub(super) fn delete_but(h: &Handle20, keep: &HashSet<usize>) -> Result<(), EngineError> {
    let folder = h.output_folder().to_path_buf();
    let rels: Vec<PathBuf> = h
        .with_metadata(|m| {
            let files = m.file_infos.iter().enumerate();
            files.filter(|(i, f)| !f.attrs.padding && !keep.contains(i)).map(|(_, f)| f.relative_filename.clone()).collect()
        })
        .unwrap_or_default();
    let mut refused = false;
    for rel in &rels {
        refused |= std::fs::remove_file(folder.join(rel)).is_err_and(|e| e.kind() != std::io::ErrorKind::NotFound);
    }
    remove_empty_dirs(&folder, &rels, false);
    if refused {
        return Err(EngineError::new(ErrorCode::Permission, "The torrent was removed, but some files couldn't be deleted"));
    }
    Ok(())
}
