//! The probe and one download's transfer task: request, body loop, stall rule and finish.

use super::*;

/// Photo CDNs can serve JPEG at a PNG address. Correct only a queue-generated image suffix.
pub(super) fn proposed_name(rec: &DlRecord, fallback: &str, content_type: Option<&str>) -> String {
    let name = rec.requested_name.as_deref().unwrap_or(fallback);
    if let Some(c) = rec.audio_convert.as_ref() {
        return with_extension(name, convert_ext(Some(c.format.as_str())).unwrap_or("mp3"));
    }
    if rec.photo_suffix && rec.from_read && rec.page_url.is_some() && rec.requested_name.is_some()
        && rec.stream.is_none() && !rec.extract_audio
    {
        let suffix = name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).unwrap_or_default();
        match (suffix.as_str(), content_type.and_then(crate::http_dl::content_disposition::extension_for_content_type)) {
            ("png", Some("jpg")) => return with_extension(name, "jpg"),
            ("jpg" | "jpeg", Some("png")) => return with_extension(name, "png"),
            _ => {}
        }
    }
    name.to_owned()
}

/// The machine event for a share link read that failed while downloading (the network and busy cases retry).
fn share_read_event(d: &Downloads, id: &str, f: ProbeFail) -> Event {
    match f {
        ProbeFail::Share(p, _) => Event::ShareRefused(p.dl_error()),
        ProbeFail::LocalRedirect => Event::LocalRedirect,
        ProbeFail::LanAddress => Event::LanAddress,
        ProbeFail::Status(s, _) => {
            d.update(id, |r, _| r.status = Some(s));
            Event::HttpFatal
        }
        _ => Event::ShareRefused(DlError::ShareChanged),
    }
}

/// Reads of a share link that refused parts may ask for in one transfer (see `part_reads` in `transfer`).
pub(super) const MAX_PART_READS: u32 = 3;

/// What the transfer does after asking for a share link's file address.
enum DirectRead {
    Ready,
    /// The read failed for now and the backoff was waited: ask again.
    Again,
    /// The download is no longer downloading (its error was sent, or it was stopped).
    Stop,
}

/// A replacement can deliver real bytes without getting any further than a previous attempt.
#[derive(Default)]
struct BodyProgress {
    /// Furthest committed position before this response, across all reconnects of the transfer.
    peak: u64,
    /// The current address delivered body bytes, even if they repeated an earlier prefix.
    delivered: bool,
    /// The saved position remains valid until the replacement is admitted.
    restart_from: Option<u64>,
}

/// A rapid pause and resume can put the same record back in Downloading under a new task.
fn owns_task(rec: &DlRecord, live: &Live, owner: tokio::task::Id) -> bool {
    rec.state == State::Downloading && live.task.as_ref().is_some_and(|task| task.id() == owner)
}

impl Downloads {
    // ---- tasks --------------------------------------------------------------------------------------------------------

    /// Probe task for `Add` and `UserRetry`. Feeds the machine the probe events.
    pub(super) async fn run_probe(self: Arc<Self>, id: String) {
        let mut body = None;
        let outcome = self.do_probe(&id, &mut body).await;
        match outcome {
            Ok(()) => {
                // Playlist adds skip a finished file; any other file already there waits for an answer.
                if self.auto_keep_if_skipped(&id) {
                    return;
                }
                let held = self.is_held(&id);
                let _admission = self.admission();
                // The hold is read, acted on and cleared under one lock, so a resume can't land between the read and
                // the pause and be lost (`resume` takes the same lock).
                let _start = self.start_lock.lock();
                let start_paused = held || self.update(&id, |r, _| r.start_paused).unwrap_or(false);
                // The slot is checked and taken under one lock, so two starts can't both pass the cap.
                let (state, _) = {
                    let slot_free = self.has_free_slot(&self.inner.lock());
                    let gov_allows = self.gov_allows_for(&id);
                    let ev = if start_paused {
                        // It writes nothing yet, so room is checked when it is resumed. A storage pause here would end by
                        // itself once there is room, and start a download the user asked to keep waiting.
                        Event::ProbeOk { slot_free: false, gov_allows: true, space_ok: true }
                    } else {
                        let space_ok = !self.resume_admission(&id).held;
                        Event::ProbeOk { slot_free, gov_allows, space_ok }
                    };
                    self.admit_probe(&id, ev, body)
                };
                if start_paused && state == State::Queued {
                    // The hold ends and the pause by you begins in one lock: with a gap between, a check that ends
                    // while you pause, or Android closing Maglev, leaves it queued.
                    self.dispatch_if(&id, None, None, |r, _| {
                        r.start_paused = false;
                        Some(Event::UserPause)
                    });
                }
            }
            Err(ProbeFail::Auth(s)) | Err(ProbeFail::Refused(s)) => {
                self.update(&id, |r, _| r.status = Some(s));
                self.dispatch(&id, Event::ProbeAuth);
            }
            Err(ProbeFail::Status(s, _)) => {
                let is_stream = self
                    .update(&id, |r, _| {
                        r.status = Some(s);
                        r.stream.is_some()
                    })
                    .unwrap_or(false);
                // Stream links (including joined parts whose audio link lives in memory only) treat 404 and 410
                // as expired links (`LINK_EXPIRED`), matching `handle_status` in `transfer_stream`.
                let ev = if is_stream && matches!(s, 404 | 410) { Event::ProbeAuth } else { Event::ProbeStatus };
                self.dispatch(&id, ev);
            }
            Err(ProbeFail::Check(s)) => self.wait_for_you(&id, session::WaitFor::Check, Some(s)),
            Err(ProbeFail::Html) if self.page_waits(&id) => {}
            Err(ProbeFail::Html) | Err(ProbeFail::Playlist) => {
                self.dispatch(&id, Event::ProbeHtml { url_looks_like_file: true });
            }
            Err(ProbeFail::LocalRedirect) => {
                self.dispatch(&id, Event::LocalRedirect);
            }
            Err(ProbeFail::LanAddress) => {
                self.dispatch(&id, Event::LanAddress);
            }
            Err(ProbeFail::Enospc) => {
                self.dispatch(&id, Event::Enospc);
            }
            Err(ProbeFail::Stream(e)) => {
                self.dispatch(&id, Event::StreamRefused(stream_run::stream_dl_error(e)));
            }
            Err(ProbeFail::Share(p, _)) => {
                self.dispatch(&id, Event::ShareRefused(p.dl_error()));
            }
            Err(ProbeFail::Net) => {
                if self.is_offline() {
                    // No network: wait for it instead of failing.
                    self.dispatch_blocked(
                        &id,
                        Event::GovBlock(PauseReason::Offline),
                        Event::UserPause,
                        Some(OFFLINE_TAG),
                    );
                } else {
                    self.dispatch(&id, Event::NetErr);
                }
            }
        }
    }

    /// Probes the record's link and fills in name, size, validator and resume support.
    async fn do_probe(&self, id: &str, body: &mut ProbeBody) -> Result<(), ProbeFail> {
        if self.update(id, |r, _| r.stream.is_some()).unwrap_or(false) {
            return self.do_probe_stream(id).await;
        }
        let (url, auth, hdrs) = self
            .update(id, |r, l| (r.url.clone(), l.auth.clone(), LinkHeaders::from_live(l)))
            .ok_or(ProbeFail::Net)?;
        // An allowed host is pinned once, before its first request.
        if self.pin_lan_host(id).await.is_err() {
            return Err(ProbeFail::Net);
        }
        let client = self.client_for_id(id).map_err(|_| ProbeFail::Net)?;
        // A complete 200 rules out splitting, regardless of the requested part count.
        // A deferred first probe already owns a slot. Both paths still check storage
        // and discard the response if the transfer cannot start immediately.
        let fresh = self.update(id, |r, _| r.name.is_empty() && r.held == 0
            && !r.start_paused && !r.keep_pending && matches!(r.state, State::Resolving | State::Downloading)) == Some(true);
        // A share link is read again on every probe: an address found earlier may have run out.
        let (reply, found) = if fresh && chunk_span(&url).is_none() && !share_link::is_share_link(&url) {
            let (reply, whole) = probe_with_body(&client, &url, auth.as_ref(), &hdrs, true).await?;
            *body = whole;
            (reply, None)
        } else {
            probe_any(&client, &url, auth.as_ref(), &hdrs).await?
        };
        self.update(id, |_, l| l.direct = found);
        self.finalize_pending_sort(id, &reply.name, reply.content_type.as_deref(), false)?;
        // The name this download wants, and what the folder already holds under it.
        let wanted = self.update(id, |rec, _| {
            (rec.name.is_empty() && !rec.keep_pending)
                .then(|| proposed_name(rec, &reply.name, reply.content_type.as_deref()))
        }).flatten();
        let found = match wanted.as_deref() {
            Some(w) => self.inspect_link(id, &client, &reply, w, body).await,
            None => Inspect::Fresh,
        };
        if !matches!(found, Inspect::Fresh) {
            *body = None;
        }
        // Pick a free name once, on the first probe. A resumed download keeps the name its part file has. The names
        // of the other downloads are read under the same lock that stores this one, so two downloads of the same
        // name can't both take it.
        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        if let Some(r) = inner.records.get_mut(id) {
            let live = inner.live.entry(id.to_string()).or_default();
            if !Self::before_new_facts(r, live, &reply) {
                return Ok(());
            }
        }
        // Keep both never adopts a file that appeared during a network hold.
        let kept = if let Some(r) = inner.records.get(id).filter(|r| r.keep_pending) {
            let wanted = proposed_name(r, &reply.name, reply.content_type.as_deref());
            Some(self.keep_name(inner, Path::new(&r.folder), &wanted, Some(id)).ok_or(ProbeFail::Enospc)?)
        } else {
            None
        };
        let taken_by_others = wanted.as_ref()
            .and_then(|_| inner.records.get(id))
            .filter(|rec| kept.is_none() && rec.name.is_empty())
            .map(|rec| self.reserved_names(inner, Path::new(&rec.folder), Some(id)))
            .unwrap_or_default();
        if let Some(rec) = inner.records.get_mut(id) {
            let target = kept_target(rec, &reply.final_url, reply.target);
            rec.size = reply.info.size;
            rec.validator = reply.info.validator.clone();
            // A date that is old by now says nothing about bytes that were saved while it was new.
            rec.date_strong = reply.date_strong && (rec.held == 0 || rec.date_strong);
            rec.resumable = reply.info.resumable;
            rec.parts_ok = reply.ranges_ok;
            rec.final_url = Some(reply.final_url.clone());
            rec.validator_target = Some(target);
            if let Some(name) = kept {
                rec.name = name;
            // Reserve exactly the name inspected above. A resumed transfer keeps its existing part.
            } else if let Some(wanted) = wanted.filter(|_| rec.name.is_empty()) {
                let folder = PathBuf::from(&rec.folder);
                let taken = |n: &str| duplicates::name_taken(&folder, n, &taken_by_others, None);
                // A name another transfer of this list holds is never adopted.
                let found = if duplicates::reserved_name(&taken_by_others, &wanted) { Inspect::Fresh } else { found };
                Downloads::apply_inspect(rec, found, &wanted, taken)?;
                // A deferred probe already has a download slot and skips ProbeOk.
                if publication::pending_adoption(rec) {
                    let held = rec.held;
                    inner.live.entry(id.to_string()).or_default().acct = Some(held);
                }
            }
        }
        Ok(())
    }

    /// A probe may be followed by a long pause. Check again before either writer reads or rewrites metadata.
    pub(super) fn start_kept_copy(&self, id: &str) -> bool {
        {
            let inner = self.inner.lock();
            let Some(r) = inner.records.get(id) else { return false };
            if !r.keep_pending { return true; }
        }
        // As with replacement, serialize publication with other list saves. Until the
        // new name is durable, a restart must still see an unowned reservation.
        let _save = manager::SAVE_LOCK.lock();
        let mut inner = self.inner.lock();
        let Some(r) = inner.records.get(id) else { return false };
        if !r.keep_pending || r.state != State::Downloading || r.name.is_empty() { return false; }
        let dir = Path::new(&r.folder);
        let Some(name) = self.keep_name(&inner, dir, &r.name, Some(id)) else { return false };
        let next = inner.records.values().map(|row| {
            let mut saved = persisted(row);
            if row.id == id {
                saved.name = name.clone();
                saved.keep_pending = false;
                saved.keep_started = true;
            }
            saved
        }).collect();
        if !self.write_snapshot(next, &inner.news) { return false; }
        if self.keep_name(&inner, dir, &name, Some(id)).as_deref() != Some(name.as_str()) {
            self.write_snapshot(inner.records.values().map(persisted).collect(), &inner.news);
            return false;
        }
        let r = inner.records.get_mut(id).unwrap();
        r.name = name;
        r.keep_pending = false;
        r.keep_started = true;
        true
    }

    /// The transfer task of one download: prepare the part file, then request, judge, write, retry.
    #[cfg(test)]
    pub(super) async fn transfer(self: Arc<Self>, id: String) {
        self.transfer_with_body(id, None).await;
    }

    pub(super) async fn transfer_with_body(self: Arc<Self>, id: String, mut body: ProbeBody) {
        if self.update(&id, |r, _| r.stream.is_some()).unwrap_or(false) {
            tokio::task::block_in_place(|| self.trust_syncs(&id));
            return self.transfer_stream(id).await;
        }
        // A download restored before its probe ran has no name yet.
        let probed = self.update(&id, |r, _| !r.name.is_empty()).unwrap_or(false);
        if !probed {
            // A network error waits out its backoff and probes again: going on would write a part file with no name,
            // size or validator.
            loop {
                match self.do_probe(&id, &mut body).await {
                    Ok(()) => break,
                    Err(ProbeFail::Auth(s)) | Err(ProbeFail::Refused(s)) => {
                        self.update(&id, |r, _| r.status = Some(s));
                        self.dispatch(&id, Event::Auth);
                        return;
                    }
                    Err(ProbeFail::Status(s, _)) => {
                        self.update(&id, |r, _| r.status = Some(s));
                        self.dispatch(&id, Event::HttpFatal);
                        return;
                    }
                    Err(ProbeFail::Check(s)) => {
                        self.wait_for_you(&id, session::WaitFor::Check, Some(s));
                        return;
                    }
                    Err(ProbeFail::Html) if self.page_waits(&id) => return,
                    Err(ProbeFail::Html) | Err(ProbeFail::Playlist) => {
                        self.dispatch(&id, Event::NotAFile);
                        return;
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
                    Err(ProbeFail::Stream(_)) => return,
                    Err(ProbeFail::Share(p, _)) => {
                        self.dispatch(&id, Event::ShareRefused(p.dl_error()));
                        return;
                    }
                    Err(ProbeFail::Net) => {
                        if !self.transient(&id, None).await {
                            return;
                        }
                    }
                }
            }
            if self.hold_if_existing(&id) {
                return;
            }
            // A restored or deferred download may already own a slot when its probe learns the size.
            let _admission = self.admission();
            if self.resume_admission(&id).held {
                self.dispatch_if(&id, None, None, |r, _| (r.state == State::Downloading).then_some(Event::Enospc));
                return;
            }
        }
        // An allowed host is pinned before the first request (a restored download may not be yet).
        while self.pin_lan_host(&id).await.is_err() {
            if !self.transient(&id, None).await {
                return;
            }
        }
        let client = match self.client_for_id(&id) {
            Ok(c) => c,
            Err(_) => {
                self.dispatch(&id, Event::Transient { attempts: MAX_ATTEMPTS });
                return;
            }
        };
        // A share link needs its file address before any request for bytes, on one connection or several: a failed
        // read is retried or ends on its error, and no part ever asks the share link's page for bytes. A file address
        // that is refused is read again; once bytes have moved on the new address, a later refusal reads it again too
        // (a long download outlives several signatures). A refusal straight after a read is judged as on any link.
        let Some((url, mut credited)) = self.update(&id, |r, _| {
            (r.url.clone(), publication::pending_adoption(r).then_some(r.held))
        }) else { return };
        let share = share_link::is_share_link(&url);
        // The share link was just read again and no byte has moved since.
        let mut read_again = false;
        // Reads of the share link that a refused part asked for in this transfer. A host that refuses one part for
        // good while the others move bytes would otherwise read the link again after every run; past the cap a
        // refused part is judged as on any link, so the download goes on over fewer connections.
        let mut part_reads = 0u32;
        loop {
            if share {
                match self.direct_or_wait(&id, &client).await {
                    DirectRead::Ready => {}
                    DirectRead::Again => continue,
                    DirectRead::Stop => return,
                }
            }
            // The count is back at what the resume record claims, and the rest is fetched again. Only then do syncs count
            // again: before it, a pause and a new link would record bytes that a failed sync has lost.
            match tokio::task::block_in_place(|| self.claim_part(&id).inspect(|_| self.trust_syncs(&id))) {
                Ok(false) => {}
                Ok(true) => return self.finish_whole(&id, &client).await,
                Err(ev) => { self.dispatch(&id, ev); return; }
            }
            if !tokio::task::block_in_place(|| self.start_kept_copy(&id)) {
                self.dispatch(&id, Event::ValidatorChanged);
                return;
            }
            // A file can disappear while queued. Recheck the budget if claiming
            // the file lost the prefix that the initial admission counted.
            if let Some(prefix) = credited.take() {
                let owner = tokio::task::id();
                if self.update(&id, |r, _| r.held < prefix) == Some(true) {
                    let _admission = self.admission();
                    if self.resume_admission(&id).held {
                        self.dispatch_if(&id, None, None, |r, live| owns_task(r, live, owner).then_some(Event::Enospc));
                        return;
                    }
                }
                if !self.owns_transfer(&id, owner) { return; }
            }
            // Several connections when the file allows it (and the download has not fallen back). A fallback comes
            // back here with the sidecar already cut down to the contiguous prefix, so the single connection resumes
            // from it.
            let Parts::Split { segs, fresh } = tokio::task::block_in_place(|| self.choose_parts(&id)) else { break };
            if fresh {
                // A new plan has other ranges, and one of them can cover a range the server refused before a pause.
                self.wait_for_refused_ranges(&id).await;
            }
            let host = self.update(&id, |r, _| host_of(&r.url)).unwrap_or_default();
            let held_before = self.update(&id, |r, _| r.held).unwrap_or(0);
            let may_refresh = share && !read_again && part_reads < MAX_PART_READS;
            match self.run_parts(&id, &client, segs, fresh, &host, may_refresh).await {
                PartsEnd::Done | PartsEnd::Stop => return,
                PartsEnd::Fallback => break,
                // A part got a web page: the link now leads to a page. The split layout stays on disk, so a new link
                // goes on from every part's own offset. No status is kept, so the wait reads as an expired link.
                // One the browser found as a file waits for you, as over one connection.
                PartsEnd::Page => {
                    if !self.page_waits(&id) {
                        self.wait_after_page(&id, false);
                    }
                    return;
                }
                PartsEnd::Check(status) => {
                    self.wait_for_you(&id, session::WaitFor::Check, Some(status));
                    return;
                }
                PartsEnd::Expired => {
                    // The parts were refused at the file address: read the share link again and split on from the
                    // saved layout. A run that moved bytes first may do this again next time, and does not count
                    // against the cap: a long download outlives many addresses, only a run that got nowhere is a
                    // refusal for good.
                    let moved = self.update(&id, |r, _| r.held).unwrap_or(0) > held_before;
                    read_again = !moved;
                    if !moved {
                        part_reads += 1;
                    }
                    self.update(&id, |_, l| l.direct = None);
                    if self.state_of(&id) != Some(State::Downloading) {
                        return;
                    }
                }
            }
        }
        self.wait_for_refused_ranges(&id).await;
        let (file, mut held) = match tokio::task::block_in_place(|| self.prepare_part(&id)) {
            Ok(x) => x,
            Err(ev) => {
                self.dispatch(&id, ev);
                return;
            }
        };

        let (folder, typed_host) = self
            .update(&id, |r, _| (PathBuf::from(&r.folder), host_of(&r.url)))
            .unwrap_or_default();
        // One stall window for the whole transfer, across reconnects.
        let mut clock = StallClock::new(Instant::now());
        // The next chunk of a chunked transfer follows its own previous one in the same breath: no new look at the file.
        let mut skip_recheck = false;
        // An address of this link had no request left to compare its bytes. From then on every range begins with bytes that are on
        // disk, so the answer itself proves that it goes on with the same file.
        let mut overlaps = false;
        // The targets whose bytes were found equal in this run, or came first.
        let mut compared: Vec<[u8; 32]> = Vec::new();
        let mut peak = held;
        loop {
            if self.state_of(&id) != Some(State::Downloading) {
                return;
            }
            if share {
                match self.direct_or_wait(&id, &client).await {
                    DirectRead::Ready => {}
                    DirectRead::Again => continue,
                    DirectRead::Stop => return,
                }
            }
            // A record with no validator is continued on trust of equal bytes, so every resume asks the link first.
            let bare = self.update(&id, |r, _| r.resumable && r.validator.is_none() && r.size.is_some()).unwrap_or(false);
            // So is one without a strong ETag: servers compare a date in `If-Range` loosely, so its bytes are compared instead.
            let dated = self.update(&id, |r, _| dated_resume(r)).unwrap_or(false);
            if (bare || dated) && held > 0 && !skip_recheck {
                match self.recheck_bare(&id, &client, &[(0, held)]).await {
                    // A resume's look never reports a refusal (`recheck_bare`): the request that follows judges it.
                    Recheck::Same | Recheck::Refused(_) => {}
                    Recheck::Differs => {
                        // The part file stays as it is (KeepPart); nothing of this link is written after it.
                        self.dispatch(&id, Event::ValidatorChanged);
                        return;
                    }
                    Recheck::Page => {
                        if share && !read_again {
                            // A share link's file address answering a page has usually run out: read the share link again.
                            read_again = true;
                            self.update(&id, |_, l| l.direct = None);
                            continue;
                        }
                        // The link leads to a page now, as when a resume gets one: wait for a new link with the bytes.
                        if !self.page_waits(&id) {
                            self.wait_after_page(&id, false);
                        }
                        return;
                    }
                    Recheck::Unreachable => {
                        if !self.transient(&id, None).await {
                            return;
                        }
                        continue;
                    }
                }
            }
            skip_recheck = false;
            // Never the whole file: a range from 0 would be a start over.
            let lead = if overlaps { held.saturating_sub(1).min(OVERLAP_SLICE) } else { 0 };
            let asked_from = held - lead;
            let Some((builder, picker, ranged, total, validator, chunked)) = self.build_get(&id, &client, asked_from) else {
                return;
            };
            let received = match body.take() {
                Some(_) if !self.owns_transfer(&id, tokio::task::id()) => return,
                Some(whole) if held == 0 && !share && !ranged && !chunked && total == whole.original_length => Ok(whole.response),
                unused => {
                    drop(unused);
                    send_following(&client, builder, &picker).await
                }
            };
            let mut resp = match received {
                Ok(r) => r,
                Err(e) => {
                    if let Some(r) = refusal(&e, &typed_host) {
                        self.dispatch(&id, refusal_event(r));
                        return;
                    }
                    if !self.transient(&id, None).await {
                        return;
                    }
                    continue;
                }
            };
            let status = resp.status().as_u16();
            let mut headers = read_headers(resp.headers());
            let answered = Instant::now();
            session::mark_check(&mut resp, status, &mut headers).await;
            if headers.check && !share {
                self.wait_for_you(&id, session::WaitFor::Check, Some(status));
                return;
            }
            if chunked && status == 206 {
                // `Content-Length` is the length of this range, not of the file the probe measured.
                headers.content_length = None;
            }
            // A server that answers a chunk request with the whole file (200) is read like an unranged request.
            let judged_ranged = ranged && !(chunked && status == 200);
            // Resumed with a plain Range (no validator): the total in the 206 is the only proof of the same file.
            let bare_changed = bare && judged_ranged && held > 0 && status == 206 && !bare_resume_holds(&headers, total);
            // A share link's file address that answers 401, 403, 404, 410 or a web page has usually run out: read the
            // share link again before judging. This comes before `judge_get`, which would take a page sent as 200 to
            // a resume for the whole file again and empty the part file.
            if share && super::segments::direct_ran_out(status, &headers) {
                if !read_again {
                    read_again = true;
                    self.update(&id, |r, l| {
                        if matches!(status, 401 | 403) {
                            r.status = Some(status);
                        }
                        l.direct = None;
                    });
                    continue;
                }
                if held > 0 && (status == 200 || crate::http_dl::rules::is_page(headers.content_type.as_deref())) {
                    // A page again (sent as 200 or as 206), from an address read just now: the bytes held stay, and
                    // the download ends on a page Maglev can't read (Retry reads the share link again).
                    self.dispatch(&id, Event::ShareRefused(DlError::ShareChanged));
                    return;
                }
            }
            // A resume answered with anything but the file (a page, text, JSON, XML, or a 200 that doesn't prove it is
            // the same file and sends no other ETag or date) means the link now leads to a page: a sign in, an address that ran out, a
            // block, an API's error. Its bytes stay and the download waits for a new link (Change link, Find it on the
            // page). This comes before `judge_get`, which could take such a 200 for the whole file again and empty the
            // part file. No status is kept and `page_on_resume` is set, so the wait reads as an expired link even for
            // a link whose secret query would otherwise ask for a sign in.
            // A resume of a link with no ETag or date answered with that file sent whole again (see below).
            let mut sent_whole = false;
            if held > 0
                && crate::http_dl::rules::resume_met_a_page(status, &headers, asked_from, total, validator.as_deref())
            {
                if share && !read_again {
                    // A share link's file address answering like this has usually run out: read the share link again.
                    read_again = true;
                    self.update(&id, |_, l| l.direct = None);
                    continue;
                }
                // What looks like the file sent whole (file bytes as a 200) that can't prove it is the same file: the
                // same link will answer the same way, so pasting it again starts over instead of waiting again.
                let whole_unproven = status == 200 && !crate::http_dl::rules::not_a_file(headers.content_type.as_deref());
                // A link with no ETag or date can only be held to its total. Behind one address, some servers (CDN
                // nodes) answer the range and some ignore it: a 200 of file bytes, with no length or the saved one, is
                // then that file from byte 0 again, as every answer to such a link was before it could resume. It
                // starts over by itself ("The server sent the whole file") instead of waiting for a link that would
                // answer the same way. A 200 of another length is not this file and still waits.
                if whole_unproven && validator.is_none() && total.is_some() && headers.content_length.is_none_or(|l| Some(l) == total) {
                    sent_whole = true;
                } else {
                    if !crate::http_dl::rules::is_page(headers.content_type.as_deref()) || !self.page_waits(&id) {
                        self.wait_after_page(&id, whole_unproven);
                    }
                    return;
                }
            }
            // A range asked for without a strong ETag: a resume, or any of the short ranges of a YouTube file.
            let dated_range = judged_ranged && validator.as_deref().is_some_and(|v| !crate::http_dl::rules::strong_etag(v));
            let mut reply = if bare_changed {
                Reply::Event(Event::ValidatorChanged)
            } else if sent_whole {
                Reply::Event(Event::Got200OnResume)
            } else if dated_range && status == 206
                && validator.as_deref().is_some_and(|v| crate::http_dl::rules::dated_range_holds(&headers, total, v))
            {
                // The date and the size are the saved ones, and the bytes before this range were compared or just came.
                judge_get(status, &headers, held, total, None, true)
            } else if dated_range && matches!(status, 206 | 416) && Some(held) != total
                && !crate::http_dl::rules::is_page(headers.content_type.as_deref())
            {
                Reply::Event(Event::ValidatorChanged)
            } else {
                judge_get(status, &headers, asked_from, total, validator.as_deref(), judged_ranged)
            };
            // The same strong ETag and size, maybe from another target than the saved bytes came from. A target is compared once
            // in this run, and that happens at most once for each connection, so a link with many mirrors costs little.
            let target = resp.url().as_str().to_owned();
            if validator.as_deref().is_some_and(crate::http_dl::rules::strong_etag)
                && matches!(reply, Reply::Body { .. } | Reply::Event(Event::Got200OnResume))
            {
                let Some((key, known)) = self.update(&id, |r, live| (response_target(r, live, &target), response_matches(r, live, &target))) else {
                    return;
                };
                if held == 0 {
                    // Nothing is on disk to compare, so the file follows this target and no earlier one is vouched for.
                    compared.clear();
                } else if lead > 0 {
                    // The file sent whole replaces every saved byte with its own, so only a range has to fit on to them.
                    if matches!(reply, Reply::Body { offset, .. } if offset == asked_from) {
                        match self.lead_agrees(&id, &mut resp, asked_from, lead, &mut clock).await {
                            Ok(true) => {
                                if let Reply::Body { offset, .. } = &mut reply {
                                    *offset = held;
                                }
                            }
                            Ok(false) => {
                                self.dispatch(&id, Event::ValidatorChanged);
                                return;
                            }
                            Err(true) => continue,
                            Err(false) => return,
                        }
                    }
                } else if !known && !compared.contains(&key) {
                    match self.compare_target(&id, &client, &[(0, held)], &target).await {
                        Recheck::Same => {}
                        Recheck::Differs => {
                            self.dispatch(&id, Event::ValidatorChanged);
                            return;
                        }
                        why => {
                            // A fresh address may be good for one request only, so the next answer brings its proof along.
                            let again = std::mem::replace(&mut overlaps, true);
                            if share {
                                self.update(&id, |_, l| l.direct = None);
                            }
                            if (again || matches!(why, Recheck::Unreachable)) && !self.transient(&id, None).await {
                                return;
                            }
                            continue;
                        }
                    }
                }
                if !compared.contains(&key) {
                    compared.push(key);
                }
                self.update(&id, |r, _| r.validator_target = Some(key));
            }
            // Both open-ended and bounded ranges can be answered with the whole file.
            // Until the first chunk passes admission the only safe retry point is the old one.
            let restart = matches!(status, 200 | 206) && held > 0
                && matches!(reply, Reply::Event(Event::Got200OnResume) | Reply::Body { offset: 0, .. });
            let reply = if restart {
                Reply::Body { offset: 0, total: headers.content_length }
            } else {
                reply
            };
            match reply {
                Reply::Body { offset, total: learned } => {
                    if let Some(learned) = learned.filter(|size| !restart && Some(*size) != total) {
                        // Some servers reveal the size only on the request that sends the file.
                        let _admission = self.admission();
                        self.update(&id, |rec, _| rec.size = Some(learned));
                        if self.resume_admission(&id).held {
                            self.dispatch_if(&id, None, None, |r, _| (r.state == State::Downloading).then_some(Event::Enospc));
                            return;
                        }
                    }
                    let size = learned.or(total);
                    if let Some(sz) = size.filter(|_| !restart) {
                        // A FAT32 card can never hold a file over 4 GB: say so now, not when the write stops there.
                        if too_big_for_card(sz, tokio::task::block_in_place(|| card_fat(&folder))) {
                            // Nothing was written yet: the empty part file and its sidecar go, so nothing is left on
                            // the card (Remove that keeps files would keep them for good).
                            if offset == 0 && file.metadata().map(|m| m.len() == 0).unwrap_or(false) {
                                self.update_side(&id, |r, _| delete_partial(r));
                            }
                            self.dispatch(&id, Event::FileTooLarge);
                            return;
                        }
                        // The size is known now: stop before allocating more than the storage can hold.
                        let free = tokio::task::block_in_place(|| free_space(&folder));
                        if !fits(Some(sz), offset, free) {
                            self.dispatch(&id, Event::Enospc);
                            return;
                        }
                        // Pre-allocate once for a fresh file. On a card it is only emptied: sizing it there writes
                        // zeros over the whole file first (`on_removable_card`).
                        let alloc = tokio::task::block_in_place(|| {
                            if file.metadata().map(|m| m.len()).unwrap_or(0) != sz && offset == 0 {
                                file.set_len(if on_removable_card(&folder) { 0 } else { sz })
                            } else {
                                Ok(())
                            }
                        });
                        if let Err(e) = alloc {
                            let ev = io_event(&e, 0);
                            if !matches!(ev, Event::Transient { .. }) {
                                self.dispatch(&id, ev);
                                return;
                            }
                        }
                    }
                    let mut progress = BodyProgress { peak, delivered: false, restart_from: restart.then_some(held) };
                    let streamed = self.stream_response(&id, resp, &file, offset, size, &mut clock, 0, &mut progress).await;
                    if restart && !self.owns_transfer(&id, tokio::task::id()) {
                        return;
                    }
                    if let Streamed::Done(pos) | Streamed::Broken(pos) | Streamed::Stalled(pos) = &streamed {
                        peak = peak.max(*pos);
                        if progress.delivered && *pos > offset {
                            // Bytes moved on this address: a later refusal is it running out again, worth a read.
                            read_again = false;
                        }
                    }
                    match streamed {
                        Streamed::Stopped => return,
                        Streamed::Done(pos) => {
                            let complete = size.map(|s| pos >= s).unwrap_or(true);
                            if complete {
                                self.update(&id, |rec, _| {
                                    rec.size = Some(size.unwrap_or(pos));
                                    rec.held = pos;
                                });
                                // Only bytes stitched from more than one answer need the final look.
                                self.finish_checked(&id, &client, &file, offset > 0).await;
                                return;
                            }
                            if chunked && status == 206 && pos > offset {
                                // One range arrived whole: ask for the next one on a fresh request.
                                held = pos;
                                self.update(&id, |rec, _| rec.held = pos);
                                skip_recheck = true;
                                continue;
                            }
                            // The server closed early: treat it as a broken connection.
                            held = self.resume_point(&id, pos);
                            if !self.after_break(&id, &mut clock).await {
                                return;
                            }
                        }
                        Streamed::Broken(pos) => {
                            held = self.resume_point(&id, pos);
                            if !self.after_break(&id, &mut clock).await {
                                return;
                            }
                        }
                        Streamed::Stalled(pos) => {
                            held = self.resume_point(&id, pos);
                            if !self.stall_retry(&id, Some(&mut clock)).await {
                                return;
                            }
                        }
                    }
                }
                Reply::Event(ev) if share && !read_again && matches!(ev, Event::Auth | Event::HttpFatal | Event::NotAFile) => {
                    // The file address ran out (or answers a page now): read the share link again before judging.
                    read_again = true;
                    self.update(&id, |_, l| l.direct = None);
                    continue;
                }
                // The server has nothing past the bytes held, so every byte is in. `finish` takes the step itself, once
                // they are on storage.
                Reply::Event(Event::Got416 { held_equals_total: true }) => {
                    self.finish(&id, &file);
                    return;
                }
                Reply::Event(Event::NotAFile) if self.page_waits(&id) => {
                    if held == 0 {
                        self.update_side(&id, |rec, _| delete_partial(rec));
                    }
                    return;
                }
                Reply::Event(ev) => {
                    self.dispatch(&id, ev);
                    if ev == Event::NotAFile {
                        // A page is never saved: drop the part file. Bytes of the file written before the page came
                        // stay, so a new link can go on from them, unless the record has no ETag, date or size to
                        // resume them by: then nothing could ever go on from them, and they would only fill the disk.
                        self.update_side(&id, |rec, _| {
                            if held == 0 || (rec.validator.is_none() && rec.size.is_none()) {
                                delete_partial(rec);
                            }
                        });
                    }
                    return;
                }
                Reply::Retry { retry_after } => {
                    // Counted from the answer: looking at its page for a check can take seconds.
                    let left = retry_after.map(|d| d.saturating_sub(answered.elapsed()));
                    if !self.transient(&id, left).await {
                        return;
                    }
                }
                Reply::Denied { status } if share && !read_again => {
                    // A 401 or 403 from the file address: its signature ran out. Read the share link again first.
                    read_again = true;
                    self.update(&id, |r, l| {
                        r.status = Some(status);
                        l.direct = None;
                    });
                    continue;
                }
                Reply::Denied { status } => {
                    let n = self.update(&id, |r, l| {
                        r.status = Some(status);
                        l.denied += 1;
                        // A share link's signed address is the usual reason: the next try reads the share link again.
                        l.direct = None;
                        l.denied
                    });
                    if status == 401 || n.unwrap_or(3) >= 3 {
                        self.dispatch(&id, Event::Auth);
                        return;
                    }
                    if !self.transient(&id, None).await {
                        return;
                    }
                }
            }
        }
    }

    /// `ensure_direct` for the transfer: a network failure or a busy host waits the backoff and asks again, any other
    /// failure ends the download on its own error.
    /// Waits for a new link with the bytes after the link answered a resume with anything but the file. No status is
    /// kept and `page_on_resume` is set, so the wait reads as an expired link; `unproven_whole` when what came was the
    /// file sent whole with nothing to prove it. The marks and the step go under one lock, and only while the transfer
    /// still runs: a pause or a Start over in between never finds the marks without the wait.
    fn wait_after_page(self: &Arc<Self>, id: &str, unproven_whole: bool) {
        self.dispatch_if(id, None, None, |r, _| {
            if r.state != State::Downloading {
                return None;
            }
            r.status = None;
            r.page_on_resume = true;
            r.unproven_whole = unproven_whole;
            Some(Event::Auth)
        });
    }

    async fn direct_or_wait(self: &Arc<Self>, id: &str, client: &Client) -> DirectRead {
        let (fail, retry_after) = match self.ensure_direct(id, client).await {
            Ok(()) => return DirectRead::Ready,
            Err(ProbeFail::Net) => (None, None),
            Err(ProbeFail::Status(s, retry_after)) if s == 429 || s >= 500 => (None, retry_after),
            Err(f) => (Some(f), None),
        };
        if let Some(f) = fail {
            self.dispatch(id, share_read_event(self, id, f));
            return DirectRead::Stop;
        }
        if self.transient(id, retry_after).await {
            DirectRead::Again
        } else {
            DirectRead::Stop
        }
    }

    /// A share link's file address for the transfer: the one the probe found, or a fresh read when there is none (a
    /// download restored after Android closed Maglev, or one whose address was refused).
    pub(super) async fn ensure_direct(&self, id: &str, client: &Client) -> Result<(), ProbeFail> {
        // With no address held, `from_live` gives the link's own headers: its user agent and the cookies it came with
        // (the in-app browser's sign-in), for the share link's host only.
        let Some((url, has, hdrs)) = self.update(id, |r, l| (r.url.clone(), l.direct.is_some(), LinkHeaders::from_live(l))) else {
            return Err(ProbeFail::Net);
        };
        let Some(link) = share_link::recognise(&url) else { return Ok(()) };
        if has {
            return Ok(());
        }
        let found = read_share(client, &link, &url, &hdrs).await?;
        self.update(id, |_, l| l.direct = Some(found));
        Ok(())
    }

    /// One failed attempt: ask the machine, wait the backoff, and say whether to go on.
    pub(super) async fn transient(self: &Arc<Self>, id: &str, retry_after: Option<Duration>) -> bool {
        // Nothing moves until the next request answers: no speed on the card.
        self.update(id, |_, l| l.bps = 0);
        // While the phone is offline a failed request is expected: wait, and do not use up the retries.
        // The governance pass pauses the download with the reason `offline` and stops this task.
        if self.is_offline() {
            tokio::time::sleep(Duration::from_secs(2)).await;
            return self.state_of(id) == Some(State::Downloading);
        }
        let n = self
            .update(id, |_, l| {
                let n = l.attempts;
                l.attempts += 1;
                n
            })
            .unwrap_or(MAX_ATTEMPTS);
        let (state, effects) = self.dispatch(id, Event::Transient { attempts: n });
        if state != State::Downloading {
            return false;
        }
        if effects.contains(&Effect::Backoff) {
            // "Waiting for the server" until the next byte clears it.
            self.update(id, |_, l| l.stalled = true);
            tokio::time::sleep(backoff_delay(n, retry_after, jitter())).await;
        }
        self.state_of(id) == Some(State::Downloading)
    }

    /// Reads the `lead` bytes at `from` off the front of an answer and compares them with the part file. What came behind them in
    /// the same piece stays with the answer. `Err`: it broke off, or it was as slow as a stall. The wait for that is over, and the
    /// value says whether to ask again. Bytes that are on disk already never forgive an earlier stall.
    async fn lead_agrees(
        self: &Arc<Self>, id: &str, resp: &mut reqwest::Response, from: u64, lead: u64, clock: &mut StallClock,
    ) -> Result<bool, bool> {
        let Some((part, limit)) = self.update(id, |r, _| (part_path(Path::new(&r.folder), &r.name), r.down_limit_bps)) else {
            return Err(false);
        };
        let Ok(saved) = tokio::task::block_in_place(|| read_local(&part, from, lead)) else {
            return Ok(false);
        };
        let mut left = saved.as_slice();
        while !left.is_empty() {
            let next = tokio::time::timeout(SPEED_QUIET, resp.chunk()).await;
            if let Ok(Ok(Some(chunk))) = &next {
                clock.on_bytes(Instant::now(), chunk.len() as u64);
            }
            if self.check_body_stall(id, limit, clock, false) {
                return Err(self.stall_retry(id, Some(clock)).await);
            }
            let chunk = match next {
                Ok(Ok(Some(chunk))) => chunk,
                Ok(_) => return Err(self.after_break(id, clock).await),
                Err(_) if self.state_of(id) != Some(State::Downloading) => return Err(false),
                Err(_) => continue,
            };
            let n = chunk.len().min(left.len());
            if chunk[..n] != left[..n] {
                return Ok(false);
            }
            left = &left[n..];
            if n < chunk.len() {
                resp.extensions_mut().insert(session::ProbePrefix([chunk.slice(n..), Default::default()]));
            }
        }
        Ok(true)
    }

    /// A pause followed immediately by resume has the same state and a different task.
    fn owns_transfer(&self, id: &str, owner: tokio::task::Id) -> bool {
        self.update(id, |rec, live| owns_task(rec, live, owner)) == Some(true)
    }

    /// Publish the synchronized prefix to a racing pause as well as to the next process.
    /// The slow flush runs outside the list lock. A newer sidecar always wins the rename.
    fn checkpoint_replacement(
        &self, id: &str, owner: tokio::task::Id, file: &File, side: &mut Sidecar, path: &Path, pos: u64,
    ) -> Result<(), Event> {
        if self.sync_bytes(id, || file.sync_data())? == Synced::NoSyncHere {
            return Ok(());
        }
        let ticket = self.update(id, |rec, live| {
            if !owns_task(rec, live, owner) {
                return None;
            }
            rec.held = pos;
            live.sidecar_changed();
            Some((live.side_epoch, rec.clone()))
        });
        let Some(Some((ticket, row))) = ticket else { return Ok(()) };
        side.set_single_pos(pos);
        if let Some(stamp) = Self::keep_stamp(&row, &side.segments) {
            side.origin = Some(stamp);
        }
        if !publication::describe(&row, side) { return Ok(()); }
        let staged = side.stage(path).map_err(|e| io_event(&e, 0))?;
        #[cfg(test)]
        self.restart_gap();
        self.update(id, |rec, live| {
            if live.side_epoch == ticket && owns_task(rec, live, owner) {
                staged.commit().map_err(|e| io_event(&e, 0))?;
            }
            Ok(())
        }).unwrap_or(Ok(()))
    }

    /// Publish zero before the kept prefix is overwritten: a crash after the part is sized must never turn zero-filled
    /// bytes into an apparently resumable range. Both offsets are staged outside the list lock, and published only for
    /// the task that checked the response. The list is saved between the sidecar and the resize, since a kept copy's
    /// checkpoint carries a count the list must know, and a resize that fails puts the old offset back.
    /// False means a pause, removal or another owner superseded this writer.
    pub(super) fn restart_whole(
        self: &Arc<Self>,
        id: &str,
        owner: tokio::task::Id,
        file: &File,
        size: Option<u64>,
        len: u64,
    ) -> Result<bool, Event> {
        let failed = |e: io::Error| io_event(&e, 0);
        let Some((ticket, row)) = self.side_ticket(id, Clone::clone) else { return Ok(false) };
        // Every writer opens its part through `open_download_part`, which records whose file it is.
        let identity = publication::identity(file).map_err(|_| Event::ValidatorChanged)?;
        if !(row.part_created || row.part_migrated) || row.part_identity != Some(identity) {
            return Err(Event::ValidatorChanged);
        }
        let folder = PathBuf::from(&row.folder);
        // Known-size files are overwritten in place. Credit only the committed prefix,
        // since the rest of a preallocated file can still be sparse.
        let reusable = if size.is_some() { row.held } else { 0 };
        {
            let _admission = self.admission();
            let rejection = if overruns(0, len, size) {
                Some(Event::ValidatorChanged)
            } else if size.is_some_and(|s| too_big_for_card(s, card_fat(&folder))) {
                Some(Event::FileTooLarge)
            } else if self.writer_admission(
                id, &folder, Some(size.unwrap_or_else(|| row.size.unwrap_or(0).max(len))), reusable, row.delivery_tree.as_deref(),
            ).held {
                Some(Event::Enospc)
            } else {
                None
            };
            // Keep a newly learned length even on a storage pause so the next poll
            // cannot immediately release it. Never change a stale task's successor.
            let mut admitted = false;
            self.dispatch_if(id, None, None, |rec, live| {
                if live.side_epoch != ticket || !owns_task(rec, live, owner) {
                    return None;
                }
                if matches!(rejection, None | Some(Event::Enospc)) && rec.size.is_none() {
                    rec.size = size;
                }
                if size.is_none() && matches!(rejection, Some(Event::Enospc)) {
                    live.restart_floor = Some(len);
                }
                admitted = rejection.is_none();
                rejection
            });
            if !admitted {
                return Ok(false);
            }
        }
        let mut next = row.clone();
        Self::retire_checkpoint(&mut next);
        next.size = size;
        let path = sidecar_path(&folder, &row.name);
        // Both say what shows the part again. The old bytes are still in it here, so the way back can describe them too.
        let stage = |r: &DlRecord| {
            let mut side = Sidecar::new(&sidecar_url(r), &r.name, r.size, r.validator.clone());
            side.set_single_pos(r.held);
            side.origin = Self::keep_stamp(r, &side.segments).or_else(|| sidecar_origin(r));
            if !publication::describe(r, &mut side) { return Err(Event::ValidatorChanged); }
            side.stage(&path).map_err(failed)
        };
        let zero = stage(&next)?;
        // The way back saves a position too, so its bytes are put on storage first. A card that can't do that takes no new file.
        if self.sync_bytes(id, || file.sync_data())? == Synced::NoSyncHere {
            return Err(Event::StorageGone);
        }
        let rollback = stage(&row)?;
        #[cfg(test)]
        self.restart_gap();
        let published = self.update(id, |rec, live| {
            if live.side_epoch != ticket || !owns_task(rec, live, owner) {
                return Ok(None);
            }
            if rec.keep_started && Self::owned_checkpoint(rec).is_err() {
                return Err(Event::ValidatorChanged);
            }
            zero.commit().map_err(failed)?;
            live.sidecar_changed();
            rec.held = 0;
            rec.size = size;
            rec.keep_generation = next.keep_generation;
            Ok(Some(live.side_epoch))
        });
        let Some(epoch) = published.transpose()?.flatten() else { return Ok(false) };
        if !self.save() {
            return Err(Event::StorageGone);
        }
        let mut result = Ok(false);
        self.dispatch_if(id, None, None, |rec, live| {
            if live.side_epoch != epoch || !owns_task(rec, live, owner) {
                return None;
            }
            // Growing a file on removable storage writes zeros over the entire file.
            let sized = file.metadata().and_then(|m| match size {
                Some(s) if m.len() < s && on_removable_card(&folder) => Ok(()),
                s => file.set_len(s.unwrap_or(0)),
            });
            if let Err(error) = sized {
                if rollback.commit().is_err() {
                    // The zero sidecar won, and memory already agrees with it.
                    return Some(Event::StorageGone);
                }
                rec.held = row.held;
                rec.size = row.size;
                rec.keep_generation = row.keep_generation;
                live.sidecar_changed();
                result = Err(failed(error));
                return None;
            }
            result = Ok(true);
            Some(Event::Got200OnResume)
        });
        if result.is_err() {
            self.save();
        }
        #[cfg(test)]
        self.restart_gap();
        result
    }

    #[cfg(test)]
    pub(super) fn restart_gap(&self) {
        let gap = self.side_gap_test.lock().take();
        if let Some(gap) = gap {
            gap();
        }
    }

    /// Where to ask the server to continue after a broken connection.
    fn resume_point(&self, id: &str, pos: u64) -> u64 {
        self.update(id, |rec, _| {
            let at = if can_resume(rec.resumable, rec.validator.as_deref(), rec.size) { pos } else { 0 };
            rec.held = at;
            at
        })
        .unwrap_or(0)
    }

    /// Puts a record at 0 beside a new part, in place of whatever is there, before the part gets its size: a sized part is
    /// full of zeros, and an older record would take them for bytes it holds once Android has closed Maglev in between.
    /// Every download gets one, also from a server that can't go on from the middle: it shows whose the part is. One that
    /// can't be saved stops the start, with the part not yet touched. The count in memory goes to 0 in the same lock: a
    /// pause writes it over the record while the part gets its size.
    pub(super) fn start_from_zero(&self, id: &str, mut zero: Sidecar, path: &Path) -> Result<(), Event> {
        // Skipped when the download was removed meanwhile (see `flush_side`).
        self.update_side(id, |r, _| {
            r.held = 0;
            if r.keep_started { zero.origin = Self::keep_stamp(r, &zero.segments); }
            zero.save(path)
        }).unwrap_or(Ok(())).map_err(|e| storage_event(&e))
    }

    /// Creates the folder, decides whether the part file can be continued and opens it.
    /// `Err` carries the event to feed the machine.
    pub(super) fn prepare_part(self: &Arc<Self>, id: &str) -> Result<(File, u64), Event> {
        let (folder, name, total, validator, resumable, url, origin, credited) = self
            .update(id, |r, _| {
                (PathBuf::from(&r.folder), r.name.clone(), r.size, r.validator.clone(), r.resumable, sidecar_url(r), sidecar_origin(r),
                    publication::pending_adoption(r).then_some(r.held))
            })
            .ok_or(Event::Transient { attempts: MAX_ATTEMPTS })?;
        // Making the folder would answer "no permission" where the card is what's missing. Without access to the folder
        // the part file can look gone, and the download would start over.
        if let Some(why) = folder_closed(&folder) {
            return Err(why);
        }
        // A FAT32 card can never hold a file over 4 GB: refused before the part file is made, not when the write stops
        // at 4 GB, so nothing is left on the card.
        if total.is_some_and(|t| too_big_for_card(t, card_fat(&folder))) {
            return Err(Event::FileTooLarge);
        }
        std::fs::create_dir_all(&folder).map_err(|e| io_event(&e, 0))?;
        let part = part_path(&folder, &name);
        let side_path = sidecar_path(&folder, &name);
        let side = Sidecar::load(&side_path);
        let part_len = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        let side_held = side.as_ref().map(|s| s.resume_offset()).unwrap_or(0);
        let usable = can_resume(resumable, validator.as_deref(), total)
            && side_held > 0
            && part_len >= side_held
            && side.as_ref().map(|s| s.validator == validator && s.total == total).unwrap_or(false);
        let had_data = part_len > 0 || side_held > 0;
        let held = if usable { side_held } else { 0 };
        // The checkpoint read here and the ownership check at open can see
        // different records. Neither may change the offset admitted for storage.
        if credited.is_some_and(|prefix| held != prefix) {
            return Err(Event::ValidatorChanged);
        }
        if !usable && had_data && !resumable {
            self.update(id, |r, _| r.notice = Some(NO_RESUME_NOTICE.to_string()));
        }
        let file = self.open_download_part(id, &part, held == 0)?;
        if held == 0 {
            let zero = Sidecar::new(&url, &name, total, validator.clone()).with_origin(origin.clone());
            self.start_from_zero(id, zero, &side_path)?;
            file.set_len(0).map_err(|e| io_event(&e, 0))?;
            if let Some(t) = total {
                // Never allocate more than the storage can hold, with the reserve left over.
                if !fits(Some(t), 0, free_space(&folder)) {
                    return Err(Event::Enospc);
                }
                // Not on a card: sizing the file there writes zeros over all of it first (`on_removable_card`).
                if !on_removable_card(&folder) {
                    file.set_len(t).map_err(|e| io_event(&e, 0))?;
                }
            }
            #[cfg(test)]
            if crate::moves::refusing::stops_once_sized(&folder) { return Err(Event::StorageGone); }
        }
        if held > 0 {
            let mut sc = Sidecar::new(&url, &name, total, validator).with_origin(origin);
            sc.set_single_pos(held);
            // Skipped when the download was removed meanwhile (see `flush_side`).
            self.update_side(id, |r, _| {
                if r.keep_started { sc.origin = Self::keep_stamp(r, &sc.segments); }
                if publication::describe(r, &mut sc) { sc.save(&side_path) } else { Ok(()) }
            }).unwrap_or(Ok(())).map_err(|e| storage_event(&e))?;
        }
        self.update(id, |r, live| {
            r.held = held;
            live.opening = false;
        });
        Ok((file, held))
    }

    /// The GET for the next attempt, with Range and If-Range when bytes are held.
    fn build_get(
        &self,
        id: &str,
        client: &Client,
        held: u64,
    ) -> Option<(reqwest::RequestBuilder, CookiePicker, bool, Option<u64>, Option<String>, bool)> {
        self.update(id, |rec, live| {
            let hdrs = LinkHeaders::from_live(live);
            let url = target_url(rec, live);
            let mut b = hdrs.apply(client.get(url.as_str()).header(ACCEPT_ENCODING, "identity"), url.as_str());
            if let Some((u, p)) = bytes_auth(live) {
                b = b.basic_auth(u, Some(p));
            }
            if rec.validator.as_deref().is_some_and(|v| !crate::http_dl::rules::strong_etag(v)) {
                // No `If-Range`: servers compare a date loosely. `Downloads::recheck_bare` just compared the bytes on
                // disk, or the range before this one came a moment ago, and the answer has to repeat the date and the size.
                let (range, ranged, chunked) = match (chunk_span(rec.url.as_str()), rec.size) {
                    // A file that fits one range is judged as a whole, so a shorter 206 cannot start a chain.
                    (Some(span), Some(total)) if held == 0 && (1..=span).contains(&total) => (Some(format!("bytes=0-{}", total - 1)), false, false),
                    // Never one long request, whatever the server sends to tell versions apart.
                    (Some(span), Some(total)) if held < total => {
                        (Some(format!("bytes={held}-{}", held.saturating_add(span).min(total) - 1)), true, true)
                    }
                    _ if held > 0 && dated_resume(rec) => (Some(format!("bytes={held}-")), true, false),
                    // A Last-Modified second can cover two different representations. Keep the old
                    // prefix until a whole response passes restart admission, never append to it.
                    _ => (None, false, false),
                };
                if let Some(range) = range {
                    b = b.header(RANGE, range);
                }
                return (b, hdrs.picker(url.as_str()), ranged, rec.size, rec.validator.clone(), chunked);
            }
            let mut ranged = false;
            let mut chunked = false;
            let validator = rec.validator.as_deref().and_then(|v| HeaderValue::from_str(v).ok());
            match (chunk_span(rec.url.as_str()), rec.size) {
                // Always a bounded range, even from byte 0, so the server never sees one long request.
                (Some(span), Some(total)) if held < total => {
                    let end = held.saturating_add(span).min(total) - 1;
                    b = b.header(RANGE, format!("bytes={held}-{end}"));
                    if let (true, Some(v)) = (held > 0, validator) {
                        b = b.header(IF_RANGE, v);
                    }
                    ranged = true;
                    chunked = true;
                }
                _ if held > 0 => {
                    if let Some(v) = validator {
                        b = b.header(RANGE, format!("bytes={held}-")).header(IF_RANGE, v);
                        ranged = true;
                    } else if can_resume(rec.resumable, None, rec.size) {
                        // No validator to put in If-Range: a plain Range, whose 206 `bare_resume_holds` then checks.
                        b = b.header(RANGE, format!("bytes={held}-"));
                        ranged = true;
                    }
                }
                _ => {}
            }
            (b, hdrs.picker(url.as_str()), ranged, rec.size, rec.validator.clone(), chunked)
        })
    }

    pub(super) async fn stream_body_with_base(
        self: &Arc<Self>,
        id: &str,
        resp: reqwest::Response,
        file: &File,
        offset: u64,
        total: Option<u64>,
        clock: &mut StallClock,
        base_held: u64,
    ) -> Streamed {
        self.stream_response(id, resp, file, offset, total, clock, base_held, &mut BodyProgress::default()).await
    }

    /// Writes the body at `offset`. Reports progress every 250 ms, periodically flushes the sidecar, honours the
    /// global and per-download limits. Errors are fed to the machine here.
    #[allow(clippy::too_many_arguments)]
    async fn stream_response(
        self: &Arc<Self>,
        id: &str,
        mut resp: reqwest::Response,
        file: &File,
        offset: u64,
        total: Option<u64>,
        clock: &mut StallClock,
        base_held: u64,
        progress: &mut BodyProgress,
    ) -> Streamed {
        // `wb.received()` is what came off the wire (speed, limits, overrun). `wb.written()` is what is on disk, and
        // it is the only position that is ever persisted or returned: the sidecar, `rec.held` and every `Streamed`
        // value use it, so a resume point can never be ahead of the part file.
        let owner = progress.restart_from.map(|_| tokio::task::id());
        let stopped = || owner.is_some_and(|task| !self.owns_transfer(id, task));
        let remaining = total.map_or(WRITE_BUF_BYTES as u64, |size| size.saturating_sub(offset));
        let mut wb = WriteBuf::with_capacity(offset, remaining);
        // Live::turn serializes file access. Recheck ownership for each buffered write,
        // including a flush after the limiter or a slow sidecar operation.
        let mut write = |b: &[u8], off: u64| tokio::task::block_in_place(|| {
            if stopped() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            write_all_at(file, b, off)
        });
        let mut pacer = Pacer::default();
        let mut paced = offset;
        let mut last_report = Instant::now();
        let mut checkpoint = Checkpoint::new(offset);
        let mut report_pos = wb.received();
        let mut bps_smooth: f64 = 0.0;
        let mut limit = self.update(id, |r, _| r.down_limit_bps).unwrap_or(0);
        let (name, folder, url, validator, resumable, origin) = match self.update(id, |r, _| {
            (r.name.clone(), PathBuf::from(&r.folder), sidecar_url(r), r.validator.clone(), r.resumable, sidecar_origin(r))
        }) {
            Some(x) => x,
            None => return Streamed::Stopped,
        };
        let mut side = Sidecar::new(&url, &name, total, validator).with_origin(origin);
        let side_path = sidecar_path(&folder, &name);
        let mut last_space = Instant::now();
        // Feed a retained probe through the ordinary limiter, ownership and write checks.
        let mut inspected = resp.extensions_mut().remove::<session::ProbePrefix>()
            .into_iter().flat_map(|p| p.0).filter(|b| !b.is_empty());
        // The stall rule: the client's read timeout alone lets a server that sends one byte
        // every 40 s hold a slot forever, so the clock is read here too. `clock` lives across reconnects.
        loop {
            // SPEED_QUIET, not STALL_TICK: a body that goes quiet must stop showing its last speed.
            let next = match inspected.next() {
                Some(bytes) => Ok(Ok(Some(bytes))),
                None => tokio::time::timeout(SPEED_QUIET, resp.chunk()).await,
            };
            if stopped() {
                return Streamed::Stopped;
            }
            if let Some(held) = progress.restart_from {
                match &next {
                    Ok(Ok(None) | Err(_)) => return Streamed::Broken(held),
                    Ok(Ok(Some(c))) if c.is_empty() => {
                        if self.check_body_stall(id, limit, clock, wb.written() > progress.peak) {
                            return Streamed::Stalled(held);
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            let chunk = match next {
                Ok(Ok(Some(c))) => {
                    clock.on_bytes(Instant::now(), c.len() as u64);
                    c
                }
                Ok(Ok(None)) => {
                    // The end of the body: everything held is written before the caller verifies or renames.
                    if let Err(e) = wb.flush(&mut write) {
                        return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                    }
                    let pos = wb.written();
                    // A lengthless whole response can end cleanly before the known total.
                    // Checkpoint its replacement prefix before the retry sleeps.
                    if let Some(task) = owner.filter(|_| total.is_some_and(|size| pos < size)) {
                        let saved = tokio::task::block_in_place(|| {
                            self.checkpoint_replacement(id, task, file, &mut side, &side_path, pos)
                        });
                        if let Err(event) = saved {
                            if !matches!(event, Event::Transient { .. }) {
                                self.dispatch_if(id, None, None, |rec, live| {
                                    owns_task(rec, live, task).then_some(event)
                                });
                                return Streamed::Stopped;
                            }
                        }
                    }
                    return Streamed::Done(pos);
                }
                Ok(Err(_)) => {
                    // Preserve bytes already received and handle storage errors before retrying the connection.
                    let flushed = wb.flush(&mut write);
                    if stopped() {
                        return Streamed::Stopped;
                    }
                    if let Err(e) = flushed {
                        return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                    }
                    let pos = wb.written();
                    if let Some(ev) = self.flush_side(id, &mut side, &side_path, file, pos, resumable) {
                        return self.sync_failed(id, ev);
                    }
                    return Streamed::Broken(pos);
                }
                Err(_) => {
                    // Nothing arrived for a few seconds: no speed to show, and the average starts over. Held bytes
                    // are written now so a quiet link does not sit on them (and pause/cancel see them on disk).
                    if let Err(e) = wb.flush(&mut write) {
                        return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                    }
                    let pos = wb.written();
                    bps_smooth = 0.0;
                    self.update(id, |_, l| l.bps = 0);
                    if self.check_body_stall(id, limit, clock, wb.written() > progress.peak) {
                        if let Some(held) = progress.restart_from {
                            return Streamed::Stalled(held);
                        }
                        if let Some(ev) = self.flush_side(id, &mut side, &side_path, file, pos, resumable) {
                            return self.sync_failed(id, ev);
                        }
                        self.update(id, |rec, _| rec.held = base_held.saturating_add(pos));
                        return Streamed::Stalled(pos);
                    }
                    if self.state_of(id) != Some(State::Downloading) {
                        return Streamed::Stopped;
                    }
                    continue;
                }
            };
            // The global limit is the session's limiter, shared with torrents. A limit below one chunk
            // is served in pieces no larger than the limit itself (the burst can't be below the request).
            if let (Some(session), Some(bps)) = (self.session.as_ref(), self.global_down_bps()) {
                let step_max = bps.get().min(16 * 1024) as usize;
                let waiting_since = Instant::now();
                let mut left = chunk.len();
                while left > 0 {
                    let n = left.min(step_max.max(1));
                    if let Some(nz) = NonZeroU32::new(n as u32) {
                        let _ = session.ratelimits.prepare_for_download(nz).await;
                    }
                    left -= n;
                }
                // Our own limiter's queue is not the server's stall.
                clock.excuse(waiting_since.elapsed(), Instant::now());
            }
            if let Some(held) = progress.restart_from.take() {
                let task = tokio::task::id();
                let reset = tokio::task::block_in_place(|| self.restart_whole(id, task, file, total, chunk.len() as u64));
                if stopped() {
                    return Streamed::Stopped;
                }
                match reset {
                    Ok(true) => {}
                    Ok(false) => return Streamed::Stopped,
                    Err(event) => {
                        if matches!(event, Event::Transient { .. }) {
                            return Streamed::Broken(held);
                        }
                        self.dispatch(id, event);
                        return Streamed::Stopped;
                    }
                }
            } else if overruns(wb.received(), chunk.len() as u64, total) {
                // The held bytes are from the file that changed: they are dropped, not written.
                self.flush_side(id, &mut side, &side_path, file, wb.written(), resumable);
                self.dispatch(id, Event::ValidatorChanged);
                return Streamed::Stopped;
            }
            if let Err(e) = wb.push(&chunk, Instant::now(), &mut write) {
                return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
            }
            progress.delivered |= !chunk.is_empty();
            if stopped() {
                return Streamed::Stopped;
            }
            if self.check_body_stall(id, limit, clock, wb.written() > progress.peak) {
                if let Err(e) = wb.flush(&mut write) {
                    return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                }
                let pos = wb.written();
                if let Some(ev) = self.flush_side(id, &mut side, &side_path, file, pos, resumable) {
                    return self.sync_failed(id, ev);
                }
                self.update(id, |rec, _| rec.held = base_held.saturating_add(pos));
                return Streamed::Stalled(pos);
            }

            // Unknown size: stop with Storage full when the free space drops below the reserve.
            if total.is_none() && last_space.elapsed() >= SPACE_CHECK {
                last_space = Instant::now();
                let free = tokio::task::block_in_place(|| free_space(&folder));
                if !fits(None, 0, free) {
                    // Storage is full: try to keep the held bytes, but a failed write only loses them.
                    let _ = wb.flush(&mut write);
                    if stopped() {
                        return Streamed::Stopped;
                    }
                    let pos = wb.written();
                    self.flush_side(id, &mut side, &side_path, file, pos, resumable);
                    self.update(id, |rec, _| rec.held = base_held.saturating_add(pos));
                    self.dispatch(id, Event::Enospc);
                    return Streamed::Stopped;
                }
            }

            if last_report.elapsed() >= REPORT_EVERY {
                // Written before the count is published, so `rec.held` (which the store may save) is never ahead
                // of the file. A report tick is 250 ms, so this is also the age bound for a slow link's buffer.
                if let Err(e) = wb.flush(&mut write) {
                    return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                }
                let pos = wb.written();
                let dt = last_report.elapsed().as_secs_f64().max(0.001);
                let inst = (pos - report_pos) as f64 / dt;
                bps_smooth = if bps_smooth == 0.0 { inst } else { bps_smooth * 0.6 + inst * 0.4 };
                report_pos = pos;
                last_report = Instant::now();
                let alive = self.update(id, |rec, live| {
                    rec.held = base_held.saturating_add(pos);
                    live.bps = bps_smooth as u64;
                    live.stalled = false;
                    if pos > progress.peak {
                        live.attempts = 0;
                    }
                    live.denied = 0;
                    limit = rec.down_limit_bps;
                    rec.state == State::Downloading
                });
                if alive != Some(true) {
                    return Streamed::Stopped;
                }
            }
            if checkpoint.due(wb.received(), Instant::now()) {
                if let Err(e) = wb.flush(&mut write) {
                    return self.write_failed(id, &e, &mut side, &side_path, file, wb.written(), resumable);
                }
                if let Some(ev) = self.flush_side(id, &mut side, &side_path, file, wb.written(), resumable) {
                    return self.sync_failed(id, ev);
                }
            }
            if limit > 0 {
                let got = wb.received();
                let wait = pacer.reserve(Instant::now(), got - paced, limit);
                paced = got;
                if !wait.is_zero() {
                    tokio::time::sleep(wait).await;
                    clock.excuse(wait, Instant::now());
                }
            }
        }
    }

    /// A write to the part file failed. The sidecar is saved at `written` (never past what is on disk), then the
    /// error goes to the machine: a transient one retries from there, anything else stops the download.
    #[allow(clippy::too_many_arguments)]
    fn write_failed(
        self: &Arc<Self>,
        id: &str,
        e: &io::Error,
        side: &mut Sidecar,
        side_path: &Path,
        file: &File,
        written: u64,
        resumable: bool,
    ) -> Streamed {
        if e.kind() == io::ErrorKind::Interrupted && !self.owns_transfer(id, tokio::task::id()) {
            return Streamed::Stopped;
        }
        let n = self.update(id, |_, l| l.attempts).unwrap_or(0);
        let unsynced = self.flush_side(id, side, side_path, file, written, resumable);
        let ev = io_event(e, n);
        if let (Event::Transient { .. }, Some(lost)) = (ev, unsynced) {
            return self.sync_failed(id, lost);
        }
        let (state, _) = self.dispatch(id, ev);
        if matches!(ev, Event::Transient { .. }) && state == State::Downloading {
            Streamed::Broken(written)
        } else {
            Streamed::Stopped
        }
    }

    /// The slowest speed that still counts as moving for this download (a tiny speed limit lowers it).
    fn stall_floor_for(&self, id: &str) -> u64 {
        let per = self.update(id, |r, _| r.down_limit_bps).unwrap_or(0);
        self.floor_for_limit(per)
    }

    fn floor_for_limit(&self, per_download_limit: u64) -> u64 {
        let global = self.global_down_bps().map(|n| n.get() as u64).unwrap_or(0);
        let limit = match (per_download_limit, global) {
            (0, g) => g,
            (l, 0) => l,
            (l, g) => l.min(g),
        };
        stall_floor(limit)
    }

    /// Applies the stall rule once. Keeps the "waiting for the server" flag up to date, starts a new window after a
    /// healthy one (and forgives earlier stalls), and says whether the transfer must be cut.
    pub(super) fn stall_step(&self, id: &str, per_download_limit: u64, clock: &mut StallClock) -> bool {
        self.check_body_stall(id, per_download_limit, clock, true)
    }

    /// A healthy window advances the clock even on a replay, but only new committed bytes
    /// can forgive past stalls. Otherwise replaying a fast prefix buys unlimited retries.
    pub(super) fn check_body_stall(&self, id: &str, limit: u64, clock: &mut StallClock, advanced: bool) -> bool {
        let now = Instant::now();
        match clock.check(now, self.floor_for_limit(limit)) {
            StallCheck::Stalled => true,
            StallCheck::Healthy => {
                if advanced {
                    self.update(id, |_, l| l.stalls = 0);
                }
                false
            }
            StallCheck::Fine => {
                if waiting_for_server(clock.quiet(now)) {
                    self.update(id, |_, l| l.stalled = true);
                }
                false
            }
        }
    }

    /// A connection broke or ended early. When the window average is still poor it counts as a stall (budget 5);
    /// otherwise it is an ordinary retry.
    pub(super) async fn after_break(self: &Arc<Self>, id: &str, clock: &mut StallClock) -> bool {
        if clock.broken_is_stall(Instant::now(), self.stall_floor_for(id)) {
            self.stall_retry(id, None).await
        } else {
            self.transient(id, None).await
        }
    }

    /// One stall: wait the backoff and say whether to go on. Has its own, smaller budget than `transient`.
    /// `restart` is the clock to start afresh after a real stall verdict (a break keeps the window going).
    pub(super) async fn stall_retry(self: &Arc<Self>, id: &str, restart: Option<&mut StallClock>) -> bool {
        if let Some(c) = restart {
            c.restart(Instant::now());
        }
        self.update(id, |_, l| l.bps = 0);
        // Offline is not the server's fault: wait without using the budget.
        if self.is_offline() {
            return self.transient(id, None).await;
        }
        let n = self
            .update(id, |_, l| {
                let n = l.stalls;
                l.stalls += 1;
                n
            })
            .unwrap_or(MAX_STALL_ATTEMPTS);
        let (state, effects) = self.dispatch(id, Event::Stalled { attempts: n });
        if state != State::Downloading {
            return false;
        }
        if effects.contains(&Effect::Backoff) {
            self.update(id, |_, l| l.stalled = true);
            tokio::time::sleep(backoff_delay(n, None, jitter())).await;
        }
        self.state_of(id) == Some(State::Downloading)
    }

    /// Saves the position of a transfer over one connection, once its bytes are on storage. When they can't be put there
    /// the older record stays, and what comes back is the event to stop with (`sync_failed`): the bytes since that record
    /// may be gone, so anything fetched after them would only be fetched again.
    pub(super) fn flush_side(
        &self, id: &str, side: &mut Sidecar, path: &Path, file: &File, pos: u64, resumable: bool,
    ) -> Option<Event> {
        if !resumable {
            return None;
        }
        let (ticket, ()) = self.side_ticket(id, |_| ())?;
        tokio::task::block_in_place(|| {
            match self.sync_bytes(id, || file.sync_data()) {
                Ok(Synced::OnStorage) => {
                    side.set_single_pos(pos);
                    self.save_side(id, ticket, side, path);
                    None
                }
                Ok(Synced::NoSyncHere) => None,
                Err(ev) => Some(ev),
            }
        })
    }

    /// Stops the transfer after a failed sync of its part file. Only the task that still has the download steps it: a
    /// resumed one that waits for its turn goes back to the resume record by itself, and after Shut down the next start
    /// does.
    pub(super) fn sync_failed(self: &Arc<Self>, id: &str, ev: Event) -> Streamed {
        let task = tokio::task::try_id();
        self.dispatch_if(id, None, None, |rec, live| {
            (rec.state == State::Downloading && live.task.as_ref().map(|t| t.id()) == task).then_some(ev)
        });
        Streamed::Stopped
    }

    /// `finish` after the last look at a link with no ETag or date. Resuming such a link was only ever vouched for by
    /// slices of it, so once every byte is in, when they came from more than one answer (`stitched`), the same spread
    /// of slices is read again and compared with the whole file: a difference means the server's file changed while it downloaded, and the part is kept and reported as
    /// such instead of being renamed to a finished file. A link that is unreachable is retried like any other request.
    ///
    /// A share link is looked at through its file's own address, read first when there is none. That address is signed
    /// and runs out, often during a long download, so a refusal or a page there says nothing about the file: the share
    /// link is read again once at once, and a refusal after that waits and retries like an unreachable link. Only
    /// other bytes or another size are "changed". A plain link that refuses the look (401, 404, 410) or answers it
    /// with a page waits for a new link with every byte kept, as when a resume gets a page; a 403 is first asked
    /// again after a back-off and waits only after the same three in a row a transfer allows; a new link then looks at
    /// the whole spread before its first request (`recheck_bare`), so the file is never finished unlooked.
    pub(super) async fn finish_checked(self: &Arc<Self>, id: &str, client: &Client, file: &File, stitched: bool) {
        let share = share_link::is_share_link(&self.update(id, |r, _| r.url.clone()).unwrap_or_default());
        // The share link was read again after a refusal and not yet looked at through the new address.
        let mut read_again = false;
        // Every byte is in, so the transfer's last answers were healthy: refusals and retries counted on the way here
        // must not make this look give up after one refusal of its own.
        self.update(id, |_, l| {
            l.denied = 0;
            l.attempts = 0;
        });
        loop {
            if self.state_of(id) != Some(State::Downloading) {
                return;
            }
            // `stitched`: the bytes came from more than one answer (a resume, a reconnect, a range after a range, the
            // parts of a split). A file sent whole by one answer from byte 0 is that answer's own file, as it was before
            // bare records could resume, so it needs no look: a link that ran out by the end must not fail it.
            // Bytes joined on a date that is too new to name one version, or on an unquoted tag, get the same look.
            let bare = self
                .update(id, |r, _| {
                    let weak = r.validator.is_none() || (dated_resume(r) && !r.date_strong);
                    (stitched && r.resumable && weak && r.stream.is_none()).then_some(r.size).flatten()
                })
                .flatten();
            let Some(total) = bare else { break };
            if let Err(ev) = tokio::task::block_in_place(|| self.sync_bytes(id, || file.sync_all())) {
                self.sync_failed(id, ev);
                return;
            }
            if share && self.ensure_direct(id, client).await.is_err() {
                // Every byte is here: a read that fails now (the network, a busy host, even a page the host changed)
                // waits and tries again, and the retries running out ends it as any unreachable link.
                if !self.transient(id, None).await {
                    return;
                }
                continue;
            }
            match self.check_finished_bare(id, client, total).await {
                Recheck::Same => break,
                // The finished file can't be vouched for by a page either.
                Recheck::Refused(_) | Recheck::Page if share => {
                    self.update(id, |_, l| l.direct = None);
                    if read_again && !self.transient(id, None).await {
                        return;
                    }
                    read_again = !read_again;
                }
                Recheck::Differs => {
                    self.dispatch(id, Event::ChangedAtEnd);
                    return;
                }
                Recheck::Page if self.page_waits(id) => return,
                Recheck::Page | Recheck::Refused(404 | 410) => {
                    self.wait_after_page(id, false);
                    return;
                }
                Recheck::Refused(403) => {
                    // One 403 is often a host's hiccup, as during the transfer, where it takes three in a row: back
                    // off and look again, and only then wait for a new link with every byte kept.
                    let n = self.update(id, |_, l| {
                        l.denied += 1;
                        l.denied
                    });
                    if n.unwrap_or(3) >= 3 {
                        // The status and the step go under one lock, and only while the transfer still runs: a pause
                        // in between never ends up holding a 403.
                        self.dispatch_if(id, None, None, |r, _| {
                            if r.state != State::Downloading {
                                return None;
                            }
                            r.status = Some(403);
                            Some(Event::Auth)
                        });
                        return;
                    }
                    if !self.transient(id, None).await {
                        return;
                    }
                }
                Recheck::Refused(status) => {
                    // A 401 keeps its status, so the wait reads as a sign-in or a refusal, as a transfer's does.
                    self.dispatch_if(id, None, None, |r, _| {
                        if r.state != State::Downloading {
                            return None;
                        }
                        r.status = Some(status);
                        Some(Event::Auth)
                    });
                    return;
                }
                Recheck::Unreachable => {
                    if !self.transient(id, None).await {
                        return;
                    }
                }
            }
        }
        self.finish(id, file);
    }

    /// A finished file whose name has no extension gets one from its first bytes, before the machine renames it. The
    /// new name is stored while the part file exists under both names (hard links), so a stop at any point leaves a
    /// record that points at a part file that is there. Without links the name stays, and the finish rename picks
    /// the extension in the same step that already moves the file.
    fn name_from_content(&self, id: &str) {
        let Some((folder, name)) = self.update(id, |r, _| {
            (r.stream.is_none() && !r.extract_audio && !r.mux_needed && !r.name.is_empty() && !has_extension(&r.name))
                .then(|| (PathBuf::from(&r.folder), r.name.clone()))
        }).flatten() else {
            return;
        };
        let Some(ext) = sniff_part(&folder, &name) else { return };
        let leftovers: Vec<PathBuf>;
        let identity;
        {
            let mut guard = self.inner.lock();
            let inner = &mut *guard;
            let taken_by_others: Vec<String> = inner
                .records
                .values()
                .filter(|r| r.id != id && !r.name.is_empty())
                .map(|r| format!("{}\u{0}{}", r.folder, r.name))
                .collect();
            let Some(rec) = inner.records.get_mut(id) else { return };
            if rec.name != name {
                return;
            }
            let key = rec.folder.clone();
            let new = unique_name(&format!("{name}.{ext}"), |n| {
                final_path(&folder, n).exists()
                    || part_path(&folder, n).exists()
                    || taken_by_others.contains(&format!("{key}\u{0}{n}"))
            });
            let Whose::Own(own) = publication::whose(rec, &part_path(&folder, &name)) else { return };
            let Some(l) = stage_name(&folder, &name, &new) else { return };
            leftovers = l;
            identity = own.id;
            rec.name = new;
            if let Some(live) = inner.live.get_mut(id) {
                live.sidecar_changed();
            }
        }
        // The old names go only once the list on disk holds the new one; if the save failed, a later save writes it and
        // the extra links cost no space.
        if self.save() {
            let mut leftovers = leftovers.into_iter();
            if let Some(part) = leftovers.next() { publication::retire_path(&part, Some(identity)); }
            for side in leftovers {
                let _ = std::fs::remove_file(side);
            }
        }
    }

    /// Every byte was already here. One that is still a part gets the same last look as after a transfer; the others had it
    /// before their finish began, and only the finish is left.
    async fn finish_whole(self: &Arc<Self>, id: &str, client: &Client) {
        let opened = tokio::task::block_in_place(|| {
            let r = self.update(id, |r, _| r.clone()).ok_or(Event::ValidatorChanged)?;
            let part = part_path(Path::new(&r.folder), &r.name);
            match publication::whose(&r, &part) {
                Whose::Own(_) => self.open_download_part(id, &part, false).map(Some),
                Whose::CannotTell(ev) => Err(ev),
                _ => Ok(None),
            }
        });
        match opened {
            Ok(Some(file)) => self.finish_checked(id, client, &file, true).await,
            Ok(None) => {
                self.dispatch(id, Event::AllBytes);
                if self.state_of(id) == Some(State::Verifying) { self.dispatch(id, Event::HashOk); }
            }
            Err(ev) => { self.dispatch(id, ev); }
        }
    }

    /// All bytes are in the part file. There is no checksum to compare (`expected_hash` is refused at add), so
    /// the machine goes `Verifying` to `Finished`, which renames the part file. When `extract_audio` is set, it
    /// waits in `Verifying` with `mux_needed = true` for Kotlin to copy out the audio track. When the last sync fails the
    /// file isn't finished: the older record stays, and the download stops with the storage's error.
    pub(super) fn finish(self: &Arc<Self>, id: &str, file: &File) {
        let synced: Result<(), Event> = tokio::task::block_in_place(|| {
            // Android can close Maglev at any step from here on. The record then says that every byte is in, which it may
            // say only once they are on storage.
            if self.sync_bytes(id, || file.sync_all())? == Synced::NoSyncHere {
                return Ok(());
            }
            let Some((ticket, r)) = self.side_ticket(id, Clone::clone) else { return Ok(()) };
            if let Some(whole) = publication::whole_record(&r, file).filter(|_| r.stream.is_none()) {
                self.put_side(id, ticket, &whole, &sidecar_path(Path::new(&r.folder), &r.name));
            }
            Ok(())
        });
        if let Err(ev) = synced {
            self.sync_failed(id, ev);
            return;
        }
        // A pause and a resume during that sync can leave a stop whose record is still on its way. Every byte is in, so
        // it is dropped here: landing after the rename, it would leave a resume record next to the finished file.
        self.dispatch_if(id, None, None, |rec, live| {
            if rec.state != State::Downloading {
                return None;
            }
            live.stopped = None;
            Some(Event::AllBytes)
        });
        let extract = self.update(id, |r, _| r.extract_audio).unwrap_or(false);
        if !extract && self.state_of(id) == Some(State::Verifying) {
            self.name_from_content(id);
            self.dispatch(id, Event::HashOk);
        }
    }
}

#[cfg(test)]
#[path = "resume_body_tests.rs"]
mod resume_body_tests;
