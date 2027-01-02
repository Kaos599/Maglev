//! What the app reads: the list, the detail sheet, the piece map and the stream link.

use super::*;

/// Take the last poll for one torrent without visiting other torrents’ peers.
fn replace_peer_samples(
    cache: &mut HashMap<String, PeerSamples>,
    id: &str,
    current: PeerSamples,
) -> PeerSamples {
    if current.is_empty() {
        cache.remove(id)
    } else {
        cache.insert(id.to_owned(), current)
    }
    .unwrap_or_default()
}

impl MaglevEngine {
    // ---- snapshots ------------------------------------------------------------------------------

    pub(super) fn snapshot(&self, id: &str, h: &Handle20, m: &TorrentMeta, stats: &TorrentStats) -> Snapshot {
        let finished = real_finished(h, stats);
        let rq = rq_state(stats);
        let error = if let Some(e) = &m.last_error {
            Some(e.clone())
        } else if rq == RqState::Error && m.health.as_deref() != Some(HEALTH_STORAGE_FULL) && !waits_for_storage(m) {
            // A full disk is a health state, not an error, and so is a folder that is closed for now.
            let (code, message) = classify_runtime_error(stats.error.as_deref().unwrap_or(""));
            Some(ErrorInfo { code, message })
        } else {
            None
        };
        let state = derive_state(StateInputs {
            rq,
            finished,
            paused_by: m.paused_by.as_deref(),
            queued: m.queued,
            has_error: error.is_some(),
            resolving: false,
        });
        // It waits, and is no failed torrent, so this comes after the state.
        let error = if waits_for_access(m) {
            let e = access_off_error();
            Some(ErrorInfo { code: e.code, message: e.message })
        } else {
            error
        };
        // Every file skipped: a plain pause that no Resume button can undo, so never Queued or Seeding.
        let all_skipped = nothing_selected(h);
        let state = if error.is_none() && all_skipped { TorrentState::Paused } else { state };
        let (down_bps, up_bps, peers_live, peers_seen, seeds_live, peers_mobile) = match &stats.live {
            Some(l) => (
                l.download_speed.as_bytes(),
                l.upload_speed.as_bytes(),
                l.snapshot.peer_stats.live,
                l.snapshot.peer_stats.seen,
                Some(l.snapshot.peer_stats.live_seeders),
                l.snapshot.peer_stats.live_mobile,
            ),
            None => (0, 0, 0, 0, None, 0),
        };
        // Byte totals from the per-file counts (exact), not librqbit's piece-sized totals, which read
        // "128 KB of 1.6 KB" for a small file kept out of a torrent with big pieces. While librqbit has
        // no per-file counts (still checking), its totals stand, with progress kept under the total.
        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        let exact = if stats.file_progress.is_empty() {
            None
        } else {
            h.with_metadata(|md| {
                torrent_bytes(md.file_infos.iter().enumerate().map(|(i, fi)| FileBytes {
                    len: fi.len,
                    padding: fi.attrs.padding,
                    included: only.as_ref().map(|o| o.contains(&i)).unwrap_or(true),
                    have: stats.file_progress.get(i).copied().unwrap_or(0),
                }))
            })
            .ok()
        };
        let (total_bytes, progress_bytes, held_bytes) = match exact {
            Some(b) => (b.total, b.progress, b.held),
            None => {
                let p = stats.progress_bytes.min(stats.total_bytes);
                (stats.total_bytes, p, p)
            }
        };
        let remaining = total_bytes.saturating_sub(progress_bytes);
        let eta_secs = if finished || down_bps == 0 || remaining == 0 {
            -1
        } else {
            (remaining / down_bps) as i64
        };
        let (uploaded, _, _) = uploaded_total(m.uploaded_base, m.last_uploaded_seen, stats.uploaded_bytes);
        let ratio = if progress_bytes == 0 {
            0.0
        } else {
            uploaded as f64 / progress_bytes as f64
        };
        let (down_limit_bps, up_limit_bps) = self.limit_pair(id);
        // MOVING is set by the engine and wins over everything librqbit says.
        let moving = self.moves.lock().get(id).cloned();
        let state = if moving.is_some() {
            TorrentState::Moving
        } else {
            state
        };
        let error = if moving.is_some() { None } else { error };
        let privacy = h.maglev_private();
        Snapshot {
            id: id.to_string(),
            transfer_instance: m.transfer_instance.clone(),
            name: h.name().unwrap_or_else(|| "Unnamed torrent".to_string()),
            state,
            paused_by: m.paused_by.clone(),
            // The finished edge never fires while files are missing.
            finished: finished && m.health.as_deref() != Some(HEALTH_FILES_MISSING),
            progress_bytes,
            total_bytes,
            held_bytes,
            uploaded_bytes: uploaded,
            down_bps,
            up_bps,
            peers_live,
            peers_seen: Some(peers_seen),
            seeds_live,
            peers_mobile,
            web_seeds: u32::try_from(h.web_seed_count()).unwrap_or(u32::MAX),
            eta_secs,
            ratio,
            seeding_secs: (m.seeding_ms / 1000) as i64,
            added_at: m.added_at,
            output_folder: h.output_folder().to_string_lossy().into_owned(),
            error,
            down_limit_bps,
            up_limit_bps,
            stop_when_done: m.stop_when_done,
            move_progress: moving.map(|e| e.progress.fraction()),
            health: m.health.clone(),
            old_folder: old_folder_of(m),
            hold_reason: hold_reason_of(m),
            existing: existing_of(m),
            ready_files: m.ready,
            mismatch_files: mismatch_of(m),
            missing_files: missing_of(m),
            checking_files: m.gate.clone(),
            taking_over: false,
            take_over_failed: None,
            kept_aside: m.kept_aside.clone(),
            files_were_there: m.files_were_there,
            included_bytes: if exact.is_some() { total_bytes } else { included_bytes(h) },
            all_skipped,
            main_file: main_file(h),
            resolving_secs: None,
            private_discovery: m.private_discovery || privacy.unwrap_or(true),
            metadata_known: privacy.is_some(),
            backup_instance_id: m.backup_instance_id.clone(),
            stalled_secs: m.stalled_since_ms.map(|since| resolving_secs(since, now_ms())),
            allowed_anyway: m.allowed_anyway,
            active_secs: m.timing.active_secs(),
            finished_at: m.timing.finished_at,
            session_bytes: m.timing.session_bytes,
            bytes_wifi: m.timing.bytes_wifi,
            bytes_mobile: m.timing.bytes_mobile,
            boost_mobile_bytes: m.timing.boost_mobile_bytes,
            sorted_into: m.sorted_into.clone(),
            sort_fallback: m.sort_fallback,
            stats: m.stats.clone(),
        }
    }

    /// The stored per-torrent limits as `(down, up)`; `(0, 0)` when there are none.
    fn limit_pair(&self, id: &str) -> (u64, u64) {
        match self.limits.lock().get(id) {
            Some(l) => (l.down_bps, l.up_bps),
            None => (0, 0),
        }
    }

    /// A torrent that is mid-move and has no librqbit handle for a moment (between forget and re-add).
    pub(super) fn moving_snapshot(&self, id: &str, m: &TorrentMeta, e: &MoveEntry) -> Snapshot {
        let (down_limit_bps, up_limit_bps) = self.limit_pair(id);
        Snapshot {
            id: id.to_string(),
            transfer_instance: m.transfer_instance.clone(),
            name: e.name.clone(),
            state: TorrentState::Moving,
            paused_by: m.paused_by.clone(),
            finished: e.finished,
            progress_bytes: e.progress_bytes,
            total_bytes: e.total_bytes,
            held_bytes: e.progress_bytes,
            uploaded_bytes: m.uploaded_base.saturating_add(m.last_uploaded_seen),
            down_bps: 0,
            up_bps: 0,
            peers_live: 0,
            peers_seen: Some(0),
            seeds_live: None,
            peers_mobile: 0,
            web_seeds: 0,
            eta_secs: -1,
            ratio: if e.progress_bytes == 0 {
                0.0
            } else {
                m.uploaded_base.saturating_add(m.last_uploaded_seen) as f64 / e.progress_bytes as f64
            },
            seeding_secs: (m.seeding_ms / 1000) as i64,
            added_at: m.added_at,
            output_folder: e.folder.clone(),
            error: None,
            down_limit_bps,
            up_limit_bps,
            stop_when_done: m.stop_when_done,
            move_progress: Some(e.progress.fraction()),
            health: m.health.clone(),
            old_folder: old_folder_of(m),
            hold_reason: hold_reason_of(m),
            existing: existing_of(m),
            ready_files: m.ready,
            mismatch_files: mismatch_of(m),
            missing_files: missing_of(m),
            checking_files: m.gate.clone(),
            taking_over: false,
            take_over_failed: None,
            kept_aside: m.kept_aside.clone(),
            files_were_there: m.files_were_there,
            included_bytes: e.total_bytes,
            all_skipped: false,
            main_file: None,
            resolving_secs: None,
            private_discovery: e.private_discovery,
            metadata_known: false,
            backup_instance_id: m.backup_instance_id.clone(),
            stalled_secs: None,
            allowed_anyway: m.allowed_anyway,
            active_secs: m.timing.active_secs(),
            finished_at: m.timing.finished_at,
            session_bytes: m.timing.session_bytes,
            bytes_wifi: m.timing.bytes_wifi,
            bytes_mobile: m.timing.bytes_mobile,
            boost_mobile_bytes: m.timing.boost_mobile_bytes,
            sorted_into: m.sorted_into.clone(),
            sort_fallback: m.sort_fallback,
            stats: m.stats.clone(),
        }
    }

    pub(super) fn pending_snapshot(&self, id: &str, m: &TorrentMeta, p: &PendingAdd) -> Snapshot {
        let mut row = self.inactive_snapshot(
            id, m, p.name.clone().unwrap_or_else(|| "Getting torrent info".to_string()),
            p.output_folder.clone().unwrap_or_else(|| self.default_dir.to_string_lossy().into_owned()),
            p.total_bytes, p.error.clone(),
        );
        Self::show_storage_wait(&mut row, m);
        row
    }

    /// A row outside the session that waits for its folder is stopped and says for what. It is no failed one.
    fn show_storage_wait(row: &mut Snapshot, m: &TorrentMeta) {
        if !waits_for_storage(m) {
            return;
        }
        row.state = TorrentState::Paused;
        row.paused_by = m.paused_by.clone().or_else(|| m.health.clone());
        row.resolving_secs = None;
        row.error = waits_for_access(m).then(|| {
            let e = access_off_error();
            ErrorInfo { code: e.code, message: e.message }
        });
    }

    fn deferred_snapshot(&self, id: &str, m: Option<&TorrentMeta>, folder: &std::path::Path, member_denied: bool) -> Snapshot {
        let m = m.cloned().unwrap_or_default();
        let name = m.saved_name.clone().filter(|n| !n.is_empty())
            .or_else(|| m.pending.as_ref().and_then(|p| p.name.clone()))
            .or_else(|| folder.file_name().and_then(|s| s.to_str()).map(|s| format!("Torrent in {s}")))
            .unwrap_or_else(|| "Saved torrent".into());
        let error = m.restore_error.clone().unwrap_or_else(|| {
            let cause = super::control::saved_load_error(member_denied);
            ErrorInfo { code: cause.code, message: cause.message }
        });
        let mut row = self.inactive_snapshot(id, &m, name, folder.to_string_lossy().into_owned(), 0, Some(error));
        row.state = TorrentState::Error;
        // Only a loaded torrent can say it may be shared.
        row.private_discovery = true;
        row.taking_over = false;
        Self::show_storage_wait(&mut row, &m);
        row
    }

    fn inactive_snapshot(
        &self, id: &str, m: &TorrentMeta, name: String, output_folder: String,
        total_bytes: u64, error: Option<ErrorInfo>,
    ) -> Snapshot {
        let (down_limit_bps, up_limit_bps) = self.limit_pair(id);
        // A magnet that gave up shows as PAUSED with `no_peers`, one the user paused as PAUSED with `user`,
        // and one that still looks as INITIALIZING.
        let (state, paused_by, resolving) = pending_view(
            m.health.as_deref(),
            m.paused_by.as_deref(),
            error.is_some(),
            m.resolving_since_ms,
            now_ms(),
        );
        // Another app's files being taken over read as a check: the card says "Checking" with Cancel, and the page
        // lists the files by how far the read has got.
        let taking_over = !m.takeover.is_empty();
        let (state, paused_by) = if taking_over { (TorrentState::Checking, None) } else { (state, paused_by) };
        Snapshot {
            id: id.to_string(),
            transfer_instance: m.transfer_instance.clone(),
            name,
            state,
            paused_by,
            finished: false,
            progress_bytes: if taking_over { self.take_over_at(id).min(total_bytes) } else { 0 },
            total_bytes,
            held_bytes: 0,
            uploaded_bytes: 0,
            down_bps: 0,
            up_bps: 0,
            peers_live: 0,
            // Counted by the lookup `run_pending` registers for a magnet. No lookup, no number.
            peers_seen: self.resolves.snapshot(id).map(|a| a.peers_found),
            seeds_live: None,
            peers_mobile: 0,
            web_seeds: 0,
            eta_secs: -1,
            ratio: 0.0,
            seeding_secs: 0,
            added_at: m.added_at,
            output_folder,
            error,
            down_limit_bps,
            up_limit_bps,
            stop_when_done: m.stop_when_done,
            move_progress: None,
            health: m.health.clone(),
            old_folder: old_folder_of(m),
            hold_reason: hold_reason_of(m),
            existing: existing_of(m),
            ready_files: m.ready,
            mismatch_files: mismatch_of(m),
            missing_files: missing_of(m),
            checking_files: if m.takeover.is_empty() { m.gate.clone() } else { m.takeover.clone() },
            taking_over: !m.takeover.is_empty(),
            take_over_failed: m.takeover_failed.clone().filter(|_| m.takeover.is_empty() && m.health.as_deref() == Some(HEALTH_FILES_FOREIGN)),
            kept_aside: m.kept_aside.clone(),
            files_were_there: m.files_were_there,
            included_bytes: 0,
            all_skipped: false,
            main_file: None,
            resolving_secs: resolving,
            private_discovery: m.private_discovery,
            metadata_known: false,
            backup_instance_id: m.backup_instance_id.clone(),
            stalled_secs: None,
            allowed_anyway: false,
            active_secs: m.timing.active_secs(),
            finished_at: m.timing.finished_at,
            session_bytes: m.timing.session_bytes,
            bytes_wifi: m.timing.bytes_wifi,
            bytes_mobile: m.timing.bytes_mobile,
            boost_mobile_bytes: m.timing.boost_mobile_bytes,
            sorted_into: m.sorted_into.clone(),
            sort_fallback: m.sort_fallback,
            stats: m.stats.clone(),
        }
    }

    pub fn list(&self) -> Result<serde_json::Value, EngineError> {
        // The debrid part first, with no engine lock held: a hand-over to the torrent engine holds the job store while
        // it waits for `meta`, so reading the jobs under `meta` would deadlock against it.
        let debrid_jobs = self.debrid.snapshots(debrid_now_ms());
        let debrid_accounts = self.debrid.account_states();
        let mut meta = self.meta.lock();
        let (handles, deferred) = self.session.with_torrent_list(|handles, deferred| {
            // Sample stats before a detached handle can lose its state.
            let rows = handles.map(|h| (h.clone(), h.stats())).collect::<Vec<_>>();
            (rows, deferred)
        });
        let now = now_secs();
        let mut candidates = Vec::new();
        for (h, _) in &handles {
            let id = h.info_hash().as_string();
            if self.admitting.lock().contains_key(&id) {
                continue;
            }
            if !meta.contains(&id) {
                meta.insert(&id, default_meta(h, now));
            }
            candidates.push(id);
        }
        for (id, _, _, _) in &deferred {
            if !super::add::AdmissionGuard::is_removing(self, id) {
                if !meta.contains(id) {
                    meta.insert(id, TorrentMeta::default());
                }
                candidates.push(id.clone());
            }
        }
        candidates.extend(meta.data.torrents.iter().filter(|(id, m)| {
            m.pending.is_some() && m.host_ticket.is_none() && !self.admitting.lock().contains_key(id.as_str())
        }).map(|(id, _)| id.clone()));
        meta = self.ensure_instances(meta, &candidates);
        let mut seen: HashSet<String> = HashSet::new();
        let mut out: Vec<Snapshot> = Vec::with_capacity(handles.len());
        // A paused, provisional replacement can already be in the session.
        // List the Recheck until it hands off, so Pause all sees the row even
        // between handles and uses the same ID to write the user's pause.
        for (id, folder, recheck, _) in &deferred {
            let Some(view) = recheck else { continue };
            if !self.admitting.lock().get(id).is_some_and(|count| *count > 0) {
                continue;
            }
            let mut m = meta.get(id).cloned().unwrap_or_default();
            if view.asked {
                start_missing_recheck(&mut m);
            }
            settle_recheck(&mut m, false);
            let name = view.name.clone().unwrap_or_else(|| "Saved torrent".into());
            let mut row = self.inactive_snapshot(id, &m, name, folder.to_string_lossy().into_owned(), 0, None);
            row.all_skipped = view.all_skipped;
            // As in `deferred_snapshot`: only a loaded torrent can say it may be shared.
            row.private_discovery = true;
            row.taking_over = false;
            row.state = if row.paused_by.is_some() || view.all_skipped {
                TorrentState::Paused
            } else {
                TorrentState::Checking
            };
            out.push(row);
            seen.insert(id.clone());
        }
        for (h, stats) in &handles {
            let id = h.info_hash().as_string();
            if seen.contains(&id) || meta.get(&id).is_some_and(|m| m.host_ticket.is_some()) {
                continue;
            }
            let fallback;
            let m = match meta.get(&id) {
                Some(m) => m,
                None => {
                    fallback = default_meta(h, now);
                    &fallback
                }
            };
            let provisional = !self.owns_handle(h) || self.admitting.lock().contains_key(&id);
            let mut snapshot = self.snapshot(&id, h, m, stats);
            if provisional {
                snapshot.backup_instance_id = None;
                snapshot.transfer_instance = None;
            }
            out.push(snapshot);
            seen.insert(id);
        }
        for (id, folder, _, member_denied) in deferred {
            if seen.insert(id.clone()) {
                out.push(self.deferred_snapshot(&id, meta.get(&id), &folder, member_denied));
            }
        }
        for (id, m) in meta.data.torrents.iter() {
            if m.host_ticket.is_some() || seen.contains(id) {
                continue;
            }
            if let Some(p) = &m.pending {
                let mut snapshot = self.pending_snapshot(id, m, p);
                if self.admitting.lock().contains_key(id) {
                    snapshot.backup_instance_id = None;
                    snapshot.transfer_instance = None;
                }
                out.push(snapshot);
            }
        }
        // A torrent between forget and re-add has no handle for a moment; keep showing it.
        let moving: Vec<(String, Arc<MoveEntry>)> = self
            .moves
            .lock()
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        for (id, e) in moving {
            if seen.contains(&id) {
                continue;
            }
            if let Some(m) = meta.get(&id) {
                out.push(self.moving_snapshot(&id, m, &e));
            }
        }
        // Let go of the torrent metadata before reading the link downloads: their list lock is held while a pause
        // writes a resume file or a finish renames the file, and waiting for it here would hold up the governance
        // pass and every other call that needs `meta`.
        drop(meta);
        out.sort_by(|a, b| a.added_at.cmp(&b.added_at).then_with(|| a.id.cmp(&b.id)));
        let downloads = self.downloads.snapshots();
        // json! serializes its arguments by reference. Move already-built rows instead.
        let mut payload = serde_json::json!({
            "torrents": out,
            "streaming": stream_active(),
            "debrid_jobs_unread": self.debrid.unread(),
        });
        payload["downloads"] = serde_json::Value::Array(downloads);
        payload["debrid_jobs"] = serde_json::Value::Array(debrid_jobs);
        payload["debrid_accounts"] = serde_json::Value::Array(debrid_accounts);
        Ok(payload)
    }

    pub fn detail(&self, id: &str) -> Result<Detail, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        self.detail_from_lookup(id, hash, self.find(hash))
    }

    pub(super) fn detail_from_lookup(&self, id: String, hash: Id20, handle: Option<Handle20>) -> Result<Detail, EngineError> {
        let mut meta = self.meta.lock();
        let h = match handle {
            Some(h) => h,
            None => {
                if let Some((_, folder, member_denied)) = self.session.deferred_folders().into_iter().find(|(key, _, _)| key == &id) {
                    if !self.admitting.lock().contains_key(&id) {
                        if !meta.contains(&id) {
                            meta.insert(&id, TorrentMeta::default());
                        }
                        meta = self.ensure_instances(meta, std::slice::from_ref(&id));
                    }
                    return Ok(Detail {
                        snapshot: self.deferred_snapshot(&id, meta.get(&id), &folder, member_denied),
                        files: vec![],
                        peers: vec![],
                        trackers: vec![],
                        piece_count: 0,
                        piece_length: 0,
                        keeps_files: false,
                    });
                }
                if !self.admitting.lock().contains_key(&id) {
                    meta = self.ensure_instances(meta, std::slice::from_ref(&id));
                }
                let m = meta.get(&id).ok_or_else(EngineError::not_found)?;
                let moving = self.moves.lock().get(&id).cloned();
                if let Some(e) = moving {
                    return Ok(Detail {
                        snapshot: self.moving_snapshot(&id, m, &e),
                        files: vec![],
                        peers: vec![],
                        trackers: vec![],
                        piece_count: 0,
                        piece_length: 0,
                        keeps_files: false,
                    });
                }
                let Some(p) = m.pending.as_ref() else {
                    // The pending install can publish a handle and clear this row's pending
                    // state after the first lookup. A live or incoming handle can be read on retry.
                    if self.find(hash).is_some()
                        || self.admitting.lock().get(&id).is_some_and(|count| *count > 0)
                    {
                        return Err(EngineError::new(
                            ErrorCode::Unsupported,
                            "This torrent is changing. Try again in a moment.",
                        ));
                    }
                    return Err(EngineError::not_found());
                };
                let mut snapshot = self.pending_snapshot(&id, m, p);
                if m.host_ticket.is_some() || self.admitting.lock().contains_key(&id) {
                    snapshot.backup_instance_id = None;
                    snapshot.transfer_instance = None;
                }
                return Ok(Detail {
                    snapshot,
                    // A torrent held for files already in its folder lists its files, so the sheets and the checking
                    // page can name them. Its `.torrent` is saved; a magnet still looking has none.
                    files: held_files(p),
                    peers: vec![],
                    trackers: vec![],
                    piece_count: 0,
                    piece_length: 0,
                    keeps_files: false,
                });
            }
        };
        let stats = h.stats();
        let owned = self.owns_handle(&h) && !self.admitting.lock().contains_key(&id);
        if owned {
            if !meta.contains(&id) {
                meta.insert(&id, default_meta(&h, now_secs()));
            }
            meta = self.ensure_instances(meta, std::slice::from_ref(&id));
        }
        let fallback;
        let row = match meta.get(&id) {
            Some(row) => row,
            None => {
                fallback = default_meta(&h, now_secs());
                &fallback
            }
        };
        let mut snapshot = self.snapshot(&id, &h, row, &stats);
        if !owned {
            snapshot.backup_instance_id = None;
            snapshot.transfer_instance = None;
        }
        drop(meta);

        let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
        let first: Vec<u32> = self
            .priorities
            .lock()
            .get(&id)
            .map(|f| f.to_vec())
            .unwrap_or_default();
        // The piece bitfield, for stream readiness. Empty while the torrent is still checking.
        let have_raw: Vec<u8> = self
            .api
            .api_dump_haves(TorrentIdOrHash::Hash(hash))
            .map(|(bf, _)| bf.as_raw_slice().to_vec())
            .unwrap_or_default();
        let detail_folder = h.output_folder().to_path_buf();
        let files: Vec<FileDetail> = h
            .with_metadata(|md| {
                let piece_length = md.lengths().default_piece_length() as u64;
                md.file_infos
                    .iter()
                    .enumerate()
                    .filter(|(_, fi)| !fi.attrs.padding)
                    .map(|(i, fi)| {
                        let included = only.as_ref().map(|o| o.contains(&i)).unwrap_or(true);
                        let ready = file_readiness(fi.offset_in_torrent, fi.len, piece_length, |p| {
                            have_piece(&have_raw, p)
                        });
                        FileDetail {
                            index: i as u32,
                            path: fi.relative_filename.to_string_lossy().into_owned(),
                            length: fi.len,
                            progress_bytes: stats.file_progress.get(i).copied().unwrap_or(0),
                            // Only skipped files are looked up: they can still hold preallocated or
                            // partial data that Remove deletes.
                            on_disk_bytes: if included {
                                0
                            } else {
                                match stat_path(&detail_folder.join(&fi.relative_filename)) {
                                    OnDisk::Present(s) => s.size,
                                    _ => 0,
                                }
                            },
                            included,
                            priority: priority_of_file(i as u32, included, &first),
                            stream_ready_bytes: ready.stream_ready_bytes,
                            tail_ready: ready.tail_ready,
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        let (piece_count, piece_length) = h
            .with_metadata(|md| {
                (
                    md.lengths().total_pieces(),
                    md.lengths().default_piece_length() as u32,
                )
            })
            .unwrap_or((0, 0));

        let trackers: Vec<TrackerDetail> = h
            .trackers()
            .into_iter()
            .map(|url| TrackerDetail {
                // Paths, user info and query strings can contain account credentials.
                url: if snapshot.private_discovery {
                    reqwest::Url::parse(&url).ok()
                        .and_then(|u| u.host_str().map(str::to_owned))
                        .unwrap_or_default()
                } else {
                    url
                },
                // librqbit does not expose per-tracker status.
                status: "unknown".to_string(),
                message: None,
            })
            .collect();

        let mut peers: Vec<PeerDetail> = Vec::new();
        if let Ok(ps) = self
            .api
            .api_peer_stats(TorrentIdOrHash::Hash(hash), Default::default())
        {
            let now = Instant::now();
            let seeds = h.web_seeds();
            let mut current = PeerSamples::with_capacity(ps.peers.len() + seeds.len());
            for (addr, p) in &ps.peers {
                current.insert(addr.clone(), (p.counters.fetched_bytes, p.counters.uploaded_bytes, now));
            }
            for w in &seeds {
                current.insert(format!("ws|{}", w.url), (w.downloaded_bytes, 0, now));
            }
            let previous = replace_peer_samples(&mut self.peer_cache.lock(), &id, current);
            for (addr, p) in ps.peers {
                let fetched = p.counters.fetched_bytes;
                let uploaded = p.counters.uploaded_bytes;
                let (down_bps, up_bps) = rates_since(previous.get(&addr), now, fetched, uploaded);
                peers.push(PeerDetail {
                    addr,
                    client: p
                        .client_name
                        .unwrap_or_else(|| "Unknown".to_string()),
                    down_bps,
                    up_bps,
                    // librqbit does not expose a peer's progress.
                    progress: 0.0,
                });
            }
            // Web seeds are not librqbit peers: one row per configured web seed.
            for w in seeds {
                let key = format!("ws|{}", w.url);
                let fetched = w.downloaded_bytes;
                let (down_bps, _) = rates_since(previous.get(&key), now, fetched, 0);
                peers.push(PeerDetail {
                    addr: web_seed_host(&w.url),
                    client: "Web seed".to_string(),
                    down_bps,
                    up_bps: 0,
                    progress: 0.0,
                });
            }
            peers.sort_by(|a, b| b.down_bps.cmp(&a.down_bps).then_with(|| a.addr.cmp(&b.addr)));
            peers.truncate(100);
        }

        {
            let meta = self.meta.lock();
            if !self.owns_handle(&h) || self.admitting.lock().contains_key(&id) ||
                meta.get(&id).and_then(|row| row.backup_instance_id.as_ref()) != snapshot.backup_instance_id.as_ref() {
                snapshot.backup_instance_id = None;
                snapshot.transfer_instance = None;
            }
        }
        Ok(Detail {
            snapshot,
            files,
            peers,
            trackers,
            piece_count,
            piece_length,
            keeps_files: h.maglev_read_only(),
        })
    }

    /// Fills the 16x16 grid. Returns false when the torrent does not exist.
    pub fn piece_bitfield(&self, id: &str, out: &mut [u8; MATRIX_SIZE]) -> bool {
        let (_, hash) = match Self::parse_id(id) {
            Ok(x) => x,
            Err(_) => return false,
        };
        if self.find(hash).is_none() {
            return false;
        }
        match self.api.api_dump_haves(TorrentIdOrHash::Hash(hash)) {
            Ok((bf, total)) => downsample_bitfield(bf.as_raw_slice(), total as usize, out),
            // Still checking files: nothing is verified yet.
            Err(_) => out.fill(0),
        }
        true
    }

    pub fn stream_url(&self, id: &str, file_index: i32) -> Result<serde_json::Value, EngineError> {
        let (id, hash) = Self::parse_id(id)?;
        let h = self.find(hash).ok_or_else(EngineError::not_found)?;
        let idx = usize::try_from(file_index).map_err(|_| EngineError::not_found())?;
        // (is a padding file, MIME type from the extension); None when the index is out of range.
        let file: Option<(bool, &'static str)> = h
            .with_metadata(|m| {
                m.file_infos.get(idx).map(|fi| {
                    (
                        fi.attrs.padding,
                        fi.relative_filename
                            .extension()
                            .and_then(|e| e.to_str())
                            .map(mime_for_extension)
                            .unwrap_or("application/octet-stream"),
                    )
                })
            })
            .map_err(|_| EngineError::not_found())?;
        let (padding, mime) = file.ok_or_else(EngineError::not_found)?;
        let included = h.only_files().map(|o| o.contains(&idx)).unwrap_or(true);
        if padding || !included {
            return Err(EngineError::new(
                ErrorCode::Unsupported,
                "This file is skipped. Include it to play it.",
            ));
        }
        Ok(serde_json::json!({ "url": self.stream.url(&id, idx as u32), "mime": mime }))
    }
}

/// The files of a held torrent, from its saved `.torrent`, as the detail page lists them: nothing downloaded yet.
fn held_files(p: &PendingAdd) -> Vec<FileDetail> {
    let Ok(bytes) = std::fs::read(&p.source) else { return vec![] };
    let Some(layout) = crate::takeover::Layout::from_torrent(&bytes) else { return vec![] };
    let only: Option<HashSet<u32>> = p.only_files.as_ref().map(|o| o.iter().copied().collect());
    layout
        .files
        .iter()
        .enumerate()
        .filter(|(_, f)| !f.padding)
        .map(|(i, f)| {
            let included = only.as_ref().is_none_or(|o| o.contains(&(i as u32)));
            FileDetail {
                index: i as u32,
                path: f.rel.clone(),
                length: f.len,
                progress_bytes: 0,
                on_disk_bytes: 0,
                included,
                priority: if included { crate::priority::FilePriority::Normal } else { crate::priority::FilePriority::Skip },
                stream_ready_bytes: 0,
                tail_ready: false,
            }
        })
        .collect()
}

#[cfg(test)]
mod peer_sample_tests {
    use super::*;

    #[test]
    fn samples_are_scoped_to_one_torrent_and_empty_snapshots_forget_peers() {
        let t = Instant::now();
        let mut cache = HashMap::new();
        let mut a = PeerSamples::new();
        a.insert("same-peer".to_owned(), (10, 20, t));
        a.insert("ws|same-peer".to_owned(), (50, 0, t));
        let mut b = PeerSamples::new();
        b.insert("same-peer".to_owned(), (40, 30, t));
        assert!(replace_peer_samples(&mut cache, "a", a).is_empty());
        assert!(replace_peer_samples(&mut cache, "b", b).is_empty());

        let previous = replace_peer_samples(&mut cache, "a", PeerSamples::new());
        let now = t + std::time::Duration::from_secs(1);
        assert_eq!(rates_since(previous.get("same-peer"), now, 25, 30), (15, 10));
        assert_eq!(rates_since(previous.get("ws|same-peer"), now, 70, 0), (20, 0));
        assert!(!cache.contains_key("a"));
        assert_eq!(cache["b"]["same-peer"], (40, 30, t));
        assert!(replace_peer_samples(&mut cache, "a", PeerSamples::new()).is_empty());
    }
}
