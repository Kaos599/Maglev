//! Interactive adds reserve their proposed name under the same lock as insertion.
use super::*;
use crate::http_dl::sidecar::{PART_SUFFIX, SIDECAR_SUFFIX};
use std::{collections::hash_map::RandomState, hash::BuildHasher, sync::OnceLock};

fn name_of(r: &DlRecord) -> &str {
    if r.name.is_empty() { r.requested_name.as_deref().unwrap_or("") } else { &r.name }
}

fn stopped(r: &DlRecord) -> bool {
    matches!(r.state, State::Paused(PauseReason::User) | State::Error(_) | State::NeedsLink)
        && !r.start_paused
}

fn plain(r: &DlRecord) -> bool {
    r.stream.is_none() && r.video.is_none() && !r.extract_audio && r.audio_convert.is_none()
        && !r.secret_link && r.debrid_job_id.is_none() && r.existing.is_none()
}

// A process-local receipt. Do not return signed URLs or persist a user's decision.
fn ticket(url: &str, target: &Path, r: Option<&DlRecord>, path: &Path, tree: Option<&str>) -> String {
    static KEY: OnceLock<RandomState> = OnceLock::new();
    let record = r.map(|r| (&r.id, &r.url, &r.folder, name_of(r), format!("{:?}", r.state), r.held, r.size, &r.validator));
    let stamp = |path: &Path| std::fs::symlink_metadata(path).ok().map(|m| {
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt;
            (m.dev(), m.ino(), m.ctime(), m.ctime_nsec())
        };
        #[cfg(not(unix))]
        let identity = ();
        (identity, m.len(), m.modified().ok(), m.is_file())
    });
    let side = r.and_then(|r| stamp(&sidecar_path(Path::new(&r.folder), name_of(r))));
    format!("{:016x}", KEY.get_or_init(RandomState::new).hash_one((url, target, record, path, stamp(path), side, tree)))
}

// Bind the lookup to its destination without exposing the URL, local path or picked tree.
// Keep may choose a numbered name under the lock, but only in this directory.
fn plan(url: &str, dir: &Path, name: &str, opts: &DownloadOptions) -> String {
    static KEY: OnceLock<RandomState> = OnceLock::new();
    let target = (url, dir, name, opts.duplicate_staged, &opts.duplicate_tree);
    format!("{:016x}", KEY.get_or_init(RandomState::new).hash_one(target))
}

fn payload(r: &DlRecord) -> PathBuf {
    if r.state == State::Finished { final_path(Path::new(&r.folder), name_of(r)) }
    else { part_path(Path::new(&r.folder), name_of(r)) }
}

fn regular(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.is_file())
}

// A broken symlink or a failed lookup is not evidence of a free name.
pub(super) fn absent(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

fn reserved(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".part") || lower.ends_with(".maglev-dl.json")
}

impl Downloads {
    fn duplicate_type_folder(
        &self,
        opts: &DownloadOptions,
        frozen: Option<&crate::config::SortByTypeFolders>,
    ) -> String {
        let name = opts.name.as_deref().map(sanitize_filename);
        self.resolve_sort_folder_name(
            frozen, opts.category.as_deref(), name.as_deref(), opts.duplicate_mime.as_deref(), false, false,
        ).map(|sub| crate::config::clean_folder_name(&sub)).unwrap_or_default()
    }

    /// Predict the existing sort fallback without creating a folder during a lookup.
    fn predicted_dir(base: &Path, sub: &str) -> PathBuf {
        let candidate = base.join(sub);
        if std::fs::metadata(&candidate).is_ok_and(|m| !m.is_dir() || m.permissions().readonly()) {
            base.to_path_buf()
        } else {
            candidate
        }
    }

    pub(super) fn decision_folder(&self, opts: &DownloadOptions) -> PathBuf {
        let sort = opts.sort.unwrap_or_else(|| self.sort_config.lock().enabled);
        let base = opts.folder.as_deref().filter(|s| !s.trim().is_empty()).map(Path::new).unwrap_or(&self.default_dir);
        if sort { Self::predicted_dir(base, &self.duplicate_type_folder(opts, None)) } else { base.to_path_buf() }
    }

    /// Verify writability before taking the records lock. Never switch to an unchecked
    /// parent on an unexpected failure, especially when the parent is staged storage.
    pub(super) fn reserve_sorted_dir(
        &self, opts: &DownloadOptions, base: &Path, frozen: Option<&crate::config::SortByTypeFolders>,
    ) -> Result<(PathBuf, Option<String>, bool), EngineError> {
        let sub = self.duplicate_type_folder(opts, frozen);
        let expected = Self::predicted_dir(base, &sub);
        let resolved = crate::relocate::resolve_type_subfolder(base, &sub)
            .map_err(|_| EngineError::new(ErrorCode::DiskFull, "Free up some space and try again"))?;
        if resolved.0 != expected {
            return Err(EngineError::new(ErrorCode::Permission, "Check the download folder or choose another one"));
        }
        // The provider copy follows sorted_into. A fallback lookup checked the tree root.
        if opts.duplicate_staged && resolved.2 {
            return Ok((resolved.0, None, true));
        }
        Ok(resolved)
    }

    fn holds_name(&self, r: &DlRecord, dir: &Path, name: &str) -> bool {
        if r.state == State::Gone || name.is_empty() || !name_of(r).eq_ignore_ascii_case(name) { return false; }
        let mut folder = PathBuf::from(&r.folder);
        if r.sort_pending {
            if let Some(sub) = self.resolve_sort_folder_name(r.sort_folders.as_ref(), r.sort_category.as_deref(), Some(name_of(r)), None, false, false) {
                folder.push(sub);
            }
        }
        folder == dir
    }

    /// A second transfer may reserve a work path as its own final name before writing anything.
    fn work_names_free(&self, inner: &Inner, dir: &Path, name: &str) -> bool {
        [PART_SUFFIX, SIDECAR_SUFFIX].iter().all(|suffix| {
            let work = format!("{name}{suffix}");
            absent(&dir.join(&work)) && !inner.records.values().any(|r| self.holds_name(r, dir, &work))
        })
    }

    /// A kept file uses the sidecar's origin slot to prevent adoption by another
    /// plain add. Video marks contain a pipe, which this format never emits.
    /// The opaque download id and generation stay fixed across flushes. Repeat
    /// each extent so changing offsets without its receipt cannot skip a hole.
    /// This detects substitutions, not a deliberately forged receipt.
    pub(super) fn keep_stamp(r: &DlRecord, segments: &[Segment]) -> Option<String> {
        if !r.keep_started { return None; }
        use std::fmt::Write;
        let mut stamp = format!("keep:{}:{}", r.id, r.keep_generation.unwrap_or(0));
        for s in segments {
            let _ = write!(stamp, ":{:x}-{:x}@{:x}", s.start, s.end, s.pos);
        }
        Some(stamp)
    }

    /// Absence and a foreign checkpoint are distinct. A crash can leave the list
    /// behind a valid checkpoint, so verify its identity before trusting its offset.
    pub(super) fn owned_checkpoint(r: &DlRecord) -> Result<Option<Sidecar>, ()> {
        let path = sidecar_path(Path::new(&r.folder), &r.name);
        match std::fs::symlink_metadata(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Ok(m) if m.is_file() && m.len() <= 64 * 1024 => {}
            _ => return Err(()),
        }
        let sc = Sidecar::load(&path).ok_or(())?;
        if sc.name != r.name || sc.total != r.size || sc.validator != r.validator
            || sc.stream.is_some()
            || (sc.url != safe_url(&sidecar_url(r)) && sc.url != safe_url(&r.url))
        {
            return Err(());
        }
        let valid = match sc.segments.as_slice() {
            [s] => s.start == 0 && s.end == r.size.map_or(u64::MAX, |t| t.saturating_sub(1))
                && s.pos <= r.size.unwrap_or(u64::MAX),
            segs => r.size.is_some_and(|total| segments::valid_layout(segs, total)),
        };
        if !valid || sc.origin != Self::keep_stamp(r, &sc.segments) { return Err(()); }
        Ok(Some(sc))
    }

    /// The saved record, when it is this row's.
    pub(super) fn own_record(r: &DlRecord) -> Option<Sidecar> {
        if r.keep_started { return Self::owned_checkpoint(r).ok().flatten(); }
        publication::has_record(r).then(|| Sidecar::load(&sidecar_path(Path::new(&r.folder), &r.name))).flatten()
    }

    /// A verified link refresh may recreate missing metadata from the overlap proof.
    pub(super) fn sidecar_matches(r: &DlRecord) -> bool {
        match Self::owned_checkpoint(r) {
            Ok(None) => true,
            Ok(Some(sc)) => r.size.is_some() && sc.held() == r.held,
            Err(()) => false,
        }
    }

    /// Ordinary resume has no overlap proof. Never let a bad checkpoint turn
    /// a kept partial into a fresh single download or a newly allocated split.
    pub(super) fn kept_resume_safe(r: &DlRecord) -> bool {
        !r.keep_started || Self::kept_checkpoint(r).is_ok()
    }

    /// The part or its record was deleted, which is not the same as one that belongs to something else: nothing is left to
    /// go on from, so the download may start from 0. What is still there stays, and the new part gets a free name.
    pub(super) fn kept_files_gone(r: &DlRecord) -> bool {
        let dir = Path::new(&r.folder);
        r.keep_started && r.legacy_recovery.is_none() && !card_is_out(dir) && !Self::kept_resume_safe(r)
            && (absent(&part_path(dir, &r.name)) || absent(&sidecar_path(dir, &r.name)))
    }

    /// Starts such a download over. True when it did.
    pub(super) fn restart_if_kept_files_gone(r: &mut DlRecord, live: &mut Live) -> bool {
        // The connection dropped before the first save: only the count in memory knows of any bytes, and the record, which
        // is this row's, says 0. It goes on from there, as a download that isn't a kept copy does.
        if r.keep_started && r.held > 0 && matches!(Self::owned_checkpoint(r), Ok(Some(sc)) if sc.held() == 0) {
            r.held = 0;
        }
        if !Self::kept_files_gone(r) || files::recover_final_part(r) != CutFinish::Settled || !Self::kept_files_gone(r) { return false; }
        live.sidecar_changed();
        live.acct = Some(0);
        Self::reset_partial(r);
        true
    }

    /// Return the checked layout itself so the single writer cannot load a
    /// different, unusable record and silently fall back to offset zero.
    pub(super) fn kept_checkpoint(r: &DlRecord) -> Result<Option<Sidecar>, ()> {
        let Some(sc) = Self::owned_checkpoint(r)? else {
            return if r.held == 0 || r.unrecorded || !can_resume(r.resumable, r.validator.as_deref(), r.size) {
                Ok(None)
            } else {
                Err(())
            };
        };
        // Nothing was saved yet, whatever the count in memory says: `restart_if_kept_files_gone` lowers that.
        if sc.held() == 0 { return Ok(Some(sc)); }
        let part = part_path(Path::new(&r.folder), &r.name);
        let meta = std::fs::symlink_metadata(part).map_err(|_| ())?;
        let fits = if sc.is_split() { Some(meta.len()) == sc.total } else { meta.len() >= sc.resume_offset() };
        if meta.is_file() && fits { Ok(Some(sc)) } else { Err(()) }
    }

    /// A link check can end at another mirror or find another file. Called before the row takes over what was found: the
    /// saved record still fits the row then, and afterwards nothing would show that it is this download's, so neither
    /// Resume nor Start over would touch it. The same file keeps its record, under the link the person gave, which no
    /// redirect changes. For another file the download starts over.
    pub(super) fn before_new_facts(r: &mut DlRecord, live: &mut Live, size: Option<u64>, validator: Option<&str>, final_url: &str) {
        if !r.keep_started { return; }
        let Ok(Some(mut sc)) = Self::owned_checkpoint(r) else { return };
        if sc.total == size && sc.validator.as_deref() == validator {
            let link = safe_url(&if r.secret_link { origin_only(final_url) } else { r.url.clone() });
            if sc.url != link {
                live.sidecar_changed();
                sc.url = link;
                let _ = sc.save(&sidecar_path(Path::new(&r.folder), &r.name));
            }
            return;
        }
        live.sidecar_changed();
        live.acct = Some(0);
        Self::reset_partial(r);
    }

    fn resume_work_safe(&self, inner: &Inner, r: &DlRecord) -> bool {
        let dir = Path::new(&r.folder);
        if r.held == 0 { return self.work_names_free(inner, dir, name_of(r)); }
        !r.name.is_empty() && regular(&part_path(dir, &r.name))
            && [PART_SUFFIX, SIDECAR_SUFFIX].iter().all(|suffix| {
                let work = format!("{}{suffix}", r.name);
                !inner.records.values().any(|other| self.holds_name(other, dir, &work))
            }) && Self::sidecar_matches(r)
    }

    /// Reuse the same three-path check after a queued copy's first probe and at writer admission.
    pub(super) fn keep_name(&self, inner: &Inner, dir: &Path, name: &str, skip: Option<&str>) -> Option<String> {
        let taken = |n: &str| {
            !absent(&dir.join(n)) || inner.records.values().any(|r| Some(r.id.as_str()) != skip && self.holds_name(r, dir, n))
                || !self.work_names_free(inner, dir, n)
        };
        let free = unique_name(name, taken);
        (!taken(&free)).then_some(free)
    }

    /// A URL match loses priority if a file or another transfer claims the requested name.
    pub(super) fn current_decision(&self, inner: &Inner, id: &str, url: &str, dir: &Path, opts: &DownloadOptions) -> bool {
        let name = opts.name.as_deref().map(sanitize_filename).unwrap_or_default();
        !opts.restart && dir == self.decision_folder(opts)
            && opts.duplicate_plan.as_deref() == Some(plan(url, dir, &name, opts).as_str())
            && self.conflict_locked(inner, url, dir, &name, opts).is_some_and(|hit| {
                hit["resumable"] == true && hit["id"] == id && hit["ticket"].as_str() == opts.duplicate_ticket.as_deref()
            })
    }

    fn conflict_locked(&self, inner: &Inner, url: &str, dir: &Path, name: &str, opts: &DownloadOptions) -> Option<Value> {
        let staged = opts.duplicate_staged;
        let target = dir.join(name);
        let mut holders = inner.records.values().filter(|r| self.holds_name(r, dir, name));
        // Sharing a workspace does not make A's row the owner of B's document.
        // Still reserve that physical name until Keep both picks a free one.
        let owner = if staged {
            // Prefer a pinned owner, then a legacy row that follows Settings.
            holders.by_ref().min_by_key(|r| {
                (r.delivery_tree != opts.duplicate_tree, r.delivery_tree.is_some(), r.url != url, r.added_at)
            })
        } else {
            holders.next()
        };
        let disk = !name.is_empty() && regular(&target);
        // A foreign name reserves space for Keep both, but the selected tree
        // may hold a numbered copy whose signed query was removed on restart.
        // Prefer literal matches. A restored match still needs the byte comparison.
        let foreign = staged && owner.is_some_and(|r| r.delivery_tree.is_some()
            && r.delivery_tree != opts.duplicate_tree);
        let links = || inner.records.values()
            .filter(|r| r.state != State::Gone && (r.url == url || same_link(r, url, &r.folder)));
        let selected_link = if staged && opts.duplicate_tree.is_some()
            && (foreign || (owner.is_none() && !disk))
        {
            links()
                .filter(|r| r.delivery_tree == opts.duplicate_tree && dir == Path::new(&r.folder))
                .min_by_key(|r| (r.url != url, r.added_at))
        } else {
            None
        };
        let hit = selected_link.or(owner).or_else(|| if disk { None } else {
            // An exact link can have several numbered copies. Prefer the original over a random id.
            links().min_by_key(|r| (r.url != url, r.added_at))
        });
        if let Some(r) = hit {
            let path = payload(r);
            // A shared staging path alone cannot identify the final destination.
            let same_tree = if staged {
                opts.duplicate_tree.is_some() && dir == Path::new(&r.folder)
                    && (r.delivery_tree.is_none() || r.delivery_tree == opts.duplicate_tree)
            } else {
                r.delivery_tree.is_none()
            };
            // With no held bytes there is no overlap proof. An automatic resume would
            // truncate a substituted part. A URL match can live under a different name.
            let resume = same_tree && stopped(r) && plain(r)
                && self.resume_work_safe(inner, r);
            // A ticket observes the current file, even if another app substituted it
            // before lookup. Only an empty reservation can be retired without deleting data.
            let replace = resume && !staged && owner.is_some() && holders.next().is_none()
                && !reserved(name) && name_of(r) == name && r.held == 0
                && absent(&target) && self.work_names_free(inner, dir, name);
            let reservation = foreign && selected_link.is_none()
                && r.url != url && !same_link(r, url, &r.folder);
            let state = if reservation { "staging" } else { state_name(r.state) };
            return Some(json!({"id":r.id, "name":name_of(r), "state":state,
                "ticket":ticket(url, &target, Some(r), &path, opts.duplicate_tree.as_deref()), "resumable":resume, "replaceable":replace}));
        }
        disk.then(|| json!({"state":"file", "name":name, "folder":dir, "ticket":ticket(url, &target, None, &target, opts.duplicate_tree.as_deref()),
            "resumable":false, "replaceable":false}))
    }

    pub fn download_conflict(&self, url: &str, options: &str) -> Result<Value, EngineError> {
        let opts = parse_options(options)?;
        let (clean, _) = parse_http_url(url)?;
        let dir = self.decision_folder(&opts);
        let name = opts.name.as_deref().map(sanitize_filename).unwrap_or_default();
        let inner = self.inner.lock();
        let hit = self.conflict_locked(&inner, clean.as_str(), &dir, &name, &opts);
        let selected_owner = opts.duplicate_staged && opts.duplicate_tree.is_some()
            && hit.as_ref().and_then(|h| h["id"].as_str()).and_then(|id| inner.records.get(id))
                .is_some_and(|r| r.delivery_tree == opts.duplicate_tree && self.holds_name(r, &dir, &name));
        drop(inner);
        let mut result = json!({"conflict": hit, "plan": plan(clean.as_str(), &dir, &name, &opts)});
        // The Android provider may have a document even when staging is empty.
        // Only send a relative path derived from the same sort plan as add.
        if opts.duplicate_staged && !selected_owner && !name.is_empty() {
            if let Some(base) = opts.folder.as_deref() {
                if let Ok(sub) = dir.strip_prefix(base) {
                    result["lookup"] = json!(sub.join(name));
                }
            }
        }
        Ok(result)
    }

    pub(super) fn claim(
        &self,
        inner: &Inner,
        url: &str,
        dir: &Path,
        opts: &DownloadOptions,
        action: &str,
    ) -> Result<String, EngineError> {
        let name = opts.name.as_deref().map(sanitize_filename).unwrap_or_default();
        if name.is_empty() || opts.stream.is_some() || opts.video.is_some() || opts.subfolder.is_some() || opts.extract_audio || opts.audio_format.is_some() {
            return Err(EngineError::new(ErrorCode::InvalidArgument, "Check the file name"));
        }
        if matches!(action, "check" | "keep")
            && ((opts.duplicate_staged && opts.duplicate_tree.is_none())
                || opts.duplicate_plan.as_deref() != Some(plan(url, dir, &name, opts).as_str()))
        {
            return Err(EngineError::duplicate(String::new()));
        }
        if action == "keep" {
            return self.keep_name(inner, dir, &name, None).ok_or_else(|| EngineError::duplicate(String::new()));
        }
        // Replacement is checked with the complete new record before publishing it.
        if action == "replace" { return Ok(name); }
        let hit = self.conflict_locked(inner, url, dir, &name, opts);
        if action != "check" || hit.is_some() {
            let id = hit.as_ref().and_then(|h| h["id"].as_str()).unwrap_or_default();
            return Err(EngineError::duplicate(id.to_owned()));
        }
        Ok(name)
    }

    /// SAVE_LOCK and inner are held until the new list and the in-memory records agree.
    pub(super) fn install_replacement(
        &self, inner: &mut Inner, new: &DlRecord, dir: &Path, opts: &DownloadOptions,
    ) -> Result<(), EngineError> {
        let name = name_of(new);
        let resolve = || self.conflict_locked(inner, &new.url, dir, name, opts);
        let hit = resolve().ok_or_else(|| EngineError::duplicate(String::new()))?;
        let id = hit["id"].as_str().unwrap_or_default();
        if hit["replaceable"] != true || hit["ticket"].as_str() != opts.duplicate_ticket.as_deref() {
            return Err(EngineError::duplicate(id.to_owned()));
        }
        // A paused task may still be unwinding. Never wait under the records lock.
        let _turn = match inner.live.get(id) {
            Some(live) => Some(live.turn.clone().try_lock_owned().map_err(|_| EngineError::duplicate(id.to_owned()))?),
            None => None,
        };
        // A restart must see either the untouched original or a recoverable replacement.
        // Use the same redacted record format as normal saves, including for signed URLs.
        let next = inner.records.values().filter(|r| r.id != id).chain(std::iter::once(new)).map(persisted).collect();
        if !self.write_snapshot(next, &inner.news) {
            return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't save the new download"));
        }
        // Another app could have changed the file while the list was being flushed.
        if resolve().as_ref() != Some(&hit) {
            if !self.write_snapshot(inner.records.values().map(persisted).collect(), &inner.news) {
                return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't restore the list. Check Transfers"));
            }
            return Err(EngineError::duplicate(id.to_owned()));
        }
        #[cfg(test)]
        if super::relink_tests::INTERRUPT_REPLACE.replace(false) {
            panic!("interrupted after publishing the replacement");
        }
        inner.records.remove(id);
        inner.live.remove(id);
        Ok(())
    }
}
