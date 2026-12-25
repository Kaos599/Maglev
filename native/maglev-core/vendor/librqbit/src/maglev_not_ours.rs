//! MAGLEV PATCH (hunk 36, see MAGLEV_PATCH.md): files of a torrent that Maglev never took. The user left them out, so
//! whatever is at their names is somebody else's. A wanted file often shares a piece with one of them; the bytes that
//! piece has for the other file are kept here, in the folder of the saved session, one file per piece.

use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{File, OpenOptions},
    io,
    ops::Range,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
};

use parking_lot::{Mutex, RwLock};

use crate::storage::filesystem::OurFileExt;

const RECORD: &str = "files.json";

/// Where a torrent's record and pieces are, below the folder of the saved session.
pub fn dir_in(session: &Path, info_hash: &str) -> PathBuf {
    session.join("parts").join(info_hash)
}

/// The files that were not taken, or None for a torrent saved before there was a record.
pub fn read_record(dir: &Path) -> io::Result<Option<BTreeSet<usize>>> {
    match std::fs::read(dir.join(RECORD)) {
        Ok(raw) => Ok(Some(serde_json::from_slice(&raw)?)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

pub fn write_record(dir: &Path, files: &BTreeSet<usize>) -> io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join("files.json.tmp");
    let f = File::create(&tmp)?;
    serde_json::to_writer(&f, files)?;
    f.sync_all()?;
    std::fs::rename(&tmp, dir.join(RECORD))
}

/// The torrent is gone for good.
pub fn forget(dir: &Path) -> io::Result<()> {
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Calls `f` with the piece, the offset in it and the part of the buffer, for each piece that `len` bytes at `at` touch.
fn each_piece(
    piece_len: u64,
    mut at: u64,
    len: usize,
    mut f: impl FnMut(u64, u64, Range<usize>) -> anyhow::Result<()>,
) -> anyhow::Result<()> {
    let mut done = 0usize;
    while done < len {
        let within = at % piece_len;
        let n = usize::try_from(piece_len - within).unwrap_or(usize::MAX).min(len - done);
        f(at / piece_len, within, done..done + n)?;
        done += n;
        at += n as u64;
    }
    Ok(())
}

pub(crate) struct NotOurs {
    /// None when the session isn't saved in a folder: then there is no place for the bytes, and a write is an error.
    dir: Option<PathBuf>,
    /// Held for reading while bytes are read or written, so no write lands between the copy and the switch in `take`.
    files: RwLock<BTreeSet<usize>>,
    /// Files `make` made that nobody took yet: the path, and which file it is. Locked before `files`.
    made: Mutex<BTreeMap<usize, (PathBuf, (u64, u64))>>,
    /// Pieces that came since `make` began, so a file it filled may lack them. None while nothing waits to be taken.
    /// Locked last.
    touched: Mutex<Option<BTreeSet<u64>>>,
    /// Files opened and records written so far, so a test can count what a lock is held for.
    work: std::sync::atomic::AtomicU64,
}

/// A file of the torrent: its index, its path on the disk, and its place in the torrent.
pub(crate) struct Place {
    pub file: usize,
    pub path: PathBuf,
    pub start: u64,
    pub len: u64,
}

impl NotOurs {
    /// `new`: the record of a torrent that is being added. Without it the saved one counts, and without that every file in
    /// `skipped` may be somebody else's.
    pub(crate) fn open(dir: Option<PathBuf>, new: Option<Vec<usize>>, skipped: impl FnOnce() -> BTreeSet<usize>) -> anyhow::Result<Self> {
        let files = match (new, &dir) {
            (Some(files), Some(dir)) => {
                // Left by an earlier torrent of the same hash.
                forget(dir)?;
                let files = files.into_iter().collect();
                write_record(dir, &files)?;
                files
            }
            (Some(files), None) => files.into_iter().collect(),
            (None, Some(dir)) => match read_record(dir) {
                Ok(Some(files)) => files,
                Ok(None) => skipped(),
                Err(e) => {
                    tracing::warn!("could not read which files were skipped: {e:#}");
                    skipped()
                }
            },
            (None, None) => BTreeSet::new(),
        };
        Ok(Self { dir, files: RwLock::new(files), made: Default::default(), touched: Default::default(), work: Default::default() })
    }

    fn worked(&self) {
        self.work.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }

    pub(crate) fn work(&self) -> u64 {
        self.work.load(std::sync::atomic::Ordering::Relaxed)
    }

    pub(crate) fn list(&self) -> BTreeSet<usize> {
        self.files.read().clone()
    }

    pub(crate) fn contains(&self, file: usize) -> bool {
        self.files.read().contains(&file)
    }

    /// Adds `more` to the record. They count as somebody else's from now on, also when that can't be saved.
    pub(crate) fn leave(&self, more: &BTreeSet<usize>) -> anyhow::Result<()> {
        let mut g = self.files.write();
        let files: BTreeSet<usize> = g.union(more).copied().collect();
        let saved = self.save(&mut g, files.clone());
        if let (Err(_), Some(dir)) = (&saved, &self.dir) {
            *g = files;
            // It would call them Maglev's after a restart. Without a record every skipped file is somebody else's.
            let _ = std::fs::remove_file(dir.join(RECORD));
        }
        saved
    }

    /// Takes `files` out of the record and touches nothing else.
    pub(crate) fn take_as_they_are(&self, taken: &BTreeSet<usize>) -> anyhow::Result<()> {
        let mut g = self.files.write();
        let files = g.difference(taken).copied().collect();
        self.save(&mut g, files)
    }

    fn save(&self, now: &mut BTreeSet<usize>, files: BTreeSet<usize>) -> anyhow::Result<()> {
        if files != *now {
            if let Some(dir) = &self.dir {
                self.worked();
                write_record(dir, &files)?;
            }
            *now = files;
        }
        Ok(())
    }

    fn piece_path(&self, piece: u64) -> anyhow::Result<PathBuf> {
        let dir = self.dir.as_ref().ok_or_else(|| anyhow::anyhow!("no folder for the pieces of skipped files"))?;
        Ok(dir.join(piece.to_string()))
    }

    /// Reads bytes at `at` of the torrent. None when Maglev took `file`. An error when the piece never came.
    pub(crate) fn read(&self, file: usize, piece_len: u64, at: u64, buf: &mut [u8]) -> Option<anyhow::Result<()>> {
        let g = self.files.read();
        g.contains(&file).then(|| {
            each_piece(piece_len, at, buf.len(), |piece, within, range| {
                File::open(self.piece_path(piece)?)?.pread_exact(within, &mut buf[range])
            })
        })
    }

    pub(crate) fn write(&self, file: usize, piece_len: u64, mut at: u64, bufs: &[&[u8]]) -> Option<anyhow::Result<()>> {
        let g = self.files.read();
        g.contains(&file).then(|| {
            for buf in bufs {
                each_piece(piece_len, at, buf.len(), |piece, within, range| {
                    let path = self.piece_path(piece)?;
                    if let Some(dir) = &self.dir {
                        std::fs::create_dir_all(dir)?;
                    }
                    let f = OpenOptions::new().create(true).truncate(false).write(true).open(path)?;
                    f.pwrite_all(within, &buf[range])?;
                    if let Some(touched) = &mut *self.touched.lock() {
                        touched.insert(piece);
                    }
                    Ok(())
                })?;
                at += buf.len() as u64;
            }
            Ok(())
        })
    }

    /// The pieces some bytes are kept of.
    pub(crate) fn kept(&self) -> BTreeSet<u64> {
        let Some(entries) = self.dir.as_ref().and_then(|dir| std::fs::read_dir(dir).ok()) else { return BTreeSet::new() };
        entries.flatten().filter_map(|e| e.file_name().to_str()?.parse().ok()).collect()
    }

    /// Makes the files of `wanted` that aren't Maglev's yet, with what is kept of their pieces, and leaves them out of
    /// Maglev's hands until `take`. It can take long, so it is called with no lock held that others wait for. Returns the
    /// ones whose name is taken: those are not touched.
    ///
    /// Nothing is synced here. A piece with bytes in this folder is checked at every start, so one that a power cut took
    /// from the file is found (`FileOps::maglev_unproven`).
    pub(crate) fn make(&self, wanted: &[Place], piece_len: u64) -> anyhow::Result<BTreeSet<usize>> {
        let mut there = BTreeSet::new();
        let mut made = self.made.lock();
        let missing: Vec<&Place> = {
            let files = self.files.read();
            wanted.iter().filter(|w| files.contains(&w.file) && !made.contains_key(&w.file)).collect()
        };
        if missing.is_empty() {
            return Ok(there);
        }
        // Before the pieces are listed, so none that comes from here on is missed.
        self.touched.lock().get_or_insert_with(BTreeSet::new);
        let kept = self.kept();
        for w in missing {
            if let Some(parent) = w.path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            self.worked();
            let target = match OpenOptions::new().create_new(true).write(true).open(&w.path) {
                Ok(f) => f,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                    there.insert(w.file);
                    continue;
                }
                Err(e) => return Err(e.into()),
            };
            let m = target.metadata()?;
            made.insert(w.file, (w.path.clone(), (m.dev(), m.ino())));
            self.copy_kept(&target, piece_len, w, &kept)?;
        }
        Ok(there)
    }

    /// Deletes what `make` made and nobody took, as long as it is still that file.
    pub(crate) fn unmake(&self) {
        let mut made = self.made.lock();
        for (path, id) in std::mem::take(&mut *made).into_values() {
            if std::fs::symlink_metadata(&path).is_ok_and(|m| (m.dev(), m.ino()) == id) {
                let _ = std::fs::remove_file(&path);
            }
        }
        *self.touched.lock() = None;
    }

    /// Makes the files of `wanted` Maglev's, all in one step. Returns the ones whose name is taken: nothing changes for
    /// those. Short when `make` was called before.
    pub(crate) fn take(&self, wanted: &[Place], piece_len: u64) -> anyhow::Result<BTreeSet<usize>> {
        let taken = self.make(wanted, piece_len).and_then(|there| {
            let mut made = self.made.lock();
            let mut g = self.files.write();
            let mine: Vec<&Place> = wanted.iter().filter(|w| g.contains(&w.file) && made.contains_key(&w.file)).collect();
            let late = self.touched.lock().clone().unwrap_or_default();
            for w in &mine {
                if late.range(w.pieces(piece_len)).next().is_some() {
                    self.worked();
                    let target = OpenOptions::new().write(true).open(&w.path)?;
                    self.copy_kept(&target, piece_len, w, &late)?;
                }
            }
            let taken: BTreeSet<usize> = mine.iter().map(|w| w.file).collect();
            let files = g.difference(&taken).copied().collect();
            self.save(&mut g, files)?;
            made.retain(|file, _| !taken.contains(file));
            if made.is_empty() {
                *self.touched.lock() = None;
            }
            Ok(there)
        });
        if taken.is_err() {
            self.unmake();
        }
        taken
    }

    /// Copies the bytes that `pieces` have for a file into it.
    fn copy_kept(&self, target: &File, piece_len: u64, w: &Place, pieces: &BTreeSet<u64>) -> anyhow::Result<()> {
        for piece in pieces.range(w.pieces(piece_len)) {
            let at_piece = piece * piece_len;
            let kept = File::open(self.piece_path(*piece)?)?;
            // A piece still on its way may end before the file does.
            let to = (at_piece + kept.metadata()?.len()).min(w.start + w.len);
            let mut at = at_piece.max(w.start);
            let mut buf = vec![0u8; 65536];
            while at < to {
                let n = usize::try_from(to - at).unwrap_or(usize::MAX).min(buf.len());
                kept.pread_exact(at - at_piece, &mut buf[..n])?;
                target.pwrite_all(at - w.start, &buf[..n])?;
                at += n as u64;
            }
        }
        Ok(())
    }
}

impl Place {
    /// The pieces the file has bytes in.
    fn pieces(&self, piece_len: u64) -> Range<u64> {
        self.start / piece_len..(self.start + self.len).div_ceil(piece_len)
    }
}
