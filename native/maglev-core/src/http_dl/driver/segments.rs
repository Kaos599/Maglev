//! One link download over several connections.
//!
//! A child of `driver`, so it can use the manager's private state. The split is only used when the probe proved the
//! server can do it (`Accept-Ranges: bytes`, a 206 for `Range: bytes=0-0`), the size is at least 4 MiB and there is
//! a strong validator (a strong ETag, else Last-Modified).
//!
//! - The part file is pre-allocated and every segment writes at its own offsets (`pwrite`), so there is no
//!   re-assembly. The sidecar holds one `{start, end, pos}` per segment and is flushed at most every 2 s.
//! - One task per segment, all inside the download's one transfer task (a `JoinSet`): pausing or removing the
//!   download aborts the transfer task, which drops the set and so stops every segment.
//! - The per-download speed limit is paced against the bytes of ALL segments together. The global limit is the
//!   session limiter, which every chunk passes through, so it is shared by nature.
//! - One coordinator loop (the transfer task itself) reports the sum of the segments, runs the stall rule on the sum,
//!   flushes the sidecar and decides what a segment's end means.
//! - A 429 or 503 on a segment is a refusal: servers such as proof.ovh.net allow a few connections
//!   per address and refuse the rest, then hold new connections for minutes. The refused segment waits, the parts
//!   that were accepted keep going, the connection cap drops to what the server accepted, and each finished part
//!   hands its connection slot to the next waiting segment at once. Its `Retry-After` is only about one connection
//!   more: until it is over no further one is tried, and later ones come back one at a time, with a longer wait after
//!   every refusal (`Room`). Only when the server refuses the download itself (no other Wi-Fi connection is open, and
//!   none brought bytes since the refused request was sent) does no Wi-Fi request start before its `Retry-After` is
//!   over; then the download goes on one segment at a time. Nothing already written is thrown away. What a run learned
//!   about the server ends with it: on another network the phone has another address, and the server counts afresh.
//! - A web page (or text, JSON, a 200 with no type) instead of a segment's bytes means the link now leads to a page:
//!   every part stops, the layout is kept as it is and the download waits for a new link, which splits on from there.
//! - A check that a person is there, whatever status it has (a site that sends one with a 503 is not busy, and asking
//!   again would never end it), and a 401, 403, 404 or 410 are either about one connection more or about the download. One
//!   small request, alone, tells. When that gets no byte either, the download stops and every part keeps its bytes. When it
//!   is served, the parts go on from where they stopped, one connection at a time. Model:
//!   specs/link-downloads/RefusedPart.tla.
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
use crate::http_dl::rules::{is_page, parse_content_range, parse_retry_after, not_a_file, resume_met_a_page, shown_speed, validator_matches, SPEED_QUIET};
use crate::http_dl::sidecar::{contiguous_prefix, held_of, Segment};

/// Below this size a download is never split.
pub(super) const MIN_SPLIT_BYTES: u64 = 4 * 1024 * 1024;
/// Keep the original floor for adding mobile traffic.
const MIN_BOOST_BYTES: u64 = 8 * 1024 * 1024;
/// A part is never smaller than this, so a file just over `MIN_SPLIT_BYTES` is not cut into slivers whose
/// request overhead outweighs the gain.
pub(super) const MIN_PART_BYTES: u64 = 1024 * 1024;
/// The setting controls range granularity. Only active requests own clients and write buffers.
pub(super) const MAX_PARTS: u32 = 256;
const MAX_PRIMARY: usize = 32;
/// Keep room for the same 32 additional tail cuts even at the largest setting.
const MAX_LAYOUT_PARTS: usize = MAX_PARTS as usize + 32;
/// Zero in the options selects Auto. The planned ranges need not all be open at once.
const AUTO_MAX: u32 = 16;
const AUTO_START: usize = 4;
const AUTO_MOBILE: usize = 2;
const AUTO_BOOST_MAX: usize = 8;
// Leave room for a tick that arrives just ahead of the 250 ms reporting interval.
const AUTO_WINDOW: Duration = Duration::from_millis(240);
/// Allow a second observation window for slow headers, still within the first wave.
const HEADER_WINDOW: Duration = Duration::from_millis(480);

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
/// A server may also hold a connection it has no room for. One more that got no byte for this long counts as refused.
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
    let size = f.size?;
    let requested = match f.requested {
        0 => AUTO_MAX,
        n => n,
    };
    if requested < 2 || f.split_off || !f.probe_ok || !f.resumable || size < MIN_SPLIT_BYTES {
        return None;
    }
    // Only a validator we can put in `If-Range` proves that every segment is the same file.
    f.validator.filter(|v| !v.trim().is_empty())?;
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

/// Size the handoff so the current and helper connections finish together after the helper starts.
fn compact_tail_keep(left: u64, slow: f64, fast: f64, setup: Duration, block: u64) -> Option<u64> {
    if slow <= 0.0 || fast < 4.0 * slow {
        return None;
    }
    let setup_secs = setup.as_secs_f64();
    // A slow response can cross a buffered write. Leave one block of headroom.
    let floor = if setup >= REPORT_EVERY / 4 { block } else { TAIL_KEEP_BYTES };
    if left <= 2 * floor || left as f64 <= slow {
        return None;
    }
    let share = ((left as f64 + fast * setup_secs) * slow / (slow + fast)) as u64;
    let keep = share.max(floor).min(left / 2);
    let finish = (keep as f64 / slow).max(setup_secs + (left - keep) as f64 / fast);
    (finish + (REPORT_EVERY / 4).as_secs_f64() < left as f64 / slow).then_some(keep)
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

/// A trial can change the admission ceiling, never the layout or a running writer.
/// No history survives a run. After any refusal, Room alone controls recovery.
struct AdaptiveSlots {
    ceiling: usize,
    since: Instant,
    start_bytes: u64,
    trial: Option<(usize, f64)>,
    /// A short plan can fill its initial wave before a rate sample is available.
    opening: bool,
}

impl AdaptiveSlots {
    fn new(ceiling: usize, since: Instant, start_bytes: u64) -> Self {
        Self { ceiling, since, start_bytes, trial: None, opening: false }
    }

    /// Only the first wave of a fresh compact plan can use this shortcut.
    /// Each doubling needs a validated range response from every current worker.
    /// A refusal or rate limit always takes precedence, even after a notification.
    fn on_headers(&mut self, room: &mut Room, verified: usize, running: usize, eligible: bool) -> bool {
        if !eligible || room.next_try.is_some() || self.trial.is_some() || running != room.now
            || verified != running || room.now >= self.ceiling
        {
            return false;
        }
        self.opening = true;
        room.now = (room.now * 2).min(self.ceiling);
        room.most = room.now;
        room.now < self.ceiling
    }

    fn provisional(&self, active: usize) -> bool {
        (self.opening && active >= AUTO_START) || self.trial.is_some_and(|(base, _)| active >= base)
    }

    /// A restart starts a new measurement, but keeps the last proven limit. A
    /// refusal has its own recovery schedule which a network stall must leave alone.
    fn after_stall(&mut self, room: &mut Room, now: Instant, bytes: u64) {
        self.since = now;
        self.start_bytes = bytes;
        if std::mem::take(&mut self.opening) && room.next_try.is_none() {
            room.now = AUTO_START;
            room.most = AUTO_START;
        }
        if let Some((base, _)) = self.trial.take() {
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
            self.opening = false;
            self.trial = None;
            if !limited {
                room.most = self.ceiling;
            }
        }
    }

    /// Compare complete windows at full occupancy. A saturated link, where extra
    /// connections bought at most 5%, keeps the previous count for the rest of the run.
    fn sample(&mut self, room: &mut Room, now: Instant, bytes: u64, eligible: bool) {
        if room.next_try.is_some() || (!self.opening && self.trial.is_none() && room.now >= self.ceiling) {
            return;
        }
        let elapsed = now.saturating_duration_since(self.since);
        if eligible && elapsed < AUTO_WINDOW {
            return;
        }
        let moved = bytes.saturating_sub(self.start_bytes);
        // A short sample on a slow lane is noisy. If a typical slot does not
        // fill most of a write buffer per tick, compare over three ticks.
        let fast = moved as f64 * REPORT_EVERY.as_secs_f64()
            >= room.now as f64 * WRITE_BUF_BYTES as f64 * 0.75 * elapsed.as_secs_f64();
        if eligible && !fast && elapsed < AUTO_WINDOW * 3 {
            return;
        }
        self.since = now;
        self.start_bytes = bytes;
        if !eligible || moved == 0 {
            return;
        }
        self.opening = false;
        let speed = moved as f64 / elapsed.as_secs_f64();
        if let Some((previous, baseline)) = self.trial.take() {
            if speed <= baseline * 1.05 {
                self.ceiling = previous;
                room.most = previous;
                room.now = previous;
                return;
            }
        }
        if room.now < self.ceiling {
            self.trial = Some((room.now, speed));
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
    /// A timed opening burst can shorten the wait, once more if only one slot survived.
    hinted_opening: bool,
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
        Room { most, now: most, refusals: 0, hinted_opening: false, trial_since: None, next_try: None, served: None, rest: None, alone: 0 }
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
        let probe = self.trial_since.take();
        // Only the first probe beside one moving connection can retain the
        // shorter base. A late refusal from an older request cannot qualify.
        let single_probe = self.now == 2 && running == 1 && self.refusals == 1
            && probe.is_some_and(|opened| asked >= opened);
        self.now = self.now.min(running.max(1));
        let tried = probe.is_some();
        if tried || self.next_try.is_none_or(|t| now >= t) {
            self.refusals = self.refusals.saturating_add(1);
        }
        let same_burst = !tried && self.next_try.is_none_or(|deadline| now < deadline);
        self.hinted_opening &= !itself && (same_burst || single_probe) && retry_after.is_some_and(|d| !d.is_zero());
        let base = if self.hinted_opening { ROOM_WAIT / 2 } else { ROOM_WAIT };
        let wait = base.saturating_mul(1 << self.refusals.saturating_sub(1).min(8)).min(ROOM_WAIT_MAX);
        let wait = if itself { wait.max(ROOM_WAIT_ALL) } else { wait };
        let until = now + wait.mul_f64(1.0 + 0.25 * jitter()).max(retry_after.unwrap_or_default());
        self.next_try = Some(self.next_try.map_or(until, |t| t.max(until)));
        itself
    }

    /// A deadline already checked this turn must not wake the loop again.
    /// If workers haven't moved yet, the next report or completion rechecks them.
    fn recovery_wake(&self, now: Instant) -> Option<Instant> {
        self.next_try.filter(|&deadline| self.now < self.most && deadline > now)
    }

    /// Accelerate recovery only when a request opened since the last increase has
    /// actually finished. A new refusal cancels the trial and owns the full backoff.
    pub(super) fn completed(&mut self, asked: Instant, now: Instant) {
        if let (Some(opened), Some(deadline)) = (self.trial_since, self.next_try) {
            if self.now < self.most && asked >= opened && now < deadline {
                self.next_try = Some(deadline.min(now.max(opened + Duration::from_millis(250))));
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
        let proved = self.trial_since.replace(now).is_some();
        if proved {
            self.refusals = self.refusals.saturating_sub(1);
        }
        self.now += 1;
        // Keep the first interval after a timed refusal. Only shorten later
        // intervals once the previous extra slot and all its peers made progress.
        let step = if self.hinted_opening {
            if proved { REPORT_EVERY / 4 } else { REPORT_EVERY / 2 }
        } else {
            ROOM_STEP
        };
        self.next_try = Some(now + step);
        true
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum PartReply {
    /// 206 for exactly the range asked: write the body.
    Body,
    /// Retry this segment (408, 500, 502, 504).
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
            if stored.is_some_and(|v| validator_matches(h, v) == Some(false)) {
                return PartReply::Fallback;
            }
            PartReply::Body
        }
        408 | 500 | 502 | 504 => PartReply::Retry { retry_after: parse_retry_after(h.retry_after.as_deref()) },
        429 | 503 => PartReply::Refused { retry_after: parse_retry_after(h.retry_after.as_deref()) },
        _ => PartReply::Fallback,
    }
}

// ---- shared state -----------------------------------------------------------------------------------------------

/// Only running writes hold a read permit. Stop closes admission under the
/// download-list lock, then waits for existing writes with the list unlocked.
#[derive(Default)]
struct WriteFence {
    closed: AtomicBool,
    running: parking_lot::RwLock<()>,
}

impl WriteFence {
    fn drain(&self) {
        drop(self.running.write());
    }

    fn drain_on_worker(&self) {
        if self.running.try_write().is_none() {
            tokio::task::block_in_place(|| self.drain());
        }
    }
}

/// The coordinator can cancel one worker without stopping the whole run.
/// Revocation precedes the drain, so a job still queued cannot write later.
struct PendingWrite<'a> {
    fence: &'a WriteFence,
    cancelled: Arc<AtomicBool>,
    abort: Option<AbortHandle>,
}

impl Drop for PendingWrite<'_> {
    fn drop(&mut self) {
        if let Some(job) = self.abort.take() {
            self.cancelled.store(true, Ordering::Release);
            job.abort();
            self.fence.drain_on_worker();
        }
    }
}

/// What the segment tasks and the coordinator share for one run.
pub(super) struct PartsShared {
    write_block: usize,
    disk: WriteFence,
    offload: bool,
    compact: bool,
    /// One bit per validated starting range. Retries cannot count twice.
    first_headers: AtomicUsize,
    slow_open: AtomicBool,
    retried: AtomicBool,
    ready: tokio::sync::Notify,
    recovering: AtomicBool,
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
    /// The parts of this run that began as a taken tail. Only locked while `segs` is, or alone.
    taken: Mutex<HashSet<usize>>,
}

impl PartsShared {
    pub(super) fn new(file: File, segs: Vec<Segment>, total: u64, validator: String, limit: u64, mobile_bytes: Arc<AtomicU64>) -> Self {
        PartsShared {
            write_block: WRITE_BUF_BYTES,
            disk: WriteFence::default(),
            offload: false,
            compact: false,
            first_headers: AtomicUsize::new(0),
            slow_open: AtomicBool::new(false),
            retried: AtomicBool::new(false),
            ready: tokio::sync::Notify::new(),
            recovering: AtomicBool::new(false),
            refresh_direct: false,
            share: false,
            piece: None,
            taken: Mutex::new(HashSet::new()),
            resting: AtomicU32::new(0),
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

    pub(super) fn close_writes(&self) {
        self.disk.closed.store(true, Ordering::Release);
    }

    pub(super) fn drain_writes(&self) {
        self.disk.drain();
    }

    /// After an opening refusal, amortize expensive request setup over larger ranges.
    /// Only the never-dispatched suffix is replaceable. Keep two waves so a server
    /// that opens up can still take more work. The saved prefix and its indices stay put.
    fn batch_waiting(&self, waiting: &mut VecDeque<usize>, slots: usize) -> bool {
        self.batch_suffix(waiting, AUTO_START, 0, 2 * slots)
    }

    /// A failed probe left a new wait. Measure all lanes together, including setup. Only trade
    /// queued requests for larger ranges if the file should finish in that wait.
    fn batch_after_probe(
        &self, waiting: &mut VecDeque<usize>, probe: usize, slots: usize, elapsed: Duration, wait: Duration,
    ) -> Option<usize> {
        if !(1..AUTO_START).contains(&slots) || !(AUTO_START..MAX_PRIMARY).contains(&probe) || waiting.back() != Some(&probe)
            || waiting.front() != Some(&(probe + 1)) || self.slow_open.load(Ordering::Relaxed)
            || self.retried.load(Ordering::Relaxed)
        {
            return None;
        }
        let layout = self.segs.lock();
        let held = held_of(&layout);
        let left = self.total.saturating_sub(held);
        // A single fast connection can overstate what a shared link sustains.
        if elapsed.is_zero() || held == 0 || left as f64 * elapsed.as_secs_f64() > held as f64 * wait.as_secs_f64() {
            return None;
        }
        // Keep the refused indices and enough short ranges for an even
        // number of full waves before the final, larger requests.
        let suffix = layout.len().checked_sub(probe + 1)?;
        let short = waiting.len().checked_sub(suffix)?;
        let skip = (slots - short % slots) % slots;
        let first = probe + 1 + skip;
        // A partial extra wave can finish on faster lanes. Removing it can
        // leave the slowest lane responsible for a longer final request.
        if suffix < skip + 2 * slots {
            return None;
        }
        drop(layout);
        self.batch_suffix(waiting, first, skip, slots).then_some(first)
    }

    fn batch_suffix(&self, waiting: &mut VecDeque<usize>, first: usize, skip: usize, count: usize) -> bool {
        let mut layout = self.segs.lock();
        let n = layout.len();
        if count == 0 || n <= first + count || self.tail_taken.load(Ordering::Acquire)
            || !waiting.iter().copied().skip(skip).take(n - first).eq(first..n)
            || layout[first..].iter().any(|s| s.pos != s.start)
            || self.claims.lock().len() > first
        {
            return false;
        }
        let start = layout[first].start;
        layout.truncate(first);
        layout.extend(plan_split(self.total - start, count as u32).into_iter().map(|s| Segment {
            start: start + s.start, end: start + s.end, pos: start + s.start,
        }));
        waiting.drain(skip..skip + n - first);
        waiting.extend(first..layout.len());
        true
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
struct Resting<'a>(&'a PartsShared);

impl<'a> Resting<'a> {
    fn new(shared: &'a PartsShared) -> Self {
        shared.resting.fetch_add(1, Ordering::Relaxed);
        Resting(shared)
    }
}

impl Drop for Resting<'_> {
    fn drop(&mut self) {
        self.0.resting.fetch_sub(1, Ordering::Relaxed);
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

/// Takes the run out of the list when the transfer task ends or is aborted. Only the run that put itself there
/// removes itself (a quick pause and resume starts a new run before the old guard drops).
struct PartsGuard {
    dl: Arc<Downloads>,
    id: String,
    shared: Arc<PartsShared>,
}

impl Drop for PartsGuard {
    fn drop(&mut self) {
        // The next run cannot acquire Live::turn until this guard is gone.
        self.shared.close_writes();
        self.shared.disk.drain_on_worker();
        let mut inner = self.dl.inner.lock();
        let Some(live) = inner.live.get_mut(&self.id) else {
            return;
        };
        if live.parts.as_ref().is_some_and(|p| Arc::ptr_eq(p, &self.shared)) {
            live.parts = None;
        }
    }
}

/// What a segment task reports.
enum SegEnd {
    Done,
    /// 429 or 503 to the request sent at `asked`. The part waits for a slot; `Room` decides how long.
    Refused { asked: Instant, retry_after: Option<Duration> },
    /// An answer one connection has to judge. `refused`: it was this status (401, 403, 404 or 410), as from a link that
    /// ran out.
    Fallback { refused: Option<u16> },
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

/// A free connection asks for the tail `mid..=end` of the part `from`.
struct Takeover {
    from: usize,
    mid: u64,
    end: u64,
    /// `Running::part` of the taker, set once the tail is its own.
    part: Arc<AtomicUsize>,
}

impl Takeover {
    /// Judges the server's answer: the taker's own part, or why there is none.
    fn answered(self, shared: &PartsShared, reply: PartReply) -> Result<usize, NotTaken> {
        match reply {
            PartReply::Body => {
                let idx = shared.take_tail(self.from, self.mid, self.end).ok_or(NotTaken::Late)?;
                self.part.store(idx, Ordering::Relaxed);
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
    part: Arc<AtomicUsize>,
    mobile: bool,
    started: Instant,
    /// Where the part stood when the task began.
    from: u64,
    /// An additional connection trying for a slot under Room or Auto.
    trial: bool,
    abort: AbortHandle,
    /// The part's lane: its client goes back to the free lanes when the part ends (`spawn_part`).
    lane: Client,
}

impl Running {
    fn idx(&self) -> usize {
        self.part.load(Ordering::Relaxed)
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
    /// Decides between one connection and several, and cleans the sidecar for the one chosen. Blocking file IO.
    pub(super) fn choose_parts(&self, id: &str) -> Parts {
        let Some((folder, name, total, validator, resumable, parts_ok, split_off, requested)) = self.update(id, |r, _| {
            (
                PathBuf::from(&r.folder),
                r.name.clone(),
                r.size,
                r.validator.clone(),
                r.resumable,
                r.parts_ok,
                r.split_off,
                r.segments,
            )
        }) else {
            return Parts::Single;
        };
        // A removable card is written in order, over one connection: a part far ahead makes FAT and exFAT fill the gap
        // before it with zeros first (`on_removable_card`). A split layout already held there goes on from its prefix.
        let card = on_removable_card(&folder);
        let want = split_count(&SplitFacts {
            requested,
            size: total,
            validator: validator.as_deref(),
            resumable,
            probe_ok: parts_ok,
            split_off,
        })
        .filter(|_| !card);
        // A record with no ETag or date (its first probe got a 206 with a total, or a new link was taken on the
        // strength of equal bytes) never starts a split: with no `If-Range`, every part would rest on the slice checks.
        // A split layout it already holds is kept: every segment that is complete stays, and the rest is fetched with a
        // plain `Range`, each 206 held to the saved total, and the whole is looked at again when it is finished.
        let keeps_layout = !card
            && validator.is_none()
            && split_count(&SplitFacts {
                requested,
                size: total,
                validator: Some("-"),
                resumable,
                probe_ok: parts_ok,
                split_off,
            })
            .is_some();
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
        let Some((folder, name, total, validator, url, limit, has_direct, origin, piece, requested)) = self.update(id, |r, l| {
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
        let boost_client = if total >= MIN_BOOST_BYTES { self.boost_client(id) } else { None };
        let mut segs = segs;
        let automatic = requested == 0;
        // A compact file fits in one wave of >=1 MiB ranges. On a large file
        // keep the ordinary sixteen-range plan and measure sustained throughput.
        let compact = automatic && fresh && boost_client.is_none() && limit == 0 && self.global_down_bps().is_none()
            && !crate::http_dl::stream::low_memory() && total <= MAX_PRIMARY as u64 * MIN_PART_BYTES;
        if compact && total / MIN_PART_BYTES > segs.len() as u64 {
            segs = plan_split(total, (total / MIN_PART_BYTES) as u32);
        }
        let conns = if compact { segs.len().min(MAX_PRIMARY) } else { primary_limit(segs.len(), requested as usize, boost_client.is_some()) };
        if boost_client.is_some() && fresh && segs.len() < conns * 2 {
            // Leave work for the relay at 32 primary slots too. Larger plans already have a queue.
            let by_size = usize::try_from(total / MIN_PART_BYTES).unwrap_or(usize::MAX);
            let planned = (conns * 2).min(by_size);
            if planned > segs.len() {
                segs = plan_split(total, planned as u32);
            }
        }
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
        // Keep Auto within its original 4 MiB write-buffer budget.
        if compact {
            // A compact range is usually only 1 MiB. Bound its staging buffer
            // to the same size as the widest Auto plan.
            parts.write_block = WRITE_BUF_BYTES / 4;
        } else if automatic && conns > 8 {
            parts.write_block = WRITE_BUF_BYTES / if conns > 16 { 4 } else { 2 };
        }
        parts.compact = compact;
        parts.offload = automatic && boost_client.is_none() && total > MAX_PRIMARY as u64 * MIN_PART_BYTES;
        parts.refresh_direct = may_refresh && has_direct;
        parts.share = has_direct;
        parts.piece = piece;
        let shared = Arc::new(parts);
        self.update(id, |r, live| {
            live.parts = Some(shared.clone());
            live.opening = false;
            r.held = held_of(&shared.snapshot());
        });
        let _guard = PartsGuard { dl: self.clone(), id: id.to_string(), shared: shared.clone() };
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
        let mut last_flush = Instant::now();
        let mut last_report = Instant::now();
        let mut last_bytes = 0u64;
        let mut bps_smooth: f64 = 0.0;
        let mut limit = limit;
        // How many Wi-Fi connections the server takes: the plan, until a refusal lowers it.
        let clock_start = Instant::now();
        let mut warmup = compact && conns > AUTO_START;
        let mut first_finish = compact && conns > AUTO_START;
        let mut first_free = compact;
        let mut tail_setup = REPORT_EVERY / 4;
        let mut room = Room::new(if automatic { conns.min(AUTO_START) } else { conns });
        room.hinted_opening = compact;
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

        // Free lanes, Wi-Fi then mobile: clients that ended parts gave back, each with its own connection pool.
        let mut lanes: [Vec<Client>; 2] = Default::default();
        let mut adaptive = (automatic && room.now < conns)
            .then(|| AdaptiveSlots::new(conns, Instant::now(), shared.bytes.load(Ordering::Relaxed)));
        loop {
            let mut set: JoinSet<(usize, SegEnd)> = JoinSet::new();
            let mut running: HashMap<Id, Running> = HashMap::new();
            let (mut wifi_n, mut mobile_n) = (0usize, 0usize);
            // Queue only unfinished ranges so completed ones cannot skew mobile admission on resume.
            let mut waiting: VecDeque<usize> = shared.segs.lock().iter().enumerate()
                .filter_map(|(idx, s)| (s.pos <= s.end).then_some(idx)).collect();
            // Parts whose mobile task was told to stop. Each goes back to the queue only once that task has ended, so
            // a part never has a Wi-Fi task and a mobile task writing at once.
            let mut stopped: HashSet<usize> = HashSet::new();
            // Of those, the ones to cut at their written position (the tail rule).
            let mut cutting: HashSet<usize> = HashSet::new();
            // Taken tails the server did not give again. They wait until nothing else is left to do.
            let mut aside: Vec<usize> = Vec::new();
            // How often in a row a request with nothing beside it was refused: for a tail with nothing else left to do, or
            // for any part once there is only one connection.
            let mut refused_itself = 0u32;
            // A tail got a check with nothing else left to do, and is asked for once more.
            let mut tail_checked = false;
            let outcome = loop {
                let now = Instant::now();
                if running.is_empty() && waiting.is_empty() {
                    waiting.extend(aside.drain(..));
                }
                let ready = resume_at.is_none_or(|t| now >= t);
                if compact {
                    // A refusal may leave pooled clients with no more work.
                    let spare = if ready { room.now.saturating_sub(wifi_n) } else { 0 };
                    lanes[0].truncate(spare.min(waiting.len().max(1)));
                }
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
                        let task = self.spawn_part(&mut set, &mut running, id, client, &mut lanes, &shared, idx, typed_host, false);
                        if room.next_try.is_none() && adaptive.as_ref().is_some_and(|a| a.provisional(wifi_n)) {
                            if let Some(r) = running.get_mut(&task) {
                                r.trial = true;
                            }
                        }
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
                            && running.values().filter(|r| !r.mobile).all(|r| r.moved(&layout));
                        if (!automatic || !limited) && room.one_more(wifi_n, moving, now) {
                            // This deadline follows an admitted trial, never a refusal.
                            // A new 429/503 replaces it with the full server backoff.
                            if automatic && !room.hinted_opening {
                                room.next_try = Some(now + REPORT_EVERY);
                            }
                            while let Some(idx) = waiting.pop_front() {
                                if layout[idx].pos > layout[idx].end {
                                    continue;
                                }
                                let task = self.spawn_part(&mut set, &mut running, id, client, &mut lanes, &shared, idx, typed_host, false);
                                if let Some(r) = running.get_mut(&task) {
                                    r.trial = true;
                                }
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
                        self.spawn_part(&mut set, &mut running, id, &m.client, &mut lanes, &shared, idx, typed_host, true);
                        mobile_n += 1;
                    }
                }
                // Only a taker still waiting for its answer may be left once every part is written.
                let asking = running.values().all(|r| r.idx() == NO_PART);
                if nothing_left(waiting.len(), aside.len(), asking, set.len(), || {
                    shared.segs.lock().iter().all(|s| s.pos > s.end)
                }) {
                    break Outcome::AllDone;
                }
                let recovering = compact && ready && !one_by_one && room.now < room.most
                    && room.next_try.is_some() && !waiting.is_empty();
                shared.recovering.store(recovering, Ordering::Relaxed);
                let wake = room.recovery_wake(now);
                tokio::select! {
                    _ = async {
                        if let Some(deadline) = wake {
                            tokio::time::sleep_until(deadline.into()).await;
                        }
                    }, if compact && ready && !waiting.is_empty() && wake.is_some() => {},
                    _ = shared.ready.notified(), if warmup || recovering => {
                        // A recovery deadline may have elapsed before the last worker
                        // published its first block. Recheck admission in the coordinator.
                        if !warmup {
                            continue;
                        }
                        let verified = shared.first_headers.load(Ordering::Relaxed).count_ones() as usize;
                        if verified == AUTO_START {
                            tail_setup = clock_start.elapsed().min(HEADER_WINDOW);
                        }
                        let eligible = clock_start.elapsed() < HEADER_WINDOW && !shared.retried.load(Ordering::Relaxed)
                            && self.global_down_bps().is_none() && resume_at.is_none()
                            && self.update(id, |r, _| r.down_limit_bps == 0 && r.state == State::Downloading) == Some(true);
                        warmup = adaptive.as_mut().is_some_and(|a| a.on_headers(&mut room, verified, wifi_n, eligible));
                    }
                    joined = set.join_next_with_id(), if !set.is_empty() => {
                        warmup = false;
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
                        lanes[usize::from(info.mobile)].push(info.lane.clone());
                        let idx = info.idx();
                        let was_stopped = stopped.remove(&idx);
                        let cut_it = cutting.remove(&idx);
                        // A connection that brought bytes: the server serves this download. For a part that broke and
                        // was then refused, that was before it asked again.
                        if !info.mobile && info.moved(&shared.snapshot()) {
                            if matches!(res, Ok(SegEnd::Done)) {
                                room.completed(info.started, Instant::now());
                            }
                            room.served(match &res {
                                Ok(SegEnd::Refused { asked, .. }) => *asked,
                                _ => Instant::now(),
                            });
                        }
                        // The server refused the download itself, not one connection more.
                        let mut refused = false;
                        let end = match res {
                            Ok(end) => Some(end),
                            // Aborted by the coordinator: the part is only back in the queue now that its task is gone.
                            Err(e) if e.is_cancelled() && was_stopped => {
                                if info.trial {
                                    refused = room.refused(wifi_n, info.started, None, Instant::now());
                                }
                                put_back(&shared, &mut waiting, idx, cut_it);
                                None
                            }
                            Err(_) => break Outcome::Fallback,
                        };
                        // A taken tail the server does not give again, whatever it sends instead: the download needed no
                        // request for it before the takeover. So it stops nobody and waits until the others are done, and
                        // is judged like any other part only then.
                        let tail = shared.is_taken(idx) && end.as_ref().is_some_and(SegEnd::ends_the_run);
                        if tail {
                            takeovers = false;
                            if !running.is_empty() || !waiting.is_empty() {
                                aside.push(idx);
                                continue;
                            }
                            // The connections of the parts that are done are idle but open, and the refusal may be about them.
                            // Closed now, they are not beside the tail when it is asked for again.
                            lanes = [vec![client.clone()], Vec::new()];
                        }
                        if info.moved(&shared.snapshot()) {
                            refused_itself = 0;
                        }
                        match end {
                            None => {}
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
                                if std::mem::take(&mut first_finish) && room.next_try.is_some() && room.now < AUTO_START
                                    && shared.slow_open.load(Ordering::Relaxed) && !shared.retried.load(Ordering::Relaxed)
                                    && running.values().all(|r| r.idx() < AUTO_START)
                                    && shared.batch_waiting(&mut waiting, room.now)
                                {
                                    part_pos.truncate(AUTO_START);
                                    part_speed.truncate(AUTO_START);
                                }
                                let got = shared.segs.lock()[idx].pos.saturating_sub(info.from);
                                free_speed = got as f64 / info.started.elapsed().as_secs_f64().max(0.001);
                                // A constrained origin may still count the just-finished response
                                // until its writer returns. Give it a timer tick before reusing the slot.
                                if compact && !waiting.is_empty() && room.next_try.is_some() && room.now < AUTO_START {
                                    tokio::time::sleep(Duration::from_millis(1)).await;
                                }
                                if waiting.is_empty() && std::mem::take(&mut first_free) && wifi_n > 1 && room.next_try.is_none() {
                                    // The first spare lane can rescue a slow range while the others finish.
                                    tick.reset_after(REPORT_EVERY / 16);
                                } else if compact && waiting.is_empty() && wifi_n == 1 && last_report.elapsed() < REPORT_EVERY / 2 {
                                    let progressed = running.values().any(|r| {
                                        shared.segs.lock().get(r.idx()).is_some_and(|s| s.pos > r.from)
                                    });
                                    // Wait for a first write only when there is no progress to measure yet.
                                    tick.reset_after(if progressed { Duration::ZERO } else { REPORT_EVERY / 4 });
                                }
                            }
                            Some(SegEnd::Done) => {}
                            Some(SegEnd::NotTaken(NotTaken::Late)) => takeover_at = Instant::now() + TAKEOVER_PAUSE,
                            Some(SegEnd::NotTaken(NotTaken::Busy { retry_after })) => {
                                refused = room.refused(wifi_n, info.started, retry_after, Instant::now());
                            }
                            Some(SegEnd::NotTaken(NotTaken::Odd)) => takeovers = false,
                            Some(SegEnd::Refused { asked, retry_after }) => {
                                // The server took the others (or none): it stays at that many connections for now.
                                waiting.push_back(idx);
                                let at = Instant::now();
                                let probe = room.trial_since.is_some_and(|opened| asked >= opened);
                                refused = room.refused(wifi_n, asked, retry_after, at);
                                if compact && probe && info.trial && room.refusals == 2 && wifi_n == room.now
                                    // A surviving opening range signals skew between lanes.
                                    && running.values().all(|r| (AUTO_START..idx).contains(&r.idx()))
                                    && limit == 0 && self.global_down_bps().is_none()
                                {
                                    let wait = room.next_try.unwrap_or(at).saturating_duration_since(at);
                                    if let Some(first) = shared.batch_after_probe(&mut waiting, idx, wifi_n, at.duration_since(clock_start), wait) {
                                        part_pos.truncate(first);
                                        part_speed.truncate(first);
                                    }
                                }
                            }
                            Some(SegEnd::Fallback { refused: Some(_) }) if !shared.share => break Outcome::Refused,
                            Some(SegEnd::Fallback { .. }) => break Outcome::Fallback,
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
                        if clock_start.elapsed() >= HEADER_WINDOW {
                            warmup = false;
                        }
                        let layout = shared.snapshot();
                        let held = held_of(&layout);
                        let bytes = shared.bytes.load(Ordering::Relaxed);
                        let delta = bytes.saturating_sub(last_bytes);
                        last_bytes = bytes;
                        if delta > 0 {
                            clock.on_bytes(now, delta);
                        }
                        // Waiting out the server's Retry-After, tick by tick, is not a stall either.
                        let held_back = resume_at.is_some();
                        if held_back {
                            clock.excuse(last_report.elapsed(), now);
                        }
                        // Time the segments spent in our own limiters is nobody's stall.
                        let waited = shared.wait_ms.swap(0, Ordering::Relaxed);
                        if waited > 0 {
                            let live_tasks = u64::from(shared.active().max(1));
                            clock.excuse(Duration::from_millis(waited / live_tasks), now);
                        }
                        if self.stall_step(id, limit, &mut clock) {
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
                        if last_flush.elapsed() >= SIDECAR_FLUSH {
                            last_flush = Instant::now();
                            if let Some(ev) = self.checkpoint_changes(id, &shared, &layout, &mut side, &side_path) {
                                break Outcome::Event(ev);
                            }
                        }
                        for r in running.values() {
                            if r.trial && r.started.elapsed() >= ROOM_ANSWER && !r.moved(&layout) && stopped.insert(r.idx()) {
                                r.abort.abort();
                            }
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
                                && running.values().all(|r| r.moved(&layout));
                            slots.sample(&mut room, now, bytes, eligible);
                        }
                        if takeovers && free && calm && welcome && !limited && now >= takeover_at {
                            let slowest = running
                                .values()
                                .filter(|r| !r.mobile && r.moved(&layout))
                                .filter_map(|r| {
                                    let s = layout.get(r.idx())?;
                                    let left = (s.end + 1).saturating_sub(s.pos);
                                    let speed = part_speed.get(r.idx()).copied().unwrap_or(0.0);
                                    let age = r.started.elapsed();
                                    let avg = s.pos.saturating_sub(r.from) as f64 / age.as_secs_f64().max(0.001);
                                    let compact_keep = (compact && age >= REPORT_EVERY)
                                        .then(|| compact_tail_keep(left, avg, free_speed, tail_setup, shared.write_block as u64))
                                        .flatten();
                                    let keep = compact_keep.or_else(|| wifi_tail_keep(age, left, speed, free_speed))?;
                                    Some((left as f64 / speed.max(1.0), r.idx(), s.pos + keep, s.end))
                                })
                                .max_by(|a, b| a.0.total_cmp(&b.0));
                            if let Some((_, from, mid, end)) = slowest {
                                let part = Arc::new(AtomicUsize::new(NO_PART));
                                let take = Takeover { from, mid, end, part: part.clone() };
                                self.spawn_task(&mut set, &mut running, id, client, &mut lanes, &shared, part, mid, Some(take), typed_host, false);
                                wifi_n += 1;
                            }
                        }
                    }
                }
            };
            // A connection that brought bytes and is ended here (a stall) counts as served too, so an older refusal, which
            // was about one more beside it, says nothing about the next request.
            let layout = shared.snapshot();
            if running.values().any(|r| !r.mobile && r.moved(&layout)) {
                room.served(Instant::now());
            }
            // Every segment task is over before anything else happens: no late write can land after this.
            set.abort_all();
            while set.join_next().await.is_some() {}
            drop(set);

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
                    // The time the request alone took is no stall of the parts, and no time they had for their speed.
                    clock = StallClock::new(Instant::now());
                    tick.reset();
                    last_report = Instant::now();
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
                    warmup = false;
                    // A stall is often a network change (a Wi-Fi roam): the free lanes' idle connections may be half
                    // open and would each wait out the read timeout, so the next parts start on new ones.
                    lanes = Default::default();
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
                    session::mark_check(&mut resp, status, &mut headers).await;
                    if headers.check {
                        return Outcome::Check(status);
                    }
                    match judge_part(status, &headers, at, at, shared.total, &shared.validator) {
                        PartReply::Page => return Outcome::Page,
                        PartReply::Retry { retry_after } | PartReply::Refused { retry_after } => wait = retry_after,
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
        shared: &Arc<PartsShared>,
        idx: usize,
        typed_host: &str,
        mobile: bool,
    ) -> Id {
        let from = shared.segs.lock()[idx].pos;
        let part = Arc::new(AtomicUsize::new(idx));
        self.spawn_task(set, running, id, client, lanes, shared, part, from, None, typed_host, mobile)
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
        shared: &Arc<PartsShared>,
        part: Arc<AtomicUsize>,
        from: u64,
        take: Option<Takeover>,
        typed_host: &str,
        mobile: bool,
    ) -> Id {
        // Each running part on a lane of its own, so parts never share one HTTP/2 connection (see `own_client`): a
        // client an ended part gave back (its idle connection and TLS session reused, which matters over Tor), else a
        // new one. At most as many lanes as parts run at once on that network.
        let lane = lanes[usize::from(mobile)]
            .pop()
            .or_else(|| self.own_client(id, mobile))
            .unwrap_or_else(|| client.clone());
        let (me, id2, client2, sh, host) = (self.clone(), id.to_string(), lane.clone(), shared.clone(), typed_host.to_string());
        let idx = part.load(Ordering::Relaxed);
        let abort = set.spawn(async move { (idx, me.segment_loop(&id2, &client2, &sh, idx, take, &host, mobile).await) });
        let task = abort.id();
        running.insert(task, Running { part, mobile, started: Instant::now(), from, trial: false, abort, lane });
        task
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
        &self, id: &str, shared: &PartsShared, layout: &[Segment], side: &mut Sidecar, path: &Path,
    ) -> Option<Event> {
        if layout == side.segments { return None; }
        self.flush_parts(id, shared, side, path)
    }

    /// Saves the layout of a split run, once its bytes are on storage. When they can't be put there the older record stays,
    /// and what comes back is the event to stop with (`sync_failed`).
    fn flush_parts(&self, id: &str, shared: &PartsShared, side: &mut Sidecar, path: &Path) -> Option<Event> {
        let (ticket, ()) = self.side_ticket(id, |_| ())?;
        tokio::task::block_in_place(|| {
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
        })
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
        shared.retried.store(true, Ordering::Relaxed);
        let _resting = Resting::new(shared);
        if self.is_offline() {
            tokio::time::sleep(Duration::from_secs(2)).await;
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
        mut idx: usize,
        mut take: Option<Takeover>,
        typed_host: &str,
        mobile: bool,
    ) -> SegEnd {
        let _live = ActiveTick::new(shared);
        let _mobile = mobile.then(|| MobileTick::new(shared));
        let mut attempts = 0u32;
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
            let Some((builder, picker)) = self.build_part_get(id, client, pos, end, &shared.validator) else {
                return SegEnd::Stopped;
            };
            let asked = Instant::now();
            let answer = send_following(client, builder, &picker);
            let answer = match &take {
                None => answer.await,
                Some(_) => match tokio::time::timeout(TAKEOVER_ANSWER, answer).await {
                    Ok(Ok(r)) => Ok(r),
                    Ok(Err(_)) | Err(_) => return SegEnd::NotTaken(NotTaken::Odd),
                },
            };
            let mut resp = match answer {
                Ok(r) => r,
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
            let mut reply = judge_part(status, &headers, pos, end, shared.total, &shared.validator);
            if let Some(t) = take.take() {
                match t.answered(shared, reply) {
                    Ok(part) => (idx, reply) = (part, PartReply::Body),
                    Err(why) => return SegEnd::NotTaken(why),
                }
            }
            match reply {
                PartReply::Body => {
                    if shared.compact && idx < MAX_PRIMARY && !mobile {
                        let bit = 1usize << idx;
                        let old = shared.first_headers.fetch_or(bit, Ordering::Relaxed);
                        if old == 0 && asked.elapsed() >= REPORT_EVERY / 2 {
                            shared.slow_open.store(true, Ordering::Relaxed);
                        }
                        let accepted = (old | bit).count_ones();
                        if old & bit == 0 && accepted >= AUTO_START as u32 && accepted.is_power_of_two() {
                            shared.ready.notify_one();
                        }
                    }
                }
                // Mobile data answering with a page (a carrier's portal) is mobile data refused, not the link gone.
                PartReply::Page if mobile => return SegEnd::MobileRefused,
                PartReply::Page => return SegEnd::Page,
                PartReply::Fallback if mobile => return SegEnd::MobileRefused,
                PartReply::Fallback => {
                    return SegEnd::Fallback { refused: matches!(status, 401 | 403 | 404 | 410).then_some(status) };
                }
                PartReply::Retry { .. } if mobile => return SegEnd::MobileLost,
                PartReply::Retry { retry_after } => {
                    if !self.part_retry(shared, &mut attempts, retry_after).await {
                        return SegEnd::Exhausted;
                    }
                    continue;
                }
                // Refused: give the turn back to the coordinator, which knows whether another connection is at work.
                PartReply::Refused { retry_after } if mobile => return SegEnd::MobileBusy { retry_after },
                PartReply::Refused { retry_after } => return SegEnd::Refused { asked, retry_after },
            }
            // The body is collected per connection and written in blocks up to 512 KiB. `segs[idx].pos` (what the sidecar, the
            // progress sum and the contiguous prefix read) moves only to `wb.written()`, after a write returned Ok,
            // so no persisted position is ever ahead of the part file. `pos` below is that written position.
            // The part may lose its tail to a free connection while the body comes in: `end` stays what this request
            // asked for, and a write covers only what the part still owns.
            let request_start = pos;
            let mut wb = WriteBuf::with_block(pos, end - pos + 1, shared.write_block);
            let cancel = shared.offload.then(|| Arc::new(AtomicBool::new(false)));
            let mut write = |b: &[u8], off: u64| {
                tokio::task::block_in_place(|| {
                    let _permit = shared.disk.running.read();
                    if shared.disk.closed.load(Ordering::Acquire) {
                        return Err(io::ErrorKind::Interrupted.into());
                    }
                    let own = shared.claim(idx, off, b.len());
                    write_all_at(&shared.file, &b[..own], off)
                })
            };
            let stored = loop {
                let chunk = match tokio::time::timeout(STALL_TICK, resp.chunk()).await {
                    Ok(Ok(Some(c))) => c,
                    Ok(Ok(None)) | Ok(Err(_)) => break wb.flush(&mut write),
                    Err(_) => {
                        // Nothing for a few seconds: the coordinator's stall rule judges the sum. Held bytes go to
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
                if wb.received().saturating_add(len) > end.saturating_add(1) {
                    return if mobile {
                        SegEnd::MobileRefused
                    } else {
                        SegEnd::Fallback { refused: None }
                    };
                }
                self.throttle_global(shared, chunk.len()).await;
                let now = Instant::now();
                // Keep the socket on its async worker during sustained writes. Moving
                // the block to the disk pool avoids handing off the runtime worker
                // and its allocation arena on each full buffer.
                let mut stored = if let Some(cancel) = cancel.as_ref().filter(|_| chunk.len() >= wb.block - wb.buf.len()) {
                    let cancelled = cancel.clone();
                    let sink = shared.clone();
                    let mut offset = pos;
                    let job = tokio::task::spawn_blocking(move || {
                        let _permit = sink.disk.running.read();
                        if cancelled.load(Ordering::Acquire) || sink.disk.closed.load(Ordering::Acquire) {
                            return None;
                        }
                        let result = wb.push(&chunk, now, &mut |b, off| {
                            let own = sink.claim(idx, off, b.len());
                            write_all_at(&sink.file, &b[..own], off)
                        });
                        publish(&sink, idx, &wb, &mut offset, mobile);
                        Some((wb, offset, result))
                    });
                    let mut pending = PendingWrite {
                        fence: &shared.disk, cancelled: cancel.clone(), abort: Some(job.abort_handle()),
                    };
                    let result = job.await;
                    pending.abort = None;
                    let (buffer, written, result) = match result {
                        Ok(Some(done)) => done,
                        Ok(None) => return SegEnd::Stopped,
                        Err(_) => return SegEnd::Fatal(io_event(&io::Error::other("part writer stopped"), attempts)),
                    };
                    wb = buffer;
                    pos = written;
                    result
                } else {
                    wb.push(&chunk, now, &mut write)
                };
                let last = shared.active_end(idx, part_end);
                // One early progress point for a slow or recovering compact request. Later writes
                // keep the normal block size and maximum age.
                let first_block = shared.compact && wb.written() == request_start;
                let recovering = first_block && shared.recovering.load(Ordering::Relaxed);
                let first_sample = first_block && wb.received() - request_start >= TAIL_KEEP_BYTES
                    && (recovering || now.duration_since(asked) >= REPORT_EVERY);
                if stored.is_ok() && (first_sample || wb.due(now) || wb.received() > last) {
                    stored = wb.flush(&mut write);
                }
                publish(shared, idx, &wb, &mut pos, mobile);
                if let Err(e) = stored {
                    break Err(e);
                }
                if recovering && pos > request_start {
                    shared.ready.notify_one();
                }
                // Speed and the stall clock count what arrived; progress counts what is written.
                shared.bytes.fetch_add(len, Ordering::Relaxed);
                self.pace_parts(shared, len).await;
                if pos > last {
                    return SegEnd::Done;
                }
            };
            publish(shared, idx, &wb, &mut pos, mobile);
            // Reset retries only when the next request can start further into the file.
            if pos > request_start {
                attempts = 0;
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
            if stored.is_ok() && pos.saturating_sub(request_start) >= EARLY_RECONNECT_BYTES
                && attempts < MAX_ATTEMPTS && !self.is_offline()
                && !shared.early_reconnect_used.swap(true, Ordering::Relaxed)
            {
                shared.retried.store(true, Ordering::Relaxed);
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
        *pos = written;
        segs[idx].pos = written;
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

    #[test]
    fn pending_write_revokes_a_queued_blocking_job() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2)
            .max_blocking_threads(1).enable_all().build().unwrap();
        rt.block_on(async {
            let (started_tx, started_rx) = std::sync::mpsc::channel();
            let (release_tx, release_rx) = std::sync::mpsc::channel();
            let blocker = tokio::task::spawn_blocking(move || {
                started_tx.send(()).unwrap();
                release_rx.recv().unwrap();
            });
            started_rx.recv().unwrap();
            let fence = WriteFence::default();
            let cancelled = Arc::new(AtomicBool::new(false));
            let wrote = Arc::new(AtomicBool::new(false));
            let flag = wrote.clone();
            let job = tokio::task::spawn_blocking(move || flag.store(true, Ordering::Release));
            let pending = PendingWrite { fence: &fence, cancelled: cancelled.clone(), abort: Some(job.abort_handle()) };
            drop(pending);
            assert!(cancelled.load(Ordering::Acquire));
            release_tx.send(()).unwrap();
            blocker.await.unwrap();
            assert!(job.await.is_err());
            assert!(!wrote.load(Ordering::Acquire));
        });
    }

    #[test]
    fn pause_drains_a_running_write_and_snapshot_contains_only_written_bytes() {
        let (_rt, dir, _downloads, file) = super::super::tests::gap_download("fenced_snapshot");
        let shared = Arc::new(PartsShared::new(file, vec![Segment { start: 0, end: 999, pos: 0 }], 1000, "v".into(), 0, Arc::default()));
        let (started_tx, started_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let (drained_tx, drained_rx) = std::sync::mpsc::channel();
        let writer_shared = shared.clone();
        let writer = std::thread::spawn(move || {
            let _permit = writer_shared.disk.running.read();
            let mut wb = WriteBuf::with_block(0, 1000, 4);
            let mut pos = 0;
            wb.push(&[1, 2, 3, 4, 5, 6], Instant::now(), &mut |b, off| write_all_at(&writer_shared.file, b, off)).unwrap();
            publish(&writer_shared, 0, &wb, &mut pos, false);
            started_tx.send(()).unwrap();
            release_rx.recv().unwrap();
        });
        started_rx.recv().unwrap();
        shared.disk.closed.store(true, Ordering::Release);
        let pause_shared = shared.clone();
        let pause = std::thread::spawn(move || {
            pause_shared.disk.drain();
            drained_tx.send(pause_shared.snapshot()).unwrap();
        });
        assert!(drained_rx.try_recv().is_err());
        release_tx.send(()).unwrap();
        writer.join().unwrap();
        let snapshot = drained_rx.recv().unwrap();
        pause.join().unwrap();
        assert_eq!(snapshot[0].pos, 4);
        let actual = std::fs::read(part_path(&dir, "a.bin")).unwrap();
        assert_eq!(&actual[..4], &[1, 2, 3, 4]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn compact_tail_uses_measured_setup_and_preserves_write_headroom() {
        let kib = 1024;
        let (left, block, slow, fast) = (768 * kib, 128 * kib, 256.0 * kib as f64, 2048.0 * kib as f64);
        let short = compact_tail_keep(left, slow, fast, Duration::from_millis(10), block).unwrap();
        let delayed = compact_tail_keep(left, slow, fast, Duration::from_millis(100), block).unwrap();
        assert!(short < delayed);
        assert_eq!(delayed, block);
        assert!(compact_tail_keep(left, slow, fast, Duration::from_secs(4), block).is_none());
    }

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
    fn compact_headers_require_the_whole_current_wave_and_clip_the_last_doubling() {
        for ceiling in [6, 8, 12, 16, 24, 32] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(ceiling, Instant::now(), 0);
            assert!(!slots.provisional(4));
            while room.now < ceiling {
                let n = room.now;
                for (verified, running, eligible) in [(n - 1, n, true), (n - 1, n - 1, true), (n, n, false)] {
                    assert!(!slots.on_headers(&mut room, verified, running, eligible));
                    assert_eq!((room.now, room.most), (n, n));
                }
                let next = (2 * n).min(ceiling);
                assert_eq!(slots.on_headers(&mut room, n, n, true), next < ceiling);
                assert_eq!((room.now, room.most), (next, next));
                assert!(!slots.provisional(3));
                assert!(slots.provisional(4) && slots.provisional(next - 1));
            }
            assert!(!slots.on_headers(&mut room, ceiling, ceiling, true));
            assert_eq!(room.now, ceiling);
        }
    }

    #[test]
    fn compact_headers_can_arrive_after_the_first_empty_report() {
        let now = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(16, now, 0);
        // The first four requests are still waiting for their headers at the reporting tick.
        slots.sample(&mut room, now + REPORT_EVERY, 0, false);
        assert_eq!(room.now, 4);
        let arrival = REPORT_EVERY + REPORT_EVERY / 4;
        assert!(slots.on_headers(&mut room, 4, 4, arrival < HEADER_WINDOW));
        assert_eq!(room.now, 8);
        assert!(slots.provisional(4));
        assert!(!slots.on_headers(&mut room, 8, 8, REPORT_EVERY * 2 < HEADER_WINDOW));
        assert_eq!(room.now, 8);
    }

    #[test]
    fn compact_stalls_discard_only_unconfirmed_opening_slots() {
        let now = Instant::now();
        for confirmed in [false, true] {
            let mut room = Room::new(4);
            let mut slots = AdaptiveSlots::new(32, now, 0);
            for n in [4, 8, 16] {
                slots.on_headers(&mut room, n, n, true);
            }
            assert_eq!(room.now, 32);
            slots.sample(&mut room, now + AUTO_WINDOW, MIN_PART_BYTES, true);
            assert!(slots.provisional(4), "slow opening needs a longer sample");
            slots.sample(&mut room, now + AUTO_WINDOW * 3, MIN_PART_BYTES, confirmed);
            assert_eq!(slots.provisional(4), !confirmed);
            slots.after_stall(&mut room, now + Duration::from_secs(5), MIN_PART_BYTES);
            let expected = if confirmed { 32 } else { 4 };
            assert_eq!((room.now, room.most), (expected, expected));
            assert!(!slots.provisional(4));
        }
    }

    #[test]
    fn compact_headers_cannot_override_a_rate_trial_or_server_backoff() {
        let now = Instant::now();
        let mut room = Room::new(4);
        let mut slots = AdaptiveSlots::new(32, now, 0);
        assert!(slots.on_headers(&mut room, 4, 4, true));
        slots.sample(&mut room, now + REPORT_EVERY, 8 * MIN_PART_BYTES, true);
        assert_eq!(room.now, 16);
        assert!(!slots.provisional(7) && slots.provisional(8));
        assert!(!slots.on_headers(&mut room, 16, 16, true));
        assert_eq!(room.now, 16);

        room.refused(6, now, Some(Duration::from_secs(60)), now);
        slots.recover(&mut room, false);
        assert!(!slots.on_headers(&mut room, 6, 6, true));
        slots.after_stall(&mut room, now + Duration::from_secs(1), 8 * MIN_PART_BYTES);
        assert_eq!(room.now, 6);
        assert!(!slots.provisional(6));
        assert!(!room.one_more(6, true, now + Duration::from_secs(59)));
        assert!(room.one_more(6, true, now + Duration::from_secs(61)));
        assert_eq!(room.now, 7);
    }

    #[test]
    fn a_failed_probe_keeps_short_work_balanced_before_the_final_wave() {
        let dir = tmpdir("batch-probe");
        for slots in 1..=3 {
            let total = 16 * MIN_PART_BYTES + 7;
            let file = File::create(dir.join("f")).unwrap();
            let mut layout = plan_split(total, 16);
            for s in &mut layout[..slots] {
                s.pos = s.end + 1;
            }
            let run = PartsShared::new(file, layout.clone(), total, ETAG.into(), 0, Arc::default());
            let mut queue: VecDeque<_> = (8..16).chain(slots..4).chain([7]).collect();
            let before = queue.clone();
            let elapsed = Duration::from_millis(350);
            assert_eq!(run.batch_after_probe(&mut queue, 7, slots, elapsed, Duration::from_secs(1)), None);
            assert_eq!(queue, before);
            assert_eq!(run.snapshot(), layout);
            let first = run.batch_after_probe(&mut queue, 7, slots, elapsed, Duration::from_secs(10)).unwrap();
            let after = run.snapshot();
            assert_eq!(&after[..first], &layout[..first]);
            assert_eq!(after.len(), first + slots);
            assert!(valid_layout(&after, total));
            assert_eq!(queue.len() % slots, 0);
            assert_eq!(queue, (8..first).chain(slots..4).chain([7]).chain(first..after.len()).collect::<VecDeque<_>>());
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_partial_wave_stays_available_to_faster_lanes() {
        let dir = tmpdir("batch-skew");
        for n in [20, 21] {
            let total = n * MIN_PART_BYTES;
            let file = File::create(dir.join("f")).unwrap();
            let mut layout = plan_split(total, n as u32);
            for (i, s) in layout[..10].iter_mut().enumerate() {
                if i != 3 { s.pos = s.end + 1; }
            }
            let run = PartsShared::new(file, layout.clone(), total, ETAG.into(), 0, Arc::default());
            let mut queue: VecDeque<_> = (14..n as usize).chain([3, 13]).collect();
            let before = queue.clone();
            // Keep index 14 to balance 3 and 13. Five untouched ranges
            // cannot fill two waves of three, but six can.
            let first = run.batch_after_probe(&mut queue, 13, 3, Duration::from_secs(1), Duration::from_secs(4));
            if n == 20 {
                assert_eq!(first, None);
                assert_eq!(queue, before);
                assert_eq!(run.snapshot(), layout);
            } else {
                assert_eq!(first, Some(15));
                assert_eq!(queue, VecDeque::from([14, 3, 13, 15, 16, 17]));
                assert!(valid_layout(&run.snapshot(), total));
            }
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_single_slot_keeps_queued_ranges_when_capacity_can_return_before_completion() {
        let dir = tmpdir("batch-return");
        let total = 24 * MIN_PART_BYTES;
        let file = File::create(dir.join("f")).unwrap();
        let mut layout = plan_split(total, 24);
        layout[0].pos = layout[0].end + 1;
        for s in &mut layout[4..6] {
            s.pos = s.end + 1;
        }
        let run = PartsShared::new(file, layout.clone(), total, ETAG.into(), 0, Arc::default());
        let mut queue: VecDeque<_> = (8..24).chain([1, 2, 3, 7]).collect();
        let before = queue.clone();
        let elapsed = Duration::from_secs(1);
        assert_eq!(run.batch_after_probe(&mut queue, 7, 1, elapsed, Duration::from_millis(2500)), None);
        assert_eq!(queue, before);
        assert_eq!(run.snapshot(), layout);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn batching_the_untouched_suffix_preserves_the_opening_ranges_and_their_claims() {
        let dir = tmpdir("batch-waiting");
        let total = 24 * MIN_PART_BYTES + 17;
        for slots in 1..=3 {
            let file = File::create(dir.join("f")).unwrap();
            let mut original = plan_split(total, 24);
            original[0].pos = original[0].end + 1;
            let run = PartsShared::new(file, original.clone(), total, ETAG.into(), 0, Arc::default());
            if slots > 1 {
                assert_eq!(run.claim(1, original[1].start, 4096), 4096);
            }
            let claims = run.claims.lock().clone();
            let refused = (slots..4).rev();
            let mut queue = (4..24).chain(refused.clone()).collect();
            assert!(run.batch_waiting(&mut queue, slots));
            let layout = run.snapshot();
            assert_eq!(&layout[..4], &original[..4]);
            assert_eq!(*run.claims.lock(), claims);
            assert_eq!(layout.len(), 4 + 2 * slots);
            assert_eq!(queue, refused.chain(4..layout.len()).collect::<VecDeque<_>>());
            assert!(layout[4..].iter().all(|s| s.pos == s.start));
            assert_eq!(held_of(&layout), held_of(&original));
            assert!(valid_layout(&layout, total));
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn batching_skips_active_claimed_written_or_reordered_suffixes_without_changing_the_queue() {
        let dir = tmpdir("batch-guards");
        let total = 10 * MIN_PART_BYTES;
        for case in ["active", "claimed", "written", "reordered", "tail", "zero", "no reduction"] {
            let file = File::create(dir.join("f")).unwrap();
            let run = PartsShared::new(file, plan_split(total, 10), total, ETAG.into(), 0, Arc::default());
            let mut queue: VecDeque<_> = (4..10).chain([3, 2]).collect();
            let mut slots = 2;
            match case {
                "active" => assert_eq!(queue.remove(5), Some(9)), // This in-flight range would lose its index.
                "claimed" => assert_eq!(run.claim(9, 9 * MIN_PART_BYTES, 4096), 4096),
                "written" => run.segs.lock()[9].pos += 1,
                "reordered" => queue.swap(0, 1),
                "tail" => run.tail_taken.store(true, Ordering::Release),
                "zero" => slots = 0,
                "no reduction" => slots = 3,
                _ => unreachable!(),
            }
            let before = (run.snapshot(), queue.clone(), run.claims.lock().clone());
            assert!(!run.batch_waiting(&mut queue, slots), "{case}");
            assert_eq!((run.snapshot(), queue, run.claims.lock().clone()), before, "{case}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn delayed_two_slot_server_receives_batched_ranges_after_the_first_completion() {
        let dir = tmpdir("batch-delayed");
        let data = Arc::new(sample(12 * 1024 * 1024 + 17));
        let (port, stats) = serve(data.clone(), Mode::DelayedLimit).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":0}"#).unwrap();
        let run = split_run(&d).await;
        wait_for(&d, "finished").await;
        let layout = run.snapshot();
        assert_eq!(layout.len(), 8);
        assert!(valid_layout(&layout, data.len() as u64));
        assert_eq!(stats.refused.load(Ordering::SeqCst), 2);
        assert_eq!(stats.wifi_max.load(Ordering::SeqCst), 2);
        let ranges = closed_ranges(&stats);
        assert_eq!(ranges.len(), layout.len() + 2);
        for s in &layout[4..] {
            assert!(ranges.contains(&(s.start, s.end)));
        }
        assert_written_once(&run);
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn compact_opening_respects_refusals_without_rewriting_served_ranges() {
        let data = Arc::new(sample(24 * 1024 * 1024));
        for slots in [2, 4] {
            let dir = tmpdir(&format!("compact-refusal-{slots}"));
            let (port, stats) = serve(data.clone(), Mode::LimitFor(slots, 60)).await;
            let d = manager(&dir);
            d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":0}"#).unwrap();
            let run = split_run(&d).await;
            wait_for(&d, "finished").await;
            assert!(run.compact);
            let parts = run.snapshot().len();
            // A busy test host can delay even a local response past the batching threshold.
            if slots == 2 && run.slow_open.load(Ordering::Relaxed) {
                assert!(matches!(parts, 8 | 24));
            } else {
                assert_eq!(parts, 24);
            }
            assert!(stats.wifi_max.load(Ordering::SeqCst) <= slots);
            let refused = stats.refused.load(Ordering::SeqCst);
            let burst = if slots == 2 { 2 } else { 4 };
            assert!((1..=burst).contains(&refused), "server allowed {slots}, refused {refused}");
            assert_eq!(closed_ranges(&stats).len(), parts + refused);
            assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
            assert_written_once(&run);
            let _ = std::fs::remove_dir_all(&dir);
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
        assert_eq!(slots.trial.map(|(count, _)| count), Some(8));
        slots.sample(&mut room, at(750), 28 * mib, true);
        assert_eq!((room.now, room.most), (16, 16));
        assert!(slots.trial.is_none());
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
    async fn smaller_files_split_without_starting_boost() {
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
            assert_eq!(closed_ranges(&stats).len(), 6);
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
        assert_eq!(split_count(&f), Some(4));
        f.size = Some(MIN_BOOST_BYTES - 1);
        assert_eq!(split_count(&f), Some(7));
        f.size = Some(MIN_BOOST_BYTES);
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
        for (slots, requested) in [(2usize, 0), (16, 0), (8, 4), (8, 8)] {
            let mib = if slots == 16 { 64 } else { 32 };
            let data = Arc::new(sample(mib * 1024 * 1024 + 5));
            let dir = tmpdir(&format!("auto-{slots}-{requested}"));
            let (port, stats) = serve(data.clone(), Mode::LimitFor(slots, 60)).await;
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
            } else {
                assert_eq!(peak, 16);
                assert_eq!(refused, 0);
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn automatic_connections_resume_only_missing_ranges() {
        let dir = tmpdir("auto-resume");
        let data = Arc::new(sample(16 * 1024 * 1024 + 5));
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

    #[test]
    fn four_mib_is_the_threshold() {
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
    fn a_segment_held_to_a_date_in_any_zone_form_goes_on_beside_a_weak_etag() {
        let d = "Mon, 01 Jan 2024 00:00:00 -0000";
        let h = Headers {
            content_range: Some("bytes 100-199/1000".into()),
            content_type: Some("application/octet-stream".into()),
            etag: Some("W/\"weak\"".into()),
            last_modified: Some(d.into()),
            ..Headers::default()
        };
        assert_eq!(judge_part(206, &h, 100, 199, 1000, d), PartReply::Body);
        let other = Headers { last_modified: Some("Tue, 02 Jan 2024 00:00:00 -0000".into()), ..h.clone() };
        assert_eq!(judge_part(206, &other, 100, 199, 1000, d), PartReply::Fallback);
    }

    #[test]
    fn a_segment_needs_a_206_for_exactly_its_range() {
        let v = "\"v\"";
        let good = part_headers("bytes 100-199/1000", Some(v));
        assert_eq!(judge_part(206, &good, 100, 199, 1000, v), PartReply::Body);
        // A response without a validator header cannot be compared and is let through (as for a single GET).
        assert_eq!(judge_part(206, &part_headers("bytes 100-199/1000", None), 100, 199, 1000, v), PartReply::Body);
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
        for s in [408u16, 500, 502, 504] {
            assert!(matches!(judge_part(s, &h, 0, 9, 10, "v"), PartReply::Retry { .. }), "{s}");
        }
    }

    #[test]
    fn one_surviving_slot_gets_only_one_more_short_timed_retry() {
        let mut room = Room::new(4);
        room.hinted_opening = true;
        let hint = Some(Duration::from_secs(1));
        let mut now = Instant::now();
        for (attempt, seconds) in [1, 2, 8, 16].into_iter().enumerate() {
            assert!(!room.refused(1, now, hint, now));
            assert_eq!(room.refusals, attempt as u32 + 1);
            assert_eq!(room.hinted_opening, attempt < 2);
            let deadline = room.recovery_wake(now).unwrap();
            let base = Duration::from_secs(seconds);
            assert!((base..=base + base / 4).contains(&(deadline - now)), "attempt {attempt}");
            assert!(!room.one_more(1, true, deadline - Duration::from_millis(1)));
            assert!(!room.one_more(1, false, deadline));
            assert_eq!(room.recovery_wake(deadline), None, "no immediate rearm without progress");
            assert!(room.one_more(1, true, deadline));
            now = deadline;
        }
    }

    #[test]
    fn a_single_slot_retry_requires_a_fresh_positive_hint_and_respects_its_floor() {
        let now = Instant::now();
        let long = Duration::from_secs(60);
        for (fresh, hint) in [(false, Some(Duration::from_secs(1))), (true, None), (true, Some(Duration::ZERO)), (true, Some(long))] {
            let mut room = Room::new(4);
            room.hinted_opening = true;
            room.refused(1, now, Some(Duration::from_secs(1)), now);
            let opened = room.recovery_wake(now).unwrap();
            assert!(room.one_more(1, true, opened));
            let asked = if fresh { opened } else { now };
            assert!(!room.refused(1, asked, hint, opened));
            let deadline = room.recovery_wake(opened).unwrap();
            if hint == Some(long) {
                assert_eq!(deadline, opened + long);
            } else {
                assert!(!room.hinted_opening);
                assert!(deadline >= opened + ROOM_WAIT * 2);
            }
        }
    }

    #[test]
    fn recovery_wakes_only_for_a_future_trial_with_room_to_grow() {
        let now = Instant::now();
        let mut room = Room::new(2);
        assert_eq!(room.recovery_wake(now), None);
        room.refused(1, now, Some(Duration::from_secs(10)), now);
        let deadline = now + Duration::from_secs(10);
        assert_eq!(room.recovery_wake(now), Some(deadline));
        assert_eq!(room.recovery_wake(deadline), None);
        assert!(room.one_more(1, true, deadline));
        assert_eq!(room.recovery_wake(deadline), None, "already at the ceiling");
    }

    #[test]
    fn only_the_opening_burst_gets_a_shorter_wait_for_timed_refusals() {
        let mut room = Room::new(4);
        room.hinted_opening = true;
        let hint = Some(Duration::from_secs(1));
        let mut now = Instant::now();
        for (attempt, seconds) in [1, 4, 8].into_iter().enumerate() {
            assert!(!room.refused(2, now, hint, now));
            if attempt == 0 {
                assert!(!room.refused(2, now, hint, now), "same burst");
            }
            assert_eq!(room.refusals, attempt as u32 + 1);
            assert_eq!(room.hinted_opening, attempt == 0);
            let deadline = room.next_try.unwrap();
            let base = Duration::from_secs(seconds);
            assert!((base..=base + base / 4).contains(&(deadline - now)), "attempt {attempt}");
            assert!(!room.one_more(2, true, deadline - Duration::from_millis(1)));
            assert!(room.one_more(2, true, deadline));
            now = deadline;
        }
    }

    #[test]
    fn a_new_refusal_at_the_deadline_ends_the_burst_even_without_a_probe() {
        let now = Instant::now();
        let mut room = Room::new(4);
        room.hinted_opening = true;
        let hint = Some(Duration::from_secs(1));
        assert!(!room.refused(3, now, hint, now));
        let deadline = room.next_try.unwrap();
        assert!(!room.one_more(3, false, deadline));
        assert!(!room.refused(2, now, hint, deadline));
        assert!(!room.hinted_opening);
        assert_eq!(room.refusals, 2);
        assert!(room.next_try.unwrap() >= deadline + ROOM_WAIT * 2);
    }

    #[test]
    fn missing_or_zero_hints_restore_the_full_wait_in_either_order() {
        let now = Instant::now();
        let short = Some(Duration::from_secs(1));
        for absent in [None, Some(Duration::ZERO)] {
            for burst in [[short, absent, short], [absent, short, short]] {
                let mut room = Room::new(4);
                room.hinted_opening = true;
                for (running, hint) in (1..=3).rev().zip(burst) {
                    assert!(!room.refused(running, now, hint, now));
                }
                assert!(!room.hinted_opening);
                assert_eq!(room.refusals, 1);
                assert!(room.next_try.unwrap() >= now + ROOM_WAIT);
            }
        }
    }

    #[test]
    fn manual_and_whole_download_refusals_keep_their_original_waits() {
        let now = Instant::now();
        let hint = Some(Duration::from_secs(1));
        let mut manual = Room::new(4);
        assert!(!manual.refused(2, now, hint, now));
        assert!(!manual.hinted_opening);
        assert!(manual.next_try.unwrap() >= now + ROOM_WAIT);

        let mut compact = Room::new(4);
        compact.hinted_opening = true;
        assert!(!compact.refused(1, now, hint, now));
        assert!(compact.refused(0, now, hint, now));
        assert!(!compact.hinted_opening);
        assert!(compact.resting(now));
        assert!(compact.next_try.unwrap() >= now + ROOM_WAIT_ALL);
        compact.served(now + ROOM_WAIT_ALL);
        assert!(!compact.hinted_opening);
    }

    #[test]
    fn a_fast_completion_cannot_lengthen_a_short_recovery_step() {
        let now = Instant::now();
        let mut room = Room::new(4);
        room.hinted_opening = true;
        let opened = now + Duration::from_secs(10);
        assert!(!room.refused(1, now, Some(opened - now), now));
        assert!(!room.refused(1, now, Some(Duration::from_secs(1)), now));
        assert_eq!(room.next_try, Some(opened), "keep the longest hint");
        assert!(room.one_more(1, true, opened));
        let deadline = opened + REPORT_EVERY / 2;
        assert_eq!(room.next_try, Some(deadline));
        room.completed(opened, opened + Duration::from_millis(20));
        assert_eq!(room.next_try, Some(deadline));
        assert!(room.one_more(2, true, deadline));
    }

    #[test]
    fn timed_recovery_accelerates_only_after_a_moving_trial_and_stops_at_refusal() {
        let now = Instant::now();
        let mut room = Room::new(8);
        room.hinted_opening = true;
        room.refused(2, now, Some(Duration::from_secs(10)), now);
        let first = now + Duration::from_secs(10);
        assert!(room.one_more(2, true, first));
        let second = first + REPORT_EVERY / 2;
        assert!(!room.one_more(3, true, first + REPORT_EVERY / 4));
        assert!(!room.one_more(3, false, second));
        assert!(room.one_more(3, true, second));
        let third = second + REPORT_EVERY / 4;
        assert!(!room.one_more(4, true, third - Duration::from_millis(1)));
        assert!(!room.one_more(4, false, third));
        assert!(room.one_more(4, true, third));
        room.refused(4, third, Some(Duration::from_secs(60)), third);
        assert!(!room.hinted_opening);
        assert!(!room.one_more(4, true, third + Duration::from_secs(59)));
        assert!(room.one_more(4, true, third + Duration::from_secs(60)));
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
        /// 50 ms between 64 KiB pieces, so a download can be paused while it runs.
        Slow,
        /// Like Slow, but at most this many bodies of closed ranges at once; the rest get 429 + `Retry-After: 1`
        /// (proof.ovh.net allows 4 per address).
        Limit(usize),
        /// Like Limit, with 64 KiB per 15 ms and this many seconds as `Retry-After`.
        LimitFor(usize, u64),
        /// Two slots and a 60-second retry hint, with delayed headers on accepted ranges.
        DelayedLimit,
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
        /// When the first part was asked for.
        first_part: Mutex<Option<Instant>>,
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
        let delayed_headers = mode == Mode::DelayedLimit;
        let mode = if delayed_headers { Mode::LimitFor(2, 60) } else { mode };
        let busy = match mode {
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
            Mode::BusyAfterFirst(secs) if part => {
                let mut first = st.first_part.lock();
                let busy = first.is_some_and(|t| t.elapsed() < Duration::from_secs(2));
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
            Mode::Limit(_) | Mode::LimitFor(..) | Mode::LimitAtFirst(..) if part && busy.is_some() => {
                let n = busy.unwrap_or(0);
                if st.admitted.fetch_add(1, Ordering::SeqCst) >= n {
                    st.admitted.fetch_sub(1, Ordering::SeqCst);
                    true
                } else {
                    _admitted = Some(Admitted(st.clone()));
                    false
                }
            }
            Mode::RefuseFirst(n) if part => st.refused.load(Ordering::SeqCst) < n,
            _ => false,
        };
        if too_many {
            st.refused.fetch_add(1, Ordering::SeqCst);
            let secs = if let Mode::LimitFor(_, secs) = mode { secs } else { 1 };
            let head = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: {secs}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            sock.write_all(head.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if delayed_headers && part {
            tokio::time::sleep(Duration::from_millis(180)).await;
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
        let slow = matches!(mode, Mode::Slow | Mode::Limit(_) | Mode::LimitAtFirst(..) | Mode::RefuseFirst(_) | Mode::RefuseMobile);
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
            if matches!(mode, Mode::LastBusy(_)) && part && start == 0 {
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
            let stop = d.segment_loop("dl_a", &client, &writable, 0, None, "127.0.0.1", false).await;
            assert!(matches!(stop, SegEnd::Done));
            assert_eq!(closed_ranges(&stats), vec![(0, total - 1), (64 * 1024, total - 1)]);
            assert_eq!(writable.snapshot()[0].pos, total);
            assert!(!writable.early_reconnect_used.load(Ordering::Relaxed));
            assert_eq!(std::fs::read(part_path(&dir, "a.bin")).unwrap(), data.as_slice());

            let unwritable = Arc::new(PartsShared::new(full.try_clone().unwrap(), segs, total, ETAG.into(), 0, Arc::default()));
            let stop = d.segment_loop("dl_a", &client, &unwritable, 0, None, "127.0.0.1", true).await;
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

            let first = d.segment_loop("dl_a", &client, &shared, 0, None, "127.0.0.1", false).await;
            assert!(matches!(first, SegEnd::Done));
            assert!(shared.early_reconnect_used.load(Ordering::Relaxed));

            let second = d.segment_loop("dl_a", &client, &shared, 1, None, "127.0.0.1", false).await;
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
            assert!(alone.first().is_some_and(|(r, _)| one_byte(r)), "{status}: {alone:?}");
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
        // The fixture counts a refusal before sending its headers. The
        // engine can still be processing the first wave at that instant.
        // Observe the engine after recovery starts and check every accepted
        // body independently at the origin, including between UI samples.
        let mut most_after = 0u64;
        loop {
            let recovering = stats.wifi_max.load(Ordering::SeqCst) > 0;
            let snap = d.snapshots();
            let cur = snap.first().cloned().unwrap_or(Value::Null);
            if cur["state"] == "finished" {
                break;
            }
            assert!(cur["state"] != "error", "download failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            if recovering {
                most_after = most_after.max(cur["segments_active"].as_u64().unwrap_or(0));
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 4);
        assert!(t0.elapsed() >= Duration::from_millis(950), "did not wait Retry-After: {:?}", t0.elapsed());
        assert_eq!(stats.wifi_max.load(Ordering::SeqCst), 1, "overlapping responses after a full refusal");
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
        for _ in 0..5 {
            assert!(d.checkpoint_changes("dl_a", &shared, &shared.snapshot(), &mut side, &path).is_none());
        }
        *shared.segs.lock() = vec![Segment { start: 0, end: 799, pos: 600 }, Segment { start: 800, end: 999, pos: 800 }];
        assert!(d.checkpoint_changes("dl_a", &shared, &shared.snapshot(), &mut side, &path).is_some());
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
    fn a_compact_handoff_can_land_exactly_after_an_inflight_block() {
        let dir = tmpdir("compact-tail-block");
        let file = File::create(dir.join("f")).unwrap();
        let total = 16 * MIN_PART_BYTES;
        let mut run = PartsShared::new(file, plan_split(total, 16), total, ETAG.into(), 0, Arc::default());
        run.write_block = WRITE_BUF_BYTES / 2;
        let block = run.write_block as u64;
        let end = MIN_PART_BYTES - 1;
        // A second block is on its way to disk while the helper receives its headers.
        run.segs.lock()[0].pos = block;
        assert_eq!(run.claim(0, block, run.write_block), run.write_block);
        assert_eq!(run.take_tail(0, block + TAIL_KEEP_BYTES, end), None);
        assert_eq!(run.take_tail(0, block * 2, end), Some(16));
        assert_eq!(run.claim(0, block * 2, run.write_block), 0);
        assert_eq!(run.claim(16, block * 2, run.write_block), run.write_block);
        assert!(valid_layout(&run.snapshot(), total));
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
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_written_once(&run);
        // The third part is done at once and the second about 5 s in, when the first still has seconds to go.
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1, "tails asked for: {:?}", closed_ranges(&stats));
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A part is needed, unlike a tail. The server refused it beside two others and named ten minutes: that is about one
    /// more connection, so the part goes to the first connection that is free.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_part_starts_on_the_first_free_connection() {
        let dir = tmpdir("part-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LastBusy(600)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1);
        assert!(!stats.ranges.lock().iter().any(|r| r.ends_with('-')), "fell back to one connection");
        assert!(d.inner.lock().records.values().all(|r| !r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Eight parts, and a server that allows one connection and tells every other one to come back in ten minutes. The
    /// next part starts as soon as the one connection is free, and no other one is tried before the ten minutes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_allowed_connection_goes_from_part_to_part_without_a_wait() {
        let dir = tmpdir("one-allowed");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::LimitFor(1, 600)).await;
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
        let next = stats.windows.lock().iter().map(|w| w.2).filter(|t| *t > last).min().expect("it was served later");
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

    /// One part is told to come back in ten minutes, and another one's answer ends the split. The one connection that
    /// goes on from there is the only one, so it does not wait for a refusal that was about one more.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_connection_takes_over_without_waiting_for_a_refused_part() {
        let dir = tmpdir("fallback-busy");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::OneBusyOneWhole(600)).await;
        let d = manager(&dir);
        d.add(&format!("http://127.0.0.1:{port}/big.bin"), r#"{"segments":3}"#).unwrap();
        wait_for(&d, "finished").await;
        assert_eq!(std::fs::read(dir.join("big.bin")).unwrap(), *data);
        assert!(stats.refused.load(Ordering::SeqCst) >= 1, "no part was refused");
        assert!(d.inner.lock().records.values().all(|r| r.split_off));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Only one connection is allowed, and the first refusal says ten minutes. The connection that is served goes silent
    /// and the stall rule ends it. The next request is refused for one second: the ten minutes were about a second
    /// connection beside the one that was served, so the download waits the one second.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_older_refusal_says_nothing_once_a_served_connection_has_stalled() {
        let dir = tmpdir("stall-refused");
        let data = Arc::new(sample(BIG));
        let (port, stats) = serve(data.clone(), Mode::SilentFirst(600)).await;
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
