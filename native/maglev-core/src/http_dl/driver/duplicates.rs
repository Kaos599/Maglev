//! Interactive adds reserve their proposed name under the same lock as insertion.
use super::*;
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
    let stamp = std::fs::symlink_metadata(path).ok().map(|m| {
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt;
            (m.dev(), m.ino(), m.ctime(), m.ctime_nsec())
        };
        #[cfg(not(unix))]
        let identity = ();
        (identity, m.len(), m.modified().ok(), m.is_file())
    });
    format!("{:016x}", KEY.get_or_init(RandomState::new).hash_one((url, target, record, path, stamp, tree)))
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
            let resume = same_tree && stopped(r) && plain(r);
            // A URL alone does not authorize removing a different destination. A reserved
            // name (before the first probe) does not own any partial file found under it.
            let owned = !r.name.is_empty() && r.name == name && !r.sort_pending;
            let replace = !staged && same_tree && owner.is_some() && holders.next().is_none()
                && !reserved(name) && name_of(r) == name && plain(r)
                && if r.state == State::Finished {
                    owned && disk && regular(&path)
                } else {
                    resume && !disk && ((owned && regular(&path)) || (r.held == 0 && !path.exists()))
                };
            let reservation = foreign && selected_link.is_none()
                && r.url != url && !same_link(r, url, &r.folder);
            let state = if reservation { "staging" } else { state_name(r.state) };
            return Some(json!({"id":r.id, "name":name_of(r), "state":state,
                "ticket":ticket(url, &target, Some(r), &path, opts.duplicate_tree.as_deref()), "resumable":resume, "replaceable":replace}));
        }
        disk.then(|| json!({"state":"file", "name":name, "folder":dir, "ticket":ticket(url, &target, None, &target, opts.duplicate_tree.as_deref()),
            "resumable":false, "replaceable":!staged && !reserved(name)}))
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
            let taken = |n: &str| {
                dir.join(n).exists() || part_path(dir, n).exists()
                    || inner.records.values().any(|r| self.holds_name(r, dir, n))
            };
            let free = unique_name(&name, taken);
            if taken(&free) { return Err(EngineError::duplicate(String::new())); }
            return Ok(free);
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
        let record = inner.records.get(id);
        let path = record.map(payload).unwrap_or_else(|| dir.join(name));
        let owned = record.is_none_or(|r| !r.name.is_empty() && !r.sort_pending);
        let unlink = regular(&path) && owned;
        if !unlink && (hit["state"] == "file" || hit["state"] == "finished" || path.exists()) {
            return Err(EngineError::duplicate(id.to_owned()));
        }
        // A restart must see either the untouched original or a recoverable replacement.
        // Use the same redacted record format as normal saves, including for signed URLs.
        let next = inner.records.values().filter(|r| r.id != id).chain(std::iter::once(new)).map(persisted).collect();
        if !self.write_snapshot(next) {
            return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't save the new download"));
        }
        // Another app could have changed the file while the list was being flushed.
        let stale = resolve().as_ref() != Some(&hit);
        if stale || (unlink && std::fs::remove_file(&path).is_err()) {
            if !self.write_snapshot(inner.records.values().map(persisted).collect()) {
                return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't restore the list. Check Transfers"));
            }
            return Err(if stale { EngineError::duplicate(id.to_owned()) }
                else { EngineError::new(ErrorCode::InvalidState, "Couldn't replace the file") });
        }
        #[cfg(test)]
        if super::relink_tests::INTERRUPT_REPLACE.replace(false) {
            panic!("interrupted after unlink");
        }
        if !id.is_empty() {
            let side = sidecar_path(dir, name);
            if owned && hit["state"] != "finished" && regular(&side)
                && Sidecar::load(&side).is_some_and(|s| s.name == name && s.stream.is_none())
            {
                let _ = std::fs::remove_file(side);
            }
            inner.records.remove(id);
            inner.live.remove(id);
        }
        Ok(())
    }
}
