use std::{
    fs::OpenOptions,
    io::IoSlice,
    path::{Path, PathBuf},
};

use anyhow::Context;
use tracing::warn;

use crate::{
    storage::{StorageFactoryExt, filesystem::opened_file::OurFileExt},
    torrent_state::{ManagedTorrentShared, TorrentMetadata},
};

use crate::storage::{StorageFactory, TorrentStorage, UnsyncedFiles};

use super::{directories::Directories, opened_file::OpenedFile};
#[cfg(unix)]
use super::opened_file::FileProof;

/// The OS denied access to a selected payload, independently of session metadata.
#[derive(Debug)]
pub struct MemberAccessDenied;

impl std::fmt::Display for MemberAccessDenied {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("selected file access denied")
    }
}

impl MemberAccessDenied {
    pub(crate) fn classify(err: std::io::Error) -> anyhow::Error {
        let denied = err.kind() == std::io::ErrorKind::PermissionDenied;
        let err = anyhow::Error::new(err);
        if denied { err.context(Self) } else { err }
    }
}

/// MAGLEV PATCH (hunk 35): the error of a write to a torrent added with `AddTorrentOptions::read_only_files`.
pub const READ_ONLY_FILES: &str = "the files of this torrent are only read";

#[derive(Default, Clone, Copy)]
pub struct FilesystemStorageFactory {}

impl StorageFactory for FilesystemStorageFactory {
    type Storage = FilesystemStorage;

    fn create(
        &self,
        shared: &ManagedTorrentShared,
        _metadata: &TorrentMetadata,
    ) -> anyhow::Result<FilesystemStorage> {
        Ok(FilesystemStorage {
            output_folder: shared.options.output_folder.clone(),
            opened_files: Default::default(),
            directories: Directories::new(shared.options.output_folder.clone()),
            read_only: shared.options.read_only_files,
            unsynced: Default::default(),
        })
    }

    fn clone_box(&self) -> crate::storage::BoxStorageFactory {
        self.boxed()
    }
}

pub struct FilesystemStorage {
    directories: std::sync::Arc<Directories>,
    pub(crate) output_folder: PathBuf,
    pub(crate) opened_files: Vec<OpenedFile>,
    /// MAGLEV PATCH (hunk 35): see `AddTorrentOptions::read_only_files`.
    pub(crate) read_only: bool,
    /// MAGLEV PATCH (hunk 41): shared with the storage that takes over on pause, and with the bitfield's flusher.
    unsynced: std::sync::Arc<UnsyncedFiles>,
}

impl FilesystemStorage {
    #[allow(dead_code)]
    pub(crate) fn take_fs(&self) -> anyhow::Result<Self> {
        Ok(Self {
            opened_files: self
                .opened_files
                .iter()
                .map(|f| f.take_clone())
                .collect::<anyhow::Result<Vec<_>>>()?,
            output_folder: self.output_folder.clone(),
            directories: self.directories.clone(),
            read_only: self.read_only,
            unsynced: self.unsynced.clone(),
        })
    }

    /// MAGLEV PATCH (hunk 35)
    fn check_writable(&self) -> anyhow::Result<()> {
        anyhow::ensure!(!self.read_only, READ_ONLY_FILES);
        Ok(())
    }
}

impl TorrentStorage for FilesystemStorage {
    fn pread_exact(&self, file_id: usize, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        let file = self.opened_files.get(file_id).context("no such file")?;
        if self.read_only {
            return file.lock_read_only()?.pread_exact(offset, buf);
        }
        file.lock_or_open(false)? // MAGLEV PATCH (hunk 25): a skipped file opens on first read
            .pread_exact(offset, buf)
    }

    fn pwrite_all(&self, file_id: usize, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        self.check_writable()?; // MAGLEV PATCH (hunk 35)
        let of = self.opened_files.get(file_id).context("no such file")?;
        #[cfg(windows)]
        let written = of.try_mark_sparse()?.pwrite_all(offset, buf);
        // MAGLEV PATCH (hunk 25): a skipped or closed file is created/opened by its path on first write.
        #[cfg(unix)]
        let written = of.pwrite_all(offset, buf);
        #[cfg(not(any(unix, windows)))]
        let written = of.lock_or_open(true)?.pwrite_all(offset, buf);
        self.note_unsynced(file_id); // MAGLEV PATCH (hunk 41): after the write, see `UnsyncedFiles::note`
        written
    }

    fn pwrite_all_vectored(
        &self,
        file_id: usize,
        offset: u64,
        bufs: [IoSlice<'_>; 2],
    ) -> anyhow::Result<usize> {
        self.check_writable()?; // MAGLEV PATCH (hunk 35)
        let of = self.opened_files.get(file_id).context("no such file")?;
        #[cfg(windows)]
        let written = of.try_mark_sparse()?.pwrite_all_vectored(offset, bufs);
        #[cfg(unix)]
        let written = of.pwrite_all_vectored(offset, bufs);
        #[cfg(not(any(unix, windows)))]
        let written = of.lock_or_open(true)?.pwrite_all_vectored(offset, bufs); // MAGLEV PATCH (hunk 25)
        self.note_unsynced(file_id); // MAGLEV PATCH (hunk 41)
        written
    }

    fn remove_file(&self, _file_id: usize, filename: &Path) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 35): the torrent goes and the file stays, which is no error.
        if self.read_only {
            return Ok(());
        }
        Ok(std::fs::remove_file(self.output_folder.join(filename))?)
    }

    fn ensure_file_length(&self, file_id: usize, len: u64) -> anyhow::Result<()> {
        let f = &self.opened_files.get(file_id).context("no such file")?;
        if self.read_only {
            anyhow::ensure!(f.lock_read_only()?.metadata()?.len() == len, READ_ONLY_FILES);
            return Ok(());
        }
        #[cfg(windows)]
        f.try_mark_sparse()?;
        // Avoid a set_len call on a file that already has the right length: it changes mtime.
        let resize = |file: &std::fs::File| {
            if file.metadata()?.len() != len {
                file.set_len(len)?;
            }
            Ok(())
        };
        #[cfg(unix)]
        return f.modify(false, resize);
        #[cfg(not(unix))]
        return resize(&f.lock_or_open(false)?);
    }

    #[cfg(unix)]
    fn detach_after_failure(&self) -> bool {
        for file in &self.opened_files {
            file.detach_after_failure();
        }
        true
    }

    fn check_selected_file(&self, file_id: usize, filename: &Path) -> anyhow::Result<()> {
        let member = self.opened_files.get(file_id).context("no such file")?;
        if !member.check_selected(&self.output_folder.join(filename))? {
            warn!(file_id, "only the change time of a torrent file moved, and its bytes are not proved");
            return Err(crate::storage::StaleSelectedFile.into());
        }
        Ok(())
    }

    #[cfg(unix)]
    fn start_proof(&self, file_id: usize, filename: &Path, len: u64) -> anyhow::Result<Option<FileProof>> {
        self.opened_files
            .get(file_id)
            .context("no such file")?
            .start_proof(&self.output_folder.join(filename), len)
    }

    #[cfg(unix)]
    fn open_for_proof(&self, file_ids: &[usize]) -> anyhow::Result<Box<dyn TorrentStorage>> {
        let mut opened_files: Vec<OpenedFile> = self.opened_files.iter().map(|_| OpenedFile::new_dummy()).collect();
        for &file_id in file_ids {
            opened_files[file_id] = self.opened_files.get(file_id).context("no such file")?.open_for_proof()?;
        }
        Ok(Box::new(Self {
            opened_files,
            output_folder: self.output_folder.clone(),
            directories: self.directories.clone(),
            read_only: true,
            unsynced: Default::default(),
        }))
    }

    #[cfg(unix)]
    fn finish_proof(&self, file_id: usize, filename: &Path, proof: &FileProof) -> anyhow::Result<()> {
        self.opened_files
            .get(file_id)
            .context("no such file")?
            .finish_proof(&self.output_folder.join(filename), proof)
    }

    fn remove_selected_file(&self, file_id: usize, filename: &Path) -> anyhow::Result<()> {
        self.check_writable()?;
        let removed = self.opened_files
            .get(file_id)
            .context("no such file")?
            .remove_selected(&self.output_folder.join(filename))?;
        #[cfg(unix)]
        if removed {
            self.directories.prune(filename);
        }
        Ok(())
    }

    /// MAGLEV PATCH (hunk 25): see `TorrentStorage::close_file`.
    fn close_file(&self, file_id: usize) -> anyhow::Result<()> {
        self.opened_files
            .get(file_id)
            .context("no such file")?
            .close();
        Ok(())
    }

    /// MAGLEV PATCH (hunk 41): files that are only read are not ours to open for writing, and have nothing to sync.
    fn unsynced_files(&self) -> Option<std::sync::Arc<UnsyncedFiles>> {
        (!self.read_only).then(|| self.unsynced.clone())
    }

    fn note_unsynced(&self, file_id: usize) {
        if let Some(file) = self.opened_files.get(file_id) {
            self.unsynced.note(file_id, || file.path());
        }
    }

    fn take(&self) -> anyhow::Result<Box<dyn TorrentStorage>> {
        Ok(Box::new(Self {
            opened_files: self
                .opened_files
                .iter()
                .map(|f| f.take_clone())
                .collect::<anyhow::Result<Vec<_>>>()?,
            output_folder: self.output_folder.clone(),
            directories: self.directories.clone(),
            read_only: self.read_only,
            unsynced: self.unsynced.clone(),
        }))
    }

    fn remove_directory_if_empty(&self, path: &Path) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 35)
        if self.read_only {
            return Ok(());
        }
        let path = self.output_folder.join(path);
        if !path.is_dir() {
            anyhow::bail!("cannot remove dir: {path:?} is not a directory")
        }
        if std::fs::read_dir(&path)?.count() == 0 {
            std::fs::remove_dir(&path).with_context(|| format!("error removing {path:?}"))
        } else {
            warn!("did not remove {path:?} as it was not empty");
            Ok(())
        }
    }

    fn init(
        &mut self,
        shared: &ManagedTorrentShared,
        metadata: &TorrentMetadata,
    ) -> anyhow::Result<()> {
        self.opened_files = self.open_members(shared, metadata)?;
        Ok(())
    }

    fn open_retry(
        &self,
        shared: &ManagedTorrentShared,
        metadata: &TorrentMetadata,
    ) -> anyhow::Result<Box<dyn TorrentStorage>> {
        Ok(Box::new(Self {
            opened_files: self.open_members(shared, metadata)?,
            output_folder: self.output_folder.clone(),
            directories: self.directories.clone(),
            read_only: self.read_only,
            // MAGLEV PATCH (hunk 41): its own list. The failed run may still be saving, and would take the notes of the
            // full check that comes now; and its failed sync is over once that check is done.
            unsynced: Default::default(),
        }))
    }
}

impl FilesystemStorage {
    /// Exclusive creations update the detached record even if a later open or check fails.
    fn open_members(
        &self,
        shared: &ManagedTorrentShared,
        metadata: &TorrentMetadata,
    ) -> anyhow::Result<Vec<OpenedFile>> {
        let mut files = Vec::<OpenedFile>::new();
        // MAGLEV PATCH (hunk 25): only included files are created and opened here.
        let only_files: Option<Vec<usize>> = shared.init_only_files.lock().clone();
        #[cfg(unix)]
        if !self.opened_files.is_empty() {
            if let Some(indices) = &only_files {
                for &idx in indices {
                    self.opened_files.get(idx).context("no such file")?.check_for_retry()?;
                }
            } else {
                for prior in &self.opened_files {
                    prior.check_for_retry()?;
                }
            }
        }
        for (idx, file_details) in metadata.file_infos.iter().enumerate() {
            let mut full_path = self.output_folder.clone();
            let relative_path = &file_details.relative_filename;
            full_path.push(relative_path);

            if file_details.attrs.padding {
                files.push(OpenedFile::new_dummy());
                continue;
            };
            if !only_files.as_ref().map(|o| o.contains(&idx)).unwrap_or(true) {
                // Skipped: no 0-byte file and no handle. The first write or read opens it by path.
                files.push(OpenedFile::new(full_path, None, self.directories.clone()));
                continue;
            }
            // MAGLEV PATCH (hunk 35): opened by its path on first read, so nothing is ever made here.
            if self.read_only {
                files.push(OpenedFile::new(full_path, None, self.directories.clone()));
                continue;
            }
            // MAGLEV PATCH (hunk 27): a file deleted while the app was closed stays deleted until the user
            // chooses what to do. Reads of it fail, which the initial check counts as missing pieces.
            // An empty file is still created: it has no pieces, so no write would ever make it, and a
            // missing one would stop the copy into the chosen folder. It holds no data to protect.
            if shared.options.keep_missing_files && file_details.len > 0 && !full_path.exists() {
                files.push(OpenedFile::new(full_path, None, self.directories.clone()));
                continue;
            }
            self.directories.prepare(full_path.parent().context("bug: no parent")?)?;
            #[cfg(unix)]
            if shared.options.allow_overwrite && let Some(prior) = self.opened_files.get(idx) {
                files.push(OpenedFile::new(full_path, Some(prior.open_for_retry(file_details.len)?), self.directories.clone()));
                continue;
            }
            let f = if shared.options.allow_overwrite {
                OpenOptions::new()
                    .create(true)
                    .truncate(false)
                    .read(true)
                    .write(true)
                    .open(&full_path)
                    .map_err(MemberAccessDenied::classify)
                    .with_context(|| format!("error opening {full_path:?} in read/write mode"))?
            } else {
                // create_new does not seem to work with read(true), so calling this twice.
                OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&full_path)
                    .with_context(|| {
                        format!(
                            "error creating a new file (because allow_overwrite = false) {:?}",
                            full_path
                        )
                    })?;
                OpenOptions::new().read(true).write(true).open(&full_path)?
            };
            files.push(OpenedFile::new(full_path, Some(f), self.directories.clone()));
        }

        Ok(files)
    }
}

/// MAGLEV PATCH (hunk 41): a saved bitfield never names a piece whose file could not be synced.
#[cfg(test)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pieces_are_saved_only_after_their_files_are_synced() -> anyhow::Result<()> {
    use crate::bitv::{BitV, DiskBackedBitV};

    let dir = tempfile::tempdir()?;
    let bits = dir.path().join("t.bitv");
    std::fs::write(&bits, [0b1100_0000])?;
    let card = dir.path().join("card");
    let data = card.join("data");

    let unsynced = std::sync::Arc::new(UnsyncedFiles::default());
    let mut have = DiskBackedBitV::new(bits.clone(), crate::spawn_utils::BlockingSpawner::new(1)).await?;
    have.sync_first(unsynced.clone());

    // The folder is gone, so the sync has to wait. A new piece stays out, one that is not had any more goes.
    unsynced.note(0, || data.clone());
    have.as_slice_mut().set(2, true);
    have.as_slice_mut().set(0, false);
    have.flush(true)?;
    for _ in 0..100 {
        if std::fs::read(&bits)? == [0b0100_0000] {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert_eq!(std::fs::read(&bits)?, [0b0100_0000]);

    // The file can be reached again: the next save syncs it and names the piece.
    std::fs::create_dir(&card)?;
    std::fs::write(&data, b"bytes")?;
    have.flush(true)?;
    for _ in 0..100 {
        if std::fs::read(&bits)? == [0b0110_0000] {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert_eq!(std::fs::read(&bits)?, [0b0110_0000]);
    Ok(())
}
