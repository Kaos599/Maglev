//! The speed limits of one stream, kept while its segments come in.
//!
//! Several segments are fetched at once and written later. A limit applied when a segment is written would let all of
//! them in at full speed first and wait afterwards, so every piece of a body waits for its turn before more is read.

use std::num::NonZeroU32;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use librqbit::Session;
use parking_lot::Mutex;

use crate::http_dl::rules::Pacer;

/// The most that waits for its turn in one go, so requests that share the limit go on side by side.
const STEP: usize = 16 * 1024;
/// Under a limit there is one request for each of these many bytes a second. More of them would only make every segment
/// take longer, and a pause would lose more that has not been written.
const LIMIT_PER_REQUEST: u64 = 64 * 1024;

/// The download's own limit and the one of the whole app, which torrents share.
pub struct Pace {
    session: Option<Arc<Session>>,
    /// Bytes a second, 0 for none.
    limit: AtomicU64,
    pacer: Mutex<Pacer>,
    waiting: AtomicU32,
}

/// Counts a body that waits for its turn, also when its request is ended meanwhile.
struct Waiting<'a>(&'a AtomicU32);

impl<'a> Waiting<'a> {
    fn new(count: &'a AtomicU32) -> Self {
        count.fetch_add(1, Ordering::Relaxed);
        Waiting(count)
    }
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

impl Pace {
    pub fn new(session: Option<Arc<Session>>, limit: u64) -> Arc<Pace> {
        Arc::new(Pace { session, limit: AtomicU64::new(limit), pacer: Mutex::default(), waiting: AtomicU32::new(0) })
    }

    /// The download's own limit changed. What came before is no debt.
    pub fn set_limit(&self, limit: u64) {
        if self.limit.swap(limit, Ordering::Relaxed) != limit {
            *self.pacer.lock() = Pacer::default();
        }
    }

    fn global(&self) -> Option<NonZeroU32> {
        self.session.as_ref().and_then(|s| s.ratelimits.get_download_bps())
    }

    /// Whether a body waits for its turn now. Silence is then ours and not the server's.
    pub fn waits(&self) -> bool {
        self.waiting.load(Ordering::Relaxed) > 0
    }

    /// How many requests the limits leave work for.
    pub fn requests(&self) -> usize {
        let limits = [self.limit.load(Ordering::Relaxed), self.global().map_or(0, |b| u64::from(b.get()))];
        limits.into_iter().filter(|l| *l > 0).min()
            .map_or(usize::MAX, |l| usize::try_from(l.div_ceil(LIMIT_PER_REQUEST)).unwrap_or(usize::MAX))
    }

    /// Waits until `bytes` more may have come.
    pub(super) async fn pay(&self, bytes: usize) {
        let mut left = bytes;
        while left > 0 {
            let (global, limit) = (self.global(), self.limit.load(Ordering::Relaxed));
            if global.is_none() && limit == 0 {
                return;
            }
            let _here = Waiting::new(&self.waiting);
            let n = left.min(global.map_or(STEP, |b| STEP.min(b.get() as usize)));
            if let (Some(session), Some(_), Some(n)) = (&self.session, global, NonZeroU32::new(n as u32)) {
                let _ = session.ratelimits.prepare_for_download(n).await;
            }
            if limit > 0 {
                let wait: Duration = self.pacer.lock().reserve(Instant::now(), n as u64, limit);
                if !wait.is_zero() {
                    tokio::time::sleep(wait).await;
                }
            }
            left -= n;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_low_limit_leaves_work_for_few_requests() {
        for (limit, requests) in [(0, usize::MAX), (1, 1), (48 * 1024, 1), (64 * 1024 + 1, 2), (1024 * 1024, 16)] {
            assert_eq!(Pace::new(None, limit).requests(), requests, "{limit}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn bodies_read_side_by_side_share_one_limit() {
        let pace = Pace::new(None, 200_000);
        let since = Instant::now();
        tokio::join!(pace.pay(100_000), pace.pay(100_000));
        // A quarter of a second may be made up for, see `Pacer`.
        assert!(since.elapsed() >= Duration::from_millis(700), "{:?}", since.elapsed());
        assert!(!pace.waits());
        pace.set_limit(0);
        let since = Instant::now();
        pace.pay(usize::MAX).await;
        assert!(since.elapsed() < Duration::from_millis(500));
    }
}
