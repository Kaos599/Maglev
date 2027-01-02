//! Creating the download manager, reading and writing its saved list, its settings and its HTTP clients.

use super::*;

// Always take this before inner. A pre-replacement snapshot must never land after the new list.
pub(super) static SAVE_LOCK: Mutex<()> = Mutex::new(());

/// The whole links Kotlin's encrypted store hands back before a start (`nativeSetKeptLinks`), by session folder. The
/// restore of that folder's list takes them all: each goes back on its own download or is dropped from memory then.
static KEPT_LINKS: Mutex<Vec<(PathBuf, HashMap<String, String>)>> = Mutex::new(Vec::new());

/// Kotlin's whole links for the next restore of `session_dir` (`nativeSetKeptLinks`). Replaces any not yet taken.
/// The links are never logged.
pub fn set_kept_links(session_dir: &Path, links: HashMap<String, String>) {
    let mut kept = KEPT_LINKS.lock();
    kept.retain(|(dir, _)| dir != session_dir);
    kept.push((session_dir.to_path_buf(), links));
}

pub(super) fn take_kept_links(session_dir: &Path) -> HashMap<String, String> {
    let mut kept = KEPT_LINKS.lock();
    match kept.iter().position(|(dir, _)| dir == session_dir) {
        Some(i) => kept.swap_remove(i).1,
        None => HashMap::new(),
    }
}

/// The whole links the phone should keep: every `keep_link` download that isn't over and still holds its query.
fn kept_set(records: &BTreeMap<String, DlRecord>) -> BTreeMap<String, String> {
    records
        .values()
        .filter(|r| r.keep_link && !matches!(r.state, State::Finished | State::Gone) && has_secret_query(&r.url))
        .map(|r| (r.id.clone(), r.url.clone()))
        .collect()
}

/// The downloads a restart left waiting for a kept link (`lost_kept_link`). Kotlin keeps their stored links, which may
/// only have failed to open for a moment, and gives them back once they open.
fn waiting_set(records: &BTreeMap<String, DlRecord>) -> std::collections::BTreeSet<String> {
    records.values().filter(|r| lost_kept_link(r)).map(|r| r.id.clone()).collect()
}

/// A short fingerprint of `kept_set` and `waiting_set`, so a save can tell Kotlin they changed without holding the links
/// twice.
fn kept_print(records: &BTreeMap<String, DlRecord>) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    kept_set(records).hash(&mut h);
    waiting_set(records).hash(&mut h);
    h.finish()
}

/// How old a staged sidecar's temp file must be before the start sweeps it (`sweep_sidecar_temps`).
const SIDECAR_TMP_MIN_AGE: Duration = Duration::from_secs(5 * 60);

impl Downloads {
    pub fn new(
        handle: Handle,
        session: Arc<Session>,
        session_dir: &Path,
        default_dir: &Path,
        proxy: Option<String>,
        blocked: Vec<String>,
    ) -> Arc<Self> {
        Self::build(handle, Some(session), session_dir, default_dir, proxy, blocked)
    }

    pub(super) fn build(
        handle: Handle,
        session: Option<Arc<Session>>,
        session_dir: &Path,
        default_dir: &Path,
        proxy: Option<String>,
        blocked: Vec<String>,
    ) -> Arc<Self> {
        Self::build_with_staging(
            handle, session, session_dir, default_dir, proxy, blocked, crate::news::Staging::Direct,
        )
    }

    pub(crate) fn build_with_staging(
        handle: Handle,
        session: Option<Arc<Session>>,
        session_dir: &Path,
        default_dir: &Path,
        proxy: Option<String>,
        blocked: Vec<String>,
        staging: crate::news::Staging,
    ) -> Arc<Self> {
        let me = Arc::new(Downloads {
            staging,
            handle,
            session,
            session_dir: session_dir.to_path_buf(),
            default_dir: default_dir.to_path_buf(),
            inner: Mutex::new(Inner::default()),
            blocked: Mutex::new(download_tags(&blocked)),
            proxy: Mutex::new(proxy),
            clients: Mutex::new(client::RecentCache::default()),
            busy_links: Mutex::new(HashMap::new()),
            counter: AtomicU64::new(1),
            max_active: AtomicU32::new(DEFAULT_MAX_ACTIVE_DOWNLOADS),
            start_lock: Mutex::new(()),
            backup_start_lock: Mutex::new(()),
            metered: AtomicBool::new(false),
            last_save: Mutex::new(Instant::now()),
            sort_config: Mutex::new(crate::config::SortByTypeConfig::default()),
            segment_memory: stream::SegmentMemory::for_this_phone(),
            #[cfg(test)]
            boost_test: AtomicBool::new(false),
            #[cfg(test)]
            space_test: Mutex::new(None),
            #[cfg(test)]
            side_gap_test: Mutex::new(None),
            #[cfg(test)]
            list_writes_test: AtomicU32::new(0),
            #[cfg(test)]
            list_write_limit_test: AtomicU32::new(u32::MAX),
            #[cfg(test)]
            stop_sync_test: Mutex::new(None),
            #[cfg(test)]
            sync_fails_test: Mutex::new(None),
            #[cfg(test)]
            sync_unsupported_test: AtomicBool::new(false),
            admission: Mutex::new(()),
            // Unknown until Kotlin's first figure. Unit tests have no Kotlin to send one, so they start as not staging.
            targets: Mutex::new(TargetSpaces::default()),
            target_free: std::sync::atomic::AtomicI64::new(if cfg!(test) { TARGET_NOT_STAGING } else { TARGET_UNKNOWN }),
            torrent_writers: std::sync::OnceLock::new(),
            retrying: Mutex::new(std::collections::HashSet::new()),
            kept_gen: AtomicU64::new(0),
            kept_print: Mutex::new(kept_print(&BTreeMap::new())),
        });
        me.restore();
        me.sweep_sidecar_temps();
        me
    }

    /// At start, before any transfer runs: the sidecar writes a kill cut short between their flush and their rename
    /// left temp files next to the user's downloads, in the default folder or in a download's own one. Only ones older
    /// than `SIDECAR_TMP_MIN_AGE` go; that is long past any write, and nothing of this process has written yet.
    fn sweep_sidecar_temps(&self) {
        let mut folders = BTreeMap::from([(self.default_dir.clone(), false)]);
        for rec in self.inner.lock().records.values().filter(|r| !r.folder.is_empty()) {
            let finished = folders.entry(PathBuf::from(&rec.folder)).or_default();
            *finished |= rec.state == State::Finished;
        }
        for (f, has_finished) in folders {
            super::super::sidecar::sweep_stale_sidecar_tmp(&f, SIDECAR_TMP_MIN_AGE);
            // An unfinished download settles its names when it is restored. A finished one can still have a note of a name
            // that could not be settled then. A look at the folder first: few have a note, and a list can be long.
            if has_finished && files::has_name_note(&f) {
                for rec in self.inner.lock().records.values().filter(|r| r.state == State::Finished && Path::new(&r.folder) == f) {
                    files::settle_name(rec);
                }
            }
        }
    }

    /// At start, once the sort settings are known: the same for the folders by type below the default folder. A download
    /// removed before that start names its folder in no record any more, so its temp file would stay for good. The default
    /// names count too, for files from before a folder got a name of its own. Only `sweep_stale_sidecar_tmp`'s names go:
    /// "Music" may well be the user's.
    pub fn sweep_type_folders(&self) {
        let (now, defaults) = (self.sort_config.lock().folders.clone(), crate::config::SortByTypeFolders::default());
        let names: std::collections::BTreeSet<&str> = now.names().into_iter().chain(defaults.names()).collect();
        for name in names.into_iter().filter(|n| !n.is_empty()) {
            super::super::sidecar::sweep_stale_sidecar_tmp(&self.default_dir.join(name), SIDECAR_TMP_MIN_AGE);
        }
    }

    pub(crate) fn news_busy(&self) -> bool {
        self.inner.lock().records.values().any(|r| matches!(r.state,
            State::None | State::Resolving | State::Queued | State::Downloading | State::Verifying))
    }

    pub(crate) fn news_book(&self) -> Result<Arc<crate::news::Outbox>, EngineError> {
        let dirty = self.inner.lock().news_dirty;
        if dirty && !self.save() {
            return Err(crate::news::unavailable());
        }
        let mut inner = self.inner.lock();
        if inner.news_dirty || inner.news.unavailable {
            return Err(crate::news::unavailable());
        }
        let Inner { news, news_cache, .. } = &mut *inner;
        Ok(news_cache.get_or_insert_with(|| Arc::new(news.outbox())).clone())
    }

    pub(crate) fn news_update(&self, delivered: Option<&str>, keys: &[String]) -> Result<(), EngineError> {
        let dirty = {
            let mut inner = self.inner.lock();
            if inner.news.unavailable {
                return Err(crate::news::unavailable());
            }
            let changed = if let Some(key) = delivered {
                inner.news.deliver(key)
            } else {
                inner.news.ack_many(keys)
            };
            inner.news_dirty |= changed;
            inner.news_dirty
        };
        if dirty && !self.save() {
            return Err(crate::news::unavailable());
        }
        Ok(())
    }

    fn store_path(&self) -> PathBuf {
        self.session_dir.join(STORE_FILE)
    }

    /// A whole-file restart publishes zero before saving the new generation.
    /// Only restore may finish that handoff. Never carry bytes across generations.
    fn restore_keep_checkpoint(rec: &mut DlRecord) -> Option<Sidecar> {
        if let Ok(current) = Self::owned_checkpoint(rec) {
            return current;
        }
        let mut next = rec.clone();
        next.keep_generation = Some(rec.keep_generation.unwrap_or(0).checked_add(1)?);
        let zero = Self::owned_checkpoint(&next).ok().flatten()?;
        if !matches!(zero.segments.as_slice(), [s] if s.pos == 0) {
            return None;
        }
        rec.keep_generation = next.keep_generation;
        Some(zero)
    }

    /// Loads the list entry by entry. Every download that was working goes back in the queue.
    /// A download that needs a login that was never saved waits for a new link. When anything is unreadable the
    /// original file is kept as `maglev-downloads.corrupt-<time>.json` before the list is rewritten.
    fn restore(&self) {
        // Taken first, so a link handed over for this start never outlives it in memory, even with no list to read.
        let mut kept = take_kept_links(&self.session_dir);
        let bytes = match std::fs::read(self.store_path()) {
            Ok(b) => b,
            Err(e) => {
                // A corrupt list is moved aside. Its absence on the following
                // start does not make that installation a fresh baseline.
                let backed_up = std::fs::read_dir(&self.session_dir).is_ok_and(|mut files| {
                    files.any(|f| f.is_ok_and(|f| f.file_name().to_string_lossy().starts_with("maglev-downloads.corrupt-")))
                });
                if e.kind() != std::io::ErrorKind::NotFound || backed_up {
                    self.inner.lock().news.unavailable = true;
                }
                return;
            }
        };
        let parsed = parse_store(&bytes);
        if parsed.unreadable || parsed.skipped > 0 {
            warn!(
                "the downloads list has {} unreadable entries{}; keeping a copy",
                parsed.skipped,
                if parsed.unreadable { " (the whole file)" } else { "" }
            );
            let backup = self.session_dir.join(corrupt_backup_name(now_secs()));
            if parsed.unreadable {
                // Moved, not copied: the next start finds no file, so the backup happens once.
                if std::fs::rename(self.store_path(), &backup).is_err() {
                    if let Err(e) = std::fs::write(&backup, &bytes) {
                        warn!("could not keep a copy of the downloads list: {e}");
                    }
                    let _ = std::fs::remove_file(self.store_path());
                }
            } else if let Err(e) = std::fs::write(&backup, &bytes) {
                warn!("could not keep a copy of the downloads list: {e}");
            }
            self.prune_backups();
        }
        if parsed.unreadable {
            self.inner.lock().news.unavailable = true;
            return;
        }
        let mut inner = self.inner.lock();
        inner.news = parsed.news;
        inner.news.resolve(&self.staging);
        inner.news_dirty = true;
        for mut rec in parsed.records {
            inner.news.register(&rec.id, rec.state == State::Finished, "h");
            let (next, _) = step(rec.state, Event::Restore);
            rec.state = next;
            // Seen unfinished now: a later finish is a real edge. A finished record from before 0.26 stays at 0.
            rec.timing.observe_finished(rec.state == State::Finished, 0);
            // A download that was verifying has all its bytes; the first request answers 416 and finishes it.
            // A stream whose parts are all in waits for the join (`mux_needed`); it keeps `verifying`.
            if rec.state == State::Verifying && !rec.mux_needed {
                rec.state = State::Queued;
            }
            // Added with `paused: true` and never ran: it comes back paused, not queued.
            if rec.start_paused {
                let (st, _) = step(rec.state, Event::RestoreStartPaused);
                if st != rec.state {
                    rec.state = st;
                    rec.paused_tag = Some("user".to_string());
                }
                // An item whose first check failed keeps the hold: its next check, from auto-retry or Try again, must
                // still end paused.
                if !matches!(rec.state, State::Error(_)) {
                    rec.start_paused = false;
                }
            }
            // Older builds saved the query of the final link.
            rec.final_url = rec.final_url.as_deref().map(safe_url);
            // A process stop during an exclusive move can leave the only part
            // in its recovery directory. Reconcile before measuring progress.
            if rec.state != State::Finished {
                publication::recover_legacy_part(&mut rec);
                files::recover_final_part(&rec);
            }
            // What is on disk is the truth for how much we hold.
            if !rec.keep_pending && rec.state != State::Finished {
                let checkpoint = if rec.stream.is_some() {
                    files::stream_checkpoint(&rec)
                } else if rec.keep_started {
                    Self::restore_keep_checkpoint(&mut rec)
                } else {
                    Sidecar::load(&sidecar_path(Path::new(&rec.folder), &rec.name))
                };
                let was_clear = std::mem::take(&mut rec.clear_stream_media);
                let previous_bytes = rec.held;
                if let Some(sc) = checkpoint {
                    rec.held = if sc.stream.is_some() { sc.stream_held() } else { sc.held() };
                    // The stream checkpoint can be newer than the list after a process stop.
                    // Its byte and segment counts must describe the same prefix.
                    if let (Some(stream), Some(side)) = (&mut rec.stream, &sc.stream) {
                        if stream.kind == StreamKind::Hls && sc.name == rec.name
                            && side.tracks.iter().all(|t| t.done <= t.total)
                        {
                            if let Some(done) = side.tracks.iter().try_fold(0usize, |n, t| n.checked_add(t.done)) {
                                rec.clear_stream_media = was_clear && previous_bytes == rec.held && done == stream.segments_done;
                                stream.segments_done = done;
                            }
                        }
                    }
                }
            }
            // The password, cookie or signed query lived in memory only: ask for the link again. A join that has all its
            // parts on disk (`mux_needed` in `verifying`) fetches nothing more, so it never needs one; a joined pair
            // still downloading does, like any other link (a video-site read's pair waits as `LINK_EXPIRED`).
            // A download already waiting as an expired link (a resume got a web page back) keeps that error: the
            // link is what failed, not a sign in the restart lost.
            // One you paused (Stop Maglev pauses everything the same way) keeps that pause through the wait: a
            // video-site read's link is read again as soon as the app opens, and without the mark the fresh link would
            // start it by itself. A debrid link, a browser link with cookies and a read's link are all the same here.
            // One that waits because the site answered 401 keeps that error too, while its link is whole. Who asks is looked
            // up without the cookie or the user name the restart lost, so a saved password can still answer.
            let asked = !rec.link_cut && !rec.secret_link && !rec.from_read && rec.stream.is_none();
            let as_it_was = rec.state == State::NeedsLink
                && rec.error.as_ref().is_some_and(|e| match e.code.as_str() {
                    "AUTH_REQUIRED" => asked && e.http_status == Some(401),
                    code => matches!(code, "LINK_EXPIRED" | "SITE_CHECK" | "PAGE_INSTEAD"),
                });
            // A link whose only secret is its query comes back whole from the phone's encrypted store, and the download
            // goes on as it was. Only a link with the saved scheme, host and path is taken: one left from a link this
            // download had before (Maglev closed before Kotlin heard of the new one) would point at another file.
            let whole = kept
                .remove(&rec.id)
                .filter(|l| rec.keep_link && has_secret_query(l) && safe_url(l) == rec.url);
            if let Some(link) = whole {
                rec.url = link;
                rec.link_cut = false;
            } else if rec.needs_login && !as_it_was && !(rec.mux_needed && rec.state == State::Verifying) {
                let (st, _) = step(rec.state, Event::SecretsLost);
                if st == State::NeedsLink {
                    if rec.state == State::Paused(PauseReason::User) {
                        rec.resume_paused = true;
                    }
                    rec.state = st;
                    rec.paused_tag = None;
                    rec.status = None;
                    rec.error = Some(if rec.keep_link {
                        not_kept_info()
                    } else {
                        needs_link_info(None, true, false, rec.from_read, false)
                    });
                }
            }
            inner.live.insert(rec.id.clone(), Live::default());
            inner.records.insert(rec.id.clone(), rec);
        }
        drop(inner);
        self.save();
    }

    /// What Kotlin copies into the phone's encrypted store (`nativeKeptLinks`): `{gen}` when nothing changed since
    /// `since`, else `{gen, links, waiting}`: every whole link to keep, by download id, and the downloads a restart left
    /// waiting for their kept link. Kotlin keeps exactly `links` plus what it holds for `waiting`, so a link goes once
    /// its download finishes, is removed or takes another link. The links are never logged.
    pub fn kept_links_since(&self, since: i64) -> Value {
        let gen = self.kept_gen.load(Ordering::SeqCst) as i64;
        if gen == since {
            return json!({ "gen": gen });
        }
        let inner = self.inner.lock();
        json!({ "gen": gen, "links": kept_set(&inner.records), "waiting": waiting_set(&inner.records) })
    }

    /// A recovered stream can only run with the identity and byte-check flag a restart will see.
    /// Hold SAVE_LOCK then inner until the replacement list lands. Neither the live request nor
    /// the old waiting record changes on failure.
    pub(super) fn commit_stream_recovery(
        &self,
        id: &str,
        prepare: impl FnOnce(&mut DlRecord, &Live) -> Option<()>,
        publish: impl FnOnce(&mut Live),
    ) -> Result<bool, EngineError> {
        let _save = SAVE_LOCK.lock();
        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        let (Some(row), Some(live)) = (inner.records.get(id), inner.live.get_mut(id)) else { return Ok(false) };
        let mut next = row.clone();
        if prepare(&mut next, live).is_none() {
            return Ok(false);
        }
        // A verified user-paused replacement updates only the link. Preserve the
        // pause owner and queue position without a transient runnable state.
        if next.state == State::Paused(PauseReason::User) {
            next.start_paused = false;
        } else {
            // NeedsLink -> Queued only rebinds the URL. Add to queue also takes UserPause, with no task in between.
            next.state = step(next.state, Event::NewLink { matches: true }).0;
            next.error = None;
            next.page_on_resume = false;
            next.unproven_whole = false;
            next.resume_paused = false;
            next.wait_for = None;
            next.asks_password = false;
            next.paused_tag = None;
            if next.start_paused {
                next.start_paused = false;
                next.state = step(next.state, Event::UserPause).0;
                next.paused_tag = Some("user".to_string());
            }
        }
        let records = inner.records.values().map(|row| persisted(if row.id == id { &next } else { row })).collect();
        if !self.write_snapshot(records, &inner.news) {
            return Err(EngineError::new(ErrorCode::StorageUnavailable, "Couldn't save the new link. Try again."));
        }
        publish(live);
        live.sidecar_changed();
        live.bps = 0;
        live.stalled = false;
        account_settle(&mut next, live, now_secs());
        inner.records.insert(id.to_string(), next);
        self.snapshot_committed(inner);
        Ok(true)
    }

    /// Keeps the newest 3 `maglev-downloads.corrupt-*` copies.
    fn prune_backups(&self) {
        let Ok(dir) = std::fs::read_dir(&self.session_dir) else { return };
        let names: Vec<String> = dir.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        for old in backups_to_delete(&names, 3) {
            let _ = std::fs::remove_file(self.session_dir.join(old));
        }
    }

    /// `false` when the list could not be written.
    pub(super) fn save(&self) -> bool {
        self.save_record(None).0
    }

    /// Restore returns a usable ID only after its paused row and notification record are on disk.
    /// The caller holds SAVE_LOCK then inner, so a failed write never publishes a duplicate to a retry.
    pub(super) fn commit_restored(
        &self, inner: &mut Inner, mut rec: DlRecord, live: Live,
    ) -> Result<AddedDownload, EngineError> {
        let id = rec.id.clone();
        let transfer_instance = Some(rec.instance_candidate.clone().ok_or_else(crate::transfer_instance::not_saved)?);
        rec.transfer_instance = transfer_instance.clone();
        let mut news = inner.news.clone();
        news.register(&id, false, "h");
        let downloads = inner.records.values().chain(std::iter::once(&rec)).map(persisted).collect();
        if !self.write_snapshot(downloads, &news) {
            return Err(EngineError::internal("Couldn't save this download. Try again."));
        }
        inner.live.insert(id.clone(), live);
        inner.records.insert(id.clone(), rec);
        inner.news = news;
        self.snapshot_committed(inner);
        Ok(AddedDownload { id, transfer_instance, refresh_link: false })
    }

    /// Notify the phone when its encrypted link set needs refreshing.
    fn note_kept_links(&self, print: u64) {
        if std::mem::replace(&mut *self.kept_print.lock(), print) != print {
            self.kept_gen.fetch_add(1, Ordering::SeqCst);
        }
    }

    /// When acknowledging an add, the receipt is captured from the exact record written by this save.
    pub(super) fn save_record(&self, added: Option<(&str, &str)>) -> (bool, Option<String>) {
        crate::persistence::on_disk(|| self.save_record_ordered(added))
    }

    fn save_record_ordered(&self, added: Option<(&str, &str)>) -> (bool, Option<String>) {
        // One save at a time, snapshot and write together: two saves racing would let an older list land after a newer
        // one, and a removed download would come back after a restart.
        let _one_at_a_time = SAVE_LOCK.lock();
        *self.last_save.lock() = Instant::now();
        let mut inner = self.inner.lock();
        let mut assigned = Vec::new();
        for (id, rec) in &mut inner.records {
            if rec.transfer_instance.is_none() {
                let token = rec.instance_candidate.clone().or_else(crate::transfer_instance::new);
                if let Some(token) = token {
                    rec.transfer_instance = Some(token);
                    assigned.push(id.clone());
                }
            }
        }
        let downloads = inner.records.values().map(persisted).collect();
        let print = kept_print(&inner.records);
        let news = inner.news.clone();
        let receipt = added.and_then(|(id, candidate)| {
            inner.records.get(id)?.transfer_instance.as_ref()
                .filter(|token| token.as_str() == candidate)
                .cloned()
        });
        // A new token stays under the records lock until its write succeeds.
        // Once every record has an identity, the normal save leaves the records available during disk I/O.
        let mut held = if assigned.is_empty() {
            drop(inner);
            None
        } else {
            Some(inner)
        };
        self.note_kept_links(print);
        if !self.write_snapshot(downloads, &news) {
            if let Some(inner) = held.as_mut() {
                for id in assigned {
                    if let Some(rec) = inner.records.get_mut(&id) {
                        rec.transfer_instance = None;
                    }
                }
            }
            return (false, None);
        }
        let mut inner = held.unwrap_or_else(|| self.inner.lock());
        if inner.news_dirty && inner.news == news {
            inner.news_cache = None;
            inner.news_dirty = false;
        }
        (true, receipt)
    }

    /// The caller holds SAVE_LOCK then inner. The transfer and completion record change together.
    pub(super) fn commit_redownload(&self, inner: &mut Inner, next: DlRecord) -> Result<(), EngineError> {
        let id = next.id.as_str();
        let mut news = inner.news.clone();
        news.remove(id);
        news.register(id, false, "h");
        let records = inner.records.values().map(|row| persisted(if row.id == id { &next } else { row })).collect();
        if !self.write_snapshot(records, &news) {
            return Err(crate::transfer_instance::not_saved());
        }
        inner.news = news;
        inner.records.insert(id.to_string(), next);
        self.snapshot_committed(inner);
        Ok(())
    }

    /// The saved list and the live records now agree under both locks.
    pub(super) fn snapshot_committed(&self, inner: &mut Inner) {
        inner.news_cache = None;
        inner.news_dirty = false;
        self.note_kept_links(kept_print(&inner.records));
    }

    /// The caller holds SAVE_LOCK and supplies receipts from the same snapshot as the records.
    /// Replacement and name claims already hold inner, so this writer never locks it.
    pub(super) fn write_snapshot(&self, downloads: Vec<DlRecord>, news: &crate::news::Book) -> bool {
        match self.stage_snapshot(downloads, news).and_then(crate::meta::Staged::commit) {
            Ok(()) => true,
            Err(e) => {
                warn!("could not save the downloads list: {e}");
                false
            }
        }
    }

    /// A removal can flush the replacement list before attempting a user-requested unlink.
    pub(super) fn stage_snapshot(&self, downloads: Vec<DlRecord>, news: &crate::news::Book) -> std::io::Result<crate::meta::Staged> {
        #[cfg(test)]
        if self.list_writes_test.fetch_add(1, Ordering::Relaxed) >= self.list_write_limit_test.load(Ordering::Relaxed) {
            return Err(std::io::Error::other("test list write limit"));
        }
        #[derive(Serialize)]
        struct Saved<'a> {
            #[serde(flatten)]
            file: StoreFile,
            news: &'a crate::news::Book,
        }
        let file = Saved { file: StoreFile { version: 1, downloads }, news };
        let bytes = serde_json::to_vec(&file).map_err(std::io::Error::other)?;
        crate::meta::stage_atomic(&self.store_path(), &bytes)
    }

    /// The cap on working link downloads (`max_active_downloads`, 0 = no limit). Raising it starts waiting downloads;
    /// lowering it never stops a working one.
    pub fn set_max_active(self: &Arc<Self>, max: u32) {
        self.max_active.store(max, Ordering::Relaxed);
        self.pump();
    }

    /// The session-wide download limit shared with torrents, if one is set.
    pub(super) fn global_down_bps(&self) -> Option<NonZeroU32> {
        self.session.as_ref().and_then(|s| s.ratelimits.get_download_bps())
    }

    /// Never while the engine shuts down: what starts then would be stopped by nobody.
    pub(super) fn has_free_slot(&self, inner: &Inner) -> bool {
        !inner.closing && slot_free(Self::active_count(inner), self.max_active.load(Ordering::Relaxed))
    }

    pub fn set_proxy(&self, proxy: Option<String>) {
        *self.proxy.lock() = proxy;
    }

    pub fn set_sort_config(&self, cfg: crate::config::SortByTypeConfig) {
        *self.sort_config.lock() = cfg;
    }

    pub(super) fn resolve_sort_folder_name(
        &self,
        frozen: Option<&crate::config::SortByTypeFolders>,
        category: Option<&str>,
        name: Option<&str>,
        content_type: Option<&str>,
        extract_audio: bool,
        is_stream: bool,
    ) -> Option<String> {
        let cfg = match frozen {
            Some(f) => crate::config::SortByTypeConfig { folders: f.clone(), ..self.sort_config.lock().clone() },
            None => self.sort_config.lock().clone(),
        };
        if let Some(raw) = category.map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(cat) = crate::sort::Category::from_id(raw) {
                return Some(cfg.folders.folder_for(cat).to_string());
            }
            let c = crate::config::clean_folder_name(raw);
            if !c.is_empty() {
                return Some(c);
            }
        }
        if extract_audio {
            return Some(cfg.folders.folder_for(crate::sort::Category::Music).to_string());
        }
        if is_stream {
            return Some(cfg.folders.folder_for(crate::sort::Category::Videos).to_string());
        }
        if name.is_some() || content_type.is_some() {
            let cat = crate::sort::category(name.unwrap_or(""), content_type);
            return Some(cfg.folders.folder_for(cat).to_string());
        }
        None
    }
}

impl Downloads {
    /// The client for a link: its scope comes from the typed host, `allow_lan` and the pinned addresses.
    pub(super) fn client_for(&self, url: &str, allow_lan: bool, pinned: &[String]) -> Result<Client, EngineError> {
        let scope = LanScope::for_host(&host_of(url), allow_lan, pinned);
        let proxy = self.proxy.lock().clone();
        self.cached_client(proxy, scope, true)
    }

    /// Cache separately by loopback policy: the relay must proxy loopback while a user proxy bypasses it.
    fn cached_client(&self, proxy: Option<String>, scope: LanScope, loopback_direct: bool) -> Result<Client, EngineError> {
        let mut clients = self.clients.lock();
        if let Some(c) = clients.get(&(proxy.clone(), scope.clone(), loopback_direct)) {
            return Ok(c.clone());
        }
        let c = build_client_with(proxy.as_deref(), scope.clone(), loopback_direct).map_err(|e| {
            warn!("download client failed: {e}");
            EngineError::new(ErrorCode::Network, "The download client couldn't start. Check the proxy address.")
        })?;
        clients.insert((proxy, scope, loopback_direct), c.clone(), 16);
        Ok(c)
    }

    /// The client whose connections leave over mobile data (Boost): the same scope as the download's own client, but
    /// through the local relay. `None` when Boost may not help this download, or the relay can't start.
    pub(super) fn boost_client(&self, id: &str) -> Option<Client> {
        if !self.boost_eligible(id) {
            return None;
        }
        let relay = boost::relay_url(&self.handle, boost::RelayUse::Downloads)?;
        let (url, allow, pinned) = self.update(id, |r, _| (r.url.clone(), r.allow_lan, r.lan_pinned.clone()))?;
        let scope = LanScope::for_host(&host_of(&url), allow, &pinned);
        self.cached_client(Some(relay), scope, false).ok()
    }

    /// A client with connections of its own, for one part of a split file or one lane of a stream: `client_for_id`'s
    /// (`mobile`: `boost_client`'s) rules and protocol memory, made fresh. Over HTTP/2 one client sends every request
    /// to a host down a single connection, so parts that shared a client would share one connection and a split
    /// download would be no faster than one connection. `None` when it can't be built; the caller keeps the shared
    /// client.
    pub(super) fn own_client(&self, id: &str, mobile: bool) -> Option<Client> {
        let base = if mobile { self.boost_client(id)? } else { self.client_for_id(id).ok()? };
        base.fresh().inspect_err(|e| warn!("part client failed: {e}")).ok()
    }

    /// Whether Boost may fetch parts of this download over mobile data. Decided once per run.
    fn boost_eligible(&self, id: &str) -> bool {
        #[cfg(test)]
        if !self.boost_test.load(Ordering::Relaxed) {
            return false;
        }
        // A user proxy is for direct connections; mobile data would go around it.
        if !boost::enabled() || self.proxy.lock().is_some() {
            return false;
        }
        self.update(id, |r, live| !r.boost_off && !boost_skips(r, live)).unwrap_or(false)
    }

    /// A client for a link typed in the add sheet (or pasted again), with the host pinned when `allow_lan` is set.
    pub(super) async fn scoped_client(&self, url: &str, allow_lan: bool) -> Result<(Client, Vec<String>), EngineError> {
        let host = host_of(url);
        let pinned = if allow_lan && !is_lan_host(&host) { resolve_ips(&host).await? } else { Vec::new() };
        Ok((self.client_for(url, allow_lan, &pinned)?, pinned))
    }

    /// Is this download waiting for a new link? The engine uses it to turn a pasted duplicate into a refresh.
    /// What a debrid job needs to know about the download it started: `None` when the user removed it.
    pub fn child_state(&self, id: &str) -> Option<State> {
        self.state_of(id)
    }

    /// A secret-link (debrid) download that ended on a bad status (404, 410, ...) waits for a fresh link instead of
    /// staying failed. The part file, the size and the validator stay, so `refresh_url` resumes from the same byte.
    /// Returns false for any other download or state.
    pub fn expire_link(self: &Arc<Self>, id: &str) -> bool {
        let ok = self
            .update(id, |r, _| r.secret_link && r.state == State::Error(DlError::HttpStatus))
            .unwrap_or(false);
        if ok {
            self.dispatch(id, Event::LinkDied);
        }
        ok
    }

    pub fn is_needs_link(&self, id: &str) -> bool {
        self.state_of(id) == Some(State::NeedsLink)
    }

    /// The client of a stored download.
    pub(super) fn client_for_id(&self, id: &str) -> Result<Client, EngineError> {
        let (url, allow, pinned) = self
            .update(id, |r, _| (r.url.clone(), r.allow_lan, r.lan_pinned.clone()))
            .ok_or_else(EngineError::not_found)?;
        self.client_for(&url, allow, &pinned)
    }

    /// Resolves the typed host once and keeps its addresses with the download. Later lookups of that
    /// host may only return these. Nothing to do when it is already pinned.
    pub(super) async fn pin_lan_host(&self, id: &str) -> Result<(), EngineError> {
        let url = self
            .update(id, |r, _| (r.allow_lan && r.lan_pinned.is_empty()).then(|| r.url.clone()))
            .ok_or_else(EngineError::not_found)?;
        let Some(url) = url else { return Ok(()) };
        let ips = resolve_ips(&host_of(&url)).await?;
        self.update(id, |r, _| r.lan_pinned = ips);
        self.save();
        Ok(())
    }

    /// The user allows the typed host of a download that failed with `LAN_ADDRESS`. The caller retries afterwards.
    pub async fn allow_lan_host(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        let s = self.state_of(id).ok_or_else(EngineError::not_found)?;
        if s != State::Error(DlError::LanAddress) {
            return Err(EngineError::new(ErrorCode::InvalidState, "This download doesn't need that"));
        }
        self.update(id, |r, _| {
            r.allow_lan = true;
            r.lan_pinned.clear();
        });
        self.pin_lan_host(id).await
    }

    pub(super) fn new_id(&self, inner: &Inner) -> String {
        loop {
            let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(1);
            let n = nanos
                .wrapping_mul(6364136223846793005)
                .wrapping_add(self.counter.fetch_add(1, Ordering::Relaxed));
            let id = format!("dl_{:012x}", n & 0xffff_ffff_ffff);
            if !inner.records.contains_key(&id) {
                return id;
            }
        }
    }
}
