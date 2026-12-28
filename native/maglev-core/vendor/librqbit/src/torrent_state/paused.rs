use std::{collections::HashSet, sync::Arc};

use crate::{
    chunk_tracker::{ChunkTracker, HaveNeededSelected},
    storage::TorrentStorage,
    type_aliases::FileStorage,
};

use super::{ManagedTorrentShared, TorrentMetadata, streaming::TorrentStreams};

pub struct TorrentStatePaused {
    pub(crate) shared: Arc<ManagedTorrentShared>,
    pub(crate) metadata: Arc<TorrentMetadata>,
    pub(crate) files: FileStorage,
    pub(crate) chunk_tracker: ChunkTracker,
    pub(crate) streams: Arc<TorrentStreams>,
}

/// MAGLEV PATCH (hunk 24): what `TorrentStatePaused::remove_files_data` did.
pub struct RemovedFilesData {
    /// Verified bytes the removed files held.
    pub freed_bytes: u64,
    pub only_files: HashSet<usize>,
    /// The first error met while deleting files from disk. The chunk tracker was already updated,
    /// so the torrent never claims bytes that are gone even when this is set.
    pub io_error: Option<anyhow::Error>,
}

impl TorrentStatePaused {
    pub(crate) fn update_only_files(&mut self, only_files: &HashSet<usize>) -> anyhow::Result<()> {
        self.chunk_tracker
            .update_only_files(&self.metadata.file_infos, only_files)?;
        Ok(())
    }

    pub(crate) fn hns(&self) -> &HaveNeededSelected {
        self.chunk_tracker.get_hns()
    }

    /// MAGLEV PATCH (hunk 25): the bytes of `files` are gone or no longer trusted, but the files stay in
    /// the selection. Their pieces (boundary pieces included) lose their have bits and are queued again,
    /// and each file's open handle is dropped so the next write re-creates it by path. Returns the
    /// verified bytes the files held. Nothing is deleted from disk.
    pub(crate) fn forget_files_data(
        &mut self,
        selection: &HashSet<usize>,
        files: &HashSet<usize>,
    ) -> anyhow::Result<u64> {
        let freed = self
            .chunk_tracker
            .remove_files_data(&self.metadata.file_infos, selection, files)?;
        for idx in files.iter().copied() {
            if let Err(e) = self.files.close_file(idx) {
                tracing::debug!(idx, "could not close the file handle: {e:#}");
            }
        }
        self.chunk_tracker.get_have_pieces_mut().flush(false)?;
        Ok(freed)
    }

    /// MAGLEV PATCH (hunk 24): drops the data of `remove` (see MAGLEV_PATCH.md).
    ///
    /// Check the full batch before changing files. If an unlink fails, only the
    /// already removed files can lose their selection and verified pieces.
    pub(crate) fn remove_files_data(
        &mut self,
        mut only_files: HashSet<usize>,
        remove: &HashSet<usize>,
    ) -> anyhow::Result<RemovedFilesData> {
        for &index in remove {
            self.files.check_selected_file(index, &self.metadata.file_infos[index].relative_filename)?;
        }
        let mut io_error = None;
        let mut removed = HashSet::new();
        let mut indices: Vec<usize> = remove.iter().copied().collect();
        indices.sort_unstable();
        for index in indices {
            let file = &self.metadata.file_infos[index];
            if let Err(error) = self.files.remove_selected_file(index, &file.relative_filename) {
                if removed.is_empty() {
                    return Err(error);
                }
                io_error = Some(error);
                break;
            }
            removed.insert(index);
            only_files.remove(&index);
        }
        let freed_bytes = self.chunk_tracker.remove_files_data(
            &self.metadata.file_infos, &only_files, &removed,
        )?;

        if let Err(e) = self.chunk_tracker.get_have_pieces_mut().flush(false) {
            if io_error.is_none() {
                io_error = Some(e);
            }
        }
        Ok(RemovedFilesData {
            freed_bytes,
            only_files,
            io_error,
        })
    }
}
