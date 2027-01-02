//! MAGLEV PATCH (hunk 41): the files that have bytes in the page cache only.
//!
//! A finished write is not on the disk yet: Android keeps it in memory for up to half a minute. The saved bitfield must not
//! name a piece before its bytes are on the disk, or a power cut in between leaves a torrent that claims pieces it lost. So
//! every write notes its file here, and the bitfield's flusher syncs the noted files before it saves.
//!
//! Paths are kept and not handles: a torrent of many small files would hold a second handle for each of them. On Linux a
//! sync covers the whole file, whichever handle wrote it.

use std::{
    collections::HashMap,
    fs::{File, OpenOptions},
    io::ErrorKind,
    path::{Path, PathBuf},
};

use parking_lot::Mutex;
use tracing::{debug, error, warn};

/// How a [`UnsyncedFiles::sync`] ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Synced {
    /// Everything written before the call is on the disk.
    Done,
    /// A file could not be reached. Nothing is lost; the next call tries it again.
    NotNow,
    /// A sync failed. The system may have dropped the unwritten bytes, and a second sync of the same file would report
    /// success all the same, so nothing written since the last good sync may be relied on.
    Lost,
}

#[derive(Default, Debug)]
pub struct UnsyncedFiles {
    files: Mutex<HashMap<usize, PathBuf>>,
    failure: Mutex<Option<String>>,
}

impl UnsyncedFiles {
    /// Call it after the write, and before the piece counts as had: a sync that runs during the write may miss it.
    pub fn note(&self, file_id: usize, path: impl FnOnce() -> PathBuf) {
        self.files.lock().entry(file_id).or_insert_with(path);
    }

    /// Why a sync failed, once one has. It stays: the torrent stops with this error, and only the full check that a retry
    /// does, over newly opened files, says what is left.
    pub fn failure(&self) -> Option<String> {
        self.failure.lock().clone()
    }

    /// Blocks on the disk. Never call it with a torrent's state locked.
    pub fn sync(&self) -> Synced {
        self.sync_with(Self::sync_file)
    }

    fn sync_file(path: &Path) -> std::io::Result<()> {
        // The full check may have read a file we can't write to. Linux syncs through a read-only handle as well.
        let file = OpenOptions::new().write(true).open(path).or_else(|e| match e.kind() {
            ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => File::open(path),
            _ => Err(e),
        });
        // Nothing is lost by a file that did not open, such as with too many files open: that one is tried again.
        let file = file.map_err(|e| match e.kind() {
            ErrorKind::NotFound => e,
            _ => std::io::Error::new(ErrorKind::PermissionDenied, e),
        })?;
        let synced = file.sync_data();
        if synced.is_err() {
            Self::forget_cached(&file);
        }
        synced
    }

    /// After a failed sync, Linux may keep the bytes it could not write in memory, as if they were on the disk. The full
    /// check that follows must not count those.
    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn forget_cached(file: &File) {
        use nix::fcntl::{PosixFadviseAdvice, posix_fadvise};
        if let Err(e) = posix_fadvise(file, 0, 0, PosixFadviseAdvice::POSIX_FADV_DONTNEED) {
            debug!("can't drop the cached bytes of a file: {e}");
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    fn forget_cached(_file: &File) {}

    pub(crate) fn sync_with(&self, sync_one: impl Fn(&Path) -> std::io::Result<()>) -> Synced {
        let mut files = std::mem::take(&mut *self.files.lock()).into_iter();
        while let Some((file_id, path)) = files.next() {
            let Err(e) = sync_one(&path) else {
                continue;
            };
            match e.kind() {
                // Deleted or moved away by someone else. Missing files are found when the torrent starts.
                ErrorKind::NotFound if path.parent().is_some_and(Path::exists) => debug!(?path, "no file to sync"),
                // A file system that can't sync. Failing would check the whole torrent on every start.
                ErrorKind::Unsupported | ErrorKind::InvalidInput => debug!(?path, "can't sync here: {e}"),
                // With its folder gone too, a memory card was taken out.
                ErrorKind::PermissionDenied | ErrorKind::NotFound => {
                    warn!(?path, "can't open a file to sync it, trying again later: {e}");
                    let mut waiting = self.files.lock();
                    waiting.insert(file_id, path);
                    waiting.extend(files);
                    return Synced::NotNow;
                }
                _ => {
                    error!(?path, "error syncing torrent data: {e}");
                    *self.failure.lock() = Some(e.to_string());
                    return Synced::Lost;
                }
            }
        }
        Synced::Done
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noted(ids: &[usize]) -> UnsyncedFiles {
        let files = UnsyncedFiles::default();
        for id in ids {
            files.note(*id, || PathBuf::from(id.to_string()));
        }
        files
    }

    #[test]
    fn a_file_is_synced_once_until_it_is_written_again() {
        let files = noted(&[1, 1]);
        let calls = std::cell::Cell::new(0);
        let count = |_: &Path| {
            calls.set(calls.get() + 1);
            Ok(())
        };
        assert_eq!(files.sync_with(count), Synced::Done);
        assert_eq!(files.sync_with(count), Synced::Done);
        assert_eq!(calls.get(), 1);
        files.note(1, || PathBuf::from("1"));
        assert_eq!(files.sync_with(count), Synced::Done);
        assert_eq!(calls.get(), 2);
    }

    #[test]
    fn a_file_that_cannot_be_opened_waits_for_the_next_sync() {
        let files = noted(&[1, 2, 3]);
        let refused = |_: &Path| Err(ErrorKind::PermissionDenied.into());
        assert_eq!(files.sync_with(refused), Synced::NotNow);
        assert_eq!(files.files.lock().len(), 3);
        assert_eq!(files.sync_with(|_| Ok(())), Synced::Done);
        assert!(files.files.lock().is_empty());
    }

    /// A torrent over files that can only be read must still start after its full check.
    #[cfg(unix)]
    #[test]
    fn a_file_that_can_only_be_read_is_synced() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("read-only");
        std::fs::write(&path, b"bytes").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
        let files = UnsyncedFiles::default();
        files.note(1, || path);
        assert_eq!(files.sync(), Synced::Done);
    }

    #[test]
    fn a_failed_sync_says_the_bytes_may_be_lost_and_a_missing_file_does_not() {
        let files = noted(&[1]);
        // No space left on the device: the code is what the app reads the error by.
        assert_eq!(files.sync_with(|_| Err(std::io::Error::from_raw_os_error(28))), Synced::Lost);
        assert!(files.failure().unwrap().contains("os error 28"));
        let missing = |_: &Path| Err(ErrorKind::NotFound.into());
        let files = UnsyncedFiles::default();
        files.note(1, || std::env::temp_dir().join("deleted"));
        assert_eq!(files.sync_with(missing), Synced::Done);
        files.note(1, || std::env::temp_dir().join("maglev-card-taken-out/file"));
        assert_eq!(files.sync_with(missing), Synced::NotNow);
        assert_eq!(files.failure(), None);
    }

    /// A folder can't be opened for writing, which is neither a missing file nor one without permission.
    #[cfg(unix)]
    #[test]
    fn a_file_that_does_not_open_for_another_reason_is_not_lost() {
        let dir = tempfile::tempdir().unwrap();
        let files = UnsyncedFiles::default();
        files.note(1, || dir.path().to_owned());
        assert_eq!(files.sync(), Synced::NotNow);
        assert_eq!(files.failure(), None);
    }
}
