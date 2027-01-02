//! Governance checks and `dispatch`: every event goes through the machine here, and its effects run here.

use super::*;

impl Inner {
    /// A chunked restart discards the old prefix. Until the writer gets another
    /// turn, reserve at least its refused first chunk without changing file facts.
    pub(super) fn write_budget(&self, row: &DlRecord) -> (Option<u64>, u64) {
        match self.live.get(&row.id).and_then(|l| l.restart_floor) {
            Some(bytes) => (Some(row.size.unwrap_or(0).max(bytes)), 0),
            None => (row.size, row.held),
        }
    }
}

impl Downloads {
    // ---- state changes ------------------------------------------------------------------------------------------

    /// The blocking tags that apply to one download, after its "Resume anyway" exemption.
    pub(super) fn blocked_for(&self, id: &str) -> Vec<String> {
        let allowed = self.inner.lock().records.get(id).map(|r| r.allowed_anyway).unwrap_or(false);
        effective_blocked(allowed, &self.blocked.lock())
    }

    pub(super) fn gov_allows_for(&self, id: &str) -> bool {
        self.blocked_for(id).is_empty()
    }

    /// The tag a new or retried download pauses for: the most user-actionable one (`top_block`).
    pub(super) fn first_block(&self) -> Option<String> {
        top_block(&self.blocked.lock()).cloned()
    }

    /// Free and total bytes of the volume holding `folder` (`space_at`).
    pub(super) fn space_of(&self, folder: &Path) -> Option<Space> {
        #[cfg(test)]
        if let Some(s) = *self.space_test.lock() {
            return Some(s);
        }
        space_at(folder)
    }

    /// Total bytes of the volume a stream's size estimate is checked against (`plan::usable_est`): the download folder
    /// Kotlin hands Rust (the default folder, a direct SAF path, or staging), which is the folder the app's
    /// `getFreeSpace` reads its `totalBytes` from, so the app's `usableEstimate` and the engine drop the same
    /// estimates. In staging mode that is the staging volume: Rust never sees the SAF target. Read off the async
    /// workers (`block_in_place`), since statvfs can wait on a slow card.
    pub(super) fn estimate_volume_total(&self) -> Option<u64> {
        tokio::task::block_in_place(|| self.space_of(&self.default_dir)).map(|s| s.total)
    }

    /// Resume admission for one download (`rules::resume_room`): what it still has to write, plus what the transfers
    /// writing on its volume now or next still need (`others_need`), must leave the storage guard's reserve free on its
    /// folder's volume, the one the guard reads too. While the guard's `storage_full` tag holds, the guard's release
    /// level counts instead, so the two agree. The caller holds `admission()` until it has written the outcome.
    pub(super) fn resume_admission(&self, id: &str) -> Admitted {
        let (folder, size, held, binding) = {
            let inner = self.inner.lock();
            let Some(row) = inner.records.get(id) else { return Admitted::GO };
            let (size, held) = inner.write_budget(row);
            (PathBuf::from(&row.folder), size, held, row.delivery_tree.clone())
        };
        self.writer_admission(id, &folder, size, held, binding.as_deref())
    }

    /// Also used before restarting over an existing file. Only bytes the writer
    /// will reuse count against the local need, never against the published copy.
    pub(super) fn writer_admission(
        &self, id: &str, folder: &Path, size: Option<u64>, held: u64, binding: Option<&str>,
    ) -> Admitted {
        let guard = self.blocked.lock().iter().any(|t| t == crate::scheduler::TAG_STORAGE_FULL);
        let target = self.download_target(binding);
        let others = self.others_need(folder, Some(id), target.as_ref());
        self.resume_bound(folder, size, held, others, guard, target.as_ref())
    }

    /// The resume admission's lock (see the `admission` field). Never taken while holding the download list's lock.
    pub(crate) fn admission(&self) -> parking_lot::MutexGuard<'_, ()> {
        self.admission.lock()
    }

    #[cfg(test)]
    pub fn set_target_free(self: &Arc<Self>, bytes: i64) {
        self.set_target_spaces(bytes, HashMap::new());
    }

    #[cfg(test)]
    pub(super) fn set_target_spaces(self: &Arc<Self>, bytes: i64, free: HashMap<String, i64>) {
        self.set_target_snapshot(bytes, TargetSpaces { free, ..Default::default() });
    }

    /// Keep drive identities and figures stable across debt calculation and admission.
    pub fn set_target_snapshot(self: &Arc<Self>, bytes: i64, picked: TargetSpaces) {
        let changed = {
            let _guard = self.admission();
            let mut last = self.targets.lock();
            let changed = *last != picked;
            *last = picked;
            (bytes != -3 && self.target_free.swap(bytes, Ordering::SeqCst) != bytes) || changed
        };
        if changed {
            self.pump();
        }
    }

    /// `nativeSetRetrying`: the ids of the downloads with an automatic retry scheduled now, replacing the last list.
    pub fn set_retrying(&self, ids: impl IntoIterator<Item = String>) {
        *self.retrying.lock() = ids.into_iter().collect();
    }

    /// Lets the resume admission of a link download count the torrents that will write soon (the engine sets it once).
    pub(crate) fn set_torrent_writers(&self, f: Box<dyn Fn() -> Vec<Writer> + Send + Sync>) {
        let _ = self.torrent_writers.set(f);
    }

    /// The binding belongs to Staging/.picked/<id>, or Staging/.debrid/<id> for a debrid job's own folder, including
    /// nested torrent output folders.
    pub(crate) fn picked_root(folder: &Path) -> Option<&Path> {
        folder.ancestors().find(|root| {
            root.parent().is_some_and(|p| p.ends_with("Staging/.picked") || p.ends_with("Staging/.debrid"))
        })
    }

    /// Why storage holds a download: the folder it saves to can't be reached (the SD card is out), or there is no room.
    /// Both leave no free bytes to count, and only one of them is helped by freeing up space.
    pub(super) fn storage_tag(&self, r: &DlRecord, tag: Option<&str>) -> String {
        // Before Kotlin's first figures nothing is known about any folder.
        let measured = self.targets.lock().staging.is_some();
        let folder = Path::new(&r.folder);
        let free = self.download_target(r.delivery_tree.as_deref()).map(|(_, free)| free).or_else(|| self.target_figure(folder));
        if (measured && free == Some(TARGET_UNKNOWN)) || card_is_out(folder) {
            return crate::scheduler::HEALTH_STORAGE_UNAVAILABLE.to_string();
        }
        storage_pause_tag(tag, None)
    }

    /// The tag and the reason of a storage pause. `closed`: Android refuses new files in its folder.
    pub(super) fn note_storage_hold(&self, r: &mut DlRecord, tag: Option<&str>, closed: bool) {
        if closed {
            r.paused_tag = Some(crate::scheduler::HEALTH_STORAGE_UNAVAILABLE.to_string());
            r.error = Some(access_off_info());
            return;
        }
        if waits_for_access(r) {
            r.error = None;
        }
        r.paused_tag = Some(self.storage_tag(r, tag));
    }

    /// Picked roots override the default, including when Settings changes during a pause.
    pub(crate) fn target_bytes(&self, folder: &Path) -> Option<u64> {
        match self.target_figure(folder)? {
            TARGET_UNKNOWN => Some(0),
            n => u64::try_from(n).ok(),
        }
    }

    fn target_figure(&self, folder: &Path) -> Option<i64> {
        let targets = self.targets.lock();
        if let Some(root) = Self::picked_root(folder) {
            return Some(targets.free.get(root.to_string_lossy().as_ref()).copied().unwrap_or(TARGET_UNKNOWN));
        }
        self.staged_figure(folder, &targets)
    }

    /// The figure of the copy that ordinary staged downloads still owe. Without one of its own it is the default's.
    fn staged_figure(&self, folder: &Path, targets: &TargetSpaces) -> Option<i64> {
        let staged = targets.staging.as_ref().is_some_and(|root| folder.starts_with(root));
        targets
            .staging_free
            .filter(|_| staged)
            .or_else(|| folder.starts_with(&self.default_dir).then(|| self.target_free.load(Ordering::SeqCst)))
    }

    fn copy_drive<'a>(&self, folder: &Path, targets: &'a TargetSpaces) -> Option<&'a str> {
        let key = if let Some(root) = Self::picked_root(folder) {
            root.to_str()?
        } else if self.staged_figure(folder, targets).is_some_and(|free| free >= 0) {
            ""
        } else {
            return None;
        };
        targets.drives.get(key).map(String::as_str)
    }

    /// Android primary external storage and private data share the internal drive.
    fn local_drive(folder: &Path) -> Option<&str> {
        let path = folder.to_str()?;
        if Self::picked_root(folder).is_some() || folder.starts_with("/data") || folder.starts_with("/sdcard") {
            return Some("internal");
        }
        match path.strip_prefix("/storage/").or_else(|| path.strip_prefix("/mnt/media_rw/"))?.split('/').next()? {
            "emulated" | "self" => Some("internal"),
            drive => Some(drive),
        }
    }

    pub(crate) fn staged_folder(&self, folder: &Path) -> bool {
        Self::picked_root(folder).is_some()
            || self.targets.lock().staging.as_ref().is_some_and(|root| folder.starts_with(root))
    }

    /// The receipt pins both the destination and its measurement across Settings changes.
    pub(crate) fn reopened_target(&self, id: &str, folder: &Path) -> Option<(String, i64)> {
        let targets = self.targets.lock();
        let key = format!("{id}|{}", folder.display());
        let drive = targets.reopened.get(&key)?;
        Some((drive.clone(), targets.reopened_free.get(&key).copied().unwrap_or(TARGET_UNKNOWN)))
    }

    /// A confirmed link can outlive both the staging default and the native session.
    pub(super) fn download_target(&self, binding: Option<&str>) -> Option<(String, i64)> {
        let key = format!("download:{}", binding?);
        let targets = self.targets.lock();
        let drive = targets.drives.get(&key).cloned().unwrap_or_default();
        let free = targets.free.get(&key).copied().unwrap_or(TARGET_UNKNOWN);
        Some((drive, free))
    }

    #[cfg(test)]
    pub(crate) fn resume_at(
        &self, folder: &Path, size: Option<u64>, held: u64, others: (u64, u64), guard: bool,
    ) -> Admitted {
        self.resume_bound(folder, size, held, others, guard, None)
    }

    /// The phone and the copy destination have different debts. A blocked volume
    /// is attributable to other writers only when the transfer alone fits both.
    pub(crate) fn resume_bound(
        &self, folder: &Path, size: Option<u64>, held: u64, others: (u64, u64), guard: bool,
        bound: Option<&(String, i64)>,
    ) -> Admitted {
        let local = self.space_of(folder).or_else(|| Self::picked_root(folder).map(|_| Space { free: 0, total: 0 }));
        let phone = resume_room(size, held, others.0, local, guard);
        let free = match bound {
            Some((_, TARGET_UNKNOWN)) => Some(0),
            Some((_, bytes)) => u64::try_from(*bytes).ok(),
            None => self.target_bytes(folder),
        };
        let Some(free) = free else { return phone };
        let target = Space { free, total: local.map_or(0, |s| s.total) };
        let shared_volume = bound.map_or_else(
            || self.copy_drive(folder, &self.targets.lock()) == Some("internal"),
            |(drive, _)| drive == "internal",
        );
        if shared_volume {
            // Staging lives on primary storage. Its bytes coexist with the complete published file.
            let need = size.map(|z| z.saturating_add(z.saturating_sub(held)));
            let shared = Space { free: local.map_or(free, |s| s.free.min(free)), ..target };
            return resume_room(need, 0, others.0.saturating_add(others.1), Some(shared), guard);
        }
        let card = resume_room(size, 0, others.1, Some(target), guard);
        let held = phone.held || card.held;
        Admitted { held, for_others: held && (!phone.held || phone.for_others) && (!card.held || card.for_others) }
    }

    /// Only Android has the publication receipts. A finished row without one still owes
    /// the complete copy, even when stopped, outside the download slots or just restored.
    pub(crate) fn pending_copy_drive(&self, id: &str, folder: &Path, tree: Option<&str>) -> Option<String> {
        let targets = self.targets.lock();
        let root = Self::picked_root(folder);
        if tree.is_none() && root.is_none() && !targets.staging.as_ref().is_some_and(|dir| folder.starts_with(dir)) {
            return None;
        }
        let key = format!("{id}|{}", folder.display());
        if targets.published.contains(&key) {
            return None;
        }
        let confirmed = tree.map(|key| format!("download:{key}"));
        let binding = confirmed.as_deref().or_else(|| root.and_then(Path::to_str)).unwrap_or("");
        let reopened = targets.reopened.get(&key);
        let refusal = if reopened.is_some() {
            format!("{id}|expanded:{}", folder.display())
        } else {
            format!("{id}|{binding}")
        };
        if targets.rejected.contains(&refusal) {
            return None;
        }
        Some(reopened.or_else(|| targets.drives.get(binding)).cloned().unwrap_or_default())
    }

    /// The link downloads that will write soon, with local and destination debts, leaving out `exclude`: the ones
    /// writing now or with an automatic retry scheduled (`writes_on_its_own`, `nativeSetRetrying`), and the queued ones that take the slots free now,
    /// oldest first, as the governance pass starts them. A queued one past the slot limit, and one a rule other than
    /// storage holds (Wi-Fi only, a schedule, battery), write nothing until a slot frees or the rule clears, which may
    /// be never: counting them would hold every resume on the volume back that long. When one starts later the
    /// storage guard catches it. One paused by you or for storage goes through the resume admission itself. One the
    /// engine's startup hold pauses counts like a queued one: it was running when the app closed, and the hold's
    /// lift rechecks staged destinations. An unknown size counts as nothing.
    pub(crate) fn writer_rows(&self, exclude: Option<&str>) -> Vec<Writer> {
        let blocked = self.blocked.lock().clone();
        let retrying = self.retrying.lock().clone();
        let inner = self.inner.lock();
        let need = |r: &DlRecord| {
            let folder = PathBuf::from(&r.folder);
            let pinned = self.download_target(r.delivery_tree.as_deref());
            let (size, held) = inner.write_budget(r);
            let size = size.unwrap_or(0);
            // Keep charging a legacy staged file to its delivery drive even when the default writes directly.
            let pending_drive = match pinned {
                Some((drive, _)) => Some(drive),
                None => self.pending_copy_drive(&format!("dl:{}", r.id), &folder, None).filter(|drive| !drive.is_empty()),
            };
            // Without a confirmed drive identity we cannot assign its copy debt to a measured volume.
            let total = if pending_drive.as_deref() == Some("") { 0 } else { size };
            Writer {
                pending_drive,
                folder,
                remaining: size.saturating_sub(held),
                total,
            }
        };
        let mut rows = Vec::new();
        let mut queued: Vec<&DlRecord> = Vec::new();
        // The queue pump admits in order. A later slot must not reserve space ahead of the head.
        let starting_head = exclude.and_then(|id| inner.records.get(id)).is_some_and(|r| r.state == State::Queued);
        for r in inner.records.values().filter(|r| Some(r.id.as_str()) != exclude) {
            if matches!(r.state, State::Finished | State::Verifying) {
                let copy = self.pending_copy_drive(&format!("dl:{}", r.id), Path::new(&r.folder), r.delivery_tree.as_deref());
                if let Some(drive) = copy {
                    rows.push(Writer { remaining: 0, pending_drive: Some(drive), ..need(r) });
                }
            } else if writes_on_its_own(r.state, r.status, retrying.contains(&r.id)) {
                rows.push(need(r));
            } else if !starting_head && r.state == State::Queued && effective_blocked(r.allowed_anyway, &blocked).is_empty() {
                // A queued one a rule still blocks is paused for it by the governance pass, not started.
                queued.push(r);
            } else if matches!(r.state, State::Paused(_)) && r.paused_tag.as_deref() == Some(crate::engine::STARTUP_HOLD) {
                queued.push(r);
            }
        }
        queued.sort_by(|a, b| (a.added_at, &a.id).cmp(&(b.added_at, &b.id)));
        let max = self.max_active.load(Ordering::Relaxed);
        let free = if max == 0 { usize::MAX } else { (max as usize).saturating_sub(Self::active_count(&inner)) };
        rows.extend(queued.into_iter().take(free).map(need));
        rows.retain(|row| row.total > 0 || row.remaining > 0);
        rows
    }

    /// The torrents that will write soon (`set_torrent_writers`), as rows like [`Self::writer_rows`].
    pub(super) fn torrent_rows(&self) -> Vec<Writer> {
        self.torrent_writers.get().map(|f| f()).unwrap_or_default()
    }

    /// Every transfer writing on `folder`'s volume now or next: link downloads and torrents.
    pub(super) fn others_need(&self, folder: &Path, exclude: Option<&str>, bound: Option<&(String, i64)>) -> (u64, u64) {
        self.bound_debt(folder, self.writer_rows(exclude).iter().chain(self.torrent_rows().iter()), bound)
    }

    /// Charge each pending write and each complete copy once to the physical volume that receives it.
    #[cfg(test)]
    pub(crate) fn writer_debt<'a>(&self, folder: &Path, rows: impl Iterator<Item = &'a Writer>) -> (u64, u64) {
        self.bound_debt(folder, rows, None)
    }

    pub(crate) fn bound_debt<'a>(
        &self, folder: &Path, rows: impl Iterator<Item = &'a Writer>, bound: Option<&(String, i64)>,
    ) -> (u64, u64) {
        let targets = self.targets.lock();
        let destination = bound.map(|(drive, _)| drive.as_str()).or_else(|| self.copy_drive(folder, &targets));
        let own = Self::local_drive(folder).or(destination.map(|_| "internal"));
        let root = Self::picked_root(folder);
        let mut local = 0u64;
        let mut target = 0u64;
        for row in rows {
            if let Some(drive) = &row.pending_drive {
                // A selection with a fixed copy drive still writes its missing bytes to private staging.
                if own == Some("internal") || (own.is_none() && same_volume(&row.folder, folder)) {
                    local = local.saturating_add(row.remaining);
                } else if destination == Some("internal") {
                    target = target.saturating_add(row.remaining);
                }
                // Shared staging and destination consume the same budget. Charge the copy once.
                if drive.is_empty() || own.is_some_and(|d| d.eq_ignore_ascii_case(drive)) {
                    local = local.saturating_add(row.total);
                }
                if destination != own && (drive.is_empty() || destination.is_some_and(|d| d.eq_ignore_ascii_case(drive))) {
                    target = target.saturating_add(row.total);
                }
                continue;
            }
            let drive = Self::local_drive(&row.folder);
            let copy = self.copy_drive(&row.folder, &targets);
            let writes_here = match (own, drive) {
                (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
                _ => same_volume(&row.folder, folder),
            };
            if writes_here {
                local = local.saturating_add(row.remaining);
            } else if drive.zip(destination).is_some_and(|(a, b)| a.eq_ignore_ascii_case(b)) {
                target = target.saturating_add(row.remaining);
            }
            let same_binding = Self::picked_root(&row.folder) == root
                && (root.is_some() || row.folder.starts_with(&self.default_dir));
            if destination.map_or(same_binding, |drive| Some(drive) == copy) {
                target = target.saturating_add(row.total);
            } else if own.zip(copy).is_some_and(|(a, b)| a.eq_ignore_ascii_case(b)) {
                local = local.saturating_add(row.total);
            }
        }
        (local, target)
    }

    pub(super) fn is_offline(&self) -> bool {
        self.blocked.lock().iter().any(|t| t == OFFLINE_TAG)
    }

    fn debrid_records<'a>(inner: &'a Inner, job_id: &'a str) -> impl Iterator<Item = &'a DlRecord> {
        inner.records.values().filter(move |rec| {
            rec.debrid_job_id.as_deref() == Some(job_id) && rec.state != State::Gone
        })
    }

    /// Recover a child still in the link store when the process died before the job saved its receipt.
    pub(crate) fn debrid_children(&self, job_id: &str) -> Vec<crate::debrid::machine::Child> {
        Self::debrid_records(&self.inner.lock(), job_id).map(|rec| crate::debrid::machine::Child {
            file_key: rec.file_key.clone().unwrap_or_default(),
            download_id: rec.id.clone(),
            transfer_instance: rec.debrid_owner_instance.clone(),
        }).collect()
    }

    pub(crate) fn debrid_child_instances(&self, job_id: &str) -> BTreeMap<String, Option<String>> {
        Self::debrid_records(&self.inner.lock(), job_id)
            .map(|rec| (rec.id.clone(), rec.transfer_instance.clone())).collect()
    }

    /// Unties downloads from debrid jobs that no longer exist: every download whose job id `keep` rejects. Such a
    /// download would otherwise wait for a fresh link that no job will ever fetch, with "Paste new link" hidden. Once
    /// untied it is an ordinary link download; its link stays secret (never saved or logged in full). Returns how many
    /// changed.
    pub fn release_debrid_children(&self, keep: &dyn Fn(&str) -> bool) -> usize {
        let n = {
            let mut inner = self.inner.lock();
            let mut n = 0;
            for r in inner.records.values_mut() {
                if r.debrid_job_id.as_deref().map(|j| !keep(j)).unwrap_or(false) {
                    r.debrid_batch_id = r.debrid_job_id.take();
                    r.debrid_owner_instance = None;
                    r.file_key = None;
                    n += 1;
                }
            }
            n
        };
        if n > 0 {
            self.save();
        }
        n
    }

    pub fn network_blocked(&self) -> bool {
        blocks_network(&self.blocked.lock())
    }

    pub(super) fn active_count(inner: &Inner) -> usize {
        inner.records.values().filter(|r| r.state == State::Downloading).count()
    }

    /// Starts the probe or the transfer of one download in place of the task it has now. The caller holds the list's
    /// lock, so the handle is stored before the new task can change anything. Neither waits here for the old task: the
    /// new one does (`Live::turn`).
    pub(super) fn start_task(self: &Arc<Self>, live: &mut Live, id: &str, probe: bool) {
        self.start_with_body(live, id, probe, None);
    }

    fn start_with_body(self: &Arc<Self>, live: &mut Live, id: &str, probe: bool, body: ProbeBody) {
        live.opening = !probe;
        let (me, id, turn) = (self.clone(), id.to_string(), live.turn.clone());
        let jh = self.handle.spawn(async move {
            // A server that refused the previous split itself can leave a Retry-After on this network. A pause can
            // cancel this wait too, so keep the deadline in Live and release the turn while asleep. Refusals of one
            // connection too many don't wait here: they stay in Live and the next split takes them over.
            let held = loop {
                let held = turn.lock().await;
                let wait = me.update(&id, |rec, live| {
                    let (source, deadline) = live.split_deadline.as_ref()?;
                    if deadline.spent() {
                        live.split_deadline = None;
                        return None;
                    }
                    (deadline.pending() && *source == target_key(&rec.url)).then(|| deadline.clone())
                });
                let Some(Some(deadline)) = wait else { break held };
                drop(held);
                deadline.wait().await;
            };
            // The transfer reads its offset from the sidecar, so a stop that isn't in it yet goes there first. The run
            // before this one may have opened its part after `opening` was set above, and said so. It has ended now, and
            // this one has opened nothing yet.
            // However slow the card is, waiting costs nothing: this transfer's own bytes have to get past the same sync.
            let stop_open = me.update(&id, |_, live| {
                live.opening = !probe;
                live.stopped.is_some()
            });
            if stop_open == Some(true) {
                let (d, of) = (me.clone(), id.clone());
                let _ = tokio::task::spawn_blocking(move || d.save_stop(&of)).await;
            }
            if probe {
                me.run_probe(id).await;
                return;
            }
            me.clone().transfer_with_body(id.clone(), body).await;
            drop(held);
            // Its slot is free now, so the next waiting download starts here and not at the engine's next pass, up to a
            // second later. On the blocking pool, like that pass, which reads the free space. Not after storage stopped
            // this one: a pass lets it go as soon as the free space looks fine, also when a write or a sync has just
            // failed, and it would stop and start again without a break.
            if me.state_of(&id) != Some(State::Paused(PauseReason::Storage)) {
                tokio::task::spawn_blocking(move || me.pump());
            }
        });
        if let Some(old) = live.task.replace(jh) {
            old.abort();
        }
    }

    /// Runs the machine for one download and executes the effects that need the whole list.
    pub(super) fn dispatch(self: &Arc<Self>, id: &str, ev: Event) -> (State, Vec<Effect>) {
        self.dispatch_inner(id, ev, None, None)
    }

    pub(super) fn dispatch_tagged(self: &Arc<Self>, id: &str, ev: Event, tag: Option<&str>) -> (State, Vec<Effect>) {
        self.dispatch_inner(id, ev, tag, None)
    }

    /// `dispatch_tagged` for a rule, offline or a missing room that stops a download. One added to wait for you
    /// (`start_paused`) is paused as paused by you instead, `by_you` being that event for the state it is in, and
    /// loses the wait in the same lock. Paused for the rule with the wait still set, the rule's clearing would queue it
    /// and it would download without a tap.
    pub(super) fn dispatch_blocked(
        self: &Arc<Self>,
        id: &str,
        ev: Event,
        by_you: Event,
        tag: Option<&str>,
    ) -> (State, Vec<Effect>) {
        self.dispatch_if(id, tag, None, |rec, _| Some(block_event(rec, ev, by_you))).unwrap_or((State::Gone, vec![]))
    }

    pub(super) fn dispatch_inner(self: &Arc<Self>, id: &str, ev: Event, tag: Option<&str>, err_msg: Option<&str>) -> (State, Vec<Effect>) {
        self.dispatch_if(id, tag, err_msg, |_, _| Some(ev)).unwrap_or((State::Gone, vec![]))
    }

    /// Runs `prepare` and the machine step it asks for under one lock, so nothing (a Resume, a pass of the queue) can
    /// slip between a change to the record and its transition. `prepare` returns the event to step, or None to leave
    /// the record as it found it; the result is None then, and when the record is gone.
    pub(super) fn dispatch_if(
        self: &Arc<Self>,
        id: &str,
        tag: Option<&str>,
        err_msg: Option<&str>,
        prepare: impl FnOnce(&mut DlRecord, &mut Live) -> Option<Event>,
    ) -> Option<(State, Vec<Effect>)> {
        self.dispatch_guarded(id, tag, err_msg, |_| true, prepare)
    }

    /// Resolve cross-record preconditions before the mutable borrow, under the same lock as the step.
    pub(super) fn dispatch_guarded(
        self: &Arc<Self>,
        id: &str,
        tag: Option<&str>,
        err_msg: Option<&str>,
        accepts: impl FnOnce(&Inner) -> bool,
        prepare: impl FnOnce(&mut DlRecord, &mut Live) -> Option<Event>,
    ) -> Option<(State, Vec<Effect>)> {
        let (state, effects, changed, _) = self.step_unsaved(id, tag, err_msg, accepts, prepare)?;
        if changed {
            self.save();
        }
        Some((state, effects))
    }

    /// Apply the machine's state to a record. Download again uses a copy until its first save succeeds.
    pub(super) fn set_record_state(&self, rec: &mut DlRecord, next: State, tag: Option<&str>, access_off: bool) {
        let before = rec.state;
        rec.state = next;
        match next {
            State::Paused(PauseReason::User) => rec.paused_tag = Some("user".to_string()),
            State::Paused(PauseReason::Storage) => {
                let closed = access_off || crate::folder_access::must_wait_lately(Path::new(&rec.folder));
                self.note_storage_hold(rec, tag, closed);
            }
            State::Paused(_) => {
                if before != next || tag.is_some() {
                    rec.paused_tag = tag.map(str::to_string).or_else(|| rec.paused_tag.clone());
                }
            }
            _ => rec.paused_tag = None,
        }
        if matches!(next, State::Downloading | State::Queued | State::Resolving | State::Verifying | State::Finished) {
            rec.error = None;
            rec.page_on_resume = false;
            rec.unproven_whole = false;
        }
    }

    /// `dispatch_guarded` without its save, and whether the list has one owed. Only for a rule pass, which moves many
    /// downloads and saves once at its end (`govern.rs`): what it decides, the next start decides again. Anything else
    /// has to be on disk before it goes on, or before it answers.
    pub(super) fn step_unsaved(
        self: &Arc<Self>,
        id: &str,
        tag: Option<&str>,
        err_msg: Option<&str>,
        accepts: impl FnOnce(&Inner) -> bool,
        prepare: impl FnOnce(&mut DlRecord, &mut Live) -> Option<Event>,
    ) -> Option<(State, Vec<Effect>, bool, bool)> {
        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        if !accepts(inner) {
            return None;
        }
        self.step_locked(inner, id, tag, err_msg, prepare)
    }

    /// Checked removal keeps the records locked from the snapshot through the transition.
    pub(super) fn step_locked(
        self: &Arc<Self>,
        inner: &mut Inner,
        id: &str,
        tag: Option<&str>,
        err_msg: Option<&str>,
        prepare: impl FnOnce(&mut DlRecord, &mut Live) -> Option<Event>,
    ) -> Option<(State, Vec<Effect>, bool, bool)> {
        self.step_with_body(inner, id, tag, err_msg, None, prepare)
    }

    /// Only the task that probed may hand the response to its immediate successor.
    /// Queues, pauses and refusals drop the body without saving it on the record.
    pub(super) fn admit_probe(self: &Arc<Self>, id: &str, ev: Event, body: ProbeBody) -> (State, Vec<Effect>) {
        let Some(response) = body else { return self.dispatch(id, ev) };
        let owner = tokio::task::id();
        let result = self.step_with_body(&mut self.inner.lock(), id, None, None, Some(response), |rec, live| {
            (rec.state == State::Resolving && live.task.as_ref().is_some_and(|task| task.id() == owner)).then_some(ev)
        });
        let Some((state, effects, changed, _)) = result else { return (State::Gone, vec![]) };
        if changed { self.save(); }
        (state, effects)
    }

    fn step_with_body(
        self: &Arc<Self>,
        inner: &mut Inner,
        id: &str,
        tag: Option<&str>,
        err_msg: Option<&str>,
        mut body: ProbeBody,
        prepare: impl FnOnce(&mut DlRecord, &mut Live) -> Option<Event>,
    ) -> Option<(State, Vec<Effect>, bool, bool)> {
        let (before, ev) = {
            let rec = inner.records.get_mut(id)?;
            let live = inner.live.entry(id.to_string()).or_default();
            let ev = prepare(rec, live)?;
            // The access can go at any moment: a refused open, rename or write then holds the download and doesn't fail it.
            // The list is locked here, so a folder tried a moment ago is not tried again.
            let folder = Path::new(&rec.folder);
            let ev = match ev {
                // With the card out the same write fails as refused, as missing or with an error of its own, by the moment.
                Event::Eacces | Event::StorageGone | Event::MuxFailed | Event::Transient { .. } if card_is_out(folder) => Event::CardOut,
                Event::Eacces | Event::StorageGone | Event::MuxFailed
                    if crate::folder_access::must_wait_lately(folder) || own_part_refused(folder, &rec.name) => Event::AccessOff,
                ev => ev,
            };
            live.sidecar_changed();
            (rec.state, ev)
        };
        let (next, effects) = step(before, ev);
        let reserved = if effects.contains(&Effect::RenamePart) {
            self.reserved_names(inner, Path::new(&inner.records.get(id)?.folder), Some(id))
        } else {
            duplicates::ReservedNames::new()
        };
        let rec = inner.records.get_mut(id)?;
        let live = inner.live.entry(id.to_string()).or_default();
        if (waits_for_access(rec) || ev == Event::CardOut) && next != before {
            rec.error = None;
        }
        // Audio-extraction downloads always hold in Verifying with mux_needed = true until Kotlin finishes or removes them.
        if rec.extract_audio && next == State::Verifying {
            rec.mux_needed = true;
            // Only on the way in: an event that leaves a running conversion in `Verifying` must not wipe its percent.
            if before != State::Verifying {
                rec.mux_progress = None;
            }
        }
        // Count what the stretch that is ending downloaded, before the effects touch `held`.
        account_leave(rec, live, before, self.metered.load(Ordering::Relaxed));

        self.set_record_state(rec, next, tag, ev == Event::AccessOff);
        if !matches!(next, State::Paused(_) | State::Queued) {
            live.restart_floor = None;
        }
        if next == State::Finished {
            rec.allowed_anyway = false;
        }
        // The server answered without giving the file, so the size the app showed before the add no longer holds.
        if rec.status.is_some() || rec.wait_for.is_some() || next == State::Error(DlError::NotAFile) {
            rec.seen_size = None;
        }
        match next {
            State::Error(e) => {
                // Kotlin always sends plain words here (`MuxRunner`): no room, a missing part, formats that don't fit.
                let told = err_msg.map(str::trim).filter(|s| !s.is_empty() && e == DlError::MuxFailed);
                let message = if let Some(m) = told {
                    m.to_string()
                } else if e == DlError::MuxFailed && rec.extract_audio {
                    "Couldn't take the sound from this video. Try again.".to_string()
                } else {
                    error_message(e, rec.status)
                };
                rec.error = Some(DlErrInfo {
                    code: e.as_str().to_string(),
                    message,
                    http_status: if e == DlError::HttpStatus { rec.status } else { None },
                });
            }
            State::NeedsLink => {
                rec.asks_password = rec.status == Some(401) && live.asked_password.get();
                rec.error = Some(needs_link_info(rec.status, rec.needs_login, rec.link_login, rec.from_read, rec.page_on_resume));
                if let Some(why) = rec.wait_for {
                    rec.error = Some(why.info(rec.status));
                }
            }
            _ => {}
        }
        // Whatever leaves the wait for a link (a pause, an error, a removal path) ends what the wait was about. The pause
        // kept from before a restart (`resume_paused`) goes too: a new link has turned it into the `start_paused` hold in
        // this same step, before the transition, and any other way out (Start over, another file) is your own, so a
        // later wait must not pause it again.
        if before == State::NeedsLink && next != State::NeedsLink {
            rec.page_on_resume = false;
            rec.unproven_whole = false;
            rec.resume_paused = false;
            rec.wait_for = None;
            rec.asks_password = false;
        }
        if next == State::Downloading && before != State::Downloading {
            rec.queued = false;
            live.bps = 0;
        }
        // A saved password lasts only as long as the download it was unlocked for (`specs/link-downloads/SignIn.tla`).
        if matches!(next, State::Finished | State::NeedsLink | State::Gone) {
            live.sign_in = None;
        }
        if before != State::Resolving || next != State::Downloading {
            live.probed_stream = None;
        }
        if next != State::Downloading {
            live.bps = 0;
            live.stalled = false;
        }

        let mut files_confirmed = true;
        for e in &effects {
            match e {
                Effect::Probe => {
                    rec.status = None;
                    rec.error = None;
                    rec.page_on_resume = false;
                    rec.unproven_whole = false;
                    self.start_task(live, id, true);
                }
                Effect::StartSegments => {
                    live.attempts = 0;
                    live.denied = 0;
                    live.stalls = 0;
                    live.stalled = false;
                    rec.notice = None;
                    self.start_with_body(live, id, false, body.take());
                }
                Effect::CancelTasks => {
                    if let Some(t) = live.task.take() {
                        t.abort();
                    }
                }
                Effect::FlushSidecar => self.note_stop(rec, live, id),
                Effect::Notice(Notice::ServerSentWholeFile) => rec.notice = Some(WHOLE_FILE_NOTICE.to_string()),
                Effect::Notice(Notice::DiskFull) => rec.notice = None,
                Effect::RenamePart => {
                    if let Err(msg) = files::finish_files_reserved(rec, &reserved) {
                        warn!("could not finish the download: {msg}");
                        if crate::folder_access::must_wait(Path::new(&rec.folder)) {
                            rec.state = State::Paused(PauseReason::Storage);
                            self.note_storage_hold(rec, None, true);
                            continue;
                        }
                        rec.state = State::Error(DlError::Permission);
                        rec.error = Some(DlErrInfo {
                            code: DlError::Permission.as_str().to_string(),
                            message: error_message(DlError::Permission, None),
                            http_status: None,
                        });
                    }
                }
                Effect::DeletePartIf(delete) => {
                    files_confirmed = delete_files(rec, *delete, before == State::Finished);
                }
                _ => {}
            }
        }

        account_settle(rec, live, now_secs());
        let final_state = rec.state;
        // HashOk alone is insufficient: the final rename or mux can still fail.
        // A debrid child is a delivered file. Its parent and temporary parts never count.
        if final_state == State::Finished && before != State::Finished {
            inner.news_dirty |= inner.news.finish(id, &self.staging, &self.session_dir, Path::new(&rec.folder));
        }
        if final_state == State::Gone {
            inner.news.remove(id);
            inner.news_dirty = true;
            inner.records.remove(id);
            inner.live.remove(id);
        }
        let changed = before != next || !effects.is_empty();
        Some((final_state, effects, changed, files_confirmed))
    }

    pub(super) fn update<R>(&self, id: &str, f: impl FnOnce(&mut DlRecord, &mut Live) -> R) -> Option<R> {
        let mut guard = self.inner.lock();
        let inner = &mut *guard;
        let rec = inner.records.get_mut(id)?;
        let live = match inner.live.get_mut(id) {
            Some(live) => live,
            None => inner.live.entry(id.to_string()).or_default(),
        };
        Some(f(rec, live))
    }

    /// `update` for a change that writes or deletes the download's sidecar outside the machine (the shutdown, a
    /// restart from 0): a periodic write staged before it must not land after it (`save_side`).
    pub(super) fn update_side<R>(&self, id: &str, f: impl FnOnce(&mut DlRecord, &mut Live) -> R) -> Option<R> {
        self.update(id, |rec, live| {
            live.sidecar_changed();
            live.stopped = None;
            f(rec, live)
        })
    }

    /// Notes where a transfer that stops now stands. Its sidecar is written on a thread of its own, since the sync before
    /// it can take seconds on a slow card, and the caller holds the list's lock. A stop still open stays as it is: no
    /// transfer has run since, as `start_task` settles it first.
    fn note_stop(self: &Arc<Self>, rec: &DlRecord, live: &mut Live, id: &str) {
        if live.stopped.is_some() {
            return;
        }
        live.stopped = stopped_at(rec, live);
        if live.stopped.is_some() {
            let (me, id) = (self.clone(), id.to_string());
            self.handle.spawn_blocking(move || me.save_stop(&id));
        }
    }

    /// Runs one sync of the download's part file. A power cut loses bytes that were only written, so no position is saved
    /// and no file is finished before this. A failed sync is told once: Android drops the bytes it couldn't write, and the
    /// next sync reports nothing though they are gone. So after a failure every later sync here fails too, until
    /// `transfer` has gone back to the resume record, which claims none of those bytes. The error is the event the
    /// download stops with. Blocking, for as long as the card takes, with the list unlocked.
    ///
    /// `Synced::NoSyncHere` is no failure: the file system has no sync, so no better answer will ever come, and stopping
    /// would only mean that no download can finish there. The file is finished, as any other app would, but no position is
    /// saved, since nothing says those bytes are on storage: a hole in a resumed file is worse than fetching it again.
    pub(super) fn sync_bytes(&self, id: &str, sync: impl Fn() -> io::Result<()>) -> Result<Synced, Event> {
        let gate = self.update(id, |_, live| live.sync_error.clone()).unwrap_or_default();
        let mut failed = gate.lock();
        if let Some(ev) = *failed {
            return Err(ev);
        }
        #[cfg(test)]
        let sync = || {
            if self.sync_unsupported_test.load(Ordering::Relaxed) {
                return Err(io::Error::from_raw_os_error(libc::EINVAL));
            }
            let code = self.sync_fails_test.lock().take();
            code.map_or_else(&sync, |code| Err(io::Error::from_raw_os_error(code)))
        };
        ask_sync(sync).map_err(|e| {
            let ev = storage_event(&e);
            *failed = Some(ev);
            ev
        })
    }

    /// Forgets a failed sync, for a transfer that has gone back to the resume record: whatever the sync lost is fetched
    /// and written again. Waits for a sync that still runs. With a stop open the count hasn't gone back (`claim_part`),
    /// so the note stays.
    pub(super) fn trust_syncs(&self, id: &str) {
        if let Some(gate) = self.update(id, |_, live| live.stopped.is_none().then(|| live.sync_error.clone())).flatten() {
            *gate.lock() = None;
        }
    }

    /// `sync_bytes` for a part no transfer has open. False when nothing past the resume record may be claimed.
    pub(super) fn sync_part(&self, id: &str, part: &Path) -> bool {
        open_to_sync(part).is_ok_and(|file| self.sync_bytes(id, || file.sync_data()) == Ok(Synced::OnStorage))
    }

    /// `note_stop` for a running transfer that is started again at once because the network changed. Called before
    /// `start_task` in the same lock: the new transfer reads its offset from the sidecar, and the last periodic write can be
    /// 2 s behind. With no place to note (a stream, a server that can't go on from the middle, a part not opened yet) the
    /// count stays, so a periodic write on its way still lands.
    pub(super) fn note_restart(self: &Arc<Self>, rec: &DlRecord, live: &mut Live, id: &str) {
        if live.stopped.is_some() || stopped_at(rec, live).is_none() {
            return;
        }
        live.sidecar_changed();
        self.note_stop(rec, live, id);
    }

    /// Writes the sidecar of a stopped download: the part file is synced, and only then is the position saved, both with
    /// the list unlocked. The rename runs under the lock, and only while the download still has this very stop: a
    /// removal, a new link or Start over has cleared it, and two calls for one stop (the pause's own and the resumed
    /// transfer's) land once. When the sync fails the older sidecar stays, which claims less. Blocking file IO.
    pub(super) fn save_stop(&self, id: &str) {
        let Some((at, rec)) = self.update(id, |rec, live| live.stopped.clone().map(|at| (at, rec.clone()))).flatten() else {
            return;
        };
        #[cfg(test)]
        {
            let hook = self.stop_sync_test.lock().take();
            if let Some(hook) = hook {
                hook();
            }
        }
        let folder = Path::new(&rec.folder);
        let path = sidecar_path(folder, &rec.name);
        let staged = self
            .sync_part(id, &part_path(folder, &rec.name))
            .then(|| stop_sidecar(&rec, &at, Sidecar::load(&path).as_ref()))
            .flatten()
            .and_then(|side| side.stage(&path).ok());
        #[cfg(test)]
        self.restart_gap();
        self.update(id, |rec, live| {
            if live.stopped.as_ref().is_some_and(|s| s.token == at.token) {
                live.stopped = None;
                // A kept copy goes on only from a record of its own, so anything else at that name stays.
                if let Some(staged) = staged.filter(|_| !rec.keep_started || Self::owned_checkpoint(rec).is_ok()) {
                    let _ = staged.commit();
                }
            }
        });
    }

    /// Waits until the downloads `concerns` picks have saved where they stopped, for a caller that compares their records on
    /// disk with the list. Each stop is already being saved by a thread of its own (`note_stop`), so nothing is synced here.
    /// On a card slower than `LOOKUP_SYNC_WAIT` the caller goes on with the older record. Blocks the calling thread.
    pub(super) fn await_stops(&self, concerns: impl Fn(&DlRecord) -> bool) {
        let until = Instant::now() + LOOKUP_SYNC_WAIT;
        let open = || {
            let inner = self.inner.lock();
            inner.records.values().any(|r| inner.live.get(&r.id).is_some_and(|live| live.stopped.is_some()) && concerns(r))
        };
        while open() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    pub(super) fn state_of(&self, id: &str) -> Option<State> {
        self.inner.lock().records.get(id).map(|r| r.state)
    }

    /// Starts a sidecar write that runs with the list unlocked: the download's sidecar count (`Live::side_epoch`), read
    /// with what the write needs from the record. Taken before the snapshot of the positions. None once it is gone.
    pub(super) fn side_ticket<R>(&self, id: &str, read: impl FnOnce(&DlRecord) -> R) -> Option<(u64, R)> {
        let guard = self.inner.lock();
        let rec = guard.records.get(id)?;
        Some((guard.live.get(id).map_or(0, |l| l.side_epoch), read(rec)))
    }

    /// Tests: runs `f` once, in the next sidecar write (a periodic one or a stop's), after its flush and before its
    /// rename.
    #[cfg(test)]
    pub(super) fn in_side_gap(&self, f: impl FnOnce() + Send + 'static) {
        *self.side_gap_test.lock() = Some(Box::new(f));
    }

    /// Writes a running download's sidecar. The write and its flush to the disk, which can take a long while on a busy
    /// phone, happen with no lock held, so snapshots, the governance pass and the other transfers never wait for the
    /// disk. Only the rename runs under the list lock, and only when the download is still there and nothing has written
    /// or deleted its sidecar since `ticket` (`Live::sidecar_changed`): a pause or the shutdown has written its own
    /// sidecar, a removal has deleted it, and neither may be undone by an older snapshot. A write that loses is dropped
    /// with its temp file; the next checkpoint retries it. Blocking file IO.
    pub(super) fn save_side(&self, id: &str, ticket: u64, side: &Sidecar, path: &Path) -> bool {
        matches!(self.put_side(id, ticket, side, path), Some(Ok(())))
    }

    /// `save_side` for a caller that has to know why nothing was saved: None when the write lost, else what storage said.
    pub(super) fn put_side(&self, id: &str, ticket: u64, side: &Sidecar, path: &Path) -> Option<io::Result<()>> {
        // Both periodic writers and split fallback publish their final offsets here.
        let (epoch, row) = self.side_ticket(id, Clone::clone)?;
        if epoch != ticket { return None; }
        let mut side = side.clone();
        if let Some(stamp) = Self::keep_stamp(&row, &side.segments) { side.origin = Some(stamp); }
        if !publication::describe(&row, &mut side) { return None; }
        let staged = match side.stage(path) {
            Ok(staged) => staged,
            Err(e) => return Some(Err(e)),
        };
        #[cfg(test)]
        self.restart_gap();
        let mut guard = self.inner.lock();
        if guard.live.get(id).map_or(0, |l| l.side_epoch) != ticket { return None; }
        let rec = guard.records.get_mut(id)?;
        let result = staged.commit();
        // A relink may accept exactly one old checkpoint. Only a successful
        // replacement makes the normal current-link identity authoritative.
        if result.is_ok() && side.stream.is_some() && rec.relinked_checkpoint.take().is_some() {
            rec.verified_stream_parts.clear();
            drop(guard);
            if !self.save() {
                return Some(Err(io::Error::other("Couldn't save the new stream checkpoint")));
            }
        }
        Some(result)
    }
}

/// The event for a rule that stops `rec`, taking the wait of one added to wait for you (`Downloads::dispatch_blocked`).
pub(super) fn block_event(rec: &mut DlRecord, ev: Event, by_you: Event) -> Event {
    if std::mem::take(&mut rec.start_paused) { by_you } else { ev }
}

/// HTTP statuses worth another try: the auto-retry (Kotlin `AutoRetry.RETRY_STATUSES`) tries a download that failed
/// with one again by itself, and the app's own count (`utils/admission.ts`) takes the same set.
pub(crate) const RETRY_STATUSES: [u16; 6] = [408, 429, 500, 502, 503, 504];

/// Is a link download writing now, or about to by itself? Resolving and downloading ones are, and so is one in an error
/// the auto-retry retries (a network error, a stall, or an HTTP status in [`RETRY_STATUSES`] (`status`)) while a retry
/// is really scheduled (`retrying`: Kotlin's AutoRetry named it in `nativeSetRetrying`). With auto-retry off, or its
/// rounds used up, nothing will start it until a tap. Queued ones count only for a free slot
/// (`Downloads::writer_rows`); paused, finished, verifying and other errors write nothing.
pub(crate) fn writes_on_its_own(state: State, status: Option<u16>, retrying: bool) -> bool {
    match state {
        State::Resolving | State::Downloading => true,
        State::Error(DlError::Network | DlError::Stalled) => retrying,
        State::Error(DlError::HttpStatus) => retrying && status.is_some_and(|s| RETRY_STATUSES.contains(&s)),
        _ => false,
    }
}
