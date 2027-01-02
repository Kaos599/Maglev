//! HLS and DASH downloads on top of the link downloader.
//!
//! A child of `driver`, so it can use the manager's private state. The pure parts (parsers, plan, names, resume
//! math) are in `http_dl::stream`; this file holds what needs the list, the files and the machine:
//!
//! - `do_probe_stream`: reads the playlist, picks the name, sets the size estimate (`estBytes`).
//! - `transfer_stream`: takes the probe plan or resolves again, then fetches the segments of each track: as many at once as the
//!   setting says, written strictly in order, each through the download client (headers, proxy, LAN rules). A segment
//!   that has arrived waits in memory for the ones before it and gives its request to the next segment. A server that
//!   takes fewer requests than the setting gets as many as it takes, each free one at once for the next segment; it is
//!   only left alone for its `Retry-After` when it refuses the stream itself (`Room`, shared with `segments.rs`).
//!   Retries, stall rule, speed limits, free-space checks and governance behave as for any link download.
//! - `finish_mux`: Kotlin joined the video and audio parts (or failed).
//! - `refresh_stream_url`: a new playlist link for a download that needs one.
//! - `probe_stream`: the add sheet's probe.
//!
//! Keys and links are never logged. AES keys live in the `keys` map of one transfer only.

use std::collections::VecDeque;
use std::future::Future;
use std::pin::Pin;
use std::task::Poll;

use tokio::task::JoinError;

use super::segments::Room;
use super::*;
use crate::boost;
use crate::error::MediaReason;
use crate::http_dl::redirect::SendError;
use crate::http_dl::rules::STALL_WINDOW;
use crate::http_dl::sidecar::{StreamSide, TrackSide};
use crate::http_dl::stream::fetch::{self, FetchFail, ReqCtx};
use crate::http_dl::stream::{
    self, plan, ResolveFail, Resolved, StreamProbe, TrackPlan, MAX_SEGMENT_BYTES,
};

mod continuity;
mod recovery;

const TS_PACKET_LEN: usize = 188;
const TS_SYNC_BYTE: u8 = 0x47;
const TS_SYNC_SCAN_LIMIT: usize = 4096;

/// Drops disguised image/header bytes prepended before the first 188-byte MPEG-TS sync sequence.
pub(super) fn strip_ts_prefix(data: &[u8]) -> &[u8] {
    if data.len() <= TS_PACKET_LEN * 2 + 1 {
        return data;
    }
    // The sync byte is a plain 'G', which a GIF header starts with too. Only one at every packet shows a clean segment.
    // Behind a header as long as whole packets the byte is there as well, so its signature counts too.
    let first = data[0] == TS_SYNC_BYTE && !data.starts_with(b"GIF87a") && !data.starts_with(b"GIF89a");
    if first && data[TS_PACKET_LEN] == TS_SYNC_BYTE && data[TS_PACKET_LEN * 2] == TS_SYNC_BYTE {
        return data;
    }
    let max_i = (data.len() - (TS_PACKET_LEN * 2 + 1)).min(TS_SYNC_SCAN_LIMIT);
    for i in 1..=max_i {
        // Whole packets behind a first sync byte, the bytes before belong to the stream: a packet there is damaged.
        if first && i % TS_PACKET_LEN == 0 {
            continue;
        }
        // Require whole-packet alignment so packed-audio streams (AAC/MP3) with accidental 0x47 bytes stay intact.
        if data[i] == TS_SYNC_BYTE
            && data[i + TS_PACKET_LEN] == TS_SYNC_BYTE
            && data[i + TS_PACKET_LEN * 2] == TS_SYNC_BYTE
            && (data.len() - i) % TS_PACKET_LEN == 0
        {
            return &data[i..];
        }
    }
    data
}

pub(super) fn stream_dl_error(e: StreamError) -> DlError {
    match e {
        StreamError::Protected => DlError::StreamProtected,
        StreamError::Live => DlError::StreamLive,
        StreamError::Empty | StreamError::Nested | StreamError::ChangedInit | StreamError::Unsupported => DlError::StreamUnsupported,
    }
}

/// Preserve the specific failure before converting it to a shared download error.
fn media_reason(failure: &ResolveFail) -> MediaReason {
    match failure {
        ResolveFail::Stream(error) => match error {
            StreamError::Empty => MediaReason::Empty,
            StreamError::Nested => MediaReason::Nested,
            StreamError::ChangedInit => MediaReason::ChangedInit,
            StreamError::Live => MediaReason::Live,
            StreamError::Protected => MediaReason::Protected,
            StreamError::Unsupported => MediaReason::Unsupported,
        },
        ResolveFail::Fetch(error) => match error {
            FetchFail::Page => MediaReason::Page,
            FetchFail::Status(..) => MediaReason::Http,
            FetchFail::TooBig => MediaReason::TooLarge,
            FetchFail::RangeIgnored | FetchFail::RangeChanged => MediaReason::Unsupported,
            FetchFail::Send(_) | FetchFail::Body(_) | FetchFail::Short | FetchFail::Empty | FetchFail::Sink(_) => MediaReason::Network,
        },
    }
}

/// Turns a failed playlist or segment request into what the probe code understands.
fn probe_fail_of(r: ResolveFail, typed_host: &str) -> ProbeFail {
    match r {
        ResolveFail::Stream(e) => ProbeFail::Stream(e),
        ResolveFail::Fetch(f) => match f {
            FetchFail::Page => ProbeFail::Html,
            FetchFail::Status(401, _) => ProbeFail::Auth(401),
            FetchFail::Status(403, _) => ProbeFail::Refused(403),
            FetchFail::Status(s, ra) => ProbeFail::Status(s, ra),
            FetchFail::Send(e) => match refusal(&e, typed_host) {
                Some(Refusal::LanAddress) => ProbeFail::LanAddress,
                Some(Refusal::Redirect) => ProbeFail::LocalRedirect,
                None => ProbeFail::Net,
            },
            FetchFail::Body(_) | FetchFail::Short | FetchFail::Empty | FetchFail::Sink(_) => ProbeFail::Net,
            FetchFail::TooBig | FetchFail::RangeIgnored | FetchFail::RangeChanged => ProbeFail::Stream(StreamError::Unsupported),
        },
    }
}

/// One track's part file and how far it got.
struct TrackRun {
    /// Starts true even for resumed files. Only a successful sync clears it.
    needs_sync: bool,
    file: Arc<File>,
    /// Segments written (the init segment counts as the first).
    done: usize,
    /// Byte length of the part file after those segments.
    bytes: u64,
    /// Byte length of the last whole segment (saved so a later add of the same video can check it).
    last_len: u64,
}

/// Roll back exclusive creates if another track cannot open or the first
/// checkpoint is refused. A later occupant of the same name stays untouched.
#[derive(Default)]
struct FreshParts(Vec<(PathBuf, publication::Identity)>);

impl Drop for FreshParts {
    fn drop(&mut self) {
        for (path, id) in &self.0 {
            if path.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() == 0) {
                publication::retire_path(path, Some(*id));
            }
        }
    }
}

/// One sequence for the shared request window, memory reservations and retries.
/// Alternate pending segments until one track ends. Whole files stream directly
/// to disk and keep their own pass. The order stores only offsets and lengths.
struct TrackOrder {
    first: usize,
    start: [usize; 2],
    left: [usize; 2],
}

impl TrackOrder {
    /// A successful response clears the shared server backoff. Never let a video
    /// server do that for a different audio server, even partway through a playlist.
    fn can_pair(tracks: &[TrackPlan], runs: &[TrackRun]) -> bool {
        if tracks.len() != 2 || tracks.iter().zip(runs).any(|(t, r)| r.done >= t.items.len()) {
            return false;
        }
        let Ok(first) = reqwest::Url::parse(&tracks[0].items[runs[0].done].url) else { return false };
        if !matches!(first.scheme(), "http" | "https") { return false; }
        let origin = first.origin();
        // The common case is already canonical. The slash includes the full authority.
        let prefix = format!("{}/", origin.ascii_serialization());
        tracks.iter().zip(runs).all(|(track, run)| track.items[run.done..].iter().all(|s| {
            !s.whole_file && (s.url.starts_with(&prefix)
                || reqwest::Url::parse(&s.url).is_ok_and(|url| url.origin() == origin))
        }))
    }

    fn new(first: usize, tracks: &[TrackPlan], runs: &[TrackRun]) -> Self {
        let pair = first == 0 && Self::can_pair(tracks, runs);
        let mut order = Self { first, start: [0; 2], left: [0; 2] };
        for lane in 0..=usize::from(pair) {
            let i = first + lane;
            order.start[lane] = runs[i].done;
            order.left[lane] = tracks[i].items.len().saturating_sub(runs[i].done);
        }
        order
    }

    fn len(&self) -> usize {
        self.left[0] + self.left[1]
    }

    fn position(&self, seq: usize) -> (usize, usize) {
        let pairs = self.left[0].min(self.left[1]);
        let (lane, offset) = if seq < pairs * 2 {
            (seq % 2, seq / 2)
        } else {
            (usize::from(self.left[1] > self.left[0]), seq - pairs)
        };
        (self.first + lane, self.start[lane] + offset)
    }

    fn written(&self, runs: &[TrackRun]) -> usize {
        let mut count = runs[self.first].done - self.start[0];
        if self.left[1] > 0 {
            count += runs[self.first + 1].done - self.start[1];
        }
        count
    }
}

enum TrackEnd {
    Done,
    Stopped,
    /// The connection broke or a segment came up short.
    Broken,
    Stalled,
    Status(u16, Option<Duration>),
    Send(SendError),
    /// The machine event to feed; the transfer ends.
    Fatal(Event),
}

fn end_of_fail(f: FetchFail) -> TrackEnd {
    match f {
        FetchFail::Page => TrackEnd::Fatal(Event::StreamRefused(DlError::NotAFile)),
        FetchFail::Status(s, ra) => TrackEnd::Status(s, ra),
        FetchFail::Send(e) => TrackEnd::Send(e),
        FetchFail::Body(_) | FetchFail::Short | FetchFail::Empty | FetchFail::Sink(_) => TrackEnd::Broken,
        FetchFail::RangeChanged => TrackEnd::Fatal(Event::ValidatorChanged),
        FetchFail::TooBig | FetchFail::RangeIgnored => TrackEnd::Fatal(Event::StreamRefused(DlError::StreamUnsupported)),
    }
}

type Fetched = Result<Vec<u8>, FetchFail>;

/// One segment being fetched. The window holds them in file order, the first being the next to write.
struct Flight {
    /// The segment's number in its track.
    seq: usize,
    /// The open request. `None` while the segment waits for a Wi-Fi slot (again), or once its fetch was collected into
    /// `result`.
    handle: Option<JoinHandle<Fetched>>,
    /// What the request is expected to weigh (decides how many open at once).
    weight: u64,
    /// Fetched (or being fetched) over mobile data.
    mobile: bool,
    /// A fetch that ended and waits for its turn to be written.
    result: Option<Result<Fetched, JoinError>>,
    /// The request slot whose client the request went out on.
    lane: usize,
    /// When its last request was sent.
    asked: Instant,
    /// How often it was put back in line after a failure that often passes (`Window::retry_failed`).
    tries: u32,
    /// How many of those in a row said that there is nothing there, for a segment the track may do without.
    gone: u32,
    /// It is not asked for again before this.
    after: Option<Instant>,
}

/// How often a segment that failed is asked for again beside the others, after about 1, 2 and 4 seconds. One that still
/// fails then ends the run of the track when it is its turn, and the whole transfer waits or stops for it.
const SEGMENT_RETRIES: u32 = 3;

/// How many such tries the segments that have not arrived may have had in all. A server that lost the whole stream fails
/// every segment, and the track must end soon then, not after a few tries for each of them.
const RETRIES_AT_ONCE: u32 = 2 * SEGMENT_RETRIES;

/// A server that brought bytes this short a time ago still takes the link.
const SERVED_LATELY: Duration = Duration::from_secs(10);

/// Whether the same request may well be answered a moment later: a broken connection, a server error, or a segment that
/// one node of a CDN doesn't have yet, or for which it sent nothing or a page. `plan_expired`: a missing segment then
/// means that the playlist has to be read again, and waiting first helps nobody. A server that names a wait of its own
/// (`Retry-After`) is left alone by the whole transfer.
fn may_pass(f: &FetchFail, plan_expired: bool) -> bool {
    match f {
        FetchFail::Status(404 | 410, None) => !plan_expired,
        FetchFail::Status(408 | 500 | 502 | 504, None) | FetchFail::Body(_) | FetchFail::Short | FetchFail::Empty | FetchFail::Page => true,
        FetchFail::Send(e) => refusal(e, "").is_none(),
        _ => false,
    }
}

impl Flight {
    /// The bytes that wait in memory, when the segment has arrived.
    fn arrived(&self) -> Option<u64> {
        match &self.result {
            Some(Ok(Ok(b))) => Some(b.len() as u64),
            _ => None,
        }
    }

    /// The status and the `Retry-After` when the server refused it over Wi-Fi for now (429, 503).
    fn refusal(&self) -> Option<(u16, Option<Duration>)> {
        match &self.result {
            Some(Ok(Err(FetchFail::Status(s @ (429 | 503), ra)))) if !self.mobile => Some((*s, *ra)),
            _ => None,
        }
    }

    /// It waits for a Wi-Fi request.
    fn waits(&self) -> bool {
        !self.mobile && self.handle.is_none() && self.result.is_none()
    }

    /// It waits for a Wi-Fi request and may have one now.
    fn ready(&self, now: Instant) -> bool {
        self.waits() && self.after.is_none_or(|t| now >= t)
    }

    /// Ends its request and waits until it has ended. A body that was all there by then is kept, with its place in the
    /// `budget`, and so is a refusal, for `Window::settle`: the server said how long to wait. Anything else is asked for
    /// again later, over Wi-Fi, and only its bytes are given back.
    async fn stop(&mut self, budget: &stream::ByteBudget) {
        if let Some(h) = self.handle.take() {
            h.abort();
            self.result = Some(h.await);
        }
        if self.arrived().is_some() || self.refusal().is_some() {
            return;
        }
        self.result = None;
        self.mobile = false;
        budget.ask_again(self.seq);
    }
}

/// A lane of `n` that no open request of that network holds, so two requests never share one lane's connection (one
/// client keeps one HTTP/2 connection per host). There is one lane more than the chunk setting, for the segment next to
/// write, which always starts; should every lane still be busy, the request shares lane 0, as all did before lanes.
fn free_lane(window: &Window, mobile: bool, n: usize) -> usize {
    let busy = |l: usize| {
        window.0.iter().any(|f| f.mobile == mobile && f.lane == l && f.handle.as_ref().is_some_and(|h| !h.is_finished()))
    };
    (0..n).find(|l| !busy(*l)).unwrap_or(0)
}

/// One network's lane clients. Each lane has its own connection pool, reused when
/// the transfer moves to another track or waits to retry.
#[derive(Default)]
struct StreamLanes {
    base: Option<Client>,
    contexts: Vec<ReqCtx>,
    /// Set once the server sent a whole file for a part of it: then its segments come one by one from one answer.
    whole: Option<Arc<fetch::WholeFile>>,
}

impl StreamLanes {
    fn use_client(&mut self, client: Client) {
        if self.base.as_ref().is_none_or(|base| !base.shares_pool(&client)) {
            self.contexts.clear();
            self.base = Some(client);
            if let Some(whole) = &self.whole { whole.hang_up(); }
        }
    }

    fn context(&mut self, template: &ReqCtx, window: &Window, mobile: bool, limit: usize) -> (usize, &ReqCtx) {
        let i = free_lane(window, mobile, limit);
        while i >= self.contexts.len() {
            let base = self.base.as_ref().unwrap_or(&template.client);
            let mut ctx = template.clone();
            ctx.client = base.fresh().unwrap_or_else(|e| {
                warn!("stream lane client failed: {e}");
                base.clone()
            });
            self.contexts.push(ctx);
        }
        (i, &self.contexts[i])
    }
}

/// The segments being fetched. Dropping it cancels them.
struct Window(VecDeque<Flight>);

impl Drop for Window {
    fn drop(&mut self) {
        for f in self.0.iter() {
            if let Some(h) = &f.handle {
                h.abort();
            }
        }
    }
}

impl Window {
    /// Waits until a request ends and keeps every result there is. Cancelling it loses nothing. Tells `room` about each
    /// Wi-Fi request that brought bytes, also one that broke later: the server serves this stream.
    async fn arrival(&mut self, room: &mut Room, budget: &stream::ByteBudget) {
        std::future::poll_fn(|cx| {
            let mut any = false;
            for f in self.0.iter_mut() {
                if let Some(Poll::Ready(r)) = f.handle.as_mut().map(|h| Pin::new(h).poll(cx)) {
                    if !f.mobile && (matches!(r, Ok(Ok(_))) || budget.got(f.seq) > 0) {
                        let now = Instant::now();
                        if matches!(r, Ok(Ok(_))) {
                            room.completed(f.asked, now);
                        }
                        room.served(now);
                    }
                    f.handle = None;
                    f.result = Some(r);
                    any = true;
                }
            }
            if any { Poll::Ready(()) } else { Poll::Pending }
        })
        .await
    }

    /// Wi-Fi requests that are open, or ended with nobody having looked yet.
    fn open_wifi(&self) -> usize {
        self.0.iter().filter(|f| !f.mobile && f.handle.is_some()).count()
    }

    /// Ends the newest open Wi-Fi request that only waits for memory, and says whether there was one. Memory comes back
    /// when the segment next to write is written, so when that one needs a request, nothing else would end the wait.
    async fn free_idle(&mut self, budget: &stream::ByteBudget) -> bool {
        for f in self.0.iter_mut().rev() {
            if !f.mobile && f.handle.as_ref().is_some_and(|h| !h.is_finished()) && budget.waits(f.seq) {
                f.stop(budget).await;
                return true;
            }
        }
        false
    }

    /// Ends with one open Wi-Fi request less, for something the segment next to write needs now: one that only waits
    /// for memory, else the first to end by itself, else the newest after `AHEAD_DROP`.
    async fn make_way(&mut self, room: &mut Room, budget: &stream::ByteBudget) {
        let (since, open) = (Instant::now(), self.open_wifi());
        while !self.free_idle(budget).await {
            // A segment over mobile data that ends takes nothing off what the Wi-Fi server counts.
            if tokio::time::timeout(FRONT_WAITS_TICK, self.arrival(room, budget)).await.is_ok() && self.open_wifi() < open {
                return;
            }
            if since.elapsed() >= AHEAD_DROP {
                if let Some(f) = self.0.iter_mut().rev().find(|f| !f.mobile && f.handle.is_some()) {
                    f.stop(budget).await;
                }
                return;
            }
        }
    }

    /// The bytes that have come over Wi-Fi for the segments behind the first one.
    fn got_behind(&self, budget: &stream::ByteBudget) -> u64 {
        self.0.iter().skip(1).filter(|f| !f.mobile).map(|f| budget.got(f.seq)).sum()
    }

    /// Hands every refusal (429, 503) over Wi-Fi to `room`; its segment waits for a request again. `beside`: requests that
    /// were open next to it and are not in the window any more. The status when the server refused the stream itself, not
    /// one request more: nothing may ask it before `Room::rest_left` is over.
    fn settle(&mut self, room: &mut Room, budget: &stream::ByteBudget, beside: usize) -> Option<u16> {
        let running = self.open_wifi() + beside;
        let mut itself = None;
        for f in self.0.iter_mut() {
            let Some((status, retry_after)) = f.refusal() else { continue };
            f.result = None;
            budget.ask_again(f.seq);
            if room.refused(running, f.asked, retry_after, Instant::now()) {
                itself = Some(status);
            }
        }
        itself
    }

    /// Puts the segments whose Wi-Fi request failed in a way that often passes back in line, each after a wait of its own.
    /// The others go on meanwhile. One that has used up its tries, or finds `RETRIES_AT_ONCE` used up, keeps its failure
    /// (`failed`). `may_lack` says whether the answer may mean that there is no such segment. It is left out only after that
    /// many tries in a row said so, and those are counted for it alone.
    fn retry_failed(&mut self, budget: &stream::ByteBudget, plan_expired: bool, may_lack: impl Fn(&FetchFail, usize) -> bool, now: Instant) {
        let mut used = self.tries_used();
        for f in self.0.iter_mut().filter(|f| !f.mobile) {
            let Some(Ok(Err(e))) = &f.result else { continue };
            let lacking = may_lack(e, f.seq) && !(plan_expired && matches!(e, FetchFail::Status(..)));
            let tried = if lacking {
                if f.gone >= SEGMENT_RETRIES {
                    continue;
                }
                f.gone
            } else {
                if f.tries >= SEGMENT_RETRIES || used >= RETRIES_AT_ONCE || !may_pass(e, plan_expired) {
                    continue;
                }
                used += 1;
                f.tries
            };
            f.result = None;
            budget.ask_again(f.seq);
            f.after = Some(now + backoff_delay(tried, None, jitter()));
            f.tries += 1;
            f.gone = if lacking { f.gone + 1 } else { 0 };
        }
    }

    /// The tries that count for `RETRIES_AT_ONCE`.
    fn tries_used(&self) -> u32 {
        self.0.iter().filter(|f| f.arrived().is_none()).map(|f| f.tries.saturating_sub(f.gone)).sum()
    }

    /// A 403 for one segment from a server that serves the others, or did a moment ago (`wrote`), mostly means too many
    /// requests at once: there are fewer from now on, as after a 503, and the segment is asked for again. It has the same
    /// few tries as any other failure, so a link that has run out is still found out within seconds.
    fn ease_off(&mut self, room: &mut Room, budget: &stream::ByteBudget, wrote: Option<Instant>, now: Instant) {
        let serves = wrote.is_some_and(|t| now.saturating_duration_since(t) < SERVED_LATELY)
            || self.0.iter().any(|f| !f.mobile && (f.arrived().is_some() || (f.handle.is_some() && budget.got(f.seq) > 0)));
        let running = self.open_wifi();
        let mut used = self.tries_used();
        for f in self.0.iter_mut().filter(|f| serves && !f.mobile) {
            if !matches!(f.result, Some(Ok(Err(FetchFail::Status(403, None))))) || f.tries >= SEGMENT_RETRIES || used >= RETRIES_AT_ONCE {
                continue;
            }
            f.result = None;
            budget.ask_again(f.seq);
            f.after = Some(now + backoff_delay(f.tries, None, jitter()));
            f.tries += 1;
            f.gone = 0;
            used += 1;
            if running > 0 {
                room.refused(running, f.asked, None, now);
            }
        }
    }

    /// The first segment whose Wi-Fi fetch failed for good. The track ends there once it is that segment's turn.
    fn failed(&self) -> Option<usize> {
        self.0.iter().position(|f| !f.mobile && f.result.as_ref().is_some_and(|r| !matches!(r, Ok(Ok(_)))))
    }

    /// The track stopped before segment `next` was written: the open requests end, and every segment that has not
    /// arrived is asked for again by the next run. Those that have arrived stay, so one broken connection does not
    /// cost the bytes that waited behind it. A refusal among them was about a request beside the one the track stopped
    /// for: the next run asks for that one, and for no more than it before the server's `Retry-After` is over.
    async fn give_back(&mut self, next: usize, budget: &stream::ByteBudget, room: &mut Room) {
        // One that brought bytes and then went silent was served until now, whatever was refused beside it.
        if self.0.iter().any(|f| !f.mobile && f.handle.is_some() && budget.got(f.seq) > 0) {
            room.served(Instant::now());
        }
        for f in self.0.iter_mut() {
            f.stop(budget).await;
        }
        self.settle(room, budget, 1);
        if self.0.front().is_some_and(|f| f.seq > next) {
            budget.ask_again(next);
            // It has had its tries beside the others. From here on the waits and the tries of the whole transfer count.
            self.0.push_front(Flight { seq: next, handle: None, weight: stream::UNKNOWN_SEGMENT_BYTES, mobile: false, result: None, lane: 0, asked: Instant::now(), tries: SEGMENT_RETRIES, gone: 0, after: None });
        }
    }
}

/// The key of the segment next to write. Beside open segments this may be one request more than the server takes, so
/// after a refusal it is asked for again with one of them less, until it is the only one. One that is missing gets the same
/// few tries as a segment (`plan_expired` as in `may_pass`).
async fn fetch_key(
    ctx: &ReqCtx,
    uri: &str,
    window: &mut Window,
    room: &mut Room,
    budget: &stream::ByteBudget,
    plan_expired: bool,
) -> Result<[u8; 16], TrackEnd> {
    let mut tries = 0;
    loop {
        let asked = Instant::now();
        match fetch::fetch_vec(ctx, uri, None, 64).await {
            Ok(v) => {
                let unsupported = |_| TrackEnd::Fatal(Event::StreamRefused(DlError::StreamUnsupported));
                let key = <[u8; 16]>::try_from(v).map_err(unsupported)?;
                room.served(Instant::now());
                return Ok(key);
            }
            Err(FetchFail::Status(s @ (429 | 503), ra)) => {
                let open = window.open_wifi();
                if room.refused(open, asked, ra, Instant::now()) || open == 0 {
                    return Err(TrackEnd::Status(s, ra));
                }
                window.make_way(room, budget).await;
            }
            Err(FetchFail::Status(404 | 410, None)) if !plan_expired && tries < SEGMENT_RETRIES => {
                tokio::time::sleep(backoff_delay(tries, None, jitter())).await;
                tries += 1;
            }
            Err(f) => return Err(end_of_fail(f)),
        }
    }
}

/// How long the segments behind the next one to write may have held it up, when it got no byte for `quiet`. Not at all
/// when that one comes over mobile data: the requests over Wi-Fi don't use its link, and ending them helps nobody.
fn held_up(window: &Window, quiet: Duration) -> Duration {
    if window.0.front().is_some_and(|f| f.mobile) {
        Duration::ZERO
    } else {
        quiet
    }
}

/// What a failed mobile fetch means.
enum MobileMiss {
    /// An answer Wi-Fi would call a fallback (401, 403, 410, a range the server ignored, any status that is not a
    /// retry): mobile data is off for this download.
    Refused,
    /// 429 or 503: mobile data takes fewer at once.
    Busy(Option<Duration>),
    /// A broken connection, or 408/5xx: the segment goes back to Wi-Fi.
    Lost,
}

fn mobile_miss(r: &Result<Fetched, JoinError>) -> Option<MobileMiss> {
    match r {
        Ok(Ok(_)) => None,
        Ok(Err(FetchFail::Status(429 | 503, ra))) => Some(MobileMiss::Busy(*ra)),
        Ok(Err(FetchFail::Status(408 | 500 | 502 | 504, _))) => Some(MobileMiss::Lost),
        Ok(Err(FetchFail::Status(..) | FetchFail::Page | FetchFail::RangeIgnored)) => Some(MobileMiss::Refused),
        Ok(Err(_)) | Err(_) => Some(MobileMiss::Lost),
    }
}

/// Boost's side of one stream download: its own fetch slots on mobile data beside the Wi-Fi ones.
struct StreamBoost {
    /// The request context whose connections leave over mobile data.
    ctx: ReqCtx,
    /// Segments that may be fetched over mobile data at once: half the Wi-Fi count, 1 to 4, lowered by a 429 or 503.
    cap: usize,
    pause_until: Option<Instant>,
    /// Mobile data refused this download.
    off: bool,
    /// Kotlin keeps mobile data requested while this is held.
    want: Option<boost::Want>,
}

/// With no byte of the segment next to write for this long, no segment is fetched further ahead than there are chunks:
/// on a full link, or at a server that shares one speed between all requests, the ones behind it may be what holds it up.
const AHEAD_QUIET: Duration = Duration::from_secs(10);
/// With none for this long, the requests further ahead than that end too. The stall rule would end every request at 40 s;
/// this gives the segment next to write the link for a while before.
const AHEAD_DROP: Duration = Duration::from_secs(25);
/// How often the requests behind the segment next to write are looked at while it waits for the place of one of them.
const FRONT_WAITS_TICK: Duration = Duration::from_millis(500);

/// Nothing starts on mobile data this long after a mobile fetch broke.
const MOBILE_LOST_PAUSE: Duration = Duration::from_secs(5);
/// After a 429 or 503 on mobile data with no mobile fetch left running.
const MOBILE_BUSY_PAUSE: Duration = Duration::from_secs(30);

/// What every call of the track loop needs.
struct StreamCtx<'a> {
    ranged: bool,
    versions: Arc<fetch::RangeVersions>,
    id: &'a str,
    ctx: &'a ReqCtx,
    folder: &'a Path,
    name: &'a str,
    url: &'a str,
    est: Option<u64>,
    tracks: &'a [TrackPlan],
    /// The plan is the one the probe read. A first segment that is gone then means that the playlist has to be read again.
    reused_probe: bool,
}

/// A saved record in the numbers of these tracks (`TrackPlan::leave_out_gaps`).
fn without_gaps(mut saved: Sidecar, tracks: &[TrackPlan]) -> Sidecar {
    if let Some(side) = saved.stream.as_mut() {
        for (old, track) in side.tracks.iter_mut().zip(tracks) {
            track.leave_out_gaps(old);
        }
    }
    saved
}

/// Both automatic renewal and manual replacement need media from every track.
fn clear_media(tracks: &[TrackPlan], runs: &[TrackRun]) -> bool {
    !tracks.is_empty() && tracks.len() == runs.len() && tracks.iter().zip(runs).all(|(track, run)| {
        run.done > track.init_items && run.done <= track.items.len() && run.bytes > 0
            && track.items.iter().all(|item| !item.whole_file && item.key.is_none())
    })
}

fn resume_shape_changed(saved: Option<&StreamSide>, tracks: &[TrackPlan]) -> bool {
    saved.is_some_and(|saved| {
        saved.tracks.iter().any(|t| t.done > 0 || t.bytes > 0)
            && (saved.tracks.len() != tracks.len()
                || saved.tracks.iter().zip(tracks).any(|(old, fresh)| old.total != fresh.items.len()))
    })
}

/// Whether a playlist that was read again lists the same segments in the same order. Their links may have changed, names
/// too, but a name that now stands in another place shows that the list moved.
fn same_order(old: &[TrackPlan], new: &[TrackPlan]) -> bool {
    fn name(s: &stream::Segment) -> &str {
        let path = s.url.split(['?', '#']).next().unwrap_or_default();
        path.rsplit('/').next().unwrap_or_default()
    }
    old.len() == new.len() && old.iter().zip(new).all(|(old, new)| {
        let known: std::collections::HashSet<_> = old.items.iter().map(|s| (name(s), s.range)).collect();
        old.role == new.role && old.fmp4 == new.fmp4 && old.items.len() == new.items.len()
            && old.items.iter().zip(&new.items).all(|(a, b)| {
                a.range == b.range && a.whole_file == b.whole_file && a.key.is_some() == b.key.is_some()
                    && (name(a) == name(b) || !known.contains(&(name(b), b.range)))
            })
    })
}

/// A radio choice can confirm a persisted HLS identity. It cannot authorize a different partial.
fn confirms_stream(saved: &StreamSpec, choice: Option<&StreamSpec>) -> bool {
    let Some(pick) = choice else { return true };
    if saved.kind != StreamKind::Hls || pick.kind != StreamKind::Hls {
        return false;
    }
    if saved.variant_id.starts_with("hm1") {
        return saved == pick && saved.audio_id.is_none();
    }
    plan::same_hls_choice(saved, pick) && (saved.audio_id.is_none() || pick.audio_id.is_some())
}

/// Legacy order numbers never select a stream. Only a deliberate selection from
/// a new probe can propose a candidate, and its held media still needs checking.
fn legacy_pick<'a>(saved: &StreamSpec, choice: Option<&'a StreamSpec>) -> Option<&'a StreamSpec> {
    fn ordinal(id: &str, prefix: char) -> bool {
        id.strip_prefix(prefix).is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
    }
    let pick = choice?;
    if saved.kind != StreamKind::Hls || pick.kind != StreamKind::Hls
        || !ordinal(&saved.variant_id, 'v')
        || saved.audio_id.as_ref().is_some_and(|a| !ordinal(a, 'a') || pick.audio_id.is_none())
    {
        return None;
    }
    let master = plan::hls_choice(pick).is_some_and(|(v, _)| v.starts_with("hv1"));
    (master || (pick.variant_id.starts_with("hm1") && pick.audio_id.is_none())).then_some(pick)
}

impl Downloads {
    /// The request context of a stored download: its client and its in-memory headers.
    fn req_ctx(&self, id: &str) -> Result<ReqCtx, ProbeFail> {
        let client = self.client_for_id(id).map_err(|_| ProbeFail::Net)?;
        self.update(id, |r, l| ReqCtx {
            client,
            asked_password: l.asked_password.clone(),
            user_agent: l.user_agent.clone(),
            referer: l.referer.clone(),
            origin: l.origin.clone(),
            cookie: l.cookie.clone(),
            host_cookies: l.host_cookies.clone(),
            auth: l.auth.clone(),
            origin_host: host_of(&r.url),
            origin_https: is_https(&r.url),
            origin_port: fetch::port_of(&r.url),
        })
        .ok_or(ProbeFail::Net)
    }

    /// The plan of a stream download. A `parts` download has no playlist: its two links are in
    /// memory only, so after a restart it asks for a new link (404/410 handling, `LINK_EXPIRED`).
    async fn resolve_stream(
        &self,
        id: &str,
        ctx: &ReqCtx,
        url: &str,
        spec: &StreamSpec,
        new_parts: Option<&PartsSpec>,
    ) -> Result<Resolved, ResolveFail> {
        if spec.kind != StreamKind::Parts {
            // An audio save (`.m4a`, or `.mp3` made from it) takes only the sound of the stream.
            let (extract, auto_extract) = self
                .update(id, |r, _| (r.extract_audio, r.auto_extract_audio))
                .unwrap_or_default();
            let resolved = stream::resolve_for_mode(ctx, url, spec, extract && !auto_extract).await?;
            // An automatic audio save must still find a compatible single sound track when resolved again.
            if auto_extract && !resolved.is_tagged_aac_audio_only() {
                return Err(StreamError::Unsupported.into());
            }
            return Ok(if extract { resolved.audio_only() } else { resolved });
        }
        // A relink brings its own two links, which are stored only once the link is accepted.
        match new_parts.cloned().or_else(|| self.update(id, |_, l| l.two_files.clone()).flatten()) {
            Some(p) => Ok(stream::parts_resolved(url, &p)),
            None => Err(ResolveFail::Fetch(FetchFail::Status(410, None))),
        }
    }

    /// Reads the playlist, picks the file name once, and stores the estimate as the size.
    pub(super) async fn do_probe_stream(&self, id: &str) -> Result<(), ProbeFail> {
        let (url, st, requested) = self
            .update(id, |r, _| (r.url.clone(), r.stream.clone(), r.requested_name.clone()))
            .ok_or(ProbeFail::Net)?;
        let st = st.ok_or(ProbeFail::Net)?;
        if self.pin_lan_host(id).await.is_err() {
            return Err(ProbeFail::Net);
        }
        let ctx = self.req_ctx(id)?;
        let host = host_of(&url);
        let resolved = self.resolve_stream(id, &ctx, &url, &st.spec(), None).await.map_err(|e| probe_fail_of(e, &host))?;
        let base = plan::base_name(requested.as_deref(), &url);
        // An audio save is named for what it ends as: `.mp3` when converted, else `.m4a` (the sound copied out of the
        // stream without re-encoding, with or without tags). Left as `.ts` it would not play as a sound file in most apps.
        let (extract, first_probe, convert) = self
            .update(id, |r, _| {
                (r.extract_audio, r.name.is_empty(), r.audio_convert.as_ref().and_then(|c| convert_ext(Some(c.format.as_str()))))
            })
            .ok_or(ProbeFail::Net)?;
        let auto_extract = first_probe && !extract && resolved.is_tagged_aac_audio_only();
        let extract = extract || auto_extract;
        let resolved = if auto_extract { resolved.audio_only() } else { resolved };
        // A video stream of one MPEG-TS track is rewrapped into an MP4 after the download, so it is named `.mp4` from
        // the start. A `.ts` plays in few gallery and chat apps; the rewrap keeps every byte of picture and sound.
        let fragmented = !extract && st.kind != StreamKind::Parts && matches!(&resolved.tracks[..],
            [track] if track.role == stream::TrackRole::Main && track.fmp4 && track.items.iter().any(|s| !s.whole_file));
        let rewrap = !extract && (resolved.remuxable_ts(st.kind) || fragmented);
        let ext = match (extract, convert) {
            (true, Some(e)) => e,
            (true, None) => "m4a",
            _ if rewrap => "mp4",
            _ => resolved.extension(),
        };
        let wanted = sanitize_filename(&plan::output_name(&base, resolved.height, ext));
        let total_items = resolved.total_items();
        // An estimate larger than the whole volume is no size at all: it is not stored, so no space check refuses on it.
        let est = plan::usable_est(resolved.est_bytes, self.estimate_volume_total());
        self.finalize_pending_sort(id, &wanted, None, auto_extract)?;
        // Maglev's own parts or finished file of this same video, when the add came from a site read.
        let shape: Vec<(String, usize)> = resolved
            .tracks
            .iter()
            .map(|t| (format!("{:?}", t.role).to_lowercase(), t.items.len()))
            .collect();
        let (found, on_disk) = self.inspect_stream(id, &wanted, &shape);

        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        let taken_by_others = inner.records.get(id).filter(|r| r.name.is_empty())
            .map(|r| self.reserved_names(inner, Path::new(&r.folder), Some(id)))
            .unwrap_or_default();
        if let Some(rec) = inner.records.get_mut(id) {
            rec.size = est;
            rec.validator = None;
            rec.resumable = false;
            rec.final_url = Some(display_url(&url));
            if let Some(s) = rec.stream.as_mut() {
                s.segments_total = total_items;
            }
            if rec.name.is_empty() {
                let folder = PathBuf::from(&rec.folder);
                let taken = |n: &str| duplicates::name_taken(&folder, n, &taken_by_others, None);
                // A name another transfer of this list holds is never adopted.
                let found = if duplicates::reserved_name(&taken_by_others, &wanted) { Inspect::Fresh } else { found };
                Downloads::apply_inspect(rec, found, &wanted, taken)?;
                // The held parts are counted in bytes on disk, so progress, the space check and the stats baseline agree
                // with what a Continue restores.
                if rec.existing.as_ref().is_some_and(|e| e.kind == crate::http_dl::existing::Kind::Part) {
                    rec.held = on_disk.min(rec.size.unwrap_or(u64::MAX));
                }
                rec.remux_to_mp4 = rewrap;
                rec.fragmented_input = fragmented;
                if auto_extract {
                    rec.extract_audio = true;
                    rec.auto_extract_audio = true;
                }
            } else if rec.remux_to_mp4 && !rewrap {
                // The name is fixed at the first probe. A later probe (a new link, a restart) that no longer finds one
                // MPEG-TS track has bytes that already end as the `.mp4` the name says, with no rewrap.
                rec.remux_to_mp4 = false;
            }
            // Keep signed segment URLs only for this task's direct handoff. Queues, relinks and
            // interrupted transfers release the plan in step_locked and must resolve afresh.
            if st.kind != StreamKind::Parts && rec.existing.is_none() && rec.held == 0 && rec.url == url
                && matches!(rec.state, State::Resolving | State::Downloading)
            {
                if let Some(live) = inner.live.get_mut(id) {
                    if live.task.as_ref().map(|t| t.id()) == tokio::task::try_id() {
                        live.probed_stream = Some((Instant::now(), url, st.spec(), resolved));
                    }
                }
            }
        }
        Ok(())
    }

    /// The probe of the add sheet. Nothing is stored.
    pub async fn probe_stream(&self, url: &str, options_json: &str) -> Result<StreamProbe, EngineError> {
        let opts = parse_options(options_json)?;
        let (clean, auth) = parse_http_url(url)?;
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        let (client, _) = self.scoped_client(clean.as_str(), opts.allow_lan).await?;
        let h = opts.headers.unwrap_or_default();
        let host_cookies = h.host_cookies();
        let host = host_of(clean.as_str());
        let ctx = ReqCtx {
            client,
            asked_password: h.asked_password,
            user_agent: h.user_agent,
            referer: h.referer,
            origin: h.origin,
            cookie: h.cookie,
            host_cookies,
            auth,
            origin_host: host.clone(),
            origin_https: is_https(clean.as_str()),
            origin_port: fetch::port_of(clean.as_str()),
        };
        stream::probe(&ctx, clean.as_str(), opts.list_stream_qualities).await.map_err(|(stage, failure, hls)| {
            let reason = media_reason(&failure);
            let mut err = probe_error(probe_fail_of(failure, &host));
            if err.code == ErrorCode::StreamLive { err.live_hls = Some(hls); }
            err.media = Some((stage, reason));
            err
        })
    }

    /// Kotlin finished (or failed) joining parts or extracting the audio track into `<name>`.
    pub fn finish_mux(self: &Arc<Self>, id: &str, ok: bool, message: Option<&str>) -> Result<(), EngineError> {
        let (state, needed, extract) = self
            .update(id, |r, _| (r.state, r.mux_needed, r.extract_audio))
            .ok_or_else(EngineError::not_found)?;
        if state != State::Verifying || !needed {
            return Err(EngineError::new(
                ErrorCode::InvalidState,
                "This download isn't waiting for its video and audio to be joined",
            ));
        }
        if ok {
            self.dispatch(id, Event::HashOk);
            return Ok(());
        }
        // In a folder Android closed the rewrap failed for that alone, and the `.ts` could not take its name either. It
        // waits for the access and rewraps then.
        let closed = self.update(id, |r, _| crate::folder_access::must_wait(Path::new(&r.folder))).unwrap_or(false);
        if !closed && self.keep_as_ts(id, message) {
            return Ok(());
        }
        if let Some(m) = message {
            let kind = if extract { "extracting audio" } else { "joining video and audio" };
            warn!("{kind} failed: {}", m.chars().take(200).collect::<String>());
        }
        self.dispatch_inner(id, Event::MuxFailed, None, message);
        Ok(())
    }

    /// Kotlin didn't try the join, because it kept closing the app or its start couldn't be saved, or a rewrap ran out
    /// of memory, which says nothing about the stream. The download fails
    /// with `message` and keeps its parts, and Retry waits for the join again. Unlike a failed try this goes for a
    /// rewrap too: nothing says the stream can't be one, so its bytes don't become a `.ts` for good.
    pub fn stop_mux(self: &Arc<Self>, id: &str, message: &str) -> Result<(), EngineError> {
        self.state_of(id).ok_or_else(EngineError::not_found)?;
        warn!("the join wasn't tried: {}", message.chars().take(200).collect::<String>());
        self.dispatch_if(id, None, Some(message), |r, _| {
            (r.state == State::Verifying && r.mux_needed).then_some(Event::MuxFailed)
        })
        .map(|_| ())
        .ok_or_else(|| {
            EngineError::new(ErrorCode::InvalidState, "This download isn't waiting for its video and audio to be joined")
        })
    }

    /// The rewrap of a single MPEG-TS stream into an MP4 failed: the picture or sound can't go into an MP4, the
    /// timestamps run backwards (an ad break spliced in), or the muxer refused. The download still has every byte, so
    /// it finishes as the `.ts` file it was before the rewrap existed, never as a failed download, and a Retry has
    /// nothing to loop on.
    ///
    /// Two steps, because the rename and the save of the list can't be one: first the `.ts` name is chosen and saved
    /// while the download still waits, then `<name>.part` is renamed to it and the download finishes under one lock.
    /// If Android closes Maglev between the rename and the next save, the saved identity
    /// locates the published file even when a late collision changed its name.
    fn keep_as_ts(self: &Arc<Self>, id: &str, message: Option<&str>) -> bool {
        let waiting = |r: &DlRecord| r.remux_to_mp4 && r.mux_needed && r.state == State::Verifying;
        {
            let mut inner = self.inner.lock();
            let Some(r) = inner.records.get(id).filter(|r| waiting(r)) else { return false };
            let folder = Path::new(&r.folder);
            if let Ok(part) = publication::read_regular(&part_path(folder, &r.name)) {
                let Ok(identity) = files::checked_ts_identity(r, &part) else { return false };
                let reserved = self.reserved_names(&inner, folder, Some(id));
                let original = if r.fragmented_input { r.name.clone() } else { ts_name(&r.name) };
                let Some(name) = duplicates::available_name(&original, |n| {
                    duplicates::name_taken(folder, n, &reserved, Some(&r.name))
                }) else { return false };
                let Some(r) = inner.records.get_mut(id) else { return false };
                r.ts_fallback = Some(name);
                r.ts_fallback_identity.get_or_insert(identity);
            } else if files::recover_ts_name(r).is_none() {
                return false;
            }
        }
        if !self.save() {
            return false;
        }
        self.dispatch_if(id, None, None, |r, _| {
            let folder = PathBuf::from(&r.folder);
            let renamed_before = files::recover_ts_name(r).is_some();
            if !waiting(r) || !(part_path(&folder, &r.name).is_file() || renamed_before) {
                return None;
            }
            if let Some(m) = message {
                tracing::info!("stream {id}: kept original container, the MP4 rewrap failed: {}", m.chars().take(200).collect::<String>());
            }
            r.mux_needed = false;
            r.mux_progress = None;
            Some(Event::HashOk)
        })
        .is_some()
    }

    /// Kotlin reports how far the sound conversion has come, in thousandths. Negative means unknown. Ignored when the
    /// download is not waiting for its conversion, so a late report can never mark a finished download as busy.
    pub fn set_mux_progress(self: &Arc<Self>, id: &str, permille: i32) -> Result<(), EngineError> {
        self.update(id, |r, _| {
            if r.state == State::Verifying && r.mux_needed {
                r.mux_progress = u16::try_from(permille).ok().map(|p| p.min(1000));
            }
        })
        .ok_or_else(EngineError::not_found)
    }

    /// A new playlist link for a waiting or explicitly paused download. A saved HLS partial requires the same number of
    /// segments in each track, even when the overall count is unchanged.
    ///
    /// A segment count is no proof of the same video: two clips of one length split alike. So a link read from
    /// another video (`another_video`: another site and id, or another page however it is spelled, as when someone
    /// pastes a different video's page) is refused with `FILE_CHANGED` while segments are held, and nothing changes,
    /// the page included: segments of one video are never continued from another.
    pub(super) async fn refresh_stream_url(
        self: &Arc<Self>,
        id: &str,
        clean: reqwest::Url,
        auth: Option<(String, String)>,
        opts: DownloadOptions,
        current: &(dyn Fn() -> bool + Sync),
        source: (State, &str, u64),
    ) -> Result<(), EngineError> {
        let (expected, expected_url, expected_epoch) = source;
        let paused = expected == State::Paused(PauseReason::User);
        if !paused && expected != State::NeedsLink {
            return Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
        }
        let (spec, known_total, holds, other, lan, checkpoint, snapshot) = self
            .update(id, |r, live| {
                let s = r.stream.as_ref();
                // A session asks the link it already has, so a device on your network you allowed for it stays allowed.
                let lan = (opts.session && r.allow_lan).then(|| r.lan_pinned.clone());
                let checkpoint = sidecar_path(Path::new(&r.folder), &r.name);
                (s.map(|s| s.spec()), s.map(|s| s.segments_total).unwrap_or(0), s.is_some_and(|s| s.segments_done > 0) || r.held > 0, another_video(r, &opts), lan, checkpoint,
                 (r.url.clone(), r.folder.clone(), r.name.clone(), r.held, r.stream.clone(),
                  live.turn.clone(), live.side_epoch, r.verify_stream_prefix))
            })
            .ok_or_else(EngineError::not_found)?;
        let spec = spec.ok_or_else(EngineError::not_found)?;
        if (holds && other) || (!confirms_stream(&spec, opts.confirmed_stream.as_ref())
            && !(holds && legacy_pick(&spec, opts.confirmed_stream.as_ref()).is_some())) {
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        let pick = legacy_pick(&spec, opts.confirmed_stream.as_ref());
        let (old_url, folder, name, bytes, old_stream, turn, epoch, recovered) = snapshot;
        if paused && (old_url != expected_url || epoch != expected_epoch) {
            return Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
        }
        if paused && !holds {
            return Err(EngineError::new(ErrorCode::InvalidState, "This stream has no saved segments to check"));
        }
        let verify = paused || pick.is_some() || recovered;
        if holds && self.update(id, |r, _| r.relinked_checkpoint.map(|_| r.clone())).flatten()
            .is_some_and(|r| files::stream_checkpoint(&r).is_none())
        {
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        let unchanged = |rec: &DlRecord, live: &Live| {
            rec.state == expected && rec.url == old_url && rec.folder == folder && rec.name == name
                && rec.held == bytes && rec.stream == old_stream && rec.verify_stream_prefix == recovered
                && Arc::ptr_eq(&turn, &live.turn) && live.side_epoch == epoch
        };
        // The waiting row is outside the running queue. A network rule can change
        // while a previous item is arriving, so check again before each next item.
        let active = || current() && !self.network_blocked() && self.update(id, |r, l| unchanged(r, l)) == Some(true);
        let _turn = if verify {
            Some(turn.clone().try_lock_owned().map_err(|_| EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG))?)
        } else { None };
        if paused && !active() {
            return Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
        }
        let allow_lan = opts.allow_lan || lan.is_some();
        let (client, pinned) = match lan {
            Some(pinned) if !pinned.is_empty() => (self.client_for(clean.as_str(), true, &pinned)?, pinned),
            _ => self.scoped_client(clean.as_str(), allow_lan).await?,
        };
        let h = opts.headers.clone().unwrap_or_default();
        let host_cookies = h.host_cookies();
        let host = host_of(clean.as_str());
        let ctx = ReqCtx {
            client,
            asked_password: h.asked_password.clone(),
            user_agent: h.user_agent.clone(),
            referer: h.referer.clone(),
            origin: h.origin.clone(),
            cookie: h.cookie.clone(),
            host_cookies: host_cookies.clone(),
            auth: auth.clone(),
            origin_host: host.clone(),
            origin_https: is_https(clean.as_str()),
            origin_port: fetch::port_of(clean.as_str()),
        };
        if let Some(p) = opts.parts.as_ref() {
            parse_http_url(&p.audio.url)?;
        }
        let resolved = self
            .resolve_stream(id, &ctx, clean.as_str(), pick.unwrap_or(&spec), opts.parts.as_ref())
            .await
            .map_err(|e| session::answer_error(with_link_login(probe_fail_of(e, &host), auth.is_some()), opts.session))?;
        let proof = if verify {
            let done = old_stream.as_ref().map_or(0, |s| s.segments_done);
            let checked = recovery::verify(&ctx, &fetch::RangeVersions::default(), &self.segment_memory, Path::new(&folder), &name, bytes, done, &resolved.tracks, active).await;
            if self.network_blocked() {
                return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
            }
            if !active() {
                return Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
            }
            Some(checked.map_err(|e| match e {
                recovery::Failure::Mismatch => EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG),
                recovery::Failure::Fetch(f) => session::answer_error(with_link_login(
                    probe_fail_of(ResolveFail::Fetch(f), &host), auth.is_some()), opts.session),
            })?)
        } else { None };
        let gaps: usize = resolved.tracks.iter().map(|t| t.gaps.len()).sum();
        let same = verify || known_total == 0 || [0, gaps].iter().any(|left_out| resolved.total_items() + left_out == known_total);
        let changed_shape = !verify && spec.kind == StreamKind::Hls && {
            let saved = Sidecar::load(&checkpoint).and_then(|s| without_gaps(s, &resolved.tracks).stream);
            resume_shape_changed(saved.as_ref(), &resolved.tracks)
        };
        if changed_shape || (!same && ((opts.session && holds) || opts.confirmed_stream.is_some())) {
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        let needs_login = auth.is_some() || h.cookie.is_some() || !host_cookies.is_empty() || has_secret_query(clean.as_str());
        // A replacement link and its pause preference land together before the queue can start it.
        let _start = self.start_lock.lock();
        let link_login = auth.is_some();
        let prepare = |rec: &mut DlRecord, live: &Live| {
            // Do not replace a winning rebind or a link the user has since resumed.
            if rec.state != expected || !current() {
                return None;
            }
            // A session goes with the link it was asked for. One you gave meanwhile stays.
            if opts.session && rec.url != clean.as_str() {
                return None;
            }
            if let Some(proof) = &proof {
                if self.network_blocked() || !unchanged(rec, live) || !proof.unchanged(Path::new(&folder), &name) {
                    return None;
                }
                if let Some(pick) = pick {
                    let stream = rec.stream.as_mut()?;
                    stream.variant_id.clone_from(&pick.variant_id);
                    stream.audio_id.clone_from(&pick.audio_id);
                }
                rec.verify_stream_prefix = true;
                rec.clear_stream_media = true;
            } else if let Some(pick) = opts.confirmed_stream.as_ref() {
                let saved = rec.stream.as_ref()?;
                if !confirms_stream(&saved.spec(), Some(pick)) || saved.segments_total != known_total {
                    return None;
                }
            }
            // Add to queue keeps the hold, and so does a download you paused before the restart that lost its link
            // (`resume_paused`) unless the link is added again as a plain Download (`start`): see `refresh_url`. A plain
            // Download takes a leftover one away.
            rec.start_paused = opts.paused || (rec.resume_paused && !opts.start);
            if opts.start {
                rec.queued = false;
            }
            if !same {
                delete_partial(rec);
                rec.part_identity = None;
                rec.ts_fallback = None;
                rec.ts_fallback_identity = None;
                rec.held = 0;
                rec.clear_stream_media = false;
                if let Some(s) = rec.stream.as_mut() {
                    s.segments_done = 0;
                }
            }
            // While paused the public checkpoint still names the old playlist. Bind
            // exactly that record to the accepted link without rewriting user files.
            rec.relinked_checkpoint = if same && holds {
                files::stream_checkpoint(rec).as_ref().and_then(files::checkpoint_key)
            } else { None };
            if let Some(proof) = &proof {
                rec.verified_stream_parts = proof.verified_parts(&rec.name);
            } else {
                rec.verified_stream_parts.clear();
            }
            rec.url = clean.to_string();
            rec.final_url = Some(display_url(clean.as_str()));
            rec.status = None;
            rec.needs_login = needs_login;
            rec.link_login = link_login;
            rec.link_cut = false;
            // As for a file: the mark of a private tab never comes off, and a link you gave starts the count again.
            rec.private_tab |= opts.private_tab;
            if !opts.session {
                rec.session_tries = 0;
            }
            rec.allow_lan = allow_lan;
            rec.lan_pinned = pinned;
            if let Some(p) = clean_page_url(opts.page_url.as_deref()) {
                rec.backup_page_whole = keep_page_proof(rec, &p);
                rec.page_url = Some(p);
            }
            take_video(rec, &opts);
            Some(())
        };
        let publish = |live: &mut Live| {
            // The separate audio link is stored here, with the video link and not before: a relink that loses the race
            // must leave the winner's audio in place, or the video could be joined with the wrong sound.
            if let Some(p) = opts.parts.clone() {
                live.two_files = Some(p);
            }
            live.auth = auth;
            live.cookie = h.cookie;
            live.referer = h.referer;
            live.user_agent = h.user_agent;
            live.origin = h.origin;
            live.host_cookies = host_cookies;
            live.attempts = 0;
            live.denied = 0;
            live.session.done();
        };
        let mut held = false;
        let accepted = if verify {
            crate::persistence::on_disk(|| self.commit_stream_recovery(id, prepare, publish))?
        } else {
            self.dispatch_if(id, None, None, |rec, live| {
                prepare(rec, live)?;
                held = rec.start_paused;
                publish(live);
                Some(Event::NewLink { matches: true })
            }).is_some()
        };
        if !accepted {
            return Err(if verify && self.network_blocked() {
                EngineError::new(ErrorCode::Blocked, BLOCKED_MSG)
            } else if self.state_of(id).is_none() {
                EngineError::not_found()
            } else {
                EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG)
            });
        }
        self.hold_after_link(id, held);
        drop(_start);
        self.pump();
        Ok(())
    }

    /// Reads the playlist once more for segments whose links ran out midway. Some only when it gave new links for the
    /// same segments in the same order, and the server still sends what the end of every part holds: then the download
    /// can go on with them.
    async fn same_playlist(&self, id: &str, url: &str, spec: &StreamSpec, old: &[TrackPlan], runs: &[TrackRun], versions: &fetch::RangeVersions) -> Option<Resolved> {
        let ctx = self.req_ctx(id).ok()?;
        let active = || self.state_of(id) == Some(State::Downloading);
        let plan = self.resolve_stream(id, &ctx, url, spec, None).await.ok()?;
        if plan.tracks == old || !same_order(old, &plan.tracks) {
            return None;
        }
        let budget = self.segment_memory.budget(MAX_SEGMENT_BYTES);
        for (track, run) in plan.tracks.iter().zip(runs).filter(|(_, run)| run.done > 0) {
            let saved = TrackSide { done: run.done, bytes: run.bytes, total: track.items.len(), last_len: Some(run.last_len).filter(|n| *n > 0) };
            let holds = if spec.kind == StreamKind::Hls {
                let mut file = run.file.try_clone().ok()?;
                recovery::check_prefix(&ctx, versions, &self.segment_memory, &mut file, &saved, track, false, &active)
                    .await.is_ok()
            } else {
                matches!(recovery::holds(&ctx, versions, &budget, track, &saved, &run.file, run.bytes, &active).await, Ok(true))
            };
            if !holds { return None; }
        }
        active().then_some(plan)
    }

    /// A failing status from a playlist, key or segment. True when the transfer should go on (a retry was
    /// scheduled), false when the machine took it (or the budget ran out).
    async fn handle_status(self: &Arc<Self>, id: &str, status: u16, retry_after: Option<Duration>) -> bool {
        match status {
            401 | 403 => {
                let n = self.update(id, |r, l| {
                    r.status = Some(status);
                    l.denied += 1;
                    l.denied
                });
                if status == 401 || n.unwrap_or(3) >= 3 {
                    self.dispatch(id, Event::Auth);
                    return false;
                }
                self.transient(id, None).await
            }
            // The link or the segment is gone: ask for a new link (LINK_EXPIRED).
            404 | 410 => {
                self.update(id, |r, _| r.status = Some(status));
                self.dispatch(id, Event::Auth);
                false
            }
            408 | 429 | 500 | 502 | 503 | 504 => self.transient(id, retry_after).await,
            _ => {
                self.update(id, |r, _| r.status = Some(status));
                self.dispatch(id, Event::HttpFatal);
                false
            }
        }
    }

    /// Saves where every track stands, once its bytes are on storage. None when an event came in between or the download
    /// was removed. The outer error is a failed sync: the older record stays, and it is the event to stop with
    /// (`sync_failed`), because the bytes since that record may be gone. The inner one is about the record alone.
    fn flush_stream_side(&self, c: &StreamCtx<'_>, runs: &mut [TrackRun]) -> Option<Result<io::Result<()>, Event>> {
        let (ticket, origin) = self.side_ticket(c.id, |r| r.video.as_ref().and_then(|v| v.sidecar_origin()))?;
        tokio::task::block_in_place(|| {
            let mut on_storage = true;
            // Audio and video advance separately. Keep the full resume record,
            // but skip the barrier for a track unchanged since its last sync.
            for r in runs.iter_mut().filter(|r| r.needs_sync) {
                match self.sync_bytes(c.id, || r.file.sync_data()) {
                    Ok(Synced::OnStorage) => r.needs_sync = false,
                    Ok(Synced::NoSyncHere) => on_storage = false,
                    Err(ev) => return Some(Err(ev)),
                }
            }
            let path = sidecar_path(c.folder, c.name);
            // Where nothing can be synced, no track may claim more than the record in place does. One that starts over
            // claims less, and that has to be written.
            if !on_storage {
                let old = Sidecar::load(&path).and_then(|s| s.stream).map(|s| s.tracks).unwrap_or_default();
                if runs.iter().enumerate().any(|(i, r)| r.bytes > old.get(i).map_or(0, |t| t.bytes)) {
                    return Some(Ok(Ok(())));
                }
            }
            self.put_side(c.id, ticket, &Self::stream_side(c, runs, origin), &path).map(Ok)
        })
    }

    fn stream_side(c: &StreamCtx<'_>, runs: &[TrackRun], origin: Option<String>) -> Sidecar {
        let mut sc = Sidecar::new(c.url, c.name, c.est, None);
        sc.stream = Some(StreamSide {
            ranged: Some(c.ranged),
            tracks: runs
                .iter()
                .zip(c.tracks.iter())
                .map(|(r, t)| TrackSide { done: r.done, bytes: r.bytes, total: t.items.len(), last_len: Some(r.last_len).filter(|n| *n > 0) })
                .collect(),
        });
        sc.origin = origin;
        sc.tail = recovery::ends(runs.iter().map(|r| (&*r.file, r.bytes)));
        sc.stream_files = runs.iter().zip(c.tracks.iter()).filter_map(|(run, track)| {
            Some((plan::part_file_name(c.name, track.role), publication::identity(&run.file).ok()?))
        }).collect();
        sc
    }

    /// The folder may have changed while the card was out. Reserve all companion paths
    /// before opening a new stream, including empty files belonging to other apps.
    fn free_stream_name(&self, id: &str, folder: &Path, name: String) -> Result<String, Event> {
        let free = {
            let mut inner = self.inner.lock();
            let free = self.keep_name(&inner, folder, &name, Some(id)).ok_or(Event::Eacces)?;
            if free == name { return Ok(name); }
            let r = inner.records.get_mut(id).ok_or(Event::StorageGone)?;
            r.name = free.clone();
            r.relinked_checkpoint = None;
            r.verified_stream_parts.clear();
            r.held = 0;
            free
        };
        if self.save() { Ok(free) } else { Err(Event::StorageGone) }
    }

    /// `flush_stream_side` where a record that wasn't written doesn't matter, since the older one stays true. False when
    /// a sync failed: the download has been stopped, and so must the transfer.
    fn stream_kept(self: &Arc<Self>, c: &StreamCtx<'_>, runs: &mut [TrackRun]) -> bool {
        match self.flush_stream_side(c, runs) {
            Some(Err(ev)) => {
                self.sync_failed(c.id, ev);
                false
            }
            _ => true,
        }
    }

    /// The transfer task of a stream download.
    pub(super) async fn transfer_stream(self: Arc<Self>, id: String) {
        let mut expired = false;
        self.clone().stream_attempt(id.clone(), &mut expired).await;
        if expired && self.state_of(&id) == Some(State::Downloading) {
            // The single-use plan has been consumed. Drop the first attempt's files, lanes and
            // pending bodies before resolving again. A second expiry follows normal status handling.
            self.stream_attempt(id, &mut expired).await;
        }
    }

    /// The task can be replaced by pause and resume while probing. A stale estimate must
    /// neither change the successor's checkpoint nor stop it for someone else's shortage.
    fn admit_stream(
        self: &Arc<Self>, id: &str, owner: Option<tokio::task::Id>, est: Option<u64>,
        held: u64, done: usize, total: usize,
    ) -> bool {
        let _admission = self.admission();
        let owns = |r: &DlRecord, l: &Live| {
            r.state == State::Downloading && l.task.as_ref().map(|t| t.id()) == owner
        };
        if self.update(id, |r, l| {
            if !owns(r, l) { return false; }
            r.size = est;
            r.held = held;
            // Bytes already on disk at a start are not this run's.
            l.acct = Some(held);
            if let Some(s) = r.stream.as_mut() {
                s.segments_total = total;
                s.segments_done = done;
            }
            true
        }) != Some(true) { return false; }
        if self.resume_admission(id).held {
            self.dispatch_if(id, None, None, |r, l| owns(r, l).then_some(Event::Enospc));
            return false;
        }
        self.update(id, |r, l| owns(r, l)) == Some(true)
    }

    async fn stream_attempt(self: Arc<Self>, id: String, expired: &mut bool) {
        let owner = tokio::task::try_id();
        // A download restored before its probe ran has no name yet.
        let probed = self.update(&id, |r, _| !r.name.is_empty()).unwrap_or(false);
        if !probed {
            loop {
                match self.do_probe_stream(&id).await {
                    Ok(()) => {
                        // A file already there waits for the user's answer.
                        if self.hold_if_existing(&id) {
                            return;
                        }
                        break;
                    }
                    Err(ProbeFail::Net) => {
                        if !self.transient(&id, None).await {
                            return;
                        }
                    }
                    Err(ProbeFail::Auth(s)) | Err(ProbeFail::Refused(s)) | Err(ProbeFail::Check(s)) => {
                        if !self.handle_status(&id, s, None).await {
                            return;
                        }
                    }
                    Err(ProbeFail::Status(s, ra)) => {
                        if !self.handle_status(&id, s, ra).await {
                            return;
                        }
                    }
                    Err(ProbeFail::LocalRedirect) => {
                        self.dispatch(&id, Event::LocalRedirect);
                        return;
                    }
                    Err(ProbeFail::LanAddress) => {
                        self.dispatch(&id, Event::LanAddress);
                        return;
                    }
                    Err(ProbeFail::Enospc) => {
                        self.dispatch(&id, Event::Enospc);
                        return;
                    }
                    Err(ProbeFail::Stream(e)) => {
                        self.dispatch(&id, Event::StreamRefused(stream_dl_error(e)));
                        return;
                    }
                    Err(ProbeFail::Html) | Err(ProbeFail::Playlist) => {
                        if !self.page_waits(&id) {
                            self.dispatch(&id, Event::NotAFile);
                        }
                        return;
                    }
                    // A stream is never a share link; kept so every way a probe ends is handled.
                    Err(ProbeFail::Share(p, _)) => {
                        self.dispatch(&id, Event::ShareRefused(p.dl_error()));
                        return;
                    }
                }
            }
        }
        if self.pin_lan_host(&id).await.is_err() && !self.transient(&id, None).await {
            return;
        }
        let ctx = match self.req_ctx(&id) {
            Ok(c) => c,
            Err(_) => {
                self.dispatch(&id, Event::Transient { attempts: MAX_ATTEMPTS });
                return;
            }
        };
        let (url, spec, typed_host) = match self.update(&id, |r, _| (r.url.clone(), r.stream.as_ref().map(|s| s.spec()), host_of(&r.url))) {
            Some((u, Some(s), h)) => (u, s, h),
            _ => return,
        };

        let Some((folder, name, verify, bytes, done)) = self.update(&id, |r, _| {
            (PathBuf::from(&r.folder), r.name.clone(), r.verify_stream_prefix,
             r.held, r.stream.as_ref().map_or(0, |s| s.segments_done))
        }) else {
            return;
        };

        // A fresh start already fetched these playlists. Never reuse that plan for a retry or recovery.
        let mut initial = self.update(&id, |_, live| live.probed_stream.take()).flatten()
            .filter(|(when, source, pick, _)| !verify && bytes == 0 && done == 0
                && source == &url && pick == &spec && when.elapsed() < Duration::from_secs(10))
            .map(|(_, _, _, plan)| plan);
        let reused_probe = initial.is_some();
        let versions = Arc::new(fetch::RangeVersions::default());
        let (resolved, mut runs, claimed) = loop {
            let active = || self.state_of(&id) == Some(State::Downloading);
            if !active() { return; }
            let plan = match initial.take() {
                Some(plan) => Ok(plan),
                None => self.resolve_stream(&id, &ctx, &url, &spec, None).await,
            };
            let failure = match plan {
                Ok(r) if !verify => {
                    let Some(side) = self.update(&id, |r, _| r.clone()).and_then(|row| files::stream_checkpoint(&row)) else {
                        break (r, Vec::new(), None);
                    };
                    let side = without_gaps(side, &r.tracks);
                    let found = recovery::claim(&ctx, &versions, &self.segment_memory, &folder, &name, side, &r.tracks, active).await;
                    match found {
                        Ok(claimed) => break (r, Vec::new(), claimed),
                        Err(_) if !active() => return,
                        Err(recovery::ClaimFail::Io(e)) => {
                            self.dispatch(&id, storage_event(&e));
                            return;
                        }
                        Err(recovery::ClaimFail::Fetch(f)) => ResolveFail::Fetch(f),
                    }
                }
                Ok(r) => {
                    let checked = recovery::verify(
                        &ctx, &versions, &self.segment_memory, &folder, &name, bytes, done, &r.tracks, active,
                    ).await;
                    if !active() { return; }
                    match checked {
                        Ok(proof) => break (r, proof.into_runs(), None),
                        Err(recovery::Failure::Fetch(f)) => ResolveFail::Fetch(f),
                        Err(recovery::Failure::Mismatch) => {
                            self.dispatch(&id, Event::ValidatorChanged);
                            return;
                        }
                    }
                }
                Err(e) => e,
            };
            match probe_fail_of(failure, &typed_host) {
                ProbeFail::Net => {
                    if !self.transient(&id, None).await {
                        return;
                    }
                }
                ProbeFail::Auth(s) | ProbeFail::Refused(s) | ProbeFail::Check(s) => {
                    if !self.handle_status(&id, s, None).await {
                        return;
                    }
                }
                ProbeFail::Status(s, ra) => {
                    if !self.handle_status(&id, s, ra).await {
                        return;
                    }
                }
                ProbeFail::LocalRedirect => {
                    self.dispatch(&id, Event::LocalRedirect);
                    return;
                }
                ProbeFail::LanAddress => {
                    self.dispatch(&id, Event::LanAddress);
                    return;
                }
                ProbeFail::Enospc => {
                    self.dispatch(&id, Event::Enospc);
                    return;
                }
                ProbeFail::Share(p, _) => {
                    self.dispatch(&id, Event::ShareRefused(p.dl_error()));
                    return;
                }
                ProbeFail::Stream(e) => {
                    self.dispatch(&id, Event::StreamRefused(stream_dl_error(e)));
                    return;
                }
                ProbeFail::Html | ProbeFail::Playlist => {
                    if !self.page_waits(&id) {
                        self.dispatch(&id, Event::NotAFile);
                    }
                    return;
                }
            }
        };

        let Some(row) = self.update(&id, |r, _| r.clone()) else { return; };
        let tracks = &resolved.tracks;
        let checkpoint = files::stream_checkpoint(&row).map(|saved| without_gaps(saved, tracks));
        if checkpoint.is_none() && (verify || row.relinked_checkpoint.is_some()) {
            self.dispatch(&id, Event::ValidatorChanged);
            return;
        }
        // The playlists can change again after a replacement link was accepted while paused.
        let saved = checkpoint.as_ref().and_then(|s| s.stream.as_ref());
        if !verify && spec.kind == StreamKind::Hls && resume_shape_changed(saved, tracks) {
            self.dispatch(&id, Event::ValidatorChanged);
            return;
        }
        let checkpoint = checkpoint.filter(|sc| {
            sc.stream.as_ref().is_some_and(|side| side.tracks.len() == tracks.len())
                // A checkpoint alone never authorizes truncation. Only its
                // parts, shown to be this download's, come with open handles.
                && (runs.len() == tracks.len() || claimed.as_ref().is_some_and(|c| c.side == *sc))
        });
        let side = checkpoint.as_ref().and_then(|s| s.stream.as_ref());
        let n_items = resolved.total_items();
        // The size is what this resolve says, every time: an estimate larger than the whole volume (`plan::usable_est`)
        // or none at all replaces an older stored one with unknown, so neither the start check below nor a storage pause
        // clearing refuses on a size from an earlier, different playlist.
        let est = plan::usable_est(resolved.est_bytes, self.estimate_volume_total());
        if let Err(e) = std::fs::create_dir_all(&folder) {
            self.dispatch(&id, io_event(&e, 0));
            return;
        }

        // Open one part file per track and decide where each continues.
        let adopted = self.update(&id, |r, _| r.adopted).unwrap_or(false);
        // A replacement playlist can switch from byte ranges to whole segments
        // without changing the item count. Older checkpoints lack this distinction.
        let ranged = tracks.iter().any(|t| t.items.iter().any(|item| item.range.is_some()));
        let renewal = plan::hls_choice(&spec).is_some_and(|(v, a)| v.contains('~') || a.contains('~'));
        let compare_prefix = spec.kind == StreamKind::Hls
            && (renewal || ranged || side.as_ref().is_some_and(|s| s.ranged != Some(false)));
        let fresh = side.is_none() && runs.is_empty();
        if fresh && !tokio::task::block_in_place(|| self.admit_stream(&id, owner, est, 0, 0, n_items)) {
            return;
        }
        let mut created = FreshParts::default();
        let name = if !fresh {
            name
        } else {
            match tokio::task::block_in_place(|| self.free_stream_name(&id, &folder, name)) {
                Ok(name) => name,
                Err(ev) => {
                    self.dispatch(&id, ev);
                    return;
                }
            }
        };
        let opened = runs.len();
        let held_parts = claimed.filter(|_| !fresh).map(|c| c.files).unwrap_or_default();
        let compared_parts = held_parts.iter().any(|(_, compared)| *compared);
        let mut held_parts = held_parts.into_iter();
        for (i, t) in tracks.iter().enumerate().skip(opened) {
            let (mut file, compared) = if fresh {
                let path = folder.join(plan::part_file_name(&name, t.role));
                match publication::open_part(&path, true, None) {
                    Ok((file, identity)) => {
                        created.0.push((path, identity));
                        (file, false)
                    }
                    Err(e) => {
                        self.dispatch(&id, io_event(&e, 0));
                        return;
                    }
                }
            } else if let Some(part) = held_parts.next() {
                part
            } else {
                self.dispatch(&id, Event::ValidatorChanged);
                return;
            };
            let saved = side.and_then(|s| s.tracks.get(i));
            let flen = file.metadata().map(|m| m.len()).unwrap_or(0);
            let (mut done, mut bytes) = plan::resume_point(saved, t.items.len(), flen);
            let mut last_len = saved.and_then(|s| s.last_len).unwrap_or(0);
            if let Some(old) = saved.filter(|s| compare_prefix && (s.done > 0 || s.bytes > 0)) {
                if done == 0 || bytes == 0 {
                    self.dispatch(&id, Event::ValidatorChanged);
                    return;
                }
                let active = || self.state_of(&id) == Some(State::Downloading);
                loop {
                    if !active() { return; }
                    let checked = recovery::check_prefix(&ctx, &versions, &self.segment_memory, &mut file, old, t, false, &active).await;
                    if !active() { return; }
                    match checked {
                        Ok(_) => break,
                        Err(recovery::Failure::Fetch(FetchFail::Status(status, after))) => {
                            if !self.handle_status(&id, status, after).await { return; }
                        }
                        Err(recovery::Failure::Fetch(FetchFail::Send(e))) => {
                            if let Some(reason) = refusal(&e, &typed_host) {
                                self.dispatch(&id, refusal_event(reason));
                                return;
                            }
                            if !self.transient(&id, None).await { return; }
                        }
                        Err(recovery::Failure::Fetch(FetchFail::Page)) => {
                            if !self.page_waits(&id) { self.dispatch(&id, Event::NotAFile); }
                            return;
                        }
                        Err(recovery::Failure::Fetch(FetchFail::Body(_) | FetchFail::Short)) => {
                            if !self.transient(&id, None).await { return; }
                        }
                        Err(_) => {
                            self.dispatch(&id, Event::ValidatorChanged);
                            return;
                        }
                    }
                }
            // Parts taken over from an earlier add of the same video: another rendition can share the name and the
            // segment count, so one segment fetched again must equal the end of the part before it is trusted.
            } else if adopted && !compared && done > 0 {
                let holds = match saved {
                    Some(s) if t.fmp4 || t.items[done - 1].whole_file => self.last_segment_holds(&ctx, t, s, &file, bytes).await,
                    // What these parts hold depends on the version that saved them, and `recovery` knows each form.
                    Some(s) => {
                        let budget = self.segment_memory.budget(MAX_SEGMENT_BYTES);
                        let active = || self.state_of(&id) == Some(State::Downloading);
                        s.last_len.is_some() && matches!(recovery::holds(&ctx, &versions, &budget, t, s, &file, flen, &active).await, Ok(true))
                    }
                    None => false,
                };
                if !holds {
                    (done, bytes, last_len) = (0, 0, 0);
                }
            }
            runs.push(TrackRun { needs_sync: true, file: Arc::new(file), done, bytes, last_len });
        }
        // A deferred probe or a renewed playlist may change both the estimate
        // and the reusable prefix. Admit those facts before replacing any checkpoint.
        let held0: u64 = runs.iter().map(|r| r.bytes).sum();
        let done0: usize = runs.iter().map(|r| r.done).sum();
        if !fresh && !tokio::task::block_in_place(|| self.admit_stream(&id, owner, est, held0, done0, n_items)) {
            return;
        }
        // The plan of a playlist that had to be read again. It can be set once, so a server whose links always fail is not
        // asked for new ones without end.
        let renewed = std::sync::OnceLock::new();
        let mut read_again = false;
        let mut c = StreamCtx { ranged, versions, id: &id, ctx: &ctx, folder: &folder, name: &name, url: &url, est, tracks, reused_probe };
        // On record before their first byte, so they are told from another app's files (`free_stream_name`).
        if side.is_none() {
            let saved = self.side_ticket(&id, |r| r.video.as_ref().and_then(|v| v.sidecar_origin())).and_then(|(ticket, origin)| {
                let sc = Self::stream_side(&c, &runs, origin);
                tokio::task::block_in_place(|| self.put_side(&id, ticket, &sc, &sidecar_path(&folder, &name)))
            });
            match saved {
                Some(Ok(())) => created.0.clear(),
                Some(Err(e)) => {
                    self.dispatch(&id, storage_event(&e));
                    return;
                }
                None => return,
            }
        }
        // A track that starts over loses its saved position before its bytes: with Maglev closed in between, that
        // position would later count for whatever the part holds by then.
        let behind = side.as_ref().is_some_and(|s| {
            s.tracks.iter().enumerate().any(|(i, t)| runs.get(i).map_or(true, |r| r.bytes < t.bytes))
        });
        while behind {
            match self.flush_stream_side(&c, &mut runs) {
                Some(Ok(Ok(()))) => break,
                Some(Ok(Err(e))) => {
                    self.dispatch(&id, storage_event(&e));
                    return;
                }
                Some(Err(ev)) => {
                    self.sync_failed(&id, ev);
                    return;
                }
                // Paused or removed meanwhile, or only a rule that let it go on: then once more.
                None if self.state_of(&id) != Some(State::Downloading) => return,
                None => {}
            }
        }
        let clear = spec.kind == StreamKind::Hls && clear_media(tracks, &runs);
        self.update(&id, |r, _| r.clear_stream_media = clear);
        // The saved bytes were compared with this very choice. Once a checkpoint of this transfer names the files and the
        // link, a later start knows the parts by it, like any other stream's, and doesn't fetch every saved segment again.
        // The same goes for parts of an older version. It is saved before their uncounted bytes are cut off.
        if verify || compared_parts {
            match self.flush_stream_side(&c, &mut runs) {
                Some(Err(ev)) => {
                    self.sync_failed(&id, ev);
                    return;
                }
                Some(Ok(Ok(()))) => {
                    let recorded = self.update(&id, |r, _| r.clone()).and_then(|row| files::stream_checkpoint(&row))
                        .is_some_and(|side| side.stream_files.len() == tracks.len());
                    if recorded && self.update(&id, |r, l| {
                        let owns = r.state == State::Downloading && l.task.as_ref().map(|t| t.id()) == owner;
                        if owns { r.verify_stream_prefix = false; }
                        owns
                    }) == Some(true) {
                        self.save();
                    }
                }
                // Nothing was written, so the next start compares again.
                _ => {}
            }
        }
        for r in runs.iter_mut().skip(opened) {
            r.needs_sync = true;
            if let Err(e) = r.file.set_len(r.bytes) {
                self.dispatch(&id, io_event(&e, 0));
                return;
            }
        }
        #[cfg(test)]
        if crate::moves::refusing::stops_once_sized(&folder) { return; }
        self.update(&id, |r, _| r.adopted = false);

        // Boost, decided once for the whole download: its fetches may also go over mobile data.
        let mut boost = self.boost_client(&id).map(|client| {
            let chunks = self.stream_chunks(&id);
            // The same headers as the Wi-Fi fetches; only the client (the one that reaches mobile data) differs.
            let mut mobile_ctx = ctx.clone();
            mobile_ctx.client = client;
            StreamBoost {
                ctx: mobile_ctx,
                cap: ((chunks as usize) / 2).clamp(1, 4),
                pause_until: None,
                off: false,
                want: Some(boost::Want::new()),
            }
        });
        self.update(&id, |_, live| {
            live.mobile_bytes.store(0, Ordering::Relaxed);
            live.stream_mobile = 0;
        });
        let mut keys: HashMap<String, [u8; 16]> = HashMap::new();
        let mut clock = StallClock::new(Instant::now());
        // One Wi-Fi limit for the download. Only tracks sharing an origin can occupy it together.
        let mut room = Room::new(self.stream_chunks(&id).clamp(1, stream::MAX_IN_FLIGHT as u32) as usize);
        let mut lanes = [StreamLanes::default(), StreamLanes::default()];
        let pace = stream::pace::Pace::new(self.session.clone(), self.update(&id, |r, _| r.down_limit_bps).unwrap_or(0));
        for ti in 0..tracks.len() { 'plan: loop {
            let order = TrackOrder::new(ti, c.tracks, &runs);
            if order.len() == 0 { break; }
            // The estimates of `may_open_next` only decide how many requests to open; this counts the real bytes of
            // every body, in the one memory all streams share. Made before the window, so it ends after the bytes do.
            let chunks = self.stream_chunks(&id);
            let budget = Arc::new(self.segment_memory.budget(stream::in_flight_bytes_cap(chunks)).paced(pace.clone()));
            let mut window = Window(VecDeque::new());
            loop {
                if order.written(&runs) >= order.len() {
                    break 'plan;
                }
                let end = self.run_track(
                    &c, &order, &mut runs, &mut keys, &mut clock, &mut boost, chunks, &mut window, &budget, &mut room, &mut lanes,
                ).await;
                let renew = !*expired && !read_again && matches!(end, TrackEnd::Status(401 | 403 | 410, None))
                    && matches!(spec.kind, StreamKind::Hls | StreamKind::Dash)
                    && clear_media(tracks, &runs);
                // Mark the part before the first suspension point. Even if a pause
                // cancels the remaining requests, the next plan needs byte proof.
                if renew {
                    self.update(&id, |r, _| r.verify_stream_prefix = true);
                    if !self.save() {
                        self.dispatch(&id, Event::StorageGone);
                        return;
                    }
                }
                window.give_back(order.written(&runs), &budget, &mut room).await;
                match end {
                    TrackEnd::Done => break 'plan,
                    TrackEnd::Stopped => return,
                    TrackEnd::Broken => {
                        if !self.stream_kept(&c, &mut runs) {
                            return;
                        }
                        if !self.after_break(&id, &mut clock).await {
                            return;
                        }
                    }
                    TrackEnd::Stalled => {
                        // A network change can leave an idle connection half open.
                        let whole = lanes[0].whole.take();
                        if let Some(whole) = &whole { whole.hang_up(); }
                        lanes = Default::default();
                        lanes[0].whole = whole;
                        if !self.stall_retry(&id, Some(&mut clock)).await {
                            return;
                        }
                    }
                    TrackEnd::Status(404 | 410, _) if reused_probe && runs.iter().all(|r| r.done == 0 && r.bytes == 0) => {
                        *expired = true;
                        return;
                    }
                    TrackEnd::Status(status, _) if renew => {
                        // Reuse the single plan retry only after the complete checkpoint is safe.
                        match self.flush_stream_side(&c, &mut runs) {
                            Some(Ok(Ok(()))) => *expired = true,
                            Some(Ok(Err(e))) => { self.dispatch(&id, storage_event(&e)); }
                            Some(Err(ev)) => { self.sync_failed(&id, ev); }
                            None => {
                                if self.state_of(&id) == Some(State::Downloading) {
                                    self.update(&id, |r, _| r.status = Some(status));
                                    self.dispatch(&id, Event::Auth);
                                }
                            }
                        }
                        return;
                    }
                    TrackEnd::Status(s, ra) => {
                        if !self.stream_kept(&c, &mut runs) {
                            return;
                        }
                        let waiting_since = Instant::now();
                        // The tries are over and this would stop the download for a new link. The same playlist often has one.
                        let over = matches!(s, 404 | 410) || (s == 403 && self.update(&id, |_, l| l.denied >= 2) == Some(true));
                        if over && !*expired && !read_again && spec.kind != StreamKind::Parts && runs.iter().any(|r| r.bytes > 0) {
                            read_again = true;
                            let plan = self.same_playlist(&id, &url, &spec, c.tracks, &runs, &c.versions).await;
                            if self.state_of(&id) != Some(State::Downloading) {
                                return;
                            }
                            if let Some(plan) = plan {
                                c.tracks = &renewed.get_or_init(|| plan).tracks;
                                // The keys may be others under the same address. The new list was checked with its own.
                                keys.clear();
                                clock.excuse(waiting_since.elapsed(), Instant::now());
                                continue 'plan;
                            }
                        }
                        if !self.handle_status(&id, s, ra).await {
                            return;
                        }
                        // The wait was ours (`Retry-After`, or our own pause between tries), not silence.
                        clock.excuse(waiting_since.elapsed(), Instant::now());
                    }
                    TrackEnd::Send(e) => {
                        if !self.stream_kept(&c, &mut runs) {
                            return;
                        }
                        if let Some(r) = refusal(&e, &typed_host) {
                            self.dispatch(&id, refusal_event(r));
                            return;
                        }
                        if !self.transient(&id, None).await {
                            return;
                        }
                    }
                    TrackEnd::Fatal(ev) => {
                        // Its own reason is the one to show. After a failed sync, only the transfer that still has the
                        // download may stop it.
                        if matches!(self.flush_stream_side(&c, &mut runs), Some(Err(_))) {
                            self.sync_failed(&id, ev);
                        } else if ev != Event::StreamRefused(DlError::NotAFile) || !self.page_waits(&id) {
                            // A web page in place of a piece waits for you instead, with the pieces saved so far.
                            self.dispatch(&id, ev);
                        }
                        return;
                    }
                }
            }
        } }

        // Every segment of every track is written. The stream is whole only once all of it is on storage.
        let synced = tokio::task::block_in_place(|| runs.iter().try_for_each(|r| self.sync_bytes(&id, || r.file.sync_all()).map(|_| ())));
        if let Err(ev) = synced {
            self.sync_failed(&id, ev);
            return;
        }
        let held: u64 = runs.iter().map(|r| r.bytes).sum();
        // The sound is copied (or converted) out of the one part file by Kotlin, so an audio save waits like a join.
        // So does a single MPEG-TS track that Kotlin rewraps into an MP4.
        let (extract, rewrap) = self.update(&id, |r, _| (r.extract_audio, r.remux_to_mp4)).unwrap_or((false, false));
        let mux = resolved.mux_needed() || extract || rewrap;
        self.update(&id, |r, _| {
            r.held = held;
            r.size = Some(held);
            r.mux_needed = mux;
            if !r.stream.as_ref().is_some_and(|s| s.uses_site_language()) {
                r.mux_language = mux_language(resolved.audio_language.as_deref());
            }
            r.mux_progress = None;
            if let Some(s) = r.stream.as_mut() {
                s.segments_done = s.segments_total;
            }
        });
        if self.state_of(&id) == Some(State::Downloading) {
            self.dispatch(&id, Event::AllBytes);
        }
        if mux {
            // The start of the wait, so the join's own timing lines in the log can be measured from here.
            tracing::info!("stream {}: all parts in ({} KiB), waiting for the join", id, held / 1024);
        }
        // Separate parts wait in `verifying` until Kotlin has joined them (`finish_mux`).
        if !mux && self.state_of(&id) == Some(State::Verifying) {
            self.dispatch(&id, Event::HashOk);
        }
    }

    /// The stream's own Video stream chunks setting.
    fn stream_chunks(&self, id: &str) -> u32 {
        self.update(id, |r, _| r.stream.as_ref().map(|s| s.chunks)).flatten().unwrap_or(stream::DEFAULT_IN_FLIGHT as u32)
    }

    /// Starts the request for one segment of a track on the network `ctx` belongs to.
    fn spawn_piece(
        &self,
        ctx: &ReqCtx,
        versions: &Arc<fetch::RangeVersions>,
        url: &str,
        range: Option<(u64, u64)>,
        seq: usize,
        budget: &Arc<stream::ByteBudget>,
        whole: Option<Arc<fetch::WholeFile>>,
    ) -> JoinHandle<Fetched> {
        let (cx, b, url, versions) = (ctx.clone(), budget.clone(), url.to_string(), versions.clone());
        b.open(seq, range.map(|(_, len)| len));
        self.handle.spawn(async move {
            match (whole, range) {
                (Some(whole), Some(range)) => whole.fetch(&cx, &url, range, MAX_SEGMENT_BYTES, &b, seq, &versions).await,
                _ => fetch::fetch_segment(&cx, &url, range, MAX_SEGMENT_BYTES, &b, seq, &versions).await,
            }
        })
    }

    /// Looks at the segments fetched over mobile data. One that ended in a miss goes back to Wi-Fi without counting as
    /// a retry of the download. After mobile data was refused (or Boost was switched off) every mobile fetch is
    /// stopped, and each such segment goes back to Wi-Fi only after its mobile request has ended: a segment never has
    /// two requests writing into memory for the same place.
    async fn mobile_housekeeping(
        &self,
        id: &str,
        m: &mut StreamBoost,
        window: &mut Window,
        budget: &stream::ByteBudget,
    ) {
        for f in window.0.iter_mut() {
            if f.mobile && f.result.is_none() && f.handle.as_ref().is_some_and(|h| h.is_finished()) {
                if let Some(h) = f.handle.take() {
                    f.result = Some(h.await);
                }
            }
        }
        let (mut refused, mut lost, mut busy) = (false, false, None);
        for f in window.0.iter_mut().filter(|f| f.mobile) {
            let Some(miss) = f.result.as_ref().and_then(mobile_miss) else { continue };
            f.result = None;
            f.mobile = false;
            budget.ask_again(f.seq);
            match miss {
                MobileMiss::Refused => refused = true,
                MobileMiss::Busy(ra) => busy = Some(ra),
                MobileMiss::Lost => lost = true,
            }
        }
        let running = |w: &Window| w.0.iter().filter(|f| f.mobile && f.handle.is_some()).count();
        let now = Instant::now();
        if refused {
            m.off = true;
            m.want = None;
            self.update(id, |rec, _| rec.boost_off = true);
            self.save();
        }
        if let Some(retry_after) = busy {
            m.cap = m.cap.min(running(window)).max(1);
            let wait = if running(window) == 0 {
                MOBILE_BUSY_PAUSE.max(retry_after.unwrap_or_default().min(Duration::from_secs(120)))
            } else {
                MOBILE_LOST_PAUSE
            };
            m.pause_until = Some(m.pause_until.unwrap_or(now).max(now + wait));
        }
        if lost {
            // Slower while connects keep failing: asking a dead line every 5 s helps no one.
            m.pause_until = Some(m.pause_until.unwrap_or(now).max(now + boost::lost_pause(MOBILE_LOST_PAUSE)));
        }
        if refused || !boost::enabled() {
            for f in window.0.iter_mut().filter(|f| f.mobile && f.handle.is_some()) {
                f.stop(budget).await;
            }
        }
    }

    /// Fetches the rest of one track: up to `chunks` requests at once, the segments (as many in memory as
    /// `budget` allows) written strictly in order. `window` holds what an earlier run of the same track had fetched.
    #[allow(clippy::too_many_arguments)]
    async fn run_track(
        self: &Arc<Self>,
        c: &StreamCtx<'_>,
        order: &TrackOrder,
        runs: &mut Vec<TrackRun>,
        keys: &mut HashMap<String, [u8; 16]>,
        clock: &mut StallClock,
        boost: &mut Option<StreamBoost>,
        chunks: u32,
        window: &mut Window,
        budget: &Arc<stream::ByteBudget>,
        room: &mut Room,
        lanes: &mut [StreamLanes; 2],
    ) -> TrackEnd {
        let total = order.len();
        let item = |seq| {
            let (track, index) = order.position(seq);
            &c.tracks[track].items[index]
        };
        // The server may not have this segment: only the rounded duration said that there may be one.
        let optional = |seq| {
            let (track, index) = order.position(seq);
            c.tracks[track].last_optional && index + 1 == c.tracks[track].items.len()
        };
        // Some servers end a stream with a segment that holds nothing. Anywhere else that would be a hole in the video.
        let may_lack = |f: &FetchFail, seq| match f {
            FetchFail::Status(404 | 410, _) => optional(seq),
            FetchFail::Empty => {
                let (track, index) = order.position(seq);
                let track = &c.tracks[track];
                index + 1 == track.items.len() && index > usize::from(track.fmp4)
            }
            _ => false,
        };

        // A proxy change can replace the cached client during a retry wait.
        let Ok(client) = self.client_for_id(c.id) else {
            return TrackEnd::Fatal(Event::Transient { attempts: MAX_ATTEMPTS });
        };
        let mut wifi_ctx = c.ctx.clone();
        wifi_ctx.client = client;
        // One whole file (DASH `SegmentBase`): streamed to disk, not held in memory.
        if total == 1 && item(0).whole_file {
            let ti = order.first;
            let file = runs[ti].file.clone();
            let resp = match wifi_ctx.send(&item(0).url, None).await {
                Ok(r) => r,
                Err(e) => return TrackEnd::Send(e),
            };
            let status = resp.status().as_u16();
            // A 206 is read like a 200 when it is the whole file (issue #168).
            let whole = status == 206 && fetch::whole_body_206(&resp);
            if status == 200 && resp.headers().contains_key(CONTENT_RANGE) {
                return end_of_fail(FetchFail::RangeIgnored);
            }
            if status != 200 && !whole {
                let ra = resp
                    .headers()
                    .get(RETRY_AFTER)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| crate::http_dl::rules::parse_retry_after(Some(v)));
                return TrackEnd::Status(status, ra);
            }
            if fetch::is_page_response(&resp) {
                return end_of_fail(FetchFail::Page);
            }
            let prior_bytes: u64 = runs.iter().enumerate().filter(|(i, _)| *i != ti).map(|(_, r)| r.bytes).sum();
            runs[ti].needs_sync = true;
            let promised = fetch::whole_body_len(&resp);
            let end = match self.stream_body_with_base(c.id, resp, &file, 0, promised, clock, prior_bytes).await {
                Streamed::Done(pos) if pos == 0 || promised.is_some_and(|len| len != pos) => {
                    self.update(c.id, |rec, _| rec.held = prior_bytes);
                    TrackEnd::Broken
                }
                Streamed::Done(pos) => {
                    if let Err(e) = tokio::task::block_in_place(|| file.set_len(pos)) {
                        return TrackEnd::Fatal(io_event(&e, 0));
                    }
                    runs[ti].bytes = pos;
                    runs[ti].last_len = pos;
                    runs[ti].done = 1;
                    let held: u64 = runs.iter().map(|r| r.bytes).sum();
                    let done_sum: usize = runs.iter().map(|r| r.done).sum();
                    self.update(c.id, |rec, _| {
                        rec.held = held;
                        if rec.size.map(|s| s < held).unwrap_or(false) {
                            rec.size = Some(held);
                        }
                        if let Some(s) = rec.stream.as_mut() {
                            s.segments_done = done_sum;
                        }
                    });
                    TrackEnd::Done
                }
                Streamed::Broken(_) => {
                    let held: u64 = runs.iter().map(|r| r.bytes).sum();
                    self.update(c.id, |rec, _| rec.held = held);
                    TrackEnd::Broken
                }
                Streamed::Stalled(_) => {
                    let held: u64 = runs.iter().map(|r| r.bytes).sum();
                    self.update(c.id, |rec, _| rec.held = held);
                    TrackEnd::Stalled
                }
                Streamed::Stopped => TrackEnd::Stopped,
            };
            return match end {
                TrackEnd::Done | TrackEnd::Stalled => self.end_track(c, runs, end),
                _ => end,
            };
        }

        let mut written = order.written(runs);
        let mut next = written + window.0.len();
        let mut biggest_seen = vec![0; runs.len()];
        // Read back from each file when its first segment is written, since a run goes on where an earlier one stopped.
        let mut numbers: Vec<Option<stream::ts::Numbers>> = runs.iter().map(|_| None).collect();
        let [wifi_lanes, mobile_lanes] = lanes;
        wifi_lanes.use_client(wifi_ctx.client.clone());
        let mobile_client = boost.as_ref().filter(|m| !m.off).and_then(|_| self.boost_client(c.id));
        let mobile_available = mobile_client.is_some();
        if let Some(client) = mobile_client {
            mobile_lanes.use_client(client);
        }
        let mut limit = self.update(c.id, |r, _| r.down_limit_bps).unwrap_or(0);
        let start_bytes: u64 = runs.iter().map(|r| r.bytes).sum();
        let mut checkpoint = Checkpoint::new(start_bytes);
        let mut last_report = Instant::now();
        let mut last_space = Instant::now();
        let mut report_held: u64 = runs.iter().map(|r| r.bytes).sum();
        let mut bps_smooth = 0.0_f64;

        // When the stall rule last looked, or a segment was last written.
        let mut looked = Instant::now();
        // When this run last wrote a segment.
        let mut wrote: Option<Instant> = None;
        // The segment next to write: how much of its body was there at the last look, and how much of it the stall clock
        // has counted. Its bytes count as they come in, so a big segment on a slow link is not taken for a dead one.
        let mut front_seen: Option<u64> = None;
        let mut front_counted: u64 = 0;
        let most = chunks.clamp(1, stream::MAX_IN_FLIGHT as u32) as usize;
        // Set when the server refused the stream itself: what has arrived is still written, then the track waits.
        // So does a run that starts within that time, after a stall say.
        let mut refused: Option<u16> = room.resting(Instant::now()).then_some(429);

        loop {
            if self.state_of(c.id) != Some(State::Downloading) {
                return TrackEnd::Stopped;
            }
            if let Some(m) = boost.as_mut() {
                self.mobile_housekeeping(c.id, m, window, budget).await;
            }
            // A segment mobile data gave back can be the next to write while Wi-Fi's slots are taken by later ones. It
            // must start now, so the newest open Wi-Fi requests behind it are stopped and asked again later; the
            // number open never passes the setting. Requests already answered hold no connection and are kept. A server
            // that takes fewer than the setting is not worth that: it may still count the stopped one and refuse the new
            // one, so the segment takes the next request that is free.
            if room.now >= room.most && window.0.front().is_some_and(|f| f.ready(Instant::now())) {
                let open = |f: &Flight| !f.mobile && f.handle.as_ref().is_some_and(|h| !h.is_finished());
                loop {
                    let flying = window.0.iter().filter(|f| open(f)).map(|f| f.weight);
                    if stream::may_start(flying, window.0[0].weight, chunks, stream::in_flight_bytes_cap(chunks)) {
                        break;
                    }
                    let Some(f) = window.0.iter_mut().rev().find(|f| open(f)) else { break };
                    f.stop(budget).await;
                }
            }
            // Segments behind the next one to write are fetched ahead only while that one gets its bytes.
            let quiet = held_up(window, clock.quiet(Instant::now()));
            if quiet >= AHEAD_DROP {
                for f in window.0.iter_mut().filter(|f| !f.mobile).skip(most).filter(|f| f.handle.is_some()) {
                    f.stop(budget).await;
                }
            }
            let ahead = limit == 0 && self.global_down_bps().is_none() && quiet < AHEAD_QUIET;
            let ignored = |f: &Flight| !f.mobile && item(f.seq).range.is_some() && matches!(f.result, Some(Ok(Err(FetchFail::RangeIgnored))));
            if wifi_lanes.whole.is_none() && window.0.iter().any(ignored) {
                wifi_lanes.whole = Some(Default::default());
                for f in window.0.iter_mut().filter(|f| !f.mobile && item(f.seq).range.is_some()) {
                    f.stop(budget).await;
                }
            }
            let whole = wifi_lanes.whole.clone();
            refused = window.settle(room, budget, 0).or(refused);
            // Offline every request fails, which says nothing about a segment: the track ends and the download waits.
            if window.failed().is_some() && !self.is_offline() {
                let plan_expired = c.reused_probe && runs.iter().all(|r| r.done == 0 && r.bytes == 0);
                window.ease_off(room, budget, wrote, Instant::now());
                window.retry_failed(budget, plan_expired, may_lack, Instant::now());
            }
            let now = Instant::now();
            // A speed limit leaves work for fewer requests than the server takes.
            let paced = budget.pace().map_or(usize::MAX, |p| p.requests());
            let slots = room.now.min(paced);
            // The segment next to write is always being fetched, or something that ends by itself is running
            // (`specs/boost-mode`, StreamFront). A request that waits for memory is neither at work nor ends by itself:
            // it waits for this very segment. So it gives its place up and is asked for again later.
            if refused.is_none() && window.open_wifi() >= slots && window.0.front().is_some_and(|f| f.ready(now)) {
                window.free_idle(budget).await;
            }
            // Wi-Fi first: a segment that mobile data gave back, then the next new ones, as many as the setting allows
            // and the server take (the next to write goes first, or the track could never go on). One that waits before its
            // next try holds up nobody behind it. Behind a segment that failed for good nothing starts: the track ends
            // there. Nothing starts at all once the server refused the stream.
            let failed = window.failed();
            for i in 0..failed.unwrap_or(window.0.len()) {
                if refused.is_some() || window.open_wifi() >= slots {
                    break;
                }
                let f = &window.0[i];
                if !f.ready(now) || (i != 0 && whole.is_some() && item(f.seq).range.is_some()) {
                    continue;
                }
                let flying = window.0.iter().filter(|f| !f.mobile && f.handle.is_some()).map(|f| f.weight);
                let place = window.0.iter().take(i).filter(|f| !f.mobile).count();
                if i != 0 && ((place >= most && !ahead) || !stream::may_start(flying, f.weight, chunks, budget.cap())) {
                    break;
                }
                let seq = f.seq;
                let (l, cx) = wifi_lanes.context(&wifi_ctx, window, false, most + 1);
                let handle = self.spawn_piece(cx, &c.versions, &item(seq).url, item(seq).range, seq, budget, whole.clone());
                window.0[i].handle = Some(handle);
                window.0[i].lane = l;
                window.0[i].asked = Instant::now();
            }
            while failed.is_none() && refused.is_none() && next < total && window.open_wifi() < slots {
                if whole.is_some() && item(next).range.is_some() && !window.0.is_empty() {
                    break;
                }
                let weight = stream::segment_weight(item(next).range, biggest_seen[order.position(next).0]);
                let flying = window.0.iter().filter(|f| !f.mobile && f.handle.is_some()).map(|f| f.weight);
                let arrived = window.0.iter().filter(|f| !f.mobile).filter_map(Flight::arrived);
                if !stream::may_open_next(flying, arrived, weight, chunks, budget.cap(), ahead) {
                    break;
                }
                let (l, cx) = wifi_lanes.context(&wifi_ctx, window, false, most + 1);
                let handle = self.spawn_piece(cx, &c.versions, &item(next).url, item(next).range, next, budget, whole.clone());
                window.0.push_back(Flight { seq: next, handle: Some(handle), weight, mobile: false, result: None, lane: l, asked: Instant::now(), tries: 0, gone: 0, after: None });
                next += 1;
            }
            // After a refusal: one more than the server took, when it may have room again. It served the stream since the
            // last one, and something waits for a request.
            if room.now < room.most && failed.is_none() && refused.is_none() && (next < total || window.0.iter().any(|f| f.ready(now))) {
                let now = Instant::now();
                let moving = room.rest_left(now).is_none();
                if room.one_more(window.open_wifi(), moving, now) {
                    continue;
                }
            }
            if let Some(status) = refused.filter(|_| window.0.front().map_or(next < total, Flight::waits)) {
                return TrackEnd::Status(status, room.rest_left(Instant::now()));
            }
            // Mobile data takes the next new segments on top of the Wi-Fi slots.
            if let Some(m) = boost.as_ref() {
                let open = mobile_available
                    && whole.is_none()
                    && !m.off
                    && failed.is_none()
                    && boost::enabled()
                    && m.pause_until.is_none_or(|t| Instant::now() >= t)
                    && boost::network_on()
                    && !boost::cap_hit();
                while open
                    && next < total
                    && window.0.iter().filter(|f| f.mobile).count() < m.cap.min(paced)
                    && !boost::skip_host(&host_lower(&item(next).url))
                {
                    let weight = stream::segment_weight(item(next).range, biggest_seen[order.position(next).0]);
                    let (l, cx) = mobile_lanes.context(&m.ctx, window, true, m.cap.max(1));
                    let handle = self.spawn_piece(cx, &c.versions, &item(next).url, item(next).range, next, budget, None);
                    window.0.push_back(Flight { seq: next, handle: Some(handle), weight, mobile: true, result: None, lane: l, asked: Instant::now(), tries: 0, gone: 0, after: None });
                    next += 1;
                }
            }
            let running_mobile = window.0.iter().filter(|f| f.mobile && f.handle.is_some()).count() as u32;
            let set = self.update(c.id, |rec, live| {
                live.stream_mobile = running_mobile;
                rec.down_limit_bps
            });
            limit = set.unwrap_or(limit);
            if let Some(pace) = budget.pace() { pace.set_limit(limit); }
            // With mobile fetches running, whether mobile data may go on is looked at every half second.
            let front_waits = window.0.front().is_some_and(Flight::waits);
            let front_rests = front_waits && window.0.front().is_some_and(|f| !f.ready(now));
            let slice = if window.0.iter().any(|f| f.mobile && f.handle.is_some()) {
                Duration::from_millis(500)
            } else if front_waits {
                FRONT_WAITS_TICK
            } else {
                STALL_TICK
            };
            let Some(front) = window.0.front_mut() else { break };
            let Some(joined) = front.result.take() else {
                // Any segment that arrives frees its request, so the loop goes round for it (and judges a mobile one).
                let behind = window.got_behind(budget);
                let waiting_since = Instant::now();
                let _ = tokio::time::timeout(slice, window.arrival(room, budget)).await;
                // It has no request while the server gives all it takes to later segments. It waits for those, so their
                // bytes count for the stall clock, which never stands still: when none come, the rule ends them all.
                let came = if front_waits { window.got_behind(budget).saturating_sub(behind) } else { 0 };
                if came > 0 {
                    clock.on_bytes(Instant::now(), came);
                    self.update(c.id, |_, live| live.stalled = false);
                } else if front_rests {
                    // Our own pause between two tries, not silence.
                    clock.excuse(waiting_since.elapsed(), Instant::now());
                }
                let got = budget.got(written);
                let fresh = front_seen.replace(got).map_or(0, |seen| got.saturating_sub(seen));
                if fresh > 0 {
                    clock.on_bytes(Instant::now(), fresh);
                    front_counted += fresh;
                    self.update(c.id, |_, live| live.stalled = false);
                } else if came == 0 && !front_rests && budget.pace().is_some_and(|p| p.waits()) {
                    // Our own speed limit, not silence. A server that is silent while others wait for their turn is found
                    // out by the client's read timeout.
                    clock.excuse(waiting_since.elapsed(), Instant::now());
                }
                // The stall rule counts the bytes of the segment next to write, so it also looks while later segments
                // go on arriving. Bytes that are not written yet never forgive an earlier stall: a server that sends the
                // same first half again and again would get tries without end.
                if looked.elapsed() >= STALL_TICK {
                    looked = Instant::now();
                    let advanced = wrote.is_some_and(|t| t.elapsed() < STALL_WINDOW);
                    if self.check_body_stall(c.id, limit, clock, advanced) {
                        return self.end_track(c, runs, TrackEnd::Stalled);
                    }
                }
                continue;
            };
            looked = Instant::now();
            let (was_mobile, gone) = window.0.pop_front().map_or((false, 0), |f| (f.mobile, f.gone));
            let bytes = match joined {
                Err(_) => return TrackEnd::Broken,
                // Every try in a row said that there is no such segment.
                Ok(Err(f)) if gone >= SEGMENT_RETRIES && may_lack(&f, written) => Vec::new(),
                Ok(Err(f)) => return end_of_fail(f),
                Ok(Ok(b)) => b,
            };
            let (ti, idx) = order.position(written);
            biggest_seen[ti] = biggest_seen[ti].max(bytes.len() as u64);

            // Decrypt (HLS AES-128). The key is fetched once per link and kept in memory only.
            debug_assert_eq!(runs[ti].done, idx);
            let data = match &c.tracks[ti].items[idx].key {
                None => bytes,
                Some(_) if bytes.is_empty() => bytes,
                Some(k) => {
                    let cached = keys.get(&k.uri).copied();
                    let key = match cached {
                        Some(v) => v,
                        None => {
                            let plan_expired = c.reused_probe && runs.iter().all(|r| r.done == 0 && r.bytes == 0);
                            match fetch_key(&wifi_ctx, &k.uri, window, room, budget, plan_expired).await {
                                Ok(v) => {
                                    keys.insert(k.uri.clone(), v);
                                    v
                                }
                                Err(end) => return end,
                            }
                        }
                    };
                    match tokio::task::block_in_place(|| fetch::decrypt_aes128_cbc(&key, &k.iv, bytes)) {
                        Ok(d) => d,
                        Err(_) => return TrackEnd::Fatal(Event::StreamRefused(DlError::StreamUnsupported)),
                    }
                }
            };

            let Some(data) = c.tracks[ti].with_init(idx, data) else {
                return TrackEnd::Fatal(Event::StreamRefused(DlError::StreamUnsupported));
            };
            let role = c.tracks[ti].role;
            let data = if !data.is_empty() && matches!(role, stream::TrackRole::Vtt | stream::TrackRole::Ttml) {
                let text = if role == stream::TrackRole::Vtt {
                    let ends = tokio::task::block_in_place(|| stream::captions::saved_ends(&runs[ti].file, runs[ti].bytes));
                    let Ok((head, tail)) = ends else { return TrackEnd::Broken };
                    stream::captions::part(idx, &data, &head, &tail)
                } else {
                    stream::captions::text(role, idx, &data)
                };
                let Some(text) = text else {
                    return TrackEnd::Fatal(Event::StreamRefused(DlError::StreamUnsupported));
                };
                text
            } else { data };
            let mut data = data;
            let slice = if c.tracks[ti].fmp4 || matches!(role, stream::TrackRole::Vtt | stream::TrackRole::Ttml) {
                &data[..]
            } else {
                let from = data.len() - strip_ts_prefix(&data).len();
                let media = &mut data[from..];
                if stream::ts::whole(media) {
                    let (file, len) = (&runs[ti].file, runs[ti].bytes);
                    let sent = numbers[ti].get_or_insert_with(|| tokio::task::block_in_place(|| stream::ts::Numbers::of(file, len)));
                    sent.go_on(media);
                } else {
                    numbers[ti] = None;
                }
                &data[from..]
            };
            if !data.is_empty() && slice.is_empty() {
                return TrackEnd::Broken;
            }
            let len = slice.len() as u64;
            clock.on_bytes(Instant::now(), len.saturating_sub(front_counted));
            front_seen = None;
            front_counted = 0;
            let pos = runs[ti].bytes;
            runs[ti].needs_sync = true;
            if let Err(e) = tokio::task::block_in_place(|| write_all_at(&runs[ti].file, slice, pos)) {
                let n = self.update(c.id, |_, l| l.attempts).unwrap_or(0);
                self.flush_stream_side(c, runs);
                let ev = io_event(&e, n);
                return if matches!(ev, Event::Transient { .. }) { TrackEnd::Broken } else { TrackEnd::Fatal(ev) };
            }
            runs[ti].bytes += len;
            runs[ti].last_len = len;
            runs[ti].done += 1;
            wrote = Some(Instant::now());
            // Written: its memory goes back to the segments waiting behind it.
            drop(data);
            budget.release(written);
            written += 1;

            let held: u64 = runs.iter().map(|r| r.bytes).sum();
            let done_sum: usize = runs.iter().map(|r| r.done).sum();
            // Revisit the plan only when a track gains its first media segment.
            let clear = (runs[ti].done == c.tracks[ti].init_items + 1).then(|| clear_media(c.tracks, runs));
            let alive = self.update(c.id, |rec, live| {
                if let Some(clear) = clear {
                    rec.clear_stream_media = clear && rec.stream.as_ref().is_some_and(|s| s.kind == StreamKind::Hls);
                }
                if was_mobile {
                    live.mobile_bytes.fetch_add(len, Ordering::Relaxed);
                }
                rec.held = held;
                // The size is an estimate; never show less than what is written.
                if rec.size.map(|s| s < held).unwrap_or(false) {
                    rec.size = Some(held);
                }
                if let Some(s) = rec.stream.as_mut() {
                    s.segments_done = done_sum;
                }
                live.attempts = 0;
                live.denied = 0;
                live.stalled = false;
                rec.state == State::Downloading
            });
            if alive != Some(true) {
                return TrackEnd::Stopped;
            }
            if last_report.elapsed() >= REPORT_EVERY {
                let dt = last_report.elapsed().as_secs_f64().max(0.001);
                let inst = held.saturating_sub(report_held) as f64 / dt;
                bps_smooth = if bps_smooth == 0.0 { inst } else { bps_smooth * 0.6 + inst * 0.4 };
                report_held = held;
                last_report = Instant::now();
                self.update(c.id, |_, live| live.bps = bps_smooth as u64);
            }
            if self.stall_step(c.id, limit, clock) {
                return self.end_track(c, runs, TrackEnd::Stalled);
            }
            // The final size is unknown: stop when the free space drops below the reserve.
            if last_space.elapsed() >= SPACE_CHECK {
                last_space = Instant::now();
                let free = tokio::task::block_in_place(|| free_space(c.folder));
                if !fits(None, 0, free) {
                    return TrackEnd::Fatal(Event::Enospc);
                }
            }
            if checkpoint.due(held, Instant::now()) {
                if let Some(Err(ev)) = self.flush_stream_side(c, runs) {
                    return TrackEnd::Fatal(ev);
                }
            }
        }
        self.end_track(c, runs, TrackEnd::Done)
    }

    /// Saves where every track stands and ends the run of this one with `end`, or with the storage's error when what was
    /// written can't be put there.
    fn end_track(&self, c: &StreamCtx<'_>, runs: &mut [TrackRun], end: TrackEnd) -> TrackEnd {
        match self.flush_stream_side(c, runs) {
            Some(Err(ev)) => TrackEnd::Fatal(ev),
            _ => end,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paused_replacement_requires_a_master_and_clear_media_on_each_track() {
        let mut saved = waiting_record("dl_s", Path::new(".")).stream.unwrap();
        saved.variant_id = plan::media_variant_id("https://cdn.test/video.m3u8?token=old");
        assert!(!saved.has_master_choice());
        saved.variant_id = "hv1saved.ha1default".into();
        assert!(saved.has_master_choice());
        let item = stream::Segment::plain("https://cdn.test/video".into());
        let mut tracks = vec![TrackPlan {
            smooth: None, init_items: 1, role: stream::TrackRole::Main, items: vec![item.clone(), item], fmp4: true, last_optional: false, gaps: vec![],
        }];
        let file = Arc::new(File::open("/dev/null").unwrap());
        let mut runs = vec![TrackRun { needs_sync: false, file: file.clone(), bytes: 1, done: 1, last_len: 1 }];
        assert!(!clear_media(&tracks, &runs));
        runs[0].done = 2;
        runs[0].bytes = 2;
        assert!(clear_media(&tracks, &runs));
        tracks.push(tracks[0].clone());
        runs.push(TrackRun { needs_sync: false, file, bytes: 1, done: 1, last_len: 1 });
        assert!(!clear_media(&tracks, &runs));
        runs[1].done = 2;
        runs[1].bytes = 2;
        tracks[1].items[1].key = Some(stream::SegKey { uri: "https://cdn.test/key".into(), iv: [0; 16] });
        assert!(!clear_media(&tracks, &runs));
    }

    #[test]
    fn relink_confirmation_matches_both_renewal_proofs_and_old_exact_choices() {
        let choice = |video: &str, audio: &str| StreamSpec {
            kind: StreamKind::Hls,
            variant_id: format!("{video}.{audio}"),
            audio_id: Some(audio.to_owned()),
        };
        let id = |prefix: &str, value: char| format!("{prefix}{}", value.to_string().repeat(40));
        let v = id("hv1", 'a');
        let a = id("ha1", 'b');
        let fresh_v = format!("{}~{}", id("hv1", 'c'), id("hs1", 'e'));
        let fresh_a = format!("{}~{}", id("ha1", 'd'), id("hs1", 'f'));
        let old = choice(&v, &a);
        let saved = choice(&format!("{v}~{}", id("hs1", 'e')), &format!("{a}~{}", id("hs1", 'f')));
        assert!(confirms_stream(&old, Some(&saved)));
        assert!(!confirms_stream(&old, Some(&choice(&fresh_v, &fresh_a))));
        assert!(confirms_stream(&saved, Some(&choice(&fresh_v, &fresh_a))));
        assert!(!confirms_stream(&saved, Some(&choice(&fresh_v, &id("ha1", 'c')))));
        assert!(!confirms_stream(&saved, Some(&choice(&id("hv1", 'd'), &fresh_a))));
    }

    #[test]
    fn a_playlist_read_again_counts_only_in_the_same_order() {
        let plan = |urls: &[&str]| vec![TrackPlan {
            smooth: None, init_items: 0, role: stream::TrackRole::Main, items: urls.iter().map(|u| stream::Segment::plain(u.to_string())).collect(), fmp4: false, last_optional: false, gaps: vec![],
        }];
        let old = plan(&["https://a.test/x/1.ts?t=old", "https://a.test/x/2.ts?t=old", "https://a.test/x/3.ts?t=old"]);
        assert!(same_order(&old, &plan(&["https://b.test/y/1.ts?t=new", "https://b.test/y/2.ts?t=new", "https://b.test/y/3.ts?t=new"])));
        assert!(same_order(&old, &plan(&["https://b.test/q", "https://b.test/r", "https://b.test/s"])));
        // The list moved on by one, lost one, or changed places.
        assert!(!same_order(&old, &plan(&["https://a.test/x/2.ts", "https://a.test/x/3.ts", "https://a.test/x/4.ts"])));
        assert!(!same_order(&old, &old[..0]));
        assert!(!same_order(&old, &plan(&["https://a.test/x/1.ts", "https://a.test/x/2.ts"])));
        assert!(!same_order(&old, &plan(&["https://a.test/x/1.ts", "https://a.test/x/3.ts", "https://a.test/x/2.ts"])));
    }

    #[test]
    fn a_relink_pick_confirms_the_restored_stream_without_substitution() {
        let saved = stream::StreamRec {
            kind: StreamKind::Hls, variant_id: "hv1saved.ha1default".into(), audio_id: Some("ha1chosen".into()),
            segments_done: 2, segments_total: 6, chunks: 1,
        };
        let choice = saved.spec();
        assert!(confirms_stream(&saved.spec(), None));
        assert!(confirms_stream(&saved.spec(), Some(&choice)));
        for wrong in [
            StreamSpec { variant_id: "hv1other.ha1default".into(), ..choice.clone() },
            StreamSpec { audio_id: Some("ha1other".into()), ..choice.clone() },
            StreamSpec { audio_id: None, ..choice.clone() },
            StreamSpec { kind: StreamKind::Dash, ..choice.clone() },
        ] {
            assert!(!confirms_stream(&saved.spec(), Some(&wrong)));
        }
        let shuffled = StreamSpec { variant_id: "hv1saved.ha1newdefault".into(), ..choice.clone() };
        assert!(confirms_stream(&saved.spec(), Some(&shuffled)));
        let automatic = StreamSpec { audio_id: None, ..choice.clone() };
        assert!(!confirms_stream(&automatic, Some(&shuffled)));
        let same_track = StreamSpec { audio_id: Some("ha1default".into()), ..shuffled };
        assert!(confirms_stream(&automatic, Some(&same_track)));
        let old = StreamSpec { variant_id: "v1".into(), ..choice.clone() };
        assert!(!confirms_stream(&old, Some(&choice)));
        assert!(confirms_stream(&old, None));
    }

    // The shared gap fixture starts at a public URL. These track tests originate on the local server.
    fn local_track_context(d: &Downloads, url: &str) -> ReqCtx {
        d.update("dl_a", |r, _| r.url = url.to_owned()).unwrap();
        d.req_ctx("dl_a").unwrap()
    }

    #[test]
    fn audio_can_start_beside_video_after_a_large_video_segment() {
        const MIB: u64 = 1024 * 1024;
        let (rt, dir, d, file) = super::super::tests::gap_download("paired_segment_weights");
        rt.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let origin = format!("http://{}", listener.local_addr().unwrap());
            let segment = |path| stream::Segment::plain(format!("{origin}/{path}"));
            let tracks = [
                TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Video, items: vec![segment("v0"), segment("v1")], fmp4: true, last_optional: false, gaps: vec![] },
                TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Audio, items: vec![segment("a0"), segment("a1")], fmp4: true, last_optional: false, gaps: vec![] },
            ];
            let video_started = Arc::new(tokio::sync::Semaphore::new(0));
            let audio_started = Arc::new(tokio::sync::Semaphore::new(0));
            let server = tokio::spawn(async move {
                let mut requests = Vec::new();
                for _ in 0..4 {
                    let (mut socket, _) = listener.accept().await.unwrap();
                    let (video, audio) = (video_started.clone(), audio_started.clone());
                    requests.push(tokio::spawn(async move {
                        let mut request = Vec::new();
                        while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                            let mut buf = [0u8; 1024];
                            let n = socket.read(&mut buf).await.unwrap();
                            assert!(n > 0);
                            request.extend_from_slice(&buf[..n]);
                        }
                        let path = request.split(|&b| b == b' ').nth(1).unwrap();
                        let size = match path {
                            b"/v0" => 12 * MIB,
                            b"/a0" => {
                                video.acquire().await.unwrap().forget();
                                1
                            }
                            b"/v1" => {
                                video.add_permits(1);
                                audio.acquire().await.unwrap().forget();
                                1
                            }
                            b"/a1" => {
                                audio.add_permits(1);
                                1
                            }
                            _ => panic!("unexpected request"),
                        };
                        socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
                        socket.write_all(&vec![0; size as usize]).await.unwrap();
                    }));
                }
                for request in requests {
                    request.await.unwrap();
                }
            });
            let ctx = local_track_context(&d, &tracks[0].items[0].url);
            let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &dir, name: "a.bin", url: &origin, est: None, tracks: &tracks, reused_probe: false };
            let mut runs = [file, File::create(dir.join("sound.part")).unwrap()].into_iter()
                .map(|f| TrackRun { needs_sync: true, file: Arc::new(f), done: 0, bytes: 0, last_len: 0 }).collect::<Vec<_>>();
            let order = TrackOrder::new(0, &tracks, &runs);
            assert_eq!(order.len(), 4);
            // The next video estimate is 12 MiB. Only the 8 MiB audio estimate fits beside it.
            let end = tokio::time::timeout(Duration::from_secs(10), d.run_track(
                &c, &order, &mut runs, &mut HashMap::new(), &mut StallClock::new(Instant::now()), &mut None,
                2, &mut Window(VecDeque::new()), &Arc::new(stream::ByteBudget::new(22 * MIB)), &mut Room::new(2), &mut Default::default(),
            )).await.expect("audio must start while the second video request is open");
            assert!(matches!(end, TrackEnd::Done));
            assert_eq!((runs[0].bytes, runs[1].bytes), (12 * MIB + 1, 2));
            server.await.unwrap();
        });
        rt.shutdown_background();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn another_origin_cannot_clear_audio_retry_after() {
        let (rt, dir, d, file) = super::super::tests::gap_download("audio_retry_after");
        rt.block_on(async {
            let video = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let audio = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let segment = |socket: &TcpListener| stream::Segment::plain(format!("http://{}/one.ts", socket.local_addr().unwrap()));
            let tracks = [
                TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Video, items: vec![segment(&video)], fmp4: false, last_optional: false, gaps: vec![] },
                TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Audio, items: vec![segment(&audio)], fmp4: false, last_optional: false, gaps: vec![] },
            ];
            tokio::spawn(async move {
                let (mut socket, _) = video.accept().await.unwrap();
                socket.read(&mut [0u8; 2048]).await.unwrap();
                tokio::time::sleep(Duration::from_millis(150)).await;
                socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\nabc").await.unwrap();
            });
            let requests = Arc::new(AtomicUsize::new(0));
            let count = requests.clone();
            tokio::spawn(async move {
                while let Ok((mut socket, _)) = audio.accept().await {
                    socket.read(&mut [0u8; 2048]).await.unwrap();
                    count.fetch_add(1, Ordering::SeqCst);
                    socket.write_all(b"HTTP/1.1 429 Busy\r\nRetry-After: 60\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
                }
            });
            let ctx = local_track_context(&d, &tracks[0].items[0].url);
            let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &dir, name: "a.bin", url: &tracks[0].items[0].url, est: None, tracks: &tracks, reused_probe: false };
            let mut runs = [file, File::create(dir.join("sound.part")).unwrap()].into_iter()
                .map(|f| TrackRun { needs_sync: true, file: Arc::new(f), done: 0, bytes: 0, last_len: 0 }).collect::<Vec<_>>();
            let mut room = Room::new(2);
            let mut delayed = false;
            for i in 0..2 {
                let order = TrackOrder::new(i, &tracks, &runs);
                let end = d.run_track(
                    &c, &order, &mut runs, &mut HashMap::new(), &mut StallClock::new(Instant::now()), &mut None,
                    2, &mut Window(VecDeque::new()), &Arc::new(stream::ByteBudget::new(stream::in_flight_bytes_cap(2))), &mut room, &mut Default::default(),
                ).await;
                if matches!(end, TrackEnd::Status(429, Some(left)) if left > Duration::from_secs(50)) {
                    delayed = true;
                    break;
                }
                assert!(matches!(end, TrackEnd::Done));
            }
            assert!(delayed, "the full retry delay must reach the scheduler");
            assert_eq!(requests.load(Ordering::SeqCst), 1, "another origin must not allow an early retry");
            assert_eq!(runs[0].bytes, 3);
            assert_eq!(runs[1].bytes, 0);
        });
        rt.shutdown_background();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn both_tracks_keep_their_own_order_across_uneven_resumes() {
        for video in 0..6 {
            for audio in 0..6 {
                let order = TrackOrder { first: 0, start: [4, 7], left: [video, audio] };
                let mut next = order.start;
                for seq in 0..order.len() {
                    let (lane, idx) = order.position(seq);
                    assert_eq!(idx, next[lane]);
                    next[lane] += 1;
                }
                assert_eq!(next, [4 + video, 7 + audio]);
            }
        }
    }

    #[test]
    fn two_open_stream_requests_never_share_a_lane_and_an_ended_ones_lane_goes_to_the_next() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let open = || rt.spawn(std::future::pending::<Fetched>());
        let ended = || {
            let h = rt.spawn(async { Ok(Vec::new()) as Fetched });
            while !h.is_finished() {
                std::thread::sleep(Duration::from_millis(1));
            }
            h
        };
        let flight = |seq, lane, mobile, handle| Flight { seq, handle, weight: 1, mobile, result: None, lane, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::new());
        assert_eq!(free_lane(&w, false, 3), 0);
        w.0.push_back(flight(0, 0, false, Some(open())));
        w.0.push_back(flight(1, 1, false, Some(open())));
        assert_eq!(free_lane(&w, false, 3), 2, "lanes 0 and 1 are taken");
        // A mobile request and a segment given back by mobile (no request) hold no Wi-Fi lane.
        w.0.push_back(flight(2, 2, true, Some(open())));
        w.0.push_back(flight(3, 2, false, None));
        assert_eq!(free_lane(&w, false, 3), 2);
        assert_eq!(free_lane(&w, true, 2), 0);
        // The request on lane 0 ended: its lane is the next one handed out.
        w.0[0].handle = Some(ended());
        assert_eq!(free_lane(&w, false, 3), 0);
        // Every lane busy: the request shares lane 0.
        w.0[0].handle = Some(open());
        w.0.push_back(flight(4, 2, false, Some(open())));
        assert_eq!(free_lane(&w, false, 3), 0);
        drop(w);
        rt.shutdown_background();
    }

    /// A track can stop (a stall, a broken connection) in the moment a later segment has arrived and nobody has
    /// collected it yet. That one is there: it is kept, not fetched again.
    #[test]
    fn a_segment_that_had_just_arrived_when_the_track_stopped_is_kept() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let arrived = rt.spawn(async { Ok(vec![7u8; 3]) as Fetched });
        while !arrived.is_finished() {
            std::thread::sleep(Duration::from_millis(1));
        }
        let open = rt.spawn(std::future::pending::<Fetched>());
        let flight = |seq, handle| Flight { seq, handle: Some(handle), weight: 1, mobile: false, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::from([flight(0, open), flight(1, arrived)]));
        let budget = stream::ByteBudget::new(1024);
        rt.block_on(w.give_back(0, &budget, &mut Room::new(4)));
        assert_eq!(w.0.len(), 2);
        assert!(w.0.iter().all(|f| f.handle.is_none()));
        assert_eq!(w.0[0].arrived(), None, "an open request ends and is asked for again");
        assert_eq!(w.0[1].arrived(), Some(3), "the bytes that had arrived are gone");
        drop(w);
        rt.shutdown_background();
    }

    /// The connection of the segment next to write breaks when a later one has just been refused with a `Retry-After`.
    /// The time still counts for every request beside the one that is needed.
    #[test]
    fn a_refusal_that_had_just_come_when_the_track_stopped_still_counts() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let refused = rt.spawn(async { Err(FetchFail::Status(429, Some(Duration::from_secs(600)))) as Fetched });
        while !refused.is_finished() {
            std::thread::sleep(Duration::from_millis(1));
        }
        let open = rt.spawn(std::future::pending::<Fetched>());
        let flight = |seq, handle| Flight { seq, handle: Some(handle), weight: 1, mobile: false, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::from([flight(0, open), flight(1, refused)]));
        let (budget, mut room, t0) = (stream::ByteBudget::new(1024), Room::new(4), Instant::now());
        rt.block_on(w.give_back(0, &budget, &mut room));
        assert!(w.0.iter().all(Flight::waits), "both are asked for again");
        assert_eq!(room.now, 1, "only the one that is needed");
        // It arrives, and still no second request starts before the ten minutes are over.
        room.served(Instant::now());
        assert!(!room.one_more(1, true, t0 + Duration::from_secs(599)));
        assert!(room.one_more(1, true, t0 + Duration::from_secs(660)));
        drop(w);
        rt.shutdown_background();
    }

    /// The server refuses later requests with ten minutes while it serves the segment next to write, and then that one
    /// goes silent. It was served after the refusals, so a refusal of its own counts alone. Without a byte it was not.
    #[test]
    fn a_request_that_brought_bytes_and_then_stalled_ends_the_wait_of_older_refusals() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        for (got, rests) in [(10, false), (0, true)] {
            let open = rt.spawn(std::future::pending::<Fetched>());
            let front = Flight { seq: 0, handle: Some(open), weight: 1, mobile: false, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
            let mut w = Window(VecDeque::from([front]));
            let (budget, mut room, t0) = (stream::ByteBudget::new(1024), Room::new(4), Instant::now());
            budget.open(0, None);
            budget.progress(0).unwrap().store(got, Ordering::Relaxed);
            room.refused(1, t0, Some(Duration::from_secs(600)), t0);
            rt.block_on(w.give_back(0, &budget, &mut room));
            assert_eq!(room.rest_left(Instant::now()).is_some(), rests, "{got} bytes came");
        }
        rt.shutdown_background();
    }

    /// The server refused the stream over Wi-Fi with ten minutes while the segment next to write came over mobile data,
    /// and that one stalled. The next run asks nothing over Wi-Fi before the ten minutes are over.
    #[test]
    fn a_new_run_of_a_track_waits_out_the_last_ones_refusal() {
        let (rt, dir, d, file) = super::super::tests::gap_download("stream_rest");
        let Ok(ctx) = d.req_ctx("dl_a") else { panic!("no request context") };
        // Nothing listens there: a request would end the run in another way.
        let items = (0..3).map(|n| stream::Segment::plain(format!("http://127.0.0.1:1/{n}.ts"))).collect();
        let tracks = [TrackPlan { smooth: None, init_items: 0, role: crate::http_dl::stream::TrackRole::Main, items, fmp4: false, last_optional: false, gaps: vec![] }];
        let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &dir, name: "a.bin", url: "http://127.0.0.1:1/index.m3u8", est: None, tracks: &tracks, reused_probe: false };
        let mut runs = vec![TrackRun { needs_sync: true, file: Arc::new(file), done: 0, bytes: 0, last_len: 0 }];
        let (budget, mut room, t0) = (Arc::new(stream::ByteBudget::new(1024)), Room::new(4), Instant::now());
        assert!(room.refused(0, t0, Some(Duration::from_secs(600)), t0));
        let (mut keys, mut clock, mut boost, mut window) = (HashMap::new(), StallClock::new(t0), None, Window(VecDeque::new()));
        let mut lanes = Default::default();
        let end = rt.block_on(d.run_track(
            &c, &TrackOrder::new(0, c.tracks, &runs), &mut runs, &mut keys, &mut clock, &mut boost, 4, &mut window, &budget, &mut room, &mut lanes,
        ));
        assert!(matches!(end, TrackEnd::Status(429, Some(left)) if left > Duration::from_secs(500)), "it asked the server");
        drop(window);
        rt.shutdown_background();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A mobile segment that arrives takes nothing off what the Wi-Fi server counts, so the key isn't asked for again
    /// before a Wi-Fi request has ended.
    #[test]
    fn a_segment_over_mobile_data_that_arrives_makes_no_way_for_a_key() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let mobile = rt.spawn(async { Ok(vec![7u8; 3]) as Fetched });
        while !mobile.is_finished() {
            std::thread::sleep(Duration::from_millis(1));
        }
        let wifi = rt.spawn(async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            Ok(vec![7u8; 3]) as Fetched
        });
        let flight = |seq, mobile, handle| Flight { seq, handle: Some(handle), weight: 1, mobile, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::from([flight(1, true, mobile), flight(2, false, wifi)]));
        let (budget, mut room) = (stream::ByteBudget::new(1024), Room::new(4));
        rt.block_on(w.make_way(&mut room, &budget));
        assert_eq!(w.open_wifi(), 0, "as many Wi-Fi requests as before");
        assert!(w.0.iter().all(|f| f.arrived() == Some(3)), "nothing that arrived is lost");
        drop(w);
        rt.shutdown_background();
    }

    /// A key is refused with ten minutes beside an open request, and then given: the server serves the stream, so the
    /// ten minutes don't count for a later refusal.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_key_that_comes_ends_the_wait_of_older_refusals() {
        let d = dir("hls-key-served");
        let (port, stats) = serve_hls(false).await;
        stats.refuse_key.store(1, Ordering::SeqCst);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/key");
        let Ok((client, _)) = m.scoped_client(&url, false).await else { panic!("no client") };
        let ctx = ReqCtx {
            client,
            asked_password: Default::default(),
            user_agent: None,
            referer: None,
            origin: None,
            cookie: None,
            host_cookies: Vec::new(),
            auth: None,
            origin_host: "127.0.0.1".into(),
            origin_https: false,
            origin_port: None,
        };
        // The open request ends without a byte, so only the key says that the server serves the stream.
        let open = tokio::spawn(async {
            tokio::time::sleep(Duration::from_millis(200)).await;
            Err(FetchFail::Short) as Fetched
        });
        let behind = Flight { seq: 1, handle: Some(open), weight: 1, mobile: false, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::from([behind]));
        let (budget, mut room) = (stream::ByteBudget::new(1024), Room::new(4));
        let key = fetch_key(&ctx, &url, &mut w, &mut room, &budget, false).await;
        assert!(matches!(key, Ok(k) if k == PIECE_KEY));
        assert_eq!(stats.refused.load(Ordering::SeqCst), 1, "the key was not refused");
        assert_eq!(room.rest_left(Instant::now()), None, "the refusal still counts");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_segment_over_mobile_data_is_never_held_up_by_the_ones_over_wifi() {
        let flight = |seq, mobile| Flight { seq, handle: None, weight: 1, mobile, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let w = Window(VecDeque::from([flight(0, true), flight(1, false), flight(2, false)]));
        assert_eq!(held_up(&w, AHEAD_DROP), Duration::ZERO);
        let w = Window(VecDeque::from([flight(0, false), flight(1, true)]));
        assert_eq!(held_up(&w, AHEAD_DROP), AHEAD_DROP);
    }

    #[test]
    fn stream_errors_map_to_download_errors() {
        assert_eq!(stream_dl_error(StreamError::Protected), DlError::StreamProtected);
        assert_eq!(stream_dl_error(StreamError::Live), DlError::StreamLive);
        assert_eq!(stream_dl_error(StreamError::Unsupported), DlError::StreamUnsupported);
        assert_eq!(
            error_message(DlError::StreamProtected, None),
            "This stream is protected. Maglev can't save it."
        );
        assert_eq!(error_message(DlError::MuxFailed, None), "Couldn't join the video and audio. Try again.");
    }

    #[test]
    fn failed_requests_map_to_probe_failures() {
        let st = |s| ResolveFail::Fetch(FetchFail::Status(s, None));
        assert!(matches!(probe_fail_of(st(401), "h"), ProbeFail::Auth(401)));
        assert!(matches!(probe_fail_of(st(403), "h"), ProbeFail::Refused(403)));
        assert!(matches!(probe_fail_of(st(404), "h"), ProbeFail::Status(404, None)));
        let ra = Duration::from_secs(7);
        assert!(matches!(
            probe_fail_of(ResolveFail::Fetch(FetchFail::Status(429, Some(ra))), "h"),
            ProbeFail::Status(429, Some(d)) if d == ra
        ));
        assert!(matches!(probe_fail_of(ResolveFail::Fetch(FetchFail::TooBig), "h"), ProbeFail::Stream(StreamError::Unsupported)));
        assert!(matches!(probe_fail_of(ResolveFail::Fetch(FetchFail::Short), "h"), ProbeFail::Net));
        assert!(matches!(probe_fail_of(ResolveFail::Stream(StreamError::Live), "h"), ProbeFail::Stream(StreamError::Live)));
    }

    fn dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-stream-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn waiting_record(id: &str, folder: &Path) -> DlRecord {
        DlRecord {
            id: id.into(),
            url: "https://x.test/index.m3u8".into(),
            name: "Film 1080p.mp4".into(),
            folder: folder.to_string_lossy().into_owned(),
            state: State::Verifying,
            mux_needed: true,
            size: Some(100),
            stream: Some(StreamRec {
                kind: crate::http_dl::stream::StreamKind::Hls,
                variant_id: "v1".into(),
                audio_id: None,
                segments_done: 9,
                segments_total: 9,
                chunks: 6,
            }),
            ..DlRecord::default()
        }
    }

    #[test]
    fn completed_whole_file_track_is_saved_before_the_next_track() {
        use super::super::tests::gap_download;
        let (rt, dir, d, first_file) = gap_download("whole_track_checkpoint");
        let second_file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("second.part")).unwrap();
        let (port, _) = rt.block_on(serve_file(128 * 1024, 5, true));
        let item = stream::Segment { url: format!("http://127.0.0.1:{port}/file.mp4"), range: None, key: None, whole_file: true };
        let tracks = [
            TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Video, items: vec![item.clone()], fmp4: true, last_optional: false, gaps: vec![] },
            TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Audio, items: vec![item], fmp4: true, last_optional: false, gaps: vec![] },
        ];
        let ctx = local_track_context(&d, &tracks[0].items[0].url);
        let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &dir, name: "a.bin", url: &tracks[0].items[0].url, est: None, tracks: &tracks, reused_probe: false };
        let mut runs = vec![
            TrackRun { needs_sync: false, file: Arc::new(first_file), done: 0, bytes: 0, last_len: 0 },
            TrackRun { needs_sync: false, file: Arc::new(second_file), done: 0, bytes: 0, last_len: 0 },
        ];
        let budget = Arc::new(stream::ByteBudget::new(1024));
        let mut room = Room::new(1);
        let mut keys = HashMap::new();
        let mut clock = StallClock::new(Instant::now());
        let mut boost = None;
        let mut window = Window(VecDeque::new());
        let mut lanes = Default::default();
        let end = rt.block_on(d.run_track(&c, &TrackOrder::new(0, c.tracks, &runs), &mut runs, &mut keys, &mut clock, &mut boost, 1, &mut window, &budget, &mut room, &mut lanes));
        assert!(matches!(end, TrackEnd::Done));
        let side = Sidecar::load(&sidecar_path(&dir, "a.bin")).unwrap().stream.unwrap();
        assert_eq!((side.tracks[0].done, side.tracks[0].bytes), (1, 128 * 1024));
        assert_eq!((side.tracks[1].done, side.tracks[1].bytes), (0, 0));
        assert_eq!(plan::resume_point(Some(&side.tracks[0]), 1, runs[0].file.metadata().unwrap().len()), (1, 128 * 1024));
        rt.shutdown_background();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_an_unchanged_track_with_a_successful_sync_can_skip_its_next_barrier() {
        use super::super::tests::{gap_download, STALE_URL};
        let (_rt, dir, d, file) = gap_download("stream_checkpoint");
        let Ok(ctx) = d.req_ctx("dl_a") else { panic!("no request context") };
        let tracks = [TrackPlan { smooth: None, init_items: 0, role: crate::http_dl::stream::TrackRole::Main, items: vec![], fmp4: false, last_optional: false, gaps: vec![] }];
        let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &dir, name: "a.bin", url: STALE_URL, est: Some(1000), tracks: &tracks, reused_probe: false };
        let mut runs = [TrackRun { needs_sync: true, file: Arc::new(file), done: 3, bytes: 300, last_len: 100 }];
        d.sync_unsupported_test.store(true, Ordering::Relaxed);
        assert!(matches!(d.flush_stream_side(&c, &mut runs), Some(Ok(Ok(())))));
        assert!(runs[0].needs_sync);
        d.sync_unsupported_test.store(false, Ordering::Relaxed);
        assert!(matches!(d.flush_stream_side(&c, &mut runs), Some(Ok(Ok(())))));
        assert!(!runs[0].needs_sync);
        *d.sync_fails_test.lock() = Some(libc::EIO);
        assert!(matches!(d.flush_stream_side(&c, &mut runs), Some(Ok(Ok(())))));
        runs[0].needs_sync = true;
        assert!(matches!(d.flush_stream_side(&c, &mut runs), Some(Err(_))));
        assert!(runs[0].needs_sync);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A stream's periodic write is flushed with the list unlocked: a pause, a removal or the shutdown in that gap wins,
    // and the older track counts never land after it.
    #[test]
    fn a_stream_flush_never_lands_over_what_an_event_wrote_in_its_gap() {
        use super::super::tests::{flush_across_gap, gap_download, GAP_EVENTS, STALE_URL};
        for event in GAP_EVENTS {
            let (rt, dir, d, file) = gap_download("gap_stream");
            let d2 = d.clone();
            let folder = dir.clone();
            flush_across_gap(&rt, &dir, &d, event, move || {
                let Ok(ctx) = d2.req_ctx("dl_a") else { panic!("no request context") };
                let tracks = [TrackPlan { smooth: None, init_items: 0, role: crate::http_dl::stream::TrackRole::Main, items: vec![], fmp4: false, last_optional: false, gaps: vec![] }];
                let c = StreamCtx { ranged: false, versions: Default::default(), id: "dl_a", ctx: &ctx, folder: &folder, name: "a.bin", url: STALE_URL, est: Some(1000), tracks: &tracks, reused_probe: false };
                let mut runs = [TrackRun { needs_sync: true, file: Arc::new(file), done: 3, bytes: 300, last_len: 100 }];
                d2.flush_stream_side(&c, &mut runs);
            });
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    fn manager_with(rt: &tokio::runtime::Runtime, d: &Path, recs: Vec<DlRecord>) -> Arc<Downloads> {
        let file = StoreFile { version: 1, downloads: recs };
        std::fs::write(d.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
        Downloads::build(rt.handle().clone(), None, d, d, None, vec![])
    }

    #[test]
    fn a_restart_keeps_the_wait_for_the_join() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("restore");
        let m = manager_with(&rt, &d, vec![waiting_record("dl_s", &d)]);
        assert_eq!(m.state_of("dl_s"), Some(State::Verifying));
        let snap = m.snapshots();
        assert_eq!(snap[0]["state"], "verifying");
        assert_eq!(snap[0]["mux_needed"], true);
        assert_eq!(snap[0]["stream"]["kind"], "hls");
        assert_eq!(snap[0]["stream"]["segments_total"], 9);
        assert_eq!(snap[0]["resumable"], true);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_good_join_finishes_and_removes_the_parts() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("join-ok");
        let m = manager_with(&rt, &d, vec![waiting_record("dl_s", &d)]);
        std::fs::write(d.join("Film 1080p.mp4.video.part"), b"v").unwrap();
        std::fs::write(d.join("Film 1080p.mp4.audio.part"), b"a").unwrap();
        record_pair(&waiting_record("dl_s", &d));
        std::fs::write(d.join("Film 1080p.mp4"), b"joined!").unwrap();
        m.finish_mux("dl_s", true, None).unwrap();
        assert_eq!(m.state_of("dl_s"), Some(State::Finished));
        assert!(!d.join("Film 1080p.mp4.video.part").exists());
        assert!(!d.join("Film 1080p.mp4.audio.part").exists());
        assert_eq!(std::fs::read(d.join("Film 1080p.mp4")).unwrap(), b"joined!");
        let snap = m.snapshots();
        assert_eq!(snap[0]["size"], 7);
        assert_eq!(snap[0]["mux_needed"], false);
        let _ = std::fs::remove_dir_all(&d);
    }

    // A stream that waited for its folder can find another app's file at the name of a part.
    #[test]
    fn a_part_without_a_record_is_another_apps_and_stays() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("foreign-part");
        let m = manager_with(&rt, &d, vec![waiting_record("dl_s", &d)]);
        let name = || "Film 1080p.mp4".to_string();
        assert!(matches!(m.free_stream_name("dl_s", &d, name()), Ok(n) if n == name()));
        let theirs = d.join("Film 1080p.mp4.audio.part");
        std::fs::write(&theirs, b"theirs").unwrap();
        let empty = d.join("Film 1080p (1).mp4.video.part");
        std::fs::write(&empty, b"").unwrap();
        assert!(matches!(m.free_stream_name("dl_s", &d, name()), Ok(n) if n == "Film 1080p (2).mp4"));
        assert_eq!(m.snapshots()[0]["name"], "Film 1080p (2).mp4");
        assert_eq!(std::fs::metadata(empty).unwrap().len(), 0);
        assert_eq!(std::fs::read(&theirs).unwrap(), b"theirs");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_failed_join_is_mux_failed_and_retry_only_joins_again() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("join-bad");
        let mut record = serde_json::to_value(waiting_record("dl_s", &d)).unwrap();
        record["mux_language"] = json!("fr-CA");
        let m = manager_with(&rt, &d, vec![serde_json::from_value(record).unwrap()]);
        assert_eq!(m.snapshots()[0]["mux_language"], "fr-CA");
        std::fs::write(d.join("Film 1080p.mp4.video.part"), b"v").unwrap();
        m.finish_mux("dl_s", false, Some("Not enough space. Free up some storage, then try again.")).unwrap();
        assert_eq!(m.state_of("dl_s"), Some(State::Error(DlError::MuxFailed)));
        let snap = m.snapshots();
        assert_eq!(snap[0]["error"]["code"], "MUX_FAILED");
        // Kotlin's words reach the card: they say why, and what to do.
        assert_eq!(snap[0]["error"]["message"], "Not enough space. Free up some storage, then try again.");
        // The parts stay for the retry.
        assert!(d.join("Film 1080p.mp4.video.part").exists());
        m.retry("dl_s").unwrap();
        assert_eq!(m.state_of("dl_s"), Some(State::Verifying));
        assert_eq!(m.snapshots()[0]["mux_needed"], true);
        assert_eq!(m.snapshots()[0]["mux_language"], "fr-CA");
        // Without a reason there is still one plain line.
        m.finish_mux("dl_s", false, None).unwrap();
        assert_eq!(m.snapshots()[0]["error"]["message"], "Couldn't join the video and audio. Try again.");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_rewrap_that_was_not_tried_keeps_its_stream_for_retry_and_makes_no_ts() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-stopped");
        let part = d.join("Film 1080p.mp4.part");
        std::fs::write(&part, b"transport stream").unwrap();
        let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &d)]);
        let words = "Maglev closed 3 times while finishing this file. What was downloaded is kept. Try again.";
        m.stop_mux("dl_r", words).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Error(DlError::MuxFailed)));
        let snap = m.snapshots();
        assert_eq!(snap[0]["error"]["code"], "MUX_FAILED");
        assert_eq!(snap[0]["error"]["message"], words);
        assert_eq!(snap[0]["name"], "Film 1080p.mp4");
        assert!(part.exists());
        assert!(!d.join("Film 1080p.ts").exists());
        // It isn't waiting any more, and a download that is gone has nothing to stop.
        assert_eq!(m.stop_mux("dl_r", words).unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(m.stop_mux("dl_nope", words).unwrap_err().code, ErrorCode::NotFound);
        // Retry waits for the rewrap again, and this time it works.
        m.retry("dl_r").unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Verifying));
        let snap = m.snapshots();
        assert_eq!((snap[0]["mux_needed"].clone(), snap[0]["remux_to_mp4"].clone()), (true.into(), true.into()));
        std::fs::write(d.join("Film 1080p.mp4"), b"real mp4").unwrap();
        m.finish_mux("dl_r", true, None).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        let _ = std::fs::remove_dir_all(&d);
    }

    fn rewrap_record(id: &str, folder: &Path) -> DlRecord {
        DlRecord { remux_to_mp4: true, ..waiting_record(id, folder) }
    }

    #[test]
    fn a_rewrap_waits_through_a_restart_then_finishes_as_the_mp4() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-ok");
        let part = d.join("Film 1080p.mp4.part");
        std::fs::write(&part, b"transport stream").unwrap();
        let rec = rewrap_record("dl_r", &d);
        let file = File::open(&part).unwrap();
        let bytes = file.metadata().unwrap().len();
        let mut sc = Sidecar::new(&rec.url, &rec.name, None, None);
        sc.stream = Some(StreamSide { ranged: None, tracks: vec![TrackSide { done: 1, total: 1, bytes, last_len: Some(bytes) }] });
        sc.stream_files.push((format!("{}.part", rec.name), publication::identity(&file).unwrap()));
        sc.save(&sidecar_path(&d, &rec.name)).unwrap();
        let m = manager_with(&rt, &d, vec![rec]);
        let snap = m.snapshots();
        assert_eq!((snap[0]["mux_needed"].clone(), snap[0]["remux_to_mp4"].clone()), (true.into(), true.into()));
        // Android closed the app mid-rewrap: the wait is still there and the rewrap runs again.
        m.shutdown();
        drop(m);
        let m = Downloads::build(rt.handle().clone(), None, &d, &d, None, vec![]);
        assert_eq!(m.state_of("dl_r"), Some(State::Verifying));
        assert_eq!(m.snapshots()[0]["mux_needed"], true);
        std::fs::write(d.join("Film 1080p.mp4"), b"real mp4").unwrap();
        m.finish_mux("dl_r", true, None).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        assert!(!part.exists());
        let snap = m.snapshots();
        assert_eq!((snap[0]["name"].clone(), snap[0]["size"].clone()), ("Film 1080p.mp4".into(), 8.into()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_legacy_rewrap_finishes_without_deleting_unproven_files() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-legacy");
        let rec = rewrap_record("dl_r", &d);
        let part = part_path(&d, &rec.name);
        std::fs::write(&part, b"transport stream").unwrap();
        let mut sc = Sidecar::new(&rec.url, &rec.name, None, None);
        sc.stream = Some(StreamSide { ranged: None, tracks: vec![TrackSide { done: 1, total: 1, bytes: 16, last_len: Some(16) }] });
        let side = sidecar_path(&d, &rec.name);
        sc.save(&side).unwrap();
        let m = manager_with(&rt, &d, vec![rec]);
        std::fs::write(d.join("Film 1080p.mp4"), b"real mp4").unwrap();
        m.finish_mux("dl_r", true, None).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        assert_eq!(std::fs::read(&part).unwrap(), b"transport stream");
        assert_eq!(Sidecar::load(&side), Some(sc));
        assert!(m.snapshots()[0]["notice"].as_str().unwrap().contains("temporary files"));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_failed_rewrap_finishes_as_the_ts_and_never_fails() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-ts");
        let part = d.join("Film 1080p.mp4.part");
        std::fs::write(&part, b"transport stream").unwrap();
        // A file of the same name is already there: the kept stream takes a free name, never overwrites.
        std::fs::write(d.join("Film 1080p.ts"), b"older").unwrap();
        let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &d)]);
        m.finish_mux("dl_r", false, Some("This video and sound can't be joined into one file.")).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        let snap = m.snapshots();
        assert_eq!(snap[0]["name"], "Film 1080p (1).ts");
        assert!(snap[0]["error"].is_null());
        assert_eq!(snap[0]["mux_needed"], false);
        assert_eq!(snap[0]["remux_to_mp4"], false);
        assert_eq!(snap[0]["size"], 16);
        assert!(!part.exists());
        assert_eq!(std::fs::read(d.join("Film 1080p (1).ts")).unwrap(), b"transport stream");
        assert_eq!(std::fs::read(d.join("Film 1080p.ts")).unwrap(), b"older");
        // A late second report changes nothing, and Retry has no failure to repeat.
        assert_eq!(m.finish_mux("dl_r", false, None).unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        // The finish was saved: a restart finds the `.ts`, not a wait for the rewrap.
        m.shutdown();
        drop(m);
        let m = Downloads::build(rt.handle().clone(), None, &d, &d, None, vec![]);
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        assert_eq!(m.snapshots()[0]["name"], "Film 1080p (1).ts");
        let _ = std::fs::remove_dir_all(&d);
    }

    // Without the access no new file can be made, the `.ts` neither. That says nothing about the stream, which stays an MP4.
    #[test]
    fn a_rewrap_in_a_folder_android_closed_waits_and_does_not_become_a_ts() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-closed");
        let folder = d.join("Films");
        std::fs::create_dir_all(&folder).unwrap();
        let part = folder.join("Film 1080p.mp4.part");
        std::fs::write(&part, b"transport stream").unwrap();
        let shared = crate::folder_access::tests::Shared::new(&folder);
        let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &folder)]);
        if shared.close() {
            m.finish_mux("dl_r", false, Some("no new file")).unwrap();
            assert_eq!(m.state_of("dl_r"), Some(State::Paused(PauseReason::Storage)));
            let snap = m.snapshots();
            assert_eq!((snap[0]["name"].clone(), snap[0]["remux_to_mp4"].clone()), ("Film 1080p.mp4".into(), true.into()));
            assert!(part.exists());
        }
        drop(shared);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn failed_rewrap_skips_an_active_name_and_companion_files() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-occupied");
        std::fs::write(d.join("Film 1080p.mp4.part"), b"transport stream").unwrap();
        std::fs::write(d.join("Film 1080p (1).ts.part"), b"other partial").unwrap();
        std::fs::write(d.join("Film 1080p (2).ts.maglev-dl.json"), b"other checkpoint").unwrap();
        let active = DlRecord { name: "Film 1080p.ts".into(), state: State::Queued, ..waiting_record("dl_other", &d) };
        let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &d), active]);
        m.finish_mux("dl_r", false, None).unwrap();

        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        assert_eq!(std::fs::read(d.join("Film 1080p (3).ts")).unwrap(), b"transport stream");
        assert!(!d.join("Film 1080p.ts").exists());
        assert_eq!(std::fs::read(d.join("Film 1080p (1).ts.part")).unwrap(), b"other partial");
        assert_eq!(std::fs::read(d.join("Film 1080p (2).ts.maglev-dl.json")).unwrap(), b"other checkpoint");
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_rewrap_rejects_a_part_that_replaced_its_saved_file() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        for fallback_already_saved in [false, true] {
            let d = dir("rewrap-substituted");
            let part = d.join("Film 1080p.mp4.part");
            let original = d.join("original.part");
            std::fs::write(&original, b"transport stream").unwrap();
            std::fs::write(&part, b"substitute").unwrap();
            let identity = publication::identity(&std::fs::File::open(&original).unwrap()).unwrap();
            let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &d)]);
            m.update("dl_r", |r, _| {
                if fallback_already_saved {
                    r.ts_fallback = Some("Film 1080p.ts".into());
                    r.ts_fallback_identity = Some(identity);
                } else {
                    r.part_identity = Some(identity);
                }
            }).unwrap();

            m.finish_mux("dl_r", false, None).unwrap();

            assert_eq!(m.state_of("dl_r"), Some(State::Error(DlError::MuxFailed)));
            assert_eq!(m.update("dl_r", |r, _| (r.part_identity, r.ts_fallback_identity)),
                Some(((!fallback_already_saved).then_some(identity), fallback_already_saved.then_some(identity))));
            assert_eq!(std::fs::read(&part).unwrap(), b"substitute");
            assert_eq!(std::fs::read(&original).unwrap(), b"transport stream");
            assert!(!d.join("Film 1080p.ts").exists());
            std::fs::remove_dir_all(&d).unwrap();
        }
    }

    #[test]
    fn a_rewrap_whose_download_is_gone_fails_like_a_join() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-gone");
        let m = manager_with(&rt, &d, vec![rewrap_record("dl_r", &d)]);
        m.finish_mux("dl_r", false, Some("A downloaded part is missing")).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Error(DlError::MuxFailed)));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn android_closing_maglev_between_the_ts_rename_and_the_save_still_finishes_the_ts() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-killed");
        // Saved: still waiting, with the `.ts` name chosen. On disk: the part already renamed to it.
        let rec = DlRecord { ts_fallback: Some("Film 1080p.ts".into()), ..rewrap_record("dl_r", &d) };
        std::fs::write(d.join("Film 1080p.ts"), b"transport stream").unwrap();
        let m = manager_with(&rt, &d, vec![rec]);
        assert_eq!(m.state_of("dl_r"), Some(State::Verifying));
        // The next start rewraps again, finds no part, and says so.
        m.finish_mux("dl_r", false, Some("A downloaded part is missing")).unwrap();
        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        let snap = m.snapshots();
        assert_eq!((snap[0]["name"].clone(), snap[0]["size"].clone()), ("Film 1080p.ts".into(), 16.into()));
        assert!(snap[0]["error"].is_null());
        assert_eq!(std::fs::read(d.join("Film 1080p.ts")).unwrap(), b"transport stream");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_restarted_fallback_recovers_its_numbered_output_after_a_late_collision() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("rewrap-killed-numbered");
        let wanted = "Film 1080p.ts";
        let published = "Film 1080p (1).ts";
        std::fs::write(d.join(wanted), b"competitor").unwrap();
        std::fs::write(d.join(published), b"transport stream").unwrap();
        let identity = publication::identity(&std::fs::File::open(d.join(published)).unwrap()).unwrap();
        let rec = DlRecord {
            ts_fallback: Some(wanted.into()),
            ts_fallback_identity: Some(identity),
            ..rewrap_record("dl_r", &d)
        };
        let m = manager_with(&rt, &d, vec![rec]);
        m.finish_mux("dl_r", false, None).unwrap();

        assert_eq!(m.state_of("dl_r"), Some(State::Finished));
        assert_eq!(m.snapshots()[0]["name"], published);
        assert_eq!(std::fs::read(d.join(wanted)).unwrap(), b"competitor");
        assert_eq!(std::fs::read(d.join(published)).unwrap(), b"transport stream");
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_record_from_before_the_rewrap_still_finishes_as_ts() {
        let d = dir("rewrap-old");
        // A stream download saved by an older build: no `remux_to_mp4` field, a `.ts` name, verifying without a wait.
        let old = r#"{"version":1,"downloads":[{"id":"dl_o","url":"https://x.test/index.m3u8","name":"Clip 720p.ts",
            "folder":"FOLDER_HERE","state":"Verifying","mux_needed":false,
            "stream":{"kind":"hls","variant_id":"v1","audio_id":null,"segments_done":3,"segments_total":3}}]}"#;
        let file: StoreFile = serde_json::from_str(&old.replace("FOLDER_HERE", &d.to_string_lossy())).unwrap();
        assert!(!file.downloads[0].remux_to_mp4);
        assert!(!file.downloads[0].mux_needed);
        // Its finish is the plain rename: the name keeps `.ts`.
        let mut rec = file.downloads[0].clone();
        std::fs::write(d.join("Clip 720p.ts.part"), b"ts").unwrap();
        crate::http_dl::driver::finish_files(&mut rec).unwrap();
        assert_eq!(rec.name, "Clip 720p.ts");
        assert!(d.join("Clip 720p.ts").exists());
        // The fallback name works for a name in any script, and for one without the `.mp4` ending.
        assert_eq!(crate::http_dl::driver::ts_name("映画 1080p.mp4"), "映画 1080p.ts");
        assert_eq!(crate::http_dl::driver::ts_name("Clip.MP4"), "Clip.ts");
        assert_eq!(crate::http_dl::driver::ts_name("Clip"), "Clip.ts");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn finish_mux_refuses_a_download_that_is_not_waiting() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("join-state");
        let mut done = waiting_record("dl_s", &d);
        done.state = State::Finished;
        done.mux_needed = false;
        let m = manager_with(&rt, &d, vec![done]);
        assert_eq!(m.finish_mux("dl_s", true, None).unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(m.finish_mux("dl_nope", true, None).unwrap_err().code, ErrorCode::NotFound);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn finish_mux_guards_pending_layout_and_rejects_a_removed_downloads_late_callback() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let d = dir("join-guard");
        let mut ordinary = waiting_record("ordinary", &d);
        ordinary.mux_needed = false;
        let m = manager_with(&rt, &d, vec![ordinary, waiting_record("removed", &d), waiting_record("pending", &d)]);
        m.update("ordinary", |r, _| r.state = State::Verifying).unwrap();
        for ok in [true, false] {
            assert_eq!(m.finish_mux("ordinary", ok, None).unwrap_err().code, ErrorCode::InvalidState);
            assert_eq!(m.state_of("ordinary"), Some(State::Verifying));
        }
        m.remove("removed", false).unwrap();
        // Kotlin must receive failure for both late callbacks so a just-created output is cleaned up.
        for ok in [true, false] {
            assert_eq!(m.finish_mux("removed", ok, None).unwrap_err().code, ErrorCode::NotFound);
        }
        m.finish_mux("pending", false, None).unwrap();
        assert_eq!(m.state_of("pending"), Some(State::Error(DlError::MuxFailed)));
        assert_eq!(m.finish_mux("pending", false, None).unwrap_err().code, ErrorCode::InvalidState);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn uncheckpointed_stream_rolls_back_only_its_own_empty_files() {
        let d = dir("rollback-track");
        let mut created = FreshParts::default();
        let own = d.join("mine.video.part");
        let swapped = d.join("mine.audio.part");
        for path in [&own, &swapped] {
            let file = File::create(path).unwrap();
            created.0.push((path.clone(), publication::identity(&file).unwrap()));
        }
        std::fs::rename(&swapped, d.join("moved")).unwrap();
        File::create(&swapped).unwrap();
        drop(created);
        assert!(!own.exists());
        assert!(swapped.exists());
        let _ = std::fs::remove_dir_all(d);
    }

    fn record_pair(rec: &DlRecord) {
        let d = Path::new(&rec.folder);
        let mut sc = Sidecar::new(&rec.url, &rec.name, None, None);
        let track = TrackSide { done: 1, total: 1, bytes: 1, last_len: Some(1) };
        sc.stream = Some(StreamSide { ranged: None, tracks: vec![track.clone(), track] });
        for suffix in [".video.part", ".audio.part"] {
            let name = format!("{}{suffix}", rec.name);
            let file = File::open(d.join(&name)).unwrap();
            sc.stream_files.push((name, publication::identity(&file).unwrap()));
        }
        sc.save(&sidecar_path(d, &rec.name)).unwrap();
    }

    #[test]
    fn removing_a_stream_deletes_only_recorded_parts() {
        let d = dir("remove");
        let rec = waiting_record("dl_s", &d);
        let video = d.join("Film 1080p.mp4.video.part");
        let audio = d.join("Film 1080p.mp4.audio.part");
        let mux = d.join("Film 1080p.mp4.mux.tmp");
        for path in [&video, &audio, &mux] {
            std::fs::write(path, b"x").unwrap();
        }
        delete_partial(&rec);
        assert!(!delete_files(&rec, true, false));
        for path in [&video, &audio, &mux] { assert_eq!(std::fs::read(path).unwrap(), b"x"); }
        record_pair(&rec);
        let path = sidecar_path(&d, &rec.name);
        for mismatch in ["url", "origin", "name"] {
            let mut sc = Sidecar::load(&path).unwrap();
            match mismatch {
                "url" => sc.url = "https://other.test/a".into(),
                "origin" => sc.origin = Some("other".into()),
                _ => sc.name = "other".into(),
            }
            sc.save(&path).unwrap();
            assert!(files::stream_checkpoint(&rec).is_none());
            delete_partial(&rec);
            assert!(!delete_files(&rec, true, false));
            assert_eq!(Sidecar::load(&path).unwrap(), sc);
            record_pair(&rec);
        }
        delete_files(&rec, false, false);
        assert!(video.exists());
        std::fs::rename(&audio, d.join("moved")).unwrap();
        std::fs::write(&audio, b"replacement").unwrap();
        assert!(!delete_files(&rec, true, false));
        assert!(!video.exists());
        assert_eq!(std::fs::read(&audio).unwrap(), b"replacement");
        assert_eq!(std::fs::read(&mux).unwrap(), b"x");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn strip_ts_prefix_drops_disguised_header_and_keeps_clean_segments() {
        let mut ts = vec![0xFFu8; TS_PACKET_LEN * 3];
        ts[0] = TS_SYNC_BYTE;
        ts[TS_PACKET_LEN] = TS_SYNC_BYTE;
        ts[TS_PACKET_LEN * 2] = TS_SYNC_BYTE;
        assert_eq!(strip_ts_prefix(&ts), ts.as_slice());

        // 70-byte PNG prefix (including a 0x47 byte inside the PNG header at index 3) + 3 TS packets.
        let mut disguised = vec![0u8; 70];
        disguised[..4].copy_from_slice(b"\x89PNG");
        disguised.extend_from_slice(&ts);
        assert_eq!(strip_ts_prefix(&disguised), ts.as_slice());

        // A GIF starts with 'G', which is the sync byte itself.
        // A header as long as one or more packets looks like them.
        for len in [43, TS_PACKET_LEN, TS_PACKET_LEN * 3] {
            let mut gif = b"GIF89a".to_vec();
            gif.resize(len, 0x3B);
            gif.extend_from_slice(&ts);
            assert_eq!(strip_ts_prefix(&gif), ts.as_slice(), "{len}");
        }

        // A clean stream with a damaged second packet keeps every packet.
        let mut damaged = ts.repeat(3);
        damaged[TS_PACKET_LEN] = 0;
        assert_eq!(strip_ts_prefix(&damaged), damaged.as_slice());

        // Without 3-packet sync, bytes are left untouched.
        let raw = b"\x89PNGnot-a-ts-stream".to_vec();
        assert_eq!(strip_ts_prefix(&raw), raw.as_slice());

        // Accidental 0x47 bytes at i, i+188, i+376 without whole-packet alignment (e.g. packed audio) stay untouched.
        let mut misaligned = vec![0xAAu8; 70 + TS_PACKET_LEN * 3 + 5];
        misaligned[70] = TS_SYNC_BYTE;
        misaligned[70 + TS_PACKET_LEN] = TS_SYNC_BYTE;
        misaligned[70 + TS_PACKET_LEN * 2] = TS_SYNC_BYTE;
        assert_eq!(strip_ts_prefix(&misaligned), misaligned.as_slice());
    }

    // ---- Boost: segments over mobile data ----

    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    const PIECES: usize = 24;
    const PIECE_LEN: usize = 192 * 1024;

    #[derive(Default)]
    struct HlsStats {
        paired: AtomicBool,
        first_pieces: AtomicUsize,
        playlists: AtomicUsize,
        expire_plan: AtomicBool,
        expire_later: AtomicUsize,
        renewal: tokio::sync::Mutex<()>,
        repeat_expiry: AtomicBool,
        change_prefix: AtomicBool,
        redistribute: std::sync::atomic::AtomicBool,
        /// Path of every segment request and whether it came through the Boost relay.
        nets: Mutex<Vec<(String, bool)>>,
        refused: AtomicUsize,
        /// Wi-Fi segment requests so far.
        wifi_asked: AtomicUsize,
        wifi_now: AtomicUsize,
        wifi_max: AtomicUsize,
        /// The second segment takes 2 s to begin, and how many segments had been asked for when it did.
        slow_second: std::sync::atomic::AtomicBool,
        asked_behind_slow: AtomicUsize,
        /// The slow second segment then hangs up without an answer, the first time.
        slow_second_breaks: std::sync::atomic::AtomicBool,
        /// Over 0: one segment at a time over Wi-Fi, and 429 with this many seconds as `Retry-After` for any other.
        one_allowed: std::sync::atomic::AtomicU64,
        serving: std::sync::atomic::AtomicBool,
        /// Over 0: from the sixth segment asked for, every one gets 429 with this many seconds as `Retry-After` for a
        /// second and a half.
        break_secs: std::sync::atomic::AtomicU64,
        break_since: Mutex<Option<Instant>>,
        /// This many requests for the first segment get 429 with `Retry-After: 1`, whatever is running.
        refuse_first: AtomicUsize,
        /// The same for the third segment.
        refuse_third: AtomicUsize,
        /// This many requests for the second segment get 404.
        gone: AtomicUsize,
        /// Every segment gets 404.
        all_gone: AtomicBool,
        /// This many requests for the key get 404.
        gone_key: AtomicUsize,
        /// The segments come without a `Content-Length`.
        no_length: std::sync::atomic::AtomicBool,
        /// The segments are encrypted. This many requests for their key get 429 with ten minutes as `Retry-After`.
        keyed: std::sync::atomic::AtomicBool,
        refuse_key: AtomicUsize,
        /// When each segment was asked for, and whether it was refused.
        asks: Mutex<Vec<(Instant, bool)>>,
        /// Every body comes over one link (`one_link_answer`): 1 shares it fairly, 2 serves the first segment last.
        one_link: AtomicUsize,
        link: tokio::sync::Mutex<()>,
        /// Bodies on that link, not counting the first segment's.
        behind: AtomicUsize,
    }

    struct Behind(Arc<HlsStats>);
    impl Drop for Behind {
        fn drop(&mut self) {
            self.0.behind.fetch_sub(1, Ordering::SeqCst);
        }
    }

    struct Serving(Arc<HlsStats>);
    impl Drop for Serving {
        fn drop(&mut self) {
            self.0.serving.store(false, Ordering::SeqCst);
        }
    }

    struct WifiOne(Arc<HlsStats>);
    impl Drop for WifiOne {
        fn drop(&mut self) {
            self.0.wifi_now.fetch_sub(1, Ordering::SeqCst);
        }
    }

    fn piece(n: usize) -> Vec<u8> {
        // Starts with the TS sync byte so the segment is taken as it is.
        let mut v: Vec<u8> = (0..PIECE_LEN).map(|i| ((i * 7 + n * 13) & 0xff) as u8).collect();
        v[0] = TS_SYNC_BYTE;
        v
    }

    const PIECE_KEY: [u8; 16] = *b"0123456789abcdef";

    fn locked(plain: &[u8]) -> Vec<u8> {
        use aes::cipher::{block_padding::Pkcs7, BlockEncryptMut, KeyIvInit};
        cbc::Encryptor::<aes::Aes128>::new(&PIECE_KEY.into(), &[0u8; 16].into()).encrypt_padded_vec_mut::<Pkcs7>(plain)
    }

    /// Serves `playlist` at `/index.m3u8`, unless it is empty, and everything else from `answer`, which gets the path, the
    /// range and how often that path and range were asked for before. Gives back the port and what was asked for.
    #[allow(clippy::type_complexity)]
    async fn serve_parts(
        playlist: String, answer: impl Fn(&str, Option<(usize, usize)>, usize) -> (u16, Vec<u8>) + Send + Sync + 'static,
    ) -> (u16, Arc<Mutex<Vec<(String, Option<(usize, usize)>)>>>) {
        let seen: Arc<Mutex<Vec<(String, Option<(usize, usize)>)>>> = Arc::default();
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let (port, log, answer) = (listener.local_addr().unwrap().port(), seen.clone(), Arc::new(answer));
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let (log, answer, playlist) = (log.clone(), answer.clone(), playlist.clone());
                tokio::spawn(async move {
                    let (mut buf, mut tmp) = (Vec::new(), [0u8; 2048]);
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match sock.read(&mut tmp).await {
                            Ok(n) if n > 0 => buf.extend_from_slice(&tmp[..n]),
                            _ => return,
                        }
                    }
                    let text = String::from_utf8_lossy(&buf).to_ascii_lowercase();
                    let path = text.split_whitespace().nth(1).unwrap_or("/").to_string();
                    let range = text.lines().find_map(|l| l.strip_prefix("range: bytes=")).and_then(|r| {
                        let (a, b) = r.trim().split_once('-')?;
                        Some((a.parse().ok()?, b.parse().ok()?))
                    });
                    let before = {
                        let mut log = log.lock();
                        let asked = (path.clone(), range);
                        let before = log.iter().filter(|a| **a == asked).count();
                        log.push(asked);
                        before
                    };
                    let (status, body) = if path == "/index.m3u8" && !playlist.is_empty() { (200, playlist.into_bytes()) } else { answer(&path, range, before) };
                    let head = format!("HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                    let _ = sock.write_all(head.as_bytes()).await;
                    let _ = sock.write_all(&body).await;
                    let _ = sock.shutdown().await;
                });
            }
        });
        (port, seen)
    }

    /// Downloads that playlist until it is finished or has stopped, and gives the saved bytes and the last state.
    async fn save_parts(tag: &str, port: u16) -> (Option<Vec<u8>>, Value) {
        save_parts_at(tag, port, 0).await
    }

    /// The same with a speed limit in bytes a second.
    async fn save_parts_at(tag: &str, port: u16, limit: u64) -> (Option<Vec<u8>>, Value) {
        let d = dir(tag);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        m.add(&url, &json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4,"down_limit_bps":limit}).to_string()).unwrap();
        let t0 = Instant::now();
        let last = loop {
            let cur = m.snapshots().first().cloned().unwrap_or(Value::Null);
            if cur["state"] == "verifying" && cur["mux_needed"] == true {
                m.finish_mux(cur["id"].as_str().unwrap(), false, None).unwrap();
            } else if ["finished", "error", "needs_link"].iter().any(|s| cur["state"] == *s) {
                break cur;
            }
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(15)).await;
        };
        let saved = (last["state"] == "finished").then(|| std::fs::read(d.join(last["name"].as_str().unwrap())).unwrap());
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
        (saved, last)
    }

    fn list(count: usize) -> String {
        let items: String = (0..count).map(|i| format!("#EXTINF:2,\n{i}.ts\n")).collect();
        format!("#EXTM3U\n{items}#EXT-X-ENDLIST\n")
    }

    fn part_at(path: &str) -> Vec<u8> {
        piece(path.trim_start_matches('/').trim_end_matches(".ts").parse().unwrap())
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_segment_without_video_is_asked_for_again_and_an_empty_end_is_left_out() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let (port, seen) = serve_parts(list(6), |path, _, before| match (path, before) {
            ("/1.ts", 0) => (200, vec![]),
            ("/2.ts", 0) => (200, b"<!doctype html><title>Busy</title>".to_vec()),
            ("/3.ts", 0) => (200, b"{\"error\":\"busy\"}".to_vec()),
            ("/4.ts", 0) => (403, vec![]),
            ("/5.ts", _) => (200, vec![]),
            _ => (200, part_at(path)),
        }).await;
        let (saved, last) = save_parts("odd-answers", port).await;
        assert!(saved.as_deref() == Some(&(0..5).flat_map(piece).collect::<Vec<u8>>()[..]), "{last}");
        let asked = |p: &str| seen.lock().iter().filter(|(q, _)| q == p).count();
        assert_eq!([asked("/1.ts"), asked("/2.ts"), asked("/3.ts"), asked("/4.ts")], [2; 4]);
        assert_eq!(asked("/5.ts"), 1 + SEGMENT_RETRIES as usize);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_server_that_refuses_every_segment_is_given_up_after_a_few_requests() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let (port, seen) = serve_parts(list(200), |_, _, _| (403, vec![])).await;
        let (saved, last) = save_parts("all-refused", port).await;
        assert!(saved.is_none() && last["state"] != "finished", "{last}");
        assert!(seen.lock().len() < 40, "{}", seen.lock().len());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_file_that_only_comes_whole_is_read_once_for_all_its_segments() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let file: Vec<u8> = (0..40).flat_map(piece).collect();
        let items: String = (0..40).map(|i| format!("#EXTINF:2,\n#EXT-X-BYTERANGE:{PIECE_LEN}@{}\nall.ts\n", i * PIECE_LEN)).collect();
        let body = file.clone();
        let (port, seen) = serve_parts(format!("#EXTM3U\n{items}#EXT-X-ENDLIST\n"), move |_, _, _| (200, body.clone())).await;
        let (saved, last) = save_parts("whole-only", port).await;
        assert!(saved.as_deref() == Some(&file[..]), "{last}");
        let seen = seen.lock();
        assert_eq!(seen.iter().filter(|(p, r)| p == "/all.ts" && r.is_none()).count(), 1);
        assert!(seen.len() < 10, "{seen:?}");
    }

    /// The segments of an unlimited stream all start at once. Under a limit that would be one burst at full speed.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_speed_limit_holds_from_the_first_segment_on() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let asked: Arc<Mutex<Vec<Instant>>> = Arc::default();
        let log = asked.clone();
        let (port, _) = serve_parts(list(3), move |path, _, _| {
            log.lock().push(Instant::now());
            (200, part_at(path))
        }).await;
        let (saved, last) = save_parts_at("limited", port, 128 * 1024).await;
        assert!(saved.as_deref() == Some(&(0..3).flat_map(piece).collect::<Vec<u8>>()[..]), "{last}");
        let asked = asked.lock();
        assert_eq!(asked.len(), 3);
        // 576 KiB at 128 KiB/s, two requests at a time.
        assert!(asked[0].elapsed() >= Duration::from_secs(4), "{:?}", asked[0].elapsed());
        assert!(asked[2] - asked[0] >= Duration::from_millis(1500), "{:?}", asked[2] - asked[0]);
    }

    /// The links of a playlist run out midway. `moved`: the list has gone on by one segment when it is read again.
    async fn links_that_run_out(tag: &str, moved: bool) -> (Option<Vec<u8>>, Value, Vec<String>) {
        // How often the list was read, and which read gave the links that ran out.
        let state: Mutex<(usize, Option<usize>)> = Mutex::new((0, None));
        let (port, seen) = serve_parts(String::new(), move |path, _, _| {
            let mut state = state.lock();
            if path == "/index.m3u8" {
                state.0 += 1;
                let first = usize::from(moved && state.1.is_some());
                let items: String = (first..first + 6).map(|i| format!("#EXTINF:2,\n{i}.ts?t={}\n", state.0)).collect();
                return (200, format!("#EXTM3U\n{items}#EXT-X-ENDLIST\n").into_bytes());
            }
            let (name, read) = path.split_once("?t=").unwrap();
            let read: usize = read.parse().unwrap();
            let late = !["/0.ts", "/1.ts", "/2.ts"].contains(&name);
            if late && state.1.is_none() { state.1 = Some(read); }
            if late && state.1.is_some_and(|dead| read <= dead) { (404, vec![]) } else { (200, part_at(name)) }
        }).await;
        let (saved, last) = save_parts(tag, port).await;
        let seen = seen.lock().iter().map(|(path, _)| path.clone()).collect();
        (saved, last, seen)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn links_that_run_out_midway_are_read_again_once() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let (saved, last, seen) = links_that_run_out("links-renewed", false).await;
        assert!(saved.as_deref() == Some(&(0..6).flat_map(piece).collect::<Vec<u8>>()[..]), "{last}");
        // The whole committed prefix is compared before the replacement playlist can supply more bytes.
        let renewed: Vec<_> = seen.iter().filter(|p| p.ends_with("?t=2")).map(String::as_str).collect();
        assert_eq!(&renewed[..3], ["/0.ts?t=2", "/1.ts?t=2", "/2.ts?t=2"], "{seen:?}");
        assert_eq!(renewed.len(), 6, "{seen:?}");

        let (saved, last, seen) = links_that_run_out("links-moved", true).await;
        assert!(saved.is_none() && last["state"] != "finished", "{last}");
        // Nothing of the other list is asked for.
        assert!(!seen.iter().any(|p| p.starts_with("/6.ts")), "{seen:?}");
    }

    fn plain_ctx() -> ReqCtx {
        ReqCtx {
            client: crate::http_dl::client::Client::new(), asked_password: Default::default(),
            origin_host: "127.0.0.1".into(), origin_https: false, origin_port: None,
            user_agent: None, referer: None, origin: None, cookie: None, auth: None, host_cookies: Vec::new(),
        }
    }

    /// Picture and sound take turns. Were there one answer for both, each turn would read a file from its start again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn picture_and_sound_that_only_come_whole_are_each_read_once() {
        let file = |path: &str| -> Vec<u8> { (0..8000usize).map(|i| (i % 251) as u8 ^ path.len() as u8).collect() };
        let (port, seen) = serve_parts(String::new(), move |path, _, _| (200, file(path))).await;
        let (ctx, whole, budget) = (plain_ctx(), fetch::WholeFile::default(), stream::ByteBudget::new(1024 * 1024));
        let versions = fetch::RangeVersions::default();
        let url = |path: &str| format!("http://127.0.0.1:{port}{path}");
        for i in 0..8usize {
            let path = ["/picture.mp4", "/sound.m4a"][i % 2];
            let from = i / 2 * 1500;
            let got = whole.fetch(&ctx, &url(path), (from as u64, 1000), 4096, &budget, i, &versions).await.unwrap();
            assert!(got == file(path)[from..from + 1000], "{i}");
            budget.release(i);
        }
        assert_eq!(seen.lock().len(), 2);
        // Too far into a file to throw everything before it away: refused before anything is asked for.
        let far = whole.fetch(&ctx, &url("/other.mp4"), (200 * 1024 * 1024, 1000), 4096, &budget, 8, &versions).await;
        assert!(matches!(far, Err(FetchFail::TooBig)));
        assert_eq!(seen.lock().len(), 2);
    }

    /// The segments of the one-link stream: the first is more than four times the size of the others.
    fn link_piece(n: usize) -> Vec<u8> {
        let len = if n == 0 { 640 * 1024 } else { 144 * 1024 };
        let mut v: Vec<u8> = (0..len).map(|i| ((i * 7 + n * 13) & 0xff) as u8).collect();
        v[0] = TS_SYNC_BYTE;
        v
    }

    /// Every body goes over one link of 64 KiB/s whose connections take turns of 8 KiB. With `first_last` the first
    /// segment gets no turn while any other body is on its way.
    async fn one_link_answer(mut sock: TcpStream, st: Arc<HlsStats>, n: usize, first_last: bool) -> std::io::Result<()> {
        let body = link_piece(n);
        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n", body.len());
        sock.write_all(head.as_bytes()).await?;
        let waits = n == 0 && first_last;
        let _behind = (n != 0).then(|| {
            st.behind.fetch_add(1, Ordering::SeqCst);
            Behind(st.clone())
        });
        if waits {
            // The requests that start together are all in by then.
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        for part in body.chunks(8 * 1024) {
            while waits && st.behind.load(Ordering::SeqCst) > 0 {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            {
                let _turn = st.link.lock().await;
                tokio::time::sleep(Duration::from_millis(125)).await;
            }
            sock.write_all(part).await?;
        }
        sock.shutdown().await
    }

    async fn wait_for_pair(mask: &AtomicUsize, bit: usize) -> std::io::Result<()> {
        mask.fetch_or(bit, Ordering::SeqCst);
        tokio::time::timeout(Duration::from_secs(5), async {
            while mask.load(Ordering::SeqCst) != 3 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.map_err(|_| std::io::Error::other("tracks were fetched serially"))
    }

    async fn hls_answer(mut sock: TcpStream, st: Arc<HlsStats>, refuse_mobile: bool) -> std::io::Result<()> {
        let mobile = crate::boost::test_is_relay_port(sock.peer_addr()?.port());
        let mut buf = Vec::new();
        let mut tmp = [0u8; 2048];
        while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            let n = sock.read(&mut tmp).await?;
            if n == 0 {
                return Ok(());
            }
            buf.extend_from_slice(&tmp[..n]);
        }
        let text = String::from_utf8_lossy(&buf).into_owned();
        let path = text.split_whitespace().nth(1).unwrap_or("/").to_string();
        if st.paired.load(Ordering::SeqCst) {
            match path.as_str() {
                "/seg1.ts" => wait_for_pair(&st.first_pieces, 1).await?,
                p if p == format!("/seg{}.ts", 2 * PIECES + 1) => wait_for_pair(&st.first_pieces, 2).await?,
                _ => {}
            }
        }
        if matches!(path.as_str(), "/diag-a.mp4" | "/diag-b.mp4" | "/diag-copy.mp4") {
            let body = if path == "/diag-b.mp4" { b"init-b" } else { b"init-a" };
            sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n").await?;
            sock.write_all(body).await?;
            return sock.shutdown().await;
        }
        let fixture_manifest = match path.as_str() {
            "/diagnostic-nested.m3u8?secret=CANARY" => Some("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10\nmaster.m3u8\n"),
            "/diagnostic-child.m3u8" => Some("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10\ndiagnostic-empty.m3u8\n"),
            "/diagnostic-empty.m3u8" => Some("#EXTM3U\n#EXT-X-ENDLIST\n"),
            "/diagnostic-broken.m3u8" => Some("#EXTM3U\n#EXT-X-MAP:URI=\"diag-a.mp4\"\n#EXTINF:2,\na.m4s\n#EXT-X-MAP:URI=\"diag-b.mp4\"\n#EXTINF:2,\nb.m4s\n#EXT-X-ENDLIST"),
            "/diagnostic-same.m3u8" => Some("#EXTM3U\n#EXT-X-MAP:URI=\"diag-a.mp4\"\n#EXTINF:2,\na.m4s\n#EXT-X-MAP:URI=\"diag-copy.mp4\"\n#EXTINF:2,\nb.m4s\n#EXT-X-ENDLIST"),
            "/diagnostic-live.m3u8" => Some("#EXTM3U\n#EXTINF:4,\na.ts\n"),
            "/diagnostic-locked.m3u8" => Some("#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"unknown\"\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST"),
            "/diagnostic-page.m3u8" => Some("<html>CANARY</html>"),
            "/diagnostic-malformed.m3u8" => Some("unrecognised CANARY"),
            "/diagnostic-large.m3u8" | "/diagnostic-short.m3u8" => {
                let length = if path == "/diagnostic-large.m3u8" { stream::MAX_PLAYLIST_BYTES + 1 } else { 12 };
                let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n");
                sock.write_all(head.as_bytes()).await?;
                return sock.shutdown().await;
            }
            "/sound.m3u8" => Some(r#"#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="French",LANGUAGE="fr-CA"
#EXT-X-STREAM-INF:BANDWIDTH=96000,CODECS="mp4a.40.2",AUDIO="a"
index.m3u8
"#),
            // Three segments of 2 s, in a manifest that rounds their 6 s up.
            "/rounded.mpd" => {
                let mpd = format!(r#"<MPD type="static" mediaPresentationDuration="PT6.1S"><Period>
<AdaptationSet mimeType="audio/mp4">
<SegmentTemplate timescale="1000" duration="2000" startNumber="{}" media="seg$Number$.ts"/>
<Representation id="a" bandwidth="96000" codecs="opus"/>
</AdaptationSet></Period></MPD>"#, 5 * PIECES - 3);
                let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/dash+xml\r\nConnection: close\r\n\r\n", mpd.len());
                sock.write_all(head.as_bytes()).await?;
                sock.write_all(mpd.as_bytes()).await?;
                return sock.shutdown().await;
            }
            "/sound.mpd" | "/unknown.mpd" => {
                let codec = if path == "/sound.mpd" { "mp4a.40.2" } else { "opus" };
                let mpd = format!(r#"<MPD type="static" mediaPresentationDuration="PT2S"><Period>
<AdaptationSet mimeType="audio/mp4" lang="fr-CA">
<SegmentTemplate timescale="1" duration="2" media="seg0.ts"/>
<Representation id="a" bandwidth="96000" codecs="{codec}"/>
</AdaptationSet></Period></MPD>"#);
                let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/dash+xml\r\nConnection: close\r\n\r\n", mpd.len());
                sock.write_all(head.as_bytes()).await?;
                sock.write_all(mpd.as_bytes()).await?;
                return sock.shutdown().await;
            }
            _ => None,
        };
        if let Some(m3u8) = fixture_manifest {
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\n\r\n", m3u8.len());
            sock.write_all(head.as_bytes()).await?;
            sock.write_all(m3u8.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if path == "/choice.m3u8" || path.split('?').next() == Some("/shuffled.m3u8") {
            let en = r#"#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g",NAME="English",LANGUAGE="en",URI="english.m3u8""#;
            let hi = r#"#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g",NAME="Hindi",LANGUAGE="hi",URI="hindi.m3u8""#;
            let small = "#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=320x180,AUDIO=\"g\"\nindex.m3u8";
            let large = "#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,AUDIO=\"g\"\nlarge.m3u8";
            let master = if path == "/choice.m3u8" {
                format!("#EXTM3U\n{hi}\n{en}\n{large}\n{small}\n")
            } else {
                format!("#EXTM3U\n{en}\n{hi}\n{small}\n{large}\n")
            };
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\n\r\n", master.len());
            sock.write_all(head.as_bytes()).await?;
            sock.write_all(master.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if path.split('?').next() == Some("/master.m3u8") {
            let master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=320x180\nindex.m3u8\n";
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\n\r\n", master.len());
            sock.write_all(head.as_bytes()).await?;
            sock.write_all(master.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if matches!(path.as_str(), "/index.m3u8" | "/english.m3u8" | "/hindi.m3u8" | "/large.m3u8") {
            st.playlists.fetch_add(1, Ordering::SeqCst);
            let mut m = String::from("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n");
            if st.keyed.load(Ordering::SeqCst) {
                m.push_str("#EXT-X-KEY:METHOD=AES-128,URI=\"key\",IV=0x00000000000000000000000000000000\n");
            }
            // Disjoint segment numbers make an incorrect rendition or language visible in the bytes.
            let first = match path.as_str() {
                "/large.m3u8" => PIECES,
                "/english.m3u8" => 2 * PIECES,
                "/hindi.m3u8" => 3 * PIECES,
                _ => 0,
            };
            let count = match (st.redistribute.load(Ordering::SeqCst), path.as_str()) {
                (true, "/index.m3u8") => PIECES - 1,
                (true, "/english.m3u8") => PIECES + 1,
                _ => PIECES,
            };
            if count < PIECES {
                m = m.replace("TARGETDURATION:2", "TARGETDURATION:4");
            }
            for position in 0..count {
                let duration = if count < PIECES && position + 1 == count {
                    4
                } else if count > PIECES && position + 2 >= count {
                    1
                } else {
                    2
                };
                let index = if position == PIECES { 4 * PIECES } else { first + position };
                m.push_str(&format!("#EXTINF:{duration},\nseg{index}.ts\n"));
            }
            if st.expire_later.load(Ordering::SeqCst) != 0 {
                if st.playlists.load(Ordering::SeqCst) > 1 { drop(st.renewal.lock().await); }
                if st.playlists.load(Ordering::SeqCst) == 1 || st.repeat_expiry.load(Ordering::SeqCst) {
                    m = m.replace("seg3.ts", "denied.ts");
                } else if st.change_prefix.load(Ordering::SeqCst) {
                    m = m.replace("seg0.ts", "seg7.ts");
                }
            }
            if st.expire_plan.swap(false, Ordering::SeqCst) {
                m = m.replace("seg0.ts", "expired.ts");
            }
            m.push_str("#EXT-X-ENDLIST\n");
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/vnd.apple.mpegurl\r\nConnection: close\r\n\r\n", m.len());
            sock.write_all(head.as_bytes()).await?;
            sock.write_all(m.as_bytes()).await?;
            return sock.shutdown().await;
        }
        if path == "/denied.ts" {
            let code = st.expire_later.load(Ordering::SeqCst);
            sock.write_all(format!("HTTP/1.1 {code} Gone\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await?;
            return sock.shutdown().await;
        }
        if path == "/expired.ts" {
            sock.write_all(b"HTTP/1.1 410 Gone\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
            return sock.shutdown().await;
        }
        if path == "/key" {
            if st.gone_key.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_ok() {
                sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
                return sock.shutdown().await;
            }
            let refuse = st.refuse_key.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_ok();
            if refuse {
                st.refused.fetch_add(1, Ordering::SeqCst);
                sock.write_all(b"HTTP/1.1 429 Too Many Requests\r\nRetry-After: 600\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
            } else {
                sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 16\r\nConnection: close\r\n\r\n").await?;
                sock.write_all(&PIECE_KEY).await?;
            }
            return sock.shutdown().await;
        }
        let n: usize = path.trim_start_matches("/seg").trim_end_matches(".ts").parse().unwrap_or(0);
        st.nets.lock().push((path.clone(), mobile));
        let gone = n == 1 && st.gone.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_ok();
        // No playlist has this many segments.
        if gone || st.all_gone.load(Ordering::SeqCst) || n >= 5 * PIECES {
            sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
            return sock.shutdown().await;
        }
        let one_link = st.one_link.load(Ordering::SeqCst);
        if one_link > 0 {
            return one_link_answer(sock, st, n, one_link == 2).await;
        }
        if n == 0 {
            // A test may hold the first reply until a network rule takes effect.
            drop(st.link.lock().await);
        }
        if refuse_mobile && mobile {
            // Refused late, after the first two Wi-Fi segments were written and two more began behind it: the
            // segment it gives back is then the next to write while both of those are still open.
            tokio::time::sleep(Duration::from_millis(400)).await;
            st.refused.fetch_add(1, Ordering::SeqCst);
            sock.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
            return sock.shutdown().await;
        }
        let one_allowed = st.one_allowed.load(Ordering::SeqCst);
        let served_alone = (one_allowed > 0 && !st.serving.swap(true, Ordering::SeqCst)).then(|| Serving(st.clone()));
        let break_secs = st.break_secs.load(Ordering::SeqCst);
        let refusals = match n {
            0 => Some(&st.refuse_first),
            2 => Some(&st.refuse_third),
            _ => None,
        };
        let refused_once = refusals.is_some_and(|left| left.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_ok());
        let told_to_wait = if refused_once {
            Some(1)
        } else if one_allowed > 0 && served_alone.is_none() {
            Some(one_allowed)
        } else if break_secs > 0 && st.asks.lock().len() >= 5 {
            let since = *st.break_since.lock().get_or_insert_with(Instant::now);
            (since.elapsed() < Duration::from_millis(1500)).then_some(break_secs)
        } else {
            None
        };
        st.asks.lock().push((Instant::now(), told_to_wait.is_some()));
        if let Some(secs) = told_to_wait {
            st.refused.fetch_add(1, Ordering::SeqCst);
            let head = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: {secs}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            sock.write_all(head.as_bytes()).await?;
            return sock.shutdown().await;
        }
        let _wifi = (!mobile).then(|| {
            let now = st.wifi_now.fetch_add(1, Ordering::SeqCst) + 1;
            st.wifi_max.fetch_max(now, Ordering::SeqCst);
            WifiOne(st.clone())
        });
        // A little time per segment, so several are in flight at once. When mobile data is refused, Wi-Fi's third and
        // fourth requests take long enough to still be open when the refusal comes.
        let asked = if mobile { 0 } else { st.wifi_asked.fetch_add(1, Ordering::SeqCst) };
        let slow = n == 1 && st.slow_second.load(Ordering::SeqCst);
        let wait = if slow { 2000 } else if refuse_mobile && (2..4).contains(&asked) { 1500 } else { 120 };
        // A request the app gave up on ends here, so it is not counted as open.
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_millis(wait)) => {}
            r = sock.read(&mut tmp) => if matches!(r, Ok(0) | Err(_)) { return Ok(()) },
        }
        if slow {
            st.asked_behind_slow.fetch_max(st.wifi_asked.load(Ordering::SeqCst), Ordering::SeqCst);
            if st.slow_second_breaks.swap(false, Ordering::SeqCst) {
                return Ok(());
            }
        }
        let body = if st.keyed.load(Ordering::SeqCst) { locked(&piece(n)) } else { piece(n) };
        let length = if st.no_length.load(Ordering::SeqCst) { String::new() } else { format!("Content-Length: {}\r\n", body.len()) };
        let head = format!("HTTP/1.1 200 OK\r\n{length}Content-Type: video/mp2t\r\nConnection: close\r\n\r\n");
        sock.write_all(head.as_bytes()).await?;
        drop(_wifi);
        drop(served_alone);
        sock.write_all(&body).await?;
        sock.shutdown().await
    }

    async fn serve_hls(refuse_mobile: bool) -> (u16, Arc<HlsStats>) {
        let st = Arc::new(HlsStats::default());
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let st2 = st.clone();
        tokio::spawn(async move {
            loop {
                let Ok((sock, _)) = listener.accept().await else { return };
                let st3 = st2.clone();
                tokio::spawn(async move {
                    let _ = hls_answer(sock, st3, refuse_mobile).await;
                });
            }
        });
        (port, st)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn probe_media_diagnostics_preserve_codes_and_exclude_page_data() {
        let d = dir("probe-media-diagnostics");
        let (port, _) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        m.probe_stream(&format!("http://127.0.0.1:{port}/diagnostic-same.m3u8"), r#"{"list_stream_qualities":true}"#).await.unwrap();
        for (path, code, stage, reason) in [
            ("diagnostic-nested.m3u8?secret=CANARY", ErrorCode::StreamUnsupported, "quality", "nested"),
            ("diagnostic-child.m3u8", ErrorCode::StreamUnsupported, "quality", "empty"),
            ("diagnostic-empty.m3u8", ErrorCode::StreamUnsupported, "root", "empty"),
            ("diagnostic-broken.m3u8", ErrorCode::StreamUnsupported, "root", "changed_init"),
            ("diagnostic-live.m3u8", ErrorCode::StreamLive, "root", "live"),
            ("diagnostic-locked.m3u8", ErrorCode::StreamProtected, "root", "protected"),
            ("diagnostic-page.m3u8", ErrorCode::NotAFile, "root", "page"),
            ("diagnostic-malformed.m3u8", ErrorCode::StreamUnsupported, "root", "unsupported"),
            ("diagnostic-large.m3u8", ErrorCode::StreamUnsupported, "root", "too_large"),
            ("diagnostic-short.m3u8", ErrorCode::Network, "root", "network"),
        ] {
            let url = format!("http://127.0.0.1:{port}/{path}");
            let err = m.probe_stream(&url, r#"{"list_stream_qualities":true}"#).await.unwrap_err();
            assert_eq!(err.code, code, "{path}");
            let raw = err.to_json();
            assert!(!raw.contains("CANARY") && !raw.contains("127.0.0.1"));
            let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(v["live_hls"].as_bool(), (code == ErrorCode::StreamLive).then_some(true), "{path}");
            assert_eq!(v["media_stage"], stage, "{path}");
            assert_eq!(v["media_reason"], reason, "{path}");
        }
        let port = serve_status(503).await;
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let err = m.probe_stream(&url, "{}").await.unwrap_err();
        assert_eq!(err.code, ErrorCode::HttpStatus);
        let v: serde_json::Value = serde_json::from_str(&err.to_json()).unwrap();
        assert_eq!(v["http_status"], 503);
        assert_eq!(v["media_stage"], "root");
        assert_eq!(v["media_reason"], "http");
        assert!(!EngineError::not_found().to_json().contains("media_"));
        let _ = std::fs::remove_dir_all(d);
    }

    async fn assert_tagged_audio_save(kind: &str, manifest: &str, tagged_aac: bool) {
        let d = dir(&format!("auto-audio-{manifest}"));
        let (port, _) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/{manifest}");
        let probe = m.probe_stream(&url, "{}").await.unwrap();
        let opts = json!({"name":"Interview.mp4","stream":{"kind":kind,"variantId":probe.variants[0].id}}).to_string();
        let added = m.add(&url, &opts).unwrap();
        let start = Instant::now();
        let snap = loop {
            let snap = m.snapshots().pop().unwrap();
            match snap["state"].as_str() {
                Some("finished") => break snap,
                Some("verifying") if snap["mux_needed"] == true => break snap,
                Some("verifying") => {}
                Some("queued" | "resolving" | "downloading") => {}
                _ => panic!("stream failed: {snap}"),
            }
            assert!(start.elapsed() < Duration::from_secs(10), "stream timed out: {snap}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        };
        assert_eq!(snap["extract_audio"], tagged_aac);
        assert_eq!(snap["remux_to_mp4"], false);
        if tagged_aac {
            assert_eq!(snap["state"], "verifying");
            assert_eq!(snap["name"], "Interview.m4a");
            assert_eq!(snap["mux_needed"], true);
            assert_eq!(snap["mux_language"], "fr-CA");
            assert!(std::fs::read(d.join("Interview.m4a.part")).unwrap().starts_with(&piece(0)));
            assert_eq!(m.add(&url, &opts).unwrap_err().code, ErrorCode::Duplicate);
        } else {
            assert_eq!(snap["state"], "finished");
            assert_eq!(snap["name"], "Interview.mp4");
            assert_eq!(snap["mux_needed"], false);
        }
        assert_eq!(snap["id"], added.id);
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn tagged_aac_hls_waits_for_m4a_extraction() {
        assert_tagged_audio_save("hls", "sound.m3u8", true).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn tagged_aac_dash_waits_for_m4a_extraction() {
        assert_tagged_audio_save("dash", "sound.mpd", true).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn tagged_non_aac_dash_keeps_its_original_delivery() {
        assert_tagged_audio_save("dash", "unknown.mpd", false).await;
    }

    fn boost_on(tag: &str) {
        let count = dir(&format!("{tag}-count"));
        crate::boost::set_network(0);
        crate::boost::test_reset_relay();
        crate::boost::init(&count);
        crate::boost::set_limit(1_000_000_000, crate::boost::Period::Day, 1);
        crate::boost::reset_count();
        crate::boost::set_enabled(true);
        crate::boost::set_network(7);
    }

    fn boost_reset() {
        crate::boost::set_enabled(false);
        crate::boost::set_network(0);
    }

    async fn run_hls(tag: &str, refuse_mobile: bool, boost_enabled: bool, expire_plan: bool) -> (Arc<Downloads>, PathBuf, Arc<HlsStats>, Value, u64) {
        boost_on(tag);
        crate::boost::set_enabled(boost_enabled);
        let d = dir(tag);
        let (port, stats) = serve_hls(refuse_mobile).await;
        stats.expire_plan.store(expire_plan, Ordering::SeqCst);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        m.boost_test.store(true, Ordering::Relaxed);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":2});
        m.add(&url, &opts.to_string()).unwrap();
        let t0 = Instant::now();
        let mut most_mobile = 0u64;
        let snap = loop {
            let cur = m.snapshots().first().cloned().unwrap_or(Value::Null);
            most_mobile = most_mobile.max(cur["segments_mobile"].as_u64().unwrap_or(0));
            if cur["state"] == "finished" {
                break cur;
            }
            // The test stream is MPEG-TS, so it waits for Kotlin's MP4 rewrap; with no Kotlin here, report it
            // failed and the download finishes as the `.ts` it downloaded.
            if cur["state"] == "verifying" && cur["mux_needed"] == true {
                m.finish_mux(cur["id"].as_str().unwrap(), false, None).unwrap();
                continue;
            }
            assert!(cur["state"] != "error", "stream failed: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(15)).await;
        };
        (m, d, stats, snap, most_mobile)
    }

    fn whole_stream() -> Vec<u8> {
        (0..PIECES).flat_map(piece).collect()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn stream_segments_also_come_over_mobile_data_and_are_written_in_order() {
        let _g = crate::boost::test_lock();
        let (_m, d, stats, snap, most_mobile) = run_hls("hls-on", false, true, false).await;
        let name = snap["name"].as_str().unwrap().to_string();
        assert_eq!(std::fs::read(d.join(&name)).unwrap(), whole_stream());
        let nets = stats.nets.lock();
        assert!(nets.iter().any(|(_, mobile)| *mobile), "no segment came through the relay");
        // Each segment was fetched once: nothing was lost or repeated.
        let mut paths: Vec<&String> = nets.iter().map(|(p, _)| p).collect();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), PIECES);
        assert_eq!(nets.len(), PIECES);
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 2, "Wi-Fi went past its two fetches");
        assert!(crate::boost::status_json()["used_bytes"].as_u64().unwrap_or(0) > 0);
        assert!(most_mobile >= 1, "the snapshot never showed a mobile segment");
        assert!(snap["bytes_mobile"].as_u64().unwrap_or(0) > 0, "{snap}");
        assert_eq!(snap["boost_mobile_bytes"].as_u64(), snap["bytes_mobile"].as_u64(), "{snap}");
        assert_eq!(snap["boost_off"], false);
        boost_reset();
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Mobile data refused one segment: the download stops using it for good, that segment is fetched again over Wi-Fi,
    /// and the file is still every segment in order.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_mobile_segment_turns_boost_off_and_wifi_fetches_it_again() {
        let _g = crate::boost::test_lock();
        let (m, d, stats, snap, _) = run_hls("hls-403", true, true, false).await;
        let name = snap["name"].as_str().unwrap().to_string();
        assert_eq!(std::fs::read(d.join(&name)).unwrap(), whole_stream());
        assert!(stats.refused.load(Ordering::SeqCst) >= 1, "mobile data was never refused");
        assert_eq!(snap["boost_off"], true);
        assert!(m.inner.lock().records.values().all(|r| r.boost_off));
        let saved = std::fs::read_to_string(d.join(STORE_FILE)).unwrap();
        assert!(saved.contains("\"boost_off\":true"), "{saved}");
        // The refused segment is among the ones Wi-Fi fetched.
        let nets = stats.nets.lock();
        for (p, mobile) in nets.iter().filter(|(_, mobile)| *mobile) {
            assert!(nets.iter().any(|(q, m2)| q == p && !*m2), "{p} was not fetched again over Wi-Fi");
            let _ = mobile;
        }
        // The segment given back is the next to write while two Wi-Fi requests are open: it still waits for a slot.
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 2, "Wi-Fi went past its two fetches");
        boost_reset();
        let _ = std::fs::remove_dir_all(&d);
    }

    /// One slow segment holds one request, not all of them: the ones behind it that have arrived wait in memory, and
    /// their requests go to the next segments. The file is still written in order, and no more requests than the
    /// setting are ever open.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn segments_that_arrived_behind_a_slow_one_free_their_requests() {
        slow_second("hls-slow-second", false).await;
    }

    /// The slow segment's connection breaks while the ones behind it have arrived: only the broken one is asked for
    /// again, so a bad connection doesn't cost the bytes of the others twice.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn segments_that_arrived_are_kept_when_the_slow_one_breaks() {
        let paths = slow_second("hls-slow-breaks", true).await;
        for i in 2..5 {
            let p = format!("/seg{i}.ts");
            assert_eq!(paths.iter().filter(|q| **q == p).count(), 1, "{p} had arrived: {paths:?}");
        }
        assert_eq!(paths.iter().filter(|q| *q == "/seg1.ts").count(), 2, "{paths:?}");
    }

    /// A segment that one node of a CDN doesn't have yet is asked for again by itself. The ones behind it go on meanwhile,
    /// and the download never asks for a new link.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_segment_that_is_missing_for_a_moment_is_asked_for_again_while_the_others_go_on() {
        let stats = stream_from("hls-gone-twice", |s| s.gone.store(2, Ordering::SeqCst)).await;
        assert_eq!(stats.playlists.load(Ordering::SeqCst), 1);
        let paths: Vec<String> = stats.nets.lock().iter().map(|(p, _)| p.clone()).collect();
        let tries: Vec<usize> = paths.iter().enumerate().filter(|(_, p)| *p == "/seg1.ts").map(|(i, _)| i).collect();
        assert_eq!(tries.len(), 3, "{paths:?}");
        assert!(tries[1] - tries[0] > 4, "nothing more was asked for during the wait: {paths:?}");
        for i in (0..PIECES).filter(|i| *i != 1) {
            assert_eq!(paths.iter().filter(|p| **p == format!("/seg{i}.ts")).count(), 1, "{i}: {paths:?}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_segment_that_stays_missing_asks_for_a_new_link_after_a_few_tries() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("hls-gone");
        let (port, stats) = serve_hls(false).await;
        stats.gone.store(usize::MAX, Ordering::SeqCst);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4});
        let id = m.add(&url, &opts.to_string()).unwrap().id;
        let start = Instant::now();
        while m.state_of(&id) != Some(State::NeedsLink) {
            assert!(start.elapsed() < Duration::from_secs(40), "still {:?}", m.state_of(&id));
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(stats.nets.lock().iter().filter(|(p, _)| p == "/seg1.ts").count(), 1 + SEGMENT_RETRIES as usize);
        assert_eq!(m.update(&id, |r, _| r.status), Some(Some(404)));
        let _ = std::fs::remove_dir_all(&d);
    }

    /// The server lost the whole stream. The tries are for all segments together, so it is asked a few times and not a
    /// few times for each of them.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_stream_that_is_gone_is_given_up_after_a_few_requests() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("hls-all-gone");
        let (port, stats) = serve_hls(false).await;
        stats.all_gone.store(true, Ordering::SeqCst);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4});
        let id = m.add(&url, &opts.to_string()).unwrap().id;
        let start = Instant::now();
        while m.state_of(&id) != Some(State::NeedsLink) {
            assert!(start.elapsed() < Duration::from_secs(40), "still {:?}", m.state_of(&id));
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        // Four with the plan of the add sheet, then four at once, the tries, and the new ones asked for during them.
        let asked = stats.nets.lock().len();
        assert!(asked <= 2 * 4 + 2 * RETRIES_AT_ONCE as usize, "{asked} requests");
        let _ = std::fs::remove_dir_all(&d);
    }

    /// The key of an encrypted stream is missing for a moment. The plan of the add sheet is read again at once, and after
    /// that the key is asked for again by itself.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_key_that_is_missing_for_a_moment_is_asked_for_again() {
        let stats = stream_from("hls-key-gone", |s| {
            s.keyed.store(true, Ordering::SeqCst);
            s.gone_key.store(3, Ordering::SeqCst);
        }).await;
        assert!(stats.playlists.load(Ordering::SeqCst) <= 2);
        assert_eq!(stats.gone_key.load(Ordering::SeqCst), 0);
    }

    /// Only a segment that was missing at every try in a row is left out, and never one that failed in another way.
    #[test]
    fn only_a_segment_found_missing_every_time_is_left_out() {
        let budget = stream::ByteBudget::new(1024);
        let failed = |status| Some(Ok(Err(FetchFail::Status(status, None))) as Result<Fetched, JoinError>);
        let flight = |seq| Flight { seq, handle: None, weight: 1, mobile: false, result: failed(404), lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let mut w = Window(VecDeque::from([flight(7)]));
        let answers = |w: &mut Window, statuses: &[u16]| {
            for s in statuses {
                w.0[0].result = failed(*s);
                w.retry_failed(&budget, false, |f, seq| seq == 7 && matches!(f, FetchFail::Status(404 | 410, _)), Instant::now());
            }
            (w.0[0].gone, w.failed())
        };
        // Three other failures use up the tries, but say nothing about whether it is there.
        assert_eq!(answers(&mut w, &[500, 500, 500]), (0, None));
        assert_eq!(answers(&mut w, &[404, 410, 404]), (SEGMENT_RETRIES, None));
        assert_eq!(answers(&mut w, &[404]), (SEGMENT_RETRIES, Some(0)), "now it is left out");
        w.0[0].gone = 2;
        assert_eq!(answers(&mut w, &[500]), (2, Some(0)), "the track ends at another failure");

        // Of many that are missing only a few are asked for again.
        let mut w = Window((0..10).map(flight).collect());
        w.retry_failed(&budget, false, |_, _| false, Instant::now());
        assert_eq!(w.0.iter().filter(|f| f.after.is_some()).count(), RETRIES_AT_ONCE as usize);
        assert_eq!(w.failed(), Some(RETRIES_AT_ONCE as usize));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_dash_track_ends_before_a_segment_only_the_rounded_duration_promised() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("dash-rounded");
        let (port, stats) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/rounded.mpd");
        let probe = m.probe_stream(&url, "{}").await.unwrap();
        let opts = json!({"stream":{"kind":"dash","variantId":probe.variants[0].id},"stream_chunks":4});
        let id = m.add(&url, &opts.to_string()).unwrap().id;
        let start = Instant::now();
        while !matches!(m.state_of(&id), Some(State::Verifying | State::Finished)) {
            assert!(start.elapsed() < Duration::from_secs(40), "still {:?}", m.state_of(&id));
            assert_ne!(m.state_of(&id), Some(State::NeedsLink));
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(m.update(&id, |r, _| r.held), Some(3 * PIECE_LEN as u64));
        let asked = |n: usize| stats.nets.lock().iter().filter(|(p, _)| *p == format!("/seg{n}.ts")).count();
        assert_eq!(asked(5 * PIECES - 1), 1, "the last real one");
        assert_eq!(asked(5 * PIECES), 1 + SEGMENT_RETRIES as usize, "it may be a real one, so a single 404 doesn't end the track");
        let _ = std::fs::remove_dir_all(&d);
    }

    /// The only download's snapshot once it is finished. There is no Kotlin here to rewrap it, so it ends as `.ts`.
    async fn stream_finished(m: &Arc<Downloads>, within: Duration) -> Value {
        let t0 = Instant::now();
        loop {
            let cur = m.snapshots().first().cloned().unwrap_or(Value::Null);
            if cur["state"] == "finished" {
                return cur;
            }
            if cur["state"] == "verifying" && cur["mux_needed"] == true {
                m.finish_mux(cur["id"].as_str().unwrap(), false, None).unwrap();
                continue;
            }
            assert!(cur["state"] != "error", "stream failed: {cur}");
            assert!(t0.elapsed() < within, "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
    }

    /// The test stream, four segments at once, from a server set up by `set`.
    async fn stream_from(tag: &str, set: impl FnOnce(&HlsStats)) -> Arc<HlsStats> {
        stream_within(tag, stream::MAX_IN_FLIGHT_BYTES, set).await
    }

    /// The same on a phone with `memory` bytes for the segments of all streams.
    async fn stream_within(tag: &str, memory: u64, set: impl FnOnce(&HlsStats)) -> Arc<HlsStats> {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir(tag);
        let (port, stats) = serve_hls(false).await;
        set(&*stats);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        m.segment_memory.set_cap(memory);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4});
        m.add(&url, &opts.to_string()).unwrap();
        let snap = stream_finished(&m, Duration::from_secs(60)).await;
        assert!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap() == whole_stream(), "{tag}: wrong bytes");
        let _ = std::fs::remove_dir_all(&d);
        stats
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_stream_keeps_its_lane_connection_on_retry_and_across_tracks() {
        use tokio::io::{AsyncBufReadExt, BufReader};

        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let url = format!("http://{}/master.m3u8", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let requests = seen.clone();
        tokio::spawn(async move {
            while let Ok((sock, peer)) = listener.accept().await {
                let requests = requests.clone();
                tokio::spawn(async move {
                    let mut sock = BufReader::new(sock);
                    let mut line = String::new();
                    while sock.read_line(&mut line).await.unwrap_or(0) > 0 {
                        let path = line.split_whitespace().nth(1).unwrap_or("").to_owned();
                        loop {
                            line.clear();
                            if sock.read_line(&mut line).await.unwrap_or(0) == 0 {
                                return;
                            }
                            if line == "\r\n" { break; }
                        }
                        let (body, mime) = match path.as_str() {
                            "/master.m3u8" => (
                                b"#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=320x180,AUDIO=\"a\"\nvideo.m3u8\n".as_slice(),
                                "application/vnd.apple.mpegurl",
                            ),
                            "/video.m3u8" => (
                                b"#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nvideo.ts\n#EXT-X-ENDLIST\n".as_slice(),
                                "application/vnd.apple.mpegurl",
                            ),
                            "/audio.m3u8" => (
                                b"#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\naudio.ts\n#EXT-X-ENDLIST\n".as_slice(),
                                "application/vnd.apple.mpegurl",
                            ),
                            "/video.ts" | "/audio.ts" => {
                                let first = {
                                    let mut requests = requests.lock();
                                    let first = requests.is_empty();
                                    requests.push((path.clone(), peer.port()));
                                    first
                                };
                                if first {
                                    let response = b"HTTP/1.1 429 Too Many Requests\r\nRetry-After: 1\r\nContent-Length: 0\r\n\r\n";
                                    if sock.get_mut().write_all(response).await.is_err() { return; }
                                    line.clear();
                                    continue;
                                }
                                (b"\x47".as_slice(), "video/mp2t")
                            }
                            _ => return,
                        };
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: {mime}\r\n\r\n", body.len());
                        if sock.get_mut().write_all(head.as_bytes()).await.is_err()
                            || sock.get_mut().write_all(body).await.is_err() {
                            return;
                        }
                        line.clear();
                    }
                });
            }
        });

        let d = dir("hls-lane-reuse");
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let probe = m.probe_stream(&url, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let opts = json!({"stream":{"kind":"hls","variantId":probe.variants[0].id,
            "audioId":probe.audio_tracks[0].id},"stream_chunks":1});
        m.add(&url, &opts.to_string()).unwrap();
        tokio::time::timeout(Duration::from_secs(12), async {
            loop {
                let snap = m.snapshots().first().cloned().unwrap_or(Value::Null);
                if snap["state"] == "verifying" { break; }
                assert_ne!(snap["state"], "error", "{snap}");
                tokio::time::sleep(Duration::from_millis(15)).await;
            }
        }).await.unwrap();
        let requests = seen.lock();
        let port = requests[0].1;
        assert_eq!(&*requests, &[("/video.ts".into(), port), ("/video.ts".into(), port), ("/audio.ts".into(), port)]);
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    /// The storage can't keep what was written. The next sync works, but Android dropped the bytes of the failed one, so
    /// the stream isn't finished with them: it stops with the storage's error, and Retry fetches them again.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_stream_whose_sync_failed_is_not_finished_and_a_retry_fetches_it_again() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("hls-sync-failed");
        let (port, stats) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        *m.sync_fails_test.lock() = Some(libc::EIO);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4});
        m.add(&url, &opts.to_string()).unwrap();
        let t0 = Instant::now();
        let id = loop {
            let cur = m.snapshots().first().cloned().unwrap_or(Value::Null);
            if cur["state"] == "error" {
                break cur["id"].as_str().unwrap().to_string();
            }
            assert!(cur["state"] != "verifying" && cur["state"] != "finished", "it was taken for whole: {cur}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {cur}");
            tokio::time::sleep(Duration::from_millis(5)).await;
        };
        assert_eq!(m.state_of(&id), Some(State::Error(DlError::StorageUnavailable)));
        m.retry(&id).unwrap();
        let snap = stream_finished(&m, Duration::from_secs(60)).await;
        assert!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap() == whole_stream(), "wrong bytes");
        assert!(stats.nets.lock().iter().filter(|(p, _)| p == "/seg0.ts").count() > 1, "the lost bytes were not fetched again");
        let _ = std::fs::remove_dir_all(&d);
    }

    /// A server that allows one connection and tells every other one to come back in ten minutes: the next segment is
    /// asked for as soon as the connection is free. Also when the connection of the segment next to write breaks.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_allowed_connection_goes_from_segment_to_segment_without_a_wait() {
        for breaks in [false, true] {
            let stats = stream_from(&format!("hls-one-allowed-{breaks}"), |s| {
                s.one_allowed.store(600, Ordering::SeqCst);
                s.slow_second.store(breaks, Ordering::SeqCst);
                s.slow_second_breaks.store(breaks, Ordering::SeqCst);
            })
            .await;
            // The first burst only: no other connection is tried before the ten minutes are over.
            let refused = stats.refused.load(Ordering::SeqCst);
            assert!((1..=5).contains(&refused), "breaks {breaks}: the server refused {refused}");
            assert_eq!(stats.nets.lock().len(), PIECES + refused + usize::from(breaks), "breaks {breaks}");
        }
    }

    /// Memory for three segments of unstated size, which count as 8 MiB each until they are written.
    const ROOM_FOR_THREE: u64 = 3 * stream::UNKNOWN_SEGMENT_BYTES;

    /// The first segment is refused twice. By then the next two have arrived and hold the memory it leaves, and the
    /// fourth holds the only request the server takes and waits for memory, which is free only once the first is written.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn requests_that_wait_for_memory_make_way_for_the_segment_next_to_write() {
        let stats = stream_within("hls-memory-front", ROOM_FOR_THREE, |s| {
            s.no_length.store(true, Ordering::SeqCst);
            s.refuse_first.store(2, Ordering::SeqCst);
        })
        .await;
        assert_eq!(stats.refused.load(Ordering::SeqCst), 2, "the first segment was not refused twice");
    }

    /// The same for the key of the first segment: the second, a slow one, is answered when the ones around it hold the
    /// memory, so it waits for the first to be written while that one waits for its key. A refusal beside it is no reason
    /// to leave the server alone for ten minutes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn requests_that_wait_for_memory_make_way_for_a_key() {
        let stats = stream_within("hls-memory-key", ROOM_FOR_THREE, |s| {
            s.no_length.store(true, Ordering::SeqCst);
            s.keyed.store(true, Ordering::SeqCst);
            s.slow_second.store(true, Ordering::SeqCst);
            s.refuse_key.store(2, Ordering::SeqCst);
        })
        .await;
        assert_eq!(stats.refused.load(Ordering::SeqCst), 2, "the key was not refused twice");
    }

    /// Two streams on a phone with memory for two segments in all. Each goes on one segment at a time at worst, and
    /// together they never hold more than that and the segment next to write of each.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn two_streams_share_the_memory_and_both_finish() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("hls-shared-memory");
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let one = stream::UNKNOWN_SEGMENT_BYTES;
        m.segment_memory.set_cap(2 * one);
        for i in 0..2 {
            let (port, stats) = serve_hls(false).await;
            stats.no_length.store(true, Ordering::SeqCst);
            let url = format!("http://127.0.0.1:{port}/index.m3u8");
            let opts = json!({ "folder": d.join(i.to_string()), "stream": { "kind": "hls", "variantId": plan::media_variant_id(&url) }, "stream_chunks": 4 });
            m.add(&url, &opts.to_string()).unwrap();
        }
        let (t0, mut most) = (Instant::now(), 0);
        loop {
            most = most.max(m.segment_memory.held());
            let all = m.snapshots();
            for cur in all.iter().filter(|c| c["state"] == "verifying" && c["mux_needed"] == true) {
                m.finish_mux(cur["id"].as_str().unwrap(), false, None).unwrap();
            }
            if all.len() == 2 && all.iter().all(|c| c["state"] == "finished") {
                for cur in &all {
                    let file = PathBuf::from(cur["folder"].as_str().unwrap()).join(cur["name"].as_str().unwrap());
                    assert!(std::fs::read(file).unwrap() == whole_stream(), "wrong bytes");
                }
                break;
            }
            assert!(all.iter().all(|c| c["state"] != "error"), "a stream failed: {all:?}");
            assert!(t0.elapsed() < Duration::from_secs(60), "timed out: {all:?}");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        assert!(most <= 4 * one, "{most} bytes held at once");
        assert_eq!(m.segment_memory.held(), 0, "the streams ended and still hold memory");
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Without a request of its own the front segment waits for the ones behind it, so their bytes are what the stall
    /// clock counts, and only theirs over Wi-Fi.
    #[test]
    fn the_bytes_behind_the_front_segment_are_counted() {
        let flight = |seq, mobile| Flight { seq, handle: None, weight: 1, mobile, result: None, lane: 0, asked: Instant::now(), tries: 0, gone: 0, after: None };
        let w = Window(VecDeque::from([flight(4, false), flight(5, false), flight(6, true), flight(7, false)]));
        let budget = stream::ByteBudget::new(1024);
        for (seq, bytes) in [(4, 1), (5, 10), (6, 100), (7, 1000)] {
            budget.open(seq, None);
            budget.progress(seq).unwrap().store(bytes, Ordering::Relaxed);
        }
        assert_eq!(w.got_behind(&budget), 1010);
    }

    /// The server served the stream and then refuses every request: that is about the stream itself, so nothing is asked
    /// for before the whole `Retry-After` is over, although the server would have answered sooner.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_server_that_refuses_the_whole_stream_gets_its_whole_break() {
        let stats = stream_from("hls-break", |s| s.break_secs.store(4, Ordering::SeqCst)).await;
        let asks = stats.asks.lock();
        let last = asks.iter().rposition(|(_, refused)| *refused).expect("the server refused nothing");
        let gap = asks[last + 1].0 - asks[last].0;
        assert!(gap >= Duration::from_secs(4), "asked again after {gap:?}");
        // One burst and a try on the connection that was free: a server in a break is not asked again and again.
        assert!(asks.iter().filter(|(_, refused)| *refused).count() <= 8, "{asks:?}");
    }

    /// The segment next to write is a big one, and the ones behind it take the link: a fair share of it, so its bytes
    /// need a minute, or all of it, so it gets none until they are done. The stall rule gives up after 40 s without a
    /// written byte, which would throw away the big segment and every half-fetched one. Neither may happen: each segment
    /// is asked for once. (The whole stream takes about 62 s on this link in any order.)
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_big_segment_next_to_write_is_never_cut_for_the_ones_behind_it() {
        let one = |mode: usize| async move {
            let d = dir(&format!("hls-one-link-{mode}"));
            let (port, stats) = serve_hls(false).await;
            stats.one_link.store(mode, Ordering::SeqCst);
            let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
            let url = format!("http://127.0.0.1:{port}/index.m3u8");
            let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":6});
            m.add(&url, &opts.to_string()).unwrap();
            let snap = stream_finished(&m, Duration::from_secs(180)).await;
            let want: Vec<u8> = (0..PIECES).flat_map(link_piece).collect();
            assert!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap() == want, "mode {mode}: wrong bytes");
            let mut asked: Vec<String> = stats.nets.lock().iter().map(|(p, _)| p.clone()).collect();
            assert_eq!(asked.iter().filter(|p| *p == "/seg0.ts").count(), 1, "mode {mode}: the first segment was cut: {asked:?}");
            let total = asked.len();
            asked.sort();
            asked.dedup();
            assert_eq!((asked.len(), total), (PIECES, PIECES), "mode {mode}: segments were fetched twice");
            let _ = std::fs::remove_dir_all(&d);
        };
        tokio::join!(one(1), one(2));
    }

    /// Downloads the test stream, four segments at once, with a slow second one. Returns every segment asked for.
    async fn slow_second(tag: &str, breaks: bool) -> Vec<String> {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir(tag);
        let (port, stats) = serve_hls(false).await;
        stats.slow_second.store(true, Ordering::SeqCst);
        stats.slow_second_breaks.store(breaks, Ordering::SeqCst);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":4});
        m.add(&url, &opts.to_string()).unwrap();
        let snap = stream_finished(&m, Duration::from_secs(60)).await;
        assert_eq!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap(), whole_stream());
        assert!(stats.wifi_max.load(Ordering::SeqCst) <= 4, "more requests open than the setting");
        // The first, the slow second, and more than the three that fit beside it.
        let asked = stats.asked_behind_slow.load(Ordering::SeqCst);
        assert!(asked > 5, "only {asked} segments were asked for while the second one was slow");
        let _ = std::fs::remove_dir_all(&d);
        let nets = stats.nets.lock();
        nets.iter().map(|(p, _)| p.clone()).collect()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn expired_first_segment_refreshes_the_probe_once_before_writing() {
        let _g = crate::boost::test_lock();
        let (_m, d, stats, snap, _) = run_hls("expired-plan", false, false, true).await;
        assert_eq!(stats.playlists.load(Ordering::SeqCst), 2);
        assert_eq!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap(), whole_stream());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn expired_midstream_rechecks_all_saved_segments_before_continuing() {
        for code in [401, 403, 410] {
            let stats = stream_from(&format!("expired-later-{code}"), |s| s.expire_later.store(code, Ordering::SeqCst)).await;
            assert_eq!(stats.playlists.load(Ordering::SeqCst), 2);
            for idx in 0..3 {
                let expected = format!("/seg{idx}.ts");
                assert_eq!(stats.nets.lock().iter().filter(|(u, _)| *u == expected).count(), 2);
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn expired_midstream_interruption_cannot_skip_saved_prefix_proof() {
        let _g = crate::boost::test_lock();
        boost_reset();
        let d = dir("expiry-paused");
        let (port, stats) = serve_hls(false).await;
        stats.expire_later.store(410, Ordering::SeqCst);
        let pending = stats.renewal.lock().await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":2});
        m.add(&url, &opts.to_string()).unwrap();
        tokio::time::timeout(Duration::from_secs(10), async {
            while stats.playlists.load(Ordering::SeqCst) < 2 {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.unwrap();
        let stored: StoreFile = serde_json::from_slice(&std::fs::read(d.join(STORE_FILE)).unwrap()).unwrap();
        let record = &stored.downloads[0];
        assert!(record.verify_stream_prefix);
        let id = &record.id;
        m.pause(id).unwrap();
        stats.change_prefix.store(true, Ordering::SeqCst);
        drop(pending);
        assert_eq!(m.state_of(id), Some(State::Paused(PauseReason::User)));
        m.resume(id).unwrap();
        tokio::time::timeout(Duration::from_secs(10), async {
            while m.state_of(id) != Some(State::Error(DlError::FileChanged)) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.unwrap();
        assert_eq!(m.inner.lock().records[id].held, 3 * PIECE_LEN as u64);
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn expired_midstream_stops_on_changed_media_or_repeated_expiry() {
        let _g = crate::boost::test_lock();
        boost_reset();
        for changed in [true, false] {
            let d = dir(if changed { "expiry-changed" } else { "expiry-repeat" });
            let (port, stats) = serve_hls(false).await;
            stats.expire_later.store(410, Ordering::SeqCst);
            stats.repeat_expiry.store(!changed, Ordering::SeqCst);
            stats.change_prefix.store(changed, Ordering::SeqCst);
            let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
            let url = format!("http://127.0.0.1:{port}/index.m3u8");
            let opts = json!({"stream":{"kind":"hls","variantId":plan::media_variant_id(&url)},"stream_chunks":2});
            m.add(&url, &opts.to_string()).unwrap();
            // Both plans can exhaust the segment retry backoff before the transfer asks for a new link.
            let retry_budget: Duration = (0..SEGMENT_RETRIES).map(|attempt| backoff_delay(attempt, None, 1.0)).sum();
            let deadline = Instant::now() + 2 * retry_budget + Duration::from_secs(5);
            loop {
                let cur = m.snapshots().first().cloned().unwrap_or(Value::Null);
                if cur["state"] == "error" || cur["state"] == "needs_link" {
                    assert_eq!(cur["state"], if changed { "error" } else { "needs_link" });
                    break;
                }
                assert!(Instant::now() < deadline, "unexpected transfer: {cur}");
                tokio::time::sleep(Duration::from_millis(15)).await;
            }
            assert_eq!(stats.playlists.load(Ordering::SeqCst), 2);
            assert_eq!(m.inner.lock().records.values().next().unwrap().held, 3 * PIECE_LEN as u64);
            m.shutdown();
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn with_boost_off_stream_segments_never_use_the_relay() {
        let _g = crate::boost::test_lock();
        let (_m, d, stats, snap, _) = run_hls("hls-off", false, false, false).await;
        assert_eq!(stats.playlists.load(Ordering::SeqCst), 1, "immediate transfer repeated the probe");
        assert_eq!(std::fs::read(d.join(snap["name"].as_str().unwrap())).unwrap(), whole_stream());
        assert!(stats.nets.lock().iter().all(|(_, mobile)| !*mobile));
        assert_eq!(snap["bytes_mobile"].as_u64(), Some(0));
        assert_eq!(snap["boost_mobile_bytes"].as_u64(), Some(0));
        assert_eq!(snap["segments_mobile"].as_u64(), Some(0));
        boost_reset();
        let _ = std::fs::remove_dir_all(&d);
    }

    struct RestoredHlsPair {
        manager: Arc<Downloads>,
        stats: Arc<HlsStats>,
        url: String,
        fresh: String,
        saved: StreamSpec,
        parts: Vec<(PathBuf, Vec<u8>)>,
    }

    async fn restored_hls_pair(d: &Path) -> RestoredHlsPair {
        restored_hls_pair_with_ranges(d, None).await
    }

    /// Missing range metadata reproduces checkpoints saved by older builds.
    async fn restored_hls_pair_with_ranges(d: &Path, ranged: Option<bool>) -> RestoredHlsPair {
        let (port, stats) = serve_hls(false).await;
        let url = format!("http://127.0.0.1:{port}/choice.m3u8");
        let fresh = format!("http://127.0.0.1:{port}/shuffled.m3u8");
        let build = || Downloads::build(tokio::runtime::Handle::current(), None, d, d, None, vec![]);
        let probe_opts = r#"{"list_stream_qualities":true}"#;
        let old = {
            let m = build();
            let p = m.probe_stream(&url, probe_opts).await.unwrap();
            m.shutdown();
            p
        };
        let mut record = waiting_record("dl_s", d);
        record.state = State::NeedsLink;
        record.url = url.clone();
        record.mux_needed = false;
        let mut parts = Vec::new();
        let mut tracks = Vec::new();
        for (i, role) in [stream::TrackRole::Video, stream::TrackRole::Audio].into_iter().enumerate() {
            let file = d.join(plan::part_file_name(&record.name, role));
            let body = piece(i * 2 * PIECES);
            let bytes = body.len() as u64;
            std::fs::write(&file, &body).unwrap();
            parts.push((file, body));
            tracks.push(TrackSide { done: 1, bytes, total: PIECES, last_len: Some(bytes) });
        }
        let side = sidecar_path(d, &record.name);
        let mut checkpoint = Sidecar::new(&url, &record.name, None, None);
        checkpoint.stream = Some(StreamSide { ranged, tracks });
        for (path, _) in &parts {
            let file = File::open(path).unwrap();
            checkpoint.stream_files.push((path.file_name().unwrap().to_string_lossy().into_owned(), publication::identity(&file).unwrap()));
        }
        checkpoint.save(&side).unwrap();
        parts.push((side.clone(), std::fs::read(&side).unwrap()));
        let r = record.stream.as_mut().unwrap();
        r.variant_id = old.variants.iter().find(|v| v.height == Some(180)).unwrap().id.clone();
        r.audio_id = Some(old.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("en")).unwrap().id.clone());
        r.segments_done = 2;
        r.segments_total = PIECES * 2;
        let saved = r.spec();
        let store = StoreFile { version: 1, downloads: vec![record] };
        std::fs::write(d.join(STORE_FILE), serde_json::to_vec(&store).unwrap()).unwrap();

        let manager = build();
        RestoredHlsPair { manager, stats, url, fresh, saved, parts }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_stream_relink_keeps_the_old_choice_through_restart() {
        let d = dir("hls-relink-save");
        let RestoredHlsPair { manager: m, url, fresh, parts, .. } = restored_hls_pair(&d).await;
        m.update("dl_s", |r, _| {
            r.queued = true;
            let old = r.stream.as_mut().unwrap();
            old.variant_id = "v1".into();
            old.audio_id = Some("a1".into());
        });
        assert!(m.save());
        let probe = m.probe_stream(&fresh, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let video = &probe.variants.iter().find(|v| v.height == Some(180)).unwrap().id;
        let en = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("en")).unwrap().id;
        let options = |paused: bool| json!({"paused":paused, "start":!paused, "confirmed_stream":{"kind":"hls",
            "variant_id":video, "audio_id":en}}).to_string();
        let check_old = |manager: &Downloads| {
            let inner = manager.inner.lock();
            let row = &inner.records["dl_s"];
            assert_eq!(row.state, State::NeedsLink);
            assert_eq!(row.url, url);
            assert!(row.queued);
            let stream = row.stream.as_ref().unwrap();
            assert_eq!(stream.variant_id, "v1");
            assert_eq!(stream.audio_id.as_deref(), Some("a1"));
            assert!(!row.start_paused && !row.verify_stream_prefix);
            assert!(inner.live["dl_s"].task.is_none());
            for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        };

        // Allow staging and force only the final list rename to fail.
        let path = d.join(STORE_FILE);
        let saved = d.join("saved-list");
        std::fs::rename(&path, &saved).unwrap();
        std::fs::create_dir(&path).unwrap();
        for paused in [false, true] {
            let error = m.refresh_url("dl_s", &fresh, &options(paused)).await.unwrap_err();
            assert_eq!(error.code, ErrorCode::StorageUnavailable);
            check_old(&m);
        }
        drop(m);
        std::fs::remove_dir(&path).unwrap();
        std::fs::rename(&saved, &path).unwrap();
        let open = || Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let m = open();
        check_old(&m);
        m.refresh_url("dl_s", &fresh, &options(true)).await.unwrap();
        // No shutdown save may mask a missed commit.
        drop(m);
        let m = open();
        {
            let inner = m.inner.lock();
            let row = &inner.records["dl_s"];
            assert_eq!(row.state, State::Paused(PauseReason::User));
            assert_eq!(row.url, fresh);
            let stream = row.stream.as_ref().unwrap();
            assert_eq!(&stream.variant_id, video);
            assert_eq!(stream.audio_id.as_ref(), Some(en));
            assert!(row.verify_stream_prefix);
        }
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn legacy_main_track_stays_in_place_and_only_rechecks_its_saved_prefix() {
        let d = dir("hls-legacy-main");
        let (port, stats) = serve_hls(false).await;
        let url = format!("http://127.0.0.1:{port}/master.m3u8");
        let fresh = format!("{url}?v=good");
        let mut record = waiting_record("dl_s", &d);
        record.state = State::NeedsLink;
        record.url = url.clone();
        record.mux_needed = false;
        // A kill left the list at two segments, while the checkpoint reached three.
        let prefix: Vec<u8> = (0..3).flat_map(piece).collect();
        record.held = (2 * PIECE_LEN) as u64;
        let s = record.stream.as_mut().unwrap();
        s.variant_id = "v0".into();
        s.segments_done = 2;
        s.segments_total = PIECES;
        let part = d.join(plan::part_file_name(&record.name, stream::TrackRole::Main));
        std::fs::write(&part, &prefix).unwrap();
        let path = sidecar_path(&d, &record.name);
        let mut side = Sidecar::new(&url, &record.name, None, None);
        side.stream = Some(StreamSide { ranged: None, tracks: vec![TrackSide {
            done: 3, bytes: prefix.len() as u64, total: PIECES, last_len: Some(PIECE_LEN as u64),
        }] });
        side.save(&path).unwrap();
        let name = record.name.clone();
        let store = StoreFile { version: 1, downloads: vec![record] };
        std::fs::write(d.join(STORE_FILE), serde_json::to_vec(&store).unwrap()).unwrap();
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let probe = m.probe_stream(&fresh, "{}").await.unwrap();
        let video = &probe.variants[0].id;
        let opts = json!({"paused":true, "confirmed_stream":{"kind":"hls","variant_id":video}}).to_string();
        assert!(m.refresh_url("dl_s", &fresh, "{}").await.is_err());
        assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
        assert_eq!(m.inner.lock().records["dl_s"].url, url);
        m.refresh_url("dl_s", &fresh, &opts).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        assert_eq!(std::fs::read(&part).unwrap(), prefix);
        assert_eq!(Sidecar::load(&path).unwrap(), side);
        let row = m.inner.lock().records["dl_s"].clone();
        assert!(row.relinked_checkpoint.is_some());
        assert!(files::stream_checkpoint(&row).is_some());
        let mut changed = side.clone();
        changed.stream.as_mut().unwrap().tracks[0].done -= 1;
        changed.save(&path).unwrap();
        assert!(files::stream_checkpoint(&row).is_none(), "a changed query keeps the same public URL");
        side.save(&path).unwrap();
        assert_eq!(stats.nets.lock().len(), 3);
        stats.nets.lock().clear();
        m.resume("dl_s").unwrap();
        let snap = stream_finished(&m, Duration::from_secs(30)).await;
        assert_eq!(snap["id"], "dl_s");
        assert_eq!(snap["name"], name);
        assert_eq!(std::fs::read(d.join(&name)).unwrap(), whole_stream());
        assert_eq!(stats.nets.lock().len(), PIECES);
        assert!(m.inner.lock().records["dl_s"].relinked_checkpoint.is_none());
        assert_eq!(m.snapshots().len(), 1);
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn legacy_choice_requires_each_held_track_again_when_the_writer_reopens() {
        let d = dir("hls-legacy-recovery");
        let RestoredHlsPair { manager: m, stats, url, fresh, saved, parts } = restored_hls_pair(&d).await;
        m.update("dl_s", |r, _| {
            let old = r.stream.as_mut().unwrap();
            old.variant_id = "v1".into();
            old.audio_id = Some("a1".into());
        });
        let probe = m.probe_stream(&fresh, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let video = &probe.variants.iter().find(|v| v.height == Some(180)).unwrap().id;
        let en = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("en")).unwrap().id;
        let hi = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("hi")).unwrap().id;
        let options = |audio: &str| json!({"paused":true, "confirmed_stream":{"kind":"hls",
            "variant_id":video, "audio_id":audio}}).to_string();
        let refused = m.refresh_url("dl_s", &fresh, &options(hi)).await.unwrap_err();
        assert_eq!(refused.code, ErrorCode::FileChanged);
        assert_eq!(m.inner.lock().records["dl_s"].url, url);
        assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
        for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        m.refresh_url("dl_s", &fresh, &options(en)).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        let spec = m.inner.lock().records["dl_s"].stream.as_ref().unwrap().spec();
        assert_eq!(spec.variant_id, *video);
        assert_eq!(spec.audio_id, saved.audio_id);
        m.shutdown();
        drop(m);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let replaced = piece(1);
        std::fs::write(&parts[0].0, &replaced).unwrap();
        stats.nets.lock().clear();
        m.resume("dl_s").unwrap();
        let start = Instant::now();
        while m.state_of("dl_s") != Some(State::Error(DlError::FileChanged)) {
            assert!(start.elapsed() < Duration::from_secs(10), "unexpected state: {:?}", m.state_of("dl_s"));
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(std::fs::read(&parts[0].0).unwrap(), replaced);
        assert_eq!(std::fs::read(&parts[1].0).unwrap(), parts[1].1);
        assert_eq!(std::fs::read(&parts[2].0).unwrap(), parts[2].1);
        assert!(stats.nets.lock().iter().all(|(path, _)| path == "/seg0.ts"));
        m.retry("dl_s").unwrap();
        assert!(!m.inner.lock().records["dl_s"].verify_stream_prefix);
        assert_selected_pair(&m, &parts).await;
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_network_hold_during_prefix_verification_prevents_the_next_request() {
        let d = dir("hls-prefix-hold");
        let RestoredHlsPair { manager: m, fresh, url, stats, parts, saved } = restored_hls_pair(&d).await;
        m.update("dl_s", |r, _| {
            let old = r.stream.as_mut().unwrap();
            old.variant_id = "v1".into();
            old.audio_id = Some("a1".into());
        });
        let probe = m.probe_stream(&fresh, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let video = &probe.variants.iter().find(|v| v.height == Some(180)).unwrap().id;
        let opts = json!({"paused":true, "confirmed_stream":{"kind":"hls",
            "variant_id":video, "audio_id":saved.audio_id}}).to_string();
        assert!(m.save());
        let before = std::fs::read(d.join(STORE_FILE)).unwrap();
        for timeout in [true, false] {
            stats.nets.lock().clear();
            let first = stats.link.lock().await;
            let mut request = Box::pin(m.refresh_url("dl_s", &fresh, &opts));
            let wait = async {
                while stats.nets.lock().is_empty() {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            };
            tokio::select! {
                _ = &mut request => panic!("finished before the first reply"),
                ready = tokio::time::timeout(Duration::from_secs(10), wait) => ready.unwrap(),
            }
            if timeout {
                // Same cancellation boundary as Engine::run, with a short test deadline.
                assert!(tokio::time::timeout(Duration::from_millis(20), request).await.is_err());
                drop(first);
            } else {
                m.set_blocked(&["wifi_only".to_string()]);
                drop(first);
                assert_eq!(request.await.unwrap_err().code, ErrorCode::Blocked);
            }
            assert_eq!(stats.nets.lock().len(), 1, "only the first prefix may have been requested");
            assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
            let rec = m.inner.lock().records["dl_s"].clone();
            assert_eq!(rec.url, url);
            let old = rec.stream.as_ref().unwrap();
            assert_eq!(old.variant_id, "v1");
            assert_eq!(old.audio_id.as_deref(), Some("a1"));
            assert!(!rec.verify_stream_prefix);
            assert_eq!(std::fs::read(d.join(STORE_FILE)).unwrap(), before);
            for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        }
        m.set_blocked(&[]);
        m.refresh_url("dl_s", &fresh, &opts).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn recovered_pair_survives_a_cold_start_and_a_second_signed_link() {
        let d = dir("hls-recovered-pair");
        let RestoredHlsPair { manager: m, fresh, saved, mut parts, stats, .. } = restored_hls_pair(&d).await;
        // A serial writer finished the video and started the selected audio.
        parts[0].1 = (0..PIECES).flat_map(piece).collect();
        std::fs::write(&parts[0].0, &parts[0].1).unwrap();
        let mut checkpoint = Sidecar::load(&parts[2].0).unwrap();
        let video_side = &mut checkpoint.stream.as_mut().unwrap().tracks[0];
        video_side.done = PIECES;
        video_side.bytes = parts[0].1.len() as u64;
        checkpoint.save(&parts[2].0).unwrap();
        parts[2].1 = std::fs::read(&parts[2].0).unwrap();
        m.update("dl_s", |r, _| {
            r.held = (parts[0].1.len() + parts[1].1.len()) as u64;
            r.stream.as_mut().unwrap().segments_done = PIECES + 1;
            let old = r.stream.as_mut().unwrap();
            old.variant_id = "v1".into();
            old.audio_id = Some("a1".into());
        });
        let probe = m.probe_stream(&fresh, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let video = &probe.variants.iter().find(|v| v.height == Some(180)).unwrap().id;
        let opts = json!({"paused":true, "confirmed_stream":{"kind":"hls",
            "variant_id":video, "audio_id":saved.audio_id}}).to_string();
        m.refresh_url("dl_s", &format!("{fresh}?token=first"), &opts).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        m.shutdown();
        drop(m);
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
        assert!(m.inner.lock().records["dl_s"].verify_stream_prefix);
        let second = format!("{fresh}?token=second");
        stats.redistribute.store(true, Ordering::SeqCst);
        assert_eq!(m.refresh_url("dl_s", &second, &opts).await.unwrap_err().code, ErrorCode::FileChanged);
        assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
        stats.redistribute.store(false, Ordering::SeqCst);
        m.refresh_url("dl_s", &second, &opts).await.unwrap();
        for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        m.resume("dl_s").unwrap();
        assert_selected_pair(&m, &parts).await;
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    async fn assert_selected_pair(m: &Downloads, parts: &[(PathBuf, Vec<u8>)]) {
        let start = Instant::now();
        loop {
            let state = m.state_of("dl_s");
            if state == Some(State::Verifying) { break; }
            assert!(matches!(state, Some(State::Queued | State::Resolving | State::Downloading)), "{state:?}");
            assert!(start.elapsed() < Duration::from_secs(30), "writer did not reach the join");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(m.snapshots()[0]["mux_language"], "en");
        for (idx, first) in [0, 2 * PIECES].into_iter().enumerate() {
            let actual = std::fs::read(&parts[idx].0).unwrap();
            let expected: Vec<u8> = (first..first + PIECES).flat_map(piece).collect();
            assert!(actual == expected, "wrong track {idx}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restored_hls_confirms_only_the_saved_video_and_sound_after_reorder() {
        let d = dir("hls-confirmed-reorder");
        let RestoredHlsPair { manager: m, stats, url, fresh, saved, parts } = restored_hls_pair_with_ranges(&d, Some(false)).await;
        let probe = m.probe_stream(&fresh, r#"{"list_stream_qualities":true}"#).await.unwrap();
        let video = &probe.variants.iter().find(|v| v.height == Some(180)).unwrap().id;
        let large = &probe.variants.iter().find(|v| v.height == Some(360)).unwrap().id;
        let en = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("en")).unwrap().id;
        let hi = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("hi")).unwrap().id;
        assert_ne!(&saved.variant_id, video, "the automatic sound suffix must change");
        assert_eq!(saved.audio_id.as_ref(), Some(en));
        let options = |v: &str, a: Option<&str>| serde_json::json!({
            "paused": true, "confirmed_stream": {"kind":"hls", "variant_id":v, "audio_id":a}
        }).to_string();
        let verify = |expected: &str| {
            let inner = m.inner.lock();
            let rec = &inner.records["dl_s"];
            assert_eq!(rec.url, expected);
            assert_eq!(rec.stream.as_ref().unwrap().spec(), saved);
            assert_eq!(rec.stream.as_ref().unwrap().segments_done, 2);
            assert_eq!(rec.held, (parts[0].1.len() + parts[1].1.len()) as u64);
            for (path, bytes) in &parts {
                assert!(std::fs::read(path).unwrap() == *bytes, "changed {}", path.display());
            }
        };
        verify(&url);
        for bad in [options(large, Some(en)), options(video, Some(hi)), options(video, None)] {
            let err = m.refresh_url("dl_s", &fresh, &bad).await.unwrap_err();
            assert_eq!(err.code, ErrorCode::FileChanged);
            assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
            verify(&url);
        }
        let good = options(video, Some(en));
        assert_eq!(m.refresh_url_if("dl_s", &fresh, &good, &|| false).await.unwrap_err().code, ErrorCode::InvalidState);
        verify(&url);
        m.refresh_url("dl_s", &fresh, &good).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        verify(&fresh);
        let row = m.inner.lock().records["dl_s"].clone();
        assert!(files::stream_checkpoint(&row).is_some());
        let mut changed = Sidecar::load(&parts[2].0).unwrap();
        changed.stream.as_mut().unwrap().tracks[0].done += 1;
        changed.save(&parts[2].0).unwrap();
        assert!(files::stream_checkpoint(&row).is_none());
        std::fs::write(&parts[2].0, &parts[2].1).unwrap();
        assert!(stats.nets.lock().is_empty(), "no media requests before Resume");
        stats.paired.store(true, Ordering::SeqCst);
        m.resume("dl_s").unwrap();
        let start = Instant::now();
        loop {
            let state = m.state_of("dl_s");
            if state == Some(State::Verifying) {
                break;
            }
            assert!(matches!(state, Some(State::Queued | State::Resolving | State::Downloading)), "unexpected state: {state:?}");
            assert!(start.elapsed() < Duration::from_secs(30), "writer did not reach the join");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let mut wanted = Vec::new();
        let mut total = 0u64;
        for (i, first) in [0, 2 * PIECES].into_iter().enumerate() {
            let (file, prefix) = &parts[i];
            let actual = std::fs::read(file).unwrap();
            assert!(actual.starts_with(prefix), "changed prefix for track {i}");
            let expected: Vec<u8> = (first..first + PIECES).flat_map(piece).collect();
            assert!(actual == expected, "wrong full track {i}, got {} bytes", actual.len());
            total += actual.len() as u64;
            wanted.extend((first + 1..first + PIECES).map(|n| format!("/seg{n}.ts")));
        }
        let mut asked: Vec<String> = stats.nets.lock().iter().map(|(path, _)| path.clone()).collect();
        asked.sort();
        wanted.sort();
        assert_eq!(stats.first_pieces.load(Ordering::SeqCst), 3);
        assert_eq!(asked, wanted, "only the missing segments of the selected tracks");
        {
            let inner = m.inner.lock();
            let rec = &inner.records["dl_s"];
            assert!(rec.mux_needed);
            assert_eq!(rec.held, total);
            assert_eq!(rec.stream.as_ref().unwrap().segments_done, PIECES * 2);
            assert_eq!(rec.stream.as_ref().unwrap().spec(), saved);
        }
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    fn hls_pair_options(saved: &StreamSpec, confirmed: bool) -> String {
        let mut opts = serde_json::json!({ "paused": true });
        if confirmed {
            opts["confirmed_stream"] = serde_json::json!({
                "kind": "hls", "variant_id": saved.variant_id, "audio_id": saved.audio_id,
            });
        }
        opts.to_string()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn paused_stream_rebind_requires_confirmation_and_prefix_proof_and_preserves_pause() {
        let d = dir("paused-stream-rebind");
        let RestoredHlsPair { manager: m, stats, fresh, saved, parts, .. } = restored_hls_pair(&d).await;
        let opts = hls_pair_options(&saved, true);
        m.refresh_url("dl_s", &fresh, &opts).await.unwrap();
        let next = format!("{fresh}?token=replacement");
        assert_eq!(m.refresh_url("dl_s", &next, "{}").await.unwrap_err().code, ErrorCode::InvalidState);
        stats.redistribute.store(true, Ordering::SeqCst);
        assert_eq!(m.refresh_url("dl_s", &next, &opts).await.unwrap_err().code, ErrorCode::FileChanged);
        assert_eq!(m.inner.lock().records["dl_s"].url, fresh);
        stats.redistribute.store(false, Ordering::SeqCst);
        m.refresh_url("dl_s", &next, &opts).await.unwrap();
        assert_eq!(m.state_of("dl_s"), Some(State::Paused(PauseReason::User)));
        assert_eq!(m.inner.lock().records["dl_s"].url, next);
        assert!(m.inner.lock().records["dl_s"].verify_stream_prefix);
        for (file, data) in &parts { assert_eq!(&std::fs::read(file).unwrap(), data); }
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn paused_stream_rebind_drops_a_stale_verification() {
        let d = dir("paused-stream-stale");
        let RestoredHlsPair { manager: m, stats, fresh, saved, .. } = restored_hls_pair(&d).await;
        let opts = hls_pair_options(&saved, true);
        m.refresh_url("dl_s", &fresh, &opts).await.unwrap();
        let next = format!("{fresh}?token=late");
        let err = m.refresh_url_if("dl_s", &next, &opts, &|| false).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidState);
        assert!(stats.nets.lock().is_empty());
        let first = stats.link.lock().await;
        let mut request = Box::pin(m.refresh_url("dl_s", &next, &opts));
        let wait = async {
            while stats.nets.lock().is_empty() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        };
        tokio::select! {
            _ = &mut request => panic!("finished before the first reply"),
            ready = tokio::time::timeout(Duration::from_secs(10), wait) => ready.unwrap(),
        }
        let winner = format!("{fresh}?token=winner");
        m.update("dl_s", |r, live| { r.url = winner.clone(); live.sidecar_changed(); });
        drop(first);
        assert_eq!(request.await.unwrap_err().code, ErrorCode::InvalidState);
        assert_eq!(stats.nets.lock().len(), 1);
        assert_eq!(m.inner.lock().records["dl_s"].url, winner);
        assert_eq!(m.state_of("dl_s"), Some(State::Paused(PauseReason::User)));
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hls_relink_rejects_a_different_track_shape_before_rebinding() {
        let d = dir("hls-relink-track-shape");
        let RestoredHlsPair { manager: m, stats, url, fresh, saved, parts } = restored_hls_pair(&d).await;
        stats.redistribute.store(true, Ordering::SeqCst);
        for confirmed in [true, false] {
            let fault = m.refresh_url("dl_s", &fresh, &hls_pair_options(&saved, confirmed)).await.unwrap_err();
            assert_eq!(fault.code, ErrorCode::FileChanged);
            assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
            assert_eq!(m.inner.lock().records["dl_s"].url, url);
            for (path, bytes) in &parts {
                assert!(std::fs::read(path).unwrap() == *bytes, "relink changed {}", path.display());
            }
        }
        assert!(stats.nets.lock().is_empty(), "no segment requests for the rejected pair");
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hls_resume_rechecks_track_shape_before_rewriting_the_checkpoint_or_parts() {
        let d = dir("hls-resume-track-shape");
        let RestoredHlsPair { manager: m, stats, fresh, saved, parts, .. } = restored_hls_pair(&d).await;
        m.refresh_url("dl_s", &fresh, &hls_pair_options(&saved, true)).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        // The fresh pair changes after the link was accepted while paused. Both versions total 48 segments.
        stats.redistribute.store(true, Ordering::SeqCst);
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.resume("dl_s").unwrap();
        let started = Instant::now();
        loop {
            let state = m.state_of("dl_s");
            let truncated = parts[..2].iter().all(|(path, _)| std::fs::metadata(path).unwrap().len() == 0);
            if state == Some(State::Error(DlError::FileChanged)) || truncated {
                break;
            }
            assert!(matches!(state, Some(State::Queued | State::Resolving | State::Downloading)), "unexpected state: {state:?}");
            assert!(started.elapsed() < Duration::from_secs(5), "writer did not reach startup");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        for (path, bytes) in &parts {
            let actual = std::fs::read(path).unwrap();
            assert!(&actual == bytes, "resume changed {} from {} to {} bytes", path.display(), bytes.len(), actual.len());
        }
        assert_eq!(m.state_of("dl_s"), Some(State::Error(DlError::FileChanged)));
        assert!(stats.nets.lock().is_empty(), "no segment requests before checking the saved shape");
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn obsolete_renewal_cannot_replace_a_waiting_stream_link() {
        let d = dir("hls-obsolete-renewal");
        let (port, _) = serve_hls(false).await;
        let url = format!("http://127.0.0.1:{port}/master.m3u8");
        let fresh = format!("{url}?fresh=1");
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let probe = m.probe_stream(&url, "{}").await.unwrap();
        let held = piece(0);
        let mut record = waiting_record("dl_s", &d);
        record.state = State::NeedsLink;
        record.url = url.clone();
        record.mux_needed = false;
        record.held = held.len() as u64;
        let stream = record.stream.as_mut().unwrap();
        stream.variant_id = probe.variants[0].id.clone();
        stream.segments_done = 1;
        stream.segments_total = PIECES;
        let part = d.join(plan::part_file_name(&record.name, stream::TrackRole::Main));
        let side = sidecar_path(&d, &record.name);
        std::fs::write(&part, &held).unwrap();
        let mut saved = Sidecar::new(&url, &record.name, None, None);
        saved.stream = Some(StreamSide { ranged: None, tracks: vec![TrackSide {
            done: 1, bytes: record.held, total: PIECES, last_len: Some(record.held),
        }] });
        saved.save(&side).unwrap();
        let saved_bytes = std::fs::read(&side).unwrap();
        {
            let mut inner = m.inner.lock();
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), record);
        }

        let opts = r#"{"paused":true}"#;
        let stale = m.refresh_url_if("dl_s", &fresh, opts, &|| false).await.unwrap_err();
        assert_eq!(stale.code, ErrorCode::InvalidState);
        assert_eq!(m.state_of("dl_s"), Some(State::NeedsLink));
        assert_eq!(m.inner.lock().records["dl_s"].url, url);
        assert_eq!(std::fs::read(&part).unwrap(), held);
        assert_eq!(std::fs::read(&side).unwrap(), saved_bytes);

        m.refresh_url_if("dl_s", &fresh, opts, &|| true).await.unwrap();
        assert!(matches!(m.state_of("dl_s"), Some(State::Paused(_))));
        assert_eq!(m.inner.lock().records["dl_s"].url, fresh);
        assert_eq!(std::fs::read(&part).unwrap(), held);
        assert_eq!(std::fs::read(&side).unwrap(), saved_bytes);
        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    fn restored_parts_record(id: &str, folder: &Path, state: State) -> DlRecord {
        DlRecord {
            id: id.into(),
            url: "https://x.test/video.mp4".into(),
            name: "Video 1080p.mp4".into(),
            folder: folder.to_string_lossy().into_owned(),
            state,
            from_read: true,
            stream: Some(StreamRec {
                kind: crate::http_dl::stream::StreamKind::Parts,
                variant_id: "v1".into(),
                audio_id: None,
                segments_done: 0,
                segments_total: 0,
                chunks: 6,
            }),
            ..DlRecord::default()
        }
    }

    async fn wait_for_probe_end(m: &Arc<Downloads>, id: &str) -> Value {
        let t0 = Instant::now();
        loop {
            let snap = m
                .snapshots()
                .into_iter()
                .find(|s| s["id"] == id)
                .unwrap_or(Value::Null);
            let st = snap["state"].as_str().unwrap_or("");
            if st != "resolving" && !st.is_empty() {
                return snap;
            }
            assert!(t0.elapsed() < Duration::from_secs(10), "timed out waiting for probe: {snap}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    async fn serve_status(status: u16) -> u16 {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let _ = sock.read(&mut buf).await;
                    let reason = if status == 404 { "Not Found" } else { "Gone" };
                    let resp = format!("HTTP/1.1 {status} {reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    let _ = sock.write_all(resp.as_bytes()).await;
                    let _ = sock.shutdown().await;
                });
            }
        });
        port
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restored_parts_download_enters_needs_link_on_redownload_and_retry() {
        let d = dir("parts-probe-410");
        let finished = restored_parts_record("dl_done", &d, State::Finished);
        let failed = restored_parts_record("dl_err", &d, State::Error(DlError::Network));
        let file = StoreFile { version: 1, downloads: vec![finished, failed] };
        std::fs::write(d.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);

        let instance = m.inner.lock().records["dl_done"].transfer_instance.clone().unwrap();
        m.redownload("dl_done", &instance).unwrap();
        let snap_done = wait_for_probe_end(&m, "dl_done").await;
        assert_eq!(m.state_of("dl_done"), Some(State::NeedsLink));
        assert_eq!(snap_done["state"], "needs_link");
        assert_eq!(snap_done["error"]["code"], "LINK_EXPIRED");
        assert_eq!(snap_done["error"]["http_status"], 410);

        // Calling `retry` on an errored parts download also probes and enters `NeedsLink` with `LINK_EXPIRED`.
        m.retry("dl_err").unwrap();
        let snap_err = wait_for_probe_end(&m, "dl_err").await;
        assert_eq!(m.state_of("dl_err"), Some(State::NeedsLink));
        assert_eq!(snap_err["state"], "needs_link");
        assert_eq!(snap_err["error"]["code"], "LINK_EXPIRED");
        assert_eq!(snap_err["error"]["http_status"], 410);

        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn non_stream_probe_404_and_410_still_enter_http_status_error() {
        let d = dir("plain-probe-404-410");
        let port_404 = serve_status(404).await;
        let port_410 = serve_status(410).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);

        let id_404 = m.add(&format!("http://127.0.0.1:{port_404}/file404.bin"), "{}").unwrap().id;
        let snap_404 = wait_for_probe_end(&m, &id_404).await;
        assert_eq!(m.state_of(&id_404), Some(State::Error(DlError::HttpStatus)));
        assert_eq!(snap_404["state"], "error");
        assert_eq!(snap_404["error"]["code"], "HTTP_STATUS");
        assert_eq!(snap_404["error"]["http_status"], 404);

        let id_410 = m.add(&format!("http://127.0.0.1:{port_410}/file410.bin"), "{}").unwrap().id;
        let snap_410 = wait_for_probe_end(&m, &id_410).await;
        assert_eq!(m.state_of(&id_410), Some(State::Error(DlError::HttpStatus)));
        assert_eq!(snap_410["state"], "error");
        assert_eq!(snap_410["error"]["code"], "HTTP_STATUS");
        assert_eq!(snap_410["error"]["http_status"], 410);

        m.shutdown();
        let _ = std::fs::remove_dir_all(&d);
    }

    // ---- what a track kept from before is checked with ----

    /// Sends a file of `total` bytes, zeros but for its last 64 KiB of `end`. Keeps the range of every request it got.
    async fn serve_file(total: u64, end: u8, ranges: bool) -> (u16, Arc<Mutex<Vec<Option<(u64, u64)>>>>) {
        let seen: Arc<Mutex<Vec<Option<(u64, u64)>>>> = Arc::default();
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let log = seen.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                let log = log.clone();
                tokio::spawn(async move {
                    let (mut buf, mut tmp) = (Vec::new(), [0u8; 2048]);
                    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        match sock.read(&mut tmp).await {
                            Ok(n) if n > 0 => buf.extend_from_slice(&tmp[..n]),
                            _ => return,
                        }
                    }
                    let text = String::from_utf8_lossy(&buf).to_ascii_lowercase();
                    let asked = text.lines().find_map(|l| l.strip_prefix("range: bytes=")).and_then(|r| {
                        let (a, b) = r.trim().split_once('-')?;
                        Some((a.parse().ok()?, b.parse().ok()?))
                    });
                    log.lock().push(asked);
                    let (a, b, head) = match asked.filter(|(a, b)| ranges && a <= b && *a < total) {
                        Some((a, b)) => {
                            let b = b.min(total - 1);
                            (a, b, format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {a}-{b}/{total}\r\n"))
                        }
                        None => (0, total - 1, "HTTP/1.1 200 OK\r\n".to_string()),
                    };
                    let mut body = vec![0u8; (b - a + 1) as usize];
                    let from = total.saturating_sub(65_536).saturating_sub(a) as usize;
                    if from < body.len() { body[from..].fill(end); }
                    let _ = sock.write_all(format!("{head}Content-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).await;
                    let _ = sock.write_all(&body).await;
                    let _ = sock.shutdown().await;
                });
            }
        });
        (port, seen)
    }

    #[test]
    fn ranged_resume_compares_the_committed_prefix_before_overwriting_a_partial_tail() {
        use super::super::tests::gap_download;
        let (rt, folder, manager, file) = gap_download("range-resume-prefix");
        let (port, _) = rt.block_on(serve_file(8, 5, true));
        let mut first = stream::Segment::plain(format!("http://127.0.0.1:{port}/movie.mp4"));
        let ctx = local_track_context(&manager, &first.url);
        first.range = Some((0, 4));
        let second = stream::Segment { range: Some((4, 4)), ..first.clone() };
        let track = TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Main, items: vec![first, second], fmp4: true, last_optional: false, gaps: vec![] };
        let saved = TrackSide { done: 1, bytes: 4, total: 2, last_len: Some(4) };
        let mut file = file;
        file.set_len(6).unwrap();
        for value in [4u8, 5] {
            write_all_at(&file, &[value; 6], 0).unwrap();
            let result = rt.block_on(recovery::check_prefix(
                &ctx, &fetch::RangeVersions::default(), &manager.segment_memory, &mut file, &saved, &track, false, &|| true,
            ));
            assert_eq!(result.is_ok(), value == 5, "{result:?}");
            assert_eq!(std::fs::read(part_path(&folder, "a.bin")).unwrap(), [value; 6]);
            assert_eq!(file.metadata().unwrap().len(), 6);
        }
        let _ = std::fs::remove_dir_all(folder);
    }

    /// Whether a finished one-file track of `held` bytes on disk is taken for what the server has.
    async fn finished_track_holds(tag: &str, held: u64, port: u16) -> bool {
        finished_track_with(tag, held, 0, port).await
    }

    /// The same with `middle` in the 64 KiB around the middle of the file on disk, where the server has zeros.
    async fn finished_track_with(tag: &str, held: u64, middle: u8, port: u16) -> bool {
        let d = dir(tag);
        let path = d.join("track.part");
        let file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(&path).unwrap();
        file.set_len(held).unwrap();
        let end = held.saturating_sub(65_536);
        write_all_at(&file, &vec![5u8; (held - end) as usize], end).unwrap();
        if middle != 0 {
            write_all_at(&file, &vec![middle; 65_536], (held - 65_536) / 2).unwrap();
        }
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec!["wifi_only".into()]);
        {
            let mut inner = m.inner.lock();
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), DlRecord { url: format!("http://127.0.0.1:{port}/film.mpd"), ..waiting_record("dl_s", &d) });
        }
        let ctx = m.req_ctx("dl_s").unwrap_or_else(|_| panic!("no client"));
        let item = stream::Segment { url: format!("http://127.0.0.1:{port}/film.mp4"), range: None, key: None, whole_file: true };
        let track = stream::TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Main, items: vec![item], fmp4: true, last_optional: false, gaps: vec![] };
        let saved = TrackSide { done: 1, bytes: held, total: 1, last_len: Some(held) };
        let holds = m.last_segment_holds(&ctx, &track, &saved, &file, held).await;
        let _ = std::fs::remove_dir_all(&d);
        holds
    }

    const FILM: u64 = stream::MAX_SEGMENT_BYTES + 1_000_000;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_large_finished_track_is_checked_by_its_size_and_its_end() {
        let (port, seen) = serve_file(FILM, 5, true).await;
        assert!(finished_track_holds("track-large", FILM, port).await);
        let asked = seen.lock().clone();
        assert!(!asked.is_empty() && asked.iter().all(|r| r.is_some_and(|(a, b)| b - a < 1024 * 1024)), "never fetched whole: {asked:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_small_finished_track_is_not_fetched_whole_when_ranges_work() {
        let (port, seen) = serve_file(1_000_000, 5, true).await;
        assert!(finished_track_holds("track-small", 1_000_000, port).await);
        assert!(seen.lock().iter().all(|r| r.is_some()), "{:?}", seen.lock());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_finished_track_that_was_not_checked_is_never_taken() {
        // Another length, other bytes at the end, and a large file from a server that can only send it whole.
        for (what, total, end, ranges) in [("longer", FILM + 1, 5, true), ("shorter", FILM - 1, 5, true), ("bytes", FILM, 6, true), ("no ranges", FILM, 5, false)] {
            let (port, _) = serve_file(total, end, ranges).await;
            assert!(!finished_track_holds("track-refused", FILM, port).await, "{what}");
        }
        // Without ranges a small one can still be compared whole.
        for (total, end, holds) in [(1_000_000, 5, true), (1_000_000, 6, false), (1_000_001, 5, false)] {
            let (port, _) = serve_file(total, end, false).await;
            assert_eq!(finished_track_holds("track-whole", 1_000_000, port).await, holds, "{total} {end}");
        }
    }

    // Two sound tracks of one length can both end in silence.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_finished_track_that_differs_only_in_its_middle_is_never_taken() {
        let (port, _) = serve_file(FILM, 5, true).await;
        assert!(finished_track_with("track-middle-same", FILM, 0, port).await);
        assert!(!finished_track_with("track-middle", FILM, 9, port).await);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_saved_length_no_file_has_is_refused_before_any_memory_is_taken() {
        let (port, seen) = serve_file(1000, 5, true).await;
        let d = dir("track-length");
        std::fs::write(d.join("track.part"), vec![5u8; 1000]).unwrap();
        let file = std::fs::File::open(d.join("track.part")).unwrap();
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec!["wifi_only".into()]);
        {
            let mut inner = m.inner.lock();
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), DlRecord { url: format!("http://127.0.0.1:{port}/film.mpd"), ..waiting_record("dl_s", &d) });
        }
        let ctx = m.req_ctx("dl_s").unwrap_or_else(|_| panic!("no client"));
        for whole_file in [false, true] {
            let item = stream::Segment { url: format!("http://127.0.0.1:{port}/1.m4s"), range: None, key: None, whole_file };
            let track = stream::TrackPlan { smooth: None, init_items: 0, role: stream::TrackRole::Main, items: vec![item], fmp4: true, last_optional: false, gaps: vec![] };
            let saved = TrackSide { done: 1, bytes: u64::MAX, total: 1, last_len: Some(u64::MAX) };
            assert!(!m.last_segment_holds(&ctx, &track, &saved, &file, u64::MAX).await);
        }
        assert!(seen.lock().is_empty(), "nothing to ask the server for");
        let _ = std::fs::remove_dir_all(&d);
    }

    /// A stream taken over from an earlier add, one segment in, whose part holds another rendition's bytes.
    async fn taken_over_with_other_bytes(d: &Path) -> (Arc<Downloads>, PathBuf) {
        let (port, _) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, d, d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        {
            let mut inner = m.inner.lock();
            let mut r = DlRecord { url: url.clone(), state: State::Downloading, mux_needed: false, adopted: true, held: PIECE_LEN as u64, ..waiting_record("dl_s", d) };
            r.stream.as_mut().unwrap().variant_id = plan::media_variant_id(&url);
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), r);
        }
        let name = "Film 1080p.mp4";
        let part = d.join(plan::part_file_name(name, stream::TrackRole::Main));
        std::fs::write(&part, vec![9u8; PIECE_LEN]).unwrap();
        let mut sc = Sidecar::new(&url, name, None, None);
        let kept = TrackSide { done: 1, bytes: PIECE_LEN as u64, total: PIECES, last_len: Some(PIECE_LEN as u64) };
        sc.stream = Some(StreamSide { ranged: Some(false), tracks: vec![kept] });
        sc.stream_files.push((format!("{name}.part"), publication::identity(&File::open(&part).unwrap()).unwrap()));
        sc.save(&sidecar_path(d, name)).unwrap();
        (m, part)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn ranged_prefix_cannot_splice_into_same_count_whole_segments() {
        let _g = crate::boost::test_lock();
        for ranged in [Some(true), None] {
            let d = dir("range-to-whole");
            let (m, part) = taken_over_with_other_bytes(&d).await;
            m.update("dl_s", |r, _| r.adopted = false);
            let path = sidecar_path(&d, "Film 1080p.mp4");
            let mut side: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            if let Some(value) = ranged {
                side["stream"]["ranged"] = json!(value);
            } else {
                side["stream"].as_object_mut().unwrap().remove("ranged");
            }
            std::fs::write(&path, serde_json::to_vec(&side).unwrap()).unwrap();
            let before = std::fs::read(&path).unwrap();
            m.clone().transfer_stream("dl_s".into()).await;
            assert_eq!(m.state_of("dl_s"), Some(State::Error(DlError::FileChanged)));
            assert_eq!(std::fs::read(&part).unwrap(), vec![9u8; PIECE_LEN]);
            assert_eq!(std::fs::read(&path).unwrap(), before);
            let _ = std::fs::remove_dir_all(d);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn legacy_stream_replacements_are_never_resized_or_overwritten() {
        let _g = crate::boost::test_lock();
        for len in [PIECE_LEN - 1, PIECE_LEN, PIECE_LEN + 1] {
            let d = dir(&format!("legacy-replaced-{len}"));
            let (m, part) = taken_over_with_other_bytes(&d).await;
            let name = "Film 1080p.mp4";
            let path = sidecar_path(&d, name);
            let mut sc = Sidecar::load(&path).unwrap();
            sc.stream_files.clear();
            sc.save(&path).unwrap();
            m.update("dl_s", |r, _| r.adopted = false);
            let replacement = vec![7u8; len];
            std::fs::write(&part, &replacement).unwrap();
            let _stop = crate::moves::refusing::stop_after_sizing(&d);
            m.clone().transfer_stream("dl_s".into()).await;
            assert_eq!(std::fs::read(&part).unwrap(), replacement);
            assert_eq!(Sidecar::load(&path), Some(sc));
            let fresh = m.update("dl_s", |r, _| r.name.clone()).unwrap();
            assert_ne!(fresh, name);
            assert_eq!(std::fs::metadata(part_path(&d, &fresh)).unwrap().len(), 0);
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    /// A paused stream whose part holds its first three segments and some bytes that no checkpoint counts. `change`
    /// edits the checkpoint this version would have saved. Returns the download, its part, the server and its checkpoint.
    async fn three_segments_saved(d: &Path, change: impl FnOnce(&mut Sidecar)) -> (Arc<Downloads>, PathBuf, Arc<HlsStats>, Sidecar) {
        let (port, stats) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, d, d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let bytes = 3 * PIECE_LEN as u64;
        {
            let mut inner = m.inner.lock();
            let mut r = DlRecord { url: url.clone(), state: State::Downloading, mux_needed: false, held: bytes, ..waiting_record("dl_s", d) };
            r.stream.as_mut().unwrap().variant_id = plan::media_variant_id(&url);
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), r);
        }
        let name = "Film 1080p.mp4";
        let part = d.join(plan::part_file_name(name, stream::TrackRole::Main));
        let mut body: Vec<u8> = (0..3).flat_map(piece).collect();
        body.extend_from_slice(&[7; 1000]);
        std::fs::write(&part, &body).unwrap();
        let file = File::open(&part).unwrap();
        let mut sc = Sidecar::new(&url, name, None, None);
        sc.stream = Some(StreamSide { ranged: Some(false), tracks: vec![TrackSide { done: 3, bytes, total: PIECES, last_len: Some(PIECE_LEN as u64) }] });
        sc.stream_files.push((format!("{name}.part"), publication::identity(&file).unwrap()));
        sc.tail = recovery::ends([(&file, bytes)].into_iter());
        change(&mut sc);
        sc.save(&sidecar_path(d, name)).unwrap();
        (m, part, stats, sc)
    }

    /// A paused stream from `serve_parts` with `body` in its part, of which the record counts `at`. `numbered`: saved
    /// with the number of its file, as today, and otherwise as by versions up to 1.8.
    fn paused_part(d: &Path, port: u16, body: &[u8], at: TrackSide, numbered: bool) -> Arc<Downloads> {
        let m = Downloads::build(tokio::runtime::Handle::current(), None, d, d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/index.m3u8");
        let mut r = DlRecord { url: url.clone(), state: State::Downloading, mux_needed: false, held: at.bytes, ..waiting_record("dl_s", d) };
        let rec = r.stream.as_mut().unwrap();
        rec.variant_id = plan::media_variant_id(&url);
        (rec.segments_done, rec.segments_total) = (at.done, at.total);
        let name = r.name.clone();
        let part = d.join(plan::part_file_name(&name, stream::TrackRole::Main));
        std::fs::write(&part, body).unwrap();
        let file = File::open(&part).unwrap();
        let mut sc = Sidecar::new(&url, &name, None, None);
        if numbered {
            sc.stream_files.push((format!("{name}.part"), publication::identity(&file).unwrap()));
            sc.tail = recovery::ends([(&file, at.bytes)].into_iter());
        }
        sc.stream = Some(StreamSide { ranged: None, tracks: vec![at] });
        sc.save(&sidecar_path(d, &name)).unwrap();
        let mut inner = m.inner.lock();
        inner.live.insert("dl_s".into(), Live::default());
        inner.records.insert("dl_s".into(), r);
        drop(inner);
        m
    }

    /// Lets it go on to its end and gives the whole file.
    async fn gone_on(m: &Arc<Downloads>, d: &Path) -> Vec<u8> {
        m.clone().transfer_stream("dl_s".into()).await;
        let since = Instant::now();
        while m.state_of("dl_s") != Some(State::Finished) {
            assert!(since.elapsed() < Duration::from_secs(20), "{:?}", m.state_of("dl_s"));
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
        assert_eq!(m.update("dl_s", |r, _| r.name.clone()).as_deref(), Some("Film 1080p.mp4"), "it goes on in place");
        std::fs::read(d.join("Film 1080p.mp4")).unwrap()
    }

    /// Versions up to 1.8 asked for the segments a playlist marks as missing, and stopped there.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_part_saved_when_gaps_still_counted_goes_on_behind_what_it_has() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        for numbered in [true, false] {
            let gap = list(5).replace("1.ts", "#EXT-X-GAP\n1.ts");
            let (port, seen) = serve_parts(gap, |path, _, _| (200, part_at(path))).await;
            let d = dir(&format!("gap-half-{numbered}"));
            let n = PIECE_LEN as u64;
            let m = paused_part(&d, port, &piece(0), TrackSide { done: 1, bytes: n, total: 5, last_len: Some(n) }, numbered);
            assert!(gone_on(&m, &d).await == [0, 2, 3, 4].into_iter().flat_map(piece).collect::<Vec<u8>>());
            let asked = |p: &str| seen.lock().iter().filter(|(path, _)| path == p).count();
            assert_eq!((asked("/0.ts"), asked("/1.ts"), asked("/2.ts")), (1 + usize::from(!numbered), 0, 1));
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    /// 200 packets of one track, as segment `i` has them. The first has the number `first`.
    fn packets(i: usize, first: usize) -> Vec<u8> {
        (0..200usize).flat_map(|n| {
            let mut p = vec![(i * 31 + n) as u8; 188];
            p[..4].copy_from_slice(&[TS_SYNC_BYTE, if n == 0 { 0x40 } else { 0 }, 1, 0x10 | ((first + n) % 16) as u8]);
            p
        }).collect()
    }

    /// The server numbers every segment from zero. The part of an older version has those numbers and one of today has
    /// them moved. Either is known again by what the server sends, and goes on with the numbers that are really in it.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_part_goes_on_whether_its_packet_numbers_were_moved_or_not() {
        let _g = crate::boost::test_lock();
        crate::boost::set_enabled(false);
        let n = packets(0, 0).len() as u64;
        for (tag, second, rest) in [("moved", 8, [0, 8]), ("as-sent", 0, [8, 0])] {
            let (port, seen) = serve_parts(list(4), |path, _, _| {
                (200, packets(path.trim_start_matches('/').trim_end_matches(".ts").parse().unwrap(), 0))
            }).await;
            let d = dir(&format!("numbers-{tag}"));
            let body = [packets(0, 0), packets(1, second)].concat();
            let m = paused_part(&d, port, &body, TrackSide { done: 2, bytes: 2 * n, total: 4, last_len: Some(n) }, false);
            assert!(gone_on(&m, &d).await == [body, packets(2, rest[0]), packets(3, rest[1])].concat(), "{tag}");
            let asked = |p: &str| seen.lock().iter().filter(|(path, _)| path == p).count();
            assert_eq!((asked("/0.ts"), asked("/1.ts")), (1, 2), "{tag}");
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    /// The saved form of a caption part depends on the parts before it, and on the version that saved it.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn saved_captions_are_known_again_in_both_forms() {
        let timed = |ticks: u32, cues: &str| format!("WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:{ticks},LOCAL:00:00:00.000\n\n{cues}\n\n").into_bytes();
        let moved = vec![
            timed(900_000, "00:01.000 --> 00:02.000\nOne"),
            timed(1_440_000, "00:01.000 --> 00:09.000\nLong"),
            timed(1_440_000, "00:01.000 --> 00:09.000\nLong\n\n00:10.000 --> 00:11.000\nTwo"),
        ];
        let plain = |cues: &str| format!("WEBVTT\n\n{cues}\n\n").into_bytes();
        let repeated = vec![
            plain("00:01.000 --> 00:02.000\nOne"),
            plain("00:07.000 --> 00:15.000\nLong"),
            plain("00:07.000 --> 00:15.000\nLong\n\n00:16.000 --> 00:17.000\nTwo"),
        ];
        for (tag, parts, old_form) in [("moved", moved, false), ("repeated", repeated.clone(), false), ("old", repeated, true)] {
            let d = dir(&format!("captions-{tag}"));
            let path = d.join("film.vtt.part");
            let mut saved: Vec<(Vec<u8>, u64)> = Vec::new();
            let mut body = Vec::new();
            for (i, raw) in parts.iter().enumerate() {
                let next = if old_form { stream::captions::text(stream::TrackRole::Vtt, i, raw) } else { stream::captions::part(i, raw, &body, &body) };
                let next = next.unwrap();
                body.extend_from_slice(&next);
                saved.push((body.clone(), next.len() as u64));
            }
            assert_eq!(String::from_utf8_lossy(&body).matches("Long").count(), if old_form { 2 } else { 1 }, "{tag}");
            let (port, _) = serve_parts(String::new(), move |path, _, _| {
                (200, parts[path.trim_start_matches('/').trim_end_matches(".vtt").parse::<usize>().unwrap()].clone())
            }).await;
            let track = TrackPlan {
                smooth: None, init_items: 0, role: stream::TrackRole::Vtt, fmp4: false, last_optional: false, gaps: vec![],
                items: (0..3).map(|i| stream::Segment::plain(format!("http://127.0.0.1:{port}/{i}.vtt"))).collect(),
            };
            for (i, (body, last)) in saved.iter().enumerate() {
                let side = TrackSide { done: i + 1, bytes: body.len() as u64, total: 3, last_len: Some(*last) };
                for same in [true, false] {
                    let mut body = body.clone();
                    // The last letter of the last cue.
                    if !same { let at = body.len() - 3; body[at] ^= 1; }
                    std::fs::write(&path, &body).unwrap();
                    let (file, budget) = (File::open(&path).unwrap(), stream::ByteBudget::new(1024 * 1024));
                    let held = recovery::holds(&plain_ctx(), &fetch::RangeVersions::default(), &budget, &track, &side, &file, body.len() as u64, &|| true).await;
                    assert!(matches!(held, Ok(h) if h == same), "{tag} {i} {same}");
                }
            }
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    fn asked_for(stats: &HlsStats) -> Vec<String> {
        stats.nets.lock().iter().map(|(p, _)| p.clone()).collect()
    }

    // Versions up to 1.8 saved no file numbers or range flags. The tail identifies the part and the full prefix
    // verifies continuity with the playlist. A busy server must not cause the part to be discarded.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_part_saved_without_file_numbers_goes_on_in_place() {
        let _g = crate::boost::test_lock();
        for keyed in [false, true] {
            let d = dir(&format!("legacy-goes-on-{keyed}"));
            let (m, part, stats, _) = three_segments_saved(&d, |sc| {
                sc.stream_files.clear();
                sc.tail = None;
                sc.stream.as_mut().unwrap().ranged = None;
            }).await;
            stats.keyed.store(keyed, Ordering::SeqCst);
            stats.refuse_third.store(1, Ordering::SeqCst);
            let _stop = crate::moves::refusing::stop_after_sizing(&d);
            m.clone().transfer_stream("dl_s".into()).await;
            assert_eq!(m.update("dl_s", |r, _| r.name.clone()).as_deref(), Some("Film 1080p.mp4"));
            assert!(std::fs::read(&part).unwrap() == (0..3).flat_map(piece).collect::<Vec<u8>>(), "only the uncounted bytes go");
            assert_eq!(asked_for(&stats), ["/seg2.ts", "/seg2.ts", "/seg0.ts", "/seg1.ts", "/seg2.ts"]);
            let now = Sidecar::load(&sidecar_path(&d, "Film 1080p.mp4")).unwrap();
            assert_eq!(now.stream_files, [("Film 1080p.mp4.part".to_string(), publication::identity(&File::open(&part).unwrap()).unwrap())]);
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_dash_part_saved_without_file_numbers_goes_on_in_place() {
        let _g = crate::boost::test_lock();
        let d = dir("legacy-dash");
        let (port, stats) = serve_hls(false).await;
        let m = Downloads::build(tokio::runtime::Handle::current(), None, &d, &d, None, vec![]);
        let url = format!("http://127.0.0.1:{port}/rounded.mpd");
        let video = m.probe_stream(&url, "{}").await.unwrap().variants[0].id.clone();
        let first = 5 * PIECES - 3;
        let body: Vec<u8> = (first..first + 2).flat_map(piece).collect();
        let mut r = DlRecord { url: url.clone(), state: State::Downloading, mux_needed: false, held: body.len() as u64, ..waiting_record("dl_s", &d) };
        let s = r.stream.as_mut().unwrap();
        s.kind = StreamKind::Dash;
        s.variant_id = video;
        s.audio_id = None;
        let name = r.name.clone();
        let part = d.join(plan::part_file_name(&name, stream::TrackRole::SoundOnly));
        std::fs::write(&part, &body).unwrap();
        let mut sc = Sidecar::new(&url, &name, None, None);
        sc.stream = Some(StreamSide { ranged: None, tracks: vec![TrackSide { done: 2, bytes: body.len() as u64, total: 4, last_len: Some(PIECE_LEN as u64) }] });
        sc.save(&sidecar_path(&d, &name)).unwrap();
        {
            let mut inner = m.inner.lock();
            inner.live.insert("dl_s".into(), Live::default());
            inner.records.insert("dl_s".into(), r);
        }
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(m.update("dl_s", |r, _| r.name.clone()), Some(name.clone()));
        assert!(std::fs::read(&part).unwrap() == body);
        assert_eq!(asked_for(&stats), [format!("/seg{}.ts", first + 1)]);
        assert_eq!(Sidecar::load(&sidecar_path(&d, &name)).unwrap().stream_files.len(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    // The one saved segment of each track proves file ownership and then playlist continuity.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_pair_saved_without_file_numbers_goes_on_in_place() {
        let _g = crate::boost::test_lock();
        let d = dir("legacy-pair");
        let RestoredHlsPair { manager: m, stats, parts, .. } = restored_hls_pair(&d).await;
        let mut sc = Sidecar::load(&parts[2].0).unwrap();
        sc.stream_files.clear();
        sc.save(&parts[2].0).unwrap();
        let name = m.update("dl_s", |r, _| {
            r.state = State::Downloading;
            r.name.clone()
        });
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(m.update("dl_s", |r, _| r.name.clone()), name);
        for (file, data) in &parts[..2] { assert!(std::fs::read(file).unwrap() == *data); }
        let pair = ["/seg0.ts".to_string(), format!("/seg{}.ts", 2 * PIECES)];
        assert_eq!(asked_for(&stats), [pair.clone(), pair].concat());
        assert_eq!(Sidecar::load(&parts[2].0).unwrap().stream_files.len(), 2);
        let _ = std::fs::remove_dir_all(&d);
    }

    // A restart can give the drive another number.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_part_on_a_renumbered_drive_goes_on_without_a_request() {
        let _g = crate::boost::test_lock();
        let d = dir("drive-renumbered");
        let (m, part, stats, _) = three_segments_saved(&d, |sc| sc.stream_files[0].1 .0 += 1).await;
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(m.update("dl_s", |r, _| r.name.clone()).as_deref(), Some("Film 1080p.mp4"));
        assert_eq!(std::fs::metadata(&part).unwrap().len(), 3 * PIECE_LEN as u64);
        assert!(stats.nets.lock().is_empty(), "nothing is fetched again: {:?}", asked_for(&stats));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_replaced_part_stays_untouched_whatever_its_number() {
        let _g = crate::boost::test_lock();
        for (drive_moved, other_file) in [(true, false), (true, true), (false, false)] {
            let d = dir(&format!("part-replaced-{drive_moved}-{other_file}"));
            let (m, part, _, sc) = three_segments_saved(&d, |sc| {
                if drive_moved { sc.stream_files[0].1 .0 += 1; }
                if other_file { sc.stream_files[0].1 .1 += 1; }
            }).await;
            if !other_file {
                // Written over in place, which keeps the file's number. A new file can get a deleted one's number too.
                std::fs::write(&part, vec![9u8; 3 * PIECE_LEN + 1000]).unwrap();
            }
            let before = std::fs::read(&part).unwrap();
            let _stop = crate::moves::refusing::stop_after_sizing(&d);
            m.clone().transfer_stream("dl_s".into()).await;
            assert!(std::fs::read(&part).unwrap() == before);
            assert_eq!(Sidecar::load(&sidecar_path(&d, "Film 1080p.mp4")), Some(sc));
            assert_ne!(m.update("dl_s", |r, _| r.name.clone()).as_deref(), Some("Film 1080p.mp4"));
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    // A choice made for an older download is compared with all that was saved, once.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn saved_segments_are_compared_once_and_not_at_every_resume() {
        let _g = crate::boost::test_lock();
        let d = dir("compared-once");
        let (m, part, stats, _) = three_segments_saved(&d, |sc| {
            sc.stream_files.clear();
            sc.tail = None;
        }).await;
        let file = OpenOptions::new().write(true).open(&part).unwrap();
        file.set_len(3 * PIECE_LEN as u64).unwrap();
        m.update("dl_s", |r, _| {
            r.verify_stream_prefix = true;
            r.stream.as_mut().unwrap().segments_done = 3;
        });
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(asked_for(&stats), ["/seg0.ts", "/seg1.ts", "/seg2.ts"]);
        assert_eq!(m.update("dl_s", |r, _| r.verify_stream_prefix), Some(false));
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(stats.nets.lock().len(), 3, "{:?}", asked_for(&stats));
        assert_eq!(std::fs::metadata(&part).unwrap().len(), 3 * PIECE_LEN as u64);
        let _ = std::fs::remove_dir_all(&d);
    }

    // The part taken over holds another rendition. Android closes Maglev right after it is emptied: a record that still
    // names the old position would later go on behind the new rendition's bytes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_track_loses_its_saved_position_before_its_bytes() {
        let _g = crate::boost::test_lock();
        let d = dir("track-reset");
        let (m, part) = taken_over_with_other_bytes(&d).await;
        let name = "Film 1080p.mp4";
        let _stop = crate::moves::refusing::stop_after_sizing(&d);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(std::fs::metadata(&part).unwrap().len(), 0, "emptied");
        let now = Sidecar::load(&sidecar_path(&d, name)).and_then(|s| s.stream).unwrap();
        assert_eq!((now.tracks[0].done, now.tracks[0].bytes), (0, 0));
        assert_eq!(m.update("dl_s", |r, _| r.held), Some(0), "the row counts what the parts hold now");
        let _ = std::fs::remove_dir_all(&d);
    }

    // The disk is full just when the track's saved position has to go. It is a storage pause, which goes on by itself once
    // there is room, and the part is only touched after that.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_full_disk_while_a_track_starts_over_pauses_for_storage() {
        let _g = crate::boost::test_lock();
        let d = dir("track-full");
        let (m, part) = taken_over_with_other_bytes(&d).await;
        let side = sidecar_path(&d, "Film 1080p.mp4");
        let before = std::fs::read(&side).unwrap();
        {
            let _full = crate::moves::refusing::full(&d);
            m.clone().transfer_stream("dl_s".into()).await;
        }
        assert_eq!(m.state_of("dl_s"), Some(State::Paused(PauseReason::Storage)));
        assert_eq!(m.update("dl_s", |r, _| r.paused_tag.clone()).flatten().as_deref(), Some(crate::scheduler::TAG_STORAGE_FULL));
        assert_eq!(std::fs::metadata(&part).unwrap().len(), PIECE_LEN as u64, "not touched");
        assert_eq!(std::fs::read(&side).unwrap(), before);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn late_storage_budget_checks_stream_destination_before_resetting_a_track() {
        let _g = crate::boost::test_lock();
        let d = dir("stream-copy-reserve");
        let (m, part) = taken_over_with_other_bytes(&d).await;
        let side = sidecar_path(&d, "Film 1080p.mp4");
        let before = std::fs::read(&side).unwrap();
        let gib = 1024 * 1024 * 1024;
        *m.space_test.lock() = Some(Space { free: 4 * gib, total: 64 * gib });
        m.target_free.store(400 * 1024 * 1024, Ordering::SeqCst);
        m.clone().transfer_stream("dl_s".into()).await;
        assert_eq!(m.state_of("dl_s"), Some(State::Paused(PauseReason::Storage)));
        assert_eq!(std::fs::metadata(&part).unwrap().len(), PIECE_LEN as u64);
        assert_eq!(std::fs::read(&side).unwrap(), before);
        assert!(m.resume_admission("dl_s").held);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn late_storage_budget_ignores_a_replaced_stream_task() {
        let d = dir("stream-admission-owner");
        let (m, _) = taken_over_with_other_bytes(&d).await;
        *m.space_test.lock() = Some(Space { free: 0, total: 1024 });
        let old = tokio::spawn(std::future::pending::<()>());
        let owner = old.id();
        m.update("dl_s", |_, live| live.task = Some(tokio::spawn(std::future::pending::<()>())));
        old.abort();
        assert!(!m.admit_stream("dl_s", Some(owner), Some(999), 0, 0, 5));
        m.update("dl_s", |r, live| {
            assert_eq!(r.state, State::Downloading);
            assert_eq!(r.size, Some(100));
            assert_eq!(r.held, PIECE_LEN as u64);
            live.task.take().unwrap().abort();
        });
        let _ = std::fs::remove_dir_all(&d);
    }
}
