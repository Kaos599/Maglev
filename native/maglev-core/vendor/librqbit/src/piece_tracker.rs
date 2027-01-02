//! Coordinates piece download state by wrapping ChunkTracker with inflight piece tracking.
//!
//! This module provides the [`PieceTracker`] type which encapsulates the relationship between
//! queued pieces (in ChunkTracker) and in-flight pieces (being downloaded by a peer).
//!
//! The key invariant maintained is: a piece is in exactly one state at any time:
//! - HAVE (completed)
//! - QUEUED (available to download)
//! - IN_FLIGHT (currently being downloaded)
//! - NOT_NEEDED (not selected for download)

use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};

use buffers::ByteBuf;
use librqbit_core::lengths::ValidPieceIndex;
use peer_binary_protocol::Piece;

use crate::{
    chunk_tracker::{ChunkMarkingResult, ChunkTracker},
    file_info::FileInfo,
    type_aliases::{FileInfos, FilePriorities, PeerHandle},
};

/// Tracks a piece currently being downloaded.
#[derive(Debug, Clone)]
pub struct InflightPiece {
    pub peer: PeerHandle,
    pub started: Instant,
    /// MAGLEV PATCH (hunk 38): chunks that were still missing when `peer` took the piece.
    pub missing: usize,
    /// MAGLEV PATCH (hunk 37): every chunk is written and the hash is being checked. Nobody may take the piece now, and it
    /// stays in flight so that a pause puts it back in the queue.
    pub checking: bool,
}

/// Result of attempting to acquire a piece.
#[derive(Debug)]
pub enum AcquireResult {
    /// A new piece was reserved from the queue.
    Reserved(ValidPieceIndex),
    /// A piece was stolen from a slower peer.
    Stolen {
        piece: ValidPieceIndex,
        from_peer: PeerHandle,
    },
    /// No pieces are available for this peer.
    NoneAvailable,
}

/// Parameters for acquiring a piece.
pub struct AcquireRequest<'a, I, P, S>
where
    I: Iterator<Item = ValidPieceIndex>,
    P: Fn(ValidPieceIndex) -> bool,
    S: Fn(ValidPieceIndex) -> bool,
{
    /// The peer requesting a piece.
    pub peer: PeerHandle,
    /// The peer's average piece download time (for steal calculations).
    pub peer_avg_time: Option<Duration>,
    /// Priority pieces to check first (e.g., for streaming).
    pub priority_pieces: I,
    /// File download priority ordering.
    pub file_priorities: &'a FilePriorities,
    /// File metadata for iterating pieces.
    pub file_infos: &'a FileInfos,
    /// Returns true if the peer has the given piece.
    pub peer_has_piece: P,
    /// Returns true if the piece can be stolen (e.g., not locked for writing).
    pub can_steal: S,
}

/// Coordinates piece download state.
///
/// Wraps a [`ChunkTracker`] with tracking of which pieces are currently being downloaded
/// (in-flight) and by which peer. This ensures that:
///
/// - A piece is only assigned to one peer at a time (unless stolen)
/// - Pieces are properly requeued when a peer dies
/// - State transitions maintain invariants
pub struct PieceTracker {
    chunks: ChunkTracker,
    inflight: HashMap<ValidPieceIndex, InflightPiece>,
}

impl PieceTracker {
    // === CONSTRUCTION ===

    /// Create a new PieceTracker wrapping the given ChunkTracker.
    pub fn new(chunks: ChunkTracker) -> Self {
        Self {
            chunks,
            inflight: HashMap::new(),
        }
    }

    /// Read-only access to the underlying ChunkTracker.
    pub fn chunks(&self) -> &ChunkTracker {
        &self.chunks
    }

    /// Consume the PieceTracker, requeuing any in-flight pieces.
    ///
    /// This is used when pausing a torrent - any pieces that were being downloaded
    /// need to be put back in the queue so they can be re-downloaded on resume.
    pub fn into_chunks(mut self) -> ChunkTracker {
        // Requeue all in-flight pieces so they'll be re-downloaded on resume
        for piece in self.inflight.into_keys() {
            self.chunks.maglev_requeue(piece);
        }
        self.chunks
    }

    // === PIECE ACQUISITION ===

    /// Attempt to acquire a piece for the requesting peer.
    ///
    /// The acquisition strategy is:
    /// 1. Try to steal a piece from a peer that's 10x slower
    /// 2. Try to reserve a piece from the queue (priority pieces first)
    /// 3. Try to steal a piece from a peer that's 3x slower
    ///
    /// If `Stolen` is returned, the caller MUST call `peers.on_steal()` to notify
    /// the old peer and update counters.
    pub fn acquire_piece<I, P, S>(&mut self, mut req: AcquireRequest<I, P, S>) -> AcquireResult
    where
        I: Iterator<Item = ValidPieceIndex>,
        P: Fn(ValidPieceIndex) -> bool,
        S: Fn(ValidPieceIndex) -> bool,
    {
        // 1. Try steal with 10x threshold (very slow peer)
        if let Some(result) = self.try_steal(&req, 10.0) {
            return result;
        }

        // 2. Try reserve from priority_pieces then queued pieces
        // First check priority pieces that aren't already downloaded or in-flight
        for piece in &mut req.priority_pieces {
            if !self.chunks.is_piece_have(piece)
                && !self.inflight.contains_key(&piece)
                && (req.peer_has_piece)(piece)
            {
                return self.reserve_piece(piece, req.peer);
            }
        }

        // Then check naturally ordered queued pieces
        // Note: iter_queued_pieces only returns pieces in queue_pieces (not in-flight)
        let queued = self
            .chunks
            .iter_queued_pieces(req.file_priorities, req.file_infos)
            .find(|&piece| (req.peer_has_piece)(piece));
        if let Some(piece) = queued {
            return self.reserve_piece(piece, req.peer);
        }

        // 3. Try steal with 3x threshold (moderately slow peer)
        if let Some(result) = self.try_steal(&req, 3.0) {
            return result;
        }

        AcquireResult::NoneAvailable
    }

    /// Reserve a piece: remove from queue, add to inflight.
    fn reserve_piece(&mut self, piece: ValidPieceIndex, peer: PeerHandle) -> AcquireResult {
        self.chunks.reserve_needed_piece(piece);
        let missing = self.chunks.maglev_missing_chunks(piece);
        self.inflight.insert(
            piece,
            InflightPiece {
                peer,
                started: Instant::now(),
                missing,
                checking: false,
            },
        );
        AcquireResult::Reserved(piece)
    }

    /// Try to steal a piece from a slower peer.
    fn try_steal<I, P, S>(
        &mut self,
        req: &AcquireRequest<I, P, S>,
        threshold: f64,
    ) -> Option<AcquireResult>
    where
        I: Iterator<Item = ValidPieceIndex>,
        P: Fn(ValidPieceIndex) -> bool,
        S: Fn(ValidPieceIndex) -> bool,
    {
        let my_avg = req.peer_avg_time?;
        let min_elapsed = Duration::from_secs_f64(my_avg.as_secs_f64() * threshold);

        // Find the slowest piece from another peer that exceeds threshold
        // and that the stealing peer actually has (can download)
        let (piece, old_peer, _) = self
            .inflight
            .iter()
            .filter(|(_, info)| info.peer != req.peer && !info.checking)
            .filter(|(p, _)| (req.peer_has_piece)(**p))
            .map(|(p, info)| (*p, info.peer, info.started.elapsed()))
            .filter(|(_, _, elapsed)| *elapsed >= min_elapsed)
            .max_by_key(|(_, _, elapsed)| *elapsed)?;

        // Check can_steal (e.g., per_piece_lock)
        if !(req.can_steal)(piece) {
            return None;
        }

        // Update ownership (piece stays in inflight, just changes owner)
        self.chunks.maglev_change_owner(piece);
        let missing = self.chunks.maglev_missing_chunks(piece);
        let info = self.inflight.get_mut(&piece)?;
        info.peer = req.peer;
        info.started = Instant::now();
        info.missing = missing;

        Some(AcquireResult::Stolen {
            piece,
            from_peer: old_peer,
        })
    }

    // === PIECE COMPLETION ===

    /// MAGLEV PATCH (hunk 37): all chunks are written, the hash check starts. The piece stays in flight, out of reach of
    /// other peers, until the caller knows the result. Were it taken out here, a pause or a failed read during the check
    /// would leave it neither queued, nor in flight, nor had, and nobody would fetch it before a restart.
    ///
    /// Returns the time this peer's download of a whole piece took. When others had written part of it, the time is
    /// scaled up to a whole piece: stealing compares these times, and a short rest must not read as a very fast peer.
    pub fn begin_check(&mut self, piece: ValidPieceIndex) -> Option<Duration> {
        let total = self.chunks.get_lengths().chunks_per_piece(piece);
        let info = self.inflight.get_mut(&piece)?;
        info.checking = true;
        let share = f64::from(total) / info.missing.max(1) as f64;
        Some(info.started.elapsed().mul_f64(share.max(1.0)))
    }

    /// Remove piece from inflight tracking, once its hash check has a result.
    ///
    /// Returns the time since it was reserved if the piece was in-flight.
    /// Note: Does NOT mark the piece as downloaded - the caller then calls, under the same lock,
    /// `mark_piece_hash_ok` or `mark_piece_hash_failed`.
    pub fn take_inflight(&mut self, piece: ValidPieceIndex) -> Option<Duration> {
        let inflight = self.inflight.remove(&piece)?;
        Some(inflight.started.elapsed())
    }

    /// Mark piece as downloaded after successful hash verification.
    pub fn mark_piece_hash_ok(&mut self, piece: ValidPieceIndex) {
        self.chunks.mark_piece_downloaded(piece);
    }

    /// Mark piece as failed after hash verification failure - requeues the piece.
    pub fn mark_piece_hash_failed(&mut self, piece: ValidPieceIndex) {
        self.chunks.maglev_check_failed(piece);
    }

    /// MAGLEV PATCH (hunk 37): the piece could not be read back for its check. Requeues it. Returns true when that
    /// happened too often and the torrent should stop with the error.
    pub fn mark_piece_unreadable(&mut self, piece: ValidPieceIndex) -> bool {
        self.chunks.maglev_check_unreadable(piece)
    }

    /// MAGLEV PATCH (hunk 38): whether others had written part of the piece before its owner took it. When its check fails,
    /// the bad block may be theirs.
    pub fn maglev_is_shared(&self, piece: ValidPieceIndex) -> bool {
        let total = self.chunks.get_lengths().chunks_per_piece(piece) as usize;
        self.inflight.get(&piece).is_some_and(|info| info.missing < total)
    }

    /// Release all pieces owned by a peer (on peer death, or when it chokes us).
    ///
    /// Moves all pieces owned by the peer from IN_FLIGHT back to QUEUED.
    /// Returns the number of pieces released.
    pub fn release_pieces_owned_by(&mut self, peer: PeerHandle) -> usize {
        // Collect pieces to release (can't modify while iterating)
        let pieces_to_release: Vec<_> = self
            .inflight
            .iter()
            .filter(|(_, info)| info.peer == peer)
            .map(|(p, _)| *p)
            .collect();

        let count = pieces_to_release.len();
        for piece in pieces_to_release {
            self.inflight.remove(&piece);
            self.chunks.maglev_requeue(piece);
        }
        count
    }

    // === QUERIES ===

    /// Get the inflight info for a piece, if it's currently being downloaded.
    pub fn get_inflight(&self, piece: ValidPieceIndex) -> Option<&InflightPiece> {
        self.inflight.get(&piece)
    }

    /// Check if a piece is currently in-flight.
    #[allow(dead_code)]
    pub fn is_inflight(&self, piece: ValidPieceIndex) -> bool {
        self.inflight.contains_key(&piece)
    }

    /// Get the number of pieces currently in-flight.
    #[allow(dead_code)]
    pub fn inflight_count(&self) -> usize {
        self.inflight.len()
    }

    // === PASS-THROUGH METHODS ===

    /// Mark a chunk as downloaded. Returns the result indicating if the piece is complete.
    pub fn mark_chunk_downloaded(
        &mut self,
        piece: &Piece<ByteBuf<'_>>,
    ) -> Option<ChunkMarkingResult> {
        self.chunks.mark_chunk_downloaded(piece)
    }

    /// MAGLEV PATCH: see `ChunkTracker::maglev_add_mobile`.
    pub fn maglev_add_mobile(&mut self, piece: ValidPieceIndex, n: u64) {
        self.chunks.maglev_add_mobile(piece, n);
    }

    /// MAGLEV PATCH: see `ChunkTracker::maglev_take_mobile`.
    pub fn maglev_take_mobile(&mut self, piece: ValidPieceIndex) -> u64 {
        self.chunks.maglev_take_mobile(piece)
    }

    /// Update which files are selected for download.
    pub fn update_only_files(
        &mut self,
        file_infos: &FileInfos,
        new_only_files: &HashSet<usize>,
    ) -> anyhow::Result<crate::chunk_tracker::HaveNeededSelected> {
        let hns = self.chunks.update_only_files(file_infos, new_only_files)?;
        // MAGLEV PATCH (hunk 37): a file turned off and on again queues its pieces, also one whose hash is being checked. A
        // peer that took it now could write into a piece that is about to count as had. A failed check queues it again.
        for (piece, info) in &self.inflight {
            if info.checking {
                self.chunks.reserve_needed_piece(*piece);
            }
        }
        Ok(hns)
    }

    /// Update per-file have bytes when a piece completes. Returns remaining bytes for the file.
    pub fn update_file_have_on_piece_completed(
        &mut self,
        piece_id: ValidPieceIndex,
        file_id: usize,
        file_info: &FileInfo,
    ) -> u64 {
        self.chunks
            .update_file_have_on_piece_completed(piece_id, file_id, file_info)
    }

    /// Flush the have pieces bitfield to disk.
    pub fn flush_have_pieces(&mut self, flush_async: bool) -> anyhow::Result<()> {
        self.chunks.get_have_pieces_mut().flush(flush_async)
    }

    /// Reserves `piece` for `peer` if it is in the queue, without going through
    /// [`Self::acquire_piece`]'s order. Web seeds use it to extend the piece
    /// [`Self::acquire_piece`] gave them into a run of consecutive pieces fetched with one HTTP
    /// request. Returns whether the piece was reserved.
    pub fn reserve_queued(&mut self, piece: ValidPieceIndex, peer: PeerHandle) -> bool {
        if !self.chunks.is_piece_queued(piece) {
            return false;
        }
        self.reserve_piece(piece, peer);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{bitv::BitV as BitVTrait, type_aliases::BF};
    use librqbit_core::lengths::Lengths;
    use std::net::{IpAddr, Ipv4Addr, SocketAddr};

    fn peer(id: u8) -> PeerHandle {
        SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, id)), 6881)
    }

    /// Create a simple ChunkTracker for testing.
    /// Creates a torrent with the specified number of pieces, all selected.
    fn make_test_chunk_tracker(num_pieces: u32) -> ChunkTracker {
        // Create a simple single-file torrent
        let piece_length = 16384u32; // 16KB pieces
        let total_length = piece_length as u64 * num_pieces as u64;

        let lengths = Lengths::new(total_length, piece_length).unwrap();

        let bf_len = lengths.piece_bitfield_bytes();

        // No pieces downloaded yet (empty have)
        let have = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());

        // All pieces selected
        let mut selected = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());
        for i in 0..num_pieces as usize {
            selected.set(i, true);
        }

        // Single file spanning all pieces
        let file_infos = vec![crate::file_info::FileInfo {
            relative_filename: "test.dat".into(),
            offset_in_torrent: 0,
            len: total_length,
            piece_range: 0..num_pieces,
            attrs: Default::default(),
        }];

        ChunkTracker::new(have.into_dyn(), selected, lengths, &file_infos).unwrap()
    }

    fn make_test_file_infos(num_pieces: u32) -> FileInfos {
        let piece_length = 16384u64;
        vec![crate::file_info::FileInfo {
            relative_filename: "test.dat".into(),
            offset_in_torrent: 0,
            len: piece_length * num_pieces as u64,
            piece_range: 0..num_pieces,
            attrs: Default::default(),
        }]
    }

    fn make_default_file_priorities(file_infos: &FileInfos) -> FilePriorities {
        (0..file_infos.len()).collect()
    }

    #[test]
    fn test_new_piece_tracker() {
        let chunks = make_test_chunk_tracker(10);
        let tracker = PieceTracker::new(chunks);
        assert_eq!(tracker.inflight_count(), 0);
    }

    #[test]
    fn test_reserve_piece_from_queue() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true, // Peer has all pieces
            can_steal: |_| true,
        });

        // Should reserve piece 0 (first in queue)
        match result {
            AcquireResult::Reserved(piece) => {
                assert_eq!(piece.get(), 0);
                assert!(tracker.is_inflight(piece));
                assert_eq!(tracker.inflight_count(), 1);
            }
            _ => panic!("Expected Reserved, got {:?}", result),
        }
    }

    #[test]
    fn test_reserve_filters_by_peer_has_piece() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Peer only has piece 2 and later
        // Note: iter_queued_pieces iterates in order: first, last, middle
        // So for 0..5: 0, 4, 1, 2, 3
        // With filter >= 2, we get 4 first (skips 0, takes 4)
        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |p| p.get() >= 2,
            can_steal: |_| true,
        });

        match result {
            AcquireResult::Reserved(piece) => {
                // Got piece 4 (first one peer has in iteration order)
                assert_eq!(piece.get(), 4);
            }
            _ => panic!("Expected Reserved, got {:?}", result),
        }
    }

    #[test]
    fn test_complete_piece() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Reserve a piece first
        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });

        let piece = match result {
            AcquireResult::Reserved(p) => p,
            _ => panic!("Expected Reserved"),
        };

        // MAGLEV PATCH: chunks from a mobile peer and one from Wi-Fi (nothing added for it).
        tracker.maglev_add_mobile(piece, 16384);
        tracker.maglev_add_mobile(piece, 16384);

        // Complete the piece (take_inflight + hash check + mark_piece_hash_ok)
        let duration = tracker.take_inflight(piece);
        assert!(duration.is_some());
        assert!(!tracker.is_inflight(piece));
        // Simulate successful hash check
        assert_eq!(tracker.maglev_take_mobile(piece), 32768);
        tracker.mark_piece_hash_ok(piece);
        assert!(tracker.chunks().is_piece_have(piece));
        // Taken once only.
        assert_eq!(tracker.maglev_take_mobile(piece), 0);
    }

    #[test]
    fn test_fail_piece_requeues() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Reserve piece 0
        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });

        let piece = match result {
            AcquireResult::Reserved(p) => p,
            _ => panic!("Expected Reserved"),
        };

        assert!(tracker.is_inflight(piece));

        // MAGLEV PATCH: a mobile chunk of a piece that then fails its check never counts.
        tracker.maglev_add_mobile(piece, 16384);

        // Fail the piece (take_inflight + hash check fails + mark_piece_hash_failed)
        let duration = tracker.take_inflight(piece);
        assert!(duration.is_some());
        // Simulate failed hash check
        tracker.mark_piece_hash_failed(piece);
        assert_eq!(tracker.maglev_take_mobile(piece), 0);

        // Should no longer be in-flight
        assert!(!tracker.is_inflight(piece));
        // Should not be in have
        assert!(!tracker.chunks().is_piece_have(piece));
        // Should be back in queue - verify by trying to reserve it again
        let result2 = tracker.acquire_piece(AcquireRequest {
            peer: peer(2),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |p| p == piece, // Only has the failed piece
            can_steal: |_| true,
        });

        match result2 {
            AcquireResult::Reserved(p) => assert_eq!(p, piece),
            _ => panic!("Expected piece to be re-reservable after fail"),
        }
    }

    #[test]
    fn test_release_pieces_owned_by_peer() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        let peer_a = peer(1);
        let peer_b = peer(2);

        // Peer A reserves first two pieces (order: 0, 4, 1, 2, 3)
        // So peer A gets pieces 0 and 4
        let piece_a1 = match tracker.acquire_piece(AcquireRequest {
            peer: peer_a,
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        }) {
            AcquireResult::Reserved(p) => p,
            _ => panic!("Expected Reserved"),
        };
        let piece_a2 = match tracker.acquire_piece(AcquireRequest {
            peer: peer_a,
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        }) {
            AcquireResult::Reserved(p) => p,
            _ => panic!("Expected Reserved"),
        };

        // Peer B reserves next piece
        let piece_b = match tracker.acquire_piece(AcquireRequest {
            peer: peer_b,
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        }) {
            AcquireResult::Reserved(p) => p,
            _ => panic!("Expected Reserved"),
        };

        assert_eq!(tracker.inflight_count(), 3);
        assert!(tracker.is_inflight(piece_a1));
        assert!(tracker.is_inflight(piece_a2));
        assert!(tracker.is_inflight(piece_b));

        // MAGLEV PATCH: mobile chunks of a released piece are reset with it; others' stay.
        tracker.maglev_add_mobile(piece_a1, 16384);
        tracker.maglev_add_mobile(piece_b, 100);

        // Peer A dies
        let released = tracker.release_pieces_owned_by(peer_a);
        assert_eq!(released, 2);
        assert_eq!(tracker.inflight_count(), 1); // Only peer B's piece remains
        assert_eq!(tracker.maglev_take_mobile(piece_a1), 0);
        assert_eq!(tracker.maglev_take_mobile(piece_b), 100);

        // Verify peer B's piece is still in-flight
        assert!(tracker.is_inflight(piece_b));
        // Verify peer A's pieces are no longer in-flight
        assert!(!tracker.is_inflight(piece_a1));
        assert!(!tracker.is_inflight(piece_a2));
    }

    #[test]
    fn test_into_chunks_requeues_inflight() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Reserve pieces 0 and 1
        tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });
        tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });

        assert_eq!(tracker.inflight_count(), 2);

        // Convert back to chunks (simulates pause)
        let chunks = tracker.into_chunks();

        // Create a new tracker and verify pieces are back in queue
        let mut new_tracker = PieceTracker::new(chunks);
        let result = new_tracker.acquire_piece(AcquireRequest {
            peer: peer(2),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });

        // Should get piece 0 again (was requeued)
        match result {
            AcquireResult::Reserved(p) => assert_eq!(p.get(), 0),
            _ => panic!("Expected to reserve piece 0 after into_chunks"),
        }
    }

    /// Two pieces of four chunks each.
    fn four_chunk_tracker() -> (PieceTracker, FileInfos) {
        let chunk = 16384u32;
        let lengths = Lengths::new(u64::from(chunk) * 8, chunk * 4).unwrap();
        let bf_len = lengths.piece_bitfield_bytes();
        let mut selected = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());
        selected.get_mut(0..2).unwrap().fill(true);
        let file_infos = vec![crate::file_info::FileInfo {
            relative_filename: "test.dat".into(),
            offset_in_torrent: 0,
            len: u64::from(chunk) * 8,
            piece_range: 0..2,
            attrs: Default::default(),
        }];
        let have = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());
        let chunks = ChunkTracker::new(have.into_dyn(), selected, lengths, &file_infos).unwrap();
        (PieceTracker::new(chunks), file_infos)
    }

    fn acquire(tracker: &mut PieceTracker, files: &FileInfos, who: u8, avg: Option<Duration>) -> AcquireResult {
        tracker.acquire_piece(AcquireRequest {
            peer: peer(who),
            peer_avg_time: avg,
            priority_pieces: std::iter::empty(),
            file_priorities: &make_default_file_priorities(files),
            file_infos: files,
            peer_has_piece: |p| p.get() == 0,
            can_steal: |_| true,
        })
    }

    fn write_chunk(tracker: &mut PieceTracker, n: u32) {
        let data = vec![0u8; 16384];
        tracker.mark_chunk_downloaded(&Piece::from_data(0, n * 16384, &data[..])).unwrap();
    }

    fn reserved(result: AcquireResult) -> ValidPieceIndex {
        match result {
            AcquireResult::Reserved(piece) => piece,
            other => panic!("expected Reserved, got {other:?}"),
        }
    }

    #[test]
    fn a_piece_being_checked_is_never_lost_or_taken() {
        let (mut tracker, files) = four_chunk_tracker();
        let piece = reserved(acquire(&mut tracker, &files, 1, None));
        (0..4).for_each(|n| write_chunk(&mut tracker, n));
        assert!(tracker.begin_check(piece).is_some());
        // Not stolen, not reserved, by however fast a peer.
        let fast = Some(Duration::ZERO);
        assert!(matches!(acquire(&mut tracker, &files, 2, fast), AcquireResult::NoneAvailable));
        // A pause now puts it back, whole: its check never finished.
        let mut tracker = PieceTracker::new(tracker.into_chunks());
        assert_eq!(reserved(acquire(&mut tracker, &files, 2, None)), piece);
        assert_eq!(tracker.chunks().maglev_missing_chunks(piece), 4);
    }

    #[test]
    fn a_piece_that_failed_a_check_comes_from_one_peer_the_next_time() {
        let (mut tracker, files) = four_chunk_tracker();
        let fast = Some(Duration::ZERO);
        let steal = |tracker: &mut PieceTracker, who| {
            assert!(matches!(acquire(tracker, &files, who, fast), AcquireResult::Stolen { .. }));
        };
        let piece = reserved(acquire(&mut tracker, &files, 1, None));
        write_chunk(&mut tracker, 0);
        // The second peer fetches only the rest, so a bad block may not be its own.
        steal(&mut tracker, 2);
        assert_eq!(tracker.chunks().maglev_missing_chunks(piece), 3);
        (1..4).for_each(|n| write_chunk(&mut tracker, n));
        tracker.begin_check(piece);
        assert!(tracker.maglev_is_shared(piece));
        tracker.take_inflight(piece);
        tracker.mark_piece_hash_failed(piece);

        // Now a steal starts over, and whoever completes the piece wrote all of it.
        assert_eq!(reserved(acquire(&mut tracker, &files, 1, None)), piece);
        write_chunk(&mut tracker, 0);
        steal(&mut tracker, 2);
        assert_eq!(tracker.chunks().maglev_missing_chunks(piece), 4);
        (0..4).for_each(|n| write_chunk(&mut tracker, n));
        tracker.begin_check(piece);
        assert!(!tracker.maglev_is_shared(piece));
    }

    #[test]
    fn a_file_turned_on_again_does_not_hand_out_a_piece_being_checked() {
        let (mut tracker, files) = four_chunk_tracker();
        let piece = reserved(acquire(&mut tracker, &files, 1, None));
        (0..4).for_each(|n| write_chunk(&mut tracker, n));
        tracker.begin_check(piece);
        tracker.update_only_files(&files, &HashSet::new()).unwrap();
        tracker.update_only_files(&files, &HashSet::from([0])).unwrap();
        assert!(matches!(acquire(&mut tracker, &files, 2, None), AcquireResult::NoneAvailable));
        // A failed check still gives it back.
        tracker.take_inflight(piece);
        tracker.mark_piece_hash_failed(piece);
        assert_eq!(reserved(acquire(&mut tracker, &files, 2, None)), piece);
    }

    #[test]
    fn a_piece_given_back_keeps_its_chunks_until_it_fails_a_check() {
        let (mut tracker, files) = four_chunk_tracker();
        let piece = reserved(acquire(&mut tracker, &files, 1, None));
        write_chunk(&mut tracker, 0);
        assert_eq!(tracker.release_pieces_owned_by(peer(1)), 1);
        assert_eq!(reserved(acquire(&mut tracker, &files, 2, None)), piece);
        assert_eq!(tracker.chunks().maglev_missing_chunks(piece), 3);

        // The check fails: everything is fetched again, and from then on nothing is kept for the next peer.
        (1..4).for_each(|n| write_chunk(&mut tracker, n));
        tracker.begin_check(piece);
        tracker.take_inflight(piece);
        tracker.mark_piece_hash_failed(piece);
        assert_eq!(reserved(acquire(&mut tracker, &files, 1, None)), piece);
        write_chunk(&mut tracker, 0);
        tracker.release_pieces_owned_by(peer(1));
        assert_eq!(reserved(acquire(&mut tracker, &files, 2, None)), piece);
        assert_eq!(tracker.chunks().maglev_missing_chunks(piece), 4);
    }

    #[test]
    fn test_priority_pieces_checked_first() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Priority pieces: piece 3, then piece 2
        let piece3 = tracker
            .chunks()
            .get_lengths()
            .validate_piece_index(3)
            .unwrap();
        let piece2 = tracker
            .chunks()
            .get_lengths()
            .validate_piece_index(2)
            .unwrap();
        let priority = vec![piece3, piece2];

        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: priority.into_iter(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        });

        // Should get piece 3 (first priority piece)
        match result {
            AcquireResult::Reserved(p) => assert_eq!(p.get(), 3),
            _ => panic!("Expected Reserved(3), got {:?}", result),
        }
    }

    #[test]
    fn test_none_available_when_no_pieces() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        // Peer has no pieces
        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer(1),
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| false, // Peer has nothing
            can_steal: |_| true,
        });

        match result {
            AcquireResult::NoneAvailable => {}
            _ => panic!("Expected NoneAvailable, got {:?}", result),
        }
    }

    #[test]
    fn test_take_inflight_nonexistent_piece_returns_none() {
        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);
        let piece = tracker
            .chunks()
            .get_lengths()
            .validate_piece_index(0)
            .unwrap();

        // Try to take a piece that's not in-flight
        let result = tracker.take_inflight(piece);
        assert!(result.is_none());
    }

    #[test]
    fn test_steal_only_pieces_peer_has() {
        // This test verifies the fix for a bug where try_steal didn't check
        // if the stealing peer actually has the piece in their bitfield.
        // Without this check, a peer could "steal" a piece they can't download,
        // leaving it stuck in inflight forever.

        let chunks = make_test_chunk_tracker(5);
        let mut tracker = PieceTracker::new(chunks);

        let file_infos = make_test_file_infos(5);
        let file_priorities = make_default_file_priorities(&file_infos);

        let peer_a = peer(1);
        let peer_b = peer(2);

        // Peer A reserves pieces 0 and 4 (first two in iteration order)
        let piece_0 = match tracker.acquire_piece(AcquireRequest {
            peer: peer_a,
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        }) {
            AcquireResult::Reserved(p) => {
                assert_eq!(p.get(), 0);
                p
            }
            _ => panic!("Expected Reserved"),
        };

        let piece_4 = match tracker.acquire_piece(AcquireRequest {
            peer: peer_a,
            peer_avg_time: None,
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |_| true,
            can_steal: |_| true,
        }) {
            AcquireResult::Reserved(p) => {
                assert_eq!(p.get(), 4);
                p
            }
            _ => panic!("Expected Reserved"),
        };

        // Sleep briefly so pieces become stealable
        std::thread::sleep(Duration::from_millis(5));

        // Peer B tries to acquire with:
        // - Very short avg_time (1ms) so 3x threshold = 3ms < 5ms elapsed
        // - peer_has_piece returns true ONLY for piece 4, NOT piece 0
        let result = tracker.acquire_piece(AcquireRequest {
            peer: peer_b,
            peer_avg_time: Some(Duration::from_millis(1)),
            priority_pieces: std::iter::empty(),
            file_priorities: &file_priorities,
            file_infos: &file_infos,
            peer_has_piece: |p| p.get() == 4, // Peer B only has piece 4
            can_steal: |_| true,
        });

        // Should steal piece 4 (which peer B has), NOT piece 0 (which peer B doesn't have)
        match result {
            AcquireResult::Stolen { piece, from_peer } => {
                assert_eq!(piece, piece_4, "Should steal piece 4 (the one peer B has)");
                assert_eq!(from_peer, peer_a);
                // Verify piece 0 is still owned by peer A (wasn't stolen)
                assert_eq!(tracker.get_inflight(piece_0).unwrap().peer, peer_a);
            }
            _ => panic!("Expected Stolen, got {:?}", result),
        }
    }

    #[test]
    fn test_reserve_queued() {
        // Four pieces; the last one is not selected.
        let lengths = Lengths::new(16384 * 4, 16384).unwrap();
        let bf_len = lengths.piece_bitfield_bytes();
        let have = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());
        let mut selected = BF::from_boxed_slice(vec![0u8; bf_len].into_boxed_slice());
        for i in 0..3 {
            selected.set(i, true);
        }
        let chunks =
            ChunkTracker::new(have.into_dyn(), selected, lengths, &make_test_file_infos(4))
                .unwrap();
        let mut tracker = PieceTracker::new(chunks);
        let p = |i| lengths.validate_piece_index(i).unwrap();

        assert!(tracker.reserve_queued(p(1), peer(1)));
        assert_eq!(tracker.get_inflight(p(1)).unwrap().peer, peer(1));
        // Already in flight: not queued any more.
        assert!(!tracker.reserve_queued(p(1), peer(2)));
        // Not wanted at all: never queued.
        assert!(!tracker.reserve_queued(p(3), peer(1)));
        assert!(tracker.reserve_queued(p(2), peer(1)));
        assert_eq!(tracker.release_pieces_owned_by(peer(1)), 2);
        assert!(tracker.reserve_queued(p(1), peer(2)));
    }
}
