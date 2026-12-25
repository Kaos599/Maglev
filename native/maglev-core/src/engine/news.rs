//! Internal handoff to the local Android receipt transaction.
use super::*;

impl MaglevEngine {
    /// Read each source independently. In particular, never acquire the debrid
    /// job lock under torrent metadata or during the final piece callback.
    fn news_snapshot<T>(
        &self,
        encode: impl FnOnce(&crate::news::Outbox, &crate::news::Outbox, bool) -> T,
    ) -> Option<T> {
        let journal = self.meta.lock().news.clone();
        let torrents = journal.snapshot().ok()?;
        let downloads = self.downloads.news_book().ok()?;
        let busy = self.shutting_down.load(Ordering::SeqCst)
            || self.debrid.news_busy()
            || self.downloads.news_busy()
            || self.torrents_busy();
        Some(encode(&torrents, &downloads, busy))
    }

    pub fn news_pending(&self) -> serde_json::Value {
        self.news_snapshot(crate::news::pending).unwrap_or_else(crate::news::not_ready)
    }

    #[cfg(feature = "jni-bridge")]
    pub(crate) fn news_pending_json(&self) -> String {
        self.news_snapshot(crate::news::pending_json)
            .unwrap_or_else(|| crate::error::ok_envelope(&crate::news::not_ready()))
    }

    fn torrents_busy(&self) -> bool {
        if stream_active() || !self.resolves.is_empty() || !self.moves.lock().is_empty()
            || !self.takeovers.lock().is_empty() || !self.pending_tasks.lock().is_empty()
        {
            return true;
        }
        if self.meta.lock().data.torrents.values().any(|m| m.queued && m.paused_by.is_none()) {
            return true;
        }
        self.handles().iter().any(|h| {
            let stats = h.stats();
            match rq_state(&stats) {
                RqState::Initializing { .. } => true,
                RqState::Live => !real_finished(h, &stats),
                RqState::Paused | RqState::Error => false,
            }
        })
    }

    /// A finished staging file has no receipt until Android verifies publication.
    pub fn news_delivered(&self, key: &str) -> Result<(), EngineError> {
        let journal = self.meta.lock().news.clone();
        match key.as_bytes().first() {
            Some(b't') => journal.update(Some(key), &[]),
            Some(b'h') => self.downloads.news_update(Some(key), &[]),
            _ => Err(EngineError::new(ErrorCode::InvalidArgument, "Unknown receipt.")),
        }
    }

    /// Both operations tolerate replay, including a crash between the two writes.
    pub fn news_ack(&self, keys: &[String]) -> Result<(), EngineError> {
        let journal = self.meta.lock().news.clone();
        // A partial or unavailable history cannot authorize draining either source.
        self.downloads.news_book()?;
        journal.update(None, keys)?;
        self.downloads.news_update(None, keys)
    }
}
