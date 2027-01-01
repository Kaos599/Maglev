//! One link download over several connections.
//!
//! A child of `driver`, so it can use the manager's private state. The split is only used when the probe proved the
//! server can do it (`Accept-Ranges: bytes`, a 206 for `Range: bytes=0-0`), the size is at least 8 MiB and there is
//! a strong ETag.
//!
//! - The part file is pre-allocated and every segment writes at its own offsets (`pwrite`), so there is no
//!   re-assembly. The sidecar holds one `{start, end, pos}` per segment and is periodically checkpointed after progress.
//! - One task per segment, all inside the download's one transfer task (a `JoinSet`): pausing or removing the
//!   download aborts the transfer task, which drops the set and so stops every segment.
//! - The per-download speed limit is paced against the bytes of ALL segments together. The global limit is the
//!   session limiter, which every chunk passes through, so it is shared by nature.
//! - One coordinator loop (the transfer task itself) reports the sum of the segments, runs the stall rule on the sum,
//!   flushes the sidecar and decides what a segment's end means.
//! - A 429 or 503 on a segment is a refusal: servers such as proof.ovh.net allow a few connections
//!   per address and refuse the rest, then hold new connections for minutes. The refused segment waits, the parts
//!   that were accepted keep going, the connection cap drops to what the server accepted, and each finished part
//!   hands its slot to the next eligible segment. An explicit delay holds the refused range out of the ready queue,
//!   even when a slot opens. Extra connections also wait, then come back one at a time, with a longer wait after
//!   every refusal (`Room`). Only when the server refuses the download itself (no other Wi-Fi connection is open, and
//!   none brought bytes since the refused request was sent) does no Wi-Fi request start before its `Retry-After` is
//!   over; then the download goes on one segment at a time. Nothing already written is thrown away. The learned
//!   connection cap ends with the run. An explicit delay survives a pause of the same source in this process.
//! - A web page (or text, JSON, a 200 with no type) instead of a segment's bytes means the link now leads to a page:
//!   every part stops, the layout is kept as it is and the download waits for a new link, which splits on from there.
//! - A check that a person is there, whatever status it has (a site that sends one with a 503 is not busy, and asking
//!   again would never end it), and a 401, 403, 404 or 410 are either about one connection more or about the download. One
//!   small request, alone, tells. When that gets no byte either, the download stops and every part keeps its bytes. When it
//!   is served, the parts go on from where they stopped, one connection at a time. Model:
//!   specs/link-downloads/RefusedPart.tla.
//! - A link can lead to a fresh address with every request, and each can be good for one or two requests only. Bytes from a new
//!   address are compared with those on disk before they join, and such an address has no request left for that. So after two
//!   refused comparisons every part stops, and one connection goes on in the order of the file. Each request also covers the
//!   saved bytes next to the gap (`Edges`): its own answer proves that it is the same file. Model:
//!   specs/adaptive-connections/ShortAddress.tla.
//! - Anything else unexpected on a segment (200, 416, a Content-Range that does not match, a changed
//!   validator), or a refusal of parts by a server that does serve one connection while no byte is saved behind the
//!   first gap, sets `split_off` for good and the download goes on over ONE connection from the contiguous prefix.
//!   The single connection then does the judging it always did (200 on resume starts over, a changed file is
//!   `FILE_CHANGED`, 429/503 are retried with `Retry-After`). 408/500/502/504 and broken connections are retried on
//!   the segment itself.
//! - When no segment waits and a connection is free, it takes over the tail of the slowest one (`Takeover`), so the
//!   slowest connection does not decide alone when the file is there. The tail is asked for first and changes hands
//!   only once the server has answered with exactly that range; until then, and with any other answer, the slow
//!   connection keeps all it had. Should the taker's connection break later and the server not give the range again,
//!   whatever it sends instead, the tail waits until the other parts are done (`aside` in `run_parts`): the download
//!   needed no such request before the takeover, so it must not lose its split or stop over one. Model:
//!   specs/boost-mode/PartTakeover.tla.
//! - Boost: when the download may use mobile data, a short queue is expanded if file size allows and
//!   Wi-Fi keeps exactly its own connections; mobile data gets extra slots of its own. A mobile part is never retried
//!   in place: when it breaks, it goes back to the queue from its written position. When mobile data answers a part
//!   in a way Wi-Fi's answer would call a fallback, the download stops using mobile data for good (`boost_off`) instead
//!   of leaving the split, and a part goes back to the queue only after the mobile task that had it has ended, so a
//!   part never has two writers.

use std::collections::{HashMap, HashSet, VecDeque};

use std::sync::atomic::{AtomicBool, AtomicUsize};

use tokio::task::{AbortHandle, Id, JoinSet};

use super::*;
use crate::boost;
use crate::http_dl::rules::{is_page, parse_content_range, parse_retry_after, not_a_file, resume_met_a_page, shown_speed, range_matches, silence_patience, strong_etag, SPEED_QUIET};
use crate::http_dl::sidecar::{contiguous_prefix, held_of, Segment};

/// Below this size a download is never split.
pub(super) const MIN_SPLIT_BYTES: u64 = 8 * 1024 * 1024;
/// A part is never smaller than this, so a file just over `MIN_SPLIT_BYTES` is not cut into slivers whose
/// request overhead outweighs the gain.
pub(super) const MIN_PART_BYTES: u64 = 1024 * 1024;
/// The setting controls range granularity. Only active requests own clients and write buffers.
pub(super) const MAX_PARTS: u32 = 256;
const MAX_PRIMARY: usize = 32;
/// Keep room for the same 32 additional tail cuts even at the largest setting.
const MAX_LAYOUT_PARTS: usize = MAX_PARTS as usize + 32;
/// Zero in the options selects Auto. Only fresh, uncapped primary runs can widen this plan.
const AUTO_MAX: u32 = 16;
// Keep at least 4 MiB per planned range. Shorter ranges add request overhead on shared links.
const AUTO_WIDE_MIN_BYTES: u64 = MAX_PRIMARY as u64 * 4 * MIN_PART_BYTES;
const AUTO_START: usize = 4;
const AUTO_MOBILE: usize = 2;
const AUTO_BOOST_MAX: usize = 8;
// Leave room for a tick that arrives just ahead of the 250 ms reporting interval.
const AUTO_WINDOW: Duration = Duration::from_millis(240);

/// Whether Auto may plan `MAX_PRIMARY` ranges. A redirected link can lead each of them to a new target, and past `MAX_COMPARED`
/// targets the parts go on one at a time. The usual plan stays below that.
fn plans_wide(total: u64, redirected: bool) -> bool {
    total >= AUTO_WIDE_MIN_BYTES && !redirected
}

/// Auto shares its ceiling with Boost. Manual choices grant mobile slots separately.
fn primary_limit(layout_len: usize, requested: usize, boost: bool) -> usize {
    let limit = if requested == 0 {
        if boost { AUTO_BOOST_MAX - AUTO_MOBILE } else { AUTO_MAX as usize }
    } else {
        requested.min(MAX_PRIMARY)
    };
    layout_len.min(limit).max(1)
}

/// Nothing starts on mobile data this long after a mobile connection broke or was refused, so a relay that refuses
/// (no handle, limit reached) does not spin.
const MOBILE_LOST_PAUSE: Duration = Duration::from_secs(5);
/// After a 429 or 503 on mobile data with no mobile part left running.
const MOBILE_BUSY_PAUSE: Duration = Duration::from_secs(30);
/// The wait after a refusal before one more connection is tried. It doubles with every refusal that follows.
const ROOM_WAIT: Duration = Duration::from_secs(2);
/// The longest of those waits, so a server that keeps refusing is asked for one more every five minutes at most.
const ROOM_WAIT_MAX: Duration = Duration::from_secs(300);
/// The shortest wait after the server refused every connection at once.
const ROOM_WAIT_ALL: Duration = Duration::from_secs(30);
/// Between two connections the server took, so they come back one by one.
const ROOM_STEP: Duration = Duration::from_secs(1);
/// A server may also hold a connection it has no room for. A trial with no response headers for this long counts as refused.
const ROOM_ANSWER: Duration = Duration::from_secs(10);
/// A broken body can reconnect without a delay once per run after at least this much new data reached the file.
const EARLY_RECONNECT_BYTES: u64 = 512 * 1024;
/// A part with more than this many seconds left at its own speed holds up the end of the file while a connection idles.
const TAIL_SECS: f64 = 4.0;
/// A part must have run this long before its speed is trusted for the tail rule.
const TAIL_MIN_AGE: Duration = Duration::from_secs(3);
/// A taken tail that is refused (401, 403, 404, 410) with nothing else left to do is asked for again this often, with a
/// longer wait each time, before the download waits for a new link.
const TAIL_REFUSALS: u32 = 3;
/// A silent connection is replaced only while another one brought bytes this recently, so the network is up.
const OTHERS_MOVE: Duration = Duration::from_secs(1);
/// Received bytes wait in memory no longer than this once the connection says nothing. Less than any patience
/// `silence_patience` gives.
const HELD_QUIET: Duration = Duration::from_secs(1);
/// How often in a row a part's connection is replaced with no new byte in between. After that the stall rule judges it.
const MAX_REPLACED: u32 = 3;
/// How long a part waits for the first saved bytes when its answer came from another target than the first part's.
const TARGET_WAIT: Duration = Duration::from_secs(10);
/// A part on mobile data leaves the choice of the first target to Wi-Fi for this long, and then makes it itself.
const MOBILE_TARGET_WAIT: Duration = Duration::from_secs(2);
/// How many other targets one split run compares with the saved bytes. A link that leads somewhere new for every part would
/// ask for more slices than file, so past this every answer has to prove itself (`Edges`).
const MAX_COMPARED: usize = 16;
/// Comparisons in a row that an address may leave unanswered. One can be chance. After this many the addresses of the link are
/// good for too few requests, and every answer has to prove itself (`Edges`).
const MAX_UNANSWERED: u32 = 2;
/// How often in a row a part asks again when a comparison met no server at all or a busy one. The network can be gone for a
/// moment, and that says nothing about the address. The waits in between grow to half a minute in all.
const MAX_UNREACHED: u32 = 5;
/// How often a part that got the whole file or an odd status is asked for again before the split is in question.
const UNRANGED_RETRIES: u32 = 2;
/// A part keeps at least what it fetches in this many seconds: the taker's connection opens and asks meanwhile.
const TAIL_KEEP_SECS: f64 = 2.0;
const TAIL_KEEP_BYTES: u64 = 64 * 1024;
/// A taker the server has not answered for this long gives up.
const TAKEOVER_ANSWER: Duration = Duration::from_secs(10);
/// After a taker came too late: the slow part had reached the tail by itself.
const TAKEOVER_PAUSE: Duration = Duration::from_secs(3);
/// `Running::part` of a taker that owns no part yet.
const NO_PART: usize = usize::MAX;

// ---- pure decisions ---------------------------------------------------------------------------------------------

/// What the split decision looks at.
pub(super) struct SplitFacts<'a> {
    /// `DlRecord.segments`, the user's setting.
    pub requested: u32,
    pub size: Option<u64>,
    pub validator: Option<&'a str>,
    pub resumable: bool,
    /// Probe: 206 for `bytes=0-0` and `Accept-Ranges: bytes`.
    pub probe_ok: bool,
    /// An earlier segment was refused or drifted.
    pub split_off: bool,
}

/// How many ranges to plan, or `None` for one.
pub(super) fn split_count(f: &SplitFacts) -> Option<u32> {
    f.validator.filter(|v| strong_etag(v))?;
    layout_count(f)
}

/// Existing bare layouts use their own before/after byte comparisons.
fn layout_count(f: &SplitFacts) -> Option<u32> {
    let size = f.size?;
    let requested = match f.requested {
        0 => AUTO_MAX,
        n => n,
    };
    if requested < 2 || f.split_off || !f.probe_ok || !f.resumable || size < MIN_SPLIT_BYTES {
        return None;
    }
    let by_size = u32::try_from(size / MIN_PART_BYTES).unwrap_or(u32::MAX);
    Some(requested.min(MAX_PARTS).min(by_size).max(2))
}

/// The probe allows segments: it got a 206 and either the server says it counts in bytes, or the 206 itself
/// carries `Content-Range: bytes a-b/total` with a known total. nginx and many CDNs answer a range request with
/// `206` + `Content-Range` and no `Accept-Ranges` (that header is only on their 200), so the 206 is the proof.
/// An explicit `Accept-Ranges: none` still forbids it.
pub(super) fn parts_probe_ok(info: &ProbeInfo, h: &Headers) -> bool {
    if !info.probe_was_206 {
        return false;
    }
    let ar = h.accept_ranges.as_deref().map(|a| a.trim().to_ascii_lowercase());
    match ar.as_deref() {
        Some(a) if a.contains("bytes") => true,
        Some(a) if a.contains("none") => false,
        _ => matches!(
            h.content_range.as_deref().and_then(parse_content_range),
            Some((Some(a), Some(b), Some(total))) if b >= a && total > b
        ),
    }
}

/// `total` bytes cut into `n` ranges of nearly equal size. The first `total % n` ranges take one byte more, so the
/// sizes add up exactly and the ranges are contiguous.
pub(super) fn plan_split(total: u64, n: u32) -> Vec<Segment> {
    if total == 0 {
        return Vec::new();
    }
    let n = u64::from(n.clamp(1, MAX_PARTS)).min(total.max(1));
    let (base, extra) = (total / n, total % n);
    let mut out = Vec::with_capacity(n as usize);
    let mut start = 0u64;
    for i in 0..n {
        let len = base + u64::from(i < extra);
        out.push(Segment { start, end: start + len - 1, pos: start });
        start += len;
    }
    out
}

/// The first two groups start sooner and can take more work while the later
/// requests connect. Only rebalance a new, untouched plan before its first flush.
fn balance_startup(segs: &mut [Segment], fast_start: bool) {
    if !fast_start || segs.len() != 16 || segs.iter().any(|s| s.pos != s.start) {
        return;
    }
    // Keep at least a full minimum range in each donor and move multiples of
    // 64 KiB. Four gains of four units and four of two equal eight gifts of three.
    let slack = segs[8..].iter().map(|s| (s.end - s.start + 1).saturating_sub(MIN_PART_BYTES)).min().unwrap_or(0);
    let block = 64 * 1024;
    let unit = (slack / 3 / block).min(4) * block;
    if unit == 0 {
        return;
    }
    let mut next = 0;
    for (i, s) in segs.iter_mut().enumerate() {
        let len = s.end - s.start + 1;
        let len = match i {
            0..=3 => len + 4 * unit,
            4..=7 => len + 2 * unit,
            _ => len - 3 * unit,
        };
        *s = Segment { start: next, end: next + len - 1, pos: next };
        next += len;
    }
}

/// How many of the `left` bytes a part keeps when a free connection takes over its tail, so that both are done at about
/// the same time: `slow` is its own speed and `fast` what the free connection reached before (bytes a second). `None`
/// when the part is done soon anyway or the tail would be too small for a request of its own.
fn tail_keep(left: u64, slow: f64, fast: f64) -> Option<u64> {
    if left as f64 <= TAIL_SECS * slow {
        return None;
    }
    let share = left as f64 * slow / (slow + fast).max(1.0);
    let keep = (share.max(slow * TAIL_KEEP_SECS) as u64).max(TAIL_KEEP_BYTES);
    (left.saturating_sub(keep) >= MIN_PART_BYTES).then_some(keep)
}

/// A measured fast lane can rescue even a short tail. Leave half a second
/// for setup and require enough remaining work to justify another request.
fn wifi_tail_keep(age: Duration, left: u64, speed: f64, free: f64) -> Option<u64> {
    if age >= Duration::from_secs(1) && speed > 0.0 && free >= 3.0 * speed
        && left as f64 > speed && left > WRITE_BUF_BYTES as u64
    {
        return Some(((speed * 0.5) as u64).max(TAIL_KEEP_BYTES).min(left / 2));
    }
    if age < TAIL_MIN_AGE {
        return None;
    }
    tail_keep(left, speed, free.max(speed))
}

/// A saved layout is only trusted when it tiles the file exactly and no position is outside its range.
/// The parts may be stored in any order (a tail cut appends its new part), so they are checked in file order.
pub(super) fn valid_layout(segs: &[Segment], total: u64) -> bool {
    if segs.len() < 2 || segs.len() > MAX_LAYOUT_PARTS || total == 0 {
        return false;
    }
    let mut sorted: Vec<&Segment> = segs.iter().collect();
    sorted.sort_unstable_by_key(|s| s.start);
    let mut next = 0u64;
    for s in sorted {
        if s.start != next || s.end < s.start || s.end >= total || s.pos < s.start || s.pos > s.end.saturating_add(1) {
            return false;
        }
        next = s.end + 1;
    }
    next == total
}

/// Only a fresh weighted layout can earn the last eight slots this way.
struct ShortTrial {
    ready: tokio::sync::Notify,
    cancelled: AtomicBool,
}

impl ShortTrial {
    /// Equal splits differ by at most one byte. Rebalancing moves whole 64 KiB units.
    fn weighted(layout: &[Segment]) -> bool {
        layout.len() == 16 && layout.iter().all(|s| s.pos == s.start)
            && layout[0].end - layout[0].start >= layout[15].end - layout[15].start + 64 * 1024
    }

    /// The layout lock serializes these crossings. Only the last new
    /// request to commit a complete block wakes the coordinator.
    fn last_block(layout: &[Segment], idx: usize, before: u64, block: u64) -> bool {
        (4..8).contains(&idx) && before < layout[idx].start + block
            && layout[4..8].iter().all(|s| s.pos >= s.start + block)
    }

    /// A finished worker may be waiting in the join queue.
    fn live(layout: &[Segment], active: u32) -> bool {
        active == 8 && layout.len() == 16 && layout[..8].iter().all(|s| s.pos > s.start && s.pos <= s.end)
    }
}

/// A trial can change the admission ceiling, never the layout or a running writer.
/// No history survives a run. After any refusal, Room alone controls recovery.
struct AdaptiveSlots {
    ceiling: usize,
    startup_until: Instant,
    since: Instant,
    start_bytes: u64,
    // Keep the original limit, observed rate and early-launch flag together.
    // A tick without full occupancy can reset the sample while the trial stays open.
    trial: Option<(usize, f64, bool)>,
}

impl AdaptiveSlots {
    fn new(ceiling: usize, since: Instant, start_bytes: u64) -> Self {
        // Shorter ranges only need early checks before the first report.
        let periods = if ceiling > AUTO_MAX as usize { 2 } else { 1 };
        Self { ceiling, startup_until: since + REPORT_EVERY * periods, since, start_bytes, trial: None }
    }

    fn starting(&self, room: &Room, now: Instant) -> bool {
        self.ceiling >= AUTO_MAX as usize && room.now < self.ceiling && room.next_try.is_none() && now < self.startup_until
    }

    /// A restart starts a new measurement, but keeps the last proven limit. A
    /// refusal has its own recovery schedule which a network stall must leave alone.
    fn after_stall(&mut self, room: &mut Room, now: Instant, bytes: u64) {
        self.startup_until = now;
        self.since = now;
        self.start_bytes = bytes;
        if let Some((base, _, _)) = self.trial.take() {
            if room.next_try.is_none() {
                room.now = base;
                room.most = base;
            }
        }
    }

    /// Early refusals must not permanently lock Auto at its starting four.
    /// Only Room may reopen slots. Preserve its deadline and any lower
    /// ceiling already established by a trial with no throughput gain.
    fn recover(&mut self, room: &mut Room, limited: bool) {
        if room.next_try.is_some() {
            self.trial = None;
            // A refusal before the last trial must not unlock it through recovery.
            if room.most <= AUTO_MAX as usize {
                self.ceiling = self.ceiling.min(AUTO_MAX as usize);
            }
            if !limited {
                room.most = self.ceiling;
            }
        }
    }

    /// Periodic samples can repeatedly land just after a group of ranges turns over.
    /// Count the successful worker before replacing it. One queued range fills its
    /// slot, so growth needs another. A missed opportunity leaves the tick alone.
    fn sample_before_refill(
        &mut self,
        room: &mut Room,
        now: Instant,
        bytes: u64,
        remaining: usize,
        queued: usize,
        eligible: impl FnOnce() -> bool,
    ) {
        // Even when the last range can only replace the finisher, a flat trial
        // should drain before that replacement is admitted.
        let can_grow = queued >= 2 && room.now < self.ceiling;
        if room.next_try.is_none() && remaining + 1 == room.now && (can_grow || self.trial.is_some()) && eligible() {
            self.measure(room, now, bytes, true, can_grow);
        }
    }

    /// Use the regular growth checks with one extra 128 KiB of evidence
    /// above the 50% gain threshold to discount chunk rounding.
    fn sample_short(&mut self, room: &mut Room, now: Instant, next: Instant, bytes: u64) {
        let Some((AUTO_START, rate, _)) = self.trial else { return };
        let elapsed = now.saturating_duration_since(self.since);
        if now >= next || elapsed >= AUTO_WINDOW || !self.starting(room, now)
            || self.ceiling != AUTO_MAX as usize || room.now != 2 * AUTO_START
        {
            return;
        }
        let moved = bytes.saturating_sub(self.start_bytes);
        if moved.saturating_sub((WRITE_BUF_BYTES / 4) as u64) as f64 >= rate * 1.5 * elapsed.as_secs_f64() {
            self.sample(room, now, bytes, true);
        }
    }

    /// Compare complete windows at full occupancy. A saturated link, where extra
    /// connections bought at most 5%, keeps the previous count for the rest of the run.
    fn sample(&mut self, room: &mut Room, now: Instant, bytes: u64, eligible: bool) {
        self.measure(room, now, bytes, eligible, true);
    }

    fn measure(&mut self, room: &mut Room, now: Instant, bytes: u64, eligible: bool, can_grow: bool) {
        if room.next_try.is_some() || (self.trial.is_none() && room.now >= self.ceiling) {
            return;
        }
        let elapsed = now.saturating_duration_since(self.since);
        let moved = bytes.saturating_sub(self.start_bytes);
        // A short sample can only increase the count. Require a written block on
        // every live request and a strong gain. Flat trials need a full window.
        if eligible && elapsed < AUTO_WINDOW {
            // A short range may finish before the first report. Only try more
            // slots if each is averaging over one minimum-size range per half window.
            let enough = if self.ceiling == AUTO_MAX as usize {
                // The first ranges can finish while a faster second group is still full.
                // Only its proven first step permits a shorter comparison before refill.
                let second = room.now == AUTO_START * 2 && matches!(self.trial, Some((AUTO_START, _, _)));
                let minimum = if second { AUTO_WINDOW / 6 } else { AUTO_WINDOW / 4 };
                elapsed >= minimum && moved as f64 * (AUTO_WINDOW / 2).as_secs_f64()
                    > room.now as f64 * MIN_PART_BYTES as f64 * elapsed.as_secs_f64()
            } else {
                elapsed >= AUTO_WINDOW / 2 && moved >= room.now as u64 * (WRITE_BUF_BYTES / 4) as u64
            };
            if !can_grow || !self.starting(room, now) || !enough
                || self.trial.is_some_and(|(_, base, _)| (moved as f64) < base * 1.5 * elapsed.as_secs_f64())
            {
                return;
            }
        }
        // A short sample on a slow lane is noisy. If a typical slot does not
        // fill most of a write buffer per tick, compare over three ticks.
        let fast = moved as f64 * REPORT_EVERY.as_secs_f64()
            >= room.now as f64 * WRITE_BUF_BYTES as f64 * 0.75 * elapsed.as_secs_f64();
        if eligible && elapsed >= AUTO_WINDOW && !fast && elapsed < AUTO_WINDOW * 3 {
            return;
        }
        self.since = now;
        self.start_bytes = bytes;
        if !eligible || moved == 0 {
            return;
        }
        let speed = moved as f64 / elapsed.as_secs_f64();
        if let Some((previous, baseline, short_start)) = self.trial.take() {
            if speed <= baseline * 1.05 {
                self.ceiling = previous;
                room.most = previous;
                room.now = previous;
                return;
            }
            // An early trial still needs a 50% gain to grow after a full window.
            if short_start && elapsed >= AUTO_WINDOW && speed < baseline * 1.5 {
                self.ceiling = room.now;
            }
            // A modest gain at sixteen is worth keeping, but not another sixteen sockets.
            if previous < AUTO_MAX as usize && room.now == AUTO_MAX as usize && speed < baseline * 1.25 {
                self.ceiling = room.now;
            }
        }
        if can_grow && room.now < self.ceiling {
            let short_start = self.ceiling == AUTO_MAX as usize && room.now == AUTO_START && elapsed < AUTO_WINDOW;
            self.trial = Some((room.now, speed, short_start));
            room.now = (room.now * 2).min(self.ceiling);
            room.most = room.now;
        }
    }
}

/// How many Wi-Fi connections the download may have open: what the setting gives, until the server refuses one. Then it
/// is what the server took, and one more is tried later, only while every open one brings bytes. A server that had no
/// room for a moment is back at full speed in seconds; one that keeps refusing is asked less and less.
///
/// It also tells a refused extra connection from a refused download. A server may allow one connection and answer any
/// other with "come back in ten minutes": that is no reason to wait when the one it allows is free again.
pub(super) struct Room {
    /// What the setting gives. Never passed.
    pub(super) most: usize,
    pub(super) now: usize,
    /// Refusals that count toward the wait. One that was taken since takes one off.
    refusals: u32,
    /// The last one tried was not refused so far.
    trial_since: Option<Instant>,
    next_try: Option<Instant>,
    /// Until when the server was last seen to serve the download. A refused request sent before that came beside a
    /// connection the server had taken.
    served: Option<Instant>,
    /// The refusals since then: when the last of those requests was sent, and when the longest `Retry-After` is over.
    rest: Option<(Instant, Instant)>,
    /// How often in a row the server refused the download itself.
    alone: u32,
}

impl Room {
    pub(super) fn new(most: usize) -> Self {
        Room { most, now: most, refusals: 0, trial_since: None, next_try: None, served: None, rest: None, alone: 0 }
    }

    /// A connection that brought bytes was open until `at`.
    pub(super) fn served(&mut self, at: Instant) {
        self.served = Some(self.served.map_or(at, |t| t.max(at)));
        self.rest = self.rest.filter(|(asked, _)| *asked >= at);
        self.alone = 0;
    }

    /// The server refused a request sent at `asked` while `running` other connections went on. True when that was the
    /// download itself: no other connection is open, and none brought bytes since. Then nothing may ask before `again`.
    /// Refusals that come before the next try was due are one answer to one burst of requests, so they don't add to the
    /// wait for one more connection, only a longer `Retry-After` does.
    pub(super) fn refused(&mut self, running: usize, asked: Instant, retry_after: Option<Duration>, now: Instant) -> bool {
        if self.served.is_none_or(|t| asked >= t) {
            let until = now + retry_after.unwrap_or_default();
            self.rest = Some(self.rest.map_or((asked, until), |(a, u)| (a.max(asked), u.max(until))));
        }
        let itself = running == 0 && self.rest.is_some();
        if itself {
            self.alone = self.alone.saturating_add(1);
        }
        self.now = self.now.min(running.max(1));
        let tried = self.trial_since.take().is_some();
        if tried || self.next_try.is_none_or(|t| now >= t) {
            self.refusals = self.refusals.saturating_add(1);
        }
        let wait = ROOM_WAIT.saturating_mul(1 << self.refusals.saturating_sub(1).min(8)).min(ROOM_WAIT_MAX);
        let wait = if itself { wait.max(ROOM_WAIT_ALL) } else { wait };
        let until = now + wait.mul_f64(1.0 + 0.25 * jitter()).max(retry_after.unwrap_or_default());
        self.next_try = Some(self.next_try.map_or(until, |t| t.max(until)));
        itself
    }

    /// Accelerate recovery only when a request opened since the last increase has
    /// actually finished. A new refusal cancels the trial and owns the full backoff.
    pub(super) fn completed(&mut self, asked: Instant, now: Instant) {
        if let (Some(opened), Some(deadline)) = (self.trial_since, self.next_try) {
            if self.now < self.most && asked >= opened && now < deadline {
                self.next_try = Some(now.max(opened + Duration::from_millis(250)));
            }
        }
    }

    /// How long the refusals since the server last served the download ask to leave it alone.
    pub(super) fn rest_left(&self, now: Instant) -> Option<Duration> {
        self.rest.map(|(_, until)| until.saturating_duration_since(now))
    }

    /// The server refused the download itself, and the time it asked for is not over: nothing may ask it.
    pub(super) fn resting(&self, now: Instant) -> bool {
        self.alone > 0 && self.rest_left(now).is_some_and(|left| !left.is_zero())
    }

    /// The run before this one had `running` connections open when the server refused one more until `until`. So no
    /// more than these are opened before that, and the server is not taken to have refused this run.
    fn carry(&mut self, running: usize, until: Instant) {
        self.now = self.now.min(running.max(1));
        self.refusals = self.refusals.max(1);
        self.next_try = Some(self.next_try.map_or(until, |t| t.max(until)));
    }

    /// After the server refused the download itself: when it may be asked again. The longest `Retry-After`, and longer
    /// each time when the server names none.
    fn again(&self, now: Instant) -> Instant {
        now + backoff_delay(self.alone.saturating_sub(1), self.rest_left(now), jitter())
    }

    /// Whether one more may be opened beside the `running` ones. `moving`: each of them has brought bytes and none is
    /// waiting to ask again. True counts it as opened.
    pub(super) fn one_more(&mut self, running: usize, moving: bool, now: Instant) -> bool {
        if self.now >= self.most || running < self.now || !moving || self.next_try.is_some_and(|t| now < t) {
            return false;
        }
        if self.trial_since.replace(now).is_some() {
            self.refusals = self.refusals.saturating_sub(1);
        }
        self.now += 1;
        self.next_try = Some(now + ROOM_STEP);
        true
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum PartReply {
    /// 206 for exactly the range asked: write the body.
    Body,
    /// Retry this segment (408, 425, 509, 520 to 527 and other passing server errors).
    Retry { retry_after: Option<Duration> },
    /// The server will not take this connection now (429, 503): the segment waits for a free slot.
    Refused { retry_after: Option<Duration> },
    /// A web page, text, JSON or no type instead of the file's bytes: the link now leads to a page (a sign in, an
    /// address that ran out). The split stays as it is and the download waits for a new link.
    Page,
    /// Anything else: stop splitting for good.
    Fallback,
}

/// How a share link's file address answers once it has run out: refused, gone, or a web page instead of bytes.
pub(super) fn direct_ran_out(status: u16, h: &Headers) -> bool {
    matches!(status, 401 | 403 | 404 | 410) || is_page(h.content_type.as_deref())
}

/// Judges the answer to `Range: bytes=start-end` + `If-Range: <validator>` (no `If-Range` when the validator is empty).
pub(super) fn judge_part(status: u16, h: &Headers, start: u64, end: u64, total: u64, validator: &str) -> PartReply {
    // Before the range checks: a page sent as 206 would fail them and end the split, cutting the saved parts down to
    // the bytes that are contiguous from the start.
    let stored = (!validator.is_empty()).then_some(validator);
    if resume_met_a_page(status, h, start, Some(total), stored) {
        // A 200 that looks like the file but can't prove it is the same one (a server that ignores `Range`) is no
        // page: splitting stops and one connection takes over, as it always did. Waiting for a link here could end in
        // a Link expired loop with no way out. Real pages, text and JSON still wait for a new link.
        if status == 200 && !is_page(h.content_type.as_deref()) && !not_a_file(h.content_type.as_deref()) {
            return PartReply::Fallback;
        }
        return PartReply::Page;
    }
    match status {
        206 => {
            let Some((Some(a), Some(b), got_total)) = h.content_range.as_deref().and_then(parse_content_range) else {
                return PartReply::Fallback;
            };
            if a != start || b != end || got_total.map(|t| t != total).unwrap_or(false) {
                return PartReply::Fallback;
            }
            // An empty validator is a link with no ETag or date: the total in the 206 is all there is to compare.
            if stored.is_some_and(|v| !range_matches(h, v)) {
                return PartReply::Fallback;
            }
            PartReply::Body
        }
        // 425 is a request that came too early, 509 a host short of bandwidth, and 520 to 527 a CDN that lost its origin.
        408 | 425 | 500 | 502 | 504 | 509 | 520..=527 => PartReply::Retry { retry_after: parse_retry_after(h.retry_after.as_deref()) },
        429 | 503 => PartReply::Refused { retry_after: parse_retry_after(h.retry_after.as_deref()) },
        _ => PartReply::Fallback,
    }
}

/// The answers that `judge_part` takes as "ask again later". Their `Retry-After` binds whatever asks for the range next, so a
/// pause or the way out of the split has to keep it for every one of them.
fn asks_to_wait(status: u16) -> bool {
    matches!(status, 408 | 425 | 429 | 500 | 502 | 503 | 504 | 509 | 520..=527)
}

// ---- shared state -----------------------------------------------------------------------------------------------

/// What the segment tasks and the coordinator share for one run.
pub(super) struct PartsShared {
    short_trial: Option<ShortTrial>,
    /// The zero of the parts' own clocks (`WorkerPart`).
    begun: Instant,
    write_block: usize,
    segs: Mutex<Vec<Segment>>,
    /// Only take_tail can shorten an active request. put_back runs after its task ends.
    tail_taken: AtomicBool,
    /// Per part, the file offset up to which its task may be writing right now. Only locked while `segs` is.
    claims: Mutex<Vec<u64>>,
    /// Every write that was allowed, as (offset, length): in a test, no byte may be written twice in one run.
    #[cfg(test)]
    writes: Mutex<Vec<(u64, u64)>>,
    active: AtomicU32,
    /// Bytes received in this run, all segments together (stall rule, speed limit).
    bytes: AtomicU64,
    /// Milliseconds spent waiting on our own limiters, summed over the segment tasks.
    wait_ms: AtomicU64,
    /// `DlRecord.down_limit_bps` of the moment (0 = none).
    limit: AtomicU64,
    /// One schedule for every segment on every network, so the limit holds for the sum.
    pacer: Mutex<Pacer>,
    file: File,
    total: u64,
    validator: String,
    /// Segment tasks that wait before they ask again (a refusal, a broken connection, no network).
    resting: AtomicU32,
    /// Primary tasks whose request was just refused. Each still exists while it reads the page that came with the answer.
    turned_away: AtomicU32,
    /// An explicit per-range Retry-After must survive an aggregate stall check.
    retry_until: Mutex<Option<Instant>>,
    /// Uncollected primary refusals also bind a replacement GET, but do not excuse unrelated stalls.
    refused_until: Mutex<Option<Instant>>,
    /// The same refusals one by one: a run after a pause needs to know which of them were about the download itself.
    refusals: Mutex<Vec<Refusal>>,
    /// Bytes received over primary connections. Mobile data has another address, so its bytes say nothing about a refusal.
    primary_bytes: AtomicU64,
    early_reconnect_used: AtomicBool,
    /// Segment tasks that run over mobile data right now (they are part of `active` too).
    mobile_active: AtomicU32,
    /// Bytes written by mobile tasks, not yet counted by the timing pass (shared with the download's `Live`).
    mobile_bytes: Arc<AtomicU64>,
    /// The parts ask a share link's file address, and a refusal may read the share link again (`SegEnd::Expired`).
    refresh_direct: bool,
    /// The parts ask a share link's file address. Its refusals and checks mean that the address ran out.
    share: bool,
    /// The most bytes one request asks for, or None for the whole rest of a part. Applied to every lane.
    piece: Option<u64>,
    targets: Mutex<Targets>,
    /// Bytes received that only repeat saved ones (`Edges`), not yet counted by the coordinator. They are no progress, but the
    /// connection that brings them has not stalled.
    repeated: AtomicU64,
    /// One comparison at a time, never while `targets` is locked.
    comparing: tokio::sync::Mutex<()>,
    /// The parts of this run that began as a taken tail. Only locked while `segs` is, or alone.
    taken: Mutex<HashSet<usize>>,
}

/// The targets whose bytes this run may join (`Downloads::part_target`).
#[derive(Default)]
struct Targets {
    /// The one the saved bytes came from, and every one whose bytes were found equal. With nothing saved, the first one to
    /// answer is free to choose.
    known: Vec<[u8; 32]>,
    /// The saved bytes came from this address, and the record of an older version knows no more (`saved_address`).
    /// `known` is empty until an answer from there has passed, or one from elsewhere was compared.
    old_address: Option<String>,
    /// Comparisons so far, or `None` once the parts go on one at a time and each request can afford one.
    compared: Option<usize>,
    /// Comparisons in a row that got no answer.
    unanswered: u32,
}

/// The saved bytes right before and right after the range a request is for. The request covers them too, and they are compared
/// as they come, so an address that is good for a single request still proves that it has the same file.
#[derive(Default)]
struct Edges {
    before: Vec<u8>,
    after: Vec<u8>,
}

/// Is `chunk`, which begins at `from` in the file, equal to `saved`, which begins at `at`, wherever both have bytes?
fn agrees(chunk: &[u8], from: u64, saved: &[u8], at: u64) -> bool {
    let lo = from.max(at);
    let hi = (from + chunk.len() as u64).min(at + saved.len() as u64);
    lo >= hi || chunk[(lo - from) as usize..(hi - from) as usize] == saved[(lo - at) as usize..(hi - at) as usize]
}

impl PartsShared {
    pub(super) fn new(file: File, segs: Vec<Segment>, total: u64, validator: String, limit: u64, mobile_bytes: Arc<AtomicU64>) -> Self {
        PartsShared {
            short_trial: None,
            begun: Instant::now(),
            write_block: WRITE_BUF_BYTES,
            refresh_direct: false,
            share: false,
            piece: None,
            targets: Mutex::new(Targets { compared: Some(0), ..Targets::default() }),
            repeated: AtomicU64::new(0),
            comparing: tokio::sync::Mutex::new(()),
            taken: Mutex::new(HashSet::new()),
            resting: AtomicU32::new(0),
            turned_away: AtomicU32::new(0),
            retry_until: Mutex::new(None),
            refused_until: Mutex::new(None),
            refusals: Mutex::new(Vec::new()),
            primary_bytes: AtomicU64::new(0),
            early_reconnect_used: AtomicBool::new(false),
            mobile_active: AtomicU32::new(0),
            mobile_bytes,
            claims: Mutex::new(Vec::new()),
            #[cfg(test)]
            writes: Mutex::new(Vec::new()),
            segs: Mutex::new(segs),
            tail_taken: AtomicBool::new(false),
            active: AtomicU32::new(0),
            bytes: AtomicU64::new(0),
            wait_ms: AtomicU64::new(0),
            limit: AtomicU64::new(limit),
            pacer: Mutex::new(Pacer::default()),
            file,
            total,
            validator,
        }
    }

    /// A single replacement can cover any unfinished range, including one whose worker was cancelled.
    fn replacement_deadline(&self) -> Option<Instant> {
        let retry = *self.retry_until.lock();
        retry.max(*self.refused_until.lock())
    }

    /// When the range that begins at `from` may be asked for again, if the server named a time and it is not over.
    fn named_wait(&self, from: u64, now: Instant) -> Option<Instant> {
        self.refusals.lock().iter().filter(|r| r.from == from && r.until > now).map(|r| r.until).max()
    }

    /// What the run after this one has to respect. Bytes that came over a primary connection after a refusal show that
    /// the server was serving the download and only turned away one connection more. Waiting as a whole for that would
    /// freeze a healthy download, so only a refusal that nothing followed holds back the next run.
    fn handoff(&self) -> Handoff {
        let now = Instant::now();
        let bytes = self.primary_bytes.load(Ordering::Relaxed);
        let mut refusals = self.refusals.lock().clone();
        refusals.retain(|r| r.until > now);
        let until = refusals.iter().filter(|r| r.bytes_before == Some(bytes)).map(|r| r.until).max();
        Handoff { until, refusals }
    }

    /// Milliseconds since the run began, never 0.
    fn ms(&self) -> u64 {
        self.begun.elapsed().as_millis() as u64 + 1
    }

    /// A write still claims its exact range under the layout lock.
    fn active_end(&self, idx: usize, original: u64) -> u64 {
        if self.tail_taken.load(Ordering::Acquire) { self.segs.lock()[idx].end } else { original }
    }

    /// The coordinator is the only writer. Clear any outstanding reservations
    /// when the limit changes, even if no chunk arrives while it is disabled.
    fn set_limit(&self, limit: u64) {
        if self.limit.load(Ordering::Relaxed) != limit {
            let mut pacer = self.pacer.lock();
            *pacer = Pacer::default();
            self.limit.store(limit, Ordering::Relaxed);
        }
    }

    fn reserve_bytes(&self, len: u64) -> Duration {
        if self.limit.load(Ordering::Relaxed) == 0 {
            return Duration::ZERO;
        }
        let mut pacer = self.pacer.lock();
        pacer.reserve(Instant::now(), len, self.limit.load(Ordering::Relaxed))
    }

    /// The offsets as they are now.
    pub(super) fn snapshot(&self) -> Vec<Segment> {
        self.segs.lock().clone()
    }

    /// How many of the `len` bytes at `from` part `idx` still owns. Its task asks before every write and writes no more
    /// than that, and nobody can take those bytes over while they are on their way to the file.
    fn claim(&self, idx: usize, from: u64, len: usize) -> usize {
        let segs = self.segs.lock();
        let own = (segs[idx].end + 1).saturating_sub(from).min(len as u64);
        let mut claims = self.claims.lock();
        if claims.len() <= idx {
            claims.resize(idx + 1, 0);
        }
        claims[idx] = claims[idx].max(from + own);
        #[cfg(test)]
        self.writes.lock().push((from, own));
        own as usize
    }

    /// Makes `mid..=end` of part `idx` a part of its own and returns its number. Under the layout's lock, so the bytes
    /// have one owner before and after. `None`, and nothing changes, when the part has reached `mid` meanwhile (also
    /// with a write that is under way), or no longer ends at `end`.
    fn take_tail(&self, idx: usize, mid: u64, end: u64) -> Option<usize> {
        let mut segs = self.segs.lock();
        let claimed = self.claims.lock().get(idx).copied().unwrap_or(0);
        if segs.len() >= MAX_LAYOUT_PARTS {
            return None;
        }
        let s = segs.get_mut(idx)?;
        if s.end != end || s.start >= mid || s.pos.max(claimed) > mid {
            return None;
        }
        self.tail_taken.store(true, Ordering::Release);
        s.end = mid - 1;
        segs.push(Segment { start: mid, end, pos: mid });
        self.taken.lock().insert(segs.len() - 1);
        Some(segs.len() - 1)
    }

    /// Part `idx` began as a tail taken from another part in this run.
    fn is_taken(&self, idx: usize) -> bool {
        self.taken.lock().contains(&idx)
    }

    /// Segment tasks that are running.
    pub(super) fn active(&self) -> u32 {
        self.active.load(Ordering::Relaxed)
    }

    /// Segment tasks that run over mobile data.
    pub(super) fn mobile_active(&self) -> u32 {
        self.mobile_active.load(Ordering::Relaxed)
    }

    fn add_wait(&self, d: Duration) {
        self.wait_ms.fetch_add(d.as_millis() as u64, Ordering::Relaxed);
    }
}

/// Counts a segment task as live for exactly as long as it exists, aborted or not.
struct ActiveTick(Arc<PartsShared>);

impl ActiveTick {
    fn new(shared: &Arc<PartsShared>) -> Self {
        shared.active.fetch_add(1, Ordering::Relaxed);
        ActiveTick(shared.clone())
    }
}

impl Drop for ActiveTick {
    fn drop(&mut self) {
        self.0.active.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Counts a segment task as resting for as long as it waits, aborted or not.
struct Resting<'a>(&'a AtomicU32);

impl<'a> Resting<'a> {
    fn new(count: &'a AtomicU32) -> Self {
        count.fetch_add(1, Ordering::Relaxed);
        Resting(count)
    }
}

impl Drop for Resting<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Counts a mobile segment task for as long as it exists.
struct MobileTick(Arc<PartsShared>);

impl MobileTick {
    fn new(shared: &Arc<PartsShared>) -> Self {
        shared.mobile_active.fetch_add(1, Ordering::Relaxed);
        MobileTick(shared.clone())
    }
}

impl Drop for MobileTick {
    fn drop(&mut self) {
        self.0.mobile_active.fetch_sub(1, Ordering::Relaxed);
    }
}

/// A primary request the server answered with a positive `Retry-After`.
#[derive(Clone)]
struct Refusal {
    /// The first byte it asked for.
    from: u64,
    until: Instant,
    /// How many other primary connections were open.
    beside: usize,
    /// `primary_bytes` when it was refused. None once a later run took it over: that run started, so the refusal was not
    /// about the download itself, and a second quick pause must not turn it into that.
    bytes_before: Option<u64>,
}

/// What a split that ended leaves for the run after it.
#[derive(Clone, Default)]
struct Handoff {
    /// The server refused the download itself: nothing may ask before.
    until: Option<Instant>,
    /// Every refusal whose time is not over.
    refusals: Vec<Refusal>,
}

/// A resumed task can itself be cancelled. Each task waits on a clone, without retaining the part file.
#[derive(Clone)]
pub(super) struct SplitDeadline(tokio::sync::watch::Receiver<Handoff>);

impl SplitDeadline {
    /// The next run has to wait as a whole.
    pub(super) fn pending(&self) -> bool {
        // An open sender means a worker may still be recording a longer delay.
        self.0.has_changed().is_ok() || self.0.borrow().until.is_some_and(|t| t > Instant::now())
    }

    /// Nothing is left that a next run has to respect.
    pub(super) fn spent(&self) -> bool {
        self.0.has_changed().is_err() && self.0.borrow().refusals.iter().all(|r| r.until <= Instant::now())
    }

    /// The refusals a run that starts now takes over, each about one connection more than the server served.
    fn carried(&self) -> Vec<Refusal> {
        let now = Instant::now();
        let mut refusals = self.0.borrow().refusals.clone();
        refusals.retain(|r| r.until > now);
        for r in &mut refusals {
            r.bytes_before = None;
        }
        refusals
    }

    /// One connection for the rest of the file asks for every refused range too, so it waits for all of them.
    fn for_one_connection(&self) -> Self {
        let mut all = self.0.borrow().clone();
        all.until = all.refusals.iter().map(|r| r.until).max();
        SplitDeadline(tokio::sync::watch::channel(all).1)
    }

    pub(super) async fn wait(mut self) {
        let _ = self.0.changed().await;
        let deadline = self.0.borrow().until;
        if let Some(until) = deadline.filter(|t| *t > Instant::now()) {
            tokio::time::sleep_until(until.into()).await;
        }
    }
}

/// The coordinator and the workers own this together. Aborting a task does not end its current poll.
struct SplitWorkers {
    shared: Arc<PartsShared>,
    done: tokio::sync::watch::Sender<Handoff>,
}

impl Drop for SplitWorkers {
    fn drop(&mut self) {
        let _ = self.done.send(self.shared.handoff());
    }
}

/// Takes the run out of the list when the transfer task ends or is aborted. Only the run that put itself there
/// removes itself (a quick pause and resume starts a new run before the old guard drops).
struct PartsGuard {
    dl: Arc<Downloads>,
    id: String,
    shared: Arc<PartsShared>,
}

impl Drop for PartsGuard {
    fn drop(&mut self) {
        let mut inner = self.dl.inner.lock();
        let Some(live) = inner.live.get_mut(&self.id) else {
            return;
        };
        if live.parts.as_ref().is_some_and(|p| Arc::ptr_eq(p, &self.shared)) {
            if live.split_deadline.as_ref().is_some_and(|(_, deadline)| deadline.spent()) {
                live.split_deadline = None;
            }
            live.parts = None;
        }
    }
}

/// What a segment task reports.
enum SegEnd {
    Done,
    /// 429 or 503 to the request sent at `asked`. The part waits for a slot; `Room` decides how long.
    Refused { asked: Instant, until: Option<Instant> },
    /// An answer one connection has to judge. `refused`: it was this status (401, 403, 404 or 410), as from a link that
    /// ran out.
    Fallback { refused: Option<u16> },
    /// A part was answered several times with the whole file, or with a status that says nothing about the link.
    /// When bytes are saved behind the first gap, one byte asked for alone tells whether the server gives ranges at all.
    Unranged,
    /// The link's addresses are good for too few requests to compare them: from now on every answer has to prove itself
    /// (`Outcome::InOrder`).
    InOrder,
    /// An error the machine must hear about (storage, the local-network refusal).
    Fatal(Event),
    /// Out of retries.
    Exhausted,
    /// The download is no longer `Downloading`.
    Stopped,
    /// A mobile part: the connection broke, could not open, or the server said 408/5xx. Mobile parts never retry in
    /// place; the part goes back to the queue from its written position.
    MobileLost,
    /// A mobile part got 429 or 503: mobile data takes fewer connections for the rest of the run.
    MobileBusy { retry_after: Option<Duration> },
    /// A mobile part got an answer that would be a fallback on Wi-Fi: mobile data is off for this download. Nothing of
    /// that answer was written.
    MobileRefused,
    /// A share link's file address was refused (it ran out): the coordinator stops every part, keeps the layout and
    /// has the share link read again.
    Expired,
    /// A web page (or anything that isn't the file) came back for a part: every part stops and the layout is kept.
    Page,
    /// The site wants to check that a person is there, and sent that with this status.
    Check(u16),
    /// A taker that got no tail. The slow part never stopped, so nothing is lost.
    NotTaken(NotTaken),
}

impl SegEnd {
    /// Ends the split, or stops every part.
    fn ends_the_run(&self) -> bool {
        matches!(
            self,
            SegEnd::Fallback { .. }
                | SegEnd::Unranged
                | SegEnd::Expired
                | SegEnd::Page
                | SegEnd::Check(_)
                | SegEnd::Exhausted
                | SegEnd::Fatal(Event::LocalRedirect | Event::LanAddress)
        )
    }
}

enum NotTaken {
    /// The slow part had reached the tail by itself.
    Late,
    /// 429 or 503.
    Busy { retry_after: Option<Duration> },
    /// Any other answer than the range asked for, or none. The download may go on as it is and never need another
    /// request, so nothing is judged by it; no further tail is asked for in this run.
    Odd,
}

/// A task can issue several requests for the same part. Its first written
/// prefix proves service, but says nothing about a reconnect still opening.
struct WorkerPart {
    idx: AtomicUsize,
    request_from: AtomicU64,
    /// Times from `PartsShared::ms`, 0 for none. Since when the task waits for the server: cleared while it writes, waits
    /// for a limiter or rests before another try, since none of that is the server's silence.
    waiting_since: AtomicU64,
    /// When the last bytes came.
    heard: AtomicU64,
    /// How long the server took to answer the last request, in milliseconds.
    answer_ms: AtomicU64,
}

impl WorkerPart {
    fn new(idx: usize) -> Self {
        Self {
            idx: AtomicUsize::new(idx),
            request_from: AtomicU64::new(u64::MAX),
            waiting_since: AtomicU64::new(0),
            heard: AtomicU64::new(0),
            answer_ms: AtomicU64::new(0),
        }
    }

    /// The task waits for the server from now on, unless it did already.
    fn listen(&self, now: u64) {
        let _ = self.waiting_since.compare_exchange(0, now, Ordering::Relaxed, Ordering::Relaxed);
    }

    fn busy(&self) {
        self.waiting_since.store(0, Ordering::Relaxed);
    }

    fn heard_within(&self, now: u64, window: Duration) -> bool {
        let at = self.heard.load(Ordering::Relaxed);
        at > 0 && u128::from(now.saturating_sub(at)) <= window.as_millis()
    }

    fn silent(&self, now: u64, metered: bool) -> bool {
        let since = self.waiting_since.load(Ordering::Relaxed);
        let answer = self.answer_ms.load(Ordering::Relaxed);
        let patience = silence_patience((answer > 0).then(|| Duration::from_millis(answer)), metered);
        since > 0 && u128::from(now.saturating_sub(since)) >= patience.as_millis()
    }

    /// The current request has brought bytes and still does. Auto measures only while that holds for every connection: with a
    /// silent one among them, the one that replaces it would look like a gain from more connections.
    fn bringing(&self, layout: &[Segment], now: u64) -> bool {
        self.current_request_moved(layout) && self.heard_within(now, OTHERS_MOVE)
    }

    fn current_request_moved(&self, layout: &[Segment]) -> bool {
        layout.get(self.idx.load(Ordering::Relaxed))
            .is_some_and(|s| s.pos > self.request_from.load(Ordering::Relaxed))
    }
}

/// A free connection asks for the tail `mid..=end` of the part `from`.
struct Takeover {
    from: usize,
    mid: u64,
    end: u64,
    /// `Running::part` of the taker, set once the tail is its own.
    part: Arc<WorkerPart>,
}

impl Takeover {
    /// Judges the server's answer: the taker's own part, or why there is none.
    fn answered(self, shared: &PartsShared, reply: PartReply) -> Result<usize, NotTaken> {
        match reply {
            PartReply::Body => {
                let idx = shared.take_tail(self.from, self.mid, self.end).ok_or(NotTaken::Late)?;
                self.part.idx.store(idx, Ordering::Relaxed);
                Ok(idx)
            }
            PartReply::Refused { retry_after } => Err(NotTaken::Busy { retry_after }),
            _ => Err(NotTaken::Odd),
        }
    }
}

/// What the coordinator knows about a segment task, by tokio task id.
struct Running {
    /// The part it writes, or `NO_PART`.
    part: Arc<WorkerPart>,
    mobile: bool,
    started: Instant,
    /// Where the part stood when the task began.
    from: u64,
    abort: AbortHandle,
    /// The part's lane: its client goes back to the free lanes when the part ends (`spawn_part`).
    lane: Client,
}

/// Time out only the initial request of a trial. A server that answered
/// with Retry-After owns the delay, however long the worker stays idle.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Lane {
    Primary,
    Trial,
    Mobile,
    /// Nothing runs beside it, every byte before its part is on disk, and its answer is compared with the saved bytes on both
    /// sides (`Edges`).
    Alone,
}

impl Running {
    fn idx(&self) -> usize {
        self.part.idx.load(Ordering::Relaxed)
    }

    /// Bytes of the part were written since the task began, so the server took its request.
    fn moved(&self, layout: &[Segment]) -> bool {
        layout.get(self.idx()).is_some_and(|s| s.pos > self.from)
    }
}

/// Boost's side of one run.
struct MobileRun {
    client: Client,
    /// Parts that may run over mobile data at once: half the connections, 1 to 4, lowered by a 429 or 503 on mobile data. Never touches the Wi-Fi count.
    cap: usize,
    /// Nothing starts on mobile data before this.
    pause_until: Option<Instant>,
    /// Mobile data refused this download.
    off: bool,
}

/// A mobile part that stopped goes back to the queue from its written position. With `cut`, its unwritten rest
/// becomes a part of its own at the front of the queue (the tail rule): the old part ends where it was written, the
/// new one starts there, and the layout still tiles the file. Call only once the task that had the part has ended.
fn put_back(shared: &PartsShared, waiting: &mut VecDeque<usize>, idx: usize, cut: bool) {
    let mut g = shared.segs.lock();
    let s = g[idx].clone();
    if s.pos > s.end {
        return;
    }
    if cut && s.pos > s.start && s.end + 1 - s.pos >= MIN_PART_BYTES && g.len() < MAX_LAYOUT_PARTS {
        g[idx].end = s.pos - 1;
        g.push(Segment { start: s.pos, end: s.end, pos: s.pos });
        waiting.push_front(g.len() - 1);
    } else if !waiting.contains(&idx) {
        waiting.push_back(idx);
    }
}

/// A connection past the last proven count (`base`) is a trial, and no answer within `ROOM_ANSWER` counts as a refusal. One
/// that takes the place of a silent connection is not: the count does not grow.
fn next_lane(base: Option<usize>, open: usize, replacing: &mut usize) -> Lane {
    if *replacing > 0 {
        *replacing -= 1;
        return Lane::Primary;
    }
    if base.is_some_and(|b| open >= b) { Lane::Trial } else { Lane::Primary }
}

/// The server named a time for a range and it is not over. Whichever way the part came back to the queue (a pause, a part
/// set aside, a tail asked for once more), it is not asked for sooner.
fn hold_back(shared: &PartsShared, waiting: &mut VecDeque<usize>, deferred: &mut Vec<(usize, Instant)>, now: Instant) {
    if waiting.is_empty() || shared.refusals.lock().is_empty() {
        return;
    }
    let layout = shared.snapshot();
    waiting.retain(|&idx| {
        let until = shared.named_wait(layout[idx].pos, now);
        deferred.extend(until.map(|t| (idx, t)));
        until.is_none()
    });
}

/// Whether a run is over: no part and no taken tail set aside is left to ask for, no part has a task (`asking`: only a
/// taker, if anything), and that taker is dropped only once every part is written.
fn nothing_left(waiting: usize, aside: usize, asking: bool, tasks: usize, complete: impl FnOnce() -> bool) -> bool {
    waiting == 0 && aside == 0 && asking && (tasks == 0 || complete())
}

pub(super) enum Parts {
    Single,
    /// `fresh`: the part file has to be created and pre-allocated; otherwise it holds the saved offsets' bytes.
    Split { segs: Vec<Segment>, fresh: bool },
}

pub(super) enum PartsEnd {
    /// All bytes are in and the machine was told.
    Done,
    /// The machine was told, or the download was stopped from outside.
    Stop,
    /// Go on over one connection: `split_off` is set and the sidecar stands at the contiguous prefix.
    Fallback,
    /// A share link's file address was refused. The layout is saved as it is; read the share link again and split on.
    Expired,
    /// A part got a web page instead of the file. The layout is saved as it is and `split_off` is untouched, so a new
    /// link goes on splitting from every part's own offset.
    Page,
    /// The site sent a check in place of a part, with this status. The layout is saved as it is.
    Check(u16),
}

enum Outcome {
    AllDone,
    Fallback,
    /// A part got a 401, 403, 404 or 410, or a check. `refused_alone` finds out whether that is what the download itself
    /// gets, or only one connection more.
    Refused,
    /// It was one connection more: the parts go on one at a time.
    OneByOne,
    /// No address serves a comparison. Every part stops, and one connection fills the gaps in the order of the file.
    InOrder,
    Expired,
    Page,
    Check(u16),
    Event(Event),
    Stopped,
    Stalled,
}

/// How a download ends that is refused with nothing beside it: a missing file is that error, as over one connection, and
/// anything else waits for a new link. So does a 404 when the link came from a video-site read (`from_read`): some sites
/// answer that once a link has run out, and the app gets a fresh one from the page only for a download that waits.
fn refused_event(status: u16, from_read: bool) -> Event {
    if status == 404 && !from_read { Event::HttpFatal } else { Event::Auth }
}

// ---- the manager's side -----------------------------------------------------------------------------------------

impl Downloads {
    /// Between reports, check both throttles and every current request before using a throughput sample.
    fn can_sample_primary(
        &self,
        id: &str,
        shared: &PartsShared,
        now: Instant,
        layout: &[Segment],
        running: &HashMap<Id, Running>,
    ) -> bool {
        shared.resting.load(Ordering::Relaxed) == 0
            && shared.retry_until.lock().is_none_or(|t| t <= now)
            && shared.wait_ms.load(Ordering::Relaxed) == 0
            && layout.len() < MAX_LAYOUT_PARTS
            && running.values().all(|r| r.part.bringing(layout, shared.ms()))
            && self.global_down_bps().is_none()
            && self.inner.lock().records.get(id)
                .is_some_and(|r| r.state == State::Downloading && r.down_limit_bps == 0)
    }

    /// Decides between one connection and several, and cleans the sidecar for the one chosen. Blocking file IO.
    pub(super) fn choose_parts(&self, id: &str) -> Parts {
        let Some((folder, name, total, validator, resumable, parts_ok, split_off, requested)) = self.update(id, |r, _| {
            // A credited adoption is always a single prefix. Replanning from a
            // replaced checkpoint could shrink it and overwrite the proof before open.
            if publication::pending_adoption(r) { return None; }
            Some((
                PathBuf::from(&r.folder),
                r.name.clone(),
                r.size,
                r.validator.clone(),
                r.resumable,
                r.parts_ok,
                r.split_off,
                r.segments,
            ))
        }).flatten() else {
            return Parts::Single;
        };
        // A removable card is written in order, over one connection: a part far ahead makes FAT and exFAT fill the gap
        // before it with zeros first (`on_removable_card`). A split layout already held there goes on from its prefix.
        let card = on_removable_card(&folder);
        let facts = SplitFacts {
            requested,
            size: total,
            validator: validator.as_deref(),
            resumable,
            probe_ok: parts_ok,
            split_off,
        };
        let want = split_count(&facts).filter(|_| !card);
        // A record with no ETag or date (its first probe got a 206 with a total, or a new link was taken on the
        // strength of equal bytes) never starts a split: with no `If-Range`, every part would rest on the slice checks.
        // A split layout it already holds is kept: every segment that is complete stays, and the rest is fetched with a
        // plain `Range`, each 206 held to the saved total, and the whole is looked at again when it is finished.
        let keeps_layout = !card && validator.is_none() && layout_count(&facts).is_some();
        let side_path = sidecar_path(&folder, &name);
        let part_len = std::fs::metadata(part_path(&folder, &name)).map(|m| m.len()).unwrap_or(0);
        let side = Sidecar::load(&side_path);
        let side_matches = side.as_ref().map(|s| s.validator == validator && s.total == total).unwrap_or(false);

        if let (Some(mut s), true) = (side.clone(), side_matches) {
            if s.is_split() {
                let reuse = (want.is_some() || keeps_layout)
                    && matches!(total, Some(t) if part_len == t && valid_layout(&s.segments, t));
                if reuse {
                    return Parts::Split { segs: s.segments, fresh: false };
                }
                // Not splitting (any more): one connection continues from the bytes that are all there.
                s.collapse_to_prefix();
                // Before the record: a pause writes this count as one position once the record no longer lists parts.
                self.update(id, |r, _| r.held = s.held());
                if let Some((ticket, ())) = self.side_ticket(id, |_| ()) {
                    self.save_side(id, ticket, &s, &side_path);
                }
                return Parts::Single;
            }
            // A single-connection partial (an older build, or a fallback) is finished over one connection.
            if s.resume_offset() > 0 {
                return Parts::Single;
            }
        }
        match (want, total) {
            (Some(n), Some(t)) => Parts::Split { segs: plan_split(t, n), fresh: true },
            _ => Parts::Single,
        }
    }

    /// The saved ranges can't be used again, so the next request covers the refused ones too and waits for the last of their
    /// times. That wait stays in `Live` like the one of a refused download: a pause keeps it and a new network ends it.
    pub(super) async fn wait_for_refused_ranges(&self, id: &str) {
        let wait = self.update(id, |rec, live| {
            if rec.state != State::Downloading || live.task.as_ref().map(|t| t.id()) != tokio::task::try_id() {
                return None;
            }
            let (source, deadline) = live.split_deadline.clone()?;
            if source != target_key(&rec.url) || deadline.spent() {
                return None;
            }
            let all = deadline.for_one_connection();
            live.split_deadline = Some((source, all.clone()));
            live.bps = 0;
            live.stalled = true;
            Some(all)
        });
        if let Some(Some(deadline)) = wait {
            deadline.wait().await;
        }
    }

    /// Runs a split download until it is finished, stopped, or has to fall back to one connection. With
    /// `may_refresh`, a refused share link file address ends the run with `Expired` instead of a fallback.
    pub(super) async fn run_parts(
        self: &Arc<Self>,
        id: &str,
        client: &Client,
        segs: Vec<Segment>,
        fresh: bool,
        typed_host: &str,
        may_refresh: bool,
    ) -> PartsEnd {
        let Some((folder, name, total, validator, url, limit, has_direct, origin, piece, requested, redirected)) = self.update(id, |r, l| {
            (
                PathBuf::from(&r.folder),
                r.name.clone(),
                r.size,
                r.validator.clone(),
                sidecar_url(r),
                r.down_limit_bps,
                l.direct.is_some(),
                sidecar_origin(r),
                chunk_span(&r.url),
                r.segments,
                proven_target(r) != target_key(&r.url),
            )
        }) else {
            return PartsEnd::Stop;
        };
        // No validator is only for a layout that is already on disk (`choose_parts`); a fresh split needs one.
        let Some(total) = total else {
            return PartsEnd::Fallback;
        };
        if validator.is_none() {
            if fresh {
                return PartsEnd::Fallback;
            }
            // Nothing vouches for the file but the link itself: look at it first, at slices spread over every
            // range that is on disk, exactly as a single connection does before it resumes.
            let ranges = complete_ranges(&segs);
            loop {
                match self.recheck_bare(id, client, &ranges).await {
                    // A resume's look never reports a refusal (`recheck_bare`): the parts that follow judge it.
                    Recheck::Same | Recheck::Refused(_) => break,
                    Recheck::Differs => {
                        self.dispatch(id, Event::ValidatorChanged);
                        return PartsEnd::Stop;
                    }
                    // The link leads to a page now: every part stays where it is for a new link.
                    Recheck::Page => return PartsEnd::Page,
                    Recheck::Unreachable => {
                        if !self.transient(id, None).await {
                            return PartsEnd::Stop;
                        }
                    }
                }
            }
        }
        // Never turn a large plan or a saved layout with extra tails into one socket per range.
        let boost_client = self.boost_client(id);
        let mut segs = segs;
        let automatic = requested == 0;
        // Repartition only before the first write. Saved layouts, mobile traffic and
        // speed limits retain the original plan. The first four still have to earn each increase.
        let fast_start = automatic && fresh
            && validator.as_deref().is_some_and(strong_etag)
            && boost_client.is_none() && limit == 0 && self.global_down_bps().is_none();
        let conns = if fast_start && plans_wide(total, redirected) {
            segs = plan_split(total, MAX_PRIMARY as u32);
            MAX_PRIMARY
        } else {
            balance_startup(&mut segs, fast_start);
            primary_limit(segs.len(), requested as usize, boost_client.is_some())
        };
        if boost_client.is_some() && fresh && segs.len() < conns * 2 {
            // Leave work for the relay at 32 primary slots too. Larger plans already have a queue.
            let by_size = usize::try_from(total / MIN_PART_BYTES).unwrap_or(usize::MAX);
            let planned = (conns * 2).min(by_size);
            if planned > segs.len() {
                segs = plan_split(total, planned as u32);
            }
        }
        let weighted = fast_start && piece.is_none() && ShortTrial::weighted(&segs);
        let validator_key = validator.clone().unwrap_or_default();
        let side_path = sidecar_path(&folder, &name);
        let mut side = Sidecar::new(&url, &name, Some(total), validator).with_origin(origin);
        let zero = fresh.then(|| side.clone());
        let file = match tokio::task::block_in_place(|| self.open_parts_file(id, &folder, &name, total, held_of(&segs), zero)) {
            Ok(f) => f,
            Err(ev) => {
                self.dispatch(id, ev);
                return PartsEnd::Stop;
            }
        };
        let mobile_bytes = self
            .update(id, |_, live| {
                live.mobile_bytes.store(0, Ordering::Relaxed);
                live.mobile_bytes.clone()
            })
            .unwrap_or_default();
        let mut parts = PartsShared::new(file, segs, total, validator_key, limit, mobile_bytes);
        // Keep Auto at its original 4 MiB write-buffer budget even at 32 lanes.
        if automatic && conns > 8 {
            parts.write_block = if conns > AUTO_MAX as usize { WRITE_BUF_BYTES / 4 } else { WRITE_BUF_BYTES / 2 };
        }
        if weighted {
            parts.short_trial = Some(ShortTrial { ready: tokio::sync::Notify::new(), cancelled: AtomicBool::new(false) });
        }
        parts.refresh_direct = may_refresh && has_direct;
        parts.share = has_direct;
        parts.piece = piece;
        let start = parts.snapshot();
        // The parts go one at a time in the order of the file, and each answer proves itself (`Lane::Alone`). Never unset in a run. A
        // gap that was filled like that in an earlier run is closed like that: only its two ends tell whether its bytes belong there.
        let mut in_order = held_of(&start) > 0 && self.update(id, |r, _| {
            let mut targets = parts.targets.lock();
            match r.validator_target {
                Some(target) => targets.known.push(target),
                None => targets.old_address = Some(saved_address(r)),
            }
            let front = contiguous_prefix(&start);
            front > 0 && unproven_from(r).is_some_and(|from| from != front)
        }).unwrap_or(false);
        let shared = Arc::new(parts);
        let (done, receiver) = tokio::sync::watch::channel(Handoff::default());
        // Register before spawning. A network restart can detach this receiver without
        // an old worker putting it back when it finishes publishing a refusal.
        let Some(Some(carried)) = self.update(id, |r, live| {
            if r.state != State::Downloading || live.task.as_ref().map(|t| t.id()) != tokio::task::try_id() {
                return None;
            }
            let key = target_key(&r.url);
            let carried = live.split_deadline.take().filter(|(source, _)| *source == key)
                .map(|(_, old)| old.carried()).unwrap_or_default();
            live.split_deadline = Some((key, SplitDeadline(receiver)));
            live.parts = Some(shared.clone());
            live.opening = false;
            r.held = held_of(&shared.snapshot());
            Some(carried)
        }) else {
            return PartsEnd::Stop;
        };
        // They bind this run as they bound the last one, and a pause has to hand them on again.
        *shared.refused_until.lock() = carried.iter().map(|r| r.until).max();
        shared.refusals.lock().clone_from(&carried);
        let _guard = PartsGuard { dl: self.clone(), id: id.to_string(), shared: shared.clone() };
        // Drop our worker reference before the guard, so a finished split leaves no pending wait.
        let workers = Arc::new(SplitWorkers { shared: shared.clone(), done });
        // Kotlin keeps mobile data requested for as long as a download that Boost may help is running.
        let mut _want = boost_client.as_ref().map(|_| boost::Want::new());
        let mut mobile = boost_client.map(|client| {
            let slots = if automatic { AUTO_MOBILE } else { (conns / 2).clamp(1, 4) };
            MobileRun { client, cap: slots, pause_until: None, off: false }
        });
        // The layout is on disk before the first byte, so a crash at once still resumes per segment.
        if let Some(ev) = self.flush_parts(id, &shared, &mut side, &side_path) {
            self.sync_failed(id, ev);
            return PartsEnd::Stop;
        }

        let mut clock = StallClock::new(Instant::now());
        let mut tick = tokio::time::interval(REPORT_EVERY);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut checkpoint = Checkpoint::new(held_of(&side.segments));
        let mut last_report = Instant::now();
        let mut last_bytes = 0u64;
        let mut bps_smooth: f64 = 0.0;
        let mut limit = limit;
        // How many Wi-Fi connections the server takes: the plan, until a refusal lowers it.
        let mut room = Room::new(if automatic { conns.min(AUTO_START) } else { conns });
        // Set when the server refused the download itself: no Wi-Fi segment starts before the time it named. Kept over
        // a stall, which starts the parts again but asks the same server from the same address.
        let mut resume_at: Option<Instant> = None;
        // Whether a free connection may ask for the tail of a slow part, and from when. Without a validator nothing
        // proves one more answer is the same file, so no more are asked for than needed.
        let mut takeovers = !shared.validator.is_empty();
        let mut takeover_at = Instant::now();
        // The speed of the Wi-Fi connection that finished its part last.
        let mut free_speed = 0.0f64;
        // Each part's own speed, for the tail rule.
        let mut part_pos: Vec<u64> = Vec::new();
        let mut part_speed: Vec<f64> = Vec::new();
        let mut last_speed = Instant::now();
        // The server refused a part and then served one request alone: for the rest of the run one part at a time is asked
        // for, over Wi-Fi only. What it refuses now, it refuses the download.
        let mut one_by_one = false;
        // Per part: where it stood when its silent connection was replaced, and how often that happened there.
        let mut replaced: HashMap<usize, (u64, u32)> = HashMap::new();
        // `PartsShared::bytes` at the last stall. Only new bytes since then forgive it.
        let mut bytes_at_stall = 0u64;
        // Only refused ranges need storage. Each is owned by exactly one queue or worker, also when the parts start again.
        let mut deferred: Vec<(usize, Instant)> = Vec::new();

        // Free lanes, Wi-Fi then mobile: clients that ended parts gave back, each with its own connection pool.
        let mut lanes: [Vec<Client>; 2] = Default::default();
        let mut adaptive = (automatic && room.now < conns).then(|| {
            let mut slots = AdaptiveSlots::new(conns, Instant::now(), shared.bytes.load(Ordering::Relaxed));
            if !fast_start {
                slots.startup_until = slots.since;
            }
            slots
        });
        for r in &carried {
            room.carry(r.beside, r.until);
        }
        // Three checks before the first report for shorter layouts. Wide layouts
        // get one check halfway through each of the first two report periods.
        let short = conns == AUTO_MAX as usize;
        let first_check = if short { AUTO_WINDOW * 3 / 10 } else { REPORT_EVERY / 2 };
        let mut early_tick = Instant::now() + first_check;
        let mut short_trial = shared.short_trial.as_ref();
        loop {
            if in_order {
                one_by_one = true;
                adaptive = None;
                takeovers = false;
                (room.now, room.most) = (1, 1);
                mobile = None;
                _want = None;
            }
            let mut set: JoinSet<(usize, SegEnd)> = JoinSet::new();
            let mut running: HashMap<Id, Running> = HashMap::new();
            let (mut wifi_n, mut mobile_n) = (0usize, 0usize);
            // Queue only unfinished ranges so completed ones cannot skew mobile admission on resume.
            let mut waiting: VecDeque<usize> = shared.segs.lock().iter().enumerate()
                .filter_map(|(idx, s)| (s.pos <= s.end && deferred.iter().all(|d| d.0 != idx)).then_some(idx)).collect();
            // Parts whose mobile task was told to stop. Each goes back to the queue only once that task has ended, so
            // a part never has a Wi-Fi task and a mobile task writing at once.
            let mut stopped: HashSet<usize> = HashSet::new();
            // Of those, the ones whose connection went silent: its client is not used again.
            let mut silenced: HashSet<usize> = HashSet::new();
            // Silent Wi-Fi connections that have ended and whose place is still free.
            let mut replacing = 0usize;
            // Of those, the ones to cut at their written position (the tail rule).
            let mut cutting: HashSet<usize> = HashSet::new();
            // Taken tails the server did not give again, and parts out of tries. They wait until nothing else is left to do.
            let mut aside: Vec<usize> = Vec::new();
            // How often in a row a request with nothing beside it was refused: for a tail with nothing else left to do, or
            // for any part once there is only one connection.
            let mut refused_itself = 0u32;
            // A tail got a check with nothing else left to do, and is asked for once more.
            let mut tail_checked = false;
            // One periodic snapshot at a time. Drain it before any terminal
            // flush or change of layout owner.
            let mut saves: JoinSet<(Sidecar, Option<Event>)> = JoinSet::new();
            let outcome = 'run: loop {
                let now = Instant::now();
                deferred.retain(|&(idx, until)| {
                    if now < until { return true; }
                    waiting.push_back(idx);
                    false
                });
                if running.is_empty() && waiting.is_empty() && deferred.is_empty() {
                    waiting.extend(aside.drain(..));
                }
                if in_order {
                    let layout = shared.segs.lock();
                    waiting.make_contiguous().sort_unstable_by_key(|&idx| layout[idx].start);
                }
                // Last, as the steps above bring parts back that the server may have named a time for.
                hold_back(&shared, &mut waiting, &mut deferred, now);
                let ready = resume_at.is_none_or(|t| now >= t);
                if ready {
                    resume_at = None;
                }
                if ready {
                    // One in, one out: a free slot goes to the next waiting segment at once, lowest index first. That
                    // another connection was refused doesn't matter for a slot the server gives (`Room`).
                    while wifi_n < room.now {
                        let Some(idx) = waiting.pop_front() else { break };
                        let s = shared.segs.lock()[idx].clone();
                        if s.pos > s.end {
                            continue;
                        }
                        if in_order {
                            // The bytes before a gap prove its answer. So a range the server told to wait holds up those behind
                            // it, and no other.
                            let held_up = {
                                let layout = shared.segs.lock();
                                deferred.iter().any(|&(d, _)| layout[d].start < s.start)
                            };
                            // An older layout must not be saved after the one that goes with the mark.
                            if held_up || !saves.is_empty() {
                                waiting.push_front(idx);
                                break;
                            }
                            if let Some(ev) = self.mark_gap(id, &shared, &mut side, &side_path, s.pos) {
                                break 'run Outcome::Event(ev);
                            }
                        }
                        let base = adaptive.as_ref().filter(|_| room.next_try.is_none()).and_then(|a| a.trial).map(|(base, _, _)| base);
                        let lane = if in_order { Lane::Alone } else { next_lane(base, wifi_n, &mut replacing) };
                        self.spawn_part(&mut set, &mut running, id, client, &mut lanes, &workers, idx, typed_host, lane);
                        wifi_n += 1;
                    }
                    // After a refusal: one more than the server took, when it may have room again.
                    let limited = limit > 0 || self.global_down_bps().is_some();
                    if let Some(slots) = &mut adaptive {
                        slots.recover(&mut room, limited);
                    }
                    if room.now < room.most && !waiting.is_empty() {
                        let layout = shared.snapshot();
                        let moving = shared.resting.load(Ordering::Relaxed) == 0
                            && running.values().filter(|r| !r.mobile).all(|r| r.part.current_request_moved(&layout));
                        if (!automatic || !limited) && room.one_more(wifi_n, moving, now) {
                            // This deadline follows an admitted trial, never a refusal.
                            // A new 429/503 replaces it with the full server backoff.
                            if automatic {
                                room.next_try = Some(now + REPORT_EVERY);
                            }
                            while let Some(idx) = waiting.pop_front() {
                                if layout[idx].pos > layout[idx].end {
                                    continue;
                                }
                                self.spawn_part(&mut set, &mut running, id, client, &mut lanes, &workers, idx, typed_host, Lane::Trial);
                                wifi_n += 1;
                                break;
                            }
                        }
                    }
                }
                // Mobile slots are on top of the Wi-Fi ones and take from the other end of the queue, and only while
                // more parts wait than mobile parts run, so mobile data never takes the last parts from Wi-Fi.
                if let Some(m) = &mobile {
                    let open = !m.off
                        && boost::enabled()
                        && m.pause_until.is_none_or(|t| now >= t)
                        && boost::network_on()
                        && !boost::cap_hit();
                    while open && mobile_n < m.cap && waiting.len() > mobile_n {
                        let Some(idx) = waiting.pop_back() else { break };
                        let s = shared.segs.lock()[idx].clone();
                        if s.pos > s.end {
                            continue;
                        }
                        self.spawn_part(&mut set, &mut running, id, &m.client, &mut lanes, &workers, idx, typed_host, Lane::Mobile);
                        mobile_n += 1;
                    }
                }
                // Only a taker still waiting for its answer may be left once every part is written.
                let asking = running.values().all(|r| r.idx() == NO_PART);
                if nothing_left(waiting.len() + deferred.len(), aside.len(), asking, set.len(), || {
                    shared.segs.lock().iter().all(|s| s.pos > s.end)
                }) {
                    break Outcome::AllDone;
                }
                tokio::select! {
                    _ = async { if let Some(t) = short_trial { t.ready.notified().await; } }, if short_trial.is_some() => {
                        if let (Some(trial), Some(slots)) = (short_trial.take(), &mut adaptive) {
                            let layout = shared.snapshot();
                            if wifi_n == 8 && waiting.len() == 8 && resume_at.is_none() && limit == 0
                                && self.can_sample_primary(id, &shared, Instant::now(), &layout, &running)
                                && shared.replacement_deadline().is_none() && ShortTrial::live(&layout, shared.active())
                                && running.values().all(|r| !r.abort.is_finished())
                            {
                                // A lock wait must count against the measured rate and the original deadline.
                                let bytes = shared.bytes.load(Ordering::Relaxed);
                                let now = Instant::now();
                                if !trial.cancelled.load(Ordering::Acquire) {
                                    slots.sample_short(&mut room, now, early_tick, bytes);
                                }
                            }
                        }
                    }
                    _ = async { tokio::time::sleep_until(early_tick.into()).await },
                        if adaptive.as_ref().is_some_and(|slots| slots.starting(&room, early_tick)) => {
                        early_tick += if short { first_check } else { REPORT_EVERY };
                        let now = Instant::now();
                        if let Some(slots) = &mut adaptive {
                            if slots.starting(&room, now) && wifi_n == room.now && !waiting.is_empty()
                                && mobile.is_none() && resume_at.is_none() && limit == 0
                                && self.can_sample_primary(id, &shared, now, &shared.snapshot(), &running)
                            {
                                slots.sample(&mut room, now, shared.bytes.load(Ordering::Relaxed), true);
                            }
                        }
                    }
                    saved = saves.join_next(), if !saves.is_empty() => {
                        match saved {
                            Some(Ok((saved, None))) => side = saved,
                            Some(Ok((_, Some(ev)))) => break Outcome::Event(ev),
                            _ => break Outcome::Event(Event::StorageGone),
                        }
                    }
                    joined = set.join_next_with_id(), if !set.is_empty() => {
                        short_trial = None;
                        let (tid, res, was_taker) = match joined {
                            None => continue,
                            Some(Ok((tid, (start_idx, end)))) => (tid, Ok(end), start_idx == NO_PART),
                            Some(Err(e)) => (e.id(), Err(e), false),
                        };
                        let Some(info) = running.remove(&tid) else {
                            if res.is_err() {
                                break Outcome::Fallback;
                            }
                            continue;
                        };
                        if info.mobile {
                            mobile_n -= 1;
                        } else {
                            wifi_n -= 1;
                        }
                        let idx = info.idx();
                        let was_silent = silenced.remove(&idx);
                        if was_silent {
                            // The idle ones may have died the same way, so the next part opens a connection of its own.
                            lanes[usize::from(info.mobile)].clear();
                        } else {
                            lanes[usize::from(info.mobile)].push(info.lane.clone());
                        }
                        let was_stopped = stopped.remove(&idx);
                        let cut_it = cutting.remove(&idx);
                        // Bytes from before a reconnect cannot clear a sibling's refusal deadline.
                        let layout = shared.snapshot();
                        let moved = info.moved(&layout);
                        if !info.mobile && info.part.current_request_moved(&layout) {
                            if matches!(res, Ok(SegEnd::Done)) {
                                let now = Instant::now();
                                room.completed(info.started, now);
                                if let Some(slots) = &mut adaptive {
                                    let bytes = shared.bytes.load(Ordering::Relaxed);
                                    slots.sample_before_refill(&mut room, now, bytes, wifi_n, waiting.len(), || {
                                        mobile.is_none() && !was_taker && resume_at.is_none() && limit == 0
                                            && info.part.current_request_moved(&layout)
                                            && self.can_sample_primary(id, &shared, now, &layout, &running)
                                    });
                                }
                            }
                            room.served(Instant::now());
                        }
                        // The server refused the download itself, not one connection more.
                        let mut refused = false;
                        let end = match res {
                            Ok(end) => Some(end),
                            // Aborted by the coordinator: the part is only back in the queue now that its task is gone.
                            Err(e) if e.is_cancelled() && was_stopped => {
                                put_back(&shared, &mut waiting, idx, cut_it);
                                replacing += usize::from(was_silent && !info.mobile);
                                None
                            }
                            Err(_) => break Outcome::Fallback,
                        };
                        // Out of tries while another connection still brings bytes: the server is there. The part waits until the
                        // others are done and is asked for once more, and only then may it end the download.
                        if matches!(end, Some(SegEnd::Exhausted)) && running.values().any(|r| r.part.heard_within(shared.ms(), STALL_TICK)) {
                            aside.push(idx);
                            continue;
                        }
                        // A taken tail the server does not give again, whatever it sends instead: the download needed no
                        // request for it before the takeover. So it stops nobody and waits until the others are done, and
                        // is judged like any other part only then.
                        // In the order of the file it is a part like any other, since those behind it need its bytes.
                        let tail = !in_order && shared.is_taken(idx) && end.as_ref().is_some_and(SegEnd::ends_the_run);
                        if tail {
                            takeovers = false;
                            if !running.is_empty() || !waiting.is_empty() || !deferred.is_empty() {
                                aside.push(idx);
                                continue;
                            }
                            // The connections of the parts that are done are idle but open, and the refusal may be about them.
                            // Closed now, they are not beside the tail when it is asked for again.
                            lanes = [vec![client.clone()], Vec::new()];
                        }
                        if moved {
                            refused_itself = 0;
                        }
                        match end {
                            None => {}
                            Some(SegEnd::InOrder) => break Outcome::InOrder,
                            Some(SegEnd::Fallback { refused: Some(status) }) if tail || one_by_one => {
                                if refused_itself < TAIL_REFUSALS {
                                    waiting.push_back(idx);
                                    resume_at = Some(Instant::now() + backoff_delay(refused_itself, None, jitter()));
                                    refused_itself += 1;
                                } else {
                                    // The link ran out, or the file is gone. A plain connection would be refused as well,
                                    // so the split and every byte stay for a later try or a new link.
                                    let from_read = self.update(id, |rec, _| {
                                        rec.status = Some(status);
                                        rec.from_read
                                    });
                                    break Outcome::Event(refused_event(status, from_read.unwrap_or(false)));
                                }
                            }
                            Some(SegEnd::Done) if !info.mobile => {
                                let got = shared.segs.lock()[idx].pos.saturating_sub(info.from);
                                free_speed = got as f64 / info.started.elapsed().as_secs_f64().max(0.001);
                            }
                            Some(SegEnd::Done) => {}
                            Some(SegEnd::NotTaken(NotTaken::Late)) => takeover_at = Instant::now() + TAKEOVER_PAUSE,
                            Some(SegEnd::NotTaken(NotTaken::Busy { retry_after })) => {
                                refused = room.refused(wifi_n, info.started, retry_after, Instant::now());
                            }
                            Some(SegEnd::NotTaken(NotTaken::Odd)) => takeovers = false,
                            Some(SegEnd::Refused { asked, until }) => {
                                // The server took the others (or none): it stays at that many connections for now.
                                let now = Instant::now();
                                let retry_after = until.map(|t| t.saturating_duration_since(now));
                                if let Some(deadline) = until.filter(|t| *t > now) {
                                    deferred.push((idx, deadline));
                                } else {
                                    waiting.push_back(idx);
                                }
                                refused = room.refused(wifi_n, asked, retry_after, now);
                            }
                            // Other connections are at work, so this may be about one too many, which some servers answer with
                            // a 403. The others keep going and the count drops. Once nothing runs beside it, the same answer is
                            // judged below, so a link that ran out still ends the run then.
                            Some(SegEnd::Fallback { refused: Some(_) })
                                if !shared.share && running.values().any(|r| !r.mobile && r.idx() != NO_PART) =>
                            {
                                waiting.push_back(idx);
                                refused = room.refused(wifi_n, info.started, None, Instant::now());
                            }
                            Some(SegEnd::Fallback { refused: Some(_) }) if !shared.share => break Outcome::Refused,
                            Some(SegEnd::Fallback { .. }) => break Outcome::Fallback,
                            // Asked alone once already, or a share link's address: there is nothing more to find out. With no
                            // byte saved behind the first gap one connection loses nothing, and asking first could only
                            // wait for a server that refuses short ranges.
                            Some(SegEnd::Unranged) if one_by_one || shared.share || held_of(&layout) == contiguous_prefix(&layout) => {
                                break Outcome::Fallback
                            }
                            Some(SegEnd::Unranged) => break Outcome::Refused,
                            Some(SegEnd::Expired) => break Outcome::Expired,
                            // The original connection may finish while a broken taker waits
                            // to reconnect. Give its unexpected page the same single check
                            // alone as a tail set aside earlier. A queued retry has a real
                            // starting index, so a second page still ends the run.
                            Some(SegEnd::Page) if tail && was_taker => {
                                waiting.push_back(idx);
                                resume_at = Some(Instant::now() + backoff_delay(0, None, jitter()));
                            }
                            Some(SegEnd::Page) => break Outcome::Page,
                            // Nothing runs now, but the last other part may still have run when this tail was asked for,
                            // and then the check can be about the second connection.
                            Some(SegEnd::Check(_)) if tail && !one_by_one && !tail_checked => {
                                tail_checked = true;
                                waiting.push_back(idx);
                                resume_at = Some(Instant::now() + backoff_delay(0, None, jitter()));
                            }
                            // The site's word to one connection. Leaving the split over it would drop bytes for nothing.
                            Some(SegEnd::Check(status)) if tail || one_by_one => break Outcome::Check(status),
                            Some(SegEnd::Check(_)) => break Outcome::Refused,
                            Some(SegEnd::Fatal(ev)) => break Outcome::Event(ev),
                            Some(SegEnd::Exhausted) => break Outcome::Event(Event::Transient { attempts: MAX_ATTEMPTS }),
                            Some(SegEnd::Stopped) => break Outcome::Stopped,
                            Some(SegEnd::MobileLost) => {
                                if let Some(m) = mobile.as_mut() {
                                    // Slower while connects keep failing: asking a dead line every 5 s helps no one.
                                    m.pause_until = Some(m.pause_until.unwrap_or(now).max(Instant::now() + boost::lost_pause(MOBILE_LOST_PAUSE)));
                                }
                                put_back(&shared, &mut waiting, idx, cut_it);
                            }
                            Some(SegEnd::MobileBusy { retry_after }) => {
                                if let Some(m) = mobile.as_mut() {
                                    // Mobile data takes as many as are running now (at least one); Wi-Fi is untouched.
                                    m.cap = m.cap.min(mobile_n).max(1);
                                    let wait = if mobile_n == 0 {
                                        MOBILE_BUSY_PAUSE.max(retry_after.unwrap_or_default().min(Duration::from_secs(120)))
                                    } else {
                                        MOBILE_LOST_PAUSE
                                    };
                                    m.pause_until = Some(m.pause_until.unwrap_or(now).max(Instant::now() + wait));
                                }
                                put_back(&shared, &mut waiting, idx, cut_it);
                            }
                            Some(SegEnd::MobileRefused) => {
                                // Mobile data was refused, not the split: the download stays split and goes on over
                                // Wi-Fi. Remembered on disk, so no later run asks mobile data again.
                                if let Some(m) = mobile.as_mut() {
                                    m.off = true;
                                }
                                self.update(id, |rec, _| rec.boost_off = true);
                                self.save();
                                _want = None;
                                for r in running.values().filter(|r| r.mobile) {
                                    r.abort.abort();
                                    stopped.insert(r.idx());
                                }
                                put_back(&shared, &mut waiting, idx, false);
                            }
                        }
                        if refused {
                            if room.alone > MAX_ATTEMPTS {
                                break Outcome::Event(Event::Transient { attempts: MAX_ATTEMPTS });
                            }
                            let until = room.again(Instant::now());
                            resume_at = Some(resume_at.map_or(until, |t| t.max(until)));
                        }
                    },
                    _ = tick.tick() => {
                        let now = Instant::now();
                        let layout = shared.snapshot();
                        let held = held_of(&layout);
                        let bytes = shared.bytes.load(Ordering::Relaxed);
                        let delta = bytes.saturating_sub(last_bytes);
                        last_bytes = bytes;
                        let repeated = shared.repeated.swap(0, Ordering::Relaxed);
                        if delta + repeated > 0 {
                            clock.on_bytes(now, delta + repeated);
                        }
                        // Waiting out the server's Retry-After, tick by tick, is not a stall either.
                        let held_back = resume_at.is_some() || shared.retry_until.lock().is_some_and(|t| t > now)
                            || (running.is_empty() && !deferred.is_empty());
                        if held_back {
                            clock.excuse(last_report.elapsed(), now);
                        }
                        // Time the segments spent in our own limiters is nobody's stall.
                        let waited = shared.wait_ms.swap(0, Ordering::Relaxed);
                        if waited > 0 {
                            let live_tasks = u64::from(shared.active().max(1));
                            clock.excuse(Duration::from_millis(waited / live_tasks), now);
                        }
                        if !held_back && self.check_body_stall(id, limit, &mut clock, bytes > bytes_at_stall) {
                            break Outcome::Stalled;
                        }
                        let dt = last_report.elapsed().as_secs_f64().max(0.001);
                        last_report = Instant::now();
                        // Speed counts bytes off the wire, not bytes on disk: each part batches writes, so on a
                        // throttled link the written count stands still for seconds and then jumps. A slower blend
                        // (about 1 s) keeps a paced stream from flickering.
                        let inst = delta as f64 / dt;
                        bps_smooth = if bps_smooth == 0.0 { inst } else { bps_smooth * 0.75 + inst * 0.25 };
                        // Quiet parts show no speed, and the average starts over when bytes come back (17.v).
                        let quiet = clock.quiet(now);
                        if quiet >= SPEED_QUIET {
                            bps_smooth = 0.0;
                        }
                        let alive = self.update(id, |rec, live| {
                            rec.held = held;
                            live.bps = shown_speed(bps_smooth, quiet);
                            if held_back {
                                // Every part waits for the server's Retry-After.
                                live.stalled = true;
                            }
                            if delta > 0 {
                                live.stalled = false;
                                live.attempts = 0;
                                live.denied = 0;
                            }
                            limit = rec.down_limit_bps;
                            rec.state == State::Downloading
                        });
                        shared.set_limit(limit);
                        if alive != Some(true) {
                            break Outcome::Stopped;
                        }
                        if saves.is_empty() && checkpoint.due(held, Instant::now()) {
                            self.checkpoint_changes(id, &shared, &layout, &side, &side_path, &mut saves);
                        }
                        // Each part's own speed, from how far its written position moved.
                        let secs = last_speed.elapsed().as_secs_f64().max(0.001);
                        last_speed = Instant::now();
                        for (i, s) in layout.iter().enumerate() {
                            if i >= part_pos.len() {
                                part_pos.push(s.pos);
                                part_speed.push(0.0);
                                continue;
                            }
                            let moved = s.pos.saturating_sub(part_pos[i]) as f64 / secs;
                            part_speed[i] = part_speed[i] * 0.6 + moved * 0.4;
                            part_pos[i] = s.pos;
                        }
                        if mobile.is_some() {
                            // Boost switched off while mobile parts run: they stop, and their parts go back to Wi-Fi.
                            if !boost::enabled() {
                                for r in running.values().filter(|r| r.mobile) {
                                    r.abort.abort();
                                    stopped.insert(r.idx());
                                }
                            }
                            // Tail rule: nothing is left to start, Wi-Fi has a free slot, and a mobile part has more
                            // left than a few seconds at its own speed. Stop it and give its unwritten rest to Wi-Fi.
                            if waiting.is_empty() && wifi_n < room.now && resume_at.is_none() && cutting.is_empty() {
                                let slowest = running
                                    .values()
                                    .filter(|r| r.mobile && !stopped.contains(&r.idx()) && r.started.elapsed() >= TAIL_MIN_AGE)
                                    .filter_map(|r| {
                                        let s = layout.get(r.idx())?;
                                        let left = (s.end + 1).saturating_sub(s.pos);
                                        let speed = part_speed.get(r.idx()).copied().unwrap_or(0.0);
                                        (left >= MIN_PART_BYTES && left as f64 > TAIL_SECS * speed).then_some((left, r))
                                    })
                                    .max_by_key(|(left, _)| *left);
                                if let Some((_, r)) = slowest {
                                    r.abort.abort();
                                    stopped.insert(r.idx());
                                    cutting.insert(r.idx());
                                }
                            }
                        }
                        // The same between Wi-Fi connections: a free one asks for the tail of the part that would be
                        // done last, one at a time. Not while anything waits to ask again (a refusal, a broken
                        // connection), not before the server may be asked again, and not under a speed limit, which more
                        // requests can't get past.
                        let free = waiting.is_empty() && wifi_n < room.now && resume_at.is_none() && stopped.is_empty();
                        let calm = shared.resting.load(Ordering::Relaxed) == 0
                            && running.values().all(|r| r.idx() != NO_PART)
                            && layout.len() < MAX_LAYOUT_PARTS;
                        let welcome = room.next_try.is_none_or(|t| now >= t);
                        let limited = limit > 0 || self.global_down_bps().is_some();
                        if let Some(slots) = &mut adaptive {
                            // Never attribute mobile data, throttling or a retry to a change of Wi-Fi count.
                            let eligible = !limited && !held_back && waited == 0 && calm && mobile_n == 0
                                && wifi_n == room.now && (!waiting.is_empty() || room.now == slots.ceiling)
                                && running.values().all(|r| r.part.bringing(&layout, shared.ms()));
                            slots.sample(&mut room, now, bytes, eligible);
                        }
                        // One dead connection must not hold the end of the file until the sum of all parts stalls. Its task is told
                        // to stop, and the part is queued from its written position only once that task has ended.
                        if !limited && !held_back && !self.is_offline() {
                            let at = shared.ms();
                            let metered = self.metered.load(Ordering::Relaxed);
                            for (tid, r) in &running {
                                let idx = r.idx();
                                let Some(s) = layout.get(idx).filter(|s| s.pos <= s.end) else { continue };
                                if stopped.contains(&idx)
                                    || !r.part.silent(at, metered || r.mobile)
                                    || !running.iter().any(|(other, o)| other != tid && o.part.heard_within(at, OTHERS_MOVE))
                                {
                                    continue;
                                }
                                let tries = replaced.entry(idx).or_insert((s.pos, 0));
                                if tries.0 != s.pos {
                                    *tries = (s.pos, 0);
                                }
                                if tries.1 < MAX_REPLACED {
                                    tries.1 += 1;
                                    r.abort.abort();
                                    stopped.insert(idx);
                                    silenced.insert(idx);
                                }
                            }
                        }
                        // A connection just told to stop gives its part back in a moment, and that part comes first.
                        if takeovers && free && stopped.is_empty() && calm && welcome && !limited && now >= takeover_at {
                            let slowest = running
                                .values()
                                .filter(|r| !r.mobile && r.moved(&layout))
                                .filter_map(|r| {
                                    let s = layout.get(r.idx())?;
                                    let left = (s.end + 1).saturating_sub(s.pos);
                                    let speed = part_speed.get(r.idx()).copied().unwrap_or(0.0);
                                    let keep = wifi_tail_keep(r.started.elapsed(), left, speed, free_speed)?;
                                    Some((left as f64 / speed.max(1.0), r.idx(), s.pos + keep, s.end))
                                })
                                .max_by(|a, b| a.0.total_cmp(&b.0));
                            if let Some((_, from, mid, end)) = slowest {
                                let part = Arc::new(WorkerPart::new(NO_PART));
                                let take = Takeover { from, mid, end, part: part.clone() };
                                self.spawn_task(&mut set, &mut running, id, client, &mut lanes, &workers, part, mid, Some(take), typed_host, Lane::Primary);
                                wifi_n += 1;
                            }
                        }
                    }
                }
            };
            // A connection that brought bytes and is ended here (a stall) counts as served too, so an older refusal, which
            // was about one more beside it, says nothing about the next request.
            let layout = shared.snapshot();
            if running.values().any(|r| !r.mobile && r.part.current_request_moved(&layout)) {
                room.served(Instant::now());
            }
            // Every segment task is over before anything else happens: no late write can land after this.
            set.abort_all();
            while set.join_next().await.is_some() {}
            drop(set);
            let outcome = match saves.join_next().await {
                Some(Ok((saved, None))) => { side = saved; outcome }
                Some(Ok((_, Some(ev)))) => Outcome::Event(ev),
                Some(Err(_)) => Outcome::Event(Event::StorageGone),
                None => outcome,
            };

            // A fallback GET can cover every unfinished range. Wait only at this transition,
            // after all workers have joined. Independent ranges can run during normal retries.
            // A stall or an address that ran out keeps the ranges, and `hold_back` keeps the time of each refused one. So
            // the others wait only when nothing was served since the refusal, as after a pause.
            if matches!(outcome, Outcome::Fallback | Outcome::Refused | Outcome::Expired | Outcome::Stalled)
                || (matches!(outcome, Outcome::Page) && held_of(&layout) == 0)
            {
                let deadline = if matches!(outcome, Outcome::Expired | Outcome::Stalled) {
                    shared.handoff().until
                } else {
                    shared.replacement_deadline()
                };
                if let Some(until) = deadline.max(resume_at).filter(|t| *t > Instant::now()) {
                    // No report tick runs between joining the workers and starting the fallback.
                    self.update(id, |_, live| {
                        live.bps = 0;
                        live.stalled = true;
                    });
                    tokio::time::sleep_until(until.into()).await;
                }
            }

            let outcome = if matches!(outcome, Outcome::Refused) {
                // The bytes are saved first: asking can take a few seconds.
                if let Some(ev) = self.flush_parts(id, &shared, &mut side, &side_path) {
                    self.sync_failed(id, ev);
                    return PartsEnd::Stop;
                }
                self.update(id, |rec, _| rec.held = held_of(&shared.snapshot()));
                // A server may count the idle connections of the parts that are done, so they are closed first. The only lane
                // left is the client that asks alone: the parts then go on over the connection the server has just served.
                drop(running);
                lanes = [vec![client.clone()], Vec::new()];
                self.refused_alone(id, client, &shared, typed_host).await
            } else {
                outcome
            };

            match outcome {
                Outcome::AllDone => {
                    let snap = shared.snapshot();
                    if held_of(&snap) < total || snap.iter().any(|s| s.pos <= s.end) {
                        return self.fall_back(id, &shared, &mut side, &side_path);
                    }
                    self.update(id, |rec, _| {
                        rec.size = Some(total);
                        rec.held = total;
                    });
                    // Parts are always stitched from several answers.
                    self.finish_checked(id, client, &shared.file, true).await;
                    return PartsEnd::Done;
                }
                // One connection asks at once: a refused part was about one more beside those that are closed now. If the
                // server refuses this one too, `transient` gives it the whole break.
                Outcome::Fallback | Outcome::Refused => return self.fall_back(id, &shared, &mut side, &side_path),
                Outcome::OneByOne => {
                    one_by_one = true;
                    adaptive = None;
                    room = Room::new(1);
                    resume_at = None;
                    mobile = None;
                    _want = None;
                    shared.targets.lock().compared = None;
                    // The time the request alone took is no stall of the parts, and no time they had for their speed.
                    clock = StallClock::new(Instant::now());
                    tick.reset();
                    last_report = Instant::now();
                }
                // All parts have stopped, so nothing asked for before the change is judged by the rules after it. Each goes on from what
                // it has written. What a worker was told to wait for counts for the only connection too.
                Outcome::InOrder => {
                    in_order = true;
                    resume_at = resume_at.max(*shared.retry_until.lock());
                    lanes = [vec![client.clone()], Vec::new()];
                }
                Outcome::Expired => {
                    if let Some(ev) = self.flush_parts(id, &shared, &mut side, &side_path) {
                        self.sync_failed(id, ev);
                        return PartsEnd::Stop;
                    }
                    self.update(id, |rec, live| {
                        rec.held = held_of(&shared.snapshot());
                        live.bps = 0;
                    });
                    return PartsEnd::Expired;
                }
                // A fresh split with nothing written has no bytes to keep: one connection judges the page as any
                // first request does (not a file, nothing saved). Only for this run: the page says nothing about
                // whether the file can be split, so a later run (a new link, a Retry) may split again.
                Outcome::Page if held_of(&shared.snapshot()) == 0 => {
                    return self.fall_back_once(id, &shared, &mut side, &side_path)
                }
                Outcome::Page | Outcome::Check(_) => {
                    if let Some(ev) = self.flush_parts(id, &shared, &mut side, &side_path) {
                        self.sync_failed(id, ev);
                        return PartsEnd::Stop;
                    }
                    self.update(id, |rec, live| {
                        rec.held = held_of(&shared.snapshot());
                        live.bps = 0;
                    });
                    return match outcome {
                        Outcome::Check(status) => PartsEnd::Check(status),
                        _ => PartsEnd::Page,
                    };
                }
                Outcome::Event(ev) => {
                    // Also the way out of a periodic write whose sync failed: this one then fails with the same error.
                    if let Some(lost) = self.flush_parts(id, &shared, &mut side, &side_path) {
                        self.sync_failed(id, if matches!(ev, Event::Transient { .. }) { lost } else { ev });
                        return PartsEnd::Stop;
                    }
                    self.update(id, |rec, _| rec.held = held_of(&shared.snapshot()));
                    self.dispatch(id, ev);
                    return PartsEnd::Stop;
                }
                Outcome::Stopped => return PartsEnd::Stop,
                Outcome::Stalled => {
                    // A stall is often a network change (a Wi-Fi roam): the free lanes' idle connections may be half
                    // open and would each wait out the read timeout, so the next parts start on new ones.
                    lanes = Default::default();
                    bytes_at_stall = shared.bytes.load(Ordering::Relaxed);
                    if let Some(ev) = self.flush_parts(id, &shared, &mut side, &side_path) {
                        self.sync_failed(id, ev);
                        return PartsEnd::Stop;
                    }
                    self.update(id, |rec, _| rec.held = held_of(&shared.snapshot()));
                    if !self.stall_retry(id, Some(&mut clock)).await {
                        return PartsEnd::Stop;
                    }
                    if let Some(slots) = &mut adaptive {
                        slots.after_stall(&mut room, Instant::now(), shared.bytes.load(Ordering::Relaxed));
                    }
                    tick.reset();
                    last_report = Instant::now();
                }
            }
        }
    }

    /// The response body can block, and a tail worker can return without joining the main retry path.
    /// Publish the primary server's delay as soon as the headers arrive, before either can be cancelled. `from` is the
    /// first byte the request asked for.
    fn remember_split_delay(&self, shared: &PartsShared, from: u64, status: u16, headers: &Headers) -> Option<Instant> {
        if !asks_to_wait(status) {
            return None;
        }
        let delay = parse_retry_after(headers.retry_after.as_deref()).filter(|d| !d.is_zero())?;
        let until = Instant::now() + delay;
        let bytes_before = Some(shared.primary_bytes.load(Ordering::Relaxed));
        // Without this one, others the server refused at the same moment, those on mobile data and those that only wait
        // to ask again. Requests sent in one burst are refused together, and none of them was served.
        let refused = shared.turned_away.load(Ordering::Relaxed).max(1);
        let not_open = shared.mobile_active() + shared.resting.load(Ordering::Relaxed) + refused;
        let beside = shared.active().saturating_sub(not_open) as usize;
        #[cfg(test)]
        {
            let hook = self.inner.lock().before_refusal.take();
            if let Some(hook) = hook {
                hook(until);
            }
        }
        {
            let now = Instant::now();
            let mut refusals = shared.refusals.lock();
            refusals.retain(|r| r.until > now);
            refusals.push(Refusal { from, until, beside, bytes_before });
        }
        let mut latest = shared.refused_until.lock();
        *latest = (*latest).max(Some(until));
        Some(until)
    }

    /// A part got a 401, 403, 404 or 410, or a check. Some servers answer that to a connection too many, and then one
    /// connection goes on. Others mean the download: the sign-in ended, the address ran out, the file is gone, or the site
    /// wants to see a person. Giving up the split first would throw away every byte after the first gap, so with all parts
    /// stopped, and their idle connections closed, one byte is asked for where one connection would go on. A refusal of
    /// that is judged as over one connection: a 403 counts after three in a row, the others and a check at once. When the
    /// byte is served, the parts go on one at a time (`OneByOne`), or one plain connection takes the rest when no byte is
    /// saved behind the first gap.
    async fn refused_alone(self: &Arc<Self>, id: &str, client: &Client, shared: &PartsShared, typed_host: &str) -> Outcome {
        let at = contiguous_prefix(&shared.snapshot());
        loop {
            if self.state_of(id) != Some(State::Downloading) {
                return Outcome::Stopped;
            }
            let Some((builder, picker)) = self.build_part_get(id, client, at, at, &shared.validator) else {
                return Outcome::Stopped;
            };
            let mut wait = None;
            match send_following(client, builder, &picker).await {
                Err(e) => {
                    if let Some(r) = refusal(&e, typed_host) {
                        return Outcome::Event(refusal_event(r));
                    }
                }
                Ok(mut resp) => {
                    let status = resp.status().as_u16();
                    let mut headers = read_headers(resp.headers());
                    let until = self.remember_split_delay(shared, at, status, &headers);
                    session::mark_check(&mut resp, status, &mut headers).await;
                    if headers.check {
                        return Outcome::Check(status);
                    }
                    match judge_part(status, &headers, at, at, shared.total, &shared.validator) {
                        PartReply::Page => return Outcome::Page,
                        // Counted from the answer: looking at its page for a check can take seconds.
                        PartReply::Retry { .. } | PartReply::Refused { .. } => {
                            wait = until.map(|t| t.saturating_duration_since(Instant::now()));
                        }
                        PartReply::Fallback if matches!(status, 401 | 403 | 404 | 410) => {
                            let (denied, from_read) = self
                                .update(id, |rec, live| {
                                    rec.status = Some(status);
                                    live.denied += 1;
                                    (live.denied, rec.from_read)
                                })
                                .unwrap_or((3, false));
                            if status != 403 || denied >= 3 {
                                return Outcome::Event(refused_event(status, from_read));
                            }
                        }
                        PartReply::Body => {
                            // Served: the refusals before it say nothing about the next request.
                            self.update(id, |_, live| {
                                live.denied = 0;
                                live.attempts = 0;
                            });
                            // The byte is read, so the connection stays open for what is asked next.
                            let _ = tokio::time::timeout(STALL_TICK, resp.chunk()).await;
                            let behind_the_gap = held_of(&shared.snapshot()) > at;
                            return if behind_the_gap { Outcome::OneByOne } else { Outcome::Fallback };
                        }
                        PartReply::Fallback => return Outcome::Fallback,
                    }
                }
            }
            if !self.transient(id, wait).await {
                return Outcome::Stopped;
            }
            // The offline retry timer can expire before the server's delay.
            if let Some(until) = shared.replacement_deadline().filter(|t| *t > Instant::now()) {
                tokio::time::sleep_until(until.into()).await;
            }
        }
    }

    /// Starts one segment task and notes which network it is on.
    #[allow(clippy::too_many_arguments)]
    fn spawn_part(
        self: &Arc<Self>,
        set: &mut JoinSet<(usize, SegEnd)>,
        running: &mut HashMap<Id, Running>,
        id: &str,
        client: &Client,
        lanes: &mut [Vec<Client>; 2],
        workers: &Arc<SplitWorkers>,
        idx: usize,
        typed_host: &str,
        kind: Lane,
    ) {
        let from = workers.shared.segs.lock()[idx].pos;
        let part = Arc::new(WorkerPart::new(idx));
        self.spawn_task(set, running, id, client, lanes, workers, part, from, None, typed_host, kind);
    }

    /// `spawn_part` for a part, or for a `take` that has none yet. `from` is the first byte it asks for.
    #[allow(clippy::too_many_arguments)]
    fn spawn_task(
        self: &Arc<Self>,
        set: &mut JoinSet<(usize, SegEnd)>,
        running: &mut HashMap<Id, Running>,
        id: &str,
        client: &Client,
        lanes: &mut [Vec<Client>; 2],
        workers: &Arc<SplitWorkers>,
        part: Arc<WorkerPart>,
        from: u64,
        take: Option<Takeover>,
        typed_host: &str,
        kind: Lane,
    ) {
        // Each running part on a lane of its own, so parts never share one HTTP/2 connection (see `own_client`): a
        // client an ended part gave back (its idle connection and TLS session reused, which matters over Tor), else a
        // new one. At most as many lanes as parts run at once on that network.
        let mobile = kind == Lane::Mobile;
        let lane = lanes[usize::from(mobile)]
            .pop()
            .or_else(|| self.own_client(id, mobile))
            .unwrap_or_else(|| client.clone());
        let (me, id2, client2, sh, host) = (self.clone(), id.to_string(), lane.clone(), workers.clone(), typed_host.to_string());
        let idx = part.idx.load(Ordering::Relaxed);
        let worker = part.clone();
        let abort = set.spawn(async move { (idx, me.segment_loop(&id2, &client2, &sh.shared, &worker, take, &host, kind).await) });
        let task = abort.id();
        running.insert(task, Running { part, mobile, started: Instant::now(), from, abort, lane });
    }

    /// Splitting is over for this download, for good. The sidecar is cut down to the contiguous prefix, which the
    /// single connection resumes from under the usual rules.
    fn fall_back(self: &Arc<Self>, id: &str, shared: &PartsShared, side: &mut Sidecar, side_path: &Path) -> PartsEnd {
        self.fall_back_as(id, shared, side, side_path, true)
    }

    /// One connection for the rest of this run only: `split_off` stays as it was, so the next run may split again.
    fn fall_back_once(self: &Arc<Self>, id: &str, shared: &PartsShared, side: &mut Sidecar, side_path: &Path) -> PartsEnd {
        self.fall_back_as(id, shared, side, side_path, false)
    }

    fn fall_back_as(
        self: &Arc<Self>,
        id: &str,
        shared: &PartsShared,
        side: &mut Sidecar,
        side_path: &Path,
        for_good: bool,
    ) -> PartsEnd {
        let prefix = contiguous_prefix(&shared.snapshot());
        let alive = self.update(id, |rec, live| {
            if for_good {
                rec.split_off = true;
            }
            rec.held = prefix;
            live.bps = 0;
        });
        if alive.is_none() {
            return PartsEnd::Stop;
        }
        let Some((ticket, ())) = self.side_ticket(id, |_| ()) else { return PartsEnd::Stop };
        let synced = tokio::task::block_in_place(|| {
            let synced = self.sync_bytes(id, || shared.file.sync_data());
            // When the sync fails, or there is none here, only what the older record claims is known to be on storage. That
            // record is cut to its own prefix, not left split: the single connection that follows reads a split record as
            // offset 0.
            let pos = match synced {
                Ok(Synced::OnStorage) => prefix,
                _ => Sidecar::load(side_path)
                    .filter(|old| old.validator == side.validator && old.total == side.total)
                    .map_or(0, |old| old.contiguous_prefix().min(prefix)),
            };
            side.segments = vec![Segment { start: 0, end: shared.total.saturating_sub(1), pos }];
            // Skipped when an event ran meanwhile: a split layout left on disk is collapsed to the same prefix at the
            // next start, since `split_off` (or this run's fallback) means no split is reused.
            self.save_side(id, ticket, side, side_path);
            synced
        });
        // The flag is saved, so a restart does not try to split again.
        if for_good {
            self.save();
        }
        // The one connection that follows would go on in this run, where no sync counts any more.
        if let Err(ev) = synced {
            self.sync_failed(id, ev);
            return PartsEnd::Stop;
        }
        PartsEnd::Fallback
    }

    /// A paced part can spend many ticks filling a write buffer or waiting for Retry-After.
    /// Compare the entire layout, since moving a boundary need not change the total held.
    /// Stop and final flushes always go through the unconditional path.
    fn checkpoint_changes(
        self: &Arc<Self>, id: &str, shared: &Arc<PartsShared>, layout: &[Segment], side: &Sidecar, path: &Path,
        saves: &mut JoinSet<(Sidecar, Option<Event>)>,
    ) {
        if layout == side.segments || !saves.is_empty() { return; }
        // Capture the generation before the snapshot. A delayed worker must
        // never acquire the ticket belonging to a later pause or restart.
        let Some((ticket, ())) = self.side_ticket(id, |_| ()) else { return };
        let (manager, key, parts) = (self.clone(), id.to_owned(), shared.clone());
        let (mut copy, path) = (side.clone(), path.to_owned());
        saves.spawn_blocking(move || {
            let error = manager.sync_parts(&key, &parts, &mut copy, &path, ticket);
            (copy, error)
        });
    }

    /// Saves the layout of a split run, once its bytes are on storage. When they can't be put there the older record stays,
    /// and what comes back is the event to stop with (`sync_failed`).
    fn flush_parts(&self, id: &str, shared: &PartsShared, side: &mut Sidecar, path: &Path) -> Option<Event> {
        let (ticket, ()) = self.side_ticket(id, |_| ())?;
        tokio::task::block_in_place(|| self.sync_parts(id, shared, side, path, ticket))
    }

    fn sync_parts(&self, id: &str, shared: &PartsShared, side: &mut Sidecar, path: &Path, ticket: u64) -> Option<Event> {
        // Snapshot first, then sync: a position only advances after its bytes are written, so every byte the
        // snapshot claims is on disk once sync_data succeeds. Syncing first could record bytes written after it.
        let segments = shared.snapshot();
        match self.sync_bytes(id, || shared.file.sync_data()) {
            Ok(Synced::OnStorage) => {
                side.segments = segments;
                if !self.save_side(id, ticket, side, path) {
                    // Retry publication even if no further bytes arrive.
                    side.segments.clear();
                }
                None
            }
            Ok(Synced::NoSyncHere) => None,
            Err(ev) => Some(ev),
        }
    }

    /// The ranged GET of one segment, with the same headers as every other request of the download.
    fn build_part_get(
        &self,
        id: &str,
        client: &Client,
        start: u64,
        end: u64,
        validator: &str,
    ) -> Option<(reqwest::RequestBuilder, CookiePicker)> {
        self.update(id, |rec, live| {
            let hdrs = super::LinkHeaders::from_live(live);
            let url = super::target_url(rec, live);
            let mut b = hdrs.apply(client.get(url.as_str()).header(ACCEPT_ENCODING, "identity"), url.as_str());
            if let Some((u, p)) = super::bytes_auth(live) {
                b = b.basic_auth(u, Some(p));
            }
            let b = match HeaderValue::from_str(validator) {
                Ok(_) if validator.is_empty() => b.header(RANGE, format!("bytes={start}-{end}")),
                Ok(v) => b.header(RANGE, format!("bytes={start}-{end}")).header(IF_RANGE, v),
                // Cannot happen (it came from a header), and without a range the answer is a 200: a fallback.
                Err(_) => b,
            };
            (b, hdrs.picker(url.as_str()))
        })
    }

    /// One failed attempt of a segment: wait the backoff, say whether to go on. Offline does not use up tries.
    async fn part_retry(&self, shared: &PartsShared, attempts: &mut u32, retry_after: Option<Duration>) -> bool {
        // While a sender sleeps it cannot supply current evidence, even if the next request is far off.
        if let Some(trial) = &shared.short_trial {
            trial.cancelled.store(true, Ordering::Release);
        }
        let _resting = Resting::new(&shared.resting);
        // The worker can be cancelled by a sibling. Its replacement still covers these bytes.
        if let Some(delay) = retry_after.filter(|d| !d.is_zero()) {
            let mut deadline = shared.retry_until.lock();
            *deadline = (*deadline).max(Some(Instant::now() + delay));
        }
        if self.is_offline() {
            tokio::time::sleep(Duration::from_secs(2).max(retry_after.unwrap_or_default())).await;
            return true;
        }
        let n = *attempts;
        *attempts += 1;
        if n >= MAX_ATTEMPTS {
            return false;
        }
        tokio::time::sleep(backoff_delay(n, retry_after, jitter())).await;
        true
    }

    /// May bytes from this target join the file? It gave the saved ETag and size, but a tag vouches for one address only, so
    /// the bytes on disk are compared with a target that is new to this run, once. Mobile data never compares: a part that
    /// ended at another target there goes back to Wi-Fi. `Err` says how the part ends, or `None` when it asks the link again.
    /// `attempts`: how often in a row it did that.
    async fn part_target(
        &self, id: &str, client: &Client, shared: &PartsShared, actual: &str, mobile: bool, attempts: u32,
    ) -> Result<(), Option<SegEnd>> {
        let asked = self.update(id, |r, live| (response_target(r, live, actual), safe_url(response_url(r, live, actual))));
        let Some((key, address)) = asked else {
            return Err(Some(SegEnd::Stopped));
        };
        if shared.targets.lock().known.contains(&key) {
            return Ok(());
        }
        let _resting = Resting::new(&shared.resting);
        if mobile {
            let since = Instant::now();
            let open = || {
                let targets = shared.targets.lock();
                targets.known.is_empty() && targets.old_address.is_none()
            };
            while open() && since.elapsed() < MOBILE_TARGET_WAIT {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
        // A part on mobile data has nothing to wait for here, and a comparison can take a minute.
        let _turn = if mobile { None } else { Some(shared.comparing.lock().await) };
        let first = {
            let mut targets = shared.targets.lock();
            if targets.known.contains(&key) {
                return Ok(());
            }
            let first = match &targets.old_address {
                Some(old) => *old == address,
                None => targets.known.is_empty(),
            };
            if first {
                targets.old_address = None;
                targets.known.push(key);
            } else if mobile {
                return Err(Some(SegEnd::MobileRefused));
            } else if targets.compared.is_some_and(|n| n >= MAX_COMPARED) {
                return Err(Some(SegEnd::InOrder));
            }
            first
        };
        if !first {
            // Another target was first and has not written yet: wait for its bytes, since nothing else can tell.
            let since = Instant::now();
            let ranges = loop {
                let ranges = complete_ranges(&shared.snapshot());
                if !ranges.is_empty() {
                    break ranges;
                }
                if since.elapsed() >= TARGET_WAIT {
                    return Err(None);
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            };
            let found = self.compare_target(id, client, &ranges, actual).await;
            let offline = self.is_offline();
            if matches!(found, Recheck::Unreachable) {
                return Err((attempts >= MAX_UNREACHED && !offline).then_some(SegEnd::InOrder));
            }
            let mut targets = shared.targets.lock();
            if let Some(compared) = &mut targets.compared {
                *compared += 1;
            }
            match found {
                Recheck::Same => {}
                Recheck::Differs => return Err(Some(SegEnd::Fatal(Event::ValidatorChanged))),
                _ if offline => return Err(None),
                // The signed address ran out meanwhile: the link gives a fresh one. Twice in a row means that no address of this
                // link has a request left for it, and asking on would never end.
                _ => {
                    targets.unanswered += 1;
                    return Err((targets.unanswered >= MAX_UNANSWERED).then_some(SegEnd::InOrder));
                }
            }
            targets.unanswered = 0;
            targets.old_address = None;
            targets.known.push(key);
        }
        self.update(id, |r, _| r.validator_target = Some(key));
        Ok(())
    }

    /// Reads the saved bytes on both sides of `pos..=end`.
    fn edges(&self, id: &str, shared: &PartsShared, pos: u64, end: u64) -> io::Result<Edges> {
        let ranges = complete_ranges(&shared.snapshot());
        let long = |r: &(u64, u64)| (r.1 - r.0).min(OVERLAP_SLICE);
        let before = ranges.iter().find(|r| r.1 == pos).map_or(0, long);
        let after = ranges.iter().find(|r| r.0 == end + 1).map_or(0, long);
        let Some(part) = self.update(id, |r, _| part_path(Path::new(&r.folder), &r.name)) else {
            return Ok(Edges::default());
        };
        tokio::task::block_in_place(|| {
            Ok(Edges { before: read_local(&part, pos - before, before)?, after: read_local(&part, end + 1, after)? })
        })
    }

    /// The gap at `pos` is about to be filled, and there are bytes behind it. An answer is compared with the bytes before it only, until the last one reaches
    /// those behind the gap, so up to then no address vouches for what comes (`unproven`). That is saved before the first byte, and
    /// so it also holds after a pause, a new link, or when Android has closed Maglev. The layout is saved first: the bytes before the
    /// mark are then always proven ones. An event is the reason to stop.
    fn mark_gap(&self, id: &str, shared: &PartsShared, side: &mut Sidecar, path: &Path, pos: u64) -> Option<Event> {
        let marked = self.update(id, |r, _| unproven_from(r))?;
        let behind = complete_ranges(&shared.snapshot()).iter().any(|r| r.0 > pos);
        if !behind || marked.is_some_and(|from| from <= pos) {
            return None;
        }
        if let Some(ev) = self.flush_parts(id, shared, side, path) {
            return Some(ev);
        }
        // A mark behind the gap says nothing about what is before it.
        let from = if marked.is_some() { 0 } else { pos.min(side.contiguous_prefix()) };
        self.update(id, |r, _| r.validator_target = Some(unproven(from)));
        (!self.save()).then_some(Event::StorageGone)
    }

    /// The bytes of a gap without a mark come from `source`, so nothing is on disk behind it, and `source` had the bytes before it:
    /// from now on that address vouches for the file. Saved before its first byte, or the address from before could add to it
    /// without a comparison after a kill. False when it can't be saved.
    fn follow(&self, id: &str, source: &str) -> bool {
        let changed = self.update(id, |r, live| {
            let key = Some(response_target(r, live, source));
            let other = unproven_from(r).is_none() && r.validator_target != key;
            if other {
                r.validator_target = key;
            }
            other
        });
        changed != Some(true) || self.save()
    }

    /// The answer for part `idx` has other bytes than the file. What nothing vouched for goes with it, back to where its gap began,
    /// so what stays on disk is from one file.
    fn drop_unproven(&self, id: &str, shared: &PartsShared, idx: usize) {
        let Some(Some(from)) = self.update(id, |r, _| unproven_from(r)) else { return };
        let mut segs = shared.segs.lock();
        let last = segs[idx].end;
        for s in segs.iter_mut().filter(|s| s.end >= from && s.end <= last) {
            s.pos = s.pos.min(s.start.max(from));
        }
    }

    /// The global limit is the session's limiter, shared with torrents and every other segment.
    async fn throttle_global(&self, shared: &PartsShared, len: usize) {
        let (Some(session), Some(bps)) = (self.session.as_ref(), self.global_down_bps()) else {
            return;
        };
        let step_max = bps.get().min(16 * 1024) as usize;
        let waiting_since = Instant::now();
        let mut left = len;
        while left > 0 {
            let n = left.min(step_max.max(1));
            if let Some(nz) = NonZeroU32::new(n as u32) {
                let _ = session.ratelimits.prepare_for_download(nz).await;
            }
            left -= n;
        }
        shared.add_wait(waiting_since.elapsed());
    }

    /// The per-download limit, against the bytes of all segments together.
    async fn pace_parts(&self, shared: &PartsShared, len: u64) {
        let wait = shared.reserve_bytes(len);
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
            shared.add_wait(wait);
        }
    }

    /// One segment: request its remaining range, write the body at its offsets, retry what is retryable. With `take`,
    /// `idx` is no part yet: the first request asks for the tail, and only its answer makes the task a segment's.
    #[allow(clippy::too_many_arguments)]
    async fn segment_loop(
        self: &Arc<Self>,
        id: &str,
        client: &Client,
        shared: &Arc<PartsShared>,
        part: &WorkerPart,
        mut take: Option<Takeover>,
        typed_host: &str,
        kind: Lane,
    ) -> SegEnd {
        let mobile = kind == Lane::Mobile;
        let mut trial = kind == Lane::Trial;
        let mut idx = part.idx.load(Ordering::Relaxed);
        let _live = ActiveTick::new(shared);
        let _mobile = mobile.then(|| MobileTick::new(shared));
        let mut attempts = 0u32;
        let mut unranged = 0u32;
        loop {
            let (part_end, mut pos) = match &take {
                Some(t) => (t.end, t.mid),
                None => {
                    let g = shared.segs.lock();
                    (g[idx].end, g[idx].pos)
                }
            };
            if pos > part_end {
                return SegEnd::Done;
            }
            let end = match shared.piece {
                None => part_end,
                Some(piece) => part_end.min(pos.saturating_add(piece - 1)),
            };
            if self.state_of(id) != Some(State::Downloading) {
                return SegEnd::Stopped;
            }
            let in_order = kind == Lane::Alone;
            let edges = if in_order {
                match self.edges(id, shared, pos, end) {
                    Ok(edges) => edges,
                    Err(e) => return SegEnd::Fatal(storage_event(&e)),
                }
            } else {
                Edges::default()
            };
            // Only the front of the file has nothing before it to compare.
            if in_order && edges.before.is_empty() && pos > 0 {
                return SegEnd::Fallback { refused: None };
            }
            let (ask_from, ask_to) = (pos - edges.before.len() as u64, end + edges.after.len() as u64);
            let Some((builder, picker)) = self.build_part_get(id, client, ask_from, ask_to, &shared.validator) else {
                return SegEnd::Stopped;
            };
            // Publish the new baseline before asking. It remains in force even
            // after a refusal until the coordinator has collected this worker.
            if let Some(trial) = &shared.short_trial {
                if part.request_from.load(Ordering::Relaxed) != u64::MAX {
                    trial.cancelled.store(true, Ordering::Release);
                }
            }
            part.request_from.store(pos, Ordering::Relaxed);
            let asked = Instant::now();
            // A trial and a taker have their own limit for the answer.
            if !trial && take.is_none() {
                part.listen(shared.ms());
            }
            let answer = send_following(client, builder, &picker);
            let answer = match &take {
                None if std::mem::take(&mut trial) => match tokio::time::timeout(ROOM_ANSWER, answer).await {
                    Ok(response) => response,
                    Err(_) => return SegEnd::Refused { asked, until: None },
                },
                None => answer.await,
                Some(_) => match tokio::time::timeout(TAKEOVER_ANSWER, answer).await {
                    Ok(Ok(r)) => Ok(r),
                    Ok(Err(_)) | Err(_) => return SegEnd::NotTaken(NotTaken::Odd),
                },
            };
            part.busy();
            let mut resp = match answer {
                Ok(r) => {
                    // Only an answer says how fast the server is. A connection refused at once does not.
                    part.answer_ms.store((asked.elapsed().as_millis() as u64).max(1), Ordering::Relaxed);
                    r
                }
                Err(e) => {
                    // A mobile part never retries in place: Wi-Fi will tell the truth about the link.
                    if mobile {
                        return SegEnd::MobileLost;
                    }
                    if let Some(r) = refusal(&e, typed_host) {
                        return SegEnd::Fatal(refusal_event(r));
                    }
                    if !self.part_retry(shared, &mut attempts, None).await {
                        return SegEnd::Exhausted;
                    }
                    continue;
                }
            };
            let status = resp.status().as_u16();
            let mut headers = read_headers(resp.headers());
            // Counted before the refusal is noted, so the last of several refused together sees only those still served.
            let turned_away = (!mobile && asks_to_wait(status))
                .then(|| Resting::new(&shared.turned_away));
            let until = if mobile { None } else { self.remember_split_delay(shared, pos, status, &headers) };
            // A share link's file address that is refused, gone or answers a page has usually run out: every part
            // stops and the share link is read again, instead of leaving the split for good.
            if take.is_none() && shared.refresh_direct && direct_ran_out(status, &headers) {
                return SegEnd::Expired;
            }
            // Before the status is judged: some sites send their check as a 503 or a 429, and that never ends by waiting.
            // A taker's answer is judged by nobody, so the slow part it would help goes on.
            if take.is_none() && !shared.share {
                session::mark_check(&mut resp, status, &mut headers).await;
                if headers.check {
                    // Mobile data has another address, so its check says nothing about the download over Wi-Fi.
                    return if mobile { SegEnd::MobileRefused } else { SegEnd::Check(status) };
                }
            }
            let mut reply = judge_part(status, &headers, ask_from, ask_to, shared.total, &shared.validator);
            if !in_order && matches!(reply, PartReply::Body) && !shared.validator.is_empty() {
                let target = resp.url().as_str().to_owned();
                match self.part_target(id, client, shared, &target, mobile, attempts).await {
                    Ok(()) => {}
                    // The tail it asked for still belongs to the slow part, so whatever it met stops nothing.
                    Err(_) if take.is_some() => return SegEnd::NotTaken(NotTaken::Odd),
                    Err(Some(end)) => return end,
                    Err(None) => {
                        drop(resp);
                        if !self.part_retry(shared, &mut attempts, None).await {
                            return SegEnd::Exhausted;
                        }
                        continue;
                    }
                }
            }
            if let Some(t) = take.take() {
                match t.answered(shared, reply) {
                    Ok(part) => (idx, reply) = (part, PartReply::Body),
                    Err(why) => return SegEnd::NotTaken(why),
                }
            }
            match reply {
                PartReply::Body => {}
                // Mobile data answering with a page (a carrier's portal) is mobile data refused, not the link gone.
                PartReply::Page if mobile => return SegEnd::MobileRefused,
                PartReply::Page => return SegEnd::Page,
                PartReply::Fallback if mobile => return SegEnd::MobileRefused,
                // One node of many may ignore `Range` or fail in its own way. Nothing of that answer is written, so the
                // part is asked for again before the split, and every byte behind its first gap, is given up.
                PartReply::Fallback if status != 206 && !matches!(status, 401 | 403 | 404 | 410) => {
                    drop(resp);
                    unranged += 1;
                    if unranged > UNRANGED_RETRIES {
                        return SegEnd::Unranged;
                    }
                    if !self.part_retry(shared, &mut attempts, None).await {
                        return SegEnd::Exhausted;
                    }
                    continue;
                }
                PartReply::Fallback => {
                    return SegEnd::Fallback { refused: matches!(status, 401 | 403 | 404 | 410).then_some(status) };
                }
                PartReply::Retry { .. } if mobile => return SegEnd::MobileLost,
                PartReply::Retry { retry_after } => {
                    // From here on it counts as resting.
                    drop(turned_away);
                    if !self.part_retry(shared, &mut attempts, retry_after).await {
                        return SegEnd::Exhausted;
                    }
                    continue;
                }
                // Refused: give the turn back to the coordinator, which knows whether another connection is at work.
                PartReply::Refused { retry_after } if mobile => return SegEnd::MobileBusy { retry_after },
                PartReply::Refused { .. } => return SegEnd::Refused { asked, until },
            }
            // The body is collected per connection and written in blocks up to 512 KiB. `segs[idx].pos` (what the sidecar, the
            // progress sum and the contiguous prefix read) moves only to `wb.written()`, after a write returned Ok,
            // so no persisted position is ever ahead of the part file. `pos` below is that written position.
            // The part may lose its tail to a free connection while the body comes in: `end` stays what this request
            // asked for, and a write covers only what the part still owns.
            let request_start = pos;
            let source = resp.url().as_str().to_owned();
            // With nothing on disk behind the gap the file follows this address, once the bytes before the gap were equal.
            let mut follows = in_order;
            // The next byte the answer brings, and the last one of the range.
            let mut at = ask_from;
            let mut closing = [0u8; 1];
            let mut wb = WriteBuf::with_block(pos, end - pos + 1, shared.write_block);
            let mut write = |b: &[u8], off: u64| {
                let own = shared.claim(idx, off, b.len());
                tokio::task::block_in_place(|| write_all_at(&shared.file, &b[..own], off))
            };
            let stored = loop {
                part.listen(shared.ms());
                // Held bytes are written well before the coordinator can end this task for its silence: what only the task
                // has is lost with it, and would be fetched again.
                let quiet = if wb.received() > wb.written() { HELD_QUIET } else { STALL_TICK };
                let chunk = match tokio::time::timeout(quiet, resp.chunk()).await {
                    Ok(Ok(Some(c))) => {
                        part.busy();
                        part.heard.store(shared.ms(), Ordering::Relaxed);
                        c
                    }
                    Ok(Ok(None)) | Ok(Err(_)) => break wb.flush(&mut write),
                    Err(_) => {
                        // Nothing for a while: the coordinator's stall rule judges the sum. Held bytes go to
                        // disk now, so a quiet link does not sit on them and a pause finds them written.
                        let flushed = wb.flush(&mut write);
                        publish(shared, idx, &wb, &mut pos, mobile);
                        if let Err(e) = flushed {
                            break Err(e);
                        }
                        if self.state_of(id) != Some(State::Downloading) {
                            return SegEnd::Stopped;
                        }
                        // A connection that went silent may have lost the tail it was silent about.
                        if pos > shared.segs.lock()[idx].end {
                            return SegEnd::Done;
                        }
                        continue;
                    }
                };
                let len = chunk.len() as u64;
                // More than the range asked for: not the server we probed. The held bytes are dropped.
                if at.saturating_add(len) > ask_to.saturating_add(1) {
                    return if mobile {
                        SegEnd::MobileRefused
                    } else {
                        SegEnd::Fallback { refused: None }
                    };
                }
                // Counted before the speed limit and the write, which can hold a chunk for seconds: one that came before a
                // refusal must not look as if the server went on serving after it.
                if !mobile {
                    shared.primary_bytes.fetch_add(len, Ordering::Relaxed);
                }
                self.throttle_global(shared, chunk.len()).await;
                let first = at;
                at += len;
                if !agrees(&chunk, first, &edges.before, ask_from) || !agrees(&chunk, first, &edges.after, end + 1) {
                    self.drop_unproven(id, shared, idx);
                    return SegEnd::Fatal(Event::ValidatorChanged);
                }
                // A gap closes only once the bytes behind it were compared too. Until then its last byte is not written, so a
                // broken answer, a pause or a kill leaves it open.
                let joins = !edges.after.is_empty();
                if (first..at).contains(&end) {
                    closing = [chunk[(end - first) as usize]];
                }
                let within = |to: u64| to.saturating_sub(first).min(len) as usize;
                let own = &chunk[within(request_start)..within(if joins { end } else { end + 1 })];
                if follows && !own.is_empty() {
                    follows = false;
                    if !self.follow(id, &source) {
                        return SegEnd::Fatal(Event::StorageGone);
                    }
                }
                let now = Instant::now();
                let mut stored = wb.push(own, now, &mut write);
                if joins && at > ask_to && stored.is_ok() {
                    stored = wb.push(&closing, now, &mut write);
                }
                let last = shared.active_end(idx, part_end);
                if stored.is_ok() && (wb.due(now) || wb.received() > last) {
                    stored = wb.flush(&mut write);
                }
                publish(shared, idx, &wb, &mut pos, mobile);
                if let Err(e) = stored {
                    break Err(e);
                }
                // Speed and the stall clock count what arrived; progress counts what is written.
                shared.bytes.fetch_add(own.len() as u64, Ordering::Relaxed);
                shared.repeated.fetch_add(len - own.len() as u64, Ordering::Relaxed);
                self.pace_parts(shared, len).await;
                if pos > last {
                    if joins {
                        // Both sides are equal to this address, so it vouches for what nothing did.
                        self.update(id, |r, live| {
                            if unproven_from(r).is_some() {
                                r.validator_target = Some(response_target(r, live, &source));
                            }
                        });
                    }
                    return SegEnd::Done;
                }
            };
            part.busy();
            publish(shared, idx, &wb, &mut pos, mobile);
            // Reset retries only when the next request can start further into the file.
            if pos > request_start {
                attempts = 0;
                unranged = 0;
            }
            if let Err(e) = &stored {
                let ev = io_event(e, attempts);
                if !matches!(ev, Event::Transient { .. }) {
                    return SegEnd::Fatal(ev);
                }
            }
            if pos > shared.segs.lock()[idx].end {
                return SegEnd::Done;
            }
            // The piece is whole. Nothing broke, so the next one is asked for at once.
            if pos > end {
                continue;
            }
            // The connection broke or ended early: a mobile part goes back to the queue, any other asks again for what
            // is missing.
            if mobile {
                return SegEnd::MobileLost;
            }
            // Invalidate the old prefix before entering or leaving retry sleep.
            part.request_from.store(pos, Ordering::Relaxed);
            if stored.is_ok() && pos.saturating_sub(request_start) >= EARLY_RECONNECT_BYTES
                && attempts < MAX_ATTEMPTS && !self.is_offline()
                && !shared.early_reconnect_used.swap(true, Ordering::Relaxed)
            {
                attempts += 1;
                continue;
            }
            if !self.part_retry(shared, &mut attempts, None).await {
                return SegEnd::Exhausted;
            }
        }
    }
}

/// Moves a segment's recorded position up to what is on disk. Never past it: `wb.written()` only advances after a
/// successful write, and what came for a tail that another part owns by now was not written.
fn publish(shared: &PartsShared, idx: usize, wb: &WriteBuf, pos: &mut u64, mobile: bool) {
    let written = wb.written();
    if written != *pos {
        let mut segs = shared.segs.lock();
        let written = written.min(segs[idx].end + 1);
        if mobile {
            shared.mobile_bytes.fetch_add(written.saturating_sub(*pos), Ordering::Relaxed);
        }
        segs[idx].pos = written;
        if let Some(trial) = &shared.short_trial {
            if ShortTrial::last_block(&segs, idx, *pos, shared.write_block as u64) {
                trial.ready.notify_one();
            }
        }
        *pos = written;
    }
}

/// Opens the part file. A fresh one, with `zero` as its record, is emptied and pre-allocated to the full size after the
/// free-space check and only once that record is saved; a resumed one keeps its bytes (the check counts only what is still missing).
impl Downloads {
    fn open_parts_file(&self, id: &str, folder: &Path, name: &str, total: u64, held: u64, zero: Option<Sidecar>) -> Result<File, Event> {
        let fresh = zero.is_some();
        std::fs::create_dir_all(folder).map_err(|e| io_event(&e, 0))?;
        let file = self.open_download_part(id, &part_path(folder, name), fresh)?;
        let held = if fresh { 0 } else { held };
        if !fits(Some(total), held, free_space(folder)) { return Err(Event::Enospc); }
        if let Some(zero) = zero {
            self.start_from_zero(id, zero, &sidecar_path(folder, name))?;
            file.set_len(0).map_err(|e| io_event(&e, 0))?;
        }
        if file.metadata().map(|m| m.len()).unwrap_or(0) != total && !on_removable_card(folder) {
            file.set_len(total).map_err(|e| io_event(&e, 0))?;
        }
        #[cfg(test)]
        if crate::moves::refusing::stops_once_sized(folder) { return Err(Event::StorageGone); }
        Ok(file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_dl::sidecar::sidecar_path;
    use serde_json::Value;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    use super::super::{DlRecord, Live};

    // ---- pure ----

    fn facts<'a>(v: Option<&'a str>) -> SplitFacts<'a> {
        SplitFacts { requested: 4, size: Some(MIN_SPLIT_BYTES), validator: v, resumable: true, probe_ok: true, split_off: false }
    }

    #[test]
    fn a_plan_adds_up_to_the_file_and_gives_the_remainder_to_the_first_ranges() {
        let total = 8 * 1024 * 1024 + 3;
        let plan = plan_split(total, 4);
        assert_eq!(plan.len(), 4);
        assert_eq!(plan[0].start, 0);
        assert_eq!(plan[3].end, total - 1);
        let sizes: Vec<u64> = plan.iter().map(|s| s.end - s.start + 1).collect();
        assert_eq!(sizes.iter().sum::<u64>(), total);
        assert_eq!(sizes, vec![2097153, 2097153, 2097153, 2097152]);
        for w in plan.windows(2) {
            assert_eq!(w[0].end + 1, w[1].start);
        }
        assert!(plan.iter().all(|s| s.pos == s.start));
        assert!(valid_layout(&plan, total));
    }

    #[test]
    fn a_plan_of_one_or_an_exact_division_is_still_exact() {
        assert_eq!(plan_split(100, 1), vec![Segment { start: 0, end: 99, pos: 0 }]);
        let even = plan_split(80, 8);
        assert!(even.iter().all(|s| s.end - s.start + 1 == 10));
        // More parts than the cap are cut to the cap; more parts than bytes to one byte each.
        assert_eq!(plan_split(1000, 40).len(), 40);
        assert_eq!(plan_split(3, 8).len(), 3);
    }

    #[test]
    fn automatic_connections_and_manual_queues_share_the_same_resume_limits() {
        // A fresh plan, then a saved layout with extra ranges from Boost or a tail handoff.
        for parts in [8, 12, 16, 256, 288] {
            assert_eq!(primary_limit(parts, 0, false), parts.min(16));
            assert_eq!(primary_limit(parts, 0, true), 6);
            assert_eq!(primary_limit(parts, 4, true), 4);
            assert_eq!(primary_limit(parts, 256, true), parts.min(32));
        }
    }

    #[test]
    fn automatic_connections_measure_before_growing_and_roll_back_without_gain() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample(&mut room, at(250), 4 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
        slots.sample(&mut room, at(500), 6 * mib, true);
        assert_eq!(room.now, 8, "slow samples need more than one tick");
        slots.sample(&mut room, at(1000), 16 * mib, true);
        assert_eq!((room.now, room.most), (4, 4));
        slots.sample(&mut room, at(1250), 32 * mib, true);
        assert_eq!(room.now, 4, "no repeated speculative expansion");
    }

    #[test]
    fn automatic_connections_admit_sixteen_after_two_successful_growth_samples() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample(&mut room, at(250), 4 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
        slots.sample(&mut room, at(500), 12 * mib, true);
        assert_eq!((room.now, room.most), (16, 16));
        assert_eq!(slots.trial.map(|(count, _, _)| count), Some(8));
        slots.sample(&mut room, at(750), 28 * mib, true);
        assert_eq!((room.now, room.most), (16, 16));
        assert!(slots.trial.is_none());
    }

    #[test]
    fn automatic_connections_try_wide_slots_early_only_with_sustained_gain() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let block = WRITE_BUF_BYTES as u64 / 4;
        let mut slots = AdaptiveSlots::new(32, start, 0);
        let mut room = Room::new(4);
        slots.sample(&mut room, at(119), 4 * block, true);
        slots.sample(&mut room, at(125), 4 * block - 1, true);
        assert_eq!((room.now, slots.since), (4, start));
        slots.sample(&mut room, at(125), 4 * block, true);
        assert_eq!(room.now, 8);
        slots.sample(&mut room, at(250), 16 * block, true);
        assert_eq!(room.now, 16);
        slots.sample(&mut room, at(375), 40 * block, true);
        assert_eq!(room.now, 32);
        slots.sample(&mut room, at(500), 64 * block, true);
        assert!(slots.trial.is_some(), "a short sample cannot roll back a trial");
        slots.sample(&mut room, at(1250), 208 * block, true);
        assert_eq!((room.now, slots.ceiling), (16, 16));
    }

    #[test]
    fn automatic_connections_skip_early_trials_on_a_shared_link_or_after_startup() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(32, start, 0);
        slots.sample(&mut room, at(125), 5 * mib, true);
        assert_eq!(room.now, 8);
        slots.sample(&mut room, at(250), 11 * mib, true);
        assert_eq!((room.now, slots.since), (8, at(125)));
        slots.sample(&mut room, at(375), 15 * mib, true);
        assert_eq!((room.now, slots.ceiling), (4, 4));

        let mut slots = AdaptiveSlots::new(32, start, 0);
        slots.sample(&mut room, at(250), 4 * mib, false);
        slots.sample(&mut room, at(1000), 4 * mib, false);
        slots.sample(&mut room, at(1125), 8 * mib, true);
        assert_eq!(room.now, 4);
    }

    #[test]
    fn automatic_connections_wide_trial_needs_a_large_gain_at_sixteen() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        for (third, expected) in [(8, 8), (9, 16), (10, 32)] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(32, now, 0);
            slots.sample(&mut room, at(250), 4 * mib, true);
            slots.sample(&mut room, at(500), 12 * mib, true);
            assert_eq!(room.now, 16);
            slots.sample(&mut room, at(750), (12 + third) * mib, true);
            assert_eq!((room.now, room.most, slots.ceiling), (expected, expected, expected));
            assert_eq!(slots.trial.is_some(), expected == 32);
            // A flat final trial returns to sixteen without stopping running requests.
            slots.sample(&mut room, at(1750), (12 + 5 * third) * mib, true);
            assert_eq!(room.now, expected.min(16));
            assert!(slots.trial.is_none());
        }
    }

    #[test]
    fn automatic_connections_wide_plan_cannot_skip_the_trial_during_recovery() {
        let now = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(32, now, 0);
        room.refused(2, now, Some(Duration::from_secs(60)), now);
        slots.recover(&mut room, false);
        assert_eq!((room.now, room.most), (2, 16));
        assert!(!room.one_more(2, true, now + Duration::from_secs(59)));
    }

    #[test]
    fn automatic_connections_wait_for_a_full_comparable_window() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample(&mut room, at(239), 4 * mib, true);
        assert_eq!(room.now, 4, "the first window is too short");
        slots.sample(&mut room, at(250), 5 * mib, false);
        assert_eq!(room.now, 4, "partial occupancy cannot be a baseline");
        slots.sample(&mut room, at(489), 9 * mib, true);
        assert_eq!(room.now, 4, "this window started at the ineligible sample");
        slots.sample(&mut room, at(500), 10 * mib, true);
        assert_eq!(room.now, 8);
        slots.sample(&mut room, at(750), 12 * mib, true);
        assert!(slots.trial.is_some(), "two MiB across eight lanes is an incomplete sample");
        slots.sample(&mut room, at(1000), 26 * mib, true);
        assert_eq!(room.now, 16, "eligible ticks accumulate until the trial has enough bytes");
    }

    #[test]
    fn startup_plan_balances_the_three_groups_without_reordering() {
        let total = 32 * MIN_PART_BYTES;
        let mut layout = plan_split(total, AUTO_MAX);
        balance_startup(&mut layout, true);
        assert_eq!(layout[4].start, 12 * MIN_PART_BYTES);
        assert_eq!(layout[8].start, 22 * MIN_PART_BYTES);
        for (i, s) in layout.iter().enumerate() {
            let units = if i < 4 { 12 } else if i < 8 { 10 } else { 5 };
            assert_eq!(s.end - s.start + 1, units * (MIN_PART_BYTES / 4));
        }
    }

    #[test]
    fn startup_plan_tiles_uneven_files_and_never_shortens_below_one_mib() {
        for mib in [16, 17, 18, 19, 20, 27, 28, 31, 32, 63, 64, 127] {
            for extra in [0, 1, 5, 15, 16, 47, 65535, MIN_PART_BYTES - 1] {
                let total = mib * MIN_PART_BYTES + extra;
                let mut layout = plan_split(total, AUTO_MAX);
                balance_startup(&mut layout, true);
                assert_eq!(layout.len(), 16);
                let mut cursor = 0;
                for s in &layout {
                    assert_eq!((s.start, s.pos), (cursor, cursor));
                    assert!(s.end >= s.start && s.end - s.start + 1 >= MIN_PART_BYTES);
                    cursor = s.end + 1;
                }
                assert_eq!(cursor, total);
                assert!(valid_layout(&layout, total));
            }
        }
    }

    #[test]
    fn startup_plan_preserves_smaller_layouts_and_saved_or_limited_work() {
        for (mib, count, allowed, held) in [
            (0, 16, true, false), (1, 1, true, false), (8, 8, true, false),
            (15, 15, true, false), (16, 16, true, false), (16, 16, true, true),
            (32, 16, false, false), (32, 16, true, true), (64, 16, false, true),
            (128, 32, true, false), (128, 16, false, false),
        ] {
            let mut layout = plan_split(mib * MIN_PART_BYTES, count);
            if held {
                layout[0].pos += 1;
            }
            let original = layout.clone();
            balance_startup(&mut layout, allowed);
            assert_eq!(layout, original);
        }
    }

    #[test]
    fn automatic_connections_can_use_a_short_second_window_before_refill() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        let mib = MIN_PART_BYTES;
        slots.sample(&mut room, at(72), 3 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
        slots.sample_before_refill(&mut room, at(125), 8 * mib, 7, 8, || true);
        assert_eq!((room.now, room.most), (16, 16));
        assert_eq!(slots.trial.map(|t| t.0), Some(8));
        slots.sample(&mut room, at(375), 20 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
    }

    #[test]
    fn automatic_connections_short_second_window_preserves_all_gates() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        for (second_ms, first, total, remaining, queued, eligible, backoff, expected) in [
            (39, 3, 8, 7, 8, true, false, 8),
            (40, 3, 8, 7, 8, true, false, 16),
            (50, 5, 10, 7, 8, true, false, 8), // Fast enough but under 50% gain.
            (46, 3, 6, 7, 8, true, false, 8), // Below the per-lane rate.
            (50, 3, 8, 6, 8, true, false, 8),
            (50, 3, 8, 7, 1, true, false, 8),
            (50, 3, 8, 7, 8, false, false, 8),
            (50, 3, 8, 7, 8, true, true, 8),
        ] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(16, start, 0);
            slots.sample(&mut room, at(72), first * mib, true);
            assert_eq!(room.now, 8);
            let deadline = backoff.then_some(at(3000));
            room.next_try = deadline;
            slots.sample_before_refill(&mut room, at(72 + second_ms), total * mib, remaining, queued, || eligible);
            assert_eq!((room.now, room.next_try), (expected, deadline));
            if expected == 8 {
                assert_eq!((slots.since, slots.start_bytes), (at(72), first * mib));
            }
        }
    }

    #[test]
    fn automatic_connections_short_window_never_accelerates_first_or_wide_sample() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        slots.sample_before_refill(&mut room, at(59), 4 * mib, 3, 12, || true);
        assert_eq!(room.now, 4);
        slots.sample(&mut room, at(60), 4 * mib, true);
        assert_eq!(room.now, 8);
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(32, start, 0);
        slots.sample(&mut room, at(125), 4 * mib, true);
        slots.sample_before_refill(&mut room, at(180), 12 * mib, 7, 24, || true);
        assert_eq!((room.now, slots.since), (8, at(125)));
    }

    #[test]
    fn automatic_connections_settle_modest_startup_gains_at_eight() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        // At 40 MiB/s the baseline for a 250 ms sample is exactly 10 MiB.
        for (moved, expected) in [
            (10 * mib, 4),
            (21 * mib / 2, 4),
            (21 * mib / 2 + 1, 8),
            (15 * mib - 1, 8),
            (15 * mib, 16),
        ] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(16, now, 0);
            slots.sample(&mut room, at(125), 5 * mib, true);
            assert_eq!(room.now, 8);
            slots.sample_before_refill(&mut room, at(375), 5 * mib + moved, 7, 8, || true);
            assert_eq!((room.now, room.most, slots.ceiling), (expected, expected, expected));
            assert_eq!(slots.trial.map(|t| t.0), (expected == 16).then_some(8));
        }
    }

    #[test]
    fn automatic_connections_preserve_late_and_wide_trials() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        for (ceiling, first, baseline) in [(16, 250, 10), (32, 125, 5)] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(ceiling, now, 0);
            slots.sample(&mut room, at(first), baseline * mib, true);
            assert_eq!(room.now, 8);
            slots.sample(&mut room, at(first + 250), (baseline + 12) * mib, true);
            assert_eq!((room.now, slots.ceiling), (16, ceiling));
            assert_eq!(slots.trial.map(|t| t.0), Some(8));
        }
    }

    #[test]
    fn automatic_connections_settled_eight_survives_stall_and_refusal() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample(&mut room, at(125), 5 * mib, true);
        slots.sample(&mut room, at(225), 10 * mib, true);
        assert_eq!((room.now, slots.ceiling, slots.since), (8, 16, at(125)));
        slots.sample(&mut room, at(375), 17 * mib, true);
        assert_eq!((room.now, slots.ceiling), (8, 8));
        slots.after_stall(&mut room, at(500), 18 * mib);
        slots.sample(&mut room, at(750), 36 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
        room.next_try = Some(at(3000));
        room.now = 3;
        room.most = 3;
        slots.recover(&mut room, false);
        assert_eq!((room.now, room.most, room.next_try), (3, 8, Some(at(3000))));
        assert!(slots.trial.is_none());
    }

    #[test]
    fn automatic_connections_keep_early_evidence_across_an_ineligible_tick() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample(&mut room, at(125), 5 * mib, true);
        assert_eq!(room.now, 8);
        slots.sample(&mut room, at(250), 7 * mib, false);
        assert_eq!((slots.since, slots.start_bytes), (at(250), 7 * mib));
        slots.sample(&mut room, at(500), 19 * mib, true);
        assert_eq!((room.now, slots.ceiling), (8, 8));
        assert!(slots.trial.is_none());
    }

    #[test]
    fn automatic_connections_full_first_sample_before_report_is_not_early() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = MIN_PART_BYTES;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        slots.sample_before_refill(&mut room, at(240), 10 * mib, 3, 12, || true);
        assert_eq!(room.now, 8);
        slots.sample(&mut room, at(490), 12 * mib + 10 * mib, true);
        assert_eq!((room.now, slots.ceiling), (16, 16));
        assert_eq!(slots.trial.map(|t| t.0), Some(8));
    }

    #[test]
    fn short_trial_needs_a_weighted_layout_and_four_distinct_commits() {
        for (mib, n, fast, expected) in [(32, 16, true, true), (32, 16, false, false), (16, 16, true, false), (128, 32, true, false)] {
            let mut layout = plan_split(mib * MIN_PART_BYTES, n);
            balance_startup(&mut layout, fast);
            assert_eq!(ShortTrial::weighted(&layout), expected);
        }
        let mut layout = plan_split(32 * MIN_PART_BYTES, 16);
        balance_startup(&mut layout, true);
        layout[0].pos += 1;
        assert!(!ShortTrial::weighted(&layout));
        let block = (WRITE_BUF_BYTES / 2) as u64;
        for idx in [7, 6, 6, 4, 5, 7] {
            let before = layout[idx].pos;
            layout[idx].pos += block;
            assert_eq!(ShortTrial::last_block(&layout, idx, before, block), idx == 5);
        }
    }

    #[test]
    fn short_trial_stops_before_retry_sleep() {
        let (rt, dir, d, file) = super::super::tests::gap_download("trial-backoff");
        let mut shared = PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default());
        shared.short_trial = Some(ShortTrial { ready: tokio::sync::Notify::new(), cancelled: AtomicBool::new(false) });
        rt.block_on(async {
            let mut attempts = 0;
            let retry = d.part_retry(&shared, &mut attempts, Some(Duration::from_secs(2)));
            tokio::pin!(retry);
            assert!(tokio::time::timeout(Duration::from_millis(20), &mut retry).await.is_err());
            assert_eq!(shared.resting.load(Ordering::Relaxed), 1);
            assert!(shared.short_trial.as_ref().unwrap().cancelled.load(Ordering::Acquire),
                "a sleeping sender cannot earn new slots");
        });
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn short_trial_never_counts_a_finished_or_reconnecting_sender() {
        let mut layout = plan_split(32 * MIN_PART_BYTES, 16);
        for s in &mut layout[..8] {
            s.pos += 262144;
        }
        assert!(ShortTrial::live(&layout, 8));
        assert!(!ShortTrial::live(&layout, 7));
        let part = WorkerPart::new(3);
        part.request_from.store(layout[3].pos, Ordering::Relaxed);
        assert!(!part.current_request_moved(&layout));
        layout[2].pos = layout[2].end + 1;
        assert!(!ShortTrial::live(&layout, 8));
    }

    #[test]
    fn short_trial_only_advances_a_clear_gain_before_the_original_tick() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let unit = 65536;
        for (ms, moved, allowed) in [(111, 100, false), (124, 62, false), (144, 110, false), (124, 100, true)] {
            let mut slots = AdaptiveSlots::new(16, start, 0);
            let mut room = Room::new(4);
            slots.sample(&mut room, at(72), 56 * unit, true);
            assert_eq!(room.now, 8);
            let first = (slots.since, slots.start_bytes, slots.trial, slots.ceiling);
            slots.sample_short(&mut room, at(ms), at(144), (56 + moved) * unit);
            assert_eq!(room.now, if allowed { 16 } else { 8 });
            if !allowed {
                assert_eq!((slots.since, slots.start_bytes, slots.trial, slots.ceiling), first);
                slots.sample(&mut room, at(144), 162 * unit, true);
                assert_eq!(room.now, 16, "a missed early sample must keep the original poll");
            }
        }
        let mut slots = AdaptiveSlots::new(16, start, 0);
        let mut room = Room::new(4);
        slots.sample(&mut room, at(144), 88 * unit, true);
        slots.sample_short(&mut room, at(210), at(216), 139 * unit);
        assert_eq!(room.now, 8, "shared cap");
        room.next_try = Some(at(5000));
        slots.sample_short(&mut room, at(211), at(216), 200 * unit);
        assert_eq!((room.now, room.next_try), (8, Some(at(5000))));
    }

    #[test]
    fn automatic_connections_measure_fast_groups_before_the_first_range_ends() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        slots.sample(&mut room, at(94), 4 * mib, true);
        assert_eq!((room.now, room.most), (8, 8));
        slots.sample(&mut room, at(188), 8 * mib, true);
        assert_eq!((room.now, slots.since), (8, start + Duration::from_millis(94)));
        slots.sample(&mut room, at(200), 13 * mib, true);
        assert_eq!(room.now, 16);
    }

    #[test]
    fn automatic_connections_only_use_short_ticks_during_eligible_startup() {
        let start = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        assert!(slots.starting(&room, start + Duration::from_millis(94)));
        assert!(!slots.starting(&room, start + REPORT_EVERY));
        slots.sample(&mut room, start + Duration::from_millis(94), 2 * 1024 * 1024, true);
        assert_eq!(room.now, 4);
        slots.after_stall(&mut room, start, 0);
        assert!(!slots.starting(&room, start + Duration::from_millis(94)));
        slots.sample(&mut room, start + Duration::from_millis(94), 8 * 1024 * 1024, true);
        assert_eq!(room.now, 4);
    }

    #[test]
    fn automatic_connections_can_grow_on_fast_completions_before_the_first_report() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        // In a group of short ranges, all four can write and one can finish
        // before the first full report. A completion can also supply a sample.
        slots.sample_before_refill(&mut room, at(100), 7 * mib, 3, 12, || true);
        assert_eq!((room.now, room.most), (8, 8));
        slots.sample_before_refill(&mut room, at(200), 14 * mib, 7, 4, || true);
        assert_eq!((room.now, slots.since), (8, at(100)), "a shared link must not trigger another trial");
        slots.sample_before_refill(&mut room, at(220), 21 * mib, 7, 4, || true);
        assert_eq!((room.now, room.most), (16, 16));
    }

    #[test]
    fn automatic_connections_fast_completions_require_evidence_and_spare_work() {
        let start = Instant::now();
        let mib = 1024 * 1024;
        for (ms, moved, remaining, queued, eligible) in [
            (30, 7, 3, 12, true),
            (100, 3, 3, 12, true),
            (100, 7, 2, 12, true),
            (100, 7, 3, 1, true),
            (100, 7, 3, 12, false),
        ] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(16, start, 0);
            let now = start + Duration::from_millis(ms);
            slots.sample_before_refill(&mut room, now, moved * mib, remaining, queued, || eligible);
            assert_eq!((room.now, slots.since), (4, start));
        }
    }

    #[test]
    fn automatic_connections_can_measure_a_completed_group_between_ticks() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        slots.sample(&mut room, at(250), mib, false);
        slots.sample_before_refill(&mut room, at(495), 4 * mib, 3, 12, || true);
        assert_eq!(room.now, 8);
        // The replacements have yet to write at the next tick. An equally
        // fast second group provides no gain, so keep the original four.
        slots.sample(&mut room, at(500), 4 * mib, false);
        slots.sample_before_refill(&mut room, at(990), 10 * mib, 7, 4, || true);
        assert_eq!((room.now, slots.ceiling), (4, 4));
    }

    #[test]
    fn a_final_refill_can_drain_a_flat_trial_but_never_grows_the_window() {
        let start = Instant::now();
        let mib = 1024 * 1024;
        for (moved, expected) in [(4, 4), (8, 8)] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(16, start, 0);
            slots.sample(&mut room, start + Duration::from_millis(250), 4 * mib, true);
            assert_eq!(room.now, 8);
            slots.sample_before_refill(&mut room, start + Duration::from_millis(500), (4 + moved) * mib, 7, 1, || true);
            assert_eq!((room.now, room.most), (expected, expected));
            assert!(slots.trial.is_none());
        }
    }

    #[test]
    fn automatic_connections_skip_incomplete_or_blocked_finishes_without_resetting_the_window() {
        let start = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, start, 0);
        let now = start + Duration::from_millis(300);
        let bytes = 4 * 1024 * 1024;
        slots.sample_before_refill(&mut room, now, bytes, 3, 1, || true);
        slots.sample_before_refill(&mut room, now, bytes, 2, 4, || true);
        slots.sample_before_refill(&mut room, now, bytes, 3, 4, || false);
        slots.sample_before_refill(&mut room, now, bytes / 8, 3, 4, || true);
        slots.sample_before_refill(&mut room, start + Duration::from_millis(230), bytes, 3, 4, || true);
        assert_eq!((room.now, slots.since, slots.start_bytes), (4, start, 0));
        room.refused(3, start, Some(Duration::from_secs(10)), now);
        let deadline = room.next_try;
        slots.sample_before_refill(&mut room, now, bytes, 2, 4, || true);
        assert_eq!((room.now, room.next_try, slots.since), (3, deadline, start));
    }

    #[test]
    fn automatic_connections_clip_the_trial_to_a_smaller_ceiling() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mib = 1024 * 1024;
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(6, now, 0);
        slots.sample(&mut room, at(250), 4 * mib, true);
        assert_eq!((room.now, room.most), (6, 6));
        slots.sample(&mut room, at(500), 10 * mib, true);
        assert_eq!((room.now, room.most), (6, 6));
        assert!(slots.trial.is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn smaller_files_stay_single_without_starting_boost() {
        let _g = boost::test_lock();
        let data = Arc::new(sample(6 * 1024 * 1024));
        for requested in [0, 8] {
            let tag = format!("short-boost-{requested}");
            let dir = tmpdir(&tag);
            boost_on(&tag);
            let (port, stats) = serve(data.clone(), Mode::Normal).await;
            let d = boosted(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), &json!({"segments": requested}).to_string()).unwrap();
            let snap = wait_for(&d, "finished").await;
            boost_reset();
            assert!(closed_ranges(&stats).is_empty());
            assert_eq!(mobile_requests(&stats), 0);
            assert_eq!(snap["boost_mobile_bytes"].as_u64(), Some(0));
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
            let _ = std::fs::remove_dir_all(dir);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn automatic_connections_reserve_two_of_eight_slots_for_boost() {
        let _g = boost::test_lock();
        boost_on("auto");
        let dir = tmpdir("auto-boost");
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::Slow).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":0}"#).unwrap();
        let run = split_run(&d).await;
        let start = Instant::now();
        let mut peak_mobile = 0;
        loop {
            let snap = d.snapshots().first().cloned().unwrap_or(Value::Null);
            peak_mobile = peak_mobile.max(snap["segments_mobile"].as_u64().unwrap_or(0));
            if snap["state"] == "finished" {
                break;
            }
            assert!(snap["state"] != "error" && start.elapsed() < Duration::from_secs(30), "{snap}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        boost_reset();
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_written_once(&run);
        assert!((1..=2).contains(&peak_mobile));
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 6);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn automatic_connections_stall_keeps_decisions_and_discards_unmeasured_trials() {
        let now = Instant::now();
        let at = |ms| now + Duration::from_millis(ms);
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        let mib = 1024 * 1024;
        slots.sample(&mut room, at(250), 4 * mib, true);
        slots.sample(&mut room, at(500), 12 * mib, true);
        assert_eq!(room.now, 16);
        slots.after_stall(&mut room, at(5000), 14 * mib);
        assert_eq!((room.now, room.most), (8, 8), "sixteen was still a trial");
        slots.sample(&mut room, at(5239), 20 * mib, true);
        assert_eq!(room.now, 8, "must measure a fresh window");
        slots.sample(&mut room, at(5250), 22 * mib, true);
        assert_eq!(room.now, 16);
        slots.sample(&mut room, at(5750), 38 * mib, true);
        assert_eq!(room.now, 8);
        slots.after_stall(&mut room, at(8000), 38 * mib);
        slots.sample(&mut room, at(8250), 42 * mib, true);
        assert_eq!((room.now, room.most), (8, 8), "a rejected increase stays rejected");
    }

    #[test]
    fn automatic_connections_leave_refusals_to_room() {
        let now = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        room.refused(2, now, Some(Duration::from_secs(60)), now);
        slots.after_stall(&mut room, now, 0);
        slots.sample(&mut room, now + Duration::from_secs(1), 2 * WRITE_BUF_BYTES as u64, true);
        assert_eq!(room.now, 2);
        assert!(!room.one_more(2, true, now + Duration::from_secs(59)));
        assert!(room.one_more(2, true, now + Duration::from_secs(61)));
        assert_eq!(room.now, 3);
    }

    #[test]
    fn automatic_connections_recover_beyond_four_but_never_past_a_settled_cap() {
        let now = Instant::now();
        for ceiling in [4, 16] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(ceiling, now, 0);
            room.refused(2, now, Some(Duration::from_secs(60)), now);
            slots.recover(&mut room, true);
            assert_eq!(room.most, 4, "a speed limit prevents expansion");
            slots.recover(&mut room, false);
            assert_eq!(room.now, 2);
            assert!(!room.one_more(2, true, now + Duration::from_secs(59)));
            for n in 2..=4 {
                assert_eq!(room.one_more(n, true, now + Duration::from_secs(60 + n as u64)), n < ceiling);
            }
        }
    }

    #[test]
    fn automatic_connections_still_require_a_safe_split() {
        let mut f = facts(Some("\"v\""));
        f.requested = 0;
        assert_eq!(split_count(&f), Some(8));
        f.size = Some(16 * MIN_PART_BYTES);
        assert_eq!(split_count(&f), Some(16));
        f.validator = None;
        assert_eq!(split_count(&f), None);
        f.validator = Some("\"v\"");
        f.size = Some(MIN_SPLIT_BYTES - 1);
        assert_eq!(split_count(&f), None);
        f.size = Some(MIN_SPLIT_BYTES);
        f.probe_ok = false;
        assert_eq!(split_count(&f), None);
        f.probe_ok = true;
        f.split_off = true;
        assert_eq!(split_count(&f), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn automatic_connections_grow_only_when_the_server_has_room() {
        for (slots, requested, mib) in [(2usize, 0, 32), (16, 0, 64), (32, 0, 128), (8, 4, 32), (8, 8, 32)] {
            let data = Arc::new(sample(mib * 1024 * 1024 + 5));
            let dir = tmpdir(&format!("auto-{slots}-{requested}"));
            let (port, stats) = serve(data.clone(), Mode::LimitFor(slots, 6)).await;
            let d = manager(&dir);
            let start = Instant::now();
            let options = format!(r#"{{"segments":{requested}}}"#);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), &options).unwrap();
            let run = split_run(&d).await;
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
            assert_written_once(&run);
            let peak = stats.wifi_max.load(Ordering::SeqCst);
            let refused = stats.refused.load(Ordering::SeqCst);
            eprintln!("server={slots} requested={requested} peak={peak} refused={refused} elapsed={:?}", start.elapsed());
            if requested != 0 {
                assert_eq!(peak, requested);
                assert_eq!(refused, 0);
            } else if slots == 2 {
                assert!(peak <= 2);
                assert!(refused > 0);
                assert!(refused <= 2, "more than the initial four tried: {refused} refused");
            } else if slots == 32 {
                assert_eq!(run.snapshot().len(), 32);
                assert_eq!(run.write_block * 32, 4 * 1024 * 1024);
                assert!((17..=32).contains(&peak), "expected a wider trial, got {peak}");
                assert_eq!(refused, 0);
            } else {
                assert_eq!(run.snapshot().len(), 16);
                assert_eq!(peak, 16);
                assert_eq!(refused, 0);
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn trial_answer_with_retry_after_outlives_the_opening_timeout() {
        let data = Arc::new(sample(32 * 1024 * 1024));
        let dir = tmpdir("auto-wait");
        let (port, stats) = serve(data.clone(), Mode::TrialWait).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":0}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let asked = stats.alone.lock();
        assert_eq!(asked.len(), 2);
        assert!(asked[1].1.duration_since(asked[0].1) >= Duration::from_secs(12));
        assert!(stats.wifi_max.load(Ordering::SeqCst) > AUTO_START);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn automatic_connections_resume_only_missing_ranges() {
        resume_missing_auto_ranges(16, 4 * MIN_PART_BYTES + 4).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn automatic_connections_resume_saved_weighted_layout() {
        resume_missing_auto_ranges(32, 12 * MIN_PART_BYTES + 4).await;
    }

    async fn resume_missing_auto_ranges(mib: usize, fifth: u64) {
        let dir = tmpdir(&format!("auto-resume-{mib}"));
        let data = Arc::new(sample(mib * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::LimitFor(16, 60)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":0}"#).unwrap().id;
        let run = split_run(&d).await;
        let start = Instant::now();
        while held_of(&run.snapshot()) == 0 {
            assert!(start.elapsed() < Duration::from_secs(10), "no partial data");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        d.pause(&id).unwrap();
        super::super::tests::stop_saved(&d, &id);
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).unwrap().segments;
        assert!(valid_layout(&saved, data.len() as u64));
        assert_eq!(saved.len(), 16);
        assert_eq!(saved[4].start, fifth);
        assert!(held_of(&saved) > 0);
        let before = stats.ranges.lock().len();
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let ranges = stats.ranges.lock();
        assert!(ranges.len() > before);
        for range in &ranges[before..] {
            let (a, b) = range.split_once('-').unwrap();
            let (a, b): (u64, u64) = (a.parse().unwrap(), b.parse().unwrap());
            assert!(saved.iter().any(|s| s.pos <= a && b <= s.end), "{range} after {saved:?}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Every range of a link that always leads elsewhere can need a comparison of its own, except the first.
    #[test]
    fn a_redirected_link_never_plans_more_targets_than_a_run_compares() {
        assert!(plans_wide(AUTO_WIDE_MIN_BYTES, false));
        assert!(!plans_wide(AUTO_WIDE_MIN_BYTES - 1, false));
        assert!(!plans_wide(u64::MAX, true));
        assert!(plan_split(AUTO_WIDE_MIN_BYTES, AUTO_MAX).len() - 1 <= MAX_COMPARED);
    }

    #[test]
    fn eight_mib_is_the_threshold() {
        let mut f = facts(Some("\"v\""));
        f.size = Some(MIN_SPLIT_BYTES - 1);
        assert_eq!(split_count(&f), None);
        f.size = Some(MIN_SPLIT_BYTES);
        assert_eq!(split_count(&f), Some(4));
        f.size = None;
        assert_eq!(split_count(&f), None);
    }

    #[test]
    fn one_connection_unless_the_server_proved_it_can_do_more() {
        // Strong validator, ranges, 206: split.
        assert_eq!(split_count(&facts(Some("\"v\""))), Some(4));
        // No validator (a weak ETag with no Last-Modified is no validator at all).
        assert_eq!(split_count(&facts(None)), None);
        assert_eq!(crate::http_dl::rules::pick_validator(Some("W/\"weak\""), None), None);
        // The probe was a 200, or the server did not say bytes.
        let mut f = facts(Some("\"v\""));
        f.probe_ok = false;
        assert_eq!(split_count(&f), None);
        // Setting of 1, not resumable, or an earlier fallback.
        let mut f = facts(Some("\"v\""));
        f.requested = 1;
        assert_eq!(split_count(&f), None);
        let mut f = facts(Some("\"v\""));
        f.resumable = false;
        assert_eq!(split_count(&f), None);
        let mut f = facts(Some("\"v\""));
        f.split_off = true;
        assert_eq!(split_count(&f), None);
        let mut f = facts(Some("\"v\""));
        f.requested = 8;
        f.size = Some(8 * MIN_PART_BYTES);
        assert_eq!(split_count(&f), Some(8));
        f.size = Some(100 * 1024 * 1024);
        f.requested = 16;
        assert_eq!(split_count(&f), Some(16));
        f.requested = 32;
        assert_eq!(split_count(&f), Some(32));
        f.requested = 256;
        assert_eq!(split_count(&f), Some(100));
    }

    #[test]
    fn large_plans_preserve_resume_offsets_and_bound_primary_requests() {
        let total = 256 * MIN_PART_BYTES + 73;
        for count in [32, 64, 128, 256] {
            let mut f = facts(Some("\"v\""));
            f.requested = count;
            f.size = Some(total);
            assert_eq!(split_count(&f), Some(count));
            let mut plan = plan_split(total, count);
            assert_eq!(plan.len(), count as usize);
            for (i, part) in plan.iter_mut().enumerate() {
                part.pos = if i % 2 == 0 { part.end + 1 } else { part.start + 37 };
            }
            let mut side = Sidecar::new("https://x.test/big", "big", Some(total), None);
            side.segments = plan;
            let saved: Sidecar = serde_json::from_slice(&serde_json::to_vec(&side).unwrap()).unwrap();
            assert_eq!(saved.segments, side.segments);
            assert!(valid_layout(&saved.segments, total));
            assert_eq!(primary_limit(saved.segments.len(), count as usize, false), 32);
            assert_eq!(primary_limit(saved.segments.len(), 8, false), 8);
        }
        assert_eq!(primary_limit(MAX_LAYOUT_PARTS, 256, false), 32);
    }

    #[test]
    fn thirty_two_parts_tile_a_big_file_and_a_small_one_gets_parts_no_smaller_than_a_mebibyte() {
        let big = 128 * 1024 * 1024;
        let plan = plan_split(big, 32);
        assert_eq!(plan.len(), 32);
        assert!(plan.iter().all(|s| s.end - s.start + 1 == big / 32));
        assert!(valid_layout(&plan, big));
        assert_eq!(plan_split(big, 257).len(), 256);

        let small = 9 * 1024 * 1024;
        let mut f = facts(Some("\"v\""));
        f.requested = 32;
        f.size = Some(small);
        let n = split_count(&f).unwrap();
        assert_eq!(n, 9, "nine mebibytes make nine parts, not thirty-two slivers");
        let plan = plan_split(small, n);
        assert!(plan.iter().all(|s| s.end - s.start + 1 >= MIN_PART_BYTES));
        assert!(valid_layout(&plan, small));
    }

    #[test]
    fn the_probe_must_be_a_206_with_accept_ranges_bytes_or_a_content_range() {
        let info = |is206| ProbeInfo { size: Some(1), validator: Some("v".into()), resumable: true, probe_was_206: is206 };
        let h = |ar: Option<&str>| Headers { accept_ranges: ar.map(str::to_string), ..Headers::default() };
        let hc = |ar: Option<&str>, cr: &str| Headers {
            accept_ranges: ar.map(str::to_string),
            content_range: Some(cr.to_string()),
            ..Headers::default()
        };
        assert!(parts_probe_ok(&info(true), &h(Some("bytes"))));
        assert!(!parts_probe_ok(&info(false), &h(Some("bytes"))));
        assert!(!parts_probe_ok(&info(true), &h(Some("none"))));
        assert!(!parts_probe_ok(&info(true), &h(None)));
        // nginx (proof.ovh.net, Hetzner): 206 + Content-Range, no Accept-Ranges on the 206.
        assert!(parts_probe_ok(&info(true), &hc(None, "bytes 0-0/104857600")));
        // Not a 206, an explicit none, an unknown total or a broken range: no split.
        assert!(!parts_probe_ok(&info(false), &hc(None, "bytes 0-0/104857600")));
        assert!(!parts_probe_ok(&info(true), &hc(Some("none"), "bytes 0-0/104857600")));
        assert!(!parts_probe_ok(&info(true), &hc(None, "bytes 0-0/*")));
        assert!(!parts_probe_ok(&info(true), &hc(None, "bytes */104857600")));
        assert!(!parts_probe_ok(&info(true), &hc(None, "bytes 5-2/100")));
    }

    #[test]
    fn progress_is_the_sum_of_the_segments() {
        let segs = vec![
            Segment { start: 0, end: 99, pos: 40 },
            Segment { start: 100, end: 199, pos: 200 },
            Segment { start: 200, end: 299, pos: 250 },
        ];
        assert_eq!(held_of(&segs), 40 + 100 + 50);
        assert_eq!(contiguous_prefix(&segs), 40);
    }

    #[test]
    fn a_saved_layout_must_tile_the_file() {
        let ok = vec![Segment { start: 0, end: 49, pos: 10 }, Segment { start: 50, end: 99, pos: 50 }];
        assert!(valid_layout(&ok, 100));
        assert!(!valid_layout(&ok, 101), "does not reach the end");
        let gap = vec![Segment { start: 0, end: 49, pos: 0 }, Segment { start: 60, end: 99, pos: 60 }];
        assert!(!valid_layout(&gap, 100));
        let outside = vec![Segment { start: 0, end: 49, pos: 51 }, Segment { start: 50, end: 99, pos: 50 }];
        assert!(!valid_layout(&outside, 100));
        assert!(!valid_layout(&ok[..1], 50), "a single segment is not a split");
    }

    fn part_headers(range: &str, etag: Option<&str>) -> Headers {
        Headers { content_range: Some(range.to_string()), etag: etag.map(str::to_string), ..Headers::default() }
    }

    #[test]
    fn dates_and_weak_tags_cannot_authorize_parallel_ranges() {
        let d = "Mon, 01 Jan 2024 00:00:00 -0000";
        let h = Headers {
            content_range: Some("bytes 100-199/1000".into()),
            content_type: Some("application/octet-stream".into()),
            etag: Some("W/\"weak\"".into()),
            last_modified: Some(d.into()),
            ..Headers::default()
        };
        for tag in [d, "W/\"weak\"", "bare", "\"a\", \"b\"", "\"a b\"", "\""] {
            assert_eq!(split_count(&facts(Some(tag))), None, "{tag}");
        }
        assert_eq!(judge_part(206, &h, 100, 199, 1000, d), PartReply::Fallback);
        assert_eq!(judge_part(206, &h, 100, 199, 1000, "\"weak\""), PartReply::Fallback);
        let other = Headers { last_modified: Some("Tue, 02 Jan 2024 00:00:00 -0000".into()), ..h.clone() };
        assert_eq!(judge_part(206, &other, 100, 199, 1000, d), PartReply::Fallback);
    }

    #[test]
    fn a_segment_needs_a_206_for_exactly_its_range() {
        let v = "\"v\"";
        let good = part_headers("bytes 100-199/1000", Some(v));
        assert_eq!(judge_part(206, &good, 100, 199, 1000, v), PartReply::Body);
        assert_eq!(judge_part(206, &part_headers("bytes 100-199/1000", None), 100, 199, 1000, v), PartReply::Fallback);
        // Wrong start, wrong end, wrong total, no Content-Range, drifted validator.
        assert_eq!(judge_part(206, &part_headers("bytes 0-199/1000", Some(v)), 100, 199, 1000, v), PartReply::Fallback);
        assert_eq!(judge_part(206, &part_headers("bytes 100-150/1000", Some(v)), 100, 199, 1000, v), PartReply::Fallback);
        assert_eq!(judge_part(206, &part_headers("bytes 100-199/2000", Some(v)), 100, 199, 1000, v), PartReply::Fallback);
        assert_eq!(judge_part(206, &Headers::default(), 100, 199, 1000, v), PartReply::Fallback);
        assert_eq!(judge_part(206, &part_headers("bytes 100-199/1000", Some("\"other\"")), 100, 199, 1000, v), PartReply::Fallback);
        // A page is a page before any range check, sent as 206 or 200, and so is a 200 with no type and no proof.
        let page = Headers { content_type: Some("text/html".into()), ..part_headers("bytes 100-199/1000", Some(v)) };
        assert_eq!(judge_part(206, &page, 100, 199, 1000, v), PartReply::Page);
        let json = Headers { content_type: Some("application/json".into()), ..Headers::default() };
        assert_eq!(judge_part(200, &json, 100, 199, 1000, v), PartReply::Page);
        assert_eq!(judge_part(200, &Headers::default(), 100, 199, 1000, v), PartReply::Page);
        assert_eq!(judge_part(206, &json, 100, 199, 1000, v), PartReply::Page);
    }

    #[test]
    fn a_200_or_another_status_on_a_segment_ends_the_split() {
        let h = Headers::default();
        let file = Headers { content_type: Some("application/octet-stream".into()), ..Headers::default() };
        for s in [401u16, 403, 416, 404, 301] {
            assert_eq!(judge_part(s, &file, 0, 9, 10, "v"), PartReply::Fallback, "{s}");
        }
        // A 200 ends the split when it is the whole file again, or plainly another file (another ETag). One that
        // can't tell is file-looking, so one connection takes over (a page, text or JSON waits for a new link).
        let whole = Headers { content_length: Some(10), etag: Some("v".into()), ..file.clone() };
        assert_eq!(judge_part(200, &whole, 0, 9, 10, "v"), PartReply::Fallback);
        let other = Headers { etag: Some("w".into()), ..file.clone() };
        assert_eq!(judge_part(200, &other, 0, 9, 10, "v"), PartReply::Fallback);
        assert_eq!(judge_part(200, &file, 0, 9, 10, "v"), PartReply::Fallback);
        for s in [408u16, 425, 500, 502, 504, 509, 520, 523, 527] {
            assert!(matches!(judge_part(s, &h, 0, 9, 10, "v"), PartReply::Retry { .. }), "{s}");
        }
    }

    #[test]
    fn fast_completed_trials_restore_slots_without_shortening_retry_after() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut room = Room::new(6);
        room.refused(1, start, Some(Duration::from_secs(10)), start);
        room.completed(start, at(100));
        assert!(!room.one_more(1, true, at(9999)));
        assert!(room.one_more(1, true, at(10000)));
        room.completed(at(9000), at(10100));
        assert!(!room.one_more(2, true, at(10300)), "an old lane finished");
        room.completed(at(10000), at(10301));
        assert!(room.one_more(2, true, at(10301)));
        room.completed(at(10301), at(10320));
        assert!(!room.one_more(3, true, at(10550)));
        assert!(room.one_more(3, true, at(10551)));
        room.refused(3, at(10551), Some(Duration::from_secs(60)), at(10560));
        room.completed(at(10551), at(10600));
        assert!(!room.one_more(3, true, at(70559)));
    }

    #[test]
    fn connections_come_back_one_by_one_and_a_server_that_keeps_refusing_is_asked_less_and_less() {
        let t0 = Instant::now();
        let at = |secs: u64| t0 + Duration::from_secs(secs);
        let mut r = Room::new(4);
        assert!(!r.one_more(4, true, t0), "never more than the setting");
        // One burst, two refusals: two connections are left, and the longer Retry-After counts.
        assert!(!r.refused(3, t0, Some(Duration::from_secs(20)), t0));
        assert!(!r.refused(2, t0, None, t0));
        assert_eq!(r.now, 2);
        assert!(!r.one_more(2, true, at(19)), "before Retry-After");
        assert!(!r.one_more(2, false, at(21)), "while an open connection has brought nothing");
        assert!(!r.one_more(1, true, at(21)), "while a slot the server gave is free");
        assert!(r.one_more(2, true, at(21)));
        assert_eq!(r.now, 3);
        assert!(!r.one_more(3, true, at(21)), "one at a time");
        assert!(r.one_more(3, true, at(22)));
        assert!(!r.one_more(4, true, at(600)), "back at the setting");

        // Refused every time: the gaps between tries grow to five minutes, and the count stays where it was.
        let mut r = Room::new(4);
        r.refused(1, t0, None, t0);
        let mut tries = Vec::new();
        for s in 0..3600 {
            if r.one_more(1, true, at(s)) {
                tries.push(s);
                r.refused(1, at(s), None, at(s));
                assert_eq!(r.now, 1);
            }
        }
        let gaps: Vec<u64> = tries.windows(2).map(|w| w[1] - w[0]).collect();
        assert!(tries[0] >= 2 && gaps.windows(2).all(|w| w[1] >= w[0].min(300)), "{tries:?}");
        assert!(gaps.last().is_some_and(|g| *g >= 300) && tries.len() <= 20, "{tries:?}");

        // Every connection refused at once: a longer wait before a second one is tried.
        let mut r = Room::new(4);
        assert!(r.refused(0, t0, None, t0));
        assert_eq!(r.now, 1);
        assert!(!r.one_more(1, true, at(29)));
    }

    #[test]
    fn only_a_refusal_of_the_download_itself_makes_it_wait() {
        let t0 = Instant::now();
        let at = |secs: u64| t0 + Duration::from_secs(secs);
        let ten_min = Some(Duration::from_secs(600));
        // One connection is taken and seven are refused. When it is done, no answer stands against the next request,
        // also when one of the refusals is only heard of after that. One connection more waits its ten minutes.
        let mut r = Room::new(8);
        for running in (2..8).rev() {
            assert!(!r.refused(running, t0, ten_min, at(1)), "beside {running}");
        }
        r.served(at(5));
        assert!(!r.refused(0, t0, ten_min, at(5)), "asked for while the other connection was open");
        assert_eq!((r.now, r.rest_left(at(5))), (1, None));
        assert!(!r.one_more(1, true, at(590)));
        assert!(r.one_more(1, true, at(610)));

        // Later the server refuses the only connection: the download gets its whole break, longer every time.
        assert!(r.refused(0, at(700), ten_min, at(700)));
        assert_eq!(r.rest_left(at(700)), ten_min);
        assert!(r.again(at(700)) >= at(1300));
        let mut r = Room::new(1);
        for (n, secs) in [1u64, 2, 4, 8].into_iter().enumerate() {
            assert!(r.refused(0, t0, None, t0), "refusal {n}");
            assert!(r.again(t0) >= at(secs) && r.again(t0) < at(secs * 2), "refusal {n}");
        }
        // Bytes came: the count starts over.
        r.served(at(20));
        assert!(r.refused(0, at(20), None, at(20)));
        assert!(r.again(at(20)) < at(22));

        // Every connection is refused, the last one without a time: the time another one was told still counts.
        let mut r = Room::new(2);
        assert!(!r.refused(1, t0, ten_min, t0));
        assert!(r.refused(0, t0, None, t0));
        assert!(r.again(t0) >= at(600));
    }

    #[test]
    fn a_429_or_a_503_on_a_segment_is_a_refusal_that_keeps_the_split() {
        let h = Headers { retry_after: Some("10".into()), ..Headers::default() };
        for s in [429u16, 503] {
            assert_eq!(
                judge_part(s, &h, 0, 9, 10, "v"),
                PartReply::Refused { retry_after: Some(Duration::from_secs(10)) },
                "{s}"
            );
        }
        assert_eq!(judge_part(429, &Headers::default(), 0, 9, 10, "v"), PartReply::Refused { retry_after: None });
    }

    // ---- a small HTTP server on localhost ----

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Mode {
        Normal,
        /// Closes after sending up to this many bytes, even if the declared length is larger.
        ShortBody(usize),
        /// A closed range that does not start at 0 is answered with the whole file (a server that ignores it).
        Segment200,
        /// A part that does not start at 0 gets this status (with any headers after it), as from a server that refuses a
        /// second connection that way. The requests that follow for anything but a part, so with nothing beside them, get
        /// these in turn, and are served once the list is over: 206 serves one, 0 hangs up without an answer, any other is
        /// a status, a 503 with `Retry-After: 3`.
        ExtraRefused(&'static str, &'static [u16]),
        /// The fifth scheduled range asks the client to wait longer than the trial timeout.
        TrialWait,
        /// 50 ms between 64 KiB pieces, so a download can be paused while it runs.
        Slow,
        /// Like Slow, but at most this many bodies of closed ranges at once; the rest get 429 + `Retry-After: 1`
        /// (proof.ovh.net allows 4 per address).
        Limit(usize),
        /// Like Limit, with 64 KiB per 15 ms and this many seconds as `Retry-After`.
        LimitFor(usize, u64),
        /// Hold the first body until the other requests in the initial burst have been refused.
        OneSlot(usize),
        /// The first part asked for is served at full speed. For 2 s after that, any other request for a part gets 429
        /// with this many seconds as `Retry-After`; later ones are served.
        BusyAfterFirst(u64),
        /// Of three parts, the second always gets 429 with this many seconds as `Retry-After`, and the third, a moment
        /// later, the whole file.
        OneBusyOneWhole(u64),
        /// Like Slow, but the first this-many closed-range requests get 429 + `Retry-After: 1`, whatever is running.
        RefuseFirst(usize),
        /// Like Limit, but only for this many milliseconds after the first part request: a server that was busy, or
        /// that another download of the same host was using up, and then has room again.
        LimitAtFirst(usize, u64),
        /// Every body (ranged or not) sends 1 MiB at a network-like pace (64 KiB per 50 ms, so progress is reported),
        /// goes silent for 5 s, then sends the rest at full speed.
        Gap,
        /// Like Slow, but a part asked for through the Boost relay gets 403.
        RefuseMobile,
        /// Parts come at full speed, except through the Boost relay: 64 KiB per 200 ms.
        SlowMobile,
        /// Parts come at full speed, except the one that starts the file: 64 KiB per 200 ms until it is cut.
        SlowFirst,
        /// Like SlowFirst, at 64 KiB per 100 ms, and any request for a tail (one that ends where the slow part ends) is
        /// answered with this status: 200 is the whole file, as from a server that stopped giving ranges.
        NoTail(u16),
        /// Like NoTail, but the first request for the tail gets its range and hangs up after 256 KiB. This many
        /// requests for what is left of it get this status, as from a link that ran out (200 is a web page); later ones
        /// are served.
        TailBreaks(u16, usize),
        /// One part at a time, and 429 with this many seconds as `Retry-After` for any other. The first body goes silent
        /// for good after 1 MiB, and the next request once it is gone gets 429 with one second.
        SilentFirst(u64),
        /// Two parts. The first request for the second gets 429 with this many seconds as `Retry-After`. The first comes at
        /// 64 KiB per 20 ms and goes silent for good after 1 MiB. Everything asked for later is served at full speed.
        SilentAfterBusy(u64),
        /// Three parts: the first at 64 KiB per 100 ms, the second at 64 KiB per 40 ms, the third at full speed. Any
        /// request for a tail gets 429 with this many seconds as `Retry-After`.
        TailBusy(u64),
        /// The first request for the last of three parts gets 429 with this many seconds as `Retry-After`. The first part
        /// comes at 64 KiB per 20 ms, everything else at full speed.
        LastBusy(u64),
        /// Four parts. The first and the last are served, and only then do the two between them get this status (with any
        /// headers after it). The next requests for one byte get `alone` in turn, 206 serving it. After the first of them
        /// this many requests for a part get the status again, and later ones are served.
        Midway { line: &'static str, alone: &'static [u16], again: usize },
        /// Like TailBreaks, but this many requests for what is left of the tail get a check that a person is there, each
        /// answered only once no body is being sent.
        TailChecked(usize),
    }

    #[derive(Default)]
    struct Stats {
        /// Keep a takeover in flight while the pause test snapshots the partial file.
        hold_tail: AtomicBool,
        /// For every ranged request: its range text and whether it came through the Boost relay.
        nets: Mutex<Vec<(String, bool)>>,
        /// Part bodies sent over a connection that did not come through the relay, now and at the most.
        wifi_now: AtomicUsize,
        wifi_max: AtomicUsize,
        /// Byte range, start and end time of every part body that was sent (also those cut short).
        windows: Mutex<Vec<(u64, u64, Instant, Instant)>>,
        /// The text after `bytes=` of every ranged request.
        ranges: Mutex<Vec<String>>,
        /// Bodies being sent right now.
        inflight: AtomicUsize,
        /// Closed-range bodies admitted under `Limit` and not finished.
        admitted: AtomicUsize,
        /// 429s sent.
        refused: AtomicUsize,
        /// Request times in the order RefuseFirst decides which parts to refuse.
        part_requests: Mutex<Vec<Instant>>,
        /// When the first part was asked for.
        first_part: Mutex<Option<Instant>>,
        /// First part accepted after the initial one in `BusyAfterFirst`.
        retry_accepted_at: Mutex<Option<Instant>>,
        /// `TailBreaks`: the tail's first body has been cut.
        tail_broke: std::sync::atomic::AtomicBool,
        /// `SilentFirst`: the request after the silent body has been refused.
        refused_after_silence: std::sync::atomic::AtomicBool,
        /// `LastBusy`, `BusyAfterFirst`: when a part was last refused.
        refused_at: Mutex<Option<Instant>>,
        /// `ExtraRefused`: range and time of every request after the first refusal that was not for a part. `Midway`: of
        /// every request for one byte after it.
        alone: Mutex<Vec<(String, Instant)>>,
        /// `Midway`: requests for a part since the first one for one byte.
        refused_again: AtomicUsize,
    }

    struct Admitted(Arc<Stats>);
    impl Drop for Admitted {
        fn drop(&mut self) {
            self.0.admitted.fetch_sub(1, Ordering::SeqCst);
        }
    }

    struct WifiNow(Arc<Stats>);
    impl Drop for WifiNow {
        fn drop(&mut self) {
            self.0.wifi_now.fetch_sub(1, Ordering::SeqCst);
        }
    }

    struct Sent(Arc<Stats>, u64, u64, Instant);
    impl Drop for Sent {
        fn drop(&mut self) {
            self.0.windows.lock().push((self.1, self.2, self.3, Instant::now()));
        }
    }

    struct Inflight(Arc<Stats>);
    impl Drop for Inflight {
        fn drop(&mut self) {
            self.0.inflight.fetch_sub(1, Ordering::SeqCst);
        }
    }

    const ETAG: &str = "\"v1\"";

    async fn serve(data: Arc<Vec<u8>>, mode: Mode) -> (u16, Arc<Stats>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let stats = Arc::new(Stats::default());
        let st = stats.clone();
        tokio::spawn(async move {
            loop {
                let Ok((sock, _)) = listener.accept().await else { return };
                let (data, st) = (data.clone(), st.clone());
                tokio::spawn(async move {
                    let _ = answer(sock, data, mode, st).await;
                });
            }
        });
        (port, stats)
    }

    async fn answer(mut sock: TcpStream, data: Arc<Vec<u8>>, mode: Mode, st: Arc<Stats>) -> std::io::Result<()> {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 2048];
        loop {
            let n = sock.read(&mut tmp).await?;
            if n == 0 {
                return Ok(());
            }
            buf.extend_from_slice(&tmp[..n]);
            if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let text = String::from_utf8_lossy(&buf).into_owned();
        let header = |name: &str| {
            text.lines().find_map(|l| {
                let (k, v) = l.split_once(':')?;
                k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
            })
        };
        let total = data.len() as u64;
        let range = header("range").and_then(|r| r.strip_prefix("bytes=").map(str::to_string));
        let mobile = crate::boost::test_is_relay_port(sock.peer_addr()?.port());
        if let Some(r) = &range {
            st.ranges.lock().push(r.clone());
            st.nets.lock().push((r.clone(), mobile));
        }
        let if_range_ok = header("if-range").map(|v| v == ETAG).unwrap_or(true);
        // (start, end, closed)
        let parsed = range.as_deref().filter(|_| if_range_ok).and_then(|r| {
            let (a, b) = r.split_once('-')?;
            let a: u64 = a.parse().ok()?;
            let b = if b.is_empty() { total - 1 } else { b.parse::<u64>().ok()?.min(total - 1) };
            Some((a, b, !r.ends_with('-')))
        });
        let mut refuse = mode == Mode::Segment200 && matches!(parsed, Some((a, _, true)) if a > 0);
        // A closed range other than the 0-0 probe: what a part asks for.
        let part = matches!(parsed, Some((a, b, true)) if !(a == 0 && b == 0));
        let mut _admitted = None;
        // The 32 MiB Auto fixture assigns 3 MiB to each initial range. Refuse the first trial lane.
        if mode == Mode::TrialWait && matches!(parsed, Some((a, _, true)) if a == 12 * MIN_PART_BYTES) {
            st.alone.lock().push((range.clone().unwrap_or_default(), Instant::now()));
            if st.alone.lock().len() == 1 {
                sock.write_all(b"HTTP/1.1 502 Bad Gateway\r\nRetry-After: 12\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
                return sock.shutdown().await;
            }
        }
        if mode == Mode::RefuseMobile && mobile && part {
            st.refused.fetch_add(1, Ordering::SeqCst);
            sock.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
            return sock.shutdown().await;
        }
        if let Mode::ExtraRefused(extra, alone) = mode {
            let more_than_a_byte = matches!(parsed, Some((a, b, true)) if b > a);
            if more_than_a_byte && matches!(parsed, Some((a, _, _)) if a > 0) {
                st.refused.fetch_add(1, Ordering::SeqCst);
                let head = format!("HTTP/1.1 {extra}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                sock.write_all(head.as_bytes()).await?;
                return sock.shutdown().await;
            }
            if !more_than_a_byte && st.refused.load(Ordering::SeqCst) > 0 {
                let nth = {
                    let mut asked = st.alone.lock();
                    asked.push((range.clone().unwrap_or_default(), Instant::now()));
                    asked.len() - 1
                };
                match alone.get(nth).copied().unwrap_or(206) {
                    206 => {}
                    0 => return Ok(()),
                    status => {
                        let wait = if status == 503 { "Retry-After: 3\r\n" } else { "" };
                        let head = format!("HTTP/1.1 {status} No\r\n{wait}Content-Length: 0\r\nConnection: close\r\n\r\n");
                        sock.write_all(head.as_bytes()).await?;
                        return sock.shutdown().await;
                    }
                }
            }
        }
        if let Mode::Midway { line, alone, again } = mode {
            let plan = plan_split(total, 4);
            let status = match parsed {
                Some((a, b, true)) if a == b && a > 0 => {
                    let mut asked = st.alone.lock();
                    asked.push((range.clone().unwrap_or_default(), Instant::now()));
                    let status = alone.get(asked.len() - 1).copied().unwrap_or(206);
                    (status != 206).then(|| format!("{status} No"))
                }
                Some((a, b, true)) if b > a => {
                    let asked_alone = !st.alone.lock().is_empty();
                    if !asked_alone && (a == plan[1].start || a == plan[2].start) {
                        let sent = |start: u64| st.windows.lock().iter().any(|w| w.0 == start);
                        while !(sent(plan[0].start) && sent(plan[3].start)) {
                            pause(&mut sock, Duration::from_millis(20)).await?;
                        }
                        // Time for the client to write the last bytes of both.
                        pause(&mut sock, Duration::from_millis(500)).await?;
                        Some(line.to_string())
                    } else {
                        (asked_alone && st.refused_again.fetch_add(1, Ordering::SeqCst) < again).then(|| line.to_string())
                    }
                }
                _ => None,
            };
            if let Some(status) = status {
                st.refused.fetch_add(1, Ordering::SeqCst);
                let head = format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                sock.write_all(head.as_bytes()).await?;
                return sock.shutdown().await;
            }
        }
        let busy = match mode {
            Mode::OneSlot(_) => Some(1),
            Mode::Limit(n) | Mode::LimitFor(n, _) => Some(n),
            Mode::LimitAtFirst(n, ms) if part => {
                let first = *st.first_part.lock().get_or_insert_with(Instant::now);
                (first.elapsed() < Duration::from_millis(ms)).then_some(n)
            }
            _ => None,
        };
        if let Mode::NoTail(status) = mode {
            let slow_end = plan_split(total, 2)[0].end;
            if matches!(parsed, Some((a, b, true)) if a > 0 && b == slow_end) {
                st.refused.fetch_add(1, Ordering::SeqCst);
                if status != 200 {
                    let head = format!("HTTP/1.1 {status} No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    sock.write_all(head.as_bytes()).await?;
                    return sock.shutdown().await;
                }
                let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nContent-Type: application/octet-stream\r\nETag: {ETAG}\r\nConnection: close\r\n\r\n");
                sock.write_all(head.as_bytes()).await?;
                sock.write_all(&data).await?;
                return sock.shutdown().await;
            }
        }
        let mut breaks = false;
        if let Mode::TailBreaks(status, refusals) = mode {
            let slow_end = plan_split(total, 2)[0].end;
            if matches!(parsed, Some((a, b, true)) if a > 0 && b == slow_end) {
                breaks = !st.tail_broke.swap(true, Ordering::SeqCst);
                if !breaks && st.refused.load(Ordering::SeqCst) < refusals {
                    st.refused.fetch_add(1, Ordering::SeqCst);
                    if status == 200 && refusals == 1 {
                        // Force the original part to finish before the retry sees a page.
                        while st.inflight.load(Ordering::SeqCst) > 0 {
                            pause(&mut sock, Duration::from_millis(20)).await?;
                        }
                        pause(&mut sock, Duration::from_millis(500)).await?;
                    }
                    let head = format!("HTTP/1.1 {status} No\r\nContent-Type: text/html\r\nContent-Length: 4\r\nConnection: close\r\n\r\npage");
                    sock.write_all(head.as_bytes()).await?;
                    return sock.shutdown().await;
                }
            }
        }
        if let Mode::TailChecked(checks) = mode {
            let slow_end = plan_split(total, 2)[0].end;
            if matches!(parsed, Some((a, b, true)) if a > 0 && b == slow_end) {
                breaks = !st.tail_broke.swap(true, Ordering::SeqCst);
                if !breaks && st.refused.load(Ordering::SeqCst) < checks {
                    st.refused.fetch_add(1, Ordering::SeqCst);
                    while st.inflight.load(Ordering::SeqCst) > 0 {
                        pause(&mut sock, Duration::from_millis(20)).await?;
                    }
                    // Time for the client to see that its other part is done.
                    pause(&mut sock, Duration::from_millis(500)).await?;
                    sock.write_all(b"HTTP/1.1 403 No\r\ncf-mitigated: challenge\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
                    return sock.shutdown().await;
                }
            }
        }
        if let Mode::OneBusyOneWhole(_) = mode {
            refuse = matches!(parsed, Some((a, _, true)) if a == plan_split(total, 3)[2].start);
            if refuse {
                pause(&mut sock, Duration::from_millis(300)).await?;
            }
        }
        let mut silent = false;
        let told_to_wait = match mode {
            Mode::SilentFirst(secs) if part => {
                if st.admitted.fetch_add(1, Ordering::SeqCst) > 0 {
                    st.admitted.fetch_sub(1, Ordering::SeqCst);
                    Some(secs)
                } else {
                    _admitted = Some(Admitted(st.clone()));
                    silent = st.first_part.lock().replace(Instant::now()).is_none();
                    let next = !silent && !st.refused_after_silence.swap(true, Ordering::SeqCst);
                    next.then_some(1)
                }
            }
            Mode::SilentAfterBusy(secs) if part => {
                if matches!(parsed, Some((a, _, _)) if a == plan_split(total, 2)[1].start) {
                    (st.refused.load(Ordering::SeqCst) == 0).then_some(secs)
                } else {
                    silent = st.first_part.lock().replace(Instant::now()).is_none();
                    None
                }
            }
            Mode::BusyAfterFirst(secs) if part => {
                let mut first = st.first_part.lock();
                let busy = first.is_some_and(|t| t.elapsed() < Duration::from_secs(2));
                // The first response can send its headers after a concurrent refusal. Timestamp
                // the next accepted request here so the first response cannot look like a retry.
                if first.is_some() && !busy {
                    st.retry_accepted_at.lock().get_or_insert_with(Instant::now);
                }
                first.get_or_insert_with(Instant::now);
                busy.then_some(secs)
            }
            Mode::OneBusyOneWhole(secs) if matches!(parsed, Some((a, _, true)) if a == plan_split(total, 3)[1].start) => Some(secs),
            _ => None,
        };
        if let Some(secs) = told_to_wait {
            st.refused.fetch_add(1, Ordering::SeqCst);
            *st.refused_at.lock() = Some(Instant::now());
            let head = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: {secs}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            sock.write_all(head.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if let Mode::TailBusy(secs) | Mode::LastBusy(secs) = mode {
            let plan = plan_split(total, 3);
            let busy = match parsed {
                Some((a, _, true)) if part && matches!(mode, Mode::TailBusy(_)) => !plan.iter().any(|s| s.start == a),
                Some((a, _, true)) if a == plan[2].start => {
                    let mut at = st.refused_at.lock();
                    let first = at.is_none();
                    at.get_or_insert_with(Instant::now);
                    first
                }
                _ => false,
            };
            if busy {
                st.refused.fetch_add(1, Ordering::SeqCst);
                let head = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: {secs}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                sock.write_all(head.as_bytes()).await?;
                return sock.shutdown().await;
            }
        }
        let too_many = match mode {
            Mode::OneSlot(_) | Mode::Limit(_) | Mode::LimitFor(..) | Mode::LimitAtFirst(..) if part && busy.is_some() => {
                let n = busy.unwrap_or(0);
                if st.admitted.fetch_add(1, Ordering::SeqCst) >= n {
                    st.admitted.fetch_sub(1, Ordering::SeqCst);
                    true
                } else {
                    _admitted = Some(Admitted(st.clone()));
                    false
                }
            }
            Mode::RefuseFirst(n) if part => {
                let mut requests = st.part_requests.lock();
                requests.push(Instant::now());
                requests.len() <= n
            }
            _ => false,
        };
        if too_many {
            st.refused.fetch_add(1, Ordering::SeqCst);
            let secs = match mode { Mode::OneSlot(_) => 0, Mode::LimitFor(_, secs) => secs, _ => 1 };
            let head = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: {secs}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            sock.write_all(head.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if let Mode::OneSlot(burst) = mode {
            // Pace the initial burst only. Pacing every chunk crossed ROOM_WAIT on slower
            // hosts and tested a legitimate recovery probe instead of free-slot reuse.
            tokio::time::timeout(ROOM_WAIT, async {
                while part && st.refused.load(Ordering::SeqCst) < burst - 1 {
                    tokio::time::sleep(Duration::from_millis(1)).await;
                }
            }).await.expect("initial burst did not arrive");
        }
        let (status, (from, to), content_range) = match parsed {
            Some((a, b, _)) if !refuse => ("206 Partial Content", (a, b), Some(format!("bytes {a}-{b}/{total}"))),
            _ => ("200 OK", (0, total - 1), None),
        };
        let mut head = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nConnection: close\r\n",
            to - from + 1
        );
        if let Some(cr) = content_range {
            head.push_str(&format!("Content-Range: {cr}\r\n"));
        }
        head.push_str("\r\n");
        sock.write_all(head.as_bytes()).await?;
        st.inflight.fetch_add(1, Ordering::SeqCst);
        let _gone = Inflight(st.clone());
        let mut _sent = Some(Sent(st.clone(), from, to, Instant::now()));
        let mut _wifi = (part && !mobile).then(|| {
            let n = st.wifi_now.fetch_add(1, Ordering::SeqCst) + 1;
            st.wifi_max.fetch_max(n, Ordering::SeqCst);
            WifiNow(st.clone())
        });
        let (start, mut at, end) = (from as usize, from as usize, to as usize + 1);
        let slow = matches!(mode, Mode::TrialWait | Mode::Slow | Mode::Limit(_) | Mode::LimitAtFirst(..) | Mode::RefuseFirst(_) | Mode::RefuseMobile);
        let mut gapped = false;
        while at < end {
            let next = (at + 64 * 1024).min(end);
            if next == end {
                // Counted as over before the last bytes leave, so the client's next request never meets the old count.
                _wifi = None;
                _sent = None;
                _admitted = None;
            }
            sock.write_all(&data[at..next]).await?;
            at = next;
            if matches!(mode, Mode::ShortBody(bytes) if at - start >= bytes) {
                return sock.shutdown().await;
            }
            if slow || (mode == Mode::Gap && !gapped) {
                pause(&mut sock, Duration::from_millis(50)).await?;
            }
            if matches!(mode, Mode::NoTail(_) | Mode::TailBreaks(..) | Mode::TailChecked(_) | Mode::TailBusy(_)) && part && start == 0 {
                pause(&mut sock, Duration::from_millis(100)).await?;
            }
            if matches!(mode, Mode::LimitFor(..)) && part {
                pause(&mut sock, Duration::from_millis(15)).await?;
            }
            if matches!(mode, Mode::LastBusy(_) | Mode::SilentAfterBusy(_)) && part && start == 0 {
                pause(&mut sock, Duration::from_millis(20)).await?;
            }
            if matches!(mode, Mode::TailBusy(_)) && part && start as u64 == plan_split(total, 3)[1].start {
                pause(&mut sock, Duration::from_millis(40)).await?;
            }
            if breaks && at - start >= 256 * 1024 {
                return Ok(());
            }
            if silent && at - start >= 1024 * 1024 {
                pause(&mut sock, Duration::from_secs(600)).await?;
            }
            if mode == Mode::SlowFirst && part && start > 0 && st.hold_tail.load(Ordering::SeqCst) && to == plan_split(total, 2)[0].end {
                while st.hold_tail.load(Ordering::SeqCst) {
                    pause(&mut sock, Duration::from_millis(20)).await?;
                }
            }
            if (mode == Mode::SlowMobile && mobile) || (mode == Mode::SlowFirst && part && start == 0) {
                pause(&mut sock, Duration::from_millis(200)).await?;
            }
            if mode == Mode::Gap && !gapped && at - start >= 1024 * 1024 {
                gapped = true;
                pause(&mut sock, Duration::from_secs(5)).await?;
            }
        }
        sock.shutdown().await
    }

    /// Sleeps like a slow link, but ends the moment the client hangs up. A body that went on sleeping after the client
    /// cut it would keep its window open into the time of the request that replaced it, and the one-writer check would
    /// then blame a slow test machine for an overlap that never happened in the client.
    async fn pause(sock: &mut TcpStream, d: Duration) -> std::io::Result<()> {
        let sleep = tokio::time::sleep(d);
        tokio::pin!(sleep);
        let mut buf = [0u8; 64];
        loop {
            tokio::select! {
                biased;
                r = sock.read(&mut buf) => match r {
                    Ok(0) | Err(_) => return Err(std::io::ErrorKind::BrokenPipe.into()),
                    Ok(_) => {}
                },
                _ = &mut sleep => return Ok(()),
            }
        }
    }

    fn sample(n: usize) -> Vec<u8> {
        (0..n).map(|i| ((i.wrapping_mul(31)) ^ (i >> 7)) as u8).collect()
    }

    fn tmpdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-dl-parts-{}-{tag}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn manager(dir: &Path) -> Arc<Downloads> {
        Downloads::build(tokio::runtime::Handle::current(), None, dir, dir, None, Vec::new())
    }

    async fn wait_for(d: &Arc<Downloads>, state: &str) -> Value {
        let t0 = Instant::now();
        loop {
            let snap = d.snapshots();
            let cur = snap.first().cloned().unwrap_or(Value::Null);
            if cur["state"] == state {
                return cur;
            }
            assert!(cur["state"] != "error", "download failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out in {}: {cur}", cur["state"]);
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    /// The closed ranges that were asked for, as (start, end), not counting the 0-0 probe.
    fn closed_ranges(stats: &Stats) -> Vec<(u64, u64)> {
        let mut v: Vec<(u64, u64)> = stats
            .ranges
            .lock()
            .iter()
            .filter(|r| !r.ends_with('-') && r.as_str() != "0-0")
            .filter_map(|r| {
                let (a, b) = r.split_once('-')?;
                Some((a.parse().ok()?, b.parse().ok()?))
            })
            .collect();
        v.sort();
        v
    }

    const BIG: usize = 9 * 1024 * 1024 + 123;

    #[cfg(target_os = "linux")]
    #[test]
    fn a_broken_response_flushes_its_prefix_or_reports_full_storage() {
        let (rt, dir, d, file) = super::super::tests::gap_download("broken_response_flush");
        let data = Arc::new(sample(128 * 1024));
        let total = data.len() as u64;
        let segs = vec![Segment { start: 0, end: total - 1, pos: 0 }];
        let full = OpenOptions::new().write(true).open("/dev/full").unwrap();
        rt.block_on(async {
            let (port, stats) = serve(data.clone(), Mode::ShortBody(64 * 1024)).await;
            let url = format!("http://127.0.0.1:{port}/file.bin");
            d.update("dl_a", |r, _| r.url = url.clone());
            let raw = librqbit::maglev_tls::client_builder().no_proxy().build().unwrap();
            let client = Client::plain(raw.clone());
            let writable = Arc::new(PartsShared::new(file.try_clone().unwrap(), segs.clone(), total, ETAG.into(), 0, Arc::default()));
            let stop = d.segment_loop("dl_a", &client, &writable, &WorkerPart::new(0), None, "127.0.0.1", Lane::Primary).await;
            assert!(matches!(stop, SegEnd::Done));
            assert_eq!(closed_ranges(&stats), vec![(0, total - 1), (64 * 1024, total - 1)]);
            assert_eq!(writable.snapshot()[0].pos, total);
            assert!(!writable.early_reconnect_used.load(Ordering::Relaxed));
            assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), data.as_slice());

            let unwritable = Arc::new(PartsShared::new(full.try_clone().unwrap(), segs, total, ETAG.into(), 0, Arc::default()));
            let stop = d.segment_loop("dl_a", &client, &unwritable, &WorkerPart::new(0), None, "127.0.0.1", Lane::Mobile).await;
            assert!(matches!(stop, SegEnd::Fatal(Event::Enospc)));
            assert_eq!(unwritable.snapshot()[0].pos, 0);

            let response = raw.get(&url).send().await.unwrap();
            let mut clock = StallClock::new(Instant::now());
            let stop = d.stream_body_with_base("dl_a", response, &full, 0, Some(total), &mut clock, 0).await;
            assert!(matches!(stop, Streamed::Stopped));
            assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
        });
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn split_handoff_keeps_headers_while_the_error_page_is_pending() {
        let (rt, dir, d, file) = super::super::tests::gap_download("busy_page");
        let shared = Arc::new(PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default()));
        rt.block_on(async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/file.bin"));
            let client = Client::plain(librqbit::maglev_tls::client_builder().no_proxy().build().unwrap());
            let part = WorkerPart::new(0);
            let worker = d.segment_loop("dl_a", &client, &shared, &part, None, "127.0.0.1", Lane::Primary);
            let start = Instant::now();
            let server = async {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut header = Vec::new();
                while !header.ends_with(b"\r\n\r\n") {
                    header.push(sock.read_u8().await.unwrap());
                }
                sock.write_all(b"HTTP/1.1 429 Busy\r\nRetry-After: 30\r\nContent-Type: text/html\r\nContent-Length: 500\r\n\r\n<").await.unwrap();
                // Leave the body incomplete. Pause can cancel the reader at this point.
                while shared.replacement_deadline().is_none() {
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
            };
            tokio::select! {
                _ = server => {}
                _ = worker => panic!("challenge read finished before the delayed body"),
                _ = tokio::time::sleep(Duration::from_secs(2)) => panic!("deadline lost during challenge read"),
            }
            assert!(shared.replacement_deadline() >= Some(start + Duration::from_secs(30)));
        });
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Fallback can drain a completed worker before its result reaches the deferred queue.
    #[test]
    fn fallback_preserves_uncollected_primary_refusals() {
        let (rt, dir, d, file) = super::super::tests::gap_download("fallback_uncollected");
        let shared = Arc::new(PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default()));
        rt.block_on(async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/file.bin"));
            let client = Client::plain(librqbit::maglev_tls::client_builder().no_proxy().build().unwrap());
            for (idx, (status, delay)) in [(429, 0), (503, 30), (429, 60), (503, 2)].into_iter().enumerate() {
                let server = async {
                    let (mut sock, _) = listener.accept().await.unwrap();
                    let mut header = Vec::new();
                    while !header.ends_with(b"\r\n\r\n") {
                        header.push(sock.read_u8().await.unwrap());
                    }
                    let reply = format!("HTTP/1.1 {status} Busy\r\nRetry-After: {delay}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    sock.write_all(reply.as_bytes()).await.unwrap();
                };
                let before = shared.replacement_deadline();
                let start = Instant::now();
                let part = WorkerPart::new(idx);
                let worker = d.segment_loop("dl_a", &client, &shared, &part, None, "127.0.0.1", Lane::Primary);
                let (_, end) = tokio::time::timeout(Duration::from_secs(10), async { tokio::join!(server, worker) }).await.unwrap();
                assert!(matches!(end, SegEnd::Refused { .. }));
                // The coordinator discards this result. No normal refusal handling ran.
                drop(end);
                let after = shared.replacement_deadline();
                if delay == 0 {
                    assert_eq!(after, None);
                } else {
                    let wait = Duration::from_secs(delay);
                    assert!(after >= before.max(Some(start + wait)), "{status} lost its deadline");
                    assert!(after <= before.max(Some(Instant::now() + wait)));
                }
                assert!(shared.retry_until.lock().is_none(), "a refused range cannot excuse a sibling's stall");
            }
        });
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn cancelling_workers_keeps_the_longest_range_wait_for_fallback() {
        let (rt, dir, d, file) = super::super::tests::gap_download("fallback_delay");
        let shared = PartsShared::new(file, plan_split(1024, 2), 1024, ETAG.into(), 0, Arc::default());
        let start = Instant::now();
        rt.block_on(async {
            for delay in [30, 2] {
                let mut attempts = 0;
                let retry = d.part_retry(&shared, &mut attempts, Some(Duration::from_secs(delay)));
                tokio::pin!(retry);
                assert!(futures::poll!(retry.as_mut()).is_pending());
            }
        });
        assert_eq!(shared.resting.load(Ordering::Relaxed), 0);
        assert!(shared.retry_until.lock().is_some_and(|t| t >= start + Duration::from_secs(30)));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_reconnect_must_write_again_before_auto_can_expand() {
        let (rt, dir, d, file) = super::super::tests::gap_download("retry_evidence");
        let cut = EARLY_RECONNECT_BYTES;
        let total = 2 * cut;
        let data = Arc::new(sample(total as usize));
        let shared = Arc::new(PartsShared::new(file, plan_split(total, 1), total, ETAG.into(), 0, Arc::default()));
        rt.block_on(async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/file.bin"));
            let client = Client::plain(librqbit::maglev_tls::client_builder().no_proxy().build().unwrap());
            let part = WorkerPart::new(0);
            let stats = Arc::new(Stats::default());
            let server = async {
                let (first, _) = listener.accept().await.unwrap();
                answer(first, data.clone(), Mode::ShortBody(cut as usize), stats.clone()).await.unwrap();
                let (retry, _) = listener.accept().await.unwrap();
                // Hold the retry before headers, just as a sibling finishes.
                let layout = shared.snapshot();
                assert_eq!(layout[0].pos, cut);
                assert_eq!(shared.resting.load(Ordering::Relaxed), 0);
                assert!(!part.current_request_moved(&layout));
                answer(retry, data.clone(), Mode::LimitFor(0, 60), stats.clone()).await.unwrap();
            };
            let before = Instant::now();
            let worker = d.segment_loop("dl_a", &client, &shared, &part, None, "127.0.0.1", Lane::Trial);
            let (_, end) = tokio::time::timeout(Duration::from_secs(10), async { tokio::join!(server, worker) }).await.unwrap();
            assert!(matches!(end, SegEnd::Refused { until: Some(t), .. } if t >= before + Duration::from_secs(60)
                && t <= Instant::now() + Duration::from_secs(60)));
            assert_eq!(closed_ranges(&stats), vec![(0, total - 1), (cut, total - 1)]);
            // The refusal is still waiting for the coordinator to consume it.
            let start = Instant::now();
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(16, start, 0);
            slots.sample_before_refill(&mut room, start + Duration::from_secs(1), cut, 3, 4, || {
                part.current_request_moved(&shared.snapshot())
            });
            assert_eq!(room.now, 4);
        });
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_written_prefix_earns_one_immediate_reconnect_shared_by_the_parts() {
        let (rt, dir, d, file) = super::super::tests::gap_download("early_reconnect");
        let cut = EARLY_RECONNECT_BYTES;
        let total = 4 * cut;
        let data = Arc::new(sample(total as usize));
        let shared = Arc::new(PartsShared::new(file, plan_split(total, 2), total, ETAG.into(), 0, Arc::default()));
        rt.block_on(async {
            let (port, stats) = serve(data.clone(), Mode::ShortBody(cut as usize)).await;
            d.update("dl_a", |r, _| r.url = format!("http://127.0.0.1:{port}/file.bin"));
            let raw = librqbit::maglev_tls::client_builder().no_proxy().build().unwrap();
            let client = Client::plain(raw);

            let part = WorkerPart::new(0);
            let first = d.segment_loop("dl_a", &client, &shared, &part, None, "127.0.0.1", Lane::Primary).await;
            assert!(matches!(first, SegEnd::Done));
            assert!(part.current_request_moved(&shared.snapshot()));
            assert!(shared.early_reconnect_used.load(Ordering::Relaxed));

            let second = d.segment_loop("dl_a", &client, &shared, &WorkerPart::new(1), None, "127.0.0.1", Lane::Primary).await;
            assert!(matches!(second, SegEnd::Done));
            assert_eq!(
                closed_ranges(&stats),
                vec![(0, 2 * cut - 1), (cut, 2 * cut - 1), (2 * cut, total - 1), (3 * cut, total - 1)],
            );
            let windows = stats.windows.lock();
            let body_started = |start| windows.iter().find(|(from, ..)| *from == start).unwrap().2;
            assert!(body_started(3 * cut) - body_started(2 * cut) >= Duration::from_secs(1));
            assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), *data);
        });
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn four_parts_are_written_at_their_offsets_and_make_the_file() {
        let dir = tmpdir("e2e");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Normal).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let want: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        assert_eq!(closed_ranges(&stats), want);
        assert!(!part_path(&dir, "big.bin").exists());
        assert!(!sidecar_path(&dir, "big.bin").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_part_is_silent_only_while_it_waits_for_the_server() {
        let part = WorkerPart::new(0);
        assert!(!part.silent(60_000, false), "nothing was asked yet");
        part.listen(1_000);
        part.listen(5_000);
        assert!(!part.silent(8_999, false) && part.silent(9_000, false), "the first wait counts");
        assert!(!part.silent(15_999, true) && part.silent(16_000, true));
        part.answer_ms.store(100, Ordering::Relaxed);
        assert!(part.silent(4_000, false) && !part.silent(6_999, true));
        part.busy();
        assert!(!part.silent(60_000, false), "writing, a limiter or a rest is not the server's silence");
        assert!(!part.heard_within(60_000, OTHERS_MOVE));
        part.heard.store(59_000, Ordering::Relaxed);
        assert!(part.heard_within(60_000, OTHERS_MOVE) && !part.heard_within(60_001, OTHERS_MOVE));
    }

    /// The place of a silent connection is filled without counting as growth, and nothing is measured beside one.
    #[test]
    fn replacing_a_silent_connection_is_not_growth() {
        let mut replacing = 1;
        assert!(next_lane(Some(4), 7, &mut replacing) == Lane::Primary);
        assert_eq!(replacing, 0);
        assert!(next_lane(Some(4), 7, &mut replacing) == Lane::Trial);
        assert!(next_lane(Some(4), 3, &mut replacing) == Lane::Primary);
        assert!(next_lane(None, 7, &mut replacing) == Lane::Primary);

        let mut layout = plan_split(32 * MIN_PART_BYTES, 16);
        let part = WorkerPart::new(3);
        part.request_from.store(layout[3].pos, Ordering::Relaxed);
        part.heard.store(1_000, Ordering::Relaxed);
        assert!(!part.bringing(&layout, 1_000), "nothing is written yet");
        layout[3].pos += 1;
        assert!(part.bringing(&layout, 2_000) && !part.bringing(&layout, 2_001));
    }

    /// The second part's first connection stops in the middle and stays open. The first part is slow but alive. The silent one
    /// is replaced from its written position long before the 40 s stall rule.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_silent_connection_is_replaced_while_another_one_moves() {
        let dir = tmpdir("silent");
        let data = Arc::new(sample(BIG));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let second = plan_split(BIG as u64, 2)[1].start as usize;
        let asked: Arc<Mutex<Vec<usize>>> = Arc::default();
        let (body, seen) = (data.clone(), asked.clone());
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let (body, seen) = (body.clone(), seen.clone());
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        head.push(sock.read_u8().await?);
                    }
                    let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                    let range = head.split("range: bytes=").nth(1).and_then(|r| r.lines().next()).unwrap_or("0-");
                    let (from, to) = range.split_once('-').unwrap();
                    let from: usize = from.parse().unwrap();
                    let to: usize = to.trim().parse().unwrap_or(body.len() - 1);
                    sock.write_all(format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nContent-Range: bytes {from}-{to}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len(), to - from + 1
                    ).as_bytes()).await?;
                    if to > from && from >= second {
                        seen.lock().push(from);
                        if from == second {
                            sock.write_all(&body[from..from + 1024 * 1024]).await?;
                            tokio::time::sleep(Duration::from_secs(60)).await;
                            return Ok::<(), std::io::Error>(());
                        }
                    }
                    for block in body[from..=to].chunks(64 * 1024) {
                        sock.write_all(block).await?;
                        if to > from && from < second {
                            tokio::time::sleep(Duration::from_millis(100)).await;
                        }
                    }
                    sock.shutdown().await
                });
            }
        });
        let d = manager(&dir);
        let t0 = Instant::now();
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        wait_for(&d, "finished").await;
        assert!(t0.elapsed() < Duration::from_secs(30), "{:?}", t0.elapsed());
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let asked = asked.lock().clone();
        assert!(asked.len() >= 2 && asked[1] == second + 1024 * 1024, "bytes that came before the silence were lost: {asked:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_setting_of_one_uses_one_plain_connection() {
        let dir = tmpdir("one");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Normal).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":1}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(closed_ranges(&stats).is_empty(), "{:?}", stats.ranges.lock());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_200_on_a_segment_falls_back_to_one_connection_for_good() {
        let dir = tmpdir("fallback");
        let data = Arc::new(sample(BIG));
        let (port, _stats) = serve(data.clone(), Mode::Segment200).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(d.inner.lock().records.values().all(|r| r.split_off));
        // Saved, so a restart does not try to split again.
        let saved = std::fs::read_to_string(dir.join("maglev-downloads.json")).unwrap();
        assert!(saved.contains("\"split_off\":true"), "{saved}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The link `/link` leads to `place(n, over mobile data)` at its n-th request. An address under `/whole` sends the whole
    /// file with a 200, and one under `/other` has other bytes with the same tag and size. `slow`: 64 KiB per 50 ms. Gives the
    /// address and the range of every request that was not for the link itself.
    #[allow(clippy::type_complexity)]
    async fn serve_moving(data: Arc<Vec<u8>>, slow: bool, place: fn(usize, bool) -> String) -> (u16, Arc<Mutex<Vec<(String, u64, u64)>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let asked: Arc<Mutex<Vec<(String, u64, u64)>>> = Arc::default();
        let (links, seen) = (Arc::new(AtomicUsize::new(0)), asked.clone());
        let other: Arc<Vec<u8>> = Arc::new(data.iter().map(|b| !b).collect());
        tokio::spawn(async move {
            while let Ok((mut sock, from)) = listener.accept().await {
                let (data, other, links, seen) = (data.clone(), other.clone(), links.clone(), seen.clone());
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        head.push(sock.read_u8().await?);
                    }
                    let head = String::from_utf8_lossy(&head).into_owned();
                    let path = head.split(' ').nth(1).unwrap_or_default().to_string();
                    if path == "/link" {
                        let to = place(links.fetch_add(1, Ordering::SeqCst), boost::test_is_relay_port(from.port()));
                        let reply = format!("HTTP/1.1 302 Found\r\nLocation: {to}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                        sock.write_all(reply.as_bytes()).await?;
                        return sock.shutdown().await;
                    }
                    let last = data.len() as u64 - 1;
                    let range = head.to_ascii_lowercase().lines().find_map(|l| l.strip_prefix("range: bytes=").map(str::to_string));
                    let (mut a, mut b) = (0u64, last);
                    if let Some((from, to)) = range.as_deref().and_then(|r| r.split_once('-')) {
                        a = from.parse().unwrap();
                        b = to.parse().unwrap_or(last);
                    }
                    seen.lock().push((path.clone(), a, b));
                    let mut line = format!("206 Partial Content\r\nContent-Range: bytes {a}-{b}/{}", last + 1);
                    if path.starts_with("/whole") {
                        (a, b) = (0, last);
                        line = "200 OK".to_string();
                    }
                    let reply = format!(
                        "HTTP/1.1 {line}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        b - a + 1
                    );
                    sock.write_all(reply.as_bytes()).await?;
                    let bytes = if path.starts_with("/other") { &other } else { &data };
                    for block in bytes[a as usize..=b as usize].chunks(64 * 1024) {
                        sock.write_all(block).await?;
                        if slow && b > a {
                            tokio::time::sleep(Duration::from_millis(50)).await;
                        }
                    }
                    sock.shutdown().await
                });
            }
        });
        (port, asked)
    }

    /// Short ranges, which only a comparison asks for.
    fn slices(asked: &Mutex<Vec<(String, u64, u64)>>) -> usize {
        asked.lock().iter().filter(|(_, a, b)| b > a && b - a < OVERLAP_SLICE).count()
    }

    async fn moving(tag: &str, place: fn(usize, bool) -> String, compared: std::ops::RangeInclusive<usize>) {
        let dir = tmpdir(&format!("moving-{tag}"));
        let data = Arc::new(sample(BIG));
        let (port, asked) = serve_moving(data.clone(), false, place).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap();
        wait_for(&d, "finished").await;
        assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "{tag}: wrong bytes");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{tag} ended the split");
        assert!(compared.contains(&slices(&asked)), "{tag}: {:?}", asked.lock());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The probe and the first part end at one address, and every later request at another one.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_split_goes_on_when_the_link_leads_elsewhere_to_the_same_bytes() {
        // Another address is compared once, whichever part meets it first, and then known for the whole run.
        moving("mirror", |n, _| String::from(if n < 2 { "/a/big.bin" } else { "/b/big.bin" }), 1..=6).await;
        // A signature made for each request is no other address. Another `id` is.
        moving("signed", |n, _| format!("/a/big.bin?id=1&Expires={n}&Signature=s{n}"), 0..=0).await;
        moving("id", |n, _| format!("/a/big.bin?id={n}&Expires={n}&Signature=s{n}"), 1..=24).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn one_part_answered_with_the_whole_file_does_not_end_the_split() {
        moving("whole", |n, _| String::from(if n == 2 { "/whole/big.bin" } else { "/a/big.bin" }), 0..=0).await;
    }

    /// The same tag and size from another address, with other bytes: the download stops and none of them is in the file.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_split_never_joins_other_bytes_from_another_address() {
        let dir = tmpdir("moving-other");
        let data = Arc::new(sample(BIG));
        let (port, _) = serve_moving(data.clone(), false, |n, _| String::from(if n < 2 { "/a/big.bin" } else { "/other/big.bin" })).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap();
        let snap = wait_for(&d, "error").await;
        assert_eq!(snap["error"]["code"].as_str(), Some("FILE_CHANGED"), "{snap}");
        // Either address may answer a part first. What is saved comes from that one alone.
        let part = std::fs::read(part_path(&dir, "big.bin")).unwrap();
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
        let all = |flip: u8| saved.iter().all(|s| (s.start as usize..s.pos as usize).all(|i| part[i] == data[i] ^ flip));
        assert!(held_of(&saved) > 0 && (all(0) || all(0xff)), "bytes of two addresses were joined: {saved:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A link whose addresses are good for a few requests only.
    #[derive(Clone, Copy)]
    struct FewUses {
        /// How many requests one address serves. Then it answers 403, and the link leads to the next one.
        uses: usize,
        /// The first request for the front of the file is refused, so another part comes first.
        front_waits: bool,
        /// A body ends after this many bytes.
        cut: usize,
        /// From this address on every one has other bytes, with the same tag and size.
        other_from: usize,
        /// From this address on every one refuses at once.
        dead_from: usize,
    }

    const FEW: FewUses = FewUses { uses: 2, front_waits: false, cut: usize::MAX, other_from: usize::MAX, dead_from: usize::MAX };

    #[derive(Default)]
    struct Served {
        /// Requests, for the link and for its addresses.
        requests: AtomicUsize,
        /// Body bytes that were sent.
        sent: AtomicU64,
    }

    /// `/link` leads to `/s/N/big.bin`, 64 KiB per 20 ms. The same address is given until its requests are used up.
    async fn serve_few(data: Arc<Vec<u8>>, rule: FewUses) -> (u16, Arc<Served>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let stats = Arc::new(Served::default());
        // The address of the moment, and how often it was used.
        let now = Arc::new(Mutex::new((0usize, 0usize)));
        let front = Arc::new(AtomicBool::new(rule.front_waits));
        let other: Arc<Vec<u8>> = Arc::new(data.iter().map(|b| !b).collect());
        let served = stats.clone();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let (data, other, now, front, served) = (data.clone(), other.clone(), now.clone(), front.clone(), served.clone());
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        head.push(sock.read_u8().await?);
                    }
                    served.requests.fetch_add(1, Ordering::SeqCst);
                    let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                    let path = head.split(' ').nth(1).unwrap_or_default().to_string();
                    if path == "/link" {
                        let at = {
                            let mut now = now.lock();
                            if now.1 >= rule.uses {
                                *now = (now.0 + 1, 0);
                            }
                            now.0
                        };
                        // Parts that ask together are led to one address, before it is used.
                        tokio::time::sleep(Duration::from_millis(50)).await;
                        let reply = format!("HTTP/1.1 302 Found\r\nLocation: /s/{at}/big.bin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                        sock.write_all(reply.as_bytes()).await?;
                        return sock.shutdown().await;
                    }
                    let address: usize = path.split('/').nth(2).and_then(|n| n.parse().ok()).unwrap_or(usize::MAX);
                    let last = data.len() - 1;
                    let range = head.lines().find_map(|l| l.strip_prefix("range: bytes=")).unwrap_or("0-").to_string();
                    let (from, to) = range.split_once('-').unwrap();
                    let (from, to) = (from.parse::<usize>().unwrap(), to.trim().parse::<usize>().unwrap_or(last));
                    let waits = from == 0 && to > 0 && front.swap(false, Ordering::SeqCst);
                    let gives = !waits && address < rule.dead_from && {
                        let mut now = now.lock();
                        let fresh = address == now.0 && now.1 < rule.uses;
                        now.1 += usize::from(fresh);
                        fresh
                    };
                    if !gives {
                        sock.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
                        return sock.shutdown().await;
                    }
                    let reply = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nContent-Range: bytes {from}-{to}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        last + 1, to - from + 1
                    );
                    if address >= rule.other_from {
                        // The first file's address answers before any of these.
                        tokio::time::sleep(Duration::from_millis(300)).await;
                    }
                    sock.write_all(reply.as_bytes()).await?;
                    let bytes = if address >= rule.other_from { &other } else { &data };
                    let stop = to.min(from.saturating_add(rule.cut - 1));
                    for block in bytes[from..=stop].chunks(64 * 1024) {
                        sock.write_all(block).await?;
                        served.sent.fetch_add(block.len() as u64, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(20)).await;
                    }
                    sock.shutdown().await
                });
            }
        });
        (port, stats)
    }

    /// Runs one download from such a link until it is in `state`. Gives its folder, the row, and what the server saw.
    async fn from_few(tag: &str, data: &Arc<Vec<u8>>, segments: u32, rule: FewUses, state: &str) -> (PathBuf, Value, Arc<Served>) {
        let dir = tmpdir(&format!("few-{tag}"));
        let (port, stats) = serve_few(data.clone(), rule).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), &format!(r#"{{"segments":{segments},"name":"big.bin"}}"#)).unwrap();
        let snap = wait_for(&d, state).await;
        (dir, snap, stats)
    }

    /// Every address serves one or two requests. The file is whole, nearly nothing is sent twice, and the requests stay few,
    /// whichever part comes first, over one connection, and with every body cut short.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn addresses_good_for_a_few_requests_give_the_whole_file_cheaply() {
        let one = |tag: &'static str, segments: u32, rule: FewUses, most: usize| {
            // Auto plans 16 parts, and each of them is asked for with up to 128 KiB more than it needs.
            let mib = if segments == 0 { 32 } else { 16 };
            let data = Arc::new(sample(mib * 1024 * 1024 + 5));
            async move {
                let (dir, _, stats) = from_few(tag, &data, segments, rule, "finished").await;
                assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "{tag}: wrong bytes");
                let (requests, sent) = (stats.requests.load(Ordering::SeqCst), stats.sent.load(Ordering::SeqCst));
                assert!(sent <= data.len() as u64 * 11 / 10, "{tag}: {sent} bytes sent for {}", data.len());
                assert!(requests <= most, "{tag}: {requests} requests");
                let _ = std::fs::remove_dir_all(&dir);
            }
        };
        let cut = 3 * 1024 * 1024;
        tokio::join!(
            one("two", 4, FEW, 40),
            one("one", 4, FewUses { uses: 1, ..FEW }, 40),
            one("two-front", 4, FewUses { front_waits: true, ..FEW }, 40),
            one("one-front", 4, FewUses { uses: 1, front_waits: true, ..FEW }, 40),
            one("auto", 0, FEW, 80),
            one("single", 1, FewUses { uses: 1, cut, ..FEW }, 40),
            one("cut", 4, FewUses { cut, ..FEW }, 60),
        );
    }

    /// The same link when no address serves anything any more: the download waits for a new link soon, and keeps every byte.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn addresses_that_all_refuse_end_the_download_soon() {
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
        let one = |tag: &'static str, dead_from: usize| {
            let data = data.clone();
            async move {
                let t0 = Instant::now();
                let (dir, snap, stats) = from_few(tag, &data, 4, FewUses { dead_from, ..FEW }, "needs_link").await;
                assert!(t0.elapsed() < Duration::from_secs(40), "{tag}: took {:?}", t0.elapsed());
                assert!(stats.requests.load(Ordering::SeqCst) <= 50, "{tag}: {:?}", stats.requests);
                assert!(stats.sent.load(Ordering::SeqCst) <= data.len() as u64, "{tag}: {:?}", stats.sent);
                let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
                assert!(held_of(&saved) > 0, "{tag}: {saved:?}");
                assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&saved)), "{tag}");
                let part = std::fs::read(part_path(&dir, "big.bin")).unwrap();
                assert!(saved.iter().all(|s| part[s.start as usize..s.pos as usize] == data[s.start as usize..s.pos as usize]), "{tag}");
                let _ = std::fs::remove_dir_all(&dir);
            }
        };
        // After the first parts, and after the parts began to go one at a time.
        tokio::join!(one("dead", 2), one("dead-later", 4));
    }

    /// Later addresses have other bytes with the same tag and size. The front comes from one of them with nothing before it to
    /// compare. The gap between it and the part that came first never closes, and what stays is from one file.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn addresses_good_for_one_request_never_mix_two_files() {
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
        let one = |tag: &'static str, rule: FewUses| {
            let data = data.clone();
            async move {
                let (dir, snap, _) = from_few(tag, &data, 4, rule, "error").await;
                assert_eq!(snap["error"]["code"].as_str(), Some("FILE_CHANGED"), "{tag}: {snap}");
                let part = std::fs::read(part_path(&dir, "big.bin")).unwrap();
                let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
                let same = saved.iter().all(|s| part[s.start as usize..s.pos as usize] == data[s.start as usize..s.pos as usize]);
                assert!(held_of(&saved) > 0 && same, "{tag}: bytes of two files were joined: {saved:?}");
                let _ = std::fs::remove_dir_all(&dir);
            }
        };
        // The probe used the first address up, so the second one gives the first part.
        let rule = FewUses { uses: 1, other_from: 2, ..FEW };
        tokio::join!(one("other", rule), one("other-front", FewUses { front_waits: true, ..rule }));
    }

    /// What a scripted server does with one request.
    enum Say {
        To(String),
        /// The range, but it stops after `most` bytes and then breaks off, or goes silent with `hang`. `other`: of another file.
        Bytes { other: bool, most: u64, hang: bool },
        Whole,
        Status(&'static str),
        Drop,
    }

    const FILE: Say = Say::Bytes { other: false, most: u64::MAX, hang: false };
    const REFUSES: Say = Say::Status("403 Forbidden");
    const MIB: u64 = 1024 * 1024;

    fn fresh_address(given: &AtomicUsize) -> Say {
        Say::To(format!("/s/{}", given.fetch_add(1, Ordering::SeqCst)))
    }

    /// Only a comparison asks for so little.
    fn compares(a: u64, b: u64) -> bool {
        b > a && b - a < OVERLAP_SLICE
    }

    /// `say` gets the path and the range, and answers after that many milliseconds. Every answer has the same tag and size. The
    /// other file has the same first `same` bytes. Gives the address and the range of every request.
    #[allow(clippy::type_complexity)]
    async fn serve_script(
        data: Arc<Vec<u8>>, same: u64, say: impl Fn(&str, u64, u64) -> (u64, Say) + Send + Sync + 'static,
    ) -> (u16, Arc<Mutex<Vec<(String, u64, u64)>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let asked: Arc<Mutex<Vec<(String, u64, u64)>>> = Arc::default();
        let other: Arc<Vec<u8>> = Arc::new(data.iter().enumerate().map(|(i, b)| if (i as u64) < same { *b } else { !b }).collect());
        let (say, seen) = (Arc::new(say), asked.clone());
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let (data, other, say, seen) = (data.clone(), other.clone(), say.clone(), seen.clone());
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        head.push(sock.read_u8().await?);
                    }
                    let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                    let path = head.split(' ').nth(1).unwrap_or_default().to_string();
                    let last = data.len() as u64 - 1;
                    let range = head.lines().find_map(|l| l.strip_prefix("range: bytes=")).unwrap_or("0-").to_string();
                    let (a, b) = range.split_once('-').unwrap();
                    let (mut a, mut b) = (a.parse::<u64>().unwrap(), b.trim().parse::<u64>().unwrap_or(last));
                    seen.lock().push((path.clone(), a, b));
                    let (wait, what) = say(&path, a, b);
                    tokio::time::sleep(Duration::from_millis(wait)).await;
                    let mut line = format!("206 Partial Content\r\nContent-Range: bytes {a}-{b}/{}", last + 1);
                    let (bytes, most, hang) = match what {
                        Say::Drop => return Ok(()),
                        Say::To(to) => {
                            let reply = format!("HTTP/1.1 302 Found\r\nLocation: {to}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                            sock.write_all(reply.as_bytes()).await?;
                            return sock.shutdown().await;
                        }
                        Say::Status(status) => {
                            let reply = format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                            sock.write_all(reply.as_bytes()).await?;
                            return sock.shutdown().await;
                        }
                        Say::Whole => {
                            (a, b) = (0, last);
                            line = "200 OK".to_string();
                            (&data, u64::MAX, false)
                        }
                        Say::Bytes { other: false, most, hang } => (&data, most, hang),
                        Say::Bytes { most, hang, .. } => (&other, most, hang),
                    };
                    let reply = format!(
                        "HTTP/1.1 {line}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        b - a + 1
                    );
                    sock.write_all(reply.as_bytes()).await?;
                    let stop = b.min(a.saturating_add(most - 1));
                    for block in bytes[a as usize..=stop as usize].chunks(64 * 1024) {
                        sock.write_all(block).await?;
                        tokio::time::sleep(Duration::from_millis(5)).await;
                    }
                    if hang {
                        tokio::time::sleep(Duration::from_secs(300)).await;
                    }
                    sock.shutdown().await
                });
            }
        });
        (port, asked)
    }

    /// Waits until so many bytes are written.
    async fn wait_held(d: &Arc<Downloads>, least: u64) {
        let t0 = Instant::now();
        loop {
            let snap = d.snapshots().first().cloned().unwrap_or(Value::Null);
            if snap["downloaded"].as_u64() >= Some(least) {
                return;
            }
            assert!(t0.elapsed() < Duration::from_secs(20), "not {least} bytes yet: {snap}");
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    /// A gap is half filled with bytes of another file that has the same tag and size, and you pause. After that the link leads to
    /// an address that answers everything with the first file. `front`: the gap is at the front of the file, and the address
    /// comes with a new link. Else the two files are equal up to the gap, and the address is the one the first bytes came from.
    async fn half_filled(tag: &str, front: bool) {
        let dir = tmpdir(&format!("half-{tag}"));
        let data = Arc::new(sample(BIG));
        let third = plan_split(BIG as u64, 4)[2].start;
        let same = if front { 0 } else { MIB };
        let back = Arc::new(AtomicBool::new(false));
        let (good, given) = (back.clone(), AtomicUsize::new(0));
        let (port, _) = serve_script(data.clone(), same, move |path, a, b| {
            let good = good.load(Ordering::SeqCst);
            match path {
                "/link" if good || (a == third && b > a) || (a == 0 && !front) => (0, Say::To("/k".into())),
                "/link" => (0, fresh_address(&given)),
                "/k" | "/k2" => (0, Say::Bytes { other: false, most: if good { u64::MAX } else { MIB }, hang: false }),
                _ if compares(a, b) => (0, REFUSES),
                _ => (300, Say::Bytes { other: true, most: same.saturating_sub(a) + MIB / 2, hang: true }),
            }
        })
        .await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap().id;
        wait_held(&d, same + MIB + MIB / 4).await;
        d.pause(&id).unwrap();
        super::super::tests::stop_saved(&d, &id);
        back.store(true, Ordering::SeqCst);
        if front {
            d.refresh_url(&id, &format!("http://127.0.0.1:{port}/k2"), "").await.unwrap();
        }
        let _ = d.resume(&id);
        let snap = wait_for(&d, "error").await;
        assert_eq!(snap["error"]["code"].as_str(), Some("FILE_CHANGED"), "{tag}: {snap}");
        let part = std::fs::read(part_path(&dir, "big.bin")).unwrap();
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
        assert!(held_of(&saved) >= same + MIB, "{tag}: proven bytes are gone: {saved:?}");
        let whole = saved.iter().all(|s| part[s.start as usize..s.pos as usize] == data[s.start as usize..s.pos as usize]);
        assert!(whole, "{tag}: bytes of two files were joined: {saved:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_new_link_does_not_vouch_for_a_front_nobody_compared() {
        half_filled("front", true).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn the_first_address_does_not_close_a_gap_that_another_one_half_filled() {
        half_filled("gap", false).await;
    }

    /// The last range has to wait a minute. Those before it don't, also when they have to come one at a time.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_range_that_has_to_wait_holds_up_only_those_behind_it() {
        let dir = tmpdir("script-wait");
        let data = Arc::new(sample(BIG));
        let last = plan_split(BIG as u64, 4)[3].start;
        let (given, told) = (AtomicUsize::new(0), AtomicBool::new(false));
        let (port, asked) = serve_script(data.clone(), 0, move |path, a, b| match path {
            "/link" => (0, fresh_address(&given)),
            _ if compares(a, b) => (500, REFUSES),
            _ if a >= last && !told.swap(true, Ordering::SeqCst) => (0, Say::Status("429 Too Many Requests\r\nRetry-After: 60")),
            _ => (0, FILE),
        })
        .await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap().id;
        wait_held(&d, last).await;
        assert_eq!(asked.lock().iter().filter(|(path, a, _)| path != "/link" && *a >= last).count(), 1, "the wait was cut short");
        d.pause(&id).unwrap();
        super::super::tests::stop_saved(&d, &id);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The last part began beside others, and its address sends the whole file until the parts before it are done. That is no reason
    /// to end the split once the parts go one at a time.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_part_from_before_the_change_does_not_end_the_split() {
        let dir = tmpdir("script-older");
        let data = Arc::new(sample(BIG));
        let plan = plan_split(BIG as u64, 4);
        let (third, last) = (plan[2].start, plan[3].start);
        let (given, kept, ready) = (AtomicUsize::new(0), AtomicUsize::new(0), AtomicBool::new(false));
        let (port, _) = serve_script(data.clone(), 0, move |path, a, b| {
            if a + OVERLAP_SLICE == third && !compares(a, b) {
                ready.store(true, Ordering::SeqCst);
            }
            match path {
                "/link" if a >= last => (0, Say::To("/keep".into())),
                "/link" => (0, fresh_address(&given)),
                "/keep" if kept.fetch_add(1, Ordering::SeqCst) == 0 => (0, Say::Bytes { other: false, most: MIB, hang: false }),
                "/keep" if !ready.load(Ordering::SeqCst) => (0, Say::Whole),
                "/keep" => (0, FILE),
                _ if compares(a, b) => (0, REFUSES),
                _ => (300, FILE),
            }
        })
        .await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap();
        wait_for(&d, "finished").await;
        assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "wrong bytes");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off), "the split ended");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The first three comparisons lose their connection. That says nothing about the addresses, so the parts stay side by side.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_short_loss_of_the_network_does_not_end_the_parallel_parts() {
        let dir = tmpdir("script-lost");
        let data = Arc::new(sample(BIG));
        let (given, met) = (AtomicUsize::new(0), Mutex::new(Vec::<String>::new()));
        let (port, asked) = serve_script(data.clone(), 0, move |path, a, b| {
            if path == "/link" {
                return (0, fresh_address(&given));
            }
            if !compares(a, b) {
                return (0, FILE);
            }
            let mut met = met.lock();
            let nth = met.iter().position(|p| p == path).unwrap_or(met.len());
            if nth == met.len() {
                met.push(path.to_string());
            }
            (0, if nth < 3 { Say::Drop } else { FILE })
        })
        .await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":4,"name":"big.bin"}"#).unwrap();
        wait_for(&d, "finished").await;
        assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "wrong bytes");
        // Only a part that proves itself asks for the saved bytes before it as well.
        let plan = plan_split(BIG as u64, 4);
        let alone = asked.lock().iter().any(|&(_, a, b)| !compares(a, b) && plan.iter().any(|s| s.start == a + OVERLAP_SLICE));
        assert!(!alone, "{:?}", asked.lock());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_answer_is_compared_only_where_it_covers_saved_bytes() {
        let saved = b"abcd";
        // Before, across and after the saved bytes at 10..14.
        assert!(agrees(b"zz", 8, saved, 10) && agrees(b"zzab", 8, saved, 10) && agrees(b"cdzz", 12, saved, 10) && agrees(b"zz", 14, saved, 10));
        assert!(agrees(b"zabcdz", 9, saved, 10) && agrees(b"", 11, saved, 10) && agrees(b"zz", 10, b"", 10));
        assert!(!agrees(b"zzax", 8, saved, 10) && !agrees(b"xdzz", 12, saved, 10) && !agrees(b"bb", 11, saved, 10));
    }

    /// Was one byte asked for, and nothing else?
    fn one_byte(range: &str) -> bool {
        range.split_once('-').is_some_and(|(a, b)| a == b)
    }

    /// A 403, 404 or 410 to a part whose link still serves one connection is no refusal of the download: one byte, asked for
    /// with nothing beside it, tells, and the download goes on by itself. No byte is saved behind the first gap here, so one
    /// plain connection takes the rest.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_segment_ends_the_split_when_one_connection_is_served() {
        let one = |status: &'static str| async move {
            let dir = tmpdir(&format!("segment-{}", &status[..3]));
            let data = Arc::new(sample(BIG));
            let (port, stats) = serve(data.clone(), Mode::ExtraRefused(status, &[])).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{status}");
            assert!(stats.refused.load(Ordering::SeqCst) >= 1, "{status}: no part was refused");
            let alone = stats.alone.lock().clone();
            // The part that was served is finished first, so the question comes where the second part begins.
            let second = plan_split(BIG as u64, 4)[1].start;
            assert!(alone.first().is_some_and(|(r, _)| *r == format!("{second}-{second}")), "{status}: {alone:?}");
            assert!(d.inner.lock().records.values().all(|r| r.split_off), "{status}");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one("403 Forbidden"), one("404 Not Found"), one("410 Gone"));
    }

    /// The parts that asked for more than one byte, in file order.
    fn part_ranges(stats: &Stats) -> Vec<(u64, u64)> {
        closed_ranges(stats).into_iter().filter(|(a, b)| b > a).collect()
    }

    /// Two of four parts are refused when the first and the last are saved, and the one byte asked for alone is served. No
    /// saved byte is fetched again: the two missing parts come one after the other, whatever the refusal was.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_refused_part_costs_no_saved_byte_when_one_connection_is_served() {
        let one = |tag: &'static str, line: &'static str| async move {
            let dir = tmpdir(&format!("midway-{tag}"));
            let data = Arc::new(sample(BIG));
            let (port, stats) = serve(data.clone(), Mode::Midway { line, alone: &[], again: 0 }).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{tag}");
            let plan: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
            let alone = stats.alone.lock().clone();
            assert_eq!(alone.len(), 1, "{tag}: {alone:?}");
            assert_eq!(alone[0].0, format!("{0}-{0}", plan[1].0), "{tag}");
            assert_eq!(part_ranges(&stats), [plan[0], plan[1], plan[1], plan[2], plan[2], plan[3]], "{tag}");
            assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "{tag} fell back to one connection");
            let mut late: Vec<_> = stats.windows.lock().iter().filter(|w| w.1 > w.0 && (w.0 == plan[1].0 || w.0 == plan[2].0)).copied().collect();
            late.sort_by_key(|w| w.2);
            assert_eq!(late.len(), 2, "{tag}");
            assert!(late[0].3 <= late[1].2, "{tag}: two connections at once");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{tag} ended the split");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(
            one("403", "403 Forbidden"),
            one("404", "404 Not Found"),
            one("410", "410 Gone"),
            one("check", "503 Service Unavailable\r\ncf-mitigated: challenge"),
        );
    }

    /// The first and the last of four parts are saved, and nothing else.
    fn assert_two_parts_saved(dir: &Path, data: &[u8], snap: &Value, tag: &str) {
        let saved = Sidecar::load(&sidecar_path(dir, "big.bin")).expect("sidecar").segments;
        assert!(saved.len() == 4 && valid_layout(&saved, BIG as u64), "{tag}: {saved:?}");
        let whole: Vec<bool> = saved.iter().map(|s| s.pos > s.end).collect();
        assert_eq!(whole, [true, false, false, true], "{tag}: {saved:?}");
        assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&saved)), "{tag}");
        let part = std::fs::read(part_path(dir, "big.bin")).unwrap();
        for s in &saved {
            let (a, b) = (s.start as usize, s.pos as usize);
            assert!(part[a..b] == data[a..b], "{tag}: wrong bytes in {s:?}");
        }
    }

    /// The file is gone: the one byte asked for alone gets a 404 as well. The download ends with that error after this one
    /// request and keeps every part, so when the file is back, Try again fetches only what is missing.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_file_that_goes_away_keeps_every_part_for_a_later_try() {
        let dir = tmpdir("gone");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Midway { line: "404 Not Found", alone: &[404], again: 0 }).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap().id;
        let snap = wait_for(&d, "error").await;
        assert_eq!((snap["error"]["code"].as_str(), snap["error"]["http_status"].as_u64()), (Some("HTTP_STATUS"), Some(404)), "{snap}");
        assert_eq!(stats.alone.lock().len(), 1, "asked again");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off), "the split was given up");
        assert_two_parts_saved(&dir, &data, &snap, "404");

        let before = stats.ranges.lock().len();
        d.retry(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let plan = plan_split(BIG as u64, 4);
        let mut asked: Vec<String> = stats.ranges.lock()[before..].iter().filter(|r| r.as_str() != "0-0").cloned().collect();
        asked.sort();
        let mut missing: Vec<String> = plan[1..3].iter().map(|s| format!("{}-{}", s.start, s.end)).collect();
        missing.sort();
        assert_eq!(asked, missing, "saved bytes were fetched again");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The one byte is served, and then the parts are refused again with one connection open. That is about the download, so
    /// nothing is asked for alone a second time: it ends as over one connection, with every byte. Once or twice may pass.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_refusal_of_the_only_connection_ends_the_download_with_every_byte() {
        let one = |tag: &'static str, line: &'static str, again: usize, ends: &'static str, code: Option<&'static str>, most: usize| async move {
            let dir = tmpdir(&format!("midway-again-{tag}"));
            let data = Arc::new(sample(BIG));
            let (port, stats) = serve(data.clone(), Mode::Midway { line, alone: &[], again }).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
            let snap = wait_for(&d, ends).await;
            assert_eq!(stats.alone.lock().len(), 1, "{tag}: asked alone again");
            // The first two are the parts that were open beside each other.
            let refused = stats.refused.load(Ordering::SeqCst);
            assert!(refused <= 2 + most, "{tag}: refused {refused} times");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{tag} ended the split");
            if ends == "finished" {
                assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{tag}");
            } else {
                assert_eq!(snap["error"]["code"].as_str(), code, "{tag}: {snap}");
                assert_two_parts_saved(&dir, &data, &snap, tag);
            }
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(
            one("404", "404 Not Found", usize::MAX, "error", Some("HTTP_STATUS"), 4),
            one("410", "410 Gone", usize::MAX, "needs_link", Some("LINK_EXPIRED"), 4),
            one("check", "403 Forbidden\r\ncf-mitigated: challenge", usize::MAX, "needs_link", Some("SITE_CHECK"), 1),
            one("twice", "404 Not Found", 2, "finished", None, 2),
        );
    }

    /// The one request alone gets the same 401 or 410: the link is over. The download waits for a new one at once, still
    /// split, with the bytes of every part.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_segment_refused_alone_too_waits_for_a_new_link_with_every_byte() {
        let one = |line: &'static str, status: u16, alone: &'static [u16]| async move {
            let dir = tmpdir(&format!("refused-alone-{status}"));
            let data = Arc::new(sample(BIG));
            let (port, stats) = serve(data.clone(), Mode::ExtraRefused(line, alone)).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
            let snap = wait_for(&d, "needs_link").await;
            assert_eq!(snap["error"]["http_status"].as_u64(), Some(u64::from(status)), "{snap}");
            assert_eq!(stats.alone.lock().len(), 1, "{status}: asked again");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{status} ended the split");
            let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
            assert!(saved.len() == 4 && valid_layout(&saved, BIG as u64), "{status}: {saved:?}");
            assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&saved)), "{status}");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one("401 Unauthorized", 401, &[401]), one("410 Gone", 410, &[410]));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn split_handoff_keeps_the_delay_of_the_request_alone() {
        let dir = tmpdir("alone-paused");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::ExtraRefused("403 Forbidden", &[503])).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap().id;
        let first = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                if d.snapshots()[0]["stalled"] == true {
                    if let Some((_, at)) = stats.alone.lock().first() {
                        break *at;
                    }
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("the single request never entered backoff");
        d.pause(&id).unwrap();
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        let next = stats.alone.lock()[1].1;
        assert!(next >= first + Duration::from_secs(3), "retried alone after {:?}", next - first);
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The one request alone meets a busy server, then a broken connection. Neither says anything about the link: the
    /// server gets the break it named, and the request is made again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_request_alone_waits_for_a_busy_server_and_survives_a_broken_connection() {
        let dir = tmpdir("alone-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::ExtraRefused("403 Forbidden", &[503, 0])).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let alone = stats.alone.lock().clone();
        assert!(alone.len() >= 4 && alone[..3].iter().all(|(r, _)| one_byte(r)), "{alone:?}");
        // The first wait without a Retry-After is at most 1.25 s.
        let wait = alone[1].1 - alone[0].1;
        assert!(wait >= Duration::from_secs(3), "asked again after {wait:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A server that stays busy for the one request alone is given up on after the usual number of tries, with the bytes of
    /// every part kept for the next start.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_request_alone_gives_up_after_the_usual_tries_and_keeps_every_part() {
        let dir = tmpdir("alone-limit");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::ExtraRefused("403 Forbidden", &[503, 503, 503])).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap().id;
        let t0 = Instant::now();
        while stats.alone.lock().is_empty() {
            assert!(t0.elapsed() < Duration::from_secs(20), "no request alone");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        // The tries before the last one would take minutes. No part runs now, so nothing sets the count back.
        d.update(&id, |_, live| live.attempts = MAX_ATTEMPTS);
        let snap = wait_for(&d, "error").await;
        assert_eq!(snap["error"]["code"], "NETWORK", "{snap}");
        assert!(stats.alone.lock().len() <= 2, "asked again after the last try");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off), "the split was given up");
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
        assert!(saved.len() == 4 && valid_layout(&saved, BIG as u64), "{saved:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The same with a check, whatever status it has: a site that sends one only to a connection too many gives the file
    /// over one, so nobody has to open its page.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_check_on_an_extra_part_stops_nothing_when_one_connection_is_served() {
        let one = |status: &'static str| async move {
            let dir = tmpdir(&format!("extra-check-{}", &status[..3]));
            let data = Arc::new(sample(BIG));
            let (port, stats) = serve(data.clone(), Mode::ExtraRefused(status, &[])).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{status}");
            assert!(stats.refused.load(Ordering::SeqCst) >= 1, "{status}: no part was refused");
            assert!(d.inner.lock().records.values().all(|r| r.split_off), "{status}");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one("503 Service Unavailable\r\ncf-mitigated: challenge"), one("403 Forbidden\r\ncf-mitigated: challenge"));
    }

    /// What `serve_one_open` counts.
    #[derive(Default)]
    struct OneOpen {
        /// Connections that are open now, idle ones too.
        open: AtomicUsize,
        /// Parts sent whole.
        sent: AtomicUsize,
        /// Only one connection is allowed from here on.
        strict: std::sync::atomic::AtomicBool,
    }

    /// A server that keeps its connections open between requests. Once it is strict, a request gets a 404 while any other
    /// connection is open, also an idle one. Without `tail`, the first and the last of four parts are served, and only then
    /// do the two between them get a 404; the first request for one byte makes it strict. With `tail`, the first of two parts
    /// comes slowly, and the tail taken from it breaks off after 256 KiB, which makes it strict.
    async fn serve_one_open(data: Arc<Vec<u8>>, tail: bool) -> u16 {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let st = Arc::new(OneOpen::default());
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                let (data, st) = (data.clone(), st.clone());
                tokio::spawn(async move {
                    st.open.fetch_add(1, Ordering::SeqCst);
                    let _ = answer_while_open(&mut sock, &data, tail, &st).await;
                    drop(sock);
                    st.open.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        port
    }

    async fn answer_while_open(sock: &mut TcpStream, data: &[u8], tail: bool, st: &OneOpen) -> std::io::Result<()> {
        let plan = plan_split(data.len() as u64, if tail { 2 } else { 4 });
        loop {
            let mut head = Vec::new();
            while !head.ends_with(b"\r\n\r\n") {
                head.push(sock.read_u8().await?);
            }
            let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
            let range = head.lines().find_map(|l| l.strip_prefix("range: bytes=")?.split_once('-'));
            // An open range is one plain connection, which neither case may end in.
            let Some((a, b)) = range.and_then(|(a, b)| Some((a.parse::<u64>().ok()?, b.parse::<u64>().ok()?))) else {
                return Ok(());
            };
            if !tail && a == b && a > 0 {
                st.strict.store(true, Ordering::SeqCst);
            }
            let strict = st.strict.load(Ordering::SeqCst);
            let refuse = if strict {
                // Time to see which connections the client has closed.
                tokio::time::sleep(Duration::from_millis(300)).await;
                st.open.load(Ordering::SeqCst) > 1
            } else if !tail && (a == plan[1].start || a == plan[2].start) {
                while st.sent.load(Ordering::SeqCst) < 2 {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
                // Time for the client to write the last bytes of both.
                tokio::time::sleep(Duration::from_millis(500)).await;
                true
            } else {
                false
            };
            if refuse {
                sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await?;
                continue;
            }
            let breaks = tail && !strict && a > 0 && b == plan[0].end;
            let answer = format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\nContent-Range: bytes {a}-{b}/{}\r\n\r\n",
                b - a + 1,
                data.len()
            );
            sock.write_all(answer.as_bytes()).await?;
            for (i, piece) in data[a as usize..=b as usize].chunks(64 * 1024).enumerate() {
                if breaks && i == 4 {
                    st.strict.store(true, Ordering::SeqCst);
                    return Ok(());
                }
                sock.write_all(piece).await?;
                if tail && a == 0 && b > 0 {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
            }
            if b > a {
                st.sent.fetch_add(1, Ordering::SeqCst);
            }
        }
    }

    /// A server that allows one connection may count the idle ones of the parts that are done. They are closed before the one
    /// byte is asked for alone, the parts then go on over the connection that got it, and a tail that was refused is asked
    /// for again with none of them open. Otherwise a download that one connection gets would stop here.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn no_idle_connection_stays_open_beside_a_request_alone() {
        let one = |tail: bool| async move {
            let dir = tmpdir(&format!("one-open-{tail}"));
            let data = Arc::new(sample(16 * 1024 * 1024 + 5));
            let port = serve_one_open(data.clone(), tail).await;
            let d = manager(&dir);
            let options = if tail { r#"{"segments":2}"# } else { r#"{"segments":4}"# };
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), options).unwrap();
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "tail: {tail}");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "tail: {tail}: ended the split");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one(false), one(true));
    }

    #[test]
    fn only_adaptive_youtube_media_needs_short_ranges() {
        let media = "https://rr3.googlevideo.com/videoplayback";
        assert_eq!(chunk_span(media), Some(8 * 1024 * 1024));
        assert_eq!(chunk_span(&format!("{media}?ratebypass=yes")), None);
        assert_eq!(chunk_span("https://example.com/videoplayback"), None);
        assert_eq!(chunk_span("https://rr3.googlevideo.com/other"), None);
    }

    /// Every lane uses bounded ranges from the first request, including after a refusal leaves one connection.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_refused_part_of_a_youtube_file_goes_on_in_pieces() {
        let dir = tmpdir("midway-pieces");
        // Four parts of 10 MiB: a whole piece and a shorter one each.
        let data = Arc::new(sample(40 * 1024 * 1024));
        let (port, stats) = serve(data.clone(), Mode::Midway { line: "403 Forbidden", alone: &[], again: 0 }).await;
        let d = manager(&dir);
        let host = "googlevideo.com";
        // The name leads to the test server.
        let here = std::net::SocketAddr::from(([127, 0, 0, 1], port));
        let client = librqbit::maglev_tls::client_builder().no_proxy().resolve(host, here).build().unwrap();
        d.clients.lock().insert((None, LanScope::for_host(host, false, &[]), true), Client::plain(client), 16);
        d.add(&format!("http://{host}:{port}/videoplayback"), r#"{"segments":4,"name":"big.bin"}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.alone.lock().len(), 1);
        let plan = plan_split(data.len() as u64, 4);
        // The middle lanes retry their refused first piece once.
        let mut want: Vec<_> = plan[1..3].iter().map(|s| (s.start, s.start + PART_CHUNK - 1)).collect();
        for s in &plan {
            want.push((s.start, s.start + PART_CHUNK - 1));
            want.push((s.start + PART_CHUNK, s.end));
        }
        want.sort();
        assert_eq!(part_ranges(&stats), want);
        assert!(d.inner.lock().records.values().all(|r| !r.split_off), "ended the split");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// YouTube sends a date and no ETag. Its files still never come in one long request, a broken range is followed by the
    /// rest, and a date that changed meanwhile keeps what is saved and stops.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_youtube_file_with_only_a_date_comes_in_short_ranges() {
        for changes in [false, true] {
            let dir = tmpdir(&format!("dated-pieces-{changes}"));
            let data = Arc::new(sample(2 * PART_CHUNK as usize + 1000));
            let last = data.len() as u64 - 1;
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let here = listener.local_addr().unwrap();
            let asked: Arc<Mutex<Vec<(u64, u64)>>> = Arc::default();
            let (body, seen) = (data.clone(), asked.clone());
            tokio::spawn(async move {
                let broke = Arc::new(AtomicBool::new(false));
                while let Ok((mut sock, _)) = listener.accept().await {
                    let (body, seen, broke) = (body.clone(), seen.clone(), broke.clone());
                    tokio::spawn(async move {
                        let mut head = Vec::new();
                        while !head.ends_with(b"\r\n\r\n") {
                            head.push(sock.read_u8().await?);
                        }
                        let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                        let range = head.lines().find_map(|l| l.strip_prefix("range: bytes=")).unwrap_or("0-");
                        let (a, b) = range.split_once('-').unwrap();
                        let (a, b): (u64, u64) = (a.parse().unwrap(), b.parse().unwrap_or(u64::MAX));
                        seen.lock().push((a, b));
                        let b = b.min(last);
                        let date = if changes && broke.load(Ordering::SeqCst) { "Tue, 02 Jan 2024 00:00:00 GMT" } else { "Mon, 01 Jan 2024 00:00:00 GMT" };
                        let reply = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nLast-Modified: {date}\r\nContent-Range: bytes {a}-{b}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            last + 1, b - a + 1
                        );
                        sock.write_all(reply.as_bytes()).await?;
                        let mut end = b as usize;
                        if a == PART_CHUNK && !broke.swap(true, Ordering::SeqCst) {
                            end = a as usize + 1024 * 1024 - 1;
                        }
                        sock.write_all(&body[a as usize..=end]).await?;
                        sock.shutdown().await
                    });
                }
            });
            let d = manager(&dir);
            let host = "googlevideo.com";
            let client = librqbit::maglev_tls::client_builder().no_proxy().resolve(host, here).build().unwrap();
            d.clients.lock().insert((None, LanScope::for_host(host, false, &[]), true), Client::plain(client), 16);
            d.add(&format!("http://{host}:{}/videoplayback", here.port()), r#"{"name":"big.bin"}"#).unwrap();
            let snap = wait_for(&d, if changes { "error" } else { "finished" }).await;
            let asked = asked.lock().clone();
            assert!(asked.iter().all(|(a, b)| b - a < PART_CHUNK), "one long request: {asked:?}");
            let broken_at = PART_CHUNK + 1024 * 1024;
            assert!(asked.contains(&(0, PART_CHUNK - 1)) && asked.contains(&(broken_at, last)), "{asked:?}");
            if changes {
                assert_eq!(snap["error"]["code"].as_str(), Some("FILE_CHANGED"), "{snap}");
                assert_eq!(snap["downloaded"].as_u64(), Some(broken_at), "{snap}");
                assert!(std::fs::read(part_path(&dir, "big.bin")).unwrap()[..broken_at as usize] == data[..broken_at as usize]);
            } else {
                assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data);
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    /// The link of a video-site read runs out, and some sites then answer 404. The app reads the page again only for a
    /// download that waits for a link, so this one waits, and the fresh link goes on from every part.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_404_on_a_video_site_download_waits_for_a_fresh_link_with_every_byte() {
        let dir = tmpdir("read-gone");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Midway { line: "404 Not Found", alone: &[404], again: 0 }).await;
        let d = manager(&dir);
        let url = format!("http://127.0.0.1:{port}/big.bin");
        let id = d.add(&url, r#"{"segments":4,"page_url":"https://site.test/p","from_read":true}"#).unwrap().id;
        let snap = wait_for(&d, "needs_link").await;
        assert_eq!((snap["error"]["code"].as_str(), snap["error"]["http_status"].as_u64()), (Some("LINK_EXPIRED"), Some(404)), "{snap}");
        assert_two_parts_saved(&dir, &data, &snap, "read");

        let before = stats.ranges.lock().len();
        d.refresh_url(&id, &url, r#"{"from_read":true}"#).await.unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let plan = plan_split(BIG as u64, 4);
        // Besides the parts, a new link is only asked for short slices to compare.
        let long = |r: &&String| r.split_once('-').is_some_and(|(a, b)| b.parse::<u64>().map_or(true, |b| b - a.parse::<u64>().unwrap() > MIN_PART_BYTES));
        let mut asked: Vec<String> = stats.ranges.lock()[before..].iter().filter(long).cloned().collect();
        asked.sort();
        let mut missing: Vec<String> = plan[1..3].iter().map(|s| format!("{}-{}", s.start, s.end)).collect();
        missing.sort();
        assert_eq!(asked, missing, "saved bytes were fetched again");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Only three 403s in a row mean the link. The one byte asked for alone was served in between, so a refusal after it, as
    /// while the server still counts an old connection, is the first again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_served_request_alone_starts_the_count_of_refusals_again() {
        let dir = tmpdir("alone-count");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::ExtraRefused("403 Forbidden", &[403, 403, 206, 403])).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(stats.alone.lock().len() >= 5, "the fourth request was not refused");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn each_segment_resumes_from_its_own_saved_offset() {
        for count in [4, 64, 128, 256] {
            resume_saved_ranges(count).await;
        }
    }

    async fn resume_saved_ranges(count: u32) {
        let dir = tmpdir(&format!("resume-{count}"));
        let data = Arc::new(sample(BIG));
        let total = BIG as u64;
        let (port, stats) = serve(data.clone(), Mode::Normal).await;
        let url = format!("http://127.0.0.1:{port}/big.bin");
        let mut segs = plan_split(total, count);
        segs[0].pos = segs[0].end + 1; // done
        segs[1].pos = segs[1].start + 1000;
        // segment 2 has not started
        segs[3].pos = segs[3].start + 777_777.min(segs[3].end - segs[3].start);
        // The bytes that were "saved" are right; everything else in the file is junk that must be overwritten.
        let mut part = vec![0xAAu8; BIG];
        for s in &segs {
            let (a, b) = (s.start as usize, s.pos as usize);
            part[a..b].copy_from_slice(&data[a..b]);
        }
        std::fs::write(part_path(&dir, "big.bin"), &part).unwrap();
        let mut sc = Sidecar::new(&url, "big.bin", Some(total), Some(ETAG.into()));
        sc.segments = segs.clone();
        sc.save(&sidecar_path(&dir, "big.bin")).unwrap();

        let d = manager(&dir);
        let rec = DlRecord {
            id: "dl_1".into(),
            url: url.clone(),
            final_url: Some(url.clone()),
            name: "big.bin".into(),
            folder: dir.to_string_lossy().into_owned(),
            state: State::Downloading,
            size: Some(total),
            held: held_of(&segs),
            validator: Some(ETAG.into()),
            resumable: true,
            parts_ok: true,
            segments: count,
            ..DlRecord::default()
        };
        {
            let mut inner = d.inner.lock();
            inner.live.insert("dl_1".into(), Live::default());
            inner.records.insert("dl_1".into(), rec);
        }
        d.clone().transfer("dl_1".into()).await;
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        // Only what was missing was asked for, from each segment's own offset; the finished one not at all.
        let want: Vec<(u64, u64)> = segs.iter().filter(|s| s.pos <= s.end).map(|s| (s.pos, s.end)).collect();
        assert_eq!(want.len(), count as usize - 1);
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= primary_limit(count as usize, count as usize, false));
        assert_eq!(closed_ranges(&stats), want);
        assert!(!stats.ranges.lock().iter().any(|r| r == "0-0"), "no probe on resume");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_saved_layout_with_more_parts_than_the_setting_opens_only_the_setting() {
        // A layout saved while Boost was on holds twice the parts; resumed without Boost, Wi-Fi keeps to the setting.
        let dir = tmpdir("resume-cap");
        let data = Arc::new(sample(BIG));
        let total = BIG as u64;
        let (port, stats) = serve(data.clone(), Mode::Slow).await;
        let url = format!("http://127.0.0.1:{port}/big.bin");
        let segs = plan_split(total, 8);
        std::fs::write(part_path(&dir, "big.bin"), vec![0u8; BIG]).unwrap();
        let mut sc = Sidecar::new(&url, "big.bin", Some(total), Some(ETAG.into()));
        sc.segments = segs.clone();
        sc.save(&sidecar_path(&dir, "big.bin")).unwrap();
        let d = manager(&dir);
        let rec = DlRecord {
            id: "dl_1".into(),
            url: url.clone(),
            final_url: Some(url.clone()),
            name: "big.bin".into(),
            folder: dir.to_string_lossy().into_owned(),
            state: State::Downloading,
            size: Some(total),
            held: held_of(&segs),
            validator: Some(ETAG.into()),
            resumable: true,
            parts_ok: true,
            segments: 2,
            ..DlRecord::default()
        };
        {
            let mut inner = d.inner.lock();
            inner.live.insert("dl_1".into(), Live::default());
            inner.records.insert("dl_1".into(), rec);
        }
        d.clone().transfer("dl_1".into()).await;
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(closed_ranges(&stats).len(), 8, "every saved part was fetched");
        let most = stats.wifi_max.load(Ordering::SeqCst);
        assert!(most <= 2, "{most} connections at once with a setting of 2");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_download_limit_is_shared_by_every_part() {
        let dir = tmpdir("limit");
        let data = Arc::new(sample(BIG));
        let (port, _stats) = serve(data.clone(), Mode::Normal).await;
        let d = manager(&dir);
        let t0 = Instant::now();
        // 8 MiB/s for the whole download: 9 MiB takes about 1.1 s, less the quarter second of idle time the pacer may
        // bank at the start, so a correct run can end just under 0.9 s. A limit that applied to each of the 4 parts would
        // allow 32 MiB/s and finish in about 0.3 s, well under the bound.
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4,"down_limit_bps":8388608}"#).unwrap();
        wait_for(&d, "finished").await;
        let took = t0.elapsed();
        assert!(took >= Duration::from_millis(700), "finished in {took:?}");
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn pausing_stops_every_part_and_resuming_goes_on_from_the_saved_offsets() {
        let dir = tmpdir("pause");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Slow).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap().id;
        let t0 = Instant::now();
        loop {
            let snap = d.snapshots();
            if snap[0]["segments_active"].as_u64().unwrap_or(0) >= 2 && snap[0]["downloaded"].as_u64().unwrap_or(0) > 0 {
                break;
            }
            assert!(t0.elapsed() < Duration::from_secs(20), "never ran in parts: {}", snap[0]);
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        d.pause(&id).unwrap();
        let t1 = Instant::now();
        loop {
            let snap = d.snapshots();
            let none_left = d.inner.lock().live.get(&id).map(|l| l.parts.is_none()).unwrap_or(true);
            if snap[0]["state"] == "paused"
                && snap[0]["segments_active"].as_u64() == Some(0)
                && none_left
                && stats.inflight.load(Ordering::SeqCst) == 0
            {
                break;
            }
            assert!(t1.elapsed() < Duration::from_secs(5), "parts kept running: {}", snap[0]);
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        super::super::tests::stop_saved(&d, &id);
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar after a pause");
        assert!(saved.is_split());
        assert!(saved.held() > 0 && saved.held() < BIG as u64);
        d.resume(&id).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        // Every unfinished segment was asked again from its own saved offset, not from its start.
        let asked = closed_ranges(&stats);
        for s in saved.segments.iter().filter(|s| s.pos <= s.end) {
            assert!(asked.contains(&(s.pos, s.end)), "{s:?} not in {asked:?}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
    // ---- refused parts, and no speed while nothing moves ----

    /// proof.ovh.net took 4 of 8 parts and refused the rest with 429. The accepted parts keep going, each refused
    /// part waits for a slot, nothing falls back to one connection, and no range is fetched twice.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn refused_parts_wait_for_a_slot_and_the_accepted_parts_keep_their_bytes() {
        let dir = tmpdir("refused");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Limit(2)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let refused = stats.refused.load(Ordering::SeqCst);
        assert!(refused >= 2, "the server refused {refused}");
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back to one connection: {:?}", stats.ranges.lock());
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        // Every request was one of the planned parts; each accepted part was asked once, each refusal once more.
        let plan: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        let asked = closed_ranges(&stats);
        assert!(asked.iter().all(|r| plan.contains(r)), "{asked:?}");
        assert!(plan.iter().all(|r| asked.contains(r)), "{asked:?}");
        assert_eq!(asked.len(), plan.len() + refused, "{asked:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The server takes one part of four, then has room again. A refusal lowers the number of connections, but not for
    /// good: once parts finish with no new refusal, the download tries one more, up to the setting.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_download_opens_more_connections_again_once_the_server_has_room() {
        let dir = tmpdir("room-again");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LimitAtFirst(1, 1000)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_one_writer(&stats);
        assert!(stats.refused.load(Ordering::SeqCst) >= 1, "the server never refused a part");
        let most = stats.wifi_max.load(Ordering::SeqCst);
        assert!(most >= 2, "stayed at {most} connection after the server had room again");
        assert!(most <= 4, "{most} connections with a setting of 4");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A server that never has room for a second connection is asked for one less and less, and the download goes on
    /// over the one it gives.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_server_that_keeps_refusing_is_asked_seldom_and_gets_one_connection() {
        let dir = tmpdir("keeps-refusing");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Limit(1)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_one_writer(&stats);
        assert_eq!(stats.wifi_max.load(Ordering::SeqCst), 1);
        // Three at the start, then one more after 2 s and after 4 s more: the parts take about 8 s one by one.
        let refused = stats.refused.load(Ordering::SeqCst);
        assert!((3..=6).contains(&refused), "the server refused {refused}");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Every part refused: the download waits the server's Retry-After and goes on one part at a time, keeping the
    /// layout, instead of opening a new connection for the whole rest of the file.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn when_every_part_is_refused_the_download_waits_then_goes_on_one_part_at_a_time() {
        let dir = tmpdir("allrefused");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::RefuseFirst(4)).await;
        let d = manager(&dir);
        let t0 = Instant::now();
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        // The server counts refusals before sending the 429s. Wait for the engine to
        // drain those requests during Retry-After before counting retries.
        let mut drained = false;
        let mut most_after = 0u64;
        loop {
            let refused = stats.refused.load(Ordering::SeqCst);
            let snap = d.snapshots();
            let cur = snap.first().cloned().unwrap_or(Value::Null);
            if cur["state"] == "finished" {
                break;
            }
            assert!(cur["state"] != "error", "download failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            let active = cur["segments_active"].as_u64().unwrap_or(0);
            if refused == 4 && active == 0 {
                drained = true;
            }
            if drained {
                most_after = most_after.max(active);
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 4);
        // Compare the last refusal with the very next request. The slow response
        // bodies alone take longer than Retry-After, even if the retry is early.
        let requests = stats.part_requests.lock();
        let waited = requests[4] - requests[3];
        assert!(waited >= Duration::from_secs(1), "retried after {waited:?} despite Retry-After: 1");
        assert!(drained, "no idle interval after a full refusal");
        assert_eq!(stats.wifi_max.load(Ordering::SeqCst), 1, "server served concurrent retries");
        assert_eq!(most_after, 1, "more than one part at a time after a full refusal");
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back: {:?}", stats.ranges.lock());
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// AGENTS reality rule 2: a download whose server goes quiet shows no speed within a few seconds, over one
    /// connection and over parts. (On the phone a fading average read "15.2 KB/s, 50 min left" while nothing moved.)
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_download_that_goes_quiet_shows_no_speed() {
        for parts in [1u32, 4] {
            let dir = tmpdir(&format!("quiet{parts}"));
            let data = Arc::new(sample(BIG));
            let (port, _stats) = serve(data.clone(), Mode::Gap).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), &format!(r#"{{"segments":{parts}}}"#)).unwrap();
            let t0 = Instant::now();
            let (mut last_bytes, mut last_change) = (0u64, Instant::now());
            let mut seen_quiet = false;
            loop {
                let snap = d.snapshots();
                let cur = snap.first().cloned().unwrap_or(Value::Null);
                if cur["state"] == "finished" {
                    break;
                }
                assert!(cur["state"] != "error", "download failed: {cur}");
                assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
                let got = cur["downloaded"].as_u64().unwrap_or(0);
                if got != last_bytes {
                    last_bytes = got;
                    last_change = Instant::now();
                }
                // SPEED_QUIET is 2 s; a second more covers the report tick and the read timeout.
                if got > 0 && last_change.elapsed() >= SPEED_QUIET + Duration::from_secs(1) {
                    assert_eq!(cur["down_bps"].as_u64(), Some(0), "{parts} part(s), quiet {:?}: {cur}", last_change.elapsed());
                    seen_quiet = true;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert!(seen_quiet, "{parts} part(s): the server's 5 s silence was never seen");
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    /// Redirect cookies: the link is on 127.0.0.1 and redirects to `localhost` (another host name). Only that second
    /// host answers, and only with its own cookie; the first host's cookie must not follow the redirect.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_redirect_to_another_host_carries_that_hosts_cookie_and_not_the_first() {
        let data = Arc::new(sample(3000));
        let cookies: Arc<Mutex<Vec<Option<String>>>> = Arc::new(Mutex::new(Vec::new()));

        // The second "host": needs `Cookie: c=1`, honours Range.
        let second = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let pb = second.local_addr().unwrap().port();
        let (d2, seen) = (data.clone(), cookies.clone());
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = second.accept().await else { return };
                let (data, seen) = (d2.clone(), seen.clone());
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut tmp = [0u8; 2048];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match sock.read(&mut tmp).await {
                            Ok(0) | Err(_) => return,
                            Ok(n) => buf.extend_from_slice(&tmp[..n]),
                        }
                    }
                    let text = String::from_utf8_lossy(&buf).into_owned();
                    let header = |name: &str| {
                        text.lines().find_map(|l| {
                            let (k, v) = l.split_once(':')?;
                            k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
                        })
                    };
                    let cookie = header("cookie");
                    seen.lock().push(cookie.clone());
                    if cookie.as_deref() != Some("c=1") {
                        let _ = sock
                            .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                        return;
                    }
                    let total = data.len() as u64;
                    let range = header("range").and_then(|r| {
                        let (a, b) = r.strip_prefix("bytes=")?.split_once('-')?;
                        let a: u64 = a.parse().ok()?;
                        let b = if b.is_empty() { total - 1 } else { b.parse::<u64>().ok()?.min(total - 1) };
                        Some((a, b))
                    });
                    let (status, (from, to), cr) = match range {
                        Some((a, b)) => ("206 Partial Content", (a, b), format!("Content-Range: bytes {a}-{b}/{total}\r\n")),
                        None => ("200 OK", (0, total - 1), String::new()),
                    };
                    let head = format!(
                        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nETag: {ETAG}\r\n{cr}Connection: close\r\n\r\n",
                        to - from + 1
                    );
                    let _ = sock.write_all(head.as_bytes()).await;
                    let _ = sock.write_all(&data[from as usize..=to as usize]).await;
                    let _ = sock.shutdown().await;
                });
            }
        });

        // The first "host": redirects every request to the second one.
        let first = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let pa = first.local_addr().unwrap().port();
        let first_saw: Arc<Mutex<Vec<Option<String>>>> = Arc::new(Mutex::new(Vec::new()));
        let fs = first_saw.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = first.accept().await else { return };
                let fs = fs.clone();
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut tmp = [0u8; 2048];
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match sock.read(&mut tmp).await {
                            Ok(0) | Err(_) => return,
                            Ok(n) => buf.extend_from_slice(&tmp[..n]),
                        }
                    }
                    let text = String::from_utf8_lossy(&buf).into_owned();
                    fs.lock().push(text.lines().find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.trim().eq_ignore_ascii_case("cookie").then(|| v.trim().to_string())
                    }));
                    let reply = format!(
                        "HTTP/1.1 302 Found\r\nLocation: http://localhost:{pb}/file.bin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    );
                    let _ = sock.write_all(reply.as_bytes()).await;
                    let _ = sock.shutdown().await;
                });
            }
        });

        let dir = tmpdir("redir-cookie");
        let d = manager(&dir);
        let opts = r#"{"headers":{"Cookie":"sid=1","Cookies":[{"host":"localhost","cookie":"c=1"}]}}"#;
        d.add(&format!("http://127.0.0.1:{pa}/dl"), opts).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("file.bin")).unwrap(), *data);
        // The first host got its own cookie; the second only ever saw its own.
        assert!(first_saw.lock().iter().all(|c| c.as_deref() == Some("sid=1")));
        let seen = cookies.lock();
        assert!(!seen.is_empty());
        assert!(seen.iter().all(|c| c.as_deref() == Some("c=1")), "{seen:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---- Boost: parts over mobile data ----

    /// Boost on, a loopback "mobile network" (any handle works off Android), and a count folder.
    fn boost_on(tag: &str) {
        let dir = tmpdir(&format!("{tag}-count"));
        boost::set_network(0);
        boost::test_reset_relay();
        boost::init(&dir);
        boost::set_limit(1_000_000_000, boost::Period::Day, 1);
        boost::reset_count();
        boost::set_enabled(true);
        boost::set_network(7);
    }

    fn boost_reset() {
        boost::set_enabled(false);
        boost::set_network(0);
    }

    fn boosted(dir: &Path) -> Arc<Downloads> {
        let d = manager(dir);
        d.boost_test.store(true, Ordering::Relaxed);
        d
    }

    fn mobile_requests(stats: &Stats) -> usize {
        stats.nets.lock().iter().filter(|(_, mobile)| *mobile).count()
    }

    fn used_bytes() -> u64 {
        boost::status_json()["used_bytes"].as_u64().unwrap_or(0)
    }

    const SLACK: Duration = Duration::from_millis(250);

    /// No two bodies were being sent for overlapping bytes at the same time: no part had two writers.
    fn assert_one_writer(stats: &Stats) {
        let w = stats.windows.lock();
        for (i, a) in w.iter().enumerate() {
            for b in w.iter().skip(i + 1) {
                let bytes_overlap = a.0 <= b.1 && b.0 <= a.1;
                // The server only learns that a cut body is gone a moment after the client hung up, and the
                // replacement's request can already be in by then. A real second writer keeps sending for as long
                // as the part takes (seconds), so a short slack tells the two apart without depending on speed.
                let time_overlap = a.2 + SLACK < b.3 && b.2 + SLACK < a.3;
                assert!(!(bytes_overlap && time_overlap), "{a:?} and {b:?} wrote the same bytes at once");
            }
        }
    }

    #[test]
    fn a_layout_may_be_stored_out_of_order_and_still_tile_the_file() {
        // The tail rule appends the new part, so it is last in the list but not last in the file.
        let cut = vec![
            Segment { start: 0, end: 49, pos: 50 },
            Segment { start: 50, end: 99, pos: 60 },
            Segment { start: 100, end: 149, pos: 100 },
            Segment { start: 60, end: 79, pos: 60 },
        ];
        // (the part 50..=99 was cut at 60: its end would be 59 and 60..=99 the new part)
        assert!(!valid_layout(&cut, 150), "an overlap is not a tiling");
        let cut = vec![
            Segment { start: 0, end: 49, pos: 50 },
            Segment { start: 50, end: 59, pos: 60 },
            Segment { start: 100, end: 149, pos: 100 },
            Segment { start: 60, end: 99, pos: 60 },
        ];
        assert!(valid_layout(&cut, 150));
        assert_eq!(contiguous_prefix(&cut), 60);
        let many: Vec<Segment> = (0..=MAX_LAYOUT_PARTS as u64).map(|i| Segment { start: i, end: i, pos: i }).collect();
        assert!(!valid_layout(&many, many.len() as u64), "more than the layout limit is not trusted");
    }

    // The periodic write of a split run, and the collapse to one connection, are flushed with the list unlocked: a pause,
    // a removal or the shutdown in that gap wins, and the older layout never lands after it.
    #[test]
    fn a_split_flush_never_lands_over_what_an_event_wrote_in_its_gap() {
        use super::super::tests::{flush_across_gap, gap_download, GAP_EVENTS, STALE_URL};
        for event in GAP_EVENTS {
            let (rt, dir, d, file) = gap_download("gap_split");
            let path = sidecar_path(&dir, "a.bin");
            let segs = vec![Segment { start: 0, end: 499, pos: 300 }, Segment { start: 500, end: 999, pos: 800 }];
            let shared = PartsShared::new(file, segs, 1000, "v".into(), 0, Arc::default());
            let d2 = d.clone();
            flush_across_gap(&rt, &dir, &d, event, move || {
                let mut side = Sidecar::new(STALE_URL, "a.bin", Some(1000), Some("\"v\"".into()));
                d2.flush_parts("dl_a", &shared, &mut side, &path);
            });
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn a_fallback_collapse_never_lands_over_what_an_event_wrote_in_its_gap() {
        use super::super::tests::{flush_across_gap, gap_download, GAP_EVENTS, STALE_URL};
        for event in GAP_EVENTS {
            let (rt, dir, d, file) = gap_download("gap_fallback");
            let path = sidecar_path(&dir, "a.bin");
            let segs = vec![Segment { start: 0, end: 499, pos: 300 }, Segment { start: 500, end: 999, pos: 800 }];
            let shared = PartsShared::new(file, segs, 1000, "v".into(), 0, Arc::default());
            let d2 = d.clone();
            flush_across_gap(&rt, &dir, &d, event, move || {
                let mut side = Sidecar::new(STALE_URL, "a.bin", Some(1000), Some("\"v\"".into()));
                d2.fall_back_once("dl_a", &shared, &mut side, &path);
            });
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn idle_ticks_skip_sync_but_changed_layouts_still_sync() {
        let (_rt, dir, d, file) = super::super::tests::gap_download("idle_part_checkpoint");
        let path = sidecar_path(&dir, "a.bin");
        let mut side = Sidecar::new("https://x.test/a.bin", "a.bin", Some(1000), Some("\"v\"".into()));
        let shared = PartsShared::new(file, vec![Segment { start: 0, end: 999, pos: 600 }], 1000, "\"v\"".into(), 0, Arc::default());
        assert!(d.flush_parts("dl_a", &shared, &mut side, &path).is_none());
        assert_eq!(Sidecar::load(&path).unwrap().segments, shared.snapshot());
        *d.sync_fails_test.lock() = Some(libc::ENOSPC);
        let shared = Arc::new(shared);
        _rt.block_on(async {
            let mut saves = JoinSet::new();
            for _ in 0..5 {
                d.checkpoint_changes("dl_a", &shared, &shared.snapshot(), &side, &path, &mut saves);
                assert!(saves.is_empty());
            }
            *shared.segs.lock() = vec![Segment { start: 0, end: 799, pos: 600 }, Segment { start: 800, end: 999, pos: 800 }];
            for _ in 0..2 {
                d.checkpoint_changes("dl_a", &shared, &shared.snapshot(), &side, &path, &mut saves);
            }
            assert_eq!(saves.len(), 1);
            let (_, error) = saves.join_next().await.unwrap().unwrap();
            assert!(matches!(error, Some(Event::Enospc)));
        });
        assert_eq!(Sidecar::load(&path).unwrap().segments.len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A device file takes no sync, so it stands for a file system that has none. Nothing was lost there, so the download
    // goes on, but nothing says that its bytes are on storage either.
    #[test]
    fn a_split_download_that_cannot_be_synced_claims_only_what_its_older_record_did() {
        let (_rt, dir, d, _file) = super::super::tests::gap_download("split_unsynced");
        let at = |a, b| vec![Segment { start: 0, end: 499, pos: a }, Segment { start: 500, end: 999, pos: b }];
        let path = sidecar_path(&dir, "a.bin");
        let mut side = Sidecar::new("https://x.test/a.bin", "a.bin", Some(1000), Some("\"v\"".into()));
        side.segments = at(50, 550);
        side.save(&path).unwrap();
        let bad = super::super::stop_sync_tests::no_sync_here(&d, &dir);
        let shared = PartsShared::new(bad, at(400, 700), 1000, "\"v\"".into(), 0, Arc::default());
        d.flush_parts("dl_a", &shared, &mut side, &path);
        assert_eq!(Sidecar::load(&path).unwrap().segments, at(50, 550));
        // One connection goes on from here: from the 50 bytes on storage, not from 400 and not from 0.
        let end = d.fall_back_once("dl_a", &shared, &mut side, &path);
        assert!(matches!(end, PartsEnd::Fallback), "a file system with no sync stopped the download");
        assert_eq!(Sidecar::load(&path).unwrap().segments, vec![Segment { start: 0, end: 999, pos: 50 }]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Android tells of a failed sync once and drops the bytes it was for. So the next sync, which works, proves nothing,
    // and the run ends: one connection would go on behind bytes that may be gone.
    #[test]
    fn after_a_failed_sync_a_split_run_saves_no_layout_and_ends_with_the_storages_error() {
        let (_rt, dir, d, file) = super::super::tests::gap_download("split_sync_failed");
        let at = |a, b| vec![Segment { start: 0, end: 499, pos: a }, Segment { start: 500, end: 999, pos: b }];
        let path = sidecar_path(&dir, "a.bin");
        let mut side = Sidecar::new("https://x.test/a.bin", "a.bin", Some(1000), Some("\"v\"".into()));
        side.segments = at(50, 550);
        side.save(&path).unwrap();
        let shared = PartsShared::new(file, at(400, 700), 1000, "\"v\"".into(), 0, Arc::default());
        *d.sync_fails_test.lock() = Some(libc::ENOSPC);
        for _ in 0..2 {
            d.flush_parts("dl_a", &shared, &mut side, &path);
            assert_eq!(Sidecar::load(&path).unwrap().segments, at(50, 550), "a sync after a failed one was believed");
        }
        let end = d.fall_back_once("dl_a", &shared, &mut side, &path);
        assert!(matches!(end, PartsEnd::Stop), "one connection went on");
        assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
        assert_eq!(Sidecar::load(&path).unwrap().segments, vec![Segment { start: 0, end: 999, pos: 50 }]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_part_that_goes_back_to_the_queue_is_cut_where_it_was_written() {
        let dir = tmpdir("putback");
        let file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("f")).unwrap();
        let mib = MIN_PART_BYTES;
        let segs = vec![Segment { start: 0, end: 10 * mib - 1, pos: 3 * mib }, Segment { start: 10 * mib, end: 12 * mib - 1, pos: 10 * mib }];
        let shared = PartsShared::new(file, segs, 12 * mib, "v".into(), 0, Arc::default());
        let mut waiting: VecDeque<usize> = VecDeque::new();
        put_back(&shared, &mut waiting, 0, true);
        let layout = shared.snapshot();
        assert_eq!(layout.len(), 3);
        assert_eq!(layout[0], Segment { start: 0, end: 3 * mib - 1, pos: 3 * mib });
        assert_eq!(layout[2], Segment { start: 3 * mib, end: 10 * mib - 1, pos: 3 * mib });
        assert_eq!(waiting, VecDeque::from([2]));
        assert!(valid_layout(&layout, 12 * mib));
        // A part with little left, or one that wrote nothing, goes back whole; a finished one not at all.
        let mut waiting = VecDeque::new();
        put_back(&shared, &mut waiting, 1, true);
        assert_eq!(waiting, VecDeque::from([1]));
        put_back(&shared, &mut waiting, 1, false);
        assert_eq!(waiting, VecDeque::from([1]), "never queued twice");
        let mut waiting = VecDeque::new();
        put_back(&shared, &mut waiting, 0, true);
        assert!(waiting.is_empty(), "the cut part is complete");
        assert_eq!(shared.snapshot().len(), 3);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn debrid_cookie_and_signed_in_downloads_are_never_boosted() {
        let rec = DlRecord { url: "https://releases.ubuntu.com/a.iso".into(), ..DlRecord::default() };
        assert!(!boost_skips(&rec, &Live::default()));
        let mut debrid = rec.clone();
        debrid.secret_link = true;
        assert!(boost_skips(&debrid, &Live::default()));
        let mut job = rec.clone();
        job.debrid_job_id = Some("dj_1".into());
        assert!(boost_skips(&job, &Live::default()));
        assert!(boost_skips(&rec, &Live { cookie: Some("a=b".into()), ..Live::default() }));
        assert!(boost_skips(&rec, &Live { host_cookies: vec![("x.test", "a=b").into()], ..Live::default() }));
        assert!(boost_skips(&rec, &Live { auth: Some(("u".into(), "p".into())), ..Live::default() }));
        let tube = DlRecord { url: "https://rr3---sn-abc.googlevideo.com/videoplayback".into(), ..DlRecord::default() };
        assert!(boost_skips(&tube, &Live::default()));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn queued_parts_survive_mobile_loss_and_server_throttling() {
        let _g = boost::test_lock();
        let size = if std::env::var_os("MAGLEV_LARGE_PARTS").is_some() { 256 } else { 64 };
        let data = queued_body(size);
        for mobile in [true, false] {
            let tag = format!("queued-recovery-{mobile}");
            let dir = tmpdir(&tag);
            boost_reset();
            if mobile { boost_on(&tag); }
            let mode = if mobile { Mode::SlowMobile } else { Mode::LimitFor(4, 1) };
            let (port, stats) = serve(data.clone(), mode).await;
            let d = if mobile { boosted(&dir) } else { manager(&dir) };
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), &json!({"segments": size}).to_string()).unwrap();
            if mobile {
                tokio::time::timeout(Duration::from_secs(15), async {
                    while mobile_requests(&stats) == 0 || used_bytes() == 0 {
                        tokio::time::sleep(Duration::from_millis(10)).await;
                    }
                }).await.expect("no active relay traffic");
                boost::set_network(0);
            }
            let snap = wait_for(&d, "finished").await;
            assert_eq!(snap["downloaded"].as_u64(), Some(data.len() as u64));
            assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "{tag}");
            if !mobile {
                assert!(stats.refused.load(Ordering::SeqCst) > 0);
                assert!(stats.wifi_max.load(Ordering::SeqCst) <= 4);
            }
            boost_reset();
            let _ = std::fs::remove_dir_all(dir);
        }
    }

    fn queued_body(size: usize) -> Arc<Vec<u8>> {
        // Give even MiB-aligned ranges distinct content to catch misplaced writes.
        let mut body = sample(size * 1024 * 1024 + 73);
        for (i, chunk) in body.chunks_mut(4096).enumerate() {
            chunk[..8].copy_from_slice(&(i as u64).to_le_bytes());
        }
        Arc::new(body)
    }

    // Set MAGLEV_LARGE_PARTS to exercise every setting on the same 256 MiB body.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn queued_parts_reach_both_networks_and_reassemble_exactly() {
        let _g = boost::test_lock();
        let large = std::env::var_os("MAGLEV_LARGE_PARTS").is_some();
        let size = if large { 256 } else { 64 };
        let data = queued_body(size);
        // Warm up both paths, then rotate the starting setting and alternate network order.
        let counts: &[usize] = if large {
            &[8, 32, 64, 128, 256, 64, 128, 256, 32, 128, 256, 32, 64, 256, 32, 64, 128]
        } else {
            &[32, 64]
        };
        for (i, &parts) in counts.iter().enumerate() {
            let boost_first = large && (i.saturating_sub(1) / 4) % 2 == 1;
            for mobile in [boost_first, !boost_first] {
                let tag = format!("queued-{parts}-{mobile}");
                let dir = tmpdir(&tag);
                boost_reset();
                if mobile { boost_on(&tag); }
                let (port, stats) = serve(data.clone(), Mode::Normal).await;
                let d = if mobile { boosted(&dir) } else { manager(&dir) };
                let start = Instant::now();
                d.add(&format!("http://127.0.0.1:{port}/big.bin"), &json!({"segments": parts}).to_string()).unwrap();
                let snap = wait_for(&d, "finished").await;
                let elapsed = start.elapsed();
                let peak = stats.wifi_max.load(Ordering::SeqCst);
                let relay = mobile_requests(&stats);
                eprintln!("parts,{parts},{mobile},{},{peak},{relay}", elapsed.as_millis());
                assert_eq!(snap["downloaded"].as_u64(), Some(data.len() as u64));
                assert!(std::fs::read(dir.join("big.bin")).unwrap() == *data, "{tag}");
                assert!(peak <= MAX_PRIMARY && peak > 0);
                assert_eq!(relay > 0, mobile);
                assert_eq!(snap["boost_mobile_bytes"].as_u64().unwrap() > 0, mobile);
                let planned = if mobile { parts.max(2 * parts.min(MAX_PRIMARY)) } else { parts };
                assert!(closed_ranges(&stats).len() >= planned);
                boost_reset();
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn with_boost_on_parts_also_come_through_the_relay_and_the_file_is_right() {
        let _g = boost::test_lock();
        boost_on("on");
        let dir = tmpdir("boost-on");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Slow).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        let t0 = Instant::now();
        let mut most_mobile = 0u64;
        let snap = loop {
            let cur = d.snapshots().first().cloned().unwrap_or(Value::Null);
            most_mobile = most_mobile.max(cur["segments_mobile"].as_u64().unwrap_or(0));
            if cur["state"] == "finished" {
                break cur;
            }
            assert!(cur["state"] != "error", "download failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        // Twice as many parts as the two connections, all of them tile the file.
        let plan: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        assert_eq!(closed_ranges(&stats), plan);
        assert!(mobile_requests(&stats) >= 1, "no part came through the relay: {:?}", stats.nets.lock());
        assert!(used_bytes() > 0, "the relay counted nothing");
        assert!(most_mobile >= 1, "the snapshot never showed a mobile part");
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 2, "Wi-Fi went past its two connections");
        assert!(snap["bytes_mobile"].as_u64().unwrap_or(0) > 0, "{snap}");
        assert_eq!(snap["boost_mobile_bytes"].as_u64(), snap["bytes_mobile"].as_u64(), "{snap}");
        assert_eq!(snap["bytes_wifi"].as_u64().unwrap_or(0) + snap["bytes_mobile"].as_u64().unwrap_or(0), BIG as u64);
        assert_eq!(snap["boost_off"], false);
        assert!(d.inner.lock().records.values().all(|r| !r.boost_off && !r.split_off));
        assert_one_writer(&stats);
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Mobile data ends at another mirror than Wi-Fi. That says nothing about the download, so only Boost stops.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_mobile_part_on_another_mirror_turns_boost_off_and_not_the_split() {
        let _g = boost::test_lock();
        boost_on("mirror");
        let dir = tmpdir("boost-mirror");
        let data = Arc::new(sample(BIG));
        let (port, asked) = serve_moving(data.clone(), true, |_, mobile| String::from(if mobile { "/b/big.bin" } else { "/a/big.bin" })).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/link"), r#"{"segments":2,"name":"big.bin"}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(asked.lock().iter().any(|(path, ..)| path.starts_with("/b")), "no part was asked for over mobile data");
        assert_eq!(snap["boost_off"], true);
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Model `Cell403`: mobile data is refused, the split is not. The download goes on over Wi-Fi with the same
    /// connections, remembers the refusal on disk, and no part ever has two writers.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_403_on_a_mobile_part_turns_boost_off_for_the_download_and_not_the_split() {
        let _g = boost::test_lock();
        boost_on("403");
        let dir = tmpdir("boost-403");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::RefuseMobile).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(snap["downloaded"].as_u64(), Some(BIG as u64));
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(stats.refused.load(Ordering::SeqCst) >= 1, "the mobile part was never refused");
        assert!(mobile_requests(&stats) >= 1);
        {
            let inner = d.inner.lock();
            assert!(inner.records.values().all(|r| r.boost_off), "boost_off not set");
            assert!(inner.records.values().all(|r| !r.split_off), "the split was turned off");
        }
        assert_eq!(snap["boost_off"], true);
        let saved = std::fs::read_to_string(dir.join("maglev-downloads.json")).unwrap();
        assert!(saved.contains("\"boost_off\":true"), "{saved}");
        assert!(!saved.contains("\"split_off\":true"), "{saved}");
        // Still split (no single connection for the rest of the file), over the two Wi-Fi connections only.
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back: {:?}", stats.ranges.lock());
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 2, "Wi-Fi went past its two connections");
        // After the refusal nothing else is asked through the relay, and every part's bytes are written once.
        assert_eq!(mobile_requests(&stats), stats.refused.load(Ordering::SeqCst), "a mobile request got a body");
        assert_one_writer(&stats);
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn with_boost_off_the_plan_is_what_it_always_was() {
        let _g = boost::test_lock();
        boost_on("off");
        boost::set_enabled(false);
        let dir = tmpdir("boost-off");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Normal).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4}"#).unwrap();
        let snap = wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let want: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        assert_eq!(closed_ranges(&stats), want);
        assert_eq!(mobile_requests(&stats), 0);
        assert_eq!(used_bytes(), 0);
        assert_eq!(snap["bytes_mobile"].as_u64(), Some(0));
        assert_eq!(snap["boost_mobile_bytes"].as_u64(), Some(0));
        assert_eq!(snap["segments_mobile"].as_u64(), Some(0));
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_download_with_a_cookie_keeps_its_plan_and_never_asks_mobile_data() {
        let _g = boost::test_lock();
        boost_on("cookie");
        let dir = tmpdir("boost-cookie");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::Normal).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":4,"headers":{"Cookie":"sid=1"}}"#).unwrap();
        let t0 = Instant::now();
        let mut listed_off = false;
        let snap = loop {
            let cur = d.snapshots().first().cloned().unwrap_or(Value::Null);
            listed_off |= cur["boost_off"] == true;
            if cur["state"] == "finished" {
                break cur;
            }
            assert!(cur["state"] != "error", "download failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        assert!(listed_off, "a skipped download should say so: {snap}");
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let want: Vec<(u64, u64)> = plan_split(BIG as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        assert_eq!(closed_ranges(&stats), want);
        assert_eq!(mobile_requests(&stats), 0);
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The run of the only download, once it is split.
    async fn split_run(d: &Arc<Downloads>) -> Arc<PartsShared> {
        let t0 = Instant::now();
        loop {
            if let Some(p) = d.inner.lock().live.values().find_map(|l| l.parts.clone()) {
                return p;
            }
            assert!(t0.elapsed() < Duration::from_secs(20), "never ran in parts");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }

    /// Every byte of the file was written exactly once in this run. The server can't tell: it goes on sending a tail
    /// that was taken over until the slow connection hangs up.
    fn assert_written_once(run: &PartsShared) {
        let mut w: Vec<(u64, u64)> = run.writes.lock().iter().copied().filter(|(_, n)| *n > 0).collect();
        w.sort();
        let mut next = 0;
        for (at, n) in w {
            assert_eq!(at, next, "bytes from {} written twice, or never", at.min(next));
            next = at + n;
        }
        assert_eq!(next, run.total);
    }

    #[test]
    fn an_early_handoff_needs_a_measured_advantage_and_enough_bytes() {
        let age = Duration::from_secs(1);
        let mib = MIN_PART_BYTES;
        let slow = mib as f64 / 2.0;
        assert_eq!(wifi_tail_keep(age, mib, slow, 4.0 * slow), Some(mib / 4));
        assert_eq!(wifi_tail_keep(Duration::from_millis(999), mib, slow, 4.0 * slow), None);
        assert_eq!(wifi_tail_keep(age, mib, slow, 2.0 * slow), None);
        assert_eq!(wifi_tail_keep(age, mib / 2, slow, 4.0 * slow), None);
        assert_eq!(wifi_tail_keep(age, mib, 0.0, 4.0 * slow), None);
    }

    #[test]
    fn a_tail_is_shared_so_both_connections_end_together() {
        const MIB: u64 = 1024 * 1024;
        let mib = MIB as f64;
        // Three times as fast: three quarters of what is left.
        assert_eq!(tail_keep(40 * MIB, mib, 3.0 * mib), Some(10 * MIB));
        // Done in 4 s anyway, or a tail too small to ask for.
        assert_eq!(tail_keep(4 * MIB, mib, 9.0 * mib), None);
        assert_eq!(tail_keep(MIB, 1000.0, 9.0 * mib), None);
        // It keeps what it fetches while the other one connects, and never nothing.
        assert_eq!(tail_keep(5 * MIB, mib, 99.0 * mib), Some(2 * MIB));
        assert_eq!(tail_keep(8 * MIB, 0.0, 0.0), Some(TAIL_KEEP_BYTES));
    }

    #[test]
    fn unlimited_parts_skip_pacing_and_reenabling_the_limit_starts_fresh() {
        let dir = tmpdir("part-pacing");
        let file = File::create(dir.join("f")).unwrap();
        let run = PartsShared::new(file, plan_split(200, 2), 200, ETAG.into(), 0, Arc::default());
        assert!(run.reserve_bytes(10000).is_zero());
        run.set_limit(1000);
        assert!(!run.reserve_bytes(10000).is_zero());
        run.set_limit(1000);
        assert!(!run.reserve_bytes(1).is_zero());
        run.set_limit(0);
        run.set_limit(1000);
        assert!(run.reserve_bytes(1).is_zero());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_tail_changes_hands_whole_or_not_at_all() {
        let dir = tmpdir("take-tail");
        let file = File::create(dir.join("f")).unwrap();
        let run = PartsShared::new(file, plan_split(200, 2), 200, ETAG.into(), 0, Arc::default());
        assert_eq!(run.active_end(0, 99), 99);
        assert_eq!(run.claim(0, 0, 60), 60);
        assert_eq!(run.take_tail(0, 50, 99), None, "a write past 50 is under way");
        assert_eq!(run.take_tail(0, 70, 98), None, "not the end that was asked for");
        assert_eq!(run.take_tail(0, 70, 99), Some(2));
        assert_eq!(run.active_end(0, 99), 69);
        assert_eq!(run.take_tail(0, 65, 99), None, "taken already");
        // What the slow connection still brings for the tail is not written.
        assert_eq!(run.claim(0, 60, 30), 10);
        assert_eq!(run.claim(0, 70, 30), 0);
        let mut layout = run.snapshot();
        assert_eq!((layout[0].end, layout[2].clone()), (69, Segment { start: 70, end: 99, pos: 70 }));
        layout[0].pos = 70;
        assert!(valid_layout(&layout, 200));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A server that refuses the tail, sends a page or the whole file instead, or says the link ran out: the slow
    /// connection was never stopped and finishes its part, and the download stays split.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_tail_the_server_does_not_give_costs_nothing() {
        let one = |status: u16| async move {
            let dir = tmpdir(&format!("no-tail-{status}"));
            let data = Arc::new(sample(16 * 1024 * 1024 + 5));
            let (port, stats) = serve(data.clone(), Mode::NoTail(status)).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
            let run = split_run(&d).await;
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{status}");
            assert_written_once(&run);
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{status} ended the split");
            let asked = stats.refused.load(Ordering::SeqCst);
            assert!(asked >= 1, "{status}: no tail was asked for");
            assert!(asked == 1 || status == 429 && asked <= 3, "{status}: {asked} tails asked for");
            assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "{status} fell back to one connection");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one(200), one(403), one(429));
    }

    /// The server is busy and says for how long. A tail is asked for to save time, not because it is needed, so a refused
    /// one is not asked for again before `Retry-After`, also when another connection becomes free meanwhile.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_tail_is_not_asked_for_again_before_retry_after() {
        let dir = tmpdir("tail-busy");
        let data = Arc::new(sample(24 * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::TailBusy(60)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap();
        let run = split_run(&d).await;
        wait_for(&d, "finished").await;
        assert!(run.replacement_deadline().is_some_and(|t| t > Instant::now()),
            "a refused tail must also hold back a replacement");
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_written_once(&run);
        // The third part is done at once and the second about 5 s in, when the first still has seconds to go.
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1, "tails asked for: {:?}", closed_ranges(&stats));
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Aborting the coordinator does not synchronously stop a worker on a different thread.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn resume_waits_for_a_primary_still_publishing_its_refusal() {
        let dir = tmpdir("resume-publishing");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LastBusy(2)).await;
        let d = manager(&dir);
        let (accepted, received) = tokio::sync::oneshot::channel();
        let (release, gate) = std::sync::mpsc::channel();
        d.inner.lock().before_refusal = Some(Box::new(move |deadline| {
            tokio::task::block_in_place(|| {
                accepted.send(deadline).unwrap();
                gate.recv_timeout(Duration::from_secs(10)).expect("still waiting to publish");
            });
        }));
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap().id;
        let deadline = tokio::time::timeout(Duration::from_secs(10), received).await.unwrap().unwrap();
        d.pause(&id).unwrap();
        // Force the coordinator to detach before the accepted delay reaches PartsShared.
        tokio::time::timeout(Duration::from_secs(5), async {
            while d.inner.lock().live[&id].parts.is_some() {
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
        })
        .await
        .expect("the old split never detached");
        d.resume(&id).unwrap();
        assert!(Instant::now() < deadline, "test did not exercise a pending delay");
        release.send(()).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        let start = plan_split(BIG as u64, 3)[2].start;
        let retry = stats.windows.lock().iter().filter(|w| w.0 == start).map(|w| w.2).min().unwrap();
        assert!(retry >= deadline, "resume raced the last worker by {:?}", deadline.saturating_duration_since(retry));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Waits until the last task of a paused split is gone. True when the next run has to wait as a whole.
    async fn resume_has_to_wait(d: &Arc<Downloads>, id: &str) -> bool {
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                {
                    let inner = d.inner.lock();
                    let live = &inner.live[id];
                    let (_, deadline) = live.split_deadline.as_ref().expect("the refusal was forgotten");
                    if live.parts.is_none() && deadline.0.has_changed().is_err() {
                        return deadline.pending();
                    }
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the paused split never ended")
    }

    /// The server serves two connections and sends the third away for ten minutes. That says nothing about the two: after
    /// a pause they go on at once, and only the refused range waits.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_extra_connection_does_not_hold_up_a_resume() {
        let dir = tmpdir("resume-extra");
        let data = Arc::new(sample(24 * 1024 * 1024 + 5));
        let last = plan_split(data.len() as u64, 3)[2].start;
        let (port, stats) = serve(data.clone(), Mode::LastBusy(600)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap().id;
        let run = split_run(&d).await;
        // The refusal has reached its worker, and another connection has brought bytes since.
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                let left = run.handoff();
                if !left.refusals.is_empty() && left.until.is_none() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("no bytes after the refusal");
        d.pause(&id).unwrap();
        assert!(!resume_has_to_wait(&d, &id).await, "one refused connection froze the download");

        d.resume(&id).unwrap();
        let run = split_run(&d).await;
        tokio::time::timeout(Duration::from_secs(30), async {
            while run.snapshot()[..2].iter().any(|s| s.pos <= s.end) {
                assert!(run.active() <= 2, "more connections than the server took");
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("the two ranges the server had served did not go on");

        // A second pause does not turn the old refusal into one of the whole download, nor lose it.
        d.pause(&id).unwrap();
        assert!(!resume_has_to_wait(&d, &id).await, "a carried refusal counted as a new one");
        d.resume(&id).unwrap();
        split_run(&d).await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        let asked = closed_ranges(&stats).iter().filter(|r| r.0 == last).count();
        assert_eq!(asked, 1, "the refused range was asked for before its time");

        // Another network has another address, so nothing is left to wait for.
        d.network_changed();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The saved ranges cannot be used after a pause, so one connection asks for the refused range as well. It waits for the
    /// time the server named, also when it is paused meanwhile.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_connection_for_the_rest_waits_for_a_refused_range() {
        let dir = tmpdir("resume-single");
        let data = Arc::new(sample(24 * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::LastBusy(8)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap().id;
        let run = split_run(&d).await;
        let deadline = tokio::time::timeout(Duration::from_secs(7), async {
            loop {
                let left = run.handoff();
                if let (None, Some(r)) = (left.until, left.refusals.first()) {
                    break r.until;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("no bytes after the refusal");
        d.pause(&id).unwrap();
        assert!(!resume_has_to_wait(&d, &id).await, "one refused connection froze the download");
        d.update(&id, |rec, _| rec.split_off = true);
        let before = stats.ranges.lock().len();
        for _ in 0..2 {
            d.resume(&id).unwrap();
            tokio::time::sleep(Duration::from_millis(300)).await;
            assert!(Instant::now() < deadline, "too slow to show the wait");
            assert_eq!(stats.ranges.lock().len(), before, "asked before the time the server named");
            d.pause(&id).unwrap();
        }
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let end = data.len() as u64 - 1;
        let next = stats.windows.lock().iter().filter(|w| w.1 == end).map(|w| w.2).min().unwrap();
        assert!(next >= deadline, "the refused range was asked for {:?} early", deadline.saturating_duration_since(next));
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Nothing was being served when the server said to come back later, so a pause and a resume ask no sooner.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_download_refused_itself_still_waits_after_a_resume() {
        let dir = tmpdir("resume-refused");
        let (port, stats) = serve(Arc::new(sample(BIG)), Mode::LimitFor(0, 600)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap().id;
        let run = split_run(&d).await;
        tokio::time::timeout(Duration::from_secs(10), async {
            while run.refusals.lock().len() < 2 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("the server did not refuse both parts");
        // Twice: cancelling the task that waits must not lose the time either.
        for _ in 0..2 {
            d.pause(&id).unwrap();
            assert!(resume_has_to_wait(&d, &id).await, "the server's wait was lost");
            d.resume(&id).unwrap();
            tokio::time::sleep(Duration::from_millis(300)).await;
            let snap = &d.snapshots()[0];
            assert_eq!(snap["state"], "downloading");
            assert_eq!(snap["segments_active"], 0, "no replacement request while waiting");
            assert_eq!(snap["stalled"], true);
            assert_eq!(snap["down_bps"], 0);
            assert_eq!(closed_ranges(&stats).len(), 2, "asked before the time the server named");
        }
        d.pause(&id).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_a_refusal_that_no_byte_followed_holds_back_the_next_run() {
        let (_rt, dir, d, file) = super::super::tests::gap_download("handoff");
        let shared = PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default());
        let busy = |secs: u64| Headers { retry_after: Some(secs.to_string()), ..Default::default() };
        // The only connection had brought bytes, and its next request is refused.
        shared.primary_bytes.store(100, Ordering::Relaxed);
        let first = d.remember_split_delay(&shared, 250, 429, &busy(600));
        assert!(first.is_some());
        assert_eq!(shared.handoff().until, first);
        // Bytes over mobile data come from another address.
        shared.bytes.fetch_add(50, Ordering::Relaxed);
        assert_eq!(shared.handoff().until, first);
        shared.primary_bytes.fetch_add(1, Ordering::Relaxed);
        assert_eq!(shared.handoff().until, None);
        // Then the server refuses the rest for a shorter time. Only that one holds back the next run.
        let second = d.remember_split_delay(&shared, 500, 503, &busy(30));
        assert!(second.is_some() && second < first);
        let left = shared.handoff();
        assert_eq!(left.until, second);
        assert_eq!(left.refusals.iter().map(|r| r.from).collect::<Vec<_>>(), vec![250, 500]);

        // The next run keeps to what the server took until the time is over, then tries one more.
        let (now, until) = (Instant::now(), first.unwrap());
        let mut room = Room::new(4);
        room.carry(2, until);
        assert_eq!(room.now, 2);
        assert!(!room.one_more(2, true, now));
        assert!(room.one_more(2, true, until));
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The range keeps its time whichever list it comes from, for every answer that can name one, and no other range waits.
    #[test]
    fn a_range_is_held_back_until_the_time_the_server_named() {
        let (_rt, dir, d, file) = super::super::tests::gap_download("named-wait");
        let busy = Headers { retry_after: Some("30".into()), ..Default::default() };
        for status in [408, 425, 429, 500, 502, 503, 504, 509, 520, 527] {
            let shared = PartsShared::new(file.try_clone().unwrap(), plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default());
            assert!(matches!(judge_part(status, &busy, 0, 9, 10, "v"), PartReply::Retry { .. } | PartReply::Refused { .. }), "{status}");
            let until = d.remember_split_delay(&shared, 250, status, &busy).expect("the delay was lost");
            let (mut waiting, mut deferred) = (VecDeque::from([0, 1, 2]), Vec::new());
            hold_back(&shared, &mut waiting, &mut deferred, Instant::now());
            assert_eq!((waiting, deferred), (VecDeque::from([0, 2]), vec![(1, until)]), "{status}");
            let (mut waiting, mut deferred) = (VecDeque::from([1]), Vec::new());
            hold_back(&shared, &mut waiting, &mut deferred, until);
            assert!(waiting.len() == 1 && deferred.is_empty(), "{status}: held back after its time");
        }
        let shared = PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default());
        assert!(d.remember_split_delay(&shared, 250, 404, &busy).is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Four requests go out together and the server serves one. Each refused task still reads its answer while the next
    /// refusal comes in. They were not served, so the next run must not open as many.
    #[test]
    fn requests_refused_together_do_not_count_as_served() {
        let (_rt, dir, d, file) = super::super::tests::gap_download("refused-together");
        let shared = PartsShared::new(file, plan_split(1000, 4), 1000, ETAG.into(), 0, Arc::default());
        let busy = Headers { retry_after: Some("600".into()), ..Default::default() };
        shared.active.store(4, Ordering::Relaxed);
        let mut reading = Vec::new();
        for from in [250, 500, 750] {
            reading.push(Resting::new(&shared.turned_away));
            assert!(d.remember_split_delay(&shared, from, 429, &busy).is_some());
        }
        shared.primary_bytes.fetch_add(1, Ordering::Relaxed);
        let left = shared.handoff();
        assert_eq!(left.until, None);
        assert_eq!(left.refusals.iter().map(|r| r.beside).collect::<Vec<_>>(), vec![3, 2, 1]);
        let mut room = Room::new(4);
        for r in &left.refusals {
            room.carry(r.beside, r.until);
        }
        assert_eq!(room.now, 1);
        drop(reading);
        assert_eq!(shared.turned_away.load(Ordering::Relaxed), 0);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A range the server refused is not asked for sooner after a pause, however often that happens.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn immediate_resume_keeps_a_primary_refusal_deadline() {
        let dir = tmpdir("resume-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LastBusy(2)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap().id;
        let run = split_run(&d).await;
        // The server having sent a refusal does not mean the worker has received it yet.
        let deadline = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                if let Some(until) = run.replacement_deadline() {
                    break until;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("no refusal reached a worker");
        d.pause(&id).unwrap();
        d.resume(&id).unwrap();
        // Cancel the resumed task too, whether it waits or runs by now. Taking the deadline over must not consume it.
        tokio::time::sleep(Duration::from_millis(100)).await;
        d.pause(&id).unwrap();
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        let start = plan_split(BIG as u64, 3)[2].start;
        let retry = stats.windows.lock().iter().filter(|w| w.0 == start).map(|w| w.2).min().unwrap();
        assert!(retry >= deadline, "resume lost Retry-After by {:?}", deadline.saturating_duration_since(retry));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Even when a sibling finishes, an explicit delay still applies to the refused offset.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_part_observes_its_deadline_after_a_slot_opens() {
        let dir = tmpdir("part-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LastBusy(2)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let refused = stats.refused_at.lock().unwrap();
        let start = plan_split(BIG as u64, 3)[2].start;
        let retry = stats.windows.lock().iter().find(|w| w.0 == start).unwrap().2;
        assert!(retry.duration_since(refused) >= Duration::from_secs(2));
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back to one connection");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A refusal with no positive delay still allows immediate reuse of the accepted slot.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_allowed_connection_goes_from_part_to_part_without_a_wait() {
        let dir = tmpdir("one-allowed");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::OneSlot(8)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":8}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_one_writer(&stats);
        assert_eq!(stats.wifi_max.load(Ordering::SeqCst), 1);
        // The first burst only: every later part was asked for when the connection was free.
        let refused = stats.refused.load(Ordering::SeqCst);
        assert!((1..=7).contains(&refused), "the server refused {refused}");
        assert_eq!(closed_ranges(&stats).len(), 8 + refused);
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back to one connection");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The server served a part and then refuses the download's only connection: that is about the download itself, so
    /// nothing is asked for before the whole break is over, although the server would have answered sooner.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_server_that_refuses_the_only_connection_gets_its_whole_break() {
        let dir = tmpdir("whole-break");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::BusyAfterFirst(5)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        // Once beside the other part, and once more when that one was done.
        let refused = stats.refused.load(Ordering::SeqCst);
        assert!((1..=2).contains(&refused), "the server refused {refused}");
        let last = stats.refused_at.lock().expect("a part was refused");
        let next = stats.retry_accepted_at.lock().expect("it was served later");
        assert!(next - last >= Duration::from_secs(5), "asked again after {:?}", next - last);
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The break belongs to the address the server refused. On another network the phone has another one, so the download
    /// goes on there at once.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_change_of_network_ends_the_break_the_old_one_was_told_to_take() {
        let dir = tmpdir("other-network");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::BusyAfterFirst(600)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        let t0 = Instant::now();
        while stats.first_part.lock().is_none_or(|t| t.elapsed() < Duration::from_secs(3)) {
            assert!(t0.elapsed() < Duration::from_secs(20), "no part was asked for");
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(d.snapshots()[0]["state"], "downloading", "{}", d.snapshots()[0]);
        let asked = closed_ranges(&stats).len();
        d.network_changed();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(closed_ranges(&stats).len(), asked + 1, "only the refused part was missing");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn paused_split_observes_network_change_without_starting() {
        let dir = tmpdir("paused-switch");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::BusyAfterFirst(600)).await;
        let d = manager(&dir);
        let id = d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap().id;
        let run = split_run(&d).await;
        tokio::time::timeout(Duration::from_secs(10), async {
            while run.replacement_deadline().is_none() {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.expect("no refusal reached a worker");
        d.pause(&id).unwrap();
        assert!(d.inner.lock().live[&id].split_deadline.is_some());
        // BusyAfterFirst refuses any connection for two seconds, including one
        // from the new address. Isolate the old delay from a fresh refusal.
        tokio::time::sleep(Duration::from_secs(2)).await;
        d.network_changed();
        assert_eq!(d.snapshots()[0]["state"], "paused");
        assert!(d.inner.lock().live[&id].split_deadline.is_none(), "paused row kept old network delay");
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A whole-file fallback would cover the refused range and must respect its explicit delay, once. The third part asks
    /// three times before it gives up, which takes up to 5 s, so the delay is longer than that.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_whole_response_cannot_release_a_refused_offset() {
        let dir = tmpdir("fallback-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::OneBusyOneWhole(10)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap();
        let run = split_run(&d).await;
        // Once the workers join, the coordinator sleeps without another tick until the refused range can be retried.
        tokio::time::timeout(Duration::from_secs(9), async {
            while run.active() > 0 || d.snapshots()[0]["stalled"] != true {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.expect("split never drained");
        let refused = stats.refused_at.lock().expect("no part was refused");
        assert!(refused.elapsed() < Duration::from_secs(10), "too slow to show the wait");
        let snap = &d.snapshots()[0];
        assert_eq!(snap["segments_active"], 0);
        assert_eq!(snap["stalled"], true, "a pending fallback waits for the server");
        assert_eq!(snap["down_bps"], 0);
        assert_eq!(snap["eta"], -1);
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let rest = (plan_split(BIG as u64, 3)[1].start, BIG as u64 - 1);
        let next = stats.windows.lock().iter().find(|w| (w.0, w.1) == rest).expect("one connection took the rest").2;
        let waited = next - refused;
        assert!(waited >= Duration::from_secs(10), "asked again after {waited:?}");
        assert!(waited < Duration::from_secs(15), "waited twice: {waited:?}");
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        assert!(d.inner.lock().records.values().all(|r| r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The server refused one range for ten minutes and went on with the other, whose connection then goes silent. After the
    /// stall that one is asked for again at once. Only the refused one waits.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_stall_does_not_make_the_other_range_wait_for_a_refused_one() {
        let dir = tmpdir("stall-other-range");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::SilentAfterBusy(600)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        let plan = plan_split(BIG as u64, 2);
        // 40 s of silence, then a second or two for the stall.
        tokio::time::timeout(Duration::from_secs(60), async {
            while !closed_ranges(&stats).iter().any(|r| r.0 > 0 && r.1 == plan[0].end) {
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
        }).await.expect("the other range waited for the refused one");
        tokio::time::sleep(Duration::from_millis(500)).await;
        let asked = closed_ranges(&stats).iter().filter(|r| r.0 == plan[1].start).count();
        assert_eq!(asked, 1, "the refused range was asked for before its time");
        // Another network has another address, so nothing is left to wait for.
        d.network_changed();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A served connection stalls after an earlier refusal has expired. The new refusal still applies.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_older_refusal_says_nothing_once_a_served_connection_has_stalled() {
        let dir = tmpdir("stall-refused");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::SilentFirst(3)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        // 40 s of silence, then a second or two for the stall and for the refusal.
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(stats.refused_after_silence.load(Ordering::SeqCst), "nothing was refused after the silence");
        assert!(stats.refused.load(Ordering::SeqCst) >= 2, "no second connection was refused");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A taken tail set aside is still to be fetched, also when the parts that were left in the queue turn out to be done.
    #[test]
    fn a_run_is_not_over_while_a_taken_tail_is_set_aside() {
        let unexpected = || panic!("layout inspected while work was still queued or already finished");
        assert!(!nothing_left(0, 1, true, 0, unexpected));
        assert!(!nothing_left(1, 0, true, 0, unexpected));
        assert!(!nothing_left(0, 0, false, 1, unexpected), "a part has a task");
        assert!(!nothing_left(0, 0, true, 1, || false), "a taker may still get the tail");
        assert!(nothing_left(0, 0, true, 1, || true), "a taker that has nothing to take");
        assert!(nothing_left(0, 0, true, 0, unexpected));
    }

    /// The connection that took a tail breaks, and the server answers the next request for it with a refusal, says the
    /// file is gone, or sends a web page. The download needed no other request before the tail was cut off, so this must
    /// not end the split, stop the download or drop what the other connections have: the tail waits until they are done
    /// and is asked for again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_taken_tail_that_breaks_and_is_not_given_again_stops_nobody() {
        let one = |status: u16| async move {
            let dir = tmpdir(&format!("tail-breaks-{status}"));
            let data = Arc::new(sample(16 * 1024 * 1024 + 5));
            let (port, stats) = serve(data.clone(), Mode::TailBreaks(status, 1)).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
            let run = split_run(&d).await;
            wait_for(&d, "finished").await;
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data, "{status}");
            // One run from start to end: no part was stopped and asked for again.
            assert_written_once(&run);
            assert_eq!(stats.refused.load(Ordering::SeqCst), 1, "{status}: the broken tail was never refused");
            assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "{status} fell back to one connection");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{status} ended the split");
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one(403), one(404), one(410), one(200));
    }

    /// The same with a link that has run out for good: the download waits for a new link with every byte it has,
    /// still split, so the new link only has to bring the rest of the tail. A file that is gone (404) ends it with that
    /// error, as over one connection, and with the same bytes kept, unless a video-site page can give a fresh link.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_taken_tail_that_stays_refused_waits_for_a_new_link_with_every_byte() {
        let one = |status: u16, from_read: bool| async move {
            let dir = tmpdir(&format!("tail-expired-{status}-{from_read}"));
            let data = Arc::new(sample(16 * 1024 * 1024 + 5));
            let total = data.len() as u64;
            let (port, stats) = serve(data.clone(), Mode::TailBreaks(status, usize::MAX)).await;
            let d = manager(&dir);
            let options = if from_read {
                r#"{"segments":2,"page_url":"https://site.test/p","from_read":true}"#
            } else {
                r#"{"segments":2}"#
            };
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), options).unwrap();
            let snap = wait_for(&d, if status == 404 && !from_read { "error" } else { "needs_link" }).await;
            if from_read {
                // The code that makes the app read the page again.
                assert_eq!(snap["error"]["code"].as_str(), Some("LINK_EXPIRED"), "{snap}");
            }
            // A web page has no status of its own to show.
            if status != 200 {
                assert_eq!(snap["error"]["http_status"].as_u64(), Some(u64::from(status)), "{snap}");
            }
            assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "{status} fell back to one connection");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off), "{status} ended the split");
            let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
            assert!(valid_layout(&saved, total), "{status}: {saved:?}");
            // Only the tail is missing something: the slow part and the other one are whole.
            let missing = saved.iter().filter(|s| s.pos <= s.end).count();
            assert_eq!((saved.len(), missing), (3, 1), "{status}: {saved:?}");
            assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&saved)));
            let part = std::fs::read(part_path(&dir, "big.bin")).unwrap();
            for s in &saved {
                let (a, b) = (s.start as usize, s.pos as usize);
                assert!(part[a..b] == data[a..b], "{status}: wrong bytes in {s:?}");
            }
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one(403, false), one(404, false), one(410, false), one(200, false), one(404, true));
    }

    /// A taken tail is asked for beside the last other part, and the check it gets is read only once that part is done. It may
    /// have been about the second connection, so the tail is asked for once more with nothing beside it. A check on that
    /// waits for you with every byte.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_check_on_a_tail_sent_beside_another_part_stops_nothing() {
        let one = |checks: usize| async move {
            let dir = tmpdir(&format!("tail-check-{checks}"));
            let data = Arc::new(sample(16 * 1024 * 1024 + 5));
            let (port, stats) = serve(data.clone(), Mode::TailChecked(checks)).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
            if checks == 1 {
                wait_for(&d, "finished").await;
                assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
            } else {
                let snap = wait_for(&d, "needs_link").await;
                assert_eq!(snap["error"]["code"].as_str(), Some("SITE_CHECK"), "{snap}");
                let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar").segments;
                assert!(valid_layout(&saved, data.len() as u64), "{saved:?}");
                assert_eq!((saved.len(), saved.iter().filter(|s| s.pos <= s.end).count()), (3, 1), "{saved:?}");
                assert_eq!(snap["downloaded"].as_u64(), Some(held_of(&saved)));
            }
            assert_eq!(stats.refused.load(Ordering::SeqCst), checks.min(2), "checks sent");
            assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back to one connection");
            assert!(d.inner.lock().records.values().all(|r| !r.split_off));
            let _ = std::fs::remove_dir_all(&dir);
        };
        tokio::join!(one(1), one(usize::MAX));
    }

    /// A pause and a kill just after a tail changed hands: both go on from the resume file, and the file is right.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_pause_or_a_kill_after_a_takeover_resumes_to_the_same_file() {
        let (dir, killed) = (tmpdir("tail-pause"), tmpdir("tail-kill"));
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
        let total = data.len() as u64;
        let (port, stats) = serve(data.clone(), Mode::SlowFirst).await;
        // File copying can take longer than the remaining transfer on a busy runner.
        stats.hold_tail.store(true, Ordering::SeqCst);
        let url = format!("http://127.0.0.1:{port}/big.bin");
        let d = manager(&dir);
        let id = d.add(&url, r#"{"segments":2}"#).unwrap().id;
        let run = split_run(&d).await;
        let t0 = Instant::now();
        while run.snapshot().len() < 3 {
            assert!(t0.elapsed() < Duration::from_secs(20), "no tail changed hands");
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
        // What a kill leaves at this moment: the resume file of the last flush, and at least its bytes.
        std::fs::copy(sidecar_path(&dir, "big.bin"), sidecar_path(&killed, "big.bin")).unwrap();
        std::fs::copy(part_path(&dir, "big.bin"), part_path(&killed, "big.bin")).unwrap();
        d.pause(&id).unwrap();
        stats.hold_tail.store(false, Ordering::SeqCst);
        wait_for(&d, "paused").await;
        // The row is paused at once; the position is saved when the part file is synced.
        super::super::tests::stop_saved(&d, &id);
        let saved = Sidecar::load(&sidecar_path(&dir, "big.bin")).expect("sidecar after a pause");
        assert!(valid_layout(&saved.segments, total) && saved.segments.len() == 3, "{:?}", saved.segments);
        let before = stats.ranges.lock().len();
        d.resume(&id).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        // No byte the pause saved is asked for again.
        for range in stats.ranges.lock()[before..].iter() {
            let (a, b) = range.split_once('-').unwrap();
            let (a, b): (u64, u64) = (a.parse().unwrap(), b.parse().unwrap_or(total - 1));
            assert!(saved.segments.iter().any(|s| s.pos <= a && b <= s.end), "{range} after {:?}", saved.segments);
        }

        let segs = Sidecar::load(&sidecar_path(&killed, "big.bin")).unwrap().segments;
        assert!(valid_layout(&segs, total));
        let d = manager(&killed);
        let rec = DlRecord {
            id: "dl_1".into(),
            url: url.clone(),
            final_url: Some(url),
            name: "big.bin".into(),
            folder: killed.to_string_lossy().into_owned(),
            state: State::Downloading,
            size: Some(total),
            held: held_of(&segs),
            validator: Some(ETAG.into()),
            resumable: true,
            parts_ok: true,
            segments: 2,
            ..DlRecord::default()
        };
        {
            let mut inner = d.inner.lock();
            inner.live.insert("dl_1".into(), Live::default());
            inner.records.insert("dl_1".into(), rec);
        }
        d.clone().transfer("dl_1".into()).await;
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(killed.join("big.bin")).unwrap(), *data);
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&killed);
    }

    /// With no part waiting, a Wi-Fi connection that is done takes over the rest of a part that is seconds behind, as
    /// it does for a slow mobile part. Otherwise the slowest connection alone decides when the file is there.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_slow_wifi_part_is_cut_at_the_tail_and_its_rest_goes_to_a_free_connection() {
        let dir = tmpdir("wifi-tail");
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::SlowFirst).await;
        let d = manager(&dir);
        let t0 = Instant::now();
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        let run = split_run(&d).await;
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_written_once(&run);
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 2, "more connections than the setting");
        // The slow part alone takes 26 s.
        assert!(t0.elapsed() < Duration::from_secs(15), "took {:?}", t0.elapsed());
        let first = plan_split(data.len() as u64, 2)[0].clone();
        let asked = closed_ranges(&stats);
        assert!(
            asked.iter().any(|&(a, b)| b == first.end && a > first.start),
            "no other connection took the rest of {first:?}: {asked:?}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The tail rule: the queue is empty, Wi-Fi is idle, and a slow mobile part still has seconds to go. It is stopped
    /// where it was written and its rest is fetched over Wi-Fi as a part of its own.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_slow_mobile_part_is_cut_at_the_tail_and_its_rest_goes_to_wifi() {
        let _g = boost::test_lock();
        boost_on("tail");
        let dir = tmpdir("boost-tail");
        let data = Arc::new(sample(32 * 1024 * 1024 + 5));
        let (port, stats) = serve(data.clone(), Mode::SlowMobile).await;
        let d = boosted(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":2}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let plan: Vec<(u64, u64)> = plan_split(data.len() as u64, 4).iter().map(|s| (s.start, s.end)).collect();
        let asked = closed_ranges(&stats);
        let mobile_part = stats
            .nets
            .lock()
            .iter()
            .filter(|(_, mobile)| *mobile)
            .filter_map(|(r, _)| r.split_once('-').and_then(|(a, b)| Some((a.parse::<u64>().ok()?, b.parse::<u64>().ok()?))))
            .find(|r| plan.contains(r))
            .expect("a planned part came through the relay");
        // Wi-Fi asked for the part's tail: it starts inside the part and ends where the part ends.
        assert!(
            asked.iter().any(|&(a, b)| b == mobile_part.1 && a > mobile_part.0),
            "no tail request for {mobile_part:?}: {asked:?}"
        );
        assert_one_writer(&stats);
        boost_reset();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
