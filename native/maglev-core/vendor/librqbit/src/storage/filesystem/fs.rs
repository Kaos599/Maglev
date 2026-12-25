use std::{
    fs::OpenOptions,
    io::IoSlice,
    path::{Path, PathBuf},
    sync::Arc,
};

use anyhow::Context;
use tracing::warn;

use crate::{
    maglev_not_ours::NotOurs,
    storage::{StorageFactoryExt, filesystem::opened_file::OurFileExt},
    torrent_state::{ManagedTorrentShared, TorrentMetadata},
};

use crate::storage::{StorageFactory, TorrentStorage};

use super::opened_file::OpenedFile;

/// MAGLEV PATCH (hunk 35): the error of a write to a torrent added with `AddTorrentOptions::read_only_files`.
pub const READ_ONLY_FILES: &str = "the files of this torrent are only read";

#[derive(Default, Clone, Copy)]
pub struct FilesystemStorageFactory {}

/// MAGLEV PATCH (hunk 38): what `init` made in the user's folder. It goes again when a later file can't be made, so an add
/// that fails leaves nothing behind.
#[derive(Default)]
struct Made {
    files: Vec<PathBuf>,
    folders: Vec<PathBuf>,
}

impl Made {
    fn folder(&mut self, path: &Path) -> anyhow::Result<()> {
        let gone = |p: &&Path| {
            std::fs::symlink_metadata(p).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
        };
        let missing: Vec<PathBuf> = path.ancestors().take_while(gone).map(Path::to_path_buf).collect();
        self.folders.extend(missing.into_iter().rev());
        std::fs::create_dir_all(path).with_context(|| format!("error making folder {path:?}"))
    }

    /// Opens the file, and makes it when it isn't there.
    fn file(&mut self, path: &Path) -> std::io::Result<std::fs::File> {
        let mut options = OpenOptions::new();
        options.read(true).write(true);
        if let Ok(f) = options.clone().create_new(true).open(path) {
            self.files.push(path.to_path_buf());
            return Ok(f);
        }
        options.create(true).truncate(false).open(path)
    }

    fn keep(mut self) {
        self.files.clear();
        self.folders.clear();
    }
}

impl Drop for Made {
    fn drop(&mut self) {
        for f in &self.files {
            if std::fs::symlink_metadata(f).is_ok_and(|m| m.is_file() && m.len() == 0) {
                let _ = std::fs::remove_file(f);
            }
        }
        // Only an empty folder can be removed this way.
        for d in self.folders.iter().rev() {
            let _ = std::fs::remove_dir(d);
        }
    }
}

impl StorageFactory for FilesystemStorageFactory {
    type Storage = FilesystemStorage;

    fn create(
        &self,
        shared: &ManagedTorrentShared,
        metadata: &TorrentMetadata,
    ) -> anyhow::Result<FilesystemStorage> {
        Ok(FilesystemStorage {
            not_ours: shared.not_ours.clone(), // MAGLEV PATCH (hunk 36)
            piece_len: metadata.lengths().default_piece_length().into(),
            files: metadata
                .file_infos
                .iter()
                .map(|f| (f.offset_in_torrent, f.relative_filename.clone()))
                .collect(),
            output_folder: shared.options.output_folder.clone(),
            opened_files: Default::default(),
            read_only: shared.options.read_only_files,
        })
    }

    fn clone_box(&self) -> crate::storage::BoxStorageFactory {
        self.boxed()
    }
}

pub struct FilesystemStorage {
    pub(crate) output_folder: PathBuf,
    pub(crate) opened_files: Vec<OpenedFile>,
    /// MAGLEV PATCH (hunk 35): see `AddTorrentOptions::read_only_files`.
    pub(crate) read_only: bool,
    /// MAGLEV PATCH (hunk 36): the files that aren't Maglev's, and where each file of the torrent starts and is named.
    not_ours: Arc<NotOurs>,
    piece_len: u64,
    files: Arc<[(u64, PathBuf)]>,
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
            read_only: self.read_only,
            not_ours: self.not_ours.clone(),
            piece_len: self.piece_len,
            files: self.files.clone(),
        })
    }

    /// MAGLEV PATCH (hunk 36): where a byte of a file is in the torrent.
    fn place(&self, file_id: usize, offset: u64) -> anyhow::Result<u64> {
        Ok(self.files.get(file_id).context("no such file")?.0 + offset)
    }

    /// MAGLEV PATCH (hunk 35)
    fn check_writable(&self) -> anyhow::Result<()> {
        anyhow::ensure!(!self.read_only, READ_ONLY_FILES);
        Ok(())
    }
}

impl TorrentStorage for FilesystemStorage {
    fn pread_exact(&self, file_id: usize, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 36)
        if let Some(read) = self.not_ours.read(file_id, self.piece_len, self.place(file_id, offset)?, buf) {
            return read;
        }
        self.opened_files
            .get(file_id)
            .context("no such file")?
            .lock_or_open(false)? // MAGLEV PATCH (hunk 25): a skipped file opens on first read
            .pread_exact(offset, buf)
    }

    fn pwrite_all(&self, file_id: usize, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 36): before the read-only rule, because these bytes never go to the user's folder.
        if let Some(written) = self.not_ours.write(file_id, self.piece_len, self.place(file_id, offset)?, &[buf]) {
            return written;
        }
        self.check_writable()?; // MAGLEV PATCH (hunk 35)
        let of = self.opened_files.get(file_id).context("no such file")?;
        #[cfg(windows)]
        return of.try_mark_sparse()?.pwrite_all(offset, buf);
        // MAGLEV PATCH (hunk 25): a skipped or closed file is created/opened by its path on first write.
        #[cfg(not(windows))]
        return of.lock_or_open(true)?.pwrite_all(offset, buf);
    }

    fn pwrite_all_vectored(
        &self,
        file_id: usize,
        offset: u64,
        bufs: [IoSlice<'_>; 2],
    ) -> anyhow::Result<usize> {
        // MAGLEV PATCH (hunk 36): before the read-only rule, because these bytes never go to the user's folder.
        if let Some(written) = self.not_ours.write(file_id, self.piece_len, self.place(file_id, offset)?, &[&bufs[0], &bufs[1]]) {
            return written.map(|()| bufs[0].len() + bufs[1].len());
        }
        self.check_writable()?; // MAGLEV PATCH (hunk 35)
        let of = self.opened_files.get(file_id).context("no such file")?;
        #[cfg(windows)]
        return of.try_mark_sparse()?.pwrite_all_vectored(offset, bufs);
        #[cfg(not(windows))]
        return of.lock_or_open(true)?.pwrite_all_vectored(offset, bufs); // MAGLEV PATCH (hunk 25)
    }

    fn remove_file(&self, file_id: usize, filename: &Path) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 36)
        if self.not_ours.contains(file_id) {
            return Ok(());
        }
        // MAGLEV PATCH (hunk 35): the torrent goes and the file stays, which is no error.
        if self.read_only {
            return Ok(());
        }
        Ok(std::fs::remove_file(self.output_folder.join(filename))?)
    }

    fn ensure_file_length(&self, file_id: usize, len: u64) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 36)
        if self.not_ours.contains(file_id) {
            return Ok(());
        }
        let f = &self.opened_files.get(file_id).context("no such file")?;
        #[cfg(windows)]
        f.try_mark_sparse()?;
        // MAGLEV PATCH (hunk 25): never creates a file just to cut or grow it.
        let f = f.lock_or_open(false)?;
        // MAGLEV PATCH (hunk 26): leave a file that already has the right length alone. Every start calls this
        // for every included file, and `set_len` stamps a new modified time even when the length does not
        // change, so Maglev's file-health check read finished files as changed after each restart.
        if f.metadata().map(|m| m.len() == len).unwrap_or(false) {
            return Ok(());
        }
        self.check_writable()?; // MAGLEV PATCH (hunk 35)
        Ok(f.set_len(len)?)
    }

    // MAGLEV PATCH (hunk 36)
    fn maglev_not_ours(&self, file_id: usize) -> bool {
        self.not_ours.contains(file_id)
    }

    fn maglev_kept_pieces(&self) -> std::collections::BTreeSet<u64> {
        self.not_ours.kept()
    }

    fn maglev_read_theirs(&self, file_id: usize, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        let name = &self.files.get(file_id).context("no such file")?.1;
        std::fs::File::open(self.output_folder.join(name))?.pread_exact(offset, buf)
    }

    fn maglev_holds_data(&self, file_id: usize) -> bool {
        let Some((_, name)) = self.files.get(file_id) else { return false };
        std::fs::metadata(self.output_folder.join(name)).is_ok_and(|m| m.len() > 0)
    }

    /// MAGLEV PATCH (hunk 25): see `TorrentStorage::close_file`.
    fn close_file(&self, file_id: usize) -> anyhow::Result<()> {
        self.opened_files
            .get(file_id)
            .context("no such file")?
            .close();
        Ok(())
    }

    fn take(&self) -> anyhow::Result<Box<dyn TorrentStorage>> {
        Ok(Box::new(Self {
            opened_files: self
                .opened_files
                .iter()
                .map(|f| f.take_clone())
                .collect::<anyhow::Result<Vec<_>>>()?,
            output_folder: self.output_folder.clone(),
            read_only: self.read_only,
            not_ours: self.not_ours.clone(),
            piece_len: self.piece_len,
            files: self.files.clone(),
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
        let mut files = Vec::<OpenedFile>::new();
        let mut made = Made::default(); // MAGLEV PATCH (hunk 38)
        // MAGLEV PATCH (hunk 25): only included files are created and opened here.
        let only_files: Option<Vec<usize>> = shared.init_only_files.lock().clone();
        for (idx, file_details) in metadata.file_infos.iter().enumerate() {
            let mut full_path = self.output_folder.clone();
            let relative_path = &file_details.relative_filename;
            full_path.push(relative_path);

            if file_details.attrs.padding {
                files.push(OpenedFile::new_dummy());
                continue;
            };
            // MAGLEV PATCH (hunk 36): nothing is made or opened at its name, also when it is ticked and still waits for the answer.
            if self.not_ours.contains(idx) {
                files.push(OpenedFile::new_lazy(full_path));
                continue;
            }
            if !only_files.as_ref().map(|o| o.contains(&idx)).unwrap_or(true) {
                // Skipped: no 0-byte file and no handle. The first write or read opens it by path.
                files.push(OpenedFile::new_lazy(full_path));
                continue;
            }
            // MAGLEV PATCH (hunk 35): opened by its path on first read, so nothing is ever made here.
            if self.read_only {
                files.push(OpenedFile::new_lazy(full_path));
                continue;
            }
            // MAGLEV PATCH (hunk 27): a file deleted while the app was closed stays deleted until the user
            // chooses what to do. Reads of it fail, which the initial check counts as missing pieces.
            // An empty file is still created: it has no pieces, so no write would ever make it, and a
            // missing one would stop the copy into the chosen folder. It holds no data to protect.
            if shared.options.keep_missing_files && file_details.len > 0 && !full_path.exists() {
                files.push(OpenedFile::new_lazy(full_path));
                continue;
            }
            made.folder(full_path.parent().context("bug: no parent")?)?; // MAGLEV PATCH (hunk 38)
            let f = if shared.options.allow_overwrite {
                made.file(&full_path) // MAGLEV PATCH (hunk 38)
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
            files.push(OpenedFile::new(full_path.clone(), f));
        }

        self.opened_files = files;
        made.keep(); // MAGLEV PATCH (hunk 38)
        Ok(())
    }
}
