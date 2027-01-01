use std::{
    fs::File,
    io::IoSlice,
    ops::{Deref, DerefMut},
    path::PathBuf,
};

use anyhow::Context;
use parking_lot::{RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::Error;
use super::directories::Directories;

pub trait OurFileExt {
    fn pwrite_all_vectored(&self, offset: u64, bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize>;
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()>;
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()>;
}

impl OurFileExt for File {
    #[cfg(unix)]
    fn pwrite_all_vectored(&self, offset: u64, mut bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize> {
        write_all_at(
            offset,
            &mut bufs,
            |offset, bufs| pwrite_vectored_at(self, offset, bufs),
            |_| Ok(()),
        )
    }

    #[cfg(not(unix))]
    fn pwrite_all_vectored(&self, offset: u64, bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize> {
        match (bufs[0].len(), bufs[1].len()) {
            (len, 0) if len > 0 => {
                self.pwrite_all(offset, &bufs[0])?;
                Ok(len)
            }
            (0, len) if len > 0 => {
                self.pwrite_all(offset, &bufs[1])?;
                Ok(len)
            }
            (0, 0) => Ok(0),
            (l0, l1) => {
                // concatenate the buffers in memory so that we issue one write call instead of 2
                // assumes the message is <= CHUNK_SIZE
                use librqbit_core::constants::CHUNK_SIZE;
                let mut buf = [0u8; CHUNK_SIZE as usize];

                buf.get_mut(..l0)
                    .context("buf too small")?
                    .copy_from_slice(&bufs[0]);
                buf.get_mut(l0..l0 + l1)
                    .context("buf too small")?
                    .copy_from_slice(&bufs[1]);
                self.pwrite_all(offset, &buf[..l0 + l1])?;
                Ok(l0 + l1)
            }
        }
    }

    #[cfg(unix)]
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        use std::os::unix::fs::FileExt;

        Ok(self.read_exact_at(buf, offset)?)
    }

    #[cfg(windows)]
    fn pread_exact(&self, mut offset: u64, mut buf: &mut [u8]) -> anyhow::Result<()> {
        use std::os::windows::fs::FileExt;
        while !buf.is_empty() {
            let n = self.seek_read(buf, offset)?;
            if n == 0 {
                return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "eof").into());
            }
            offset += n as u64;
            buf = &mut buf[n..];
        }
        Ok(())
    }

    #[cfg(not(any(windows, unix)))]
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        anyhow::bail!("pread_exact not implemented for your platform")
    }

    #[cfg(unix)]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        use std::os::unix::fs::FileExt;
        Ok(self.write_all_at(buf, offset)?)
    }

    #[cfg(windows)]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        use std::os::windows::fs::FileExt;

        let mut remaining = buf.len();
        let mut buf = buf;
        let mut offset = offset;
        while remaining > 0 {
            let written = self.seek_write(&buf[..remaining], offset)?;
            remaining -= written;
            offset += written as u64;
            buf = &buf[written..];
        }
        Ok(())
    }

    #[cfg(not(any(windows, unix)))]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        anyhow::bail!("pwrite_all not implemented for your platform")
    }
}

#[cfg(unix)]
fn pwrite_vectored_at(file: &File, offset: u64, bufs: &[IoSlice<'_>]) -> anyhow::Result<usize> {
    // Most chunks fit the first receive buffer. Avoid importing an iovec for
    // one contiguous slice, also when only the tail of a short write remains.
    if bufs.len() == 1 || bufs[0].is_empty() || bufs[1].is_empty() {
        return pwrite_first_slice_at(file, offset, bufs);
    }
    match nix::libc::off_t::try_from(offset) {
        Ok(offset) => nix::sys::uio::pwritev(file, bufs, offset).context("error calling pwritev"),
        // On 32-bit Android pwritev cannot address offsets past 2 GiB. FileExt
        // uses pwrite64 there, so write the remaining slices one at a time.
        Err(_) => pwrite_first_slice_at(file, offset, bufs),
    }
}

#[cfg(unix)]
fn pwrite_first_slice_at(file: &File, offset: u64, bufs: &[IoSlice<'_>]) -> anyhow::Result<usize> {
    use std::os::unix::fs::FileExt;

    let buf = bufs.iter().find(|buf| !buf.is_empty()).expect("write needs a nonempty slice");
    Ok(file.write_at(buf, offset)?)
}

#[cfg(unix)]
fn write_all_at(
    mut offset: u64,
    mut bufs: &mut [IoSlice<'_>],
    mut write: impl FnMut(u64, &[IoSlice<'_>]) -> anyhow::Result<usize>,
    mut checkpoint: impl FnMut(Option<u64>) -> anyhow::Result<()>,
) -> anyhow::Result<usize> {
    let len: usize = bufs.iter().map(|buf| buf.len()).sum();
    let mut remaining = len;
    while remaining != 0 {
        let written = match write(offset, bufs) {
            Ok(written) => written,
            Err(error) => {
                if error.downcast_ref::<std::io::Error>().is_some_and(|io_error| {
                    io_error.kind() == std::io::ErrorKind::Interrupted
                }) || error.downcast_ref::<nix::errno::Errno>() == Some(&nix::errno::Errno::EINTR)
                {
                    checkpoint(None)?;
                    continue;
                }
                return Err(error);
            }
        };
        if written == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::WriteZero,
                "failed to write whole buffer",
            )
            .into());
        }
        remaining -= written;
        if remaining != 0 {
            // Capture this successful write before the next syscall can fail.
            offset = offset.checked_add(written as u64).context("write offset overflow")?;
            checkpoint(Some(offset))?;
            IoSlice::advance_slices(&mut bufs, written);
        }
    }
    Ok(len)
}

#[cfg(unix)]
#[derive(Debug, Clone, PartialEq, Eq)]
struct FileVersion {
    device: u64,
    inode: u64,
    size: u64,
    modified: (i64, i64),
    changed: (i64, i64),
}

#[cfg(unix)]
impl FileVersion {
    fn from_metadata(metadata: std::fs::Metadata) -> Option<Self> {
        use std::os::unix::fs::MetadataExt;

        metadata.is_file().then(|| Self {
            device: metadata.dev(),
            inode: metadata.ino(),
            size: metadata.len(),
            modified: (metadata.mtime(), metadata.mtime_nsec()),
            changed: (metadata.ctime(), metadata.ctime_nsec()),
        })
    }

    fn read(file: &File) -> Option<Self> {
        file.metadata().ok().and_then(Self::from_metadata)
    }

    fn matches_write(&self, before: &Self, end: u64) -> bool {
        self.device == before.device
            && self.inode == before.inode
            && self.size == before.size.max(end)
    }

    /// Android can set the change time of a finished file without a write, and shared storage passes the new time on with
    /// a later read. An edit of the same length that puts the modification time back looks the same from here, so only the
    /// torrent's piece hashes can tell the two apart.
    fn only_change_time_moved(&self, now: &Self) -> bool {
        self.device == now.device
            && self.inode == now.inode
            && self.size == now.size
            && self.modified == now.modified
            && self.changed != now.changed
    }
}

/// What a file looked like just before its bytes were read to prove them. See `OpenedFile::start_proof`.
#[derive(Debug)]
pub struct FileProof {
    #[cfg(unix)]
    version: FileVersion,
}

#[derive(Default, Debug)]
struct OpenedFileLocked {
    directories: Option<std::sync::Arc<Directories>>,
    #[allow(unused)]
    path: PathBuf,
    fd: Option<File>,
    #[cfg(unix)]
    version: Option<FileVersion>,
    /// A changed version after a failed write can identify the retry target, never authorize deletion.
    #[cfg(unix)]
    retry_only: bool,
    /// The change time moved alone, so the bytes still have to be proved by the torrent's piece hashes.
    #[cfg(unix)]
    unproved: bool,
    #[cfg(windows)]
    tried_marking_sparse: bool,
}

impl Deref for OpenedFileLocked {
    type Target = Option<File>;

    fn deref(&self) -> &Self::Target {
        &self.fd
    }
}

impl DerefMut for OpenedFileLocked {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.fd
    }
}

impl OpenedFileLocked {
    /// Takes a file opened by its path. Without a descriptor the inode number could go to another file, so a version kept
    /// from before has to match in every part, the change time too: a copy someone put there can have the right bytes.
    fn hold(&mut self, file: File) {
        #[cfg(unix)]
        if self.version.as_ref().is_some_and(|version| FileVersion::read(&file).as_ref() != Some(version)) {
            self.version = None;
            self.retry_only = true;
        }
        self.fd = Some(file);
    }

    /// Reads the version of the open file. A change time that moved alone is taken over, and the bytes count as unproved
    /// from then on, also through later writes and after the file is closed.
    #[cfg(unix)]
    fn follow_change_time(&mut self) -> Option<FileVersion> {
        let now = self.fd.as_ref().and_then(FileVersion::read);
        if let (Some(kept), Some(now)) = (&self.version, &now)
            && kept.only_change_time_moved(now)
        {
            self.version = Some(now.clone());
            self.unproved = true;
        }
        now
    }
}

#[derive(Debug)]
pub(crate) struct OpenedFile {
    file: RwLock<OpenedFileLocked>,
}

impl OpenedFile {
    /// A skipped or missing member has no descriptor until its first use.
    pub(super) fn new(path: PathBuf, fd: Option<File>, directories: std::sync::Arc<Directories>) -> Self {
        Self {
            file: RwLock::new(OpenedFileLocked {
                path,
                #[cfg(unix)]
                version: fd.as_ref().and_then(FileVersion::read),
                fd,
                directories: Some(directories),
                ..Default::default()
            }),
        }
    }

    pub fn new_dummy() -> Self {
        Self { file: RwLock::new(Default::default()) }
    }

    /// MAGLEV PATCH (hunk 25): drops the open handle but keeps the path, so the next `lock_or_open`
    /// opens (and, for writes, creates) the file by path again. Waits for readers and writers that
    /// hold the handle. A no-op for a padding file or a file that was taken on pause.
    pub fn close(&self) {
        let mut state = self.file.write();
        state.fd = None;
        #[cfg(unix)]
        {
            state.version = None;
            state.unproved = false;
        }
    }

    /// MAGLEV PATCH (hunk 41)
    pub(super) fn path(&self) -> PathBuf {
        self.file.read().path.clone()
    }

    /// Only used on storage taken out of service. Never pin an unlinked file while waiting for space.
    #[cfg(unix)]
    pub fn detach_after_failure(&self) {
        let mut state = self.file.write();
        state.follow_change_time();
        if let Some(file) = state.fd.take() {
            if state.version.is_some() && FileVersion::read(&file) != state.version {
                state.version = None;
                state.retry_only = true;
            }
        }
    }

    /// Lazy skipped members may have no prior version. Lost evidence for a previously
    /// tracked member is different and cannot be treated as a new selection.
    #[cfg(unix)]
    pub fn check_for_retry(&self) -> anyhow::Result<()> {
        let state = self.file.read();
        if state.version.is_some() || state.retry_only {
            let named = Self::check_selected_locked(&state, &state.path, true)?;
            // The check that follows a retry writes over pieces that don't match, so an edit would be lost.
            if named && state.unproved {
                return Err(crate::storage::StaleSelectedFile.into());
            }
        }
        Ok(())
    }

    /// Keep the version of an exclusive creation even if another member fails later.
    /// An existing occupant never becomes new deletion proof on a failed retry.
    #[cfg(unix)]
    pub fn open_for_retry(&self, max_len: u64) -> anyhow::Result<File> {
        let mut state = self.file.write();
        let mut options = std::fs::OpenOptions::new();
        options.read(true).write(true);
        match options.open(&state.path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let file = options.create_new(true).open(&state.path).map_err(super::MemberAccessDenied::classify)?;
                state.version = FileVersion::read(&file);
                state.retry_only = false;
                state.unproved = false;
                Ok(file)
            }
            Ok(file) => {
                let actual = FileVersion::read(&file).ok_or(crate::storage::StaleSelectedFile)?;
                if actual.size > max_len || state.unproved
                    || state.version.as_ref().map_or(state.retry_only, |v| v != &actual)
                {
                    return Err(crate::storage::StaleSelectedFile.into());
                }
                Ok(file)
            }
            Err(e) => Err(super::MemberAccessDenied::classify(e)),
        }
    }

    /// MAGLEV PATCH (hunk 25): opens the file by its path when it has no handle. `create` makes a
    /// missing file (and its folders); without it a missing file is an error. A file with no path
    /// (padding, or the old storage after `take`) stays closed and gives `FsFileIsNone`.
    fn reopen(g: &mut OpenedFileLocked, create: bool) -> anyhow::Result<()> {
        if g.fd.is_some() {
            return Ok(());
        }
        if g.path.as_os_str().is_empty() {
            return Err(Error::FsFileIsNone.into());
        }
        if create {
            if let Some(parent) = g.path.parent() {
                g.directories.as_ref().ok_or(Error::FsFileIsNone)?.prepare(parent)?;
            }
        }
        let mut options = std::fs::OpenOptions::new();
        options.read(true).write(true);
        if create {
            match options.clone().create_new(true).open(&g.path) {
                Ok(file) => {
                    #[cfg(unix)]
                    {
                        g.version = FileVersion::read(&file);
                        g.retry_only = false;
                        g.unproved = false;
                    }
                    g.fd = Some(file);
                    return Ok(());
                }
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error.into()),
            }
        }
        let file = options.open(&g.path)
            .with_context(|| format!("error opening {:?} in read/write mode", g.path))?;
        g.hold(file);
        Ok(())
    }

    /// Reopen a saved copy for seeding without needing write access or creating missing files.
    pub(super) fn lock_read_only(&self) -> anyhow::Result<impl Deref<Target = File>> {
        if self.file.read().fd.is_none() {
            let mut state = self.file.write();
            if state.fd.is_none() {
                let file = File::open(&state.path).map_err(super::MemberAccessDenied::classify)?;
                state.hold(file);
            }
        }
        Ok(self.lock_read()?)
    }

    /// MAGLEV PATCH (hunk 25): `lock_read`, but a closed file is opened first. Writes pass
    /// `create = true`; reads and truncation pass `false` so they never make an empty file appear.
    pub fn lock_or_open(&self, create: bool) -> anyhow::Result<impl Deref<Target = File>> {
        if self.file.read().fd.is_none() {
            Self::reopen(&mut self.file.write(), create)?;
        }
        Ok(self.lock_read()?)
    }

    #[cfg(unix)]
    pub fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        self.write_all_at(offset, &mut [IoSlice::new(buf)], pwrite_first_slice_at)?;
        Ok(())
    }

    #[cfg(unix)]
    pub fn pwrite_all_vectored(
        &self, offset: u64, mut bufs: [IoSlice<'_>; 2],
    ) -> anyhow::Result<usize> {
        self.write_all_at(offset, &mut bufs, pwrite_vectored_at)
    }

    #[cfg(unix)]
    fn write_all_at(
        &self,
        offset: u64,
        bufs: &mut [IoSlice<'_>],
        mut write: impl FnMut(&File, u64, &[IoSlice<'_>]) -> anyhow::Result<usize>,
    ) -> anyhow::Result<usize> {
        let len: usize = bufs.iter().map(|buf| buf.len()).sum();
        let write_end = if len == 0 {
            None
        } else {
            Some(offset.checked_add(len as u64).context("write offset overflow")?)
        };
        self.modify_with_progress(true, write_end, |file, checkpoint| {
            write_all_at(offset, bufs, |offset, bufs| write(file, offset, bufs), checkpoint)
        })
    }

    #[cfg(unix)]
    pub fn modify<T>(
        &self, create: bool, write: impl FnOnce(&File) -> anyhow::Result<T>,
    ) -> anyhow::Result<T> {
        self.modify_with_progress(create, None, |file, _| write(file))
    }

    /// Advance the expected version only across a write that started from known bytes.
    /// A nonempty positioned write may grow the file only through its final offset.
    #[cfg(unix)]
    fn modify_with_progress<T>(
        &self,
        create: bool,
        write_end: Option<u64>,
        write: impl FnOnce(&File, &mut dyn FnMut(Option<u64>) -> anyhow::Result<()>) -> anyhow::Result<T>,
    ) -> anyhow::Result<T> {
        // Keep the descriptor check, optional reopen and version tracking under
        // one lock. No reader-to-writer handoff for each torrent chunk.
        let mut state = self.file.write();
        if state.fd.is_none() {
            Self::reopen(&mut state, create)?;
        }
        // Our own write gives the file new times. Note first that the change time had moved, or an edit would be forgotten.
        let before = state.follow_change_time();
        let file = state.fd.as_ref().ok_or(Error::FsFileIsNone)?;
        let mut known = state.version.is_some() && before == state.version;
        let mut progress = None;
        let result = write(file, &mut |written_end| {
            if known {
                let before = progress.as_ref().or(state.version.as_ref()).unwrap();
                let current = FileVersion::read(file);
                known = current.as_ref().is_some_and(|current| match written_end {
                    // A short write can only extend the file through the bytes it reported.
                    Some(end) => current.matches_write(before, end),
                    // An interrupted syscall reported no bytes. It cannot explain a change.
                    None => current == before,
                });
                if !known {
                    return Err(crate::storage::StaleSelectedFile.into());
                }
                progress = current;
            }
            Ok(())
        });
        let mut after = known.then(|| FileVersion::read(file)).flatten();
        let expected = progress.as_ref().or(state.version.as_ref());
        let result = result.and_then(|value| {
            if let Some((before, end)) = expected.zip(write_end).filter(|_| known) {
                if !after.as_ref().is_some_and(|current| current.matches_write(before, end)) {
                    after = None;
                    return Err(crate::storage::StaleSelectedFile.into());
                }
            }
            Ok(value)
        });
        if state.version.is_some() && (after.is_none() || (result.is_err() && after.as_ref() != expected)) {
            state.retry_only = true;
        }
        state.version = after;
        result
    }

    /// An error unless the file may go as it is. A file whose change time moved alone is refused until `start_proof` and
    /// `finish_proof` showed that its bytes are the torrent's.
    /// Only failed storage retains a version without a descriptor. Ordinary close clears both.
    pub fn check_selected(&self, path: &std::path::Path) -> anyhow::Result<()> {
        #[cfg_attr(not(unix), allow(unused_mut))]
        let mut state = self.file.write();
        #[cfg(unix)]
        state.follow_change_time();
        Self::check_removable(&state, path)?;
        Ok(())
    }

    /// Whether the name is still there. Both the check of a batch and the unlink itself ask this, so neither depends on the
    /// other to refuse a file that is not proved.
    fn check_removable(state: &OpenedFileLocked, path: &std::path::Path) -> anyhow::Result<bool> {
        let named = Self::check_selected_locked(state, path, false)?;
        #[cfg(unix)]
        if named && state.unproved {
            tracing::warn!("only the change time of a torrent file moved, and its bytes are not proved");
            return Err(crate::storage::StaleSelectedFile.into());
        }
        Ok(named)
    }

    /// Notes what the file looks like before the caller reads its bytes. None when it needs no proof. `len` is its length in
    /// the torrent: the hashes say nothing about bytes after that.
    #[cfg(unix)]
    pub fn start_proof(&self, path: &std::path::Path, len: u64) -> anyhow::Result<Option<FileProof>> {
        let mut state = self.file.write();
        state.follow_change_time();
        if !Self::check_selected_locked(&state, path, false)? || !state.unproved {
            return Ok(None);
        }
        let version = state.version.clone().filter(|version| version.size == len)
            .ok_or(crate::storage::StaleSelectedFile)?;
        Ok(Some(FileProof { version }))
    }

    /// The bytes read since `start_proof` are the torrent's. That holds for the file only if no part of its version moved
    /// meanwhile, so a change time that moved again is not taken over here: it can be an edit of bytes already read.
    #[cfg(unix)]
    pub fn finish_proof(&self, path: &std::path::Path, proof: &FileProof) -> anyhow::Result<()> {
        let mut state = self.file.write();
        if state.version.as_ref() != Some(&proof.version) || !Self::check_selected_locked(&state, path, false)? {
            return Err(crate::storage::StaleSelectedFile.into());
        }
        state.unproved = false;
        Ok(())
    }

    /// A second descriptor to read the bytes through without holding up this file. One that is closed is opened by its path,
    /// and when it has a version it has to be that very file.
    #[cfg(unix)]
    pub fn open_for_proof(&self) -> anyhow::Result<Self> {
        let state = self.file.read();
        let file = match &state.fd {
            Some(file) => file.try_clone()?,
            None => {
                let file = File::open(&state.path)?;
                if state.version.is_some() && FileVersion::read(&file) != state.version {
                    return Err(crate::storage::StaleSelectedFile.into());
                }
                file
            }
        };
        Ok(Self {
            file: RwLock::new(OpenedFileLocked { path: state.path.clone(), fd: Some(file), ..Default::default() }),
        })
    }

    pub fn remove_selected(&self, path: &std::path::Path) -> anyhow::Result<bool> {
        let mut state = self.file.write();
        let named = Self::check_removable(&state, path)?;
        if named {
            std::fs::remove_file(path)?;
        }
        #[cfg(unix)]
        {
            state.version = None;
            state.unproved = false;
            if let Some(file) = state.fd.as_ref().filter(|file| is_unlinked(file)) {
                // Boundary pieces still need the descriptor. Reclaim space only after the
                // filesystem confirms that this inode has no names left, including aliases.
                if named {
                    if let Err(error) = file.set_len(0) {
                        tracing::warn!(%error, "could not reclaim blocks from an unlinked file");
                    }
                }
                return Ok(named);
            }
        }
        state.fd = None;
        Ok(named)
    }

    fn check_selected_locked(
        state: &OpenedFileLocked, path: &std::path::Path, for_retry: bool,
    ) -> anyhow::Result<bool> {
        use crate::storage::StaleSelectedFile;

        if state.path != path {
            return Err(StaleSelectedFile.into());
        }
        let metadata = match std::fs::symlink_metadata(path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if state.fd.is_none() {
                    return Ok(false);
                }
                #[cfg(unix)]
                if state.fd.as_ref().is_some_and(is_unlinked) {
                    return Ok(false);
                }
                return Err(StaleSelectedFile.into());
            }
            Err(_) => return Err(StaleSelectedFile.into()),
        };
        #[cfg(unix)]
        if let Some(named) = FileVersion::from_metadata(metadata) {
            let matches = state.version.as_ref() == Some(&named)
                && state.fd.as_ref().is_none_or(|file| FileVersion::read(file).as_ref() == Some(&named));
            if matches && (for_retry || !state.retry_only) {
                return Ok(true);
            }
            // The person only reads that it couldn't be removed. This says which part differs, without the file's name.
            tracing::warn!(
                kept = ?state.version, found = ?named, open = state.fd.is_some(), retry_only = state.retry_only,
                "a torrent file is not as Maglev left it"
            );
        }
        #[cfg(not(unix))]
        let _ = (metadata, for_retry);
        Err(StaleSelectedFile.into())
    }

    pub fn take_clone(&self) -> anyhow::Result<Self> {
        let f = std::mem::take(&mut *self.file.write());
        Ok(Self {
            file: RwLock::new(f),
        })
    }

    pub fn lock_read(&self) -> crate::Result<impl Deref<Target = File>> {
        RwLockReadGuard::try_map(self.file.read(), |f| f.as_ref())
            .ok()
            .ok_or(Error::FsFileIsNone)
    }

    #[allow(dead_code)]
    pub fn lock_write(&self) -> crate::Result<impl DerefMut<Target = File>> {
        RwLockWriteGuard::try_map(self.file.write(), |f| f.as_mut())
            .ok()
            .ok_or(Error::FsFileIsNone)
    }

    #[cfg(windows)]
    pub fn try_mark_sparse(&self) -> crate::Result<impl Deref<Target = File>> {
        {
            let g = self.file.read();
            if g.tried_marking_sparse {
                return RwLockReadGuard::try_map(g, |f| f.fd.as_ref())
                    .ok()
                    .ok_or(Error::FsFileIsNone);
            }
        }
        let mut g = self.file.write();
        if !g.tried_marking_sparse {
            g.tried_marking_sparse = true;
            let f = g.fd.as_ref().ok_or(Error::FsFileIsNone)?;
            let marked = super::sparse::mark_file_sparse(f);
            tracing::debug!(path=?g.path, marked, "marking sparse");
        }
        let g = parking_lot::RwLockWriteGuard::downgrade(g);
        Ok(RwLockReadGuard::try_map(g, |f| f.fd.as_ref()).ok().unwrap())
    }
}

#[cfg(unix)]
fn is_unlinked(file: &File) -> bool {
    use std::os::unix::fs::MetadataExt;

    file.metadata().is_ok_and(|metadata| metadata.nlink() == 0)
}

#[cfg(test)]
mod tests {
    use std::io::{IoSlice, Read};

    use librqbit_core::constants::CHUNK_SIZE;
    use peer_binary_protocol::DoubleBufHelper;
    use tempfile::TempDir;

    use crate::storage::filesystem::opened_file::OurFileExt;

    // Writes every split of a random buffer at `offset` with `write`, and checks the file
    // holds exactly those bytes there.
    fn check_pwrite_all_vectored(
        name: &str,
        offset: u64,
        write: impl Fn(&std::fs::File, u64, [IoSlice<'_>; 2]) -> anyhow::Result<usize>,
    ) {
        use std::io::Seek;

        let td = TempDir::with_prefix(name).unwrap();
        let mut tmp_buf = [0u8; CHUNK_SIZE as usize];
        for bufsize in [10000usize, CHUNK_SIZE as usize] {
            let mut buf = vec![0u8; bufsize];
            rand::fill(&mut buf[..]);
            for split_point in [0, bufsize / 2, bufsize] {
                let path = td.path().join(format!("file_{bufsize}_{split_point}"));
                let file = std::fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&path)
                    .unwrap();
                let (first, second) = buf.split_at(split_point);
                let bufs = DoubleBufHelper::new(first, second).as_ioslices(bufsize);
                assert_eq!(write(&file, offset, bufs).unwrap(), bufsize, "{path:?}");

                let mut file = std::fs::File::open(&path).unwrap();
                assert_eq!(
                    file.metadata().unwrap().len(),
                    offset + bufsize as u64,
                    "{path:?}"
                );
                file.seek(std::io::SeekFrom::Start(offset)).unwrap();
                file.read_exact(&mut tmp_buf[..bufsize]).unwrap();
                assert_eq!(&tmp_buf[..bufsize], buf);
            }
        }
    }

    #[test]
    fn test_pwrite_all_vectored() {
        check_pwrite_all_vectored("test_pwrite_all_vectored", 0, |f, offset, bufs| {
            f.pwrite_all_vectored(offset, bufs)
        });
    }

    // 2 GiB is where a 32-bit off_t runs out. On a 64-bit host this still goes through
    // pwritev, so it cannot reproduce the 32-bit failure; on a 32-bit target the same
    // test takes the fallback.
    //
    // Unix only, and not because the code under test is: writing at this offset leaves a
    // 2 GiB hole, which is free where files are sparse by default and is not on NTFS,
    // where Windows zero-fills it -- six files of it, more than a CI runner has room or
    // time for. Windows takes the seek_write path below, whose offset is a u64 with no
    // such boundary, so there is nothing there for this test to find.
    #[cfg(unix)]
    #[test]
    fn test_pwrite_all_vectored_past_2gib() {
        check_pwrite_all_vectored(
            "test_pwrite_all_vectored_past_2gib",
            1u64 << 31,
            |f, offset, bufs| f.pwrite_all_vectored(offset, bufs),
        );
    }

    // The fallback itself, at an offset a 32-bit off_t cannot hold: the path a 32-bit
    // Android device takes for every write past 2 GiB into a file.
    #[cfg(unix)]
    #[test]
    fn test_pwrite_all_unvectored_past_2gib() {
        check_pwrite_all_vectored(
            "test_pwrite_all_unvectored_past_2gib",
            (1u64 << 31) + 12345,
            |file, offset, mut bufs| {
                super::write_all_at(
                    offset,
                    &mut bufs,
                    |offset, bufs| super::pwrite_first_slice_at(file, offset, bufs),
                    |_| Ok(()),
                )
            },
        );
    }
}

#[cfg(all(test, unix))]
#[test]
fn partial_write_retry_rejects_replacement_even_of_same_length() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("member");
    let member = OpenedFile::new(path.clone(), Some(File::create_new(&path)?), Directories::new(dir.path().to_owned()));
    let err = member.modify(false, |file| -> anyhow::Result<()> {
        file.pwrite_all(0, b"partial")?;
        Err(std::io::Error::from_raw_os_error(nix::libc::ENOSPC).into())
    }).unwrap_err();
    assert_eq!(err.downcast_ref::<std::io::Error>().unwrap().raw_os_error(), Some(nix::libc::ENOSPC));
    member.detach_after_failure();
    assert!(member.check_selected(&path).is_err(), "partial progress is not deletion proof");
    drop(member.open_for_retry(16)?);
    std::fs::rename(&path, dir.path().join("original"))?;
    std::fs::write(&path, b"another")?;
    assert!(member.open_for_retry(16).is_err(), "retry adopted a replacement");
    assert!(member.remove_selected(&path).is_err());
    assert_eq!(std::fs::read(&path)?, b"another");
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn short_write_then_disk_full_preserves_only_verified_deletion() -> anyhow::Result<()> {
    use std::os::unix::fs::FileExt;

    let dir = tempfile::tempdir()?;
    for case in [
        "same",
        "replacement",
        "changed during failed write",
        "changed during short write",
        "interrupted",
        "changed during interrupted write",
    ] {
        let path = dir.path().join(case);
        let member = OpenedFile::new(path.clone(), Some(File::create_new(&path)?), Directories::new(dir.path().to_owned()));
        let mut bufs = [IoSlice::new(b"partial"), IoSlice::new(b"remaining")];
        let mut interrupted = false;
        let err = member
            .write_all_at(0, &mut bufs, |file, offset, bufs| {
                if offset == 0 {
                    assert_eq!(bufs[0].len(), 7);
                    let written = file.write_at(&bufs[0][..4], offset)?;
                    assert_eq!(written, 4);
                    if case == "changed during short write" {
                        std::fs::OpenOptions::new().write(true).open(&path)?.set_len(5)?;
                    }
                    return Ok(written);
                }
                assert_eq!(offset, 4);
                assert_eq!(&*bufs[0], b"ial");
                assert_eq!(&*bufs[1], b"remaining");
                if !interrupted && case == "interrupted" {
                    interrupted = true;
                    return Err(anyhow::Error::new(nix::errno::Errno::EINTR).context("error calling pwritev"));
                }
                if !interrupted && case == "changed during interrupted write" {
                    interrupted = true;
                    std::fs::OpenOptions::new().write(true).open(&path)?.set_len(5)?;
                    return Err(std::io::Error::from_raw_os_error(nix::libc::EINTR).into());
                }
                if matches!(case, "changed during short write" | "changed during interrupted write") {
                    return Ok(file.write_at(&bufs[0], offset)?);
                }
                if case == "changed during failed write" {
                    file.set_len(5)?;
                }
                Err(std::io::Error::from_raw_os_error(nix::libc::ENOSPC).into())
            })
            .unwrap_err();
        if matches!(case, "changed during short write" | "changed during interrupted write") {
            assert!(err.is::<crate::storage::StaleSelectedFile>());
        } else {
            assert_eq!(err.downcast_ref::<std::io::Error>().unwrap().raw_os_error(), Some(nix::libc::ENOSPC));
        }
        member.detach_after_failure();
        assert!(member.lock_read().is_err());

        match case {
            "same" | "interrupted" => {
                assert_eq!(std::fs::read(&path)?, b"part");
                member.remove_selected(&path)?;
                assert!(!path.exists());
            }
            "replacement" => {
                std::fs::rename(&path, dir.path().join("original"))?;
                std::fs::write(&path, b"safe")?;
                assert!(member.remove_selected(&path).is_err());
                assert_eq!(std::fs::read(&path)?, b"safe");
            }
            _ => {
                assert!(member.remove_selected(&path).is_err());
                assert_eq!(std::fs::read(&path)?, b"part\0");
            }
        }
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn final_write_rejects_unexplained_growth() -> anyhow::Result<()> {
    use std::{io::Write, os::unix::fs::FileExt};

    let dir = tempfile::tempdir()?;
    for (case, short_first, vectored) in [
        ("full scalar write", false, false),
        ("scalar continuation", true, false),
        ("full vectored write", false, true),
        ("vectored continuation", true, true),
    ] {
        let path = dir.path().join(case);
        let file = File::create_new(&path)?;
        file.set_len(16)?;
        let member = OpenedFile::new(
            path.clone(),
            Some(file),
            Directories::new(dir.path().to_owned()),
        );
        let bytes = b"abcdefghijklmnop";
        let mut single = [IoSlice::new(bytes)];
        let mut double = [IoSlice::new(&bytes[..7]), IoSlice::new(&bytes[7..])];
        let bufs: &mut [IoSlice<'_>] = if vectored { &mut double } else { &mut single };
        let result = member.write_all_at(0, bufs, |file, offset, bufs| {
            if short_first && offset == 0 {
                file.write_all_at(&bufs[0][..4], offset)?;
                return Ok(4);
            }

            let written = if vectored {
                pwrite_vectored_at(file, offset, bufs)?
            } else {
                pwrite_first_slice_at(file, offset, bufs)?
            };
            if offset + written as u64 == 16 {
                std::fs::OpenOptions::new().append(true).open(&path)?.write_all(b"!")?;
            }
            Ok(written)
        });
        assert!(result.is_err_and(|error| error.is::<crate::storage::StaleSelectedFile>()), "{case}");
        member.detach_after_failure();
        assert!(member.remove_selected(&path).is_err(), "{case}");
        assert_eq!(std::fs::read(&path)?, b"abcdefghijklmnop!", "{case}");
    }
    Ok(())
}

/// What Android's media scanner does to a finished file: a new change time, with the bytes and their date as they were.
#[cfg(all(test, unix))]
fn change_attributes_only(path: &std::path::Path) -> anyhow::Result<()> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let before = std::fs::metadata(path)?;
    let changed = |m: &std::fs::Metadata| (m.ctime(), m.ctime_nsec());
    // The clock of a file system can tick slowly.
    for _ in 0..1000 {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
        let now = std::fs::metadata(path)?;
        if changed(&now) != changed(&before) {
            assert_eq!(now.modified()?, before.modified()?);
            assert_eq!(now.len(), before.len());
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    anyhow::bail!("the change time did not move")
}

#[cfg(all(test, unix))]
#[test]
fn attributes_changed_by_the_system_do_not_stop_a_removal() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    for case in ["finished", "between writes", "failed"] {
        let path = dir.path().join(case);
        let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
        member.pwrite_all(0, b"first")?;
        change_attributes_only(&path)?;
        match case {
            "between writes" => member.pwrite_all(5, b"second")?,
            "failed" => member.detach_after_failure(),
            _ => {}
        }
        assert!(member.check_selected(&path).is_err(), "{case}");
        assert!(member.remove_selected(&path).is_err(), "{case}: a refused check doesn't let the next call delete");
        let proof = member.start_proof(&path, std::fs::metadata(&path)?.len())?.context("it needs a proof")?;
        member.finish_proof(&path, &proof)?;
        member.check_selected(&path)?;
        assert!(member.remove_selected(&path)?, "{case}");
        assert!(!path.exists(), "{case}");
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn an_edit_or_a_replacement_still_stops_a_removal_after_an_attribute_change() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    for case in ["edited", "replaced", "changed after the descriptor closed"] {
        let path = dir.path().join(case);
        let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
        member.pwrite_all(0, b"mine")?;
        change_attributes_only(&path)?;
        let date = std::fs::metadata(&path)?.modified()?;
        match case {
            "edited" => {
                std::fs::write(&path, b"safe")?;
                // A coarse clock could give the edit the same date.
                File::options().write(true).open(&path)?.set_modified(std::time::UNIX_EPOCH)?;
            }
            "replaced" => {
                // A copy that keeps the date. Only the inode tells it apart.
                let other = dir.path().join("other");
                std::fs::write(&other, b"safe")?;
                File::options().write(true).open(&other)?.set_modified(date)?;
                std::fs::rename(&other, &path)?;
            }
            _ => {
                // An inode number can be used again once nothing holds it, so here the change time counts.
                member.detach_after_failure();
                std::fs::write(&path, b"safe")?;
                File::options().write(true).open(&path)?.set_modified(date)?;
                change_attributes_only(&path)?;
            }
        }
        assert!(member.check_selected(&path).is_err(), "{case}");
        assert!(member.remove_selected(&path).is_err(), "{case}");
        assert_eq!(std::fs::read(&path)?, b"safe", "{case}");
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn a_file_opened_again_still_has_to_match_its_change_time() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    for read_only in [false, true] {
        for changed in [false, true] {
            let path = dir.path().join(format!("{read_only}-{changed}"));
            let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
            member.pwrite_all(0, b"mine")?;
            let date = std::fs::metadata(&path)?.modified()?;
            member.detach_after_failure();
            if changed {
                // Same name, inode, size and date. Only the change time tells that these are other bytes.
                std::fs::write(&path, b"safe")?;
                File::options().write(true).open(&path)?.set_modified(date)?;
                change_attributes_only(&path)?;
            }
            if read_only {
                drop(member.lock_read_only()?);
            } else {
                drop(member.lock_or_open(false)?);
            }
            assert_eq!(member.check_selected(&path).is_ok(), !changed, "{path:?}");
            assert_eq!(member.remove_selected(&path).is_ok(), !changed, "{path:?}");
            assert_eq!(path.exists(), changed, "{path:?}");
        }
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn a_proof_holds_only_for_a_file_that_stayed_as_it_was_while_it_was_read() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    for case in ["still", "touched again", "edited"] {
        let path = dir.path().join(case);
        let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
        member.pwrite_all(0, b"mine")?;
        assert!(member.start_proof(&path, 4)?.is_none(), "nothing moved");
        change_attributes_only(&path)?;
        assert!(member.check_selected(&path).is_err());
        assert!(member.start_proof(&path, 3).is_err(), "the hashes say nothing about the last byte");
        let proof = member.start_proof(&path, 4)?.context("it needs a proof")?;
        match case {
            "touched again" => change_attributes_only(&path)?,
            "edited" => {
                let date = std::fs::metadata(&path)?.modified()?;
                std::fs::write(&path, b"safe")?;
                File::options().write(true).open(&path)?.set_modified(date)?;
                change_attributes_only(&path)?;
            }
            _ => {}
        }
        assert_eq!(member.finish_proof(&path, &proof).is_ok(), case == "still", "{case}");
        assert_eq!(member.check_selected(&path).is_ok(), case == "still", "{case}");
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn a_moved_change_time_is_remembered_through_writes_and_after_closing() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("member");
    let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
    member.pwrite_all(0, b"mine")?;
    member.check_selected(&path)?;
    change_attributes_only(&path)?;
    member.pwrite_all(4, b"more")?;
    assert!(member.remove_selected(&path).is_err());
    assert!(member.check_selected(&path).is_err());
    member.detach_after_failure();
    assert!(member.check_selected(&path).is_err());
    assert!(member.check_for_retry().is_err(), "a retry would write over an edit");
    assert!(member.open_for_retry(8).is_err());

    let proof = member.start_proof(&path, 8)?.context("it needs a proof")?;
    member.finish_proof(&path, &proof)?;
    member.check_selected(&path)?;
    member.check_for_retry()?;
    assert!(member.remove_selected(&path)?);
    Ok(())
}

#[cfg(all(test, unix))]
#[test]
fn a_proof_reads_the_open_file_and_never_one_that_took_its_name() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    for open in [true, false] {
        let path = dir.path().join(format!("{open}"));
        let member = OpenedFile::new(path.clone(), None, Directories::new(dir.path().to_owned()));
        member.pwrite_all(0, b"mine")?;
        if !open {
            member.detach_after_failure();
        }
        let other = dir.path().join("other");
        std::fs::write(&other, b"safe")?;
        std::fs::rename(&other, &path)?;
        if open {
            let mut bytes = [0u8; 4];
            member.open_for_proof()?.lock_read()?.pread_exact(0, &mut bytes)?;
            assert_eq!(&bytes, b"mine");
        } else {
            assert!(member.open_for_proof().is_err());
        }
        assert!(member.start_proof(&path, 4).is_err());
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod directory_receipts {
    use super::{Directories, File, OpenedFile};
    use std::{fs, os::unix::fs::symlink, path::Path};

    #[test]
    fn eager_member_recreates_owned_parents_after_close_and_keeps_siblings() -> anyhow::Result<()> {
        let root = tempfile::tempdir()?;
        let dirs = Directories::new(root.path().to_owned());
        let user = root.path().join("user");
        fs::create_dir(&user)?;
        let parent = user.join("owned/deep");
        dirs.prepare(&parent)?;
        let first = parent.join("a");
        let member = OpenedFile::new(first.clone(), Some(File::create_new(&first)?), dirs.clone());
        assert!(member.remove_selected(&first)?);
        dirs.prune(Path::new("user/owned/deep/a"));
        assert!(!user.join("owned").try_exists()?);

        // Removal can keep an unlinked handle for boundary pieces. Force a fresh open.
        member.close();
        let member = member.take_clone()?;
        member.pwrite_all(0, b"again")?;
        assert_eq!(fs::read(&first)?, b"again");
        let second = parent.join("b");
        let sibling = OpenedFile::new(second.clone(), None, dirs.clone());
        sibling.pwrite_all(0, b"other")?;
        assert!(member.remove_selected(&first)?);
        dirs.prune(Path::new("user/owned/deep/a"));
        assert_eq!(fs::read(&second)?, b"other");
        assert!(sibling.remove_selected(&second)?);
        dirs.prune(Path::new("user/owned/deep/b"));
        assert!(!user.join("owned").try_exists()?);
        assert!(user.is_dir());
        Ok(())
    }

    #[test]
    fn missing_and_replaced_members_do_not_report_an_unlink() -> anyhow::Result<()> {
        let root = tempfile::tempdir()?;
        let dirs = Directories::new(root.path().to_owned());
        let path = root.path().join("owned/a");
        let member = OpenedFile::new(path.clone(), None, dirs);
        member.pwrite_all(0, b"mine")?;
        fs::remove_file(&path)?;
        assert!(!member.remove_selected(&path)?);
        assert!(root.path().join("owned").is_dir());
        fs::write(&path, b"safe")?;
        assert!(member.remove_selected(&path).is_err());
        assert_eq!(fs::read(&path)?, b"safe");
        Ok(())
    }

    #[test]
    fn pruning_rechecks_directory_identity_and_refuses_linked_ancestors() -> anyhow::Result<()> {
        for linked in [false, true] {
            let root = tempfile::tempdir()?;
            let dirs = Directories::new(root.path().to_owned());
            let relative = Path::new("parent/leaf/a");
            let path = root.path().join(relative);
            let member = OpenedFile::new(path.clone(), None, dirs.clone());
            member.pwrite_all(0, b"mine")?;
            assert!(member.remove_selected(&path)?);

            // Change the tree between payload unlink and the independent directory walk.
            let parent = root.path().join("parent");
            let saved = root.path().join("saved");
            if linked {
                fs::rename(&parent, &saved)?;
                symlink(&saved, &parent)?;
                dirs.prune(relative);
                assert!(saved.join("leaf").is_dir(), "followed a link to the original inode");
                assert!(parent.is_symlink());
            } else {
                let leaf = parent.join("leaf");
                fs::rename(&leaf, &saved)?;
                fs::create_dir(&leaf)?;
                dirs.prune(relative);
                assert!(leaf.is_dir(), "removed an empty replacement");
                assert!(saved.is_dir());
            }
        }
        Ok(())
    }
}
