//! What the app asks for: add, pause, resume, retry, remove, limits, a new link, the list.

use super::sign_in::{wants_sign_in, GivenLink};
use crate::http_dl::rules::ResumeReceipt;
use super::*;

impl Downloads {
    // ---- public API (called from the engine) ------------------------------------------------------------------------

    /// Starts a download. Returns at once; the probe runs on the runtime.
    pub fn add(self: &Arc<Self>, url: &str, options_json: &str) -> Result<AddedDownload, EngineError> {
        let mut opts = parse_options(options_json)?;
        if opts.restore_from_backup && (!opts.paused || opts.duplicate_action.is_some()) {
            return Err(EngineError::new(ErrorCode::InvalidArgument, "Restore needs a new paused download"));
        }
        let convert_ext = convert_ext(opts.audio_format.as_deref());
        let (clean, auth) = parse_http_url(url)?;
        // Video and audio from a video site run as a stream of two plain files.
        let two_files = opts.parts.take();
        // The sound of a stream is taken out of its one saved track, so a stream may extract. Two plain files may not:
        // they are joined, which is a different post-step.
        if opts.extract_audio && two_files.is_some() {
            return Err(EngineError::new(ErrorCode::InvalidArgument, "Those download options aren't valid"));
        }
        if let Some(p) = two_files.as_ref() {
            if opts.stream.is_some() {
                return Err(EngineError::new(ErrorCode::InvalidArgument, "Those download options aren't valid"));
            }
            parse_http_url(&p.audio.url)?;
            opts.stream = Some(StreamSpec { kind: StreamKind::Parts, variant_id: "parts".to_string(), audio_id: None });
        }
        let base_folder = opts
            .folder
            .clone()
            .filter(|f| !f.trim().is_empty())
            .unwrap_or_else(|| self.default_dir.to_string_lossy().into_owned());
        let mut requested_name = opts
            .name
            .as_deref()
            .map(sanitize_filename)
            .map(|n| if let Some(ext) = convert_ext { with_extension(&n, ext) } else { n });
        let page_url = clean_page_url(opts.page_url.as_deref());
        let from_read = opts.from_read && page_url.is_some();
        let backup_page_whole = !opts.private_tab && opts.page_url == page_url && whole_page_url(page_url.as_deref());
        let should_sort = opts.sort.unwrap_or_else(|| self.sort_config.lock().enabled);
        if should_sort && opts.duplicate_action.is_some() && opts.category.is_none() {
            opts.category = requested_name.as_deref().map(|n| crate::sort::category(n, opts.duplicate_mime.as_deref()).id().to_string());
        }
        // A playlist or album's own folder. A sorted download puts it inside the type folder once that is known (after the
        // probe); an unsorted one has it now, below the download folder.
        let subfolder = opts.subfolder.as_deref().map(crate::config::clean_folder_name).filter(|s| !s.is_empty());
        let sort_folders = should_sort.then(|| self.sort_config.lock().folders.clone());
        let (folder, stored_base, sort_pending, sort_category, sorted_into, sort_fallback) = if should_sort && opts.duplicate_action.is_some() {
            // Interactive adds already have the proposed filename and MIME type. Reserve
            // the actual directory now so the first probe cannot move the claim later.
            let (dir, into, fallback) = self.reserve_sorted_dir(&opts, Path::new(&base_folder), sort_folders.as_ref())?;
            (dir.to_string_lossy().into_owned(), Some(base_folder.clone()), false, opts.category.clone(), into, fallback)
        } else if should_sort {
            (base_folder.clone(), Some(base_folder.clone()), true, opts.category.clone(), None, false)
        } else if let Some(sub) = subfolder.as_deref() {
            // A folder that can't be made (or a full disk, which the first write reports again) leaves the file in the download folder.
            match crate::relocate::resolve_type_subfolder(Path::new(&base_folder), sub) {
                Ok((dir, into, fell_back)) => (dir.to_string_lossy().into_owned(), None, false, None, into, fell_back),
                Err(_) => (base_folder.clone(), None, false, None, None, false),
            }
        } else {
            (base_folder.clone(), None, false, None, None, false)
        };
        let url_str = clean.to_string();
        // A playlist skips a video whose file is already there, without asking. Only where the file's place is known
        // now: a sorted add picks its type folder after the probe, which then answers for it (`auto_keep_if_skipped`).
        if let (Some(v), Some(n), false) = (opts.video.as_ref(), requested_name.as_deref(), should_sort) {
            if v.skip_existing && final_path(Path::new(&folder), n).is_file() {
                let mut e = EngineError::duplicate(String::new());
                e.message = "Already here".to_string();
                return Err(e);
            }
        }
        // A checked queue add or a restore waits for Resume before its first request.
        let defer_probe = opts.paused && (opts.restore_from_backup || opts.duplicate_action.as_deref() == Some("check"));
        let block = self.first_block();
        let instance_candidate = crate::transfer_instance::new();
        let id = {
            let replacing = opts.duplicate_action.as_deref() == Some("replace");
            let _save = (replacing || opts.restore_from_backup).then(|| manager::SAVE_LOCK.lock());
            let mut inner = self.inner.lock();
            let want_stream = opts.stream.as_ref().map(|s| (s.variant_id.clone(), s.audio_id.clone()));
            let same_stream = |r: &DlRecord| {
                r.stream.as_ref().map(|s| (s.variant_id.clone(), s.audio_id.clone())) == want_stream
            };
            if let Some(action) = opts.duplicate_action.as_deref() {
                requested_name = Some(self.claim(&inner, &url_str, Path::new(&folder), &opts, action)?);
            } else if let Some(existing) = inner.records.values().find(|r| {
                (same_link(r, &url_str, &folder)
                    || (sort_pending
                        && r.base_folder.as_deref() == Some(base_folder.as_str())
                        && same_link(r, &url_str, &r.folder)))
                    && same_stream(r)
                    && (r.extract_audio && !r.auto_extract_audio) == opts.extract_audio
                    && r.audio_convert.as_ref().map(|c| c.format.as_str()) == opts.audio_format.as_deref().filter(|_| convert_ext.is_some())
            }) {
                let mut e = EngineError::duplicate(existing.id.clone());
                e.message = "This link is already in your downloads".to_string();
                return Err(e);
            }
            let id = if opts.restore_from_backup {
                // Start all later uses this ID as its receipt for a single addition.
                let instance = crate::meta::backup_instance_id().ok_or_else(|| {
                    EngineError::new(ErrorCode::InvalidState, "Couldn't create the download")
                })?;
                let id = format!("dl_{instance}");
                if inner.records.contains_key(&id) {
                    return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't create the download"));
                }
                id
            } else {
                self.new_id(&inner)
            };
            // Governance blocks: the record is created paused and nothing touches the network until it clears.
            let (reason, tag) = match &block {
                None if defer_probe => (Some(PauseReason::User), None),
                Some(tag) => {
                    let r = if opts.paused { PauseReason::User } else { reason_for_tag(tag) };
                    (Some(r), Some(tag.clone()))
                }
                None => (None, None),
            };
            let (state, _) = match reason {
                Some(r) => step(State::None, Event::AddBlocked(r)),
                None => step(State::None, Event::Add { url_ok: true }),
            };
            let paused_tag = match reason {
                Some(PauseReason::User) => Some("user".to_string()),
                Some(PauseReason::Storage) => Some(storage_pause_tag(tag.as_deref(), None)),
                Some(_) => tag,
                None => None,
            };
            let rec = DlRecord {
                paused_tag,
                // Queued posts protect existing links too, but only a restored row belongs to Start all.
                backup_start_armed: opts.paused && !opts.queued && (opts.restore_from_backup || opts.skip_waiting_link_refresh),
                id: id.clone(),
                instance_candidate: instance_candidate.clone(),
                url: url_str,
                state,
                folder,
                requested_name,
                keep_pending: opts.duplicate_action.as_deref() == Some("keep"),
                base_folder: stored_base,
                sort_pending,
                delivery_tree: if opts.duplicate_staged { opts.duplicate_tree.clone() } else { None },
                sorted_into,
                sort_fallback,
                subfolder: if sort_pending { subfolder.clone() } else { None },
                sort_category,
                sort_folders,
                video: opts.video.clone().filter(|v| !v.origin.is_empty()),
                added_at: now_secs(),
                seen_size: opts.shown_before(),
                down_limit_bps: opts.down_limit_bps.unwrap_or(0),
                segments: opts.segments.unwrap_or(1),
                start_paused: opts.paused && reason.is_none(),
                queued: opts.queued,
                allow_lan: opts.allow_lan,
                page_url,
                // Only meaningful with a page to read again; without one there is nothing to mark.
                from_read,
                photo_suffix: opts.photo_suffix && from_read,
                // A numeric IPv4 host already gives the exact pin. Persist it with the add,
                // leaving hostnames to the resolver after governance permits the probe.
                lan_pinned: if opts.allow_lan {
                    clean.host_str().and_then(|h| h.parse::<std::net::Ipv4Addr>().ok())
                        .map(|ip| vec![ip.to_string()]).unwrap_or_default()
                } else {
                    Vec::new()
                },
                backup_page_whole,
                private_tab: opts.private_tab,
                origin: Some(clip_text(opts.origin.as_deref(), 200)).filter(|o| !o.is_empty()),
                sound: opts.sound,
                stats: opts.stats.clone().and_then(StatsTag::cleaned),
                extract_audio: opts.extract_audio,
                mux_language: mux_language(opts.audio_language.as_deref()),
                secret_link: opts.secret_link,
                debrid_job_id: opts.debrid_job_id.clone(),
                debrid_owner_instance: opts.debrid_job_id.as_ref().and(instance_candidate.clone()),
                debrid_batch_id: None,
                file_key: opts.file_key.clone(),
                debrid_subfolder: opts.debrid_subfolder.clone(),
                audio_convert: convert_ext.map(|ext| AudioConvert {
                    format: ext.to_string(),
                    // Opus keeps the site's packets, so there is no bit rate to record.
                    kbps: if ext == "mp3" { opts.mp3_bitrate.unwrap_or(0) } else { 0 },
                    title: clip_text(opts.audio_title.as_deref(), 200),
                    artist: clip_text(opts.audio_artist.as_deref(), 200),
                    cover_path: opts.audio_cover_path.clone().unwrap_or_default(),
                    album: clip_text(opts.audio_album.as_deref(), 200),
                    track: opts.audio_track.unwrap_or(0).min(u16::MAX as u32),
                    // A size smaller than the place is wrong, and a size with no place says nothing: both are dropped.
                    track_total: match opts.audio_track.unwrap_or(0) {
                        0 => 0,
                        t => opts.audio_track_total.filter(|n| *n >= t).unwrap_or(0).min(u16::MAX as u32),
                    },
                    as_is: opts.audio_as_is,
                }),
                timing: Timing::new(),
                stream: opts.stream.as_ref().map(|s| StreamRec {
                    kind: s.kind,
                    variant_id: s.variant_id.clone(),
                    audio_id: s.audio_id.clone(),
                    segments_done: 0,
                    segments_total: 0,
                    chunks: opts.stream_chunks.unwrap_or(super::stream::DEFAULT_IN_FLIGHT as u32),
                }),
                ..DlRecord::default()
            };
            let h = opts.headers.clone().unwrap_or_default();
            let mut rec = rec;
            let host_cookies = h.host_cookies();
            // Sign-in details stay in memory. Only the fact that they are needed is saved.
            rec.needs_login = auth.is_some()
                || h.cookie.is_some()
                || !host_cookies.is_empty()
                || has_secret_query(&rec.url)
                || rec.secret_link;
            rec.link_login = auth.is_some();
            rec.keep_link = keeps_whole_link(&rec, auth.is_some() || h.cookie.is_some() || !host_cookies.is_empty());
            if replacing {
                self.install_replacement(&mut inner, &rec, Path::new(&rec.folder), &opts)?;
            }
            let live = Live {
                auth,
                cookie: h.cookie,
                referer: h.referer,
                user_agent: h.user_agent,
                origin: h.origin,
                retry_origin: h.retry_origin,
                host_cookies,
                two_files,
                ..Live::default()
            };
            if opts.restore_from_backup {
                return self.commit_restored(&mut inner, rec, live);
            }
            inner.live.insert(id.clone(), live);
            inner.news.register(&id, false, "h");
            inner.news_dirty = true;
            inner.records.insert(id.clone(), rec);
            id
        };
        let (_, transfer_instance) = self.save_record(instance_candidate.as_deref().map(|token| (id.as_str(), token)));
        if defer_probe || block.is_some() {
            // Paused on add: the probe runs when the transfer starts (`transfer` probes an unnamed record).
            return Ok(AddedDownload { id, transfer_instance, refresh_link: false });
        }
        // Persist and Probe are the effects of the `Add` row.
        // The handle is stored while the list is locked, so a fast probe that starts the transfer can't have its
        // transfer handle overwritten by this one afterwards.
        {
            let mut inner = self.inner.lock();
            self.start_task(inner.live.entry(id.clone()).or_default(), &id, true);
        }
        Ok(AddedDownload { id, transfer_instance, refresh_link: false })
    }

    pub fn pause(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        self.pause_with(id, false)
    }

    pub fn pause_by_hand(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        let _action = self.backup_start_lock.lock();
        self.pause_with(id, true)
    }

    fn pause_with(self: &Arc<Self>, id: &str, by_hand: bool) -> Result<(), EngineError> {
        self.state_of(id).ok_or_else(EngineError::not_found)?;
        let mut marked = false;
        // What it is now and what the pause does to it are decided in one lock, so a link taken meanwhile can't leave a
        // wait unmarked and the download running behind an Ok.
        let mut revoked = false;
        let transitioned = self.step_unsaved(id, None, None, |_| true, |r, live| {
            if by_hand {
                revoked = Self::revoke_group_start(r, live);
            }
            match r.state {
                // Nothing runs while it waits for its link, so the pause is a saved mark (`resume_paused`): the link it
                // takes next leaves it paused, as for one you paused before a restart. Pause all and Stop Maglev reach the
                // rows waiting for their link this way, whose page the app reads again as soon as it opens.
                State::NeedsLink => {
                    marked |= !std::mem::replace(&mut r.resume_paused, true);
                    None
                }
                // A probing download, and one that governance paused, can be held by the user too (Pause all). The hold
                // ends and the pause begins in the same lock, so nothing can find it queued in between.
                State::Downloading | State::Queued | State::Resolving => Some(Self::user_pause(r)),
                State::Paused(p) if p != PauseReason::User => Some(Self::user_pause(r)),
                _ => None,
            }
        });
        if revoked {
            return self.save_revocation(id);
        }
        if marked || transitioned.is_some_and(|(_, _, changed, _)| changed) {
            self.save();
        }
        Ok(())
    }

    /// The user's pause of a download that runs, waits in the queue or is held by a rule: it ends a held start and an
    /// earlier Resume anyway.
    fn user_pause(r: &mut DlRecord) -> Event {
        r.start_paused = false;
        r.allowed_anyway = false;
        Event::UserPause
    }

    /// You started it, so a later start of Maglev must not mark it Not started again. The save that follows the start
    /// writes this too. Android closing Maglev before that save also undoes the start, and then the mark is right.
    pub(super) fn started_by_hand(&self, id: &str) {
        self.update(id, |r, _| r.queued = false);
    }

    /// "Resume anyway": exempt the download from the rule tags, then resume it.
    /// `held` when the resume admission held it as Storage full for room.
    pub fn resume_anyway(self: &Arc<Self>, id: &str) -> Result<Admitted, EngineError> {
        let admission = {
            let _action = self.backup_start_lock.lock();
            self.disarm_backup_start(id)?;
            self.update(id, |r, _| r.allowed_anyway = true).ok_or_else(EngineError::not_found)?;
            self.resume_target(id)?.admission()
        };
        // A download that is already queued or running only needs a governance pass.
        self.pump();
        Ok(admission)
    }

    /// `held` when the resume admission held it as Storage full for room, so the app can say why it didn't start.
    pub fn resume(self: &Arc<Self>, id: &str) -> Result<ResumeReceipt, EngineError> {
        let _action = self.backup_start_lock.lock();
        self.disarm_backup_start(id)?;
        self.resume_target(id)
    }

    pub fn resume_restored(
        self: &Arc<Self>, id: &str, instance: &str,
    ) -> Result<ResumeReceipt, EngineError> {
        let _action = self.backup_start_lock.lock();
        {
            let inner = self.inner.lock();
            let row = inner.records.get(id).ok_or_else(EngineError::not_found)?;
            crate::transfer_instance::require(row.transfer_instance.as_deref(), instance)?;
            if !row.backup_start_armed {
                return Err(crate::transfer_instance::stale());
            }
        }
        self.resume_target(id)
    }

    fn disarm_backup_start(&self, id: &str) -> Result<(), EngineError> {
        if self.update(id, Self::revoke_group_start) == Some(true) {
            self.save_revocation(id)?;
        }
        Ok(())
    }

    fn revoke_group_start(row: &mut DlRecord, live: &mut Live) -> bool {
        live.backup_disarm_pending |= std::mem::take(&mut row.backup_start_armed);
        live.backup_disarm_pending
    }

    /// The manual action holds backup_start_lock through the save. A failed pause stays in force.
    fn save_revocation(&self, id: &str) -> Result<(), EngineError> {
        if !self.save() {
            return Err(EngineError::new(ErrorCode::StorageUnavailable, "Couldn't save the downloads list. Try again."));
        }
        self.update(id, |_, live| live.backup_disarm_pending = false);
        Ok(())
    }

    fn resume_target(self: &Arc<Self>, id: &str) -> Result<ResumeReceipt, EngineError> {
        self.state_of(id).ok_or_else(EngineError::not_found)?;
        self.started_by_hand(id);
        // A wait for its link that keeps a pause (`resume_paused`, from Pause all, Stop Maglev or a pause before the
        // restart that lost its link): Resume takes the mark away and saves that, so the link it takes next runs it.
        // Nothing runs before that link. Under the lock `refresh_url` reads the mark in, so a link either finds it or not.
        if self.update(id, |r, _| r.state == State::NeedsLink && std::mem::take(&mut r.resume_paused)) == Some(true) {
            self.save();
            return Ok(ResumeReceipt::new(Admitted::GO, false));
        }
        // A file already in the folder needs its answer first (`resolve_existing`); a resume must not skip it.
        if self.is_held(id) {
            return Ok(ResumeReceipt::new(Admitted::GO, false));
        }
        let released = {
            // Added with `paused: true` and its first link check not yet through: the check pauses it when it ends. The
            // check ends under this same lock, so either it already paused the download (handled below) or it finds
            // the hold gone and starts the download as any other.
            let _start = self.start_lock.lock();
            self.update(id, |r, _| {
                matches!(r.state, State::Resolving | State::Queued)
                    .then(|| r.existing.is_none() && std::mem::take(&mut r.start_paused))
            }).ok_or_else(EngineError::not_found)?
        };
        if let Some(started) = released {
            if started {
                self.save();
            }
            return Ok(ResumeReceipt::new(Admitted::GO, started));
        }
        // The check and the step it allows run under the admission lock: another resume or a storage clear can't take
        // the same room in between. Let go before the governance pass, which takes it itself.
        let admission = self.admission();
        if matches!(self.state_of(id), Some(State::Paused(_))) {
            // With the card out nothing can be said about the files: it stays paused, and Resume works once the card is back.
            // Before the room is asked for: a part that is gone holds nothing.
            if let Err(ev) = self.claim_part(id) {
                // You asked for it, so it goes on by itself once the folder opens.
                if ev == Event::AccessOff {
                    self.dispatch(id, Event::UserResumeBlocked(PauseReason::Storage));
                }
                return Err(storage_error(&ev));
            }
            let room = self.resume_admission(id);
            if !room.held {
                let started = self.dispatch_if(id, None, None, |r, _| {
                    (matches!(r.state, State::Paused(_)) && r.existing.is_none()).then_some(Event::UserResume)
                }).is_some();
                drop(admission);
                self.pump();
                return Ok(ResumeReceipt::new(Admitted::GO, started));
            } else {
                // No room above the storage reserve: it stays paused, now as Storage full, and writes nothing. It goes on
                // by itself once the governance pass finds that room (`govern`), like any storage pause.
                self.dispatch_tagged(
                    id,
                    Event::UserResumeBlocked(PauseReason::Storage),
                    Some(crate::scheduler::TAG_STORAGE_FULL),
                );
                return Ok(ResumeReceipt::new(room, false));
            }
        }
        Ok(ResumeReceipt::new(Admitted::GO, false))
    }

    /// Retry from an error. After `FILE_CHANGED` it is a restart: the old bytes belong to a different file. `held` when
    /// the resume admission held it as Storage full for room, so the app can say why it didn't start.
    pub fn retry(self: &Arc<Self>, id: &str) -> Result<Admitted, EngineError> {
        let _action = self.backup_start_lock.lock();
        self.disarm_backup_start(id)?;
        self.retry_as(id, false)
    }

    /// The retry Maglev schedules itself, with nobody tapping. It is the same as `retry` except for a download added
    /// to wait for you: without room that one stays paused by you, because no one asked it to start.
    pub fn retry_auto(self: &Arc<Self>, id: &str) -> Result<Admitted, EngineError> {
        self.retry_as(id, true)
    }

    /// A tap on Try again is the person's own start, so a queued add that has no room is held as Storage full and goes
    /// by itself once the room is back (Kotlin has already cleared its Not started mark and won't resume it again
    /// after a `held` answer). An automatic retry leaves it paused by you: it never started on its own.
    fn retry_as(self: &Arc<Self>, id: &str, auto: bool) -> Result<Admitted, EngineError> {
        let s = self.state_of(id).ok_or_else(EngineError::not_found)?;
        // Start over on a download waiting for a new link, from 0 on the link it has, as FILE_CHANGED's Start over
        // does: only when that link sent the file whole with nothing to prove it and is saved whole
        // (`starts_over_in_place`). Any other wait is refused as before: its bytes stay, and a new link is the way on.
        if s == State::NeedsLink && self.update(id, |r, _| starts_over_in_place(r)).unwrap_or(false) {
            return self.start_over_with(id, None, None).map(|_| Admitted::GO);
        }
        let State::Error(e) = s else {
            return Err(EngineError::new(ErrorCode::InvalidState, "Only a failed download can be retried"));
        };
        // A failed transfer needs Retry's fresh link check. Turning it into an ordinary
        // storage pause while its card is out would later resume with a stale validator.
        if e == DlError::StorageUnavailable {
            let folder = self.update(id, |r, _| r.folder.clone()).ok_or_else(EngineError::not_found)?;
            if folder_closed(Path::new(&folder)) == Some(Event::StorageGone) {
                return Err(storage_error(&Event::StorageGone));
            }
        }
        if !auto {
            self.started_by_hand(id);
        }
        // A failed join runs the join again; nothing is fetched.
        if e == DlError::MuxFailed {
            self.dispatch(id, Event::RetryMux);
            return Ok(Admitted::GO);
        }
        if matches!(e, DlError::FileChanged | DlError::ChangedWhileDownloading | DlError::ChecksumMismatch) {
            self.update_side(id, |rec, live| {
                Self::reset_partial(rec)?;
                // New file, new totals.
                if e != DlError::ChecksumMismatch {
                    rec.timing.reset();
                    live.acct = Some(0);
                }
                rec.validator = None;
                rec.size = None;
                rec.resumable = false;
                // A different file: splitting may be tried again after the new probe.
                rec.split_off = false;
                rec.boost_off = false;
                Ok(())
            }).unwrap_or(Ok(())).map_err(|ev: Event| storage_error(&ev))?;
        }
        // Wi-Fi-only, VPN-only, offline and the other reasons gate the request here too.
        if let Some(tag) = top_block(&self.blocked_for(id)).cloned() {
            self.dispatch_blocked(
                id,
                Event::UserRetryBlocked(reason_for_tag(&tag)),
                Event::UserRetryBlocked(PauseReason::User),
                Some(tag.as_str()),
            );
            return Ok(Admitted::GO);
        }
        // A retry lets the download write again, so it is admitted like a resume, under the same lock, and held as
        // Storage full without the room; the governance pass lets it go once the room is back. Auto-retry's too: a
        // retry scheduled again for a download that had given up (auto-retry turned back on, Keep trying turned on)
        // was counted by no one while it failed, so others may have taken its room.
        let _admission = self.admission();
        if !matches!(self.state_of(id), Some(State::Error(_))) {
            return Ok(Admitted::GO);
        }
        let room = self.resume_admission(id);
        if room.held {
            self.dispatch_blocked(
                id,
                Event::UserRetryBlocked(PauseReason::Storage),
                Event::UserRetryBlocked(if auto { PauseReason::User } else { PauseReason::Storage }),
                Some(crate::scheduler::TAG_STORAGE_FULL),
            );
            return Ok(room);
        }
        self.dispatch(id, Event::UserRetry);
        Ok(Admitted::GO)
    }

    /// A new file can reuse a row and filename, never its old checkpoints. This download's own part goes, and anything else
    /// at its names stays, with a free name for the new one. An error, with the row as it was, while storage can't tell.
    pub(super) fn reset_partial(rec: &mut DlRecord) -> Result<(), Event> {
        if let Some(s) = rec.stream.as_mut() {
            s.segments_done = 0;
            s.segments_total = 0;
            rec.verify_stream_prefix = false;
            rec.clear_stream_media = false;
            delete_partial(rec);
            rec.relinked_checkpoint = None;
            rec.verified_stream_parts.clear();
        } else if !rec.keep_pending && !rec.name.is_empty() {
            let folder = Path::new(&rec.folder);
            let (part, side) = (part_path(folder, &rec.name), sidecar_path(folder, &rec.name));
            // Only the identity dropped below leads to the folder of a finish that was cut off.
            match files::recover_final_part(rec) {
                CutFinish::Refused(ev) => return Err(ev),
                CutFinish::Settled => {}
                CutFinish::NameTaken | CutFinish::Unknown => if !files::set_aside_final_part(rec) { return Err(Event::Eacces) },
            }
            match publication::whose(rec, &part) {
                Whose::CannotTell(ev) => return Err(ev),
                // Made by this version, or proven to be an older one's. A file known by its record alone stays: it can be a
                // copy somebody made.
                Whose::Own(own) if rec.part_created || own.older => { own.delete(); }
                _ => {}
            }
            rec.keep_pending = part.symlink_metadata().is_ok() || side.symlink_metadata().is_ok();
        }
        rec.part_identity = None;
        rec.part_created = false;
        rec.part_migrated = false;
        rec.ts_fallback = None;
        rec.ts_fallback_identity = None;
        publication::forget_older(rec);
        rec.tail = None;
        Self::retire_checkpoint(rec);
        if rec.stream.is_none() { rec.keep_started = false; }
        Ok(())
    }

    /// A whole-file response also discards the old progress, but keeps the open file.
    pub(super) fn retire_checkpoint(rec: &mut DlRecord) {
        rec.held = 0;
        if rec.keep_started {
            rec.keep_generation = Some(rec.keep_generation.unwrap_or(0).wrapping_add(1));
        }
    }

    /// Download again: a finished download whose file was deleted outside Maglev. Kotlin looked at the file before
    /// calling (it also checks the copy in a custom folder, which Rust can't see). Every byte the record held belongs
    /// to the deleted file, so the download starts from 0. The name stays: the old file is gone, so the finish takes
    /// the same name, and only a file that came back meanwhile makes it pick a free one.
    pub fn redownload(self: &Arc<Self>, id: &str, instance: &str) -> Result<Admitted, EngineError> {
        let tag = top_block(&self.blocked_for(id)).cloned();
        let token = crate::transfer_instance::new().ok_or_else(crate::transfer_instance::not_saved)?;
        let _save = manager::SAVE_LOCK.lock();
        let mut inner = self.inner.lock();
        let mut next = inner.records.get(id).cloned().ok_or_else(crate::transfer_instance::stale)?;
        crate::transfer_instance::require(next.transfer_instance.as_deref(), instance)?;
        if next.state != State::Finished {
            return Err(EngineError::new(ErrorCode::InvalidState, "Only a finished download can start over."));
        }
        if !next.name.is_empty() && final_path(Path::new(&next.folder), &next.name).exists() {
            return Err(EngineError::new(ErrorCode::InvalidState, "The file is still there"));
        }
        Self::reset_partial(&mut next).map_err(|event| storage_error(&event))?;
        next.transfer_instance = Some(token);
        next.backup_start_armed = false;
        next.timing.reset();
        next.validator = None;
        next.size = None;
        next.resumable = false;
        next.split_off = false;
        next.boost_off = false;
        next.mux_needed = false;
        if next.stream.as_ref().is_some_and(|s| !s.uses_site_language()) {
            next.mux_language = None;
        }
        next.mux_progress = None;
        next.notice = None;
        next.status = None;

        // After a restart the new instance must already be waiting or ready to probe.
        let event = match &tag {
            Some(tag) => Event::UserRedownloadBlocked(reason_for_tag(tag)),
            None => Event::UserRedownload,
        };
        let (state, effects) = step(next.state, event);
        self.set_record_state(&mut next, state, tag.as_deref(), false);
        self.commit_redownload(&mut inner, next)?;
        let live = inner.live.entry(id.to_string()).or_default();
        live.sidecar_changed();
        live.acct = Some(0);
        live.stopped = None;
        live.bps = 0;
        live.stalled = false;
        if effects.contains(&Effect::Probe) {
            self.start_task(live, id, true);
        }
        Ok(Admitted::GO)
    }

    /// An old confirmation cannot authorize removal of a new lifetime of the same ID.
    pub fn remove_instance(
        self: &Arc<Self>, id: &str, delete_files: bool, instance: &str, only_unfinished: bool, delete_current_file: bool,
    ) -> Result<Value, EngineError> {
        let _save = manager::SAVE_LOCK.lock();
        let mut inner = self.inner.lock();
        let rec = inner.records.get(id).ok_or_else(crate::transfer_instance::stale)?;
        crate::transfer_instance::require(rec.transfer_instance.as_deref(), instance)?;
        if only_unfinished && matches!(rec.state, State::Finished | State::Error(_)) {
            return Err(crate::transfer_instance::not_active());
        }
        let direct = delete_files && delete_current_file && rec.state == State::Finished;
        let confirmed = self.remove_locked(&mut inner, id, delete_files, direct)?;
        Ok(json!({ "files_unconfirmed": !confirmed }))
    }

    /// Hold SAVE_LOCK then inner from the identity check through the removal.
    fn remove_locked(
        self: &Arc<Self>, inner: &mut Inner, id: &str, delete_files: bool, direct: bool,
    ) -> Result<bool, EngineError> {
        let rec = inner.records.get(id).ok_or_else(EngineError::not_found)?;
        if delete_files && !rec.keep_pending && !rec.name.is_empty() {
            let folder = Path::new(&rec.folder);
            if crate::folder_access::must_wait(folder) {
                let finished = rec.state == State::Finished;
                let suffixes: &[&str] = if finished { &[""] } else { &[".part", ".video.part", ".audio.part", ".mux.tmp"] };
                if suffixes.iter().any(|suffix| {
                    !folder.join(format!("{}{suffix}", rec.name)).symlink_metadata()
                        .is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
                }) {
                    return Err(EngineError::new(
                        ErrorCode::AllFilesAccessOff,
                        "Maglev needs access to your files to delete this one. Allow it, then try again.",
                    ));
                }
            }
        }
        let mut news = inner.news.clone();
        news.remove(id);
        let records = inner.records.values().filter(|row| row.id != id).map(persisted).collect();
        let staged = self.stage_snapshot(records, &news).map_err(|_| {
            EngineError::new(ErrorCode::StorageUnavailable, "Couldn't save the downloads list. Try again.")
        })?;
        if direct {
            files::delete_current_file(rec)?;
        }
        staged.commit().map_err(|_| {
            let message = if direct {
                "The file is gone, but the download is still listed. Check Transfers."
            } else {
                "Couldn't save the downloads list. Try again."
            };
            EngineError::new(ErrorCode::StorageUnavailable, message)
        })?;
        let (_, _, _, confirmed) = self.step_locked(inner, id, None, None, |_, _| {
            Some(Event::Remove { delete_files: delete_files && !direct })
        }).ok_or_else(EngineError::not_found)?;
        self.snapshot_committed(inner);
        Ok(confirmed)
    }

    pub fn remove(self: &Arc<Self>, id: &str, delete_files: bool) -> Result<(), EngineError> {
        if self.state_of(id).is_none() {
            return Err(EngineError::not_found());
        }
        self.dispatch(id, Event::Remove { delete_files });
        Ok(())
    }

    /// Cancel on a download's own notification: removes it with its unfinished file, and refuses one that has finished,
    /// whose file is the user's now. A notification can still offer Cancel a moment after the finish, so the check and
    /// the removal run under the one lock a finish also takes: nothing can finish between them.
    #[cfg(test)]
    pub fn cancel_unfinished(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        self.cancel_unfinished_as(id, None)
    }

    pub(crate) fn cancel_debrid_child(
        self: &Arc<Self>, job_id: &str, id: &str, instance: Option<&str>,
    ) -> Result<(), EngineError> {
        self.cancel_unfinished_as(id, Some((job_id, instance.unwrap_or_default())))
    }

    fn cancel_unfinished_as(self: &Arc<Self>, id: &str, expected: Option<(&str, &str)>) -> Result<(), EngineError> {
        let _save = manager::SAVE_LOCK.lock();
        let mut inner = self.inner.lock();
        let rec = inner.records.get(id).ok_or_else(EngineError::not_found)?;
        if let Some((job_id, token)) = expected {
            if rec.debrid_job_id.as_deref() != Some(job_id) {
                return Err(crate::transfer_instance::stale());
            }
            crate::transfer_instance::require(rec.transfer_instance.as_deref(), token)?;
        }
        if rec.state == State::Finished {
            return Err(EngineError::new(ErrorCode::InvalidState, "This download has finished"));
        }
        let confirmed = self.remove_locked(&mut inner, id, true, false)?;
        if !confirmed && expected.is_some() {
            return Err(EngineError::new(ErrorCode::Permission, "The transfer was removed, but some files couldn't be deleted."));
        }
        Ok(())
    }

    pub fn set_limits(&self, id: &str, json: &str) -> Result<(), EngineError> {
        #[derive(Deserialize, Default)]
        #[serde(default)]
        struct L {
            down_limit_bps: Option<u64>,
        }
        let l: L = serde_json::from_str(json)
            .map_err(|_| EngineError::new(ErrorCode::InvalidArgument, "Those limits aren't valid"))?;
        let v = l.down_limit_bps.unwrap_or(0);
        self.update(id, |rec, _| rec.down_limit_bps = v).ok_or_else(EngineError::not_found)?;
        self.save();
        Ok(())
    }

    /// Probes a link for the add sheet. Nothing is stored.
    pub async fn probe_url(&self, url: &str, options_json: &str) -> Result<ProbeResult, EngineError> {
        let opts = parse_options(options_json)?;
        let (clean, auth) = parse_http_url(url)?;
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        let (client, _) = self.scoped_client(clean.as_str(), opts.allow_lan).await?;
        let h = opts.headers.unwrap_or_default();
        let hdrs = LinkHeaders::from_options(&h);
        match probe_any(&client, clean.as_str(), auth.as_ref(), &hdrs).await {
            Ok((r, _)) => Ok(ProbeResult {
                content_type: r.content_type.clone(),
                name: {
                    let n = opts.name.as_deref().map(sanitize_filename).unwrap_or(r.name);
                    match convert_ext(opts.audio_format.as_deref()) { Some(ext) => with_extension(&n, ext), None => n }
                },
                size: r.info.size,
                resumable: r.info.resumable,
                splittable: r.ranges_ok && r.info.resumable && r.info.validator.as_deref().is_some_and(crate::http_dl::rules::strong_etag),
                url_display: display_url(&r.final_url),
            }),
            Err(f) => Err(probe_error(f)),
        }
    }

    /// Gives a download a new link. A `NeedsLink` download takes a link to the same file and goes back in the queue;
    /// another file is `FILE_CHANGED`, as it always was. A paused plain-file download takes a link to the same file
    /// (`paused_link_fit`) and stays paused (the app resumes it when it was the one that paused it). Another file, a
    /// server that can't continue, or a record that never knew its size and ETag changes nothing and answers
    /// `FILE_CHANGED`; the app then offers "Start over with this link", which is `options.restart`. A link read from
    /// another video than the one a `NeedsLink` download holds bytes of (`another_video`) is `FILE_CHANGED` too, and
    /// changes nothing. Only a paused download starts over through a pasted link (`options.restart`): a `NeedsLink` one
    /// refuses it with `INVALID_STATE`. Pasting the same link again starts a `NeedsLink` download over when that link
    /// sent the file whole with nothing to prove it (`unproven_whole`).
    pub async fn refresh_url(self: &Arc<Self>, id: &str, url: &str, options_json: &str) -> Result<(), EngineError> {
        self.refresh_url_if(id, url, options_json, &|| true).await
    }

    /// An automatic renewal can outlive its account. Check inside the step that would bind the
    /// link or turn NeedsLink into FileChanged. The predicate must not take the job lock.
    pub(crate) async fn refresh_url_if(
        self: &Arc<Self>, id: &str, url: &str, options_json: &str, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<(), EngineError> {
        let opts = parse_options(options_json)?;
        if opts.session {
            return self.refresh_session(id, opts, current).await;
        }
        self.refresh_with(id, url, opts, current).await
    }

    pub(super) async fn refresh_with(
        self: &Arc<Self>, id: &str, url: &str, opts: DownloadOptions, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<(), EngineError> {
        let (clean, auth) = parse_http_url(url)?;
        let decision = opts.duplicate_ticket.as_ref().map(|_| self.decision_folder(&opts));
        let valid = |inner: &Inner| decision.as_ref().is_none_or(|dir| {
            self.current_decision(inner, id, clean.as_str(), dir, &opts)
        });
        if decision.is_some() && !valid(&self.inner.lock()) {
            return Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
        }
        let (state, size, validator, is_stream, old_url, old_lan, old_pinned, other_video, unproven, epoch) = self
            .update(id, |r, live| {
                let other = r.held > 0 && another_video(r, &opts);
                (
                    r.state,
                    r.size,
                    r.validator.clone(),
                    r.stream.is_some(),
                    r.url.clone(),
                    r.allow_lan,
                    r.lan_pinned.clone(),
                    other,
                    r.unproven_whole,
                    live.side_epoch,
                )
            })
            .ok_or_else(EngineError::not_found)?;
        if opts.confirmed_stream.is_some() && (!is_stream || opts.session || opts.kept_link || opts.parts.is_some() || opts.stream.is_some()) {
            return Err(EngineError::new(ErrorCode::InvalidState, "This choice needs the original video stream"));
        }
        let paused = matches!(state, State::Paused(_));
        if state != State::NeedsLink && !paused && decision.is_none() {
            let msg = if matches!(state, State::Downloading | State::Queued | State::Resolving) {
                "Pause the download first, then give it a new link"
            } else {
                "This download doesn't need a new link"
            };
            return Err(EngineError::new(ErrorCode::InvalidState, msg));
        }
        if opts.restart && !paused {
            return Err(EngineError::new(ErrorCode::InvalidState, "Only a paused download can start over with a new link"));
        }
        // A kept link given back late (the Keystore failed for a moment at the start): only to the wait it was kept for,
        // and only for the saved path, so a link left from an older link of this download never points it elsewhere.
        if opts.kept_link
            && !self.update(id, |r, _| lost_kept_link(r) && safe_url(clean.as_str()) == r.url).unwrap_or(false)
        {
            return Err(EngineError::new(ErrorCode::InvalidState, "This download doesn't wait for that link"));
        }
        // The step that takes the link needs the card, and until then the link is given back again and again. So the card is
        // looked at before the link is sent: one that is good for a few requests only would be used up without it.
        if opts.kept_link {
            let folder = self.update(id, |r, _| (!r.name.is_empty()).then(|| r.folder.clone())).flatten();
            if let Some(why) = folder.and_then(|folder| folder_closed(Path::new(&folder))) {
                return Err(storage_error(&why));
            }
        }
        if opts.restart && is_stream {
            // A stream's segments are proven one by one, so it never starts over; it takes a fresh link, as `retry`.
            return Err(EngineError::new(ErrorCode::InvalidState, "A video stream takes a new link; it doesn't start over"));
        }
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        if is_stream {
            // A background renewal or a stale add must never take over a user's pause.
            if paused && (state != State::Paused(PauseReason::User) || !opts.paused || opts.start
                || opts.confirmed_stream.is_none() || opts.duplicate_ticket.is_some()) {
                return Err(EngineError::new(ErrorCode::InvalidState, "Choose the same stream and keep it paused to update its link"));
            }
            return self.refresh_stream_url(id, clean, auth, opts, current, (state, &old_url, epoch)).await;
        }
        if opts.start {
            self.started_by_hand(id);
        }
        if state == State::NeedsLink && other_video && !opts.restart {
            // `link_matches` takes any link for a record that never knew its size or ETag, so a link read from another
            // video is refused here, as a stream refuses it: nothing changes, the bytes and the page included, and the
            // download still waits for a link to its own video.
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        // A device on the user's network they allowed once stays allowed for a new link to the same host (or one of
        // its pinned addresses), with the addresses it was pinned to; the app never sends the permission again.
        let new_host = host_of(clean.as_str());
        let same_host = old_lan && new_host == host_of(&old_url);
        let carry = old_lan && (same_host || old_pinned.contains(&new_host));
        let allow_lan = opts.allow_lan || carry;
        let (client, pinned) = if same_host && !old_pinned.is_empty() {
            (self.client_for(clean.as_str(), true, &old_pinned)?, old_pinned)
        } else {
            self.scoped_client(clean.as_str(), allow_lan).await?
        };
        let h = opts.headers.clone().unwrap_or_default();
        let probed = probe_any(&client, clean.as_str(), auth.as_ref(), &LinkHeaders::from_options(&h)).await;
        let (reply, found) = match probed {
            Ok(found) => found,
            Err(f) => {
                // Only a link you gave: one that Kotlin gives back by itself settles nothing about the sign-in.
                if matches!(f, ProbeFail::Auth(401)) && !opts.session && !opts.kept_link {
                    match self.now_a_sign_in(id, clean.as_str(), h.asked_password.get(), opts.private_tab, auth.is_some()) {
                        GivenLink::Taken => return Ok(()),
                        GivenLink::AddAgain => return Err(EngineError::new(ErrorCode::AddAgain, ADD_AGAIN_MSG)),
                        GivenLink::Refused => {}
                    }
                }
                return Err(session::answer_error(f, opts.session));
            }
        };
        // The overlap slices of a share link go to the file's address it was just read to, never to its page.
        let (slice_url, slice_hdrs) = match &found {
            Some(d) => (d.url.clone(), LinkHeaders::from_options(&h).for_direct(d)),
            None => (clean.to_string(), LinkHeaders::from_options(&h)),
        };
        let bind = NewLinkBind { clean: &clean, final_url: &reply.final_url, target: reply.target, auth, opts: &opts, allow_lan, pinned };

        // A pause just before this may still be saving where it stopped. Everything below goes by that record.
        let (me, of) = (self.clone(), id.to_string());
        let _ = tokio::task::spawn_blocking(move || me.save_stop(&of)).await;

        if opts.restart {
            return self.start_over(id, &bind, &reply);
        }
        if state == State::NeedsLink && decision.is_none() {
            // As it always was: the old comparison, the record's facts untouched. After a link that may lead to another file,
            // the bytes on disk have to agree too when nothing else can tell.
            let slice_auth = if found.is_some() { None } else { bind.auth.as_ref() };
            let bytes = self.bytes_prove(id, &client, &slice_url, slice_auth, &slice_hdrs, &reply.info).await;
            let bytes = bytes.map_err(|f| session::answer_error(f, opts.session))?;
            match &bytes {
                Compared::Unreadable(why) => return Err(storage_error(why)),
                Compared::Unknown => return Err(EngineError::new(ErrorCode::AddAgain, ADD_AGAIN_MSG)),
                Compared::Same | Compared::Differs => {}
            }
            let same = matches!(bytes, Compared::Same) && link_matches(size, validator.as_deref(), &reply.info);
            if opts.session && !same {
                // You gave it no other link: the download's own answered with something else, perhaps a page of a sign-in
                // that isn't done. It goes on waiting with its bytes.
                return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
            }
            if same && unproven && clean.as_str() == old_url {
                // The same link that sent the file whole with nothing to prove it: resuming would only meet the same
                // answer and wait again, so it starts over from 0 on it. A link that sent a real page keeps the bytes.
                // Checked again under the lock that deletes the bytes: the wait must still hold this same link, unproven.
                // A download you paused before the restart (`resume_paused`) starts over paused by you, unless this is
                // the link added again as a plain Download (`start`). Added again with Add to queue (`paused`), it
                // starts over paused by you whether or not it was marked.
                return self.start_over_with(id, Some((&bind, &reply)), Some((clean.as_str(), !opts.start, current)));
            }
            // The link and the step under one lock, and only while it still waits: a Start over or a Remove that came
            // while the link was probed has moved it on, and this link must not re-point what runs now.
            // The same link added again with Add to queue (`paused`) takes the link and stays paused: the hold goes on
            // with the link and comes off with the pause (`hold_after_link`), both under `start_lock`, which the queue
            // takes to start a download, so nothing starts it in between, and a list saved in between restores it paused.
            let _start = self.start_lock.lock();
            let mut waited = false;
            let mut held = false;
            let mut refused = None;
            self.dispatch_if(id, None, None, |rec, live| {
                if rec.state != State::NeedsLink || !current() {
                    return None;
                }
                // A session goes with the link it was asked for. One you gave meanwhile stays.
                if opts.session && rec.url != clean.as_str() {
                    return None;
                }
                // A kept link given back is checked again in the step that takes it: the wait it was kept for and the
                // saved path, so a link pasted while it was probed is never overwritten by the stored one.
                if opts.kept_link && !(lost_kept_link(rec) && safe_url(clean.as_str()) == rec.url) {
                    return None;
                }
                if !same && rec.link_unproven {
                    waited = true;
                    return None;
                }
                if same {
                    // An older row with no file facts cannot continue its
                    // partial on a new link. Retire it before the fresh GET.
                    if rec.held > 0 && rec.size.is_none() && rec.validator.is_none() {
                        if let Err(ev) = Self::reset_partial(rec) { refused = Some(ev); return None; }
                        live.stopped = None;
                    }
                    if let Err(ev) = Self::follow_link(rec, live, &bind.record_link(rec)) { refused = Some(ev); return None; }
                    bind.apply(rec, live);
                    // The hold is set in the same locked step that gives the link and saves it, so a list saved before
                    // the pause below restores the download paused. Add to queue keeps it. A download you paused before
                    // the restart that lost its link (`resume_paused`) takes it too, unless this is the link added again
                    // as a plain Download (`start`), which is you starting it. A plain Download takes a leftover one away.
                    // The mark itself goes in this step whatever the answer (`dispatch.rs`, leaving `needs_link`).
                    rec.start_paused = opts.paused || (rec.resume_paused && !opts.start);
                    held = rec.start_paused;
                }
                waited = true;
                Some(Event::NewLink { matches: same })
            });
            if let Some(ev) = refused { return Err(storage_error(&ev)); }
            if !waited {
                return Err(if self.state_of(id).is_none() {
                    EngineError::not_found()
                } else {
                    EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG)
                });
            }
            if same {
                self.hold_after_link(id, held);
                drop(_start);
                self.pump();
                return Ok(());
            }
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }

        // Same size but no ETag or date to vouch for it (another host's mirror rarely repeats them): the paused
        // download has stopped writing, so slices of the new link are compared with the bytes on disk, off the lock.
        let plan = self.update(id, |rec, live| {
            if decision.is_some() {
                OverlapPlan::for_link(rec, live, &reply.info, true)
            } else {
                OverlapPlan::take(rec, live, &reply.info)
            }
        }).flatten();
        let overlap = match &plan {
            Some(p) => Some(overlap_matches(&client, &slice_url, if found.is_some() { None } else { bind.auth.as_ref() }, &slice_hdrs, p).await),
            None => None,
        };
        // The new record claims the bytes the plan held, so they go on storage first, off the lock.
        let synced = match plan.as_ref().filter(|_| overlap == Some(true)) {
            Some(p) => {
                let (me, of, part) = (self.clone(), id.to_string(), p.part.clone());
                matches!(tokio::task::spawn_blocking(move || me.sync_part(&of, &part)).await, Ok(true))
            }
            None => false,
        };
        // The checks took a while. Under one lock: still paused (it may have been resumed), still the same file and
        // bytes as the record holds now, then the link and the transition together.
        let mut refusal: Option<EngineError> = None;
        let stepped = self.dispatch_guarded(id, None, None, valid, |rec, live| {
            if !current() || (decision.is_none() && !matches!(rec.state, State::Paused(_))) || plan.as_ref().is_some_and(|p| !p.still_holds(rec)) {
                refusal = Some(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
                return None;
            }
            let _turn = if decision.is_some() {
                let Ok(turn) = live.turn.clone().try_lock_owned() else {
                    refusal = Some(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG));
                    return None;
                };
                Some(turn)
            } else {
                None
            };
            // Even without a validator or any saved bytes, contradictory sizes
            // rule out the proposed duplicate. Leave ordinary manual relinks alone.
            let different_size = rec.size.zip(reply.info.size).is_some_and(|(old, new)| old != new);
            if decision.is_some() && (different_size || (rec.held > 0 && overlap != Some(true))) {
                refusal = Some(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
                return None;
            }
            if let Err(msg) = paused_link_fit(rec.size, rec.validator.as_deref(), rec.held, &reply.info, overlap) {
                refusal = Some(EngineError::new(ErrorCode::FileChanged, msg));
                return None;
            }
            if let Some(p) = plan.as_ref().filter(|_| overlap == Some(true)) {
                // A resume trusts the record on disk only when its validator is the link's own (or both have none), so
                // the bytes the overlap vouched for are recorded under the new validator, split layout and all.
                let folder = PathBuf::from(&rec.folder);
                let whose = publication::whose(rec, &part_path(&folder, &rec.name));
                let proven = matches!(&whose, Whose::Own(part) if part.older);
                match whose {
                    Whose::CannotTell(ev) => { refusal = Some(storage_error(&ev)); return None; }
                    // A card can have given it another number meanwhile.
                    Whose::Own(part) if rec.part_identity.is_some_and(|id| id != part.id) => {
                        rec.part_identity = Some(part.id);
                        rec.part_created = false;
                        rec.part_migrated = true;
                    }
                    _ => {}
                }
                let path = sidecar_path(&folder, &rec.name);
                // When the sync failed, the record on disk is taken over instead: it claims fewer of those same bytes,
                // all on storage. Left with the old validator, it would send the next resume back to 0.
                let segments = if synced {
                    Some(p.segments.clone())
                } else {
                    Sidecar::load(&path).filter(|old| old.validator == p.validator && old.total == p.size).map(|old| old.segments)
                };
                let Some(segments) = segments else {
                    refusal = Some(EngineError::new(ErrorCode::InvalidState, "Couldn't save the new link"));
                    return None;
                };
                let mut sc = Sidecar::new(&reply.final_url, &rec.name, reply.info.size, reply.info.validator.clone()).with_origin(sidecar_origin(rec));
                sc.segments = segments;
                if rec.keep_started { sc.origin = Self::keep_stamp(rec, &sc.segments); }
                let saved = if !publication::describe(rec, &mut sc) {
                    // Another file is there now: it stays as it is, and Resume takes a free name.
                    true
                } else if decision.is_some() {
                    // The flush can stall. Recheck ownership immediately before the rename.
                    sc.stage(&path).is_ok_and(|staged| Self::sidecar_matches(rec) && staged.commit().is_ok())
                } else {
                    sc.save(&path).is_ok()
                };
                if !saved {
                    refusal = Some(EngineError::new(ErrorCode::InvalidState, "Couldn't save the new link"));
                    return None;
                }
                if !proven { publication::forget_older(rec); }
                live.stopped = None;
            } else if let Err(ev) = Self::follow_link(rec, live, &bind.record_link(rec)) {
                refusal = Some(storage_error(&ev));
                return None;
            }
            bind.apply(rec, live);
            // The file's facts as this link states them: the same size and ETag, and its own resume support.
            rec.size = reply.info.size;
            rec.date_strong &= rec.validator == reply.info.validator;
            rec.validator = reply.info.validator.clone();
            // Equal bytes vouch for a link with no ETag or date: it resumes with a plain Range (no validator).
            rec.resumable = reply.info.resumable || (overlap == Some(true) && link_can_continue(&reply.info));
            rec.parts_ok = reply.ranges_ok;
            if decision.is_some() {
                // A verified refresh also binds a legacy staged record to the checked tree.
                if opts.duplicate_staged {
                    rec.delivery_tree = opts.duplicate_tree.clone();
                }
                rec.start_paused = false;
                rec.error = None;
                rec.unproven_whole = false;
                Some(Event::VerifiedLink)
            } else {
                Some(Event::NewLink { matches: true })
            }
        });
        match (stepped, refusal) {
            (_, Some(e)) => Err(e),
            (Some(_), None) => Ok(()),
            (None, None) if decision.is_some() => Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG)),
            (None, None) => Err(EngineError::not_found()),
        }
    }

    /// "Start over with this link": the bytes so far belong to the old file, so they go with its name, size and ETag
    /// (a name the user typed stays). The link is bound and the download probes it, or stays paused for a rule that
    /// holds it; a transfer that later finds no name probes before it writes. All of it, the transition included,
    /// happens under one lock and only while the download is still paused (or still waiting for a link with bytes
    /// held), so no transfer is writing and a Resume can't slip in between.
    pub(super) fn start_over(self: &Arc<Self>, id: &str, bind: &NewLinkBind<'_>, reply: &ProbeReply) -> Result<(), EngineError> {
        self.start_over_with(id, Some((bind, reply)), None)
    }

    /// Start over, with a new link and what its probe found, or on the link the download has (`None`: Start over on
    /// a download waiting for a new link, whose bytes no link can prove). A new link is taken while paused, or, with
    /// `same_link` set, by a wait for a link that holds bytes and still has that very link marked `unproven_whole`
    /// (all checked under the deleting lock; a wait that moved on meanwhile is `INVALID_STATE`). The probe that
    /// follows reads the file's facts again. With `same_link`'s flag set, a wait you had paused before the restart
    /// (`resume_paused`) starts over paused by you instead, in the same step, so the page read never starts it. The
    /// same link added again with Add to queue (the link's `paused`) always starts over paused by you: never a start.
    fn start_over_with(
        self: &Arc<Self>,
        id: &str,
        link: Option<(&NewLinkBind<'_>, &ProbeReply)>,
        same_link: Option<(&str, bool, &(dyn Fn() -> bool + Sync))>,
    ) -> Result<(), EngineError> {
        // Start over can go directly to a probe. Reserve its confirmed destination before the probe can
        // start writing, using zero retained bytes and the size of the replacement, if we know it.
        let _admission = self.admission();
        let writers = self.writer_rows(Some(id));
        let torrents = self.torrent_rows();
        // A user pause is lifted by Start over; a rule that holds the download still holds it.
        let tag = top_block(&self.blocked_for(id)).cloned();
        let ev = match tag.as_deref() {
            Some(t) => Event::UserStartOverBlocked(reason_for_tag(t)),
            None => Event::UserStartOver,
        };
        let mut moved_on = false;
        let mut refused = None;
        let in_place = link.is_none();
        let queued = link.is_some_and(|(bind, _)| bind.opts.paused);
        let stepped = self.dispatch_if(id, tag.as_deref(), None, |rec, live| {
            // With a new link (already probed): paused, or the same-link case of a wait with bytes held that is still
            // unproven on that link. On the link it has: only what `starts_over_in_place` allows. Checked here, since
            // the bytes go in this same step.
            let may = if in_place {
                starts_over_in_place(rec)
            } else if let Some((u, _, current)) = same_link {
                current() && rec.state == State::NeedsLink && rec.held > 0 && rec.unproven_whole && rec.url == u
            } else {
                matches!(rec.state, State::Paused(_))
            };
            if !may {
                return None;
            }
            let keep_paused = same_link.is_some_and(|(_, keep, _)| (keep && rec.resume_paused) || queued);
            let event = if keep_paused {
                Event::UserStartOverBlocked(PauseReason::User)
            } else if tag.is_none() && rec.delivery_tree.is_some() {
                let target = self.download_target(rec.delivery_tree.as_deref());
                let folder = Path::new(&rec.folder);
                let others = self.bound_debt(folder, writers.iter().chain(torrents.iter()), target.as_ref());
                let size = link.and_then(|(_, reply)| reply.info.size);
                if self.resume_bound(folder, size, 0, others, false, target.as_ref()).held {
                    Event::UserStartOverBlocked(PauseReason::Storage)
                } else {
                    ev
                }
            } else {
                ev
            };
            if let Err(ev) = Self::reset_partial(rec) { refused = Some(ev); return None; }
            live.stopped = None;
            rec.timing.reset();
            live.acct = Some(0);
            rec.split_off = false;
            rec.boost_off = false;
            rec.notice = None;
            rec.name = String::new();
            rec.page_on_resume = false;
            rec.unproven_whole = false;
            rec.error = None;
            match link {
                Some((bind, reply)) => {
                    bind.apply(rec, live);
                    rec.size = reply.info.size;
                    rec.validator = reply.info.validator.clone();
                    rec.date_strong = reply.date_strong;
                    rec.resumable = reply.info.resumable;
                    rec.parts_ok = reply.ranges_ok;
                }
                None => {
                    // The old file's facts go with its bytes; the probe reads the link's own.
                    rec.size = None;
                    rec.validator = None;
                    rec.resumable = false;
                }
            }
            moved_on = true;
            Some(event)
        });
        if let Some(ev) = refused { return Err(storage_error(&ev)); }
        match stepped {
            Some(_) if moved_on => Ok(()),
            Some(_) | None if self.state_of(id).is_none() => Err(EngineError::not_found()),
            _ => Err(EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG)),
        }
    }

    /// A download that took its new link while it holds `start_paused`, set in the step that gave the link: the link
    /// added again with Add to queue, or a download you had paused before the restart that lost its link
    /// (`resume_paused`). The hold ends and the pause by you begins in one lock, as at the end of a first check. The
    /// caller holds `start_lock` from the step that gave the link, so the queue can't start it in between.
    /// `held` is false for a plain Download of the same link: it already took the hold away with the link, in the same
    /// step, and starts, so a row that waited for its link never ends up paused with no Not started mark.
    pub(super) fn hold_after_link(self: &Arc<Self>, id: &str, held: bool) {
        if !held {
            return;
        }
        self.dispatch_if(id, None, None, |r, _| {
            if !(r.start_paused && r.state == State::Queued) {
                return None;
            }
            r.start_paused = false;
            Some(Event::UserPause)
        });
    }

    /// The engine's network word: metered or not. Only splits bytes; never pauses anything.
    pub fn set_metered(&self, metered: bool) {
        self.metered.store(metered, Ordering::Relaxed);
    }

    /// The default network changed from one live network to another. A socket opened on the
    /// old network is dead, but nothing tells the transfer until a read timeout. Every working or probing download
    /// (streams included) gets its task aborted and started again at once: the transfer saves the written position, as a
    /// pause does, and resumes from it (sidecar, Range) on the new network. The save runs with the list unlocked, and the
    /// transfer waits for it, as a resume does. No state change, no `paused_by`, no attempt counted.
    pub fn network_changed(self: &Arc<Self>) {
        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        // A governance pause can arrive just before the handoff. Retire old-address
        // delays for every row, but only restart tasks which are still active.
        for live in inner.live.values_mut() {
            live.split_deadline = None;
        }
        for (id, rec) in inner.records.iter() {
            let resolving = match rec.state {
                State::Downloading => false,
                State::Resolving => true,
                _ => continue,
            };
            let live = inner.live.entry(id.clone()).or_default();
            if !resolving {
                self.note_restart(rec, live, id);
            }
            self.start_task(live, id, resolving);
        }
    }

    /// The one-second timing pass, called from the engine's governance tick. `elapsed` is the wall time
    /// since the previous pass. Time counts for a download in `Downloading` or `Verifying` (the join), bytes only in
    /// `Downloading`; the list is written at most every `TIMING_SAVE_EVERY` while something is timed, so a kill
    /// loses no more than that.
    pub fn account(&self, elapsed: Duration, metered: bool) {
        self.metered.store(metered, Ordering::Relaxed);
        let mut any = false;
        {
            let mut guard = self.inner.lock();
            let inner = &mut *guard;
            for (id, rec) in inner.records.iter_mut() {
                let live = match inner.live.get_mut(id) {
                    Some(live) => live,
                    None => inner.live.entry(id.clone()).or_default(),
                };
                any |= account_one(rec, live, elapsed, metered);
            }
        }
        if any && self.last_save.lock().elapsed() >= TIMING_SAVE_EVERY {
            self.save();
        }
    }

    pub fn snapshots(&self) -> Vec<Value> {
        // Capture a consistent frame. URL parsing, sorting and JSON allocation
        // can then run without holding up progress reports or user actions.
        let mut recs = {
            let inner = self.inner.lock();
            inner.records.values().map(|r| {
                let live = inner.live.get(&r.id);
                let downloading = r.state == State::Downloading;
                let parts = live.and_then(|l| l.parts.as_ref());
                // A replacement can be waiting on the previous split before it opens a connection.
                let waiting = downloading && parts.is_none() && live.and_then(|l| l.split_deadline.as_ref())
                    .is_some_and(|(source, deadline)| deadline.pending() && *source == target_key(&r.url));
                let running = downloading && !waiting;
                let active = if running { parts.map_or(1, |p| p.active()) } else { 0 };
                let mobile = if running {
                    live.map_or(0, |l| parts.map_or(l.stream_mobile, |p| p.mobile_active()))
                } else { 0 };
                let stalled = waiting || (downloading && live.is_some_and(|l| l.stalled));
                let bps = if waiting { 0 } else { live.map_or(0, |l| l.bps) };
                (r.clone(), bps, stalled,
                    active, mobile, live.is_some_and(boost_session))
            }).collect::<Vec<_>>()
        };
        recs.sort_unstable_by(|a, b| a.0.added_at.cmp(&b.0.added_at).then_with(|| a.0.id.cmp(&b.0.id)));
        recs.into_iter()
            .map(|(record, bps, stalled, active, mobile, session)| {
                let r = &record;
                let eta: i64 = match (r.size, r.state) {
                    (Some(total), State::Downloading) if bps > 0 => (total.saturating_sub(r.held) / bps) as i64,
                    _ => -1,
                };
                let name = if !r.name.is_empty() {
                    r.name.clone()
                } else {
                    r.requested_name
                        .clone()
                        .or_else(|| super::content_disposition::filename_from_url(&r.url).map(|n| sanitize_filename(&n)))
                        .unwrap_or_else(|| "Download".to_string())
                };
                let url_display = if r.secret_link {
                    origin_only(&r.url).trim_end_matches('/').to_string()
                } else {
                    display_url(&r.url)
                };
                // This is evidence about an existing display value, never the stripped query itself.
                let backup_link_whole = !r.private_tab
                    && !r.secret_link
                    && !r.needs_login
                    && !r.link_cut
                    && !url_display.is_empty()
                    && url_display == r.url;
                let mut snapshot = json!({
                    "id": r.id,
                    "transferInstance": r.transfer_instance,
                    "url_display": url_display,
                    "backup_link_whole": backup_link_whole,
                    "name": name,
                    "state": state_name(r.state),
                    "paused_by": if matches!(r.state, State::Paused(_)) { r.paused_tag.clone() } else { None },
                    "allowed_anyway": r.allowed_anyway,
                    "page_url": r.page_url,
                    "backup_page_whole": backup_page_whole(r),
                    "from_read": r.from_read,
                    "origin": r.origin,
                    "added_queued": r.queued,
                    "sound": r.sound,
                    "stats": r.stats,
                    "size": r.size.or(r.seen_size),
                    "downloaded": r.held,
                    "down_bps": bps,
                    "stalled": stalled,
                    "eta": eta,
                    "segments_active": active,
                    "down_limit_bps": r.down_limit_bps,
                    "resumable": r.resumable || r.stream.is_some(),
                    "stream": r.stream.as_ref().map(|s| json!({
                        "kind": s.kind,
                        "can_verify_partial": r.clear_stream_media && r.held > 0 && s.has_master_choice(),
                        "segments_done": s.segments_done,
                        "segments_total": s.segments_total,
                    })),
                    "mux_needed": r.mux_needed && r.state == State::Verifying,
                    "remux_to_mp4": r.remux_to_mp4,
                    "extract_audio": r.extract_audio,
                    "audio_convert": r.audio_convert,
                    "mux_progress": if r.mux_needed && r.state == State::Verifying { r.mux_progress } else { None },
                    "folder": r.folder,
                    "existing": r.existing,
                    "kept_existing": r.kept_existing,
                    "debrid_job_id": r.debrid_job_id,
                    "debrid_batch_id": r.debrid_batch_id,
                    "private_tab": r.private_tab,
                    "secret_link": r.secret_link,
                    "unproven_whole": starts_over_in_place(r),
                    // The browser's session may be tried ("open"), or was tried three times ("over").
                    "session_wait": session::session_wait(r),
                    // You paused it before the restart that lost its link: the link it takes leaves it paused.
                    "keeps_pause": r.state == State::NeedsLink && r.resume_paused,
                    // A restart couldn't give back the whole link of a link whose only secret was its query.
                    "link_not_kept": lost_kept_link(r),
                    // You gave this link, and the sign-in has yet to show that it leads to the same file.
                    "link_unproven": r.link_unproven,
                    "file_key": r.file_key,
                    "debrid_subfolder": r.debrid_subfolder,
                    "delivery_tree": r.delivery_tree,
                    "sorted_into": r.sorted_into,
                    "sort_fallback": r.sort_fallback,
                    "added_at": r.added_at,
                    "error": r.error,
                    "notice": r.notice,
                    "active_secs": r.timing.active_secs(),
                    "finished_at": r.timing.finished_at,
                    "session_bytes": r.timing.session_bytes,
                    "bytes_wifi": r.timing.bytes_wifi,
                    "bytes_mobile": r.timing.bytes_mobile,
                    "boost_mobile_bytes": r.timing.boost_mobile_bytes,
                    "segments_mobile": mobile,
                    "boost_off": r.boost_off || session || boost_link(r),
                });
                if r.mux_needed && r.state == State::Verifying {
                    if let Some(language) = &r.mux_language {
                        snapshot["mux_language"] = json!(language);
                    }
                }
                snapshot
            })
            .collect()
    }

    /// Stops every task and saves every sidecar. Called from the engine's shutdown, never on the main thread: it waits
    /// for the card, for `SHUTDOWN_SYNC_WAIT` at most.
    pub fn shutdown(self: &Arc<Self>) {
        {
            // Under the lock every start takes, so one that is on its way is in the list below and is stopped too.
            let _start = self.start_lock.lock();
            self.inner.lock().closing = true;
        }
        let ids: Vec<String> = self.inner.lock().records.keys().cloned().collect();
        for id in &ids {
            self.update(id, |rec, live| {
                if let Some(t) = live.task.take() {
                    t.abort();
                }
                // The state stays `Downloading` on disk, and `Restore` turns it into `Queued` at the next start.
                // A periodic write the aborted task staged before this one is dropped, not put over it.
                if rec.state == State::Downloading {
                    live.sidecar_changed();
                    if live.stopped.is_none() {
                        live.stopped = stopped_at(rec, live);
                    }
                }
            });
        }
        self.save();
        self.land_stops(ids);
    }

    /// Saves the stops that are still open, those of a pause moments ago too: the runtime that would do it ends next.
    /// One the card is too slow for is dropped, and the older sidecar stays: the engine may start again in this process,
    /// and an old write must not land over the new engine's.
    fn land_stops(self: &Arc<Self>, ids: Vec<String>) {
        let open = |id: &String| self.update(id, |_, live| live.stopped.is_some()) == Some(true);
        let ids: Vec<String> = ids.into_iter().filter(open).collect();
        if ids.is_empty() {
            return;
        }
        let (tx, saved) = std::sync::mpsc::channel();
        let (me, all) = (self.clone(), ids.clone());
        std::thread::spawn(move || {
            all.iter().for_each(|id| me.save_stop(id));
            let _ = tx.send(());
        });
        if saved.recv_timeout(SHUTDOWN_SYNC_WAIT).is_err() {
            warn!("the storage is slow: a stopped download goes on from its last saved position");
            for id in &ids {
                self.update(id, |_, live| live.stopped = None);
            }
        }
    }
}

/// What a tap says while storage keeps a cut-off finish where it is.
pub(super) fn storage_error(ev: &Event) -> EngineError {
    let (code, e) = match ev {
        Event::StorageGone => (ErrorCode::StorageUnavailable, DlError::StorageUnavailable),
        Event::AccessOff => (ErrorCode::AllFilesAccessOff, DlError::AllFilesAccessOff),
        _ => (ErrorCode::Permission, DlError::Permission),
    };
    EngineError::new(code, error_message(e, None))
}

/// Start over on the link a download waiting for a new link already has (Retry, the app's Start over on Link expired).
/// Only when that link sent the file whole with nothing to prove it (`unproven_whole`): it answers, so the probe that
/// follows the dropped bytes can work. Never for a link the record may hold only in part or that may have run out: a
/// stream (its segments are proven one by one), a sign-in, cookie or secret query (`needs_login`: after a restart the
/// saved link has lost them; or the site asks for one now), a debrid link (`secret_link`) or a video-site read's link (`from_read`, signed for the
/// read). Those keep their bytes and wait for a new link. The snapshot's `unproven_whole` is this, so the app offers
/// Start over exactly when the engine takes it.
pub(super) fn starts_over_in_place(r: &DlRecord) -> bool {
    r.state == State::NeedsLink
        && r.held > 0
        && r.unproven_whole
        && !wants_sign_in(r)
        && r.stream.is_none()
        && !r.needs_login
        && !r.secret_link
        && !r.from_read
}
