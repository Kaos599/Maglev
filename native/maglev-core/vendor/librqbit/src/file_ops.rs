use std::{
    marker::PhantomData,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
};

use anyhow::{Context, bail};
use buffers::{ByteBuf, ByteBufOwned};
use librqbit_core::{
    lengths::{ChunkInfo, ValidPieceIndex},
    torrent_metainfo::ValidatedTorrentMetaV1Info,
};
use peer_binary_protocol::{DoubleBufHelper, Piece};
use sha1w::{ISha1, Sha1};
use tracing::{debug, trace, warn};

use crate::{
    file_info::FileInfo,
    storage::TorrentStorage,
    type_aliases::{BF, FileInfos, PeerHandle},
};

pub fn update_hash_from_file<Sha1: ISha1>(
    file_id: usize,
    file_info: &FileInfo,
    mut pos: u64,
    files: &dyn TorrentStorage,
    hash: &mut Sha1,
    buf: &mut [u8],
    mut bytes_to_read: usize,
) -> anyhow::Result<()> {
    let mut read = 0;
    while bytes_to_read > 0 {
        let chunk = std::cmp::min(buf.len(), bytes_to_read);
        if file_info.attrs.padding {
            buf[..chunk].fill(0);
        } else {
            files
                .pread_exact(file_id, pos, &mut buf[..chunk])
                .with_context(|| {
                    format!("failed reading chunk of size {chunk}, read so far {read}")
                })?;
        }
        bytes_to_read -= chunk;
        read += chunk;
        pos += chunk as u64;
        hash.update(&buf[..chunk]);
    }
    Ok(())
}

pub(crate) struct FileOps<'a> {
    torrent: &'a ValidatedTorrentMetaV1Info<ByteBufOwned>,
    files: &'a dyn TorrentStorage,
    file_infos: &'a FileInfos,
    phantom_data: PhantomData<Sha1>,
}

impl<'a> FileOps<'a> {
    pub fn new(
        torrent: &'a ValidatedTorrentMetaV1Info<ByteBufOwned>,
        files: &'a dyn TorrentStorage,
        file_infos: &'a FileInfos,
    ) -> Self {
        Self {
            torrent,
            files,
            file_infos,
            phantom_data: PhantomData,
        }
    }

    // Returns the bitvector with pieces we have.
    pub fn initial_check(
        &self,
        progress: &AtomicU64,
        pause_requested: &AtomicBool,
    ) -> anyhow::Result<BF> {
        let mut have_pieces =
            BF::from_boxed_slice(vec![0u8; self.torrent.lengths().piece_bitfield_bytes()].into());
        let mut piece_files = Vec::<usize>::new();

        #[derive(Debug)]
        struct CurrentFile<'a> {
            index: usize,
            fi: &'a FileInfo,
            processed_bytes: u64,
            is_broken: bool,
        }
        impl CurrentFile<'_> {
            fn remaining(&self) -> u64 {
                self.fi.len - self.processed_bytes
            }
            fn mark_processed_bytes(&mut self, bytes: u64) {
                self.processed_bytes += bytes
            }
        }
        let mut file_iterator = self
            .file_infos
            .iter()
            .enumerate()
            .map(|(idx, fi)| CurrentFile {
                index: idx,
                fi,
                processed_bytes: 0,
                is_broken: false,
            });

        let mut current_file = file_iterator.next().context("empty input file list")?;

        let mut read_buffer = vec![0u8; 65536];

        for piece_info in self.torrent.lengths().iter_piece_infos() {
            if pause_requested.load(Ordering::Relaxed) {
                bail!("initial check paused");
            }

            piece_files.clear();
            let mut computed_hash = Sha1::new();
            let mut piece_remaining = piece_info.len as usize;
            let mut some_files_broken = false;
            progress.fetch_add(piece_info.len as u64, Ordering::Relaxed);

            while piece_remaining > 0 {
                let mut to_read_in_file: usize =
                    std::cmp::min(current_file.remaining(), piece_remaining as u64).try_into()?;

                // Keep changing the current file to next until we find a file that has greater than 0 length.
                while to_read_in_file == 0 {
                    current_file = file_iterator.next().context("broken torrent metadata")?;

                    to_read_in_file =
                        std::cmp::min(current_file.remaining(), piece_remaining as u64)
                            .try_into()?;
                }

                piece_files.push(current_file.index);

                let pos = current_file.processed_bytes;
                piece_remaining -= to_read_in_file;
                current_file.mark_processed_bytes(to_read_in_file as u64);

                if current_file.is_broken {
                    // no need to read.
                    continue;
                }

                if let Err(err) = update_hash_from_file(
                    current_file.index,
                    current_file.fi,
                    pos,
                    self.files,
                    &mut computed_hash,
                    &mut read_buffer,
                    to_read_in_file,
                ) {
                    debug!(
                        "error reading from file {} ({:?}) at {}: {:#}",
                        current_file.index, current_file.fi.relative_filename, pos, &err
                    );
                    // MAGLEV PATCH (hunk 36): only the pieces that came are kept of such a file, so the next one can be there.
                    current_file.is_broken = !self.files.maglev_not_ours(current_file.index);
                    some_files_broken = true;
                }
            }

            // MAGLEV PATCH (hunk 36)
            if some_files_broken && self.adopt_piece(piece_info.piece_index, &piece_files) {
                have_pieces.set(piece_info.piece_index.get() as usize, true);
                continue;
            }

            if some_files_broken {
                trace!(
                    "piece {} had errors, marking as needed",
                    piece_info.piece_index
                );
                continue;
            }

            if self
                .torrent
                .info()
                .compare_hash(piece_info.piece_index.get(), computed_hash.finish())
                .context("bug: either torrent info broken or we have a bug - piece index invalid")?
            {
                have_pieces.set(piece_info.piece_index.get() as usize, true);
            } else if self.adopt_piece(piece_info.piece_index, &piece_files) {
                have_pieces.set(piece_info.piece_index.get() as usize, true); // MAGLEV PATCH (hunk 36)
            }
        }

        Ok(have_pieces)
    }

    /// MAGLEV PATCH (hunk 36): a piece that a wanted file shares with one that isn't Maglev's. When the bytes in that
    /// other file are the right ones, they are copied to the kept pieces, so the wanted file needs no download and no
    /// longer depends on a file somebody else can change.
    fn adopt_piece(&self, piece: ValidPieceIndex, files: &[usize]) -> bool {
        let theirs = |i: &usize| self.files.maglev_not_ours(*i);
        let padding = |i: &usize| self.file_infos.get(*i).is_none_or(|fi| fi.attrs.padding);
        if !files.iter().any(theirs) || !files.iter().any(|i| !theirs(i) && !padding(i)) {
            return false;
        }
        self.try_adopt_piece(piece).unwrap_or(false)
    }

    /// MAGLEV PATCH (hunk 36): the pieces of `have` that hold bytes of a file that isn't Maglev's, or that have bytes apart
    /// from the files, and that can't be read back whole. One whose bytes are right in the file at that name is copied to the
    /// kept pieces instead, as `adopt_piece` does: a torrent saved before there was a record has none of them. What was
    /// copied stays when Maglev is stopped in the middle, so the next start goes on from there.
    pub(crate) fn maglev_unproven(&self, have: &BF) -> Vec<usize> {
        let kept = self.files.maglev_kept_pieces();
        let theirs = |i: usize| self.files.maglev_not_ours(i);
        let mut look: std::collections::BTreeSet<usize> = kept.iter().filter_map(|p| usize::try_from(*p).ok()).collect();
        for (idx, fi) in self.file_infos.iter().enumerate() {
            if !fi.attrs.padding && theirs(idx) {
                look.extend(fi.piece_range_usize());
            }
        }
        let lengths = self.torrent.lengths();
        let mut unproven = Vec::new();
        for at in look.into_iter().filter(|p| have.get(*p).is_some_and(|b| *b)) {
            let Some(piece) = u32::try_from(at).ok().and_then(|p| lengths.validate_piece_index(p)) else { continue };
            let files: Vec<usize> = (0..self.file_infos.len()).filter(|i| self.file_infos[*i].piece_range_usize().contains(&at)).collect();
            // Wholly inside files that aren't Maglev's, and nothing is kept of it: not worth a read.
            let inside = files.iter().all(|i| theirs(*i) || self.file_infos[*i].attrs.padding);
            if inside && !kept.contains(&(at as u64)) {
                unproven.push(at);
            } else if !self.check_piece(piece).unwrap_or(false) && !self.adopt_piece(piece, &files) {
                unproven.push(at);
            }
        }
        unproven
    }

    fn try_adopt_piece(&self, piece: ValidPieceIndex) -> anyhow::Result<bool> {
        let lengths = self.torrent.lengths();
        let start = lengths.piece_offset(piece);
        let end = start + u64::from(lengths.piece_length(piece));
        let mut hash = Sha1::new();
        let mut buf = vec![0u8; 65536];
        let mut found = Vec::new();
        for (idx, fi) in self.file_infos.iter().enumerate() {
            let from = start.max(fi.offset_in_torrent);
            let to = end.min(fi.offset_in_torrent + fi.len);
            if from >= to {
                continue;
            }
            let len: usize = (to - from).try_into()?;
            let pos = from - fi.offset_in_torrent;
            if !fi.attrs.padding && self.files.maglev_not_ours(idx) {
                let mut bytes = vec![0u8; len];
                self.files.maglev_read_theirs(idx, pos, &mut bytes)?;
                hash.update(&bytes);
                found.push((idx, pos, bytes));
            } else {
                update_hash_from_file(idx, fi, pos, self.files, &mut hash, &mut buf, len)?;
            }
        }
        if self.torrent.info().compare_hash(piece.get(), hash.finish()) != Some(true) {
            return Ok(false);
        }
        for (idx, pos, bytes) in found {
            self.files.pwrite_all(idx, pos, &bytes)?;
        }
        Ok(true)
    }

    pub fn check_piece(&self, piece_index: ValidPieceIndex) -> anyhow::Result<bool> {
        if cfg!(feature = "_disable_disk_write_net_benchmark") {
            return Ok(true);
        }

        let mut h = Sha1::new();
        let piece_length = self.torrent.lengths().piece_length(piece_index);
        let mut absolute_offset = self.torrent.lengths().piece_offset(piece_index);
        let mut buf = vec![0u8; std::cmp::min(65536, piece_length as usize)];

        let mut piece_remaining_bytes = piece_length as usize;

        for (file_idx, fi) in self.file_infos.iter().enumerate() {
            let file_len = fi.len;
            if absolute_offset > file_len {
                absolute_offset -= file_len;
                continue;
            }
            let file_remaining_len = file_len - absolute_offset;

            let to_read_in_file: usize =
                std::cmp::min(file_remaining_len, piece_remaining_bytes as u64).try_into()?;
            trace!(
                "piece={}, file_idx={}, seeking to {}",
                piece_index, file_idx, absolute_offset,
            );
            update_hash_from_file(
                file_idx,
                fi,
                absolute_offset,
                self.files,
                &mut h,
                &mut buf,
                to_read_in_file,
            )
            .with_context(|| {
                format!(
                    "error reading {to_read_in_file} bytes, file_id: {file_idx} (\"{:?}\")",
                    fi.relative_filename
                )
            })?;

            piece_remaining_bytes -= to_read_in_file;

            if piece_remaining_bytes == 0 {
                break;
            }

            absolute_offset = 0;
        }

        match self
            .torrent
            .info()
            .compare_hash(piece_index.get(), h.finish())
        {
            Some(true) => {
                trace!("piece={} hash matches", piece_index);
                Ok(true)
            }
            Some(false) => {
                let piece_length = self.torrent.lengths().piece_length(piece_index);
                let absolute_offset = self.torrent.lengths().piece_offset(piece_index);
                warn!(
                    piece_length,
                    absolute_offset, "the piece={} hash does not match", piece_index
                );
                Ok(false)
            }
            None => {
                // this is probably a bug?
                warn!("compare_hash() did not find the piece");
                anyhow::bail!("compare_hash() did not find the piece");
            }
        }
    }

    pub fn read_chunk(
        &self,
        who_sent: PeerHandle,
        chunk_info: &ChunkInfo,
        result_buf: &mut [u8],
    ) -> anyhow::Result<()> {
        if result_buf.len() < chunk_info.size as usize {
            anyhow::bail!("read_chunk(): not enough capacity in the provided buffer")
        }
        let mut absolute_offset = self.torrent.lengths().chunk_absolute_offset(chunk_info);
        let mut buf = result_buf;

        for (file_idx, file_info) in self.file_infos.iter().enumerate() {
            let file_len = file_info.len;
            if absolute_offset > file_len {
                absolute_offset -= file_len;
                continue;
            }
            let file_remaining_len = file_len - absolute_offset;
            let to_read_in_file = std::cmp::min(file_remaining_len, buf.len() as u64).try_into()?;

            trace!(
                "piece={}, handle={}, file_idx={}, seeking to {}. To read chunk: {:?}",
                chunk_info.piece_index, who_sent, file_idx, absolute_offset, &chunk_info
            );
            if file_info.attrs.padding {
                buf[..to_read_in_file].fill(0);
            } else {
                self.files
                    .pread_exact(file_idx, absolute_offset, &mut buf[..to_read_in_file])
                    .with_context(|| {
                        format!("error reading {file_idx} bytes, file_id: {to_read_in_file}")
                    })?;
            }

            buf = &mut buf[to_read_in_file..];

            if buf.is_empty() {
                break;
            }

            absolute_offset = 0;
        }

        Ok(())
    }

    pub fn write_chunk(
        &self,
        who_sent: PeerHandle,
        data: &Piece<ByteBuf<'a>>,
        chunk_info: &ChunkInfo,
    ) -> anyhow::Result<()> {
        let mut absolute_offset = self.torrent.lengths().chunk_absolute_offset(chunk_info);
        let mut data = DoubleBufHelper::new(data.data().0, data.data().1);

        for (file_idx, file_info) in self.file_infos.iter().enumerate() {
            let file_len = file_info.len;
            if absolute_offset > file_len {
                absolute_offset -= file_len;
                continue;
            }

            let remaining_len = file_len - absolute_offset;
            let to_write = std::cmp::min(data.len() as u64, remaining_len).try_into()?;

            trace!(
                "piece={}, chunk={:?}, handle={}, begin={}, file={}, writing {} bytes at {}",
                chunk_info.piece_index,
                chunk_info,
                who_sent,
                chunk_info.offset,
                file_idx,
                to_write,
                absolute_offset
            );
            let slices = data.as_ioslices(to_write);
            debug_assert_eq!(slices[0].len() + slices[1].len(), to_write);
            if !file_info.attrs.padding {
                let written = self
                    .files
                    .pwrite_all_vectored(file_idx, absolute_offset, slices)
                    .with_context(|| {
                        format!(
                            "error writing to file {file_idx} (\"{:?}\")",
                            file_info.relative_filename
                        )
                    })?;
                debug_assert_eq!(written, to_write);
            }
            data.advance(to_write);
            if data.is_empty() {
                break;
            }

            absolute_offset = 0;
        }

        Ok(())
    }
}
