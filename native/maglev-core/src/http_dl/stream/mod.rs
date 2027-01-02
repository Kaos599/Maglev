//! Saving HLS, DASH and Smooth Streaming VOD.
//!
//! - `hls`: the m3u8 parser (hand written, line based).
//! - `dash`: the MPD reader (`roxmltree`).
//! - `plan`: pure decisions: variant order, size estimates, file names, where to resume.
//! - `fetch`: the requests (same client as every download) and AES-128 decryption.
//! - `pace`: the speed limits, kept while segments come in.
//! - `ts`: the packet numbers of MPEG-TS parts put one after the other.
//!
//! This file holds the types they share and the two async entry points, `probe` and `resolve`, which only fetch a
//! playlist or two and hand the text to the pure parsers. The transfer itself lives in `driver/stream_run.rs`.
//!
//! Nothing here logs a link, and no key ever leaves memory.

pub mod captions;
pub mod dash;
pub mod fetch;
pub mod hls;
pub mod pace;
pub mod plan;
mod smooth;
mod smooth_init;
pub mod ts;

pub use plan::StreamProbe;

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::sidecar::TrackSide;
use crate::error::{
    ErrorCode, MediaStage, STREAM_LIVE_MSG, STREAM_PROTECTED_MSG, STREAM_UNSUPPORTED_MSG,
};

/// A playlist (m3u8 or MPD) larger than this is refused.
pub const MAX_PLAYLIST_BYTES: u64 = 2 * 1024 * 1024;
/// More segments than this in one track is refused.
pub const MAX_SEGMENTS: usize = 20_000;
/// The most segments the Video stream chunks setting may ask for at once; they are written strictly in order.
pub const MAX_IN_FLIGHT: usize = 12;
/// Segments fetched at once when the setting was never changed.
pub const DEFAULT_IN_FLIGHT: usize = 6;
/// One segment is held in memory while it is fetched. A bigger one is refused (`STREAM_UNSUPPORTED`).
pub const MAX_SEGMENT_BYTES: u64 = 48 * 1024 * 1024;
/// Every in-flight segment is a whole `Vec` in memory (and a finished one waits there for the ones before it), so
/// twelve at the 48 MiB cap would be 576 MiB. Each chunk of the count brings this much to the byte budget. A segment
/// is usually 2 to 8 MiB (a joined pair's chunk is `PART_CHUNK`, 8 MiB), so 16 MiB per chunk leaves room for all of
/// them at their usual size, and the default of six gets the 96 MiB this fetcher always had.
pub const IN_FLIGHT_BYTES_PER_CHUNK: u64 = 16 * 1024 * 1024;
/// What the segments of all streams together may hold in memory (`SegmentMemory`), and so the most one stream gets,
/// whatever its count: twelve chunks get 192 MiB, and it only fills when the segments are large.
pub const MAX_IN_FLIGHT_BYTES: u64 = 192 * 1024 * 1024;
/// The same on a phone Android calls low on memory.
pub const LOW_MEMORY_IN_FLIGHT_BYTES: u64 = 96 * 1024 * 1024;

/// Kotlin says so before the engine starts (`nativeSetLowMemory`). Process-wide, because `nativeInit` has no spare
/// argument.
static LOW_MEMORY: AtomicBool = AtomicBool::new(false);

pub fn set_low_memory(low: bool) {
    LOW_MEMORY.store(low, Ordering::Relaxed);
}

pub(crate) fn low_memory() -> bool {
    LOW_MEMORY.load(Ordering::Relaxed)
}

/// The byte budget for `chunks` segments in flight.
pub fn in_flight_bytes_cap(chunks: u32) -> u64 {
    (u64::from(chunks.clamp(1, MAX_IN_FLIGHT as u32)) * IN_FLIGHT_BYTES_PER_CHUNK).min(MAX_IN_FLIGHT_BYTES)
}
/// What a segment of unannounced size is assumed to weigh until a real one has been seen in its track.
pub const UNKNOWN_SEGMENT_BYTES: u64 = 8 * 1024 * 1024;

/// How much memory a segment about to be fetched is expected to take: its announced range, else the biggest segment
/// seen so far in the track (at least `UNKNOWN_SEGMENT_BYTES`). Only an estimate, used to decide how many requests to
/// open; `ByteBudget` counts the real bodies and holds the cap.
pub fn segment_weight(range: Option<(u64, u64)>, biggest_seen: u64) -> u64 {
    match range {
        Some((_, len)) => len.min(MAX_SEGMENT_BYTES),
        None => biggest_seen.clamp(UNKNOWN_SEGMENT_BYTES, MAX_SEGMENT_BYTES),
    }
}

/// True when another segment of `next` bytes may start beside the ones in flight (`weights`), with `chunks` the
/// stream's setting (pulled into 1 to 12) and `cap` the bytes it may hold.
pub fn may_start(weights: impl IntoIterator<Item = u64>, next: u64, chunks: u32, cap: u64) -> bool {
    may_open_next(weights, [], next, chunks, cap, false)
}

/// How many segments a track may have asked for and not written yet, per chunk of the setting: the open requests and
/// the segments that have arrived and wait in memory for an earlier one. It bounds what a slow segment lets pile up
/// behind it when the segments are too small to fill the byte budget, and so what a kill can lose.
const AHEAD_PER_CHUNK: usize = 4;

/// True when the next segment of the track, of `next` bytes, may be requested beside the `open` requests (their
/// weights) while the segments that `arrived` (their sizes) wait to be written. Only an open request takes one of the
/// `chunks`; the memory of both counts. Without `ahead` an arrived segment keeps its place in the count: under a speed
/// limit, fetching further ahead would only run past the limit.
pub fn may_open_next(
    open: impl IntoIterator<Item = u64>,
    arrived: impl IntoIterator<Item = u64>,
    next: u64,
    chunks: u32,
    cap: u64,
    ahead: bool,
) -> bool {
    let most = chunks.clamp(1, MAX_IN_FLIGHT as u32) as usize;
    let max_waiting = if ahead { most * AHEAD_PER_CHUNK } else { most };
    let mut held = next;
    let mut waiting = 0;
    for weight in open {
        waiting += 1;
        held = held.saturating_add(weight);
        if waiting >= most || held > cap { return false; }
    }
    for size in arrived {
        waiting += 1;
        held = held.saturating_add(size);
        if waiting >= max_waiting || held > cap { return false; }
    }
    // An empty window always admits the first segment, even when it exceeds the share.
    true
}

/// The bytes the segments of every stream hold in memory, counted from what each body really is, not from estimates.
///
/// `may_start` decides from estimates how many requests to open, and an estimate can be wrong. So a segment takes its
/// bytes here before its body is read, and keeps them until it is written: the size its range or `Content-Length`
/// states, else `UNKNOWN_SEGMENT_BYTES`, and then more as the body turns out bigger. One that finds no room waits, its
/// connection open.
///
/// Segments are written strictly in order, so one that waits could never be let through by the later ones behind it.
/// - The segment next to write of each stream never waits.
/// - A later one needs room in the whole, and in the equal share of its stream. There, for every earlier segment k, k's
///   size plus what the segments after k hold stays within the share, so whichever segment is next has room to finish.
///
/// So all streams together hold at most `cap`, plus the segment next to write of each stream (at most
/// `MAX_SEGMENT_BYTES`, usually far less): that one starts although the others may have filled the rest. No stream
/// waits for another one to go on. `specs/boost-mode` (StreamFront) checks both.
pub struct SegmentMemory {
    inner: parking_lot::Mutex<Holdings>,
    /// One signal for all: what one stream gives back may be what another one waits for.
    freed: tokio::sync::Notify,
}

struct Holdings {
    cap: u64,
    next_id: u64,
    /// The streams that have asked for a segment and have not ended, each with its segments that are not written yet.
    streams: HashMap<u64, BTreeMap<usize, BudgetSeg>>,
}

impl SegmentMemory {
    pub fn new(cap: u64) -> Arc<SegmentMemory> {
        let inner = Holdings { cap, next_id: 0, streams: HashMap::new() };
        Arc::new(SegmentMemory { inner: parking_lot::Mutex::new(inner), freed: tokio::sync::Notify::new() })
    }

    /// The memory this phone has for it.
    pub fn for_this_phone() -> Arc<SegmentMemory> {
        let low = low_memory();
        SegmentMemory::new(if low { LOW_MEMORY_IN_FLIGHT_BYTES } else { MAX_IN_FLIGHT_BYTES })
    }

    /// The part of one track of a stream, which never holds more than `most`. It ends when it is dropped.
    pub fn budget(self: &Arc<Self>, most: u64) -> ByteBudget {
        let mut inner = self.inner.lock();
        inner.next_id += 1;
        ByteBudget { memory: self.clone(), id: inner.next_id, most, pace: None }
    }

    /// What all streams hold now.
    pub fn held(&self) -> u64 {
        self.inner.lock().held()
    }

    #[cfg(test)]
    pub fn set_cap(&self, cap: u64) {
        self.inner.lock().cap = cap;
    }
}

impl Holdings {
    fn held(&self) -> u64 {
        self.streams.values().flat_map(|segs| segs.values()).map(|s| s.held).sum()
    }
}

/// What one track holds in the `SegmentMemory` of all streams.
pub struct ByteBudget {
    memory: Arc<SegmentMemory>,
    id: u64,
    most: u64,
    pace: Option<Arc<pace::Pace>>,
}

#[derive(Debug, Default)]
struct BudgetSeg {
    /// Its size as far as it is known (a byte range, the reply's `Content-Length`, or how much of it there was).
    size: Option<u64>,
    /// What it took; 0 until its body may be read.
    held: u64,
    /// The bytes of its body that have come in so far.
    got: Option<Arc<AtomicU64>>,
    /// Its request is open, and there was no room for its body or for more of it.
    waits: bool,
}

impl BudgetSeg {
    /// The room that later segments leave for it.
    fn needs(&self) -> u64 {
        self.held.max(self.size.unwrap_or(UNKNOWN_SEGMENT_BYTES))
    }
}

impl ByteBudget {
    #[cfg(test)]
    pub fn new(cap: u64) -> ByteBudget {
        SegmentMemory::new(cap).budget(cap)
    }

    /// Every body of this track keeps to the speed limits of `pace`.
    pub fn paced(mut self, pace: Arc<pace::Pace>) -> ByteBudget {
        self.pace = Some(pace);
        self
    }

    pub fn pace(&self) -> Option<&pace::Pace> {
        self.pace.as_deref()
    }

    /// Waits until the speed limits let `bytes` more come in.
    pub(super) async fn pay(&self, bytes: usize) {
        if let Some(pace) = &self.pace {
            pace.pay(bytes).await;
        }
    }

    /// The equal share of this stream among those that download now.
    fn share(&self, all: &Holdings) -> u64 {
        let others = all.streams.keys().filter(|id| **id != self.id).count() as u64;
        self.most.min(all.cap / (others + 1))
    }

    /// The most this stream may hold now.
    pub fn cap(&self) -> u64 {
        self.share(&self.memory.inner.lock())
    }

    /// Segment `seq` is about to be requested; `size` when its range states it. Segments are opened in order.
    pub fn open(&self, seq: usize, size: Option<u64>) {
        let mut all = self.memory.inner.lock();
        let seg = all.streams.entry(self.id).or_default().entry(seq).or_default();
        *seg = BudgetSeg { size: size.or(seg.size), ..Default::default() };
    }

    /// Takes `bytes` in all for segment `seq` if the rule above allows it now. A segment that has some keeps it either way.
    pub fn try_take(&self, seq: usize, bytes: u64) -> bool {
        let mut all = self.memory.inner.lock();
        let (cap, share, held) = (all.cap, self.share(&all), all.held());
        let segs = all.streams.entry(self.id).or_default();
        let mine = segs.get(&seq).map_or(0, |s| s.held);
        // Scan backwards once. Each earlier segment must fit beside the
        // proposed reservation and everything already held after it.
        let mut after = bytes;
        let ok = segs.first_key_value().is_none_or(|(&first, _)| first >= seq)
            || (held - mine + bytes <= cap && segs.iter().rev().all(|(&idx, s)| {
                if idx < seq && s.needs() + after > share {
                    return false;
                }
                if idx != seq {
                    after += s.held;
                }
                true
            }));
        let seg = segs.entry(seq).or_default();
        seg.waits = !ok;
        if ok {
            seg.held = bytes;
        } else {
            // Known now: the later segments' checks use the real size instead of the guess.
            seg.size = Some(bytes);
        }
        ok
    }

    /// Waits until segment `seq` may hold `bytes` in all.
    pub async fn take(&self, seq: usize, bytes: u64) {
        loop {
            let freed = self.memory.freed.notified();
            tokio::pin!(freed);
            freed.as_mut().enable();
            if self.try_take(seq, bytes) {
                return;
            }
            freed.await;
        }
    }

    /// Counts bytes for the current request. A retry opens a fresh counter.
    pub(super) fn progress(&self, seq: usize) -> Option<Arc<AtomicU64>> {
        // A retry can reclaim its reserved place before another open. Allocate only when the body starts.
        let mut all = self.memory.inner.lock();
        let seg = all.streams.get_mut(&self.id)?.get_mut(&seq)?;
        Some(seg.got.get_or_insert_with(Default::default).clone())
    }

    /// How much of segment `seq`'s body has come in, 0 before its request.
    pub fn got(&self, seq: usize) -> u64 {
        self.read(seq, |s| s.got.as_ref().map_or(0, |got| got.load(Ordering::Relaxed))).unwrap_or(0)
    }

    /// Segment `seq` only waits for room: its request is open, and nothing is read before earlier segments are written.
    pub fn waits(&self, seq: usize) -> bool {
        self.read(seq, |s| s.waits).unwrap_or(false)
    }

    /// Segment `seq` was refused, or its request ended without all of it: its bytes are free, and it is asked for again
    /// later. It keeps its place, so the ones behind it go on leaving room for it.
    pub fn ask_again(&self, seq: usize) {
        self.change(seq, |s| *s = BudgetSeg { size: s.size, ..Default::default() });
        self.memory.freed.notify_waiters();
    }

    /// Segment `seq` was written: its bytes are free.
    pub fn release(&self, seq: usize) {
        if let Some(segs) = self.memory.inner.lock().streams.get_mut(&self.id) {
            segs.remove(&seq);
        }
        self.memory.freed.notify_waiters();
    }

    /// What this stream holds now.
    #[cfg(test)]
    pub fn held(&self) -> u64 {
        self.memory.inner.lock().streams.get(&self.id).map_or(0, |segs| segs.values().map(|s| s.held).sum())
    }

    fn read<T>(&self, seq: usize, f: impl FnOnce(&BudgetSeg) -> T) -> Option<T> {
        self.memory.inner.lock().streams.get(&self.id)?.get(&seq).map(f)
    }

    fn change(&self, seq: usize, f: impl FnOnce(&mut BudgetSeg)) {
        if let Some(s) = self.memory.inner.lock().streams.get_mut(&self.id).and_then(|segs| segs.get_mut(&seq)) {
            f(s);
        }
    }
}

impl Drop for ByteBudget {
    fn drop(&mut self) {
        self.memory.inner.lock().streams.remove(&self.id);
        self.memory.freed.notify_waiters();
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamKind {
    Hls,
    Dash,
    Smooth,
    /// Two plain files (video and audio) from a video site. Not a playlist.
    Parts,
}

/// `options.stream` of `nativeAddDownload`: which variant (and audio track) to save.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct StreamSpec {
    pub kind: StreamKind,
    #[serde(alias = "variantId")]
    pub variant_id: String,
    #[serde(default, alias = "audioId")]
    pub audio_id: Option<String>,
}

/// One file of `options.parts`: its link and, when the site states it exactly, its size in bytes.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PartLink {
    pub url: String,
    #[serde(default)]
    pub size: Option<u64>,
}

/// `options.parts` of `nativeAddDownload`: a video file and an audio file to join.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PartsSpec {
    pub video: PartLink,
    pub audio: PartLink,
}

/// Size of one ranged request when a part's size is known.
pub const PART_CHUNK: u64 = 8 * 1024 * 1024;

/// What a download record keeps about its stream. Nothing secret: ids and counts only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StreamRec {
    pub kind: StreamKind,
    pub variant_id: String,
    pub audio_id: Option<String>,
    #[serde(default)]
    pub segments_done: usize,
    #[serde(default)]
    pub segments_total: usize,
    /// Segments fetched at once for this stream (the Video stream chunks setting when it was added).
    #[serde(default = "default_chunks")]
    pub chunks: u32,
}

fn default_chunks() -> u32 {
    DEFAULT_IN_FLIGHT as u32
}

impl StreamRec {
    /// Standalone playlist identities include the signed URL, so a replacement
    /// address cannot confirm the choice. Captions have no master choice either.
    pub fn has_master_choice(&self) -> bool {
        self.kind == StreamKind::Hls && self.variant_id.starts_with("hv1") && self.variant_id.contains('.')
    }

    /// Separate site files and standalone HLS media playlists have no manifest rendition to consult.
    pub fn uses_site_language(&self) -> bool {
        self.kind == StreamKind::Parts || (self.kind == StreamKind::Hls && self.variant_id.starts_with("hm1"))
    }

    pub fn spec(&self) -> StreamSpec {
        StreamSpec { kind: self.kind, variant_id: self.variant_id.clone(), audio_id: self.audio_id.clone() }
    }
}

/// Why a stream can't be saved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamError {
    Protected,
    Live,
    Empty,
    Nested,
    ChangedInit,
    Unsupported,
}

impl StreamError {
    pub fn code(&self) -> ErrorCode {
        match self {
            StreamError::Protected => ErrorCode::StreamProtected,
            StreamError::Live => ErrorCode::StreamLive,
            StreamError::Empty | StreamError::Nested | StreamError::ChangedInit | StreamError::Unsupported => ErrorCode::StreamUnsupported,
        }
    }

    pub fn message(&self) -> &'static str {
        match self {
            StreamError::Protected => STREAM_PROTECTED_MSG,
            StreamError::Live => STREAM_LIVE_MSG,
            StreamError::Empty | StreamError::Nested | StreamError::ChangedInit | StreamError::Unsupported => STREAM_UNSUPPORTED_MSG,
        }
    }
}

/// AES-128 key of a segment: where to get it and the IV (explicit, or derived from the media sequence number).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SegKey {
    pub uri: String,
    pub iv: [u8; 16],
}

/// One thing to fetch: a segment, an init segment, or (DASH `SegmentBase`) a whole file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Segment {
    pub url: String,
    /// `(offset, length)` of a byte range inside `url`.
    pub range: Option<(u64, u64)>,
    pub key: Option<SegKey>,
    /// A whole file that may be big: streamed to disk instead of held in memory. Never encrypted.
    pub whole_file: bool,
}

impl Segment {
    pub fn plain(url: String) -> Segment {
        Segment { url, range: None, key: None, whole_file: false }
    }
}

/// One track read from a media playlist or a DASH representation.
#[derive(Debug, Clone, PartialEq)]
pub struct MediaPlan {
    pub init: Option<Segment>,
    /// Additional HLS initialization sections must describe the same track.
    pub later_maps: Vec<Segment>,
    pub segments: Vec<Segment>,
    pub duration_sec: f64,
    /// fMP4 / CMAF (has an init segment or `.m4s`-like names). Otherwise MPEG-TS.
    pub fmp4: bool,
    /// The last segment may be there only because the stated duration was rounded up (see `TrackPlan`).
    pub last_optional: bool,
    /// Where the segments stand in the list that it marks as missing (`#EXT-X-GAP`). They are not in `segments`.
    pub gaps: Vec<usize>,
}

impl MediaPlan {
    /// The init segment first, then the media segments.
    pub fn items(&self) -> Vec<Segment> {
        let mut v = Vec::with_capacity(self.segments.len() + 1);
        if let Some(i) = &self.init {
            v.push(i.clone());
        }
        v.extend(self.segments.iter().cloned());
        v
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackRole {
    /// One track holds everything (muxed audio).
    Main,
    /// A standalone audio representation has no picture to rewrap.
    SoundOnly,
    /// A standalone WebM must bypass MP4 rewrapping.
    WebM,
    Vtt,
    Ttml,
    Video,
    Audio,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrackPlan {
    /// PIFF supplies decoder setup in the manifest instead of a separate init file.
    pub(crate) smooth: Option<smooth_init::Init>,
    /// Number of leading initialization items, excluded from media progress.
    pub init_items: usize,
    pub role: TrackRole,
    /// The init segment (when there is one) first.
    pub items: Vec<Segment>,
    pub fmp4: bool,
    /// The last item may not exist. It is asked for like any other, and only a server that keeps saying it isn't there
    /// ends the track before it.
    pub last_optional: bool,
    /// Where segments were left out, counted in a list that still has them (see `MediaPlan`).
    pub gaps: Vec<usize>,
}

impl TrackPlan {
    /// Versions up to 1.8 counted the segments that are left out now. Moves a position they saved to the same place in
    /// this plan, so the download goes on behind the bytes it has. Any other position stays.
    pub fn leave_out_gaps(&self, saved: &mut TrackSide) {
        if self.gaps.is_empty() || saved.total != self.items.len() + self.gaps.len() || saved.done > saved.total {
            return;
        }
        // What was saved last was such a segment, so its length says nothing about the one before it.
        if self.gaps.iter().any(|g| g + 1 == saved.done) {
            saved.last_len = None;
        }
        saved.done -= self.gaps.iter().filter(|g| **g < saved.done).count();
        saved.total = self.items.len();
    }
}

impl TrackPlan {
    /// Recovery must compare the exact bytes written, including generated headers.
    pub(crate) fn with_init(&self, index: usize, mut body: Vec<u8>) -> Option<Vec<u8>> {
        match (&self.smooth, index) {
            (Some(init), 0) => smooth_init::prepend(init, body),
            (Some(_), _) => {
                smooth_init::normalize(&mut body)?;
                Some(body)
            }
            _ => Some(body),
        }
    }
}

/// A stream ready to download: what to fetch, in which files.
#[derive(Debug, Clone, PartialEq)]
pub struct Resolved {
    tagged_aac_audio_only: bool,
    pub tracks: Vec<TrackPlan>,
    /// Only the selected audio rendition can supply this, never a video or a display name.
    pub audio_language: Option<String>,
    pub duration_sec: f64,
    pub est_bytes: Option<u64>,
    pub height: Option<u32>,
}

fn tagged_aac(codecs: Option<&str>, language: Option<&str>, audio_only: bool) -> bool {
    let valid_language = language.is_some_and(|tag| {
        if tag.len() > 255 { return false; }
        let mut parts = tag.split(['-', '_']);
        let primary = parts.next().unwrap_or("");
        (2..=3).contains(&primary.len())
            && primary.bytes().all(|b| b.is_ascii_alphabetic())
            && !["und", "zxx", "mul", "mis"].iter().any(|s| primary.eq_ignore_ascii_case(s))
            && parts.all(|part| (2..=8).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_alphanumeric()))
    });
    audio_only && valid_language && codecs.is_some_and(|c| c.trim().eq_ignore_ascii_case("mp4a.40.2"))
}

impl Resolved {
    /// A single track explicitly identified as AAC sound with a language tag.
    pub fn is_tagged_aac_audio_only(&self) -> bool {
        self.tagged_aac_audio_only && self.tracks.len() == 1
    }

    /// Separate video and audio parts that Kotlin joins.
    pub fn mux_needed(&self) -> bool {
        self.tracks.len() > 1
    }

    /// One MPEG-TS track of an HLS stream: the only plan whose bytes would end as a `.ts` file. Kotlin rewraps it
    /// into an MP4 after the download (no re-encoding), and keeps the `.ts` when that can't be done.
    pub fn remuxable_ts(&self, kind: StreamKind) -> bool {
        kind == StreamKind::Hls && self.extension() == "ts"
    }

    /// Preserve standalone text and WebM containers. Joined media is MP4.
    pub fn extension(&self) -> &'static str {
        if let [track] = &self.tracks[..] {
            match track.role {
                TrackRole::WebM => return "webm",
                TrackRole::Vtt => return "vtt",
                TrackRole::Ttml => return "ttml",
                _ => {}
            }
        }
        if self.mux_needed() || self.tracks.iter().any(|t| t.fmp4) {
            "mp4"
        } else {
            "ts"
        }
    }

    pub fn total_items(&self) -> usize {
        self.tracks.iter().map(|t| t.items.len()).sum()
    }

    /// What an audio-only save needs of this stream. Kotlin reads the sound out of the one `<name>.part` file, so a
    /// stream with a picture track and a separate sound track keeps only the sound, as the one track (`Main`, the
    /// part file name Kotlin looks for). A single track stays whole: one that holds picture and sound together is
    /// read for its sound afterwards. The picture's height and the size estimate are dropped, because neither
    /// describes the sound alone and the file name must not claim a height.
    pub fn audio_only(mut self) -> Resolved {
        if self.tracks.len() > 1 {
            if let Some(i) = self.tracks.iter().position(|t| t.role == TrackRole::Audio) {
                let mut t = self.tracks.swap_remove(i);
                t.role = TrackRole::Main;
                self.tracks = vec![t];
                self.est_bytes = None;
            }
        }
        self.height = None;
        self
    }
}

/// The requests for one plain file: ranged chunks when the size is known, else one streamed whole file.
fn part_items(url: &str, size: Option<u64>) -> Vec<Segment> {
    match size {
        Some(total) if total > 0 && (total.div_ceil(PART_CHUNK) as usize) <= MAX_SEGMENTS => (0..total.div_ceil(PART_CHUNK))
            .map(|i| {
                let offset = i * PART_CHUNK;
                Segment { url: url.to_string(), range: Some((offset, PART_CHUNK.min(total - offset))), key: None, whole_file: false }
            })
            .collect(),
        _ => vec![Segment { url: url.to_string(), range: None, key: None, whole_file: true }],
    }
}

/// The download plan of `options.parts`: a video track and an audio track, joined by Kotlin afterwards.
/// `video_url` is the link the download was added with. No request is made.
pub fn parts_resolved(video_url: &str, parts: &PartsSpec) -> Resolved {
    let est_bytes = match (parts.video.size, parts.audio.size) {
        (Some(v), Some(a)) => Some(v + a),
        _ => None,
    };
    Resolved {
        tagged_aac_audio_only: false,
        audio_language: None,
        tracks: vec![
            TrackPlan { smooth: None, init_items: 0, role: TrackRole::Video, items: part_items(video_url, parts.video.size), fmp4: true, last_optional: false, gaps: vec![] },
            TrackPlan { smooth: None, init_items: 0, role: TrackRole::Audio, items: part_items(&parts.audio.url, parts.audio.size), fmp4: true, last_optional: false, gaps: vec![] },
        ],
        duration_sec: 0.0,
        est_bytes,
        height: None,
    }
}

/// `rel` resolved against `base`. `None` when either is not a valid link.
pub fn resolve_url(base: &str, rel: &str) -> Option<String> {
    let b = reqwest::Url::parse(base).ok()?;
    b.join(rel.trim()).ok().map(|u| u.to_string())
}

pub fn is_http(url: &str) -> bool {
    let l = url.get(..8).unwrap_or(url).to_ascii_lowercase();
    l.starts_with("http://") || l.starts_with("https://")
}

/// What `probe` could not do.
#[derive(Debug)]
pub enum ResolveFail {
    Fetch(fetch::FetchFail),
    Stream(StreamError),
}

impl From<fetch::FetchFail> for ResolveFail {
    fn from(f: fetch::FetchFail) -> Self {
        ResolveFail::Fetch(f)
    }
}

impl From<StreamError> for ResolveFail {
    fn from(e: StreamError) -> Self {
        ResolveFail::Stream(e)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Detected {
    Hls,
    Dash,
    Smooth,
}

/// Require a playlist header or an XML manifest root after any declaration and comments.
pub fn detect(text: &str) -> Result<Detected, StreamError> {
    let t = text.trim_start_matches('\u{feff}').trim_start();
    if t.starts_with("#EXTM3U") {
        return Ok(Detected::Hls);
    }
    let mut root = t;
    if let Some(xml) = root.strip_prefix("<?xml") {
        let Some((_, rest)) = xml.split_once("?>") else { return Err(StreamError::Unsupported) };
        root = rest.trim_start();
    }
    while let Some(comment) = root.strip_prefix("<!--") {
        let Some((_, rest)) = comment.split_once("-->") else { return Err(StreamError::Unsupported) };
        root = rest.trim_start();
    }
    for (tag, kind) in [("<MPD", Detected::Dash), ("<SmoothStreamingMedia", Detected::Smooth)] {
        if root.strip_prefix(tag).is_some_and(|s| s.starts_with('>') || s.starts_with(char::is_whitespace)) {
            return Ok(kind);
        }
    }
    Err(StreamError::Unsupported)
}

fn media_of(doc: hls::Doc) -> Result<MediaPlan, StreamError> {
    match doc {
        hls::Doc::Media(m) => Ok(m),
        // Nested playlists go one level deep only.
        hls::Doc::Master(_) => Err(StreamError::Nested),
    }
}

// Distinct CDN addresses can serve identical initialization data. Only
// collapse them after comparing the bytes. A codec change needs a new file.
async fn verify_maps(ctx: &fetch::ReqCtx, plan: &MediaPlan) -> Result<(), ResolveFail> {
    if plan.later_maps.is_empty() { return Ok(()); }
    let first = plan.init.as_ref().ok_or(StreamError::ChangedInit)?;
    const LIMIT: u64 = 1024 * 1024;
    let init = fetch::fetch_vec(ctx, &first.url, first.range, LIMIT).await?;
    if init.is_empty() { return Err(StreamError::ChangedInit.into()); }
    // A long presentation may rotate small initialization maps many times.
    // Bound the total bytes as well as each individual response.
    let mut remaining = 4 * LIMIT - init.len() as u64;
    for map in &plan.later_maps {
        if remaining == 0 { return Err(StreamError::ChangedInit.into()); }
        let next = fetch::fetch_vec(ctx, &map.url, map.range, LIMIT.min(remaining)).await?;
        remaining = remaining.checked_sub(next.len() as u64).ok_or(StreamError::ChangedInit)?;
        if !hls::same_init(&init, &next) {
            return Err(StreamError::ChangedInit.into());
        }
    }
    Ok(())
}

async fn fetch_media(ctx: &fetch::ReqCtx, url: &str, verify: bool) -> Result<MediaPlan, ResolveFail> {
    let (text, final_url) = fetch::fetch_text(ctx, url).await?;
    let plan = media_of(hls::parse(&text, &final_url)?)?;
    if verify { verify_maps(ctx, &plan).await?; }
    Ok(plan)
}

fn track_of(role: TrackRole, plan: &MediaPlan) -> TrackPlan {
    let init = usize::from(plan.init.is_some());
    let gaps = plan.gaps.iter().map(|g| g + init).collect();
    TrackPlan { smooth: None, init_items: init, role, items: plan.items(), fmp4: plan.fmp4, last_optional: plan.last_optional, gaps }
}

/// A master may still advertise an unavailable quality. Only try other advertised
/// rows during discovery. A download always resolves the exact ID the user chose.
async fn probe_master(ctx: &fetch::ReqCtx, mut master: hls::Master, interactive: bool) -> Result<plan::StreamProbe, ResolveFail> {
    let mut first_error = None;
    for _ in 0..3 {
        let Some(best) = plan::best_hls_variant(&master) else { break };
        match fetch_media(ctx, &best.uri, interactive).await {
            Ok(media) => {
                if interactive {
                    master.audio.retain(|a| master.variants.iter().any(|v| v.audio_group.as_ref() == Some(&a.group)));
                }
                let probe = plan::probe_hls_master(&master, media.duration_sec, interactive);
                if probe.variants.is_empty() && probe.subtitle_tracks.is_empty() {
                    return Err(StreamError::Unsupported.into());
                }
                return Ok(probe);
            }
            Err(error @ ResolveFail::Fetch(fetch::FetchFail::Status(403 | 404 | 410, _))) if interactive => {
                first_error.get_or_insert(error);
                // Keep the parser's original indices, including gaps, for the next master read.
                // A fragment is never sent to the server. Preserve query strings, which can select a rendition.
                let unavailable = best.uri.split('#').next().unwrap_or_default().to_owned();
                master.variants.retain(|v| v.uri.split('#').next() != Some(unavailable.as_str()));
            }
            Err(error) => return Err(error),
        }
    }
    Err(first_error.unwrap_or(StreamError::Unsupported.into()))
}

/// Reads the link the user is about to save: kinds, qualities, audio tracks, estimates.
pub async fn probe(ctx: &fetch::ReqCtx, url: &str, interactive: bool) -> Result<plan::StreamProbe, (MediaStage, ResolveFail, bool)> {
    fn root(error: impl Into<ResolveFail>) -> (MediaStage, ResolveFail, bool) {
        (MediaStage::Root, error.into(), false)
    }

    let (text, final_url) = fetch::fetch_text(ctx, url).await.map_err(root)?;
    match detect(&text).map_err(root)? {
        Detected::Smooth => smooth::probe(&text, &final_url).map_err(root),
        Detected::Hls => match hls::parse(&text, &final_url).map_err(|e| (MediaStage::Root, e.into(), true))? {
            hls::Doc::Master(m) => probe_master(ctx, m, interactive).await.map_err(|e| (MediaStage::Quality, e, true)),
            hls::Doc::Media(p) => {
                if interactive { verify_maps(ctx, &p).await.map_err(root)?; }
                Ok(plan::probe_hls_media(&p, &final_url))
            }
        },
        Detected::Dash => {
            let d = dash::parse(&text, &final_url).map_err(root)?;
            let probe = plan::probe_dash(&d);
            if probe.variants.is_empty() && probe.subtitle_tracks.is_empty() {
                return Err(root(StreamError::Unsupported));
            }
            Ok(probe)
        }
    }
}

/// Reads the playlists again for the variant (and audio track) the download was added with.
pub async fn resolve(ctx: &fetch::ReqCtx, url: &str, spec: &StreamSpec) -> Result<Resolved, ResolveFail> {
    resolve_for_mode(ctx, url, spec, false).await
}

/// Reject known unsupported sound codecs only when separate tracks would be joined.
pub(crate) fn incompatible_join_audio(codecs: Option<&str>) -> bool {
    let Some(codecs) = codecs else { return false };
    let tokens: Vec<String> = codecs.split(',').map(|c| c.trim().to_ascii_lowercase()).collect();
    // HLS CODECS can describe several renditions in a group, so an AAC alternative makes the chosen one uncertain.
    if tokens.iter().any(|c| c == "aac" || c == "mp4a" || c.starts_with("mp4a.40.")) { return false; }
    tokens.iter().any(|c| {
        (plan::hls_audio_codec(c) && !c.starts_with("mp4a.")) ||
            matches!(c.split('.').nth(1), Some("69" | "6b")) && c.starts_with("mp4a.")
    })
}

pub async fn resolve_for_mode(ctx: &fetch::ReqCtx, url: &str, spec: &StreamSpec, audio_only: bool) -> Result<Resolved, ResolveFail> {
    let (text, final_url) = fetch::fetch_text(ctx, url).await?;
    let found = detect(&text)?;
    let want = match found {
        Detected::Hls => StreamKind::Hls,
        Detected::Dash => StreamKind::Dash,
        Detected::Smooth => StreamKind::Smooth,
    };
    if want != spec.kind {
        return Err(StreamError::Unsupported.into());
    }
    match found {
        Detected::Smooth => Ok(smooth::resolve(&text, &final_url, spec)?),
        Detected::Hls => match hls::parse(&text, &final_url)? {
            hls::Doc::Master(m) => {
                if spec.variant_id.starts_with("sub1") {
                    let c = captions::select(&m.subtitles, spec, audio_only)?;
                    let p = fetch_media(ctx, &c.uri, true).await?;
                    if p.init.is_some() || p.fmp4 { return Err(StreamError::Unsupported.into()); }
                    return Ok(captions::resolve(c, p.segments, p.duration_sec));
                }
                let sel = plan::select_hls(&m, spec)?;
                if !audio_only && sel.audio_uri.is_some() && incompatible_join_audio(sel.codecs.as_deref()) {
                    return Err(StreamError::Unsupported.into());
                }
                let video = fetch_media(ctx, &sel.video_uri, true);
                let (video, audio) = match &sel.audio_uri {
                    Some(uri) => {
                        // Keep speculative audio's sign-in challenge separate until video succeeds.
                        let mut audio_ctx = ctx.clone();
                        audio_ctx.asked_password = Default::default();
                        let (video, audio) = tokio::try_join!(video, async {
                            Ok(fetch_media(&audio_ctx, uri, true).await)
                        })?;
                        if matches!(&audio, Err(ResolveFail::Fetch(fetch::FetchFail::Status(401, _)))) {
                            ctx.asked_password.copy_from(&audio_ctx.asked_password);
                        }
                        (video, Some(audio?))
                    }
                    None => (video.await?, None),
                };
                let mut tracks = Vec::new();
                let mut est = plan::est_bytes(sel.bandwidth, video.duration_sec);
                match audio {
                    Some(audio) => {
                        tracks.push(track_of(TrackRole::Video, &video));
                        tracks.push(track_of(TrackRole::Audio, &audio));
                        // The variant's bandwidth already counts its audio group.
                        est = est.or_else(|| plan::est_bytes(sel.bandwidth, audio.duration_sec));
                    }
                    None => tracks.push(track_of(TrackRole::Main, &video)),
                }
                let no_video_dimensions = m.variants.iter().filter(|v| v.uri == sel.video_uri)
                    .all(|v| v.width.is_none() && v.height.is_none());
                if no_video_dimensions && sel.audio_uri.is_none()
                    && sel.codecs.as_deref().is_some_and(|cs| cs.split(',').all(plan::hls_audio_codec))
                {
                    tracks[0].role = TrackRole::SoundOnly;
                }
                let tagged = tagged_aac(sel.codecs.as_deref(), sel.audio_language.as_deref(),
                    sel.audio_uri.is_none() && no_video_dimensions);
                Ok(Resolved { tagged_aac_audio_only: tagged, tracks, audio_language: sel.audio_language, duration_sec: video.duration_sec, est_bytes: est, height: sel.height })
            }
            hls::Doc::Media(p) => {
                verify_maps(ctx, &p).await?;
                if !plan::matches_hls_media(&final_url, spec) {
                    return Err(StreamError::Unsupported.into());
                }
                Ok(Resolved {
                    tagged_aac_audio_only: false,
                    audio_language: None,
                    tracks: vec![track_of(TrackRole::Main, &p)],
                    duration_sec: p.duration_sec,
                    est_bytes: None,
                    height: None,
                })
            }
        },
        Detected::Dash => {
            let d = dash::parse(&text, &final_url)?;
            if spec.variant_id.starts_with("sub1") {
                let c = captions::select(&d.subtitles, spec, audio_only)?;
                return Ok(captions::resolve(c, c.dash_items(), d.duration_sec));
            }
            let (video, audio) = plan::select_dash(&d, spec)?;
            if !audio_only && audio.is_some_and(|a| a.webm || incompatible_join_audio(a.codecs.as_deref())) {
                return Err(StreamError::Unsupported.into());
            }
            let vp = video.plan()?;
            let mut tracks = Vec::new();
            let mut est = plan::est_bytes(video.bandwidth, d.duration_sec);
            match audio {
                Some(a) => {
                    let ap = a.plan()?;
                    tracks.push(track_of(TrackRole::Video, &vp));
                    tracks.push(track_of(TrackRole::Audio, &ap));
                    if let (Some(v), Some(x)) = (est, plan::est_bytes(a.bandwidth, d.duration_sec)) {
                        est = Some(v + x);
                    }
                }
                None if video.webm => tracks.push(track_of(TrackRole::WebM, &vp)),
                None if d.video.is_empty() => tracks.push(track_of(TrackRole::SoundOnly, &vp)),
                None => tracks.push(track_of(TrackRole::Main, &vp)),
            }
            // In an audio-only MPD the first selected representation is itself the sound track.
            let audio_language = audio.or(d.video.is_empty().then_some(video)).and_then(|a| a.lang.clone());
            let tagged = tagged_aac(video.codecs.as_deref(), audio_language.as_deref(),
                d.video.is_empty() && audio.is_none() && video.width.is_none() && video.height.is_none());
            Ok(Resolved { tagged_aac_audio_only: tagged, tracks, audio_language, duration_sec: d.duration_sec, est_bytes: est, height: video.height })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_position_that_counted_gaps_moves_to_the_same_place() {
        let items = (0..4).map(|i| Segment::plain(format!("https://a.test/{i}.ts"))).collect();
        // Six were listed, and the second and the fifth are marked as missing.
        let track = TrackPlan { smooth: None, init_items: 0, role: TrackRole::Main, items, fmp4: false, last_optional: false, gaps: vec![1, 4] };
        let moved = |done, total| {
            let mut saved = TrackSide { done, bytes: 9, total, last_len: Some(3) };
            track.leave_out_gaps(&mut saved);
            (saved.done, saved.total, saved.bytes, saved.last_len)
        };
        assert_eq!(moved(0, 6), (0, 4, 9, Some(3)));
        assert_eq!(moved(1, 6), (1, 4, 9, Some(3)));
        assert_eq!(moved(2, 6), (1, 4, 9, None));
        assert_eq!(moved(4, 6), (3, 4, 9, Some(3)));
        assert_eq!(moved(6, 6), (4, 4, 9, Some(3)));
        // Saved without them, or for another list.
        assert_eq!(moved(3, 4), (3, 4, 9, Some(3)));
        assert_eq!(moved(3, 5), (3, 5, 9, Some(3)));
    }

    #[test]
    fn unsupported_join_audio_is_detected_without_rejecting_unknown_or_aac() {
        for codec in ["opus", "ac-3", "ec-3", "flac", "vorbis", "mp3", "mp4a.69", "mp4a.6B"] {
            assert!(incompatible_join_audio(Some(codec)), "{codec}");
        }
        assert!(incompatible_join_audio(Some("avc1.640028,opus")));
        for codec in [None, Some(""), Some("mp4a.40.2"), Some("avc1.640028,mp4a.40.2"), Some("avc1,mp4a.40.2,ec-3")] {
            assert!(!incompatible_join_audio(codec), "{codec:?}");
        }
    }

    /// Exercise the same playlist reader the Android quality sheet calls, with no external server.
    async fn probe_ladder(statuses: &[u16], interactive: bool) -> (Result<plan::StreamProbe, ResolveFail>, Vec<String>) {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/master.m3u8", listener.local_addr().unwrap());
        let codes = statuses.to_vec();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let server = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut lines = BufReader::new(&mut socket).lines();
                let request = lines.next_line().await.unwrap().unwrap();
                while let Ok(Some(line)) = lines.next_line().await {
                    if line.is_empty() { break; }
                }
                let path = request.split_whitespace().nth(1).unwrap();
                tx.send(path.to_string()).unwrap();
                let (status, body) = if path == "/master.m3u8" {
                    let mut master = String::from("#EXTM3U\n");
                    for i in 0..codes.len() {
                        let bandwidth = (codes.len() - i) * 100000;
                        master.push_str(&format!("#EXT-X-STREAM-INF:BANDWIDTH={bandwidth}\n{i}\n"));
                        if i == 0 {
                            master.push_str("#EXT-X-STREAM-INF:BANDWIDTH=1\n0#alias\n");
                        }
                    }
                    (200, master)
                } else {
                    let index = path[1..].parse::<usize>().unwrap();
                    (codes[index], "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST\n".into())
                };
                let response = format!("HTTP/1.1 {status} Fixture\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        let ctx = fetch::ReqCtx {
            client: crate::http_dl::client::Client::new(), asked_password: Default::default(), origin_host: "127.0.0.1".into(), origin_https: false, origin_port: None,
            user_agent: None, referer: None, origin: None, cookie: None, auth: None, host_cookies: Vec::new(),
        };
        let result = probe(&ctx, &url, interactive).await.map_err(|(_, failure, _)| failure);
        server.abort();
        let mut requests = Vec::new();
        while let Ok(path) = rx.try_recv() { requests.push(path); }
        (result, requests)
    }

    #[tokio::test]
    async fn dash_reordered_manifest_fetches_selected_bytes() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/master.mpd", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let mut reads = 0;
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut lines = BufReader::new(&mut socket).lines();
                let request = lines.next_line().await.unwrap().unwrap();
                while let Ok(Some(line)) = lines.next_line().await {
                    if line.is_empty() { break; }
                }
                let body = match request.split_whitespace().nth(1).unwrap() {
                    "/master.mpd" => {
                        reads += 1;
                        let a = r#"<Representation id="a" height="720" bandwidth="800"><BaseURL>a.mp4</BaseURL></Representation>"#;
                        let b = r#"<Representation id="b" height="720" bandwidth="800"><BaseURL>b.mp4</BaseURL></Representation>"#;
                        let rows = if reads == 1 { [a, b] } else { [b, a] };
                        format!(r#"<MPD mediaPresentationDuration="PT4S"><Period><AdaptationSet mimeType="video/mp4">{}</AdaptationSet></Period></MPD>"#, rows.concat())
                    }
                    "/a.mp4" => String::from("selected"),
                    "/b.mp4" => String::from("other"),
                    _ => panic!("unexpected request {request}"),
                };
                let response = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        let ctx = fetch::ReqCtx {
            client: crate::http_dl::client::Client::new(), asked_password: Default::default(), origin_host: "127.0.0.1".into(), origin_https: false, origin_port: None,
            user_agent: None, referer: None, origin: None, cookie: None, auth: None, host_cookies: Vec::new(),
        };
        let choices = probe(&ctx, &url, true).await.unwrap();
        let spec = StreamSpec { kind: StreamKind::Dash, variant_id: choices.variants[0].id.clone(), audio_id: None };
        let resolved = resolve(&ctx, &url, &spec).await.unwrap();
        let item = &resolved.tracks[0].items[0];
        let bytes = fetch::fetch_vec(&ctx, &item.url, item.range, 1024).await.unwrap();
        server.abort();
        assert_eq!(bytes, b"selected");
    }

    async fn resolve_overlapping_playlists(video_status: u16, audio_status: u16) -> (Result<Resolved, ResolveFail>, bool) {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        use tokio::sync::Barrier;

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/master.m3u8", listener.local_addr().unwrap());
        let master = "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME=\"English\",URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100000,AUDIO=\"audio\"\nvideo.m3u8\n";
        let hls::Doc::Master(doc) = hls::parse(master, &url).unwrap() else { panic!("not a master playlist") };
        let choices = plan::probe_hls_master(&doc, 4.0, true);
        let spec = StreamSpec {
            kind: StreamKind::Hls,
            variant_id: choices.variants[0].id.clone(),
            audio_id: Some(choices.audio_tracks[0].id.clone()),
        };
        let requested = std::sync::Arc::new(Barrier::new(2));
        let server = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let requested = requested.clone();
                tokio::spawn(async move {
                    let mut lines = BufReader::new(&mut socket).lines();
                    let request = lines.next_line().await.unwrap().unwrap();
                    while let Ok(Some(line)) = lines.next_line().await {
                        if line.is_empty() { break; }
                    }
                    let path = request.split_whitespace().nth(1).unwrap();
                    let (status, body, auth) = match path {
                        "/master.m3u8" => (200, master, ""),
                        "/video.m3u8" | "/audio.m3u8" => {
                            // Neither playlist replies until both requests have started.
                            requested.wait().await;
                            let (status, auth) = if path == "/video.m3u8" {
                                if audio_status == 401 {
                                    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                                }
                                (video_status, "")
                            } else {
                                (audio_status, "WWW-Authenticate: Basic\r\n")
                            };
                            (status, "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nsegment.ts\n#EXT-X-ENDLIST\n", auth)
                        }
                        _ => panic!("unexpected request {request}"),
                    };
                    let response = format!("HTTP/1.1 {status} Fixture\r\nContent-Length: {}\r\n{auth}Connection: close\r\n\r\n{body}", body.len());
                    socket.write_all(response.as_bytes()).await.unwrap();
                });
            }
        });
        let ctx = fetch::ReqCtx {
            client: crate::http_dl::client::Client::new(), asked_password: Default::default(), origin_host: "127.0.0.1".into(), origin_https: false, origin_port: None,
            user_agent: None, referer: None, origin: None, cookie: None, auth: None, host_cookies: Vec::new(),
        };
        let result = tokio::time::timeout(std::time::Duration::from_secs(5), resolve(&ctx, &url, &spec))
            .await.expect("the media playlists must overlap");
        server.abort();
        (result, ctx.asked_password.get())
    }

    #[tokio::test]
    async fn resolves_selected_hls_playlists_concurrently() {
        let (result, _) = resolve_overlapping_playlists(200, 200).await;
        let result = result.unwrap();
        assert_eq!(result.tracks.len(), 2);
        assert_eq!(result.tracks[0].role, TrackRole::Video);
        assert_eq!(result.tracks[1].role, TrackRole::Audio);
        assert_eq!(result.total_items(), 2);
    }

    #[tokio::test]
    async fn overlapping_hls_playlists_keep_video_failure_and_auth_priority() {
        for (video, audio, status, password) in [(401, 401, 401, false), (410, 401, 410, false), (200, 401, 401, true)] {
            let (result, asked_password) = resolve_overlapping_playlists(video, audio).await;
            assert!(matches!(result, Err(ResolveFail::Fetch(fetch::FetchFail::Status(s, _))) if s == status));
            assert_eq!(asked_password, password);
        }
    }

    #[tokio::test]
    async fn quality_ladder_preserves_accessible_variant_ids() {
        for status in [403, 404, 410] {
            let (result, requests) = probe_ladder(&[status, 200], true).await;
            let probe = result.unwrap();
            assert_eq!(requests, ["/master.m3u8", "/0", "/1"]);
            assert_eq!(probe.variants.len(), 1);
            assert!(probe.variants[0].id.starts_with("hv1"));
            assert_eq!(probe.variants[0].bandwidth, 100000);
            assert_eq!(probe.duration_sec, 4.0);
        }
    }

    #[tokio::test]
    async fn quality_ladder_stops_on_auth_rate_limit_or_three_failures() {
        for status in [401, 429, 500] {
            let (result, requests) = probe_ladder(&[status, 200], true).await;
            assert!(matches!(result, Err(ResolveFail::Fetch(fetch::FetchFail::Status(s, _))) if s == status));
            assert_eq!(requests, ["/master.m3u8", "/0"]);
        }
        let (result, requests) = probe_ladder(&[403, 404, 410, 200], true).await;
        assert!(matches!(result, Err(ResolveFail::Fetch(fetch::FetchFail::Status(403, _)))));
        assert_eq!(requests, ["/master.m3u8", "/0", "/1", "/2"]);
    }

    #[tokio::test]
    async fn quality_ladder_does_not_replace_terminal_errors_or_probe_healthy_siblings() {
        let (result, requests) = probe_ladder(&[200, 403], true).await;
        assert_eq!(result.unwrap().variants.len(), 3);
        assert_eq!(requests, ["/master.m3u8", "/0"]);
        let (result, requests) = probe_ladder(&[404, 429, 200], true).await;
        assert!(matches!(result, Err(ResolveFail::Fetch(fetch::FetchFail::Status(429, _)))));
        assert_eq!(requests, ["/master.m3u8", "/0", "/1"]);
    }

    #[tokio::test]
    async fn quality_ladder_requires_interactive_opt_in() {
        let (result, requests) = probe_ladder(&[403, 200], false).await;
        assert!(matches!(result, Err(ResolveFail::Fetch(fetch::FetchFail::Status(403, _)))));
        assert_eq!(requests, ["/master.m3u8", "/0"]);
    }

    #[test]
    fn an_old_stream_record_with_no_chunk_count_reads_six() {
        let r: StreamRec = serde_json::from_str(r#"{"kind":"hls","variant_id":"v1","audio_id":null}"#).unwrap();
        assert_eq!(r.chunks, 6);
    }

    #[test]
    fn in_flight_segments_stay_under_the_count_and_the_byte_cap() {
        let small = UNKNOWN_SEGMENT_BYTES;
        for chunks in [1u32, 3, 6, 9, 12] {
            let mut w: Vec<u64> = Vec::new();
            while may_start(w.iter().copied(), small, chunks, in_flight_bytes_cap(chunks)) {
                w.push(small);
            }
            assert_eq!(w.len(), chunks as usize, "small segments fill the count of {chunks}");
            // Huge segments: the byte cap stops them before the count, but one always runs.
            let mut w: Vec<u64> = Vec::new();
            while may_start(w.iter().copied(), MAX_SEGMENT_BYTES, chunks, in_flight_bytes_cap(chunks)) {
                w.push(MAX_SEGMENT_BYTES);
            }
            assert_eq!(w.len() as u64, (in_flight_bytes_cap(chunks) / MAX_SEGMENT_BYTES).clamp(1, u64::from(chunks)));
            assert!(w.len() == 1 || w.iter().sum::<u64>() <= in_flight_bytes_cap(chunks));
        }
        assert_eq!(in_flight_bytes_cap(6), 96 * 1024 * 1024, "the default keeps today's 96 MiB");
        assert_eq!(in_flight_bytes_cap(12), MAX_IN_FLIGHT_BYTES);
        assert_eq!(in_flight_bytes_cap(99), MAX_IN_FLIGHT_BYTES, "a count past 12 is pulled to 12");
        assert_eq!(in_flight_bytes_cap(0), IN_FLIGHT_BYTES_PER_CHUNK, "0 is pulled to 1");
        assert!(may_start([], MAX_SEGMENT_BYTES, 1, 0), "the first always may");
        // Segments that arrived free their requests, up to four per chunk and never past the byte cap.
        let kib = 1024;
        let cap = in_flight_bytes_cap(6);
        assert!(may_open_next([small], [kib; 22], small, 6, cap, true));
        assert!(!may_open_next([small], [kib; 23], small, 6, cap, true), "24 asked for and not written");
        assert!(!may_open_next([small; 6], [], kib, 6, cap, true), "six requests are open");
        assert!(!may_open_next([small], [cap - small], small, 6, cap, true), "no room left in memory");
        assert!(!may_open_next([small], [kib; 5], kib, 6, cap, false), "with a speed limit an arrived one still counts");
        // An announced range is the weight; an unannounced one follows the biggest seen.
        assert_eq!(segment_weight(Some((0, 1000)), 0), 1000);
        assert_eq!(segment_weight(None, 0), UNKNOWN_SEGMENT_BYTES);
        assert_eq!(segment_weight(None, 30 * 1024 * 1024), 30 * 1024 * 1024);
        assert_eq!(segment_weight(None, u64::MAX), MAX_SEGMENT_BYTES);
    }

    #[test]
    fn budget_matches_the_per_predecessor_rule_with_gaps_and_resized_requests() {
        for mask in 0u32..32 {
            for seq in 0..=10 {
                let b = ByteBudget::new(32);
                for i in 0..5 {
                    if mask & (1 << i) != 0 {
                        b.open(i * 2, Some(4 + i as u64));
                        assert!(b.try_take(i * 2, 2 + i as u64));
                    }
                }
                for bytes in [1, 10, 17, 31, 33, 3] {
                    let expected = {
                        let all = b.memory.inner.lock();
                        all.streams.get(&b.id).is_none_or(|segs| {
                            let other = |start| segs.range(start..).filter(|(i, _)| **i != seq)
                                .map(|(_, s)| s.held).sum::<u64>();
                            segs.range(..seq).next().is_none() || (other(0) + bytes <= 32 &&
                                segs.range(..seq).all(|(k, s)| s.needs() + other(k + 1) + bytes <= 32))
                        })
                    };
                    assert_eq!(b.try_take(seq, bytes), expected, "mask={mask}, seq={seq}, bytes={bytes}");
                }
            }
        }
    }

    #[test]
    fn a_segment_that_waits_for_room_is_known_until_it_gets_some() {
        let b = ByteBudget::new(MAX_SEGMENT_BYTES);
        b.open(0, None);
        b.open(1, None);
        assert!(!b.waits(1), "not answered yet");
        assert!(!b.try_take(1, MAX_SEGMENT_BYTES) && b.waits(1));
        assert!(b.try_take(0, MAX_SEGMENT_BYTES) && !b.waits(0));
        b.release(0);
        assert!(b.try_take(1, MAX_SEGMENT_BYTES) && !b.waits(1));
    }

    const MIB: u64 = 1024 * 1024;

    // The first two segments are refused after the ones behind them were answered. They keep their place, so the third
    // is not taken for the one next to write and read without room.
    #[test]
    fn a_refused_segment_keeps_its_place_until_it_is_written() {
        let b = ByteBudget::new(16 * MIB);
        for seq in 0..4 {
            b.open(seq, Some(8 * MIB));
        }
        b.ask_again(0);
        assert!(b.try_take(2, 8 * MIB), "one beside the first");
        b.ask_again(1);
        assert!(!b.try_take(3, 8 * MIB), "the first two were forgotten");
        assert!(!b.try_take(1, 8 * MIB), "the second is not next to write");
        b.open(0, None);
        assert!(b.try_take(0, 8 * MIB), "the first always may");
        assert_eq!(b.held(), 16 * MIB);
        b.release(0);
        // A body that broke gives its bytes back, and what is known of its size stays.
        assert!(b.try_take(1, 8 * MIB));
        b.progress(1).unwrap().store(5, Ordering::Relaxed);
        assert_eq!(b.got(1), 5);
        b.ask_again(1);
        assert_eq!((b.held(), b.got(1)), (8 * MIB, 0));
        assert!(!b.try_take(3, 8 * MIB));
    }

    #[test]
    fn stale_progress_does_not_count_for_a_retry_or_reopened_segment() {
        let budget = ByteBudget::new(16 * MIB);
        budget.open(0, None);
        let first = budget.progress(0).unwrap();
        first.store(7, Ordering::Relaxed);
        assert_eq!(budget.got(0), 7);

        budget.ask_again(0);
        first.store(20, Ordering::Relaxed);
        assert_eq!(budget.got(0), 0);
        budget.open(0, None);
        let retry = budget.progress(0).unwrap();
        retry.store(3, Ordering::Relaxed);
        first.store(40, Ordering::Relaxed);
        assert_eq!(budget.got(0), 3);

        budget.release(0);
        budget.open(0, None);
        retry.store(50, Ordering::Relaxed);
        assert_eq!(budget.got(0), 0);
    }

    // Three streams on a phone that is low on memory: with a memory for each they held three times 96 MiB.
    #[test]
    fn all_streams_together_stay_within_one_memory() {
        let memory = SegmentMemory::new(LOW_MEMORY_IN_FLIGHT_BYTES);
        let streams: Vec<ByteBudget> = (0..3).map(|_| memory.budget(in_flight_bytes_cap(6))).collect();
        for b in &streams {
            for seq in 0..12 {
                b.open(seq, Some(8 * MIB));
            }
        }
        for b in &streams {
            for seq in (0..12).rev() {
                b.try_take(seq, 8 * MIB);
            }
            assert_eq!(b.held(), 32 * MIB, "an equal share");
        }
        assert_eq!(memory.held(), LOW_MEMORY_IN_FLIGHT_BYTES);
        // Nothing asked for yet, nothing to share.
        let _idle = memory.budget(in_flight_bytes_cap(6));
        assert_eq!(streams[0].cap(), 32 * MIB);
    }

    // One stream has filled the memory when a second begins. The second goes on with its next segment at once, and gets
    // its share as the first one writes.
    #[test]
    fn a_stream_that_begins_when_the_memory_is_full_does_not_wait() {
        let memory = SegmentMemory::new(64 * MIB);
        let (a, b) = (memory.budget(u64::MAX), memory.budget(u64::MAX));
        for seq in 0..9 {
            a.open(seq, Some(8 * MIB));
        }
        for seq in (0..9).rev() {
            a.try_take(seq, 8 * MIB);
        }
        assert_eq!(a.held(), 64 * MIB, "alone it gets all of it");
        b.open(0, Some(8 * MIB));
        b.open(1, Some(8 * MIB));
        assert!(b.try_take(0, 8 * MIB), "the next to write waits for another stream");
        assert!(!b.try_take(1, 8 * MIB) && b.waits(1));
        assert_eq!(memory.held(), 72 * MIB, "one segment past the limit");
        a.release(0);
        assert!(!b.try_take(1, 8 * MIB), "the first stream still holds the whole");
        for seq in 1..3 {
            assert!(a.try_take(seq, 8 * MIB));
            a.release(seq);
        }
        assert!(b.try_take(1, 8 * MIB), "a place is free");
        assert_eq!((a.cap(), memory.held()), (32 * MIB, 64 * MIB));
    }

    // A pause, an end or a new run drops the budget: what it held is free, and a segment of another stream that waits
    // hears about it.
    #[tokio::test]
    async fn the_end_of_one_stream_wakes_the_segments_of_another() {
        let memory = SegmentMemory::new(32 * MIB);
        let (a, b) = (memory.budget(u64::MAX), Arc::new(memory.budget(u64::MAX)));
        a.open(0, Some(32 * MIB));
        assert!(a.try_take(0, 32 * MIB));
        b.open(0, Some(8 * MIB));
        b.open(1, Some(8 * MIB));
        assert!(b.try_take(0, 8 * MIB));
        let waiter = b.clone();
        let waiting = tokio::spawn(async move { waiter.take(1, 8 * MIB).await });
        while !b.waits(1) {
            tokio::task::yield_now().await;
        }
        drop(a);
        tokio::time::timeout(std::time::Duration::from_secs(5), waiting).await.expect("nobody woke it").unwrap();
        assert_eq!(memory.held(), 16 * MIB);
    }

    // A body without a stated size takes the guess, then more as it comes. One further back waits for that too.
    #[test]
    fn a_body_that_turns_out_bigger_takes_more_or_waits_with_what_it_has() {
        let b = ByteBudget::new(24 * MIB);
        for seq in 0..3 {
            b.open(seq, None);
        }
        assert!(b.try_take(1, UNKNOWN_SEGMENT_BYTES) && b.try_take(2, UNKNOWN_SEGMENT_BYTES));
        assert!(!b.try_take(1, 9 * MIB) && b.waits(1), "it leaves no room for the first");
        assert_eq!(b.held(), 16 * MIB, "it lost what it had");
        // The one next to write never waits, whatever it turns out to be.
        assert!(b.try_take(0, UNKNOWN_SEGMENT_BYTES) && b.try_take(0, 30 * MIB));
        b.release(0);
        assert!(b.try_take(1, 9 * MIB) && !b.waits(1));
    }

    // Twelve segments with no byte range, each as big as a segment may be: the estimates would let all twelve start
    // (8 MiB each), but the bytes they hold never pass the 192 MiB cap, and they all finish in order.
    #[tokio::test]
    async fn twelve_unknown_size_segments_never_pass_the_cap() {
        let cap = in_flight_bytes_cap(12);
        assert_eq!(cap, MAX_IN_FLIGHT_BYTES);
        let mut w: Vec<u64> = Vec::new();
        while may_start(w.iter().copied(), segment_weight(None, 0), 12, cap) {
            w.push(segment_weight(None, 0));
        }
        assert_eq!(w.len(), 12, "the estimates alone open all twelve");

        let b = std::sync::Arc::new(ByteBudget::new(cap));
        for seq in 0..12 {
            b.open(seq, None);
        }
        // Every later segment asks first, the front last: the front must still get through.
        let mut tasks = Vec::new();
        for seq in (0..12).rev() {
            let mine = b.clone();
            tasks.push((seq, tokio::spawn(async move { mine.take(seq, MAX_SEGMENT_BYTES).await })));
            tokio::task::yield_now().await;
            assert!(b.held() <= cap, "{} held after segment {seq} asked", b.held());
        }
        let mut written = 0;
        while written < 12 {
            for _ in 0..20 {
                tokio::task::yield_now().await;
            }
            assert!(b.held() <= cap, "{} held", b.held());
            let front = tasks.iter().position(|(s, _)| *s == written).unwrap();
            let (_, t) = tasks.remove(front);
            tokio::time::timeout(std::time::Duration::from_secs(5), t).await.expect("the front never waits").unwrap();
            b.release(written);
            written += 1;
        }
        assert_eq!(b.held(), 0);
    }

    // At the default of six, segments of a usual size all read at once: the real-byte budget costs nothing there.
    #[test]
    fn six_usual_segments_all_read_at_once() {
        let b = ByteBudget::new(in_flight_bytes_cap(DEFAULT_IN_FLIGHT as u32));
        for seq in 0..6 {
            b.open(seq, None);
        }
        for seq in (0..6).rev() {
            assert!(b.try_take(seq, 8 * 1024 * 1024), "segment {seq}");
        }
        assert_eq!(b.held(), 48 * 1024 * 1024);
        // With sizes the replies do not state, the cap holds: the front plus one more at 48 MiB each.
        let b = ByteBudget::new(in_flight_bytes_cap(DEFAULT_IN_FLIGHT as u32));
        for seq in 0..6 {
            b.open(seq, None);
        }
        let took: Vec<bool> = (0..6).map(|seq| b.try_take(seq, MAX_SEGMENT_BYTES)).collect();
        assert_eq!(took, vec![true, true, false, false, false, false]);
        assert!(b.held() <= in_flight_bytes_cap(DEFAULT_IN_FLIGHT as u32));
    }

    #[test]
    fn detects_manifest_roots_only() {
        assert_eq!(detect("<!-- header --><SmoothStreamingMedia Version='2'>"), Ok(Detected::Smooth));
        assert_eq!(detect("<html><SmoothStreamingMedia></SmoothStreamingMedia></html>"), Err(StreamError::Unsupported));
        assert_eq!(detect("<MPData>"), Err(StreamError::Unsupported));
        assert_eq!(detect("#EXTM3U\n#EXTINF:1,\na.ts"), Ok(Detected::Hls));
        assert_eq!(detect("\u{feff}#EXTM3U\n"), Ok(Detected::Hls));
        assert_eq!(detect("<?xml version=\"1.0\"?>\n<MPD type=\"static\"></MPD>"), Ok(Detected::Dash));
        assert_eq!(detect("<html></html>"), Err(StreamError::Unsupported));
        assert_eq!(detect("hello"), Err(StreamError::Unsupported));
    }

    #[test]
    fn resolves_relative_links() {
        assert_eq!(resolve_url("https://a.test/x/y.m3u8", "z.ts").as_deref(), Some("https://a.test/x/z.ts"));
        assert_eq!(resolve_url("https://a.test/x/y.m3u8", "/z.ts").as_deref(), Some("https://a.test/z.ts"));
        assert_eq!(resolve_url("https://a.test/x/y.m3u8", "https://b.test/q.ts").as_deref(), Some("https://b.test/q.ts"));
        assert_eq!(resolve_url("https://a.test/x/y.m3u8", "../k.key").as_deref(), Some("https://a.test/k.key"));
        assert!(resolve_url("not a url", "z").is_none());
    }

    #[test]
    fn http_check() {
        assert!(is_http("https://a.test/k"));
        assert!(is_http("HTTP://a.test/k"));
        assert!(!is_http("skd://key"));
        assert!(!is_http("data:text/plain;base64,AAAA"));
    }

    #[test]
    fn stream_errors_carry_the_contract_copy() {
        assert_eq!(StreamError::Protected.code(), ErrorCode::StreamProtected);
        assert_eq!(StreamError::Live.message(), "This is a live stream. Maglev can only save videos that have an end.");
        assert_eq!(StreamError::Unsupported.message(), "Maglev can't save this kind of stream yet.");
    }

    #[test]
    fn extension_follows_the_tracks() {
        let seg = Segment::plain("https://a.test/a".into());
        let t = |role, fmp4| TrackPlan { smooth: None, init_items: 0, role, items: vec![seg.clone()], fmp4, last_optional: false, gaps: vec![] };
        let one_ts = Resolved { tagged_aac_audio_only: false, audio_language: None, tracks: vec![t(TrackRole::Main, false)], duration_sec: 1.0, est_bytes: None, height: None };
        assert_eq!(one_ts.extension(), "ts");
        let webm = Resolved { tracks: vec![t(TrackRole::WebM, true)], ..one_ts.clone() };
        assert_eq!(webm.extension(), "webm");
        assert!(!webm.remuxable_ts(StreamKind::Dash));
        assert!(!one_ts.mux_needed());
        let one_mp4 = Resolved { tracks: vec![t(TrackRole::Main, true)], ..one_ts.clone() };
        assert_eq!(one_mp4.extension(), "mp4");
        let two = Resolved { tracks: vec![t(TrackRole::Video, false), t(TrackRole::Audio, false)], ..one_ts.clone() };
        assert_eq!(two.extension(), "mp4");
        assert!(two.mux_needed());
        assert_eq!(two.total_items(), 2);
    }

    #[test]
    fn tagged_aac_requires_one_explicit_audio_codec_and_language() {
        assert!(tagged_aac(Some("mp4a.40.2"), Some("es"), true));
        assert!(!tagged_aac(None, Some("es"), true));
        assert!(!tagged_aac(Some("mp4a.40.2"), None, true));
        assert!(!tagged_aac(Some("mp4a.40.2"), Some(" "), true));
        for invalid in ["und", "UND-US", "zxx", "mul", "mis", "e", "123", "english", "en-", "en--US", "en__US", "en-a", "en-123456789", " en"] {
            assert!(!tagged_aac(Some("mp4a.40.2"), Some(invalid), true), "{invalid}");
        }
        assert!(!tagged_aac(Some("mp4a.40.2"), Some(&format!("en-{}", "abc-".repeat(64))), true));
        assert!(tagged_aac(Some("mp4a.40.2"), Some("fr-CA"), true));
        assert!(tagged_aac(Some("mp4a.40.2"), Some("zh_Hant_TW"), true));
        assert!(!tagged_aac(Some("mp4a.40.2,avc1.4d401e"), Some("es"), true));
        assert!(!tagged_aac(Some("opus"), Some("es"), true));
        assert!(!tagged_aac(Some("mp4a.40.2"), Some("es"), false));
    }

    #[test]
    fn only_a_single_ts_track_of_an_hls_stream_is_rewrapped() {
        let main = Resolved {
            tagged_aac_audio_only: false,
            audio_language: None,
            tracks: vec![TrackPlan { smooth: None, init_items: 0, role: TrackRole::Main, items: vec![Segment::plain("https://a.test/a.ts".into())], fmp4: false, last_optional: false, gaps: vec![] }],
            duration_sec: 1.0,
            est_bytes: None,
            height: None,
        };
        assert!(main.remuxable_ts(StreamKind::Hls));
        // The download itself is unchanged: one `<name>.part`, no join of separate parts.
        assert!(!main.mux_needed());
        assert_eq!(plan::part_file_name("Film.mp4", main.tracks[0].role), "Film.mp4.part");
        assert!(!main.remuxable_ts(StreamKind::Dash));
        assert!(!main.remuxable_ts(StreamKind::Parts));
        let mut fmp4 = main.clone();
        fmp4.tracks[0].fmp4 = true;
        assert!(!fmp4.remuxable_ts(StreamKind::Hls));
        let mut separate = main;
        separate.tracks[0].role = TrackRole::Video;
        separate.tracks.push(TrackPlan { smooth: None, init_items: 0, role: TrackRole::Audio, items: vec![], fmp4: false, last_optional: false, gaps: vec![] });
        assert!(!separate.remuxable_ts(StreamKind::Hls));
    }

    #[test]
    fn an_audio_save_keeps_only_the_sound_as_the_one_part_file() {
        let seg = Segment::plain("https://a.test/a".into());
        let t = |role, fmp4| TrackPlan { smooth: None, init_items: 0, role, items: vec![seg.clone(), seg.clone()], fmp4, last_optional: false, gaps: vec![] };
        let split = Resolved {
            tagged_aac_audio_only: false,
            audio_language: Some("fr".into()),
            tracks: vec![t(TrackRole::Video, true), t(TrackRole::Audio, true)],
            duration_sec: 9.0,
            est_bytes: Some(1000),
            height: Some(720),
        };
        let a = split.audio_only();
        assert_eq!(a.audio_language.as_deref(), Some("fr"));
        assert_eq!(a.tracks.len(), 1);
        assert_eq!(a.tracks[0].role, TrackRole::Main);
        assert!(!a.mux_needed());
        assert_eq!((a.height, a.est_bytes), (None, None));
        // One track stays whole (muxed sound, or an audio-only playlist), minus the picture height.
        let one = Resolved { tagged_aac_audio_only: false, audio_language: None, tracks: vec![t(TrackRole::Main, false)], duration_sec: 9.0, est_bytes: Some(500), height: Some(480) };
        let b = one.audio_only();
        assert_eq!((b.tracks.len(), b.est_bytes, b.height), (1, Some(500), None));
        // Two tracks with no sound track are left alone: Kotlin then reports a video with no sound.
        let silent = Resolved { tagged_aac_audio_only: false, audio_language: None, tracks: vec![t(TrackRole::Video, true), t(TrackRole::Video, true)], duration_sec: 1.0, est_bytes: None, height: None };
        assert_eq!(silent.audio_only().tracks.len(), 2);
    }

    #[test]
    fn parts_options_parse_with_or_without_sizes() {
        let p: PartsSpec = serde_json::from_str(
            r#"{"video":{"url":"https://v.test/v","size":20000000},"audio":{"url":"https://a.test/a","headers":{"X":"y"}}}"#,
        )
        .unwrap();
        assert_eq!(p.video.size, Some(20_000_000));
        assert_eq!(p.audio.size, None);
        assert!(serde_json::from_str::<PartsSpec>(r#"{"video":{"url":"https://v.test/v"}}"#).is_err());
        assert_eq!(serde_json::from_str::<StreamKind>("\"parts\"").unwrap(), StreamKind::Parts);
    }

    #[test]
    fn parts_become_ranged_chunks_or_one_whole_file() {
        let p = PartsSpec {
            video: PartLink { url: "https://v.test/v".into(), size: Some(PART_CHUNK * 2 + 5) },
            audio: PartLink { url: "https://a.test/a".into(), size: None },
        };
        let r = parts_resolved("https://v.test/v", &p);
        assert!(r.mux_needed());
        assert_eq!(r.extension(), "mp4");
        assert_eq!(r.tracks[0].role, TrackRole::Video);
        assert_eq!(r.tracks[1].role, TrackRole::Audio);
        let ranges: Vec<_> = r.tracks[0].items.iter().map(|s| s.range).collect();
        assert_eq!(ranges, vec![Some((0, PART_CHUNK)), Some((PART_CHUNK, PART_CHUNK)), Some((PART_CHUNK * 2, 5))]);
        assert_eq!(r.tracks[1].items.len(), 1);
        assert!(r.tracks[1].items[0].whole_file);
        assert_eq!(r.tracks[1].items[0].url, "https://a.test/a");
        assert_eq!(r.est_bytes, None);
        let both = PartsSpec { audio: PartLink { url: "https://a.test/a".into(), size: Some(100) }, ..p };
        assert_eq!(parts_resolved("https://v.test/v", &both).est_bytes, Some(PART_CHUNK * 2 + 105));
    }
}
