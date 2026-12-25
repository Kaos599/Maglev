//! MAGLEV PATCH (hunk 36, see MAGLEV_PATCH.md): files of a torrent that Maglev never took. The user left them out, so
//! whatever is at their names is somebody else's. A wanted file often shares a piece with one of them; the bytes that
//! piece has for the other file are kept here, in the folder of the saved session, one file per piece.

use std::{
    collections::BTreeSet,
    fs::{File, OpenOptions},
    io,
    ops::Range,
    path::{Path, PathBuf},
};

use parking_lot::RwLock;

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
}

impl NotOurs {
    /// `new`: the record of a torrent that is being added. Without it the saved one counts.
    pub(crate) fn open(dir: Option<PathBuf>, new: Option<Vec<usize>>) -> anyhow::Result<Self> {
        let files = match (new, &dir) {
            (Some(files), Some(dir)) => {
                // Left by an earlier torrent of the same hash.
                forget(dir)?;
                let files = files.into_iter().collect();
                write_record(dir, &files)?;
                files
            }
            (Some(files), None) => files.into_iter().collect(),
            (None, Some(dir)) => read_record(dir)?.unwrap_or_default(),
            (None, None) => BTreeSet::new(),
        };
        Ok(Self { dir, files: RwLock::new(files) })
    }

    pub(crate) fn list(&self) -> BTreeSet<usize> {
        self.files.read().clone()
    }

    pub(crate) fn contains(&self, file: usize) -> bool {
        self.files.read().contains(&file)
    }

    /// Adds `more` to the record.
    pub(crate) fn leave(&self, more: &BTreeSet<usize>) -> anyhow::Result<()> {
        let mut g = self.files.write();
        let files = g.union(more).copied().collect();
        self.save(&mut g, files)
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
                    f.pwrite_all(within, &buf[range])
                })?;
                at += buf.len() as u64;
            }
            Ok(())
        })
    }

    /// Makes `file` Maglev's, at `path`, with what is kept of its pieces. False, and nothing changed, when a file is
    /// there already. `start` and `len`: the file's place in the torrent.
    pub(crate) fn take(&self, file: usize, path: &Path, piece_len: u64, start: u64, len: u64) -> anyhow::Result<bool> {
        let mut g = self.files.write();
        if !g.contains(&file) {
            return Ok(true);
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let target = match OpenOptions::new().create_new(true).write(true).open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(false),
            Err(e) => return Err(e.into()),
        };
        let mut files = g.clone();
        files.remove(&file);
        let done = self
            .copy_kept(&target, piece_len, start, len)
            .and_then(|()| Ok(target.sync_all()?))
            .and_then(|()| self.save(&mut g, files));
        if done.is_err() {
            // Made a moment ago by this call.
            let _ = std::fs::remove_file(path);
        }
        done.map(|()| true)
    }

    fn copy_kept(&self, target: &File, piece_len: u64, start: u64, len: u64) -> anyhow::Result<()> {
        let Some(dir) = &self.dir else { return Ok(()) };
        let end = start + len;
        for entry in std::fs::read_dir(dir)? {
            let entry = entry?;
            let Some(piece) = entry.file_name().to_str().and_then(|n| n.parse::<u64>().ok()) else { continue };
            let from = (piece * piece_len).max(start);
            let kept = File::open(entry.path())?;
            // A piece still on its way may end before the file does.
            let to = (piece * piece_len + kept.metadata()?.len()).min(end);
            let mut at = from;
            let mut buf = vec![0u8; 65536];
            while at < to {
                let n = usize::try_from(to - at).unwrap_or(usize::MAX).min(buf.len());
                kept.pread_exact(at - piece * piece_len, &mut buf[..n])?;
                target.pwrite_all(at - start, &buf[..n])?;
                at += n as u64;
            }
        }
        Ok(())
    }
}
