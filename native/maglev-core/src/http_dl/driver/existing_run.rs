//! Files already in the folder, as the driver meets them: the look at the first probe, and the user's answer.
//!
//! The pure rules are in `http_dl::existing`. A found file never changes without an answer: a finished file waits as
//! "Already here" until Keep file or Download again; Maglev's own part files wait for Continue or Start over (a plain
//! link's own part with the same link just continues). Another app's shorter file is offered as a part too; Continue
//! takes it over through the folder the user allowed (`take_over_part`), the same way a torrent's files are.

use super::*;
use crate::http_dl::existing::{
    self, may_adopt, mp4_facts, sample_slices, video_matches, Existing, Kind, TrackFact, TrackUnit,
};

/// What the first probe found next to the name the download wants.
pub(super) enum Inspect {
    /// Nothing usable: pick a free name as before.
    Fresh,
    /// An own file of the same name that is a different file: free name, with a notice saying why.
    Different,
    /// Maglev's own part and record for this link: keep the name, the transfer continues from the record.
    Adopt(Option<(u64, publication::Identity)>),
    /// Ask the user.
    Hold(Existing),
}

/// The number of `part` when it is Maglev's own copy of this download's file from a Continue cut short: Maglev can write
/// it, and its resume record names this link and size and describes exactly the bytes in it.
fn own_leftover(part: &Path, side: &Path, side_url: &str, total: u64) -> Option<publication::Identity> {
    let rec = Sidecar::load(side)?;
    let file = publication::read_regular(part).ok()?;
    let own = crate::types::can_open_for_write(part) && rec.url == safe_url(side_url) && rec.total == Some(total)
        && rec.resume_offset() == file.metadata().ok()?.len()
        && rec.tail.is_some() && rec.tail == publication::tail_of(&file, &rec);
    own.then(|| publication::identity(&file).ok()).flatten()
}

/// True when `side` is a resume record for this link and size.
fn own_record(side: &Path, side_url: &str, total: u64) -> bool {
    Sidecar::load(side).is_some_and(|rec| rec.url == safe_url(side_url) && rec.total == Some(total))
}

fn different_notice(wanted: &str, name: &str) -> String {
    format!("A different file called {wanted} was already here. This one is saved as {name}.")
}

impl Downloads {
    /// Looks at `wanted` in the record's folder. Reads the network only for a few slices of a finished file or a part.
    pub(super) async fn inspect_link(&self, id: &str, client: &Client, reply: &ProbeReply, wanted: &str, body: &mut ProbeBody) -> Inspect {
        let Some((folder, links, auth, hdrs, video, url)) = self.update(id, |r, l| {
            (
                PathBuf::from(&r.folder),
                [safe_url(&sidecar_url(r)), safe_url(&r.url)],
                l.auth.clone(),
                LinkHeaders::from_live(l),
                r.video.clone(),
                r.url.clone(),
            )
        }) else {
            return Inspect::Fresh;
        };
        // Another download of the list has this name: its part and record are its own, and this one gets a free name.
        let taken = self.inner.lock().records.values().any(|r| r.id != id && r.name == wanted && Path::new(&r.folder) == folder);
        if taken {
            return Inspect::Fresh;
        }
        let origin = video.as_ref().and_then(|v| v.sidecar_origin());
        let final_link = safe_url(&reply.final_url);
        let part = part_path(&folder, wanted);
        let side_path = sidecar_path(&folder, wanted);
        if let (Some(mut side), true) = (Sidecar::load(&side_path), part.is_file()) {
            // A comparison may need the origin's only connection.
            *body = None;
            let same_link = links.iter().chain(std::iter::once(&final_link)).any(|l| may_adopt(&side, l, origin.as_deref()));
            // A split download has holes between its parts: its bytes are summed, and the file must reach the end of
            // the last range it claims.
            let held = side.held();
            let ranges = complete_ranges(&side.segments);
            let last_end = ranges.last().map(|r| r.1).unwrap_or(0);
            let len = part.metadata().map(|m| m.len()).unwrap_or(0);
            // A stream record of the same video is a different layout, never a single file's offset.
            if same_link && side.stream.is_none() && held > 0 && len >= last_end && side.total == reply.info.size {
                if origin.is_none() {
                    // An orphaned sidecar has no private target key. Its redacted link cannot
                    // establish that a redirect with the same tag still names these bytes.
                    if side.validator.as_deref().is_some_and(crate::http_dl::rules::strong_etag)
                        && target_key(&side.url) != reply.target
                    {
                        return Inspect::Fresh;
                    }
                    // A saved prefix reduces the reservation only when it will be reused in
                    // place. A split layout or a legacy copy may still need the full size.
                    let prefix = side.resume_offset();
                    if reply.info.resumable && side.name == wanted && side.validator == reply.info.validator
                        && side.validator.as_deref().is_some_and(crate::http_dl::rules::strong_etag)
                        && side.total.is_some_and(|n| prefix > 0 && prefix < n && side.segments[0].end == n - 1)
                        && side.tail.is_some()
                    {
                        let identity = tokio::task::block_in_place(|| {
                            let file = publication::read_regular(&part).ok()?;
                            if publication::tail_of(&file, &side) != side.tail { return None; }
                            publication::identity(&file).ok()
                        });
                        return match identity {
                            Some(id) => Inspect::Adopt(Some((prefix, id))),
                            None => Inspect::Fresh,
                        };
                    }
                    return Inspect::Adopt(None);
                }
                // A video's media link is signed anew on every read, so its validator may differ: the last bytes of
                // the longest finished range are compared with the new link instead. Two links without a validator prove
                // nothing either.
                let ok = if side.validator.is_some() && side.validator == reply.info.validator {
                    true
                } else {
                    let (lo, hi) = ranges.iter().copied().max_by_key(|(lo, hi)| hi - lo).unwrap_or((0, 0));
                    let n = (hi - lo).min(existing::SAMPLE_LEN);
                    let off = hi - n;
                    match (fetch_slice(client, &url, auth.as_ref(), &hdrs, off, n).await, read_local(&part, off, n)) {
                        (Some(a), Ok(b)) => a == b,
                        _ => false,
                    }
                };
                if ok {
                    if side.validator != reply.info.validator {
                        side.validator = reply.info.validator.clone();
                        let _ = side.save(&side_path);
                    }
                    return Inspect::Hold(Existing {
                        kind: Kind::Part,
                        own: true,
                        checked: true,
                        size: reply.info.size,
                        height: None,
                        duration_secs: None,
                        tracks: vec![TrackFact { role: "main".into(), done: held, total: reply.info.size.unwrap_or(0), unit: TrackUnit::Bytes }],
                    });
                }
                return Inspect::Fresh;
            }
        }
        let fin = final_path(&folder, wanted);
        let Ok(meta) = std::fs::metadata(&fin) else { return Inspect::Fresh };
        if !meta.is_file() {
            return Inspect::Fresh;
        }
        *body = None;
        let size = meta.len();
        let own = File::open(&fin).is_ok();
        // Another downloader's shorter file of this name (one that writes in place): offered as a part to continue,
        // taken over through the folder the user allows (`take_over_part`). Only with a server that answers ranges and
        // names its file, so the copy can be compared with the link and the rest asked for with If-Range.
        if !own && video.is_none() && size > 0 && reply.info.size.is_some_and(|t| size < t) && reply.ranges_ok && reply.info.validator.is_some() {
            return Inspect::Hold(Existing {
                kind: Kind::Part,
                own: false,
                checked: false,
                size: reply.info.size,
                height: None,
                duration_secs: None,
                tracks: vec![TrackFact { role: "main".into(), done: size, total: reply.info.size.unwrap_or(0), unit: TrackUnit::Bytes }],
            });
        }
        let mut found = Existing { kind: Kind::Finished, own, checked: false, size: Some(size), height: None, duration_secs: None, tracks: Vec::new() };
        if let Some(v) = video.as_ref() {
            if own {
                if let Some(f) = File::open(&fin).ok().and_then(|mut f| mp4_facts(&mut f)) {
                    if !video_matches(&f, v.duration_sec, v.height) {
                        return Inspect::Different;
                    }
                    found.checked = true;
                    found.height = f.height;
                    found.duration_secs = Some(f.duration_secs.round() as u64);
                }
            }
            return Inspect::Hold(found);
        }
        // A plain link: the same size, then a few samples against the link.
        if reply.info.size != Some(size) {
            return Inspect::Fresh;
        }
        if own && (reply.ranges_ok || reply.info.resumable) {
            for (off, n) in sample_slices(size) {
                match (fetch_slice(client, &url, auth.as_ref(), &hdrs, off, n).await, read_local(&fin, off, n)) {
                    (Some(a), Ok(b)) if a == b => found.checked = true,
                    (Some(_), _) => return Inspect::Different,
                    // The link would not answer: nothing was compared, so nothing is claimed.
                    _ => {
                        found.checked = false;
                        break;
                    }
                }
            }
        }
        Inspect::Hold(found)
    }

    /// The same look for a stream or a joined pair of a video-site read: Maglev's own parts of the same video, or its
    /// finished file. A stream with no video mark (a browser find) is never adopted.
    pub(super) fn inspect_stream(&self, id: &str, wanted: &str, tracks: &[(String, usize)]) -> (Inspect, u64) {
        let fresh = (Inspect::Fresh, 0);
        let Some((folder, video)) = self.update(id, |r, _| (PathBuf::from(&r.folder), r.video.clone())) else { return fresh };
        let Some(video) = video else { return fresh };
        let Some(origin) = video.sidecar_origin() else { return fresh };
        let part_names = [format!("{wanted}.part"), format!("{wanted}.video.part"), format!("{wanted}.audio.part")];
        let any_part = part_names.iter().any(|n| folder.join(n).is_file());
        if any_part {
            let side = Sidecar::load(&sidecar_path(&folder, wanted));
            let Some(st) = side.as_ref().filter(|s| s.origin.as_deref() == Some(origin.as_str())).and_then(|s| s.stream.as_ref()) else {
                return fresh;
            };
            let same_shape = st.tracks.len() == tracks.len() && st.tracks.iter().zip(tracks).all(|(a, (_, n))| a.total == *n);
            let readable = part_names.iter().filter(|n| folder.join(n).is_file()).all(|n| File::open(folder.join(n)).is_ok());
            if same_shape && readable && st.tracks.iter().any(|t| t.done > 0) {
                let facts = st.tracks.iter().zip(tracks).map(|(a, (role, n))| TrackFact { role: role.clone(), done: a.done as u64, total: *n as u64, unit: TrackUnit::Parts }).collect();
                // The facts count parts for the sheet; what the part files hold is bytes, kept apart for `held`.
                let bytes = st.tracks.iter().map(|t| t.bytes).sum();
                return (Inspect::Hold(Existing { kind: Kind::Part, own: true, checked: true, size: None, height: None, duration_secs: None, tracks: facts }), bytes);
            }
            return fresh;
        }
        let fin = final_path(&folder, wanted);
        let Ok(meta) = std::fs::metadata(&fin) else { return fresh };
        if !meta.is_file() {
            return fresh;
        }
        let mut found = Existing { kind: Kind::Finished, own: false, checked: false, size: Some(meta.len()), height: None, duration_secs: None, tracks: Vec::new() };
        if let Ok(mut f) = File::open(&fin) {
            found.own = true;
            if let Some(m) = mp4_facts(&mut f) {
                if !video_matches(&m, video.duration_sec, video.height) {
                    return (Inspect::Different, 0);
                }
                found.checked = true;
                found.height = m.height;
                found.duration_secs = Some(m.duration_secs.round() as u64);
            }
        }
        (Inspect::Hold(found), 0)
    }

    /// Stores what the probe found on the record (the lock is held by the caller). Picks the name: the wanted one for a
    /// part to continue or a file to ask about, a free one otherwise.
    pub(super) fn apply_inspect(rec: &mut DlRecord, found: Inspect, wanted: &str, taken: impl Fn(&str) -> bool) -> Result<(), ProbeFail> {
        match found {
            Inspect::Adopt(prefix) => {
                rec.name = wanted.to_string();
                rec.adopted = true;
                if let Some((held, identity)) = prefix {
                    rec.held = held;
                    rec.part_identity = Some(identity);
                }
                // The part was on disk before this add: the finished file is partly an earlier download's.
                rec.kept_existing = true;
            }
            Inspect::Hold(e) => {
                rec.name = wanted.to_string();
                rec.adopted = e.kind == Kind::Part;
                rec.held = if e.kind == Kind::Part { existing::held_bytes(&e).min(rec.size.unwrap_or(u64::MAX)) } else { 0 };
                rec.existing = Some(e);
            }
            other => {
                rec.name = duplicates::available_name(wanted, taken).ok_or(ProbeFail::Enospc)?;
                if matches!(other, Inspect::Different) {
                    rec.notice = Some(different_notice(wanted, &rec.name));
                }
            }
        }
        Ok(())
    }

    /// The user's answer for a download that waits on a file already in the folder.
    /// `keep` and `again` for a finished file; `continue` and `start_over` for a part.
    pub fn resolve_existing(self: &Arc<Self>, id: &str, action: &str) -> Result<(), EngineError> {
        let Some((existing, name, folder)) = self.update(id, |r, _| (r.existing.clone(), r.name.clone(), PathBuf::from(&r.folder))) else {
            return Err(EngineError::not_found());
        };
        let Some(ex) = existing else {
            return Err(EngineError::new(ErrorCode::InvalidState, "This download isn't waiting on a file"));
        };
        self.started_by_hand(id);
        let bad = || Err(EngineError::new(ErrorCode::InvalidArgument, "That answer doesn't fit this file"));
        match (ex.kind, action) {
            (Kind::Finished, "keep") => {
                if ex.own {
                    // The file is Maglev's own: it shows as done.
                    self.update(id, |r, _| {
                        r.existing = None;
                        r.size = ex.size;
                        r.held = ex.size.unwrap_or(0);
                        r.state = State::Finished;
                        r.paused_tag = None;
                        r.kept_existing = true;
                    });
                    self.save();
                } else {
                    // Another app's file: Maglev can't open it, so nothing is added to the list.
                    self.dispatch(id, Event::Remove { delete_files: false });
                }
                Ok(())
            }
            // Another app's part: Continue goes through `take_over_part`, which needs the folder grant.
            (Kind::Part, "continue") if !ex.own => {
                Err(EngineError::new(ErrorCode::Permission, "Allow this folder for Maglev first."))
            }
            (Kind::Part, "continue") => {
                self.update(id, |r, _| {
                    r.existing = None;
                    r.kept_existing = true;
                });
                self.save();
                self.release_hold(id)?;
                Ok(())
            }
            // Another app's part stays where it is: starting over means a new name beside it.
            // A Continue that Android cut short between its copy and the delete leaves Maglev's own part and record
            // beside the other app's file; with the original still there they hold nothing it doesn't, so they go.
            (Kind::Part, "start_over") if !ex.own => {
                let (side_url, total) = self.update(id, |r, _| (sidecar_url(r), r.size)).unwrap_or_default();
                let (part, side) = (part_path(&folder, &name), sidecar_path(&folder, &name));
                if let Some(total) = total.filter(|_| final_path(&folder, &name).symlink_metadata().is_ok()) {
                    if let Some(own) = own_leftover(&part, &side, &side_url, total) {
                        super::publication::retire_path(&part, Some(own));
                        super::publication::preserve_checkpoint(&side);
                    } else if part.symlink_metadata().is_err() && own_record(&side, &side_url, total) {
                        // Cut short after its record was saved and before the copy took the part's name: the record
                        // describes no bytes, and the copy under this download's temp name is dropped with it.
                        super::publication::preserve_checkpoint(&side);
                        super::publication::retire_path(&crate::takeover::temp_path(&part, &crate::takeover::run_tag(id)), None);
                    }
                }
                self.resolve_existing(id, "again_beside")
            }
            (Kind::Finished, "again") | (Kind::Part, "again_beside") => {
                {
                    let mut inner = self.inner.lock();
                    let Some(r) = inner.records.get(id) else { return Err(EngineError::not_found()) };
                    if r.existing.as_ref() != Some(&ex) || r.name != name || Path::new(&r.folder) != folder {
                        return Err(EngineError::new(ErrorCode::InvalidState, "This download isn't waiting on that file"));
                    }
                    let reserved = self.reserved_names(&inner, &folder, Some(id));
                    let fresh = duplicates::available_name(&name, |n| {
                        n == name || duplicates::name_taken(&folder, n, &reserved, None)
                    }).ok_or_else(|| EngineError::new(ErrorCode::Unsupported, "Pick another name for this download"))?;
                    let r = inner.records.get_mut(id).ok_or_else(EngineError::not_found)?;
                    r.name = fresh;
                    r.existing = None;
                    r.adopted = false;
                    r.held = 0;
                    r.notice = None;
                }
                self.save();
                self.release_hold(id)?;
                Ok(())
            }
            (Kind::Part, "start_over") => {
                self.update_side(id, |r, _| {
                    Self::reset_partial(r)?;
                    r.existing = None;
                    r.adopted = false;
                    r.held = 0;
                    Ok(())
                }).unwrap_or(Ok(())).map_err(|ev: Event| super::actions::storage_error(&ev))?;
                self.save();
                self.release_hold(id)?;
                Ok(())
            }
            _ => bad(),
        }
    }

    /// Continue for another app's shorter file of this name: it is copied through the folder the user allowed into this
    /// download's own part file, its last 64 KiB are compared with the link, a resume record is written, and only then is
    /// the original deleted through the provider (after checking it didn't change). A copy that doesn't match the link
    /// is dropped and the download gets a new name beside the file, with a notice saying why. Blocking; call from IO.
    pub fn take_over_part(self: &Arc<Self>, id: &str, io: &mut dyn crate::takeover::ProviderIo) -> Result<(), EngineError> {
        use crate::takeover::{claim, rename_no_replace, run_tag, temp_path, unchanged, Stamp};
        use std::os::unix::fs::FileExt;
        let Some((existing, name, folder, total, validator, url, side_url, auth, hdrs)) = self.update(id, |r, l| {
            (
                r.existing.clone(),
                r.name.clone(),
                PathBuf::from(&r.folder),
                r.size,
                r.validator.clone(),
                r.url.clone(),
                sidecar_url(r),
                l.auth.clone(),
                LinkHeaders::from_live(l),
            )
        }) else {
            return Err(EngineError::not_found());
        };
        if !existing.as_ref().is_some_and(|e| e.kind == Kind::Part && !e.own) {
            return Err(EngineError::new(ErrorCode::InvalidState, "This download isn't waiting on a file"));
        }
        let total = total.ok_or_else(|| EngineError::new(ErrorCode::InvalidState, "This download isn't waiting on a file"))?;
        let no_access = || EngineError::new(ErrorCode::Permission, "No access to this folder");
        let fin = final_path(&folder, &name);
        let part = part_path(&folder, &name);
        let side = sidecar_path(&folder, &name);
        let fin_s = fin.to_string_lossy().into_owned();
        // One Continue at a time for this download and for this file: a second one would delete the copy the first
        // just made, and the first would then delete the original.
        let Some(_claim) = claim(vec![format!("download:{id}"), crate::takeover::claim_key(&fin)]) else {
            return Err(EngineError::new(ErrorCode::InvalidState, "This file is already being continued."));
        };
        // Nothing is cleaned up unless the original is there: every file below is then only a copy of it.
        if fin.symlink_metadata().is_err() {
            return Err(EngineError::new(ErrorCode::InvalidState, "This file isn't here any more."));
        }
        // This download's own temporary name: a copy an earlier Continue left when Android closed Maglev.
        let temp = temp_path(&part, &run_tag(id));
        let _ = std::fs::remove_file(&temp);
        let src = io.open(&fin_s).ok_or_else(no_access)?;
        let stamp = Stamp::of(&src).map_err(|_| no_access())?;
        if stamp.size == 0 || stamp.size >= total {
            return Err(EngineError::new(ErrorCode::InvalidState, "This file isn't part of the link any more."));
        }
        if free_space(&folder).is_some_and(|f| f < stamp.size.saturating_add(crate::takeover::SPACE_MARGIN)) {
            return Err(EngineError::new(ErrorCode::DiskFull, "Not enough space to continue this file."));
        }
        let copy = (|| -> io::Result<()> {
            let out = std::fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
            let mut buf = vec![0u8; 1024 * 1024];
            let mut at = 0u64;
            while at < stamp.size {
                let n = (stamp.size - at).min(buf.len() as u64) as usize;
                src.read_exact_at(&mut buf[..n], at)?;
                out.write_all_at(&buf[..n], at)?;
                at += n as u64;
            }
            out.sync_all()
        })();
        if copy.is_err() {
            let _ = std::fs::remove_file(&temp);
            return Err(no_access());
        }
        // The end of what is there, compared with the same bytes from the link.
        let (off, n) = (stamp.size - stamp.size.min(existing::SAMPLE_LEN), stamp.size.min(existing::SAMPLE_LEN));
        let client = self.client_for_id(id)?;
        let remote = self.handle.block_on(fetch_slice(&client, &url, auth.as_ref(), &hdrs, off, n));
        let same = match (remote, read_local(&temp, off, n)) {
            (Some(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same {
            let _ = std::fs::remove_file(&temp);
            self.resolve_existing(id, "again_beside")?;
            let fresh = self.update(id, |r, _| r.name.clone()).unwrap_or_default();
            self.update(id, |r, _| r.notice = Some(different_notice(&name, &fresh)));
            self.save();
            return Ok(());
        }
        // A part already at the name goes only when it is provably Maglev's own copy of this file from a Continue cut
        // short; anything else there is left alone and this Continue stops.
        if part.symlink_metadata().is_ok() {
            // Beside Maglev's record, an empty part is the name an earlier Continue had reserved for this copy.
            let reserved = own_record(&side, &side_url, total) && crate::moves::is_reserved(&part);
            let gone = if reserved { publication::drop_empty(&part) } else {
                own_leftover(&part, &side, &side_url, total).is_some_and(|own| publication::retire_path(&part, Some(own)))
            };
            if !gone {
                let _ = std::fs::remove_file(&temp);
                return Err(EngineError::new(ErrorCode::InvalidState, "Another part of this file is already here."));
            }
            let _ = std::fs::remove_file(&side);
        }
        // The record is saved before the copy takes the part's name. Android can close Maglev between the two steps:
        // a part with no record would be refused by every later Continue (nothing proves it is Maglev's copy), while a
        // record with no part holds no bytes, and the next Continue writes it again over this download's own temp copy.
        let mut record = Sidecar::new(&side_url, &name, Some(total), validator);
        record.set_single_pos(stamp.size);
        record.tail = std::fs::File::open(&temp).ok().and_then(|f| publication::tail_of(&f, &record));
        if record.save(&side).is_err() {
            let _ = std::fs::remove_file(&temp);
            let _ = std::fs::remove_file(&side);
            return Err(EngineError::internal("Couldn't continue this file. Try again."));
        }
        let part_identity = std::fs::File::open(&temp).and_then(|f| super::publication::identity(&f))
            .map_err(|_| no_access())?;
        if rename_no_replace(&temp, &part).is_err() {
            let _ = std::fs::remove_file(&temp);
            let _ = std::fs::remove_file(&side);
            return Err(EngineError::internal("Couldn't continue this file. Try again."));
        }
        // The copy is dropped only while the original still holds its bytes.
        let drop_copy = || {
            if fin.symlink_metadata().is_ok() {
                if publication::retire_path(&part, Some(part_identity)) { let _ = std::fs::remove_file(&side); }
            }
        };
        // The other app's file goes only once Maglev's copy holds the same bytes and it hasn't changed meanwhile. The
        // provider's answer alone isn't trusted: afterwards the name is looked at again.
        let fresh_ok = io.open(&fin_s).is_some_and(|f| unchanged(&stamp, &f, &part));
        if fresh_ok {
            let _ = io.delete(&fin_s);
        }
        let original_left = fin.symlink_metadata().is_ok() && io.open(&fin_s).is_some_and(|f| unchanged(&stamp, &f, &part));
        if original_left || (!fresh_ok && fin.symlink_metadata().is_ok()) {
            drop_copy();
            return Err(if fresh_ok { no_access() } else { EngineError::new(ErrorCode::InvalidState, "The file changed. Try again.") });
        }
        self.update(id, |r, _| {
            r.existing = None;
            r.adopted = true;
            r.part_identity = Some(part_identity);
            r.part_created = true;
            r.held = stamp.size;
            // Continue is a start by hand (`started_by_hand`), saved here with the file it now has.
            r.queued = false;
        });
        self.save();
        self.release_hold(id)?;
        Ok(())
    }

    /// Lets a download that waited on an answer go on.
    fn release_hold(self: &Arc<Self>, id: &str) -> Result<(), EngineError> {
        if matches!(self.state_of(id), Some(State::Paused(_))) {
            self.resume(id)?;
        }
        Ok(())
    }

    /// A download that waits on a file already there must not start by itself: a resume, a retry or the end of a
    /// governance pause all pass through here.
    pub(super) fn is_held(&self, id: &str) -> bool {
        self.update(id, |r, _| r.existing.is_some()).unwrap_or(false)
    }

    /// A transfer that probed by itself (a restored add, one a rule had paused) found a file already there: it waits.
    /// A skipped playlist item is answered at once.
    pub(super) fn hold_if_existing(self: &Arc<Self>, id: &str) -> bool {
        if self.auto_keep_if_skipped(id) {
            return true;
        }
        if !self.is_held(id) {
            return false;
        }
        self.dispatch(id, Event::UserPause);
        true
    }

    /// Playlist adds skip a finished file without asking: an own one shows as done, another app's leaves nothing.
    pub(super) fn auto_keep_if_skipped(self: &Arc<Self>, id: &str) -> bool {
        let skip = self
            .update(id, |r, _| r.existing.as_ref().is_some_and(|e| e.kind == Kind::Finished) && r.video.as_ref().is_some_and(|v| v.skip_existing))
            .unwrap_or(false);
        skip && self.resolve_existing(id, "keep").is_ok()
    }

    /// Before a stream track continues from an adopted record: segment `done - 1` is fetched again and must equal the
    /// last `last_len` bytes of the part. A track that is one finished file is checked by its length, its middle and its end
    /// instead, so it isn't fetched twice; the end alone is the same silence in many sound tracks.
    /// False means this track starts over, also when it couldn't be checked.
    pub(super) async fn last_segment_holds(
        &self,
        ctx: &stream::fetch::ReqCtx,
        track: &stream::TrackPlan,
        saved: &crate::http_dl::sidecar::TrackSide,
        file: &File,
        bytes: u64,
    ) -> bool {
        let Some(item) = saved.done.checked_sub(1).and_then(|i| track.items.get(i)) else { return false };
        let Some(n) = saved.last_len.filter(|n| *n > 0 && *n <= bytes) else { return false };
        // The saved lengths are held against the file before anything is fetched or a buffer is made for them.
        if !file.metadata().is_ok_and(|m| m.len() >= bytes) {
            return false;
        }
        let at = |from: u64, len: u64| {
            use std::os::unix::fs::FileExt;
            let mut slice = vec![0u8; len as usize];
            file.read_exact_at(&mut slice, from).ok().map(|_| slice)
        };
        let on_disk = |len: u64| at(bytes - len, len);
        if item.whole_file {
            // The end first: it is where two files of one length differ most often. The start is left out, since it is mostly
            // the format's own header.
            for (from, len) in existing::sample_slices(n).into_iter().rev().take(2) {
                match stream::fetch::fetch_slice(ctx, &item.url, n, from, len).await {
                    Ok(theirs) if at(bytes - n + from, len).is_some_and(|ours| ours == theirs) => {}
                    // Only whole, or with no length: small enough to compare it all, or not checked.
                    Err(stream::fetch::FetchFail::RangeIgnored) if n <= stream::MAX_SEGMENT_BYTES => {
                        let Ok(whole) = stream::fetch::fetch_vec(ctx, &item.url, None, n).await else { return false };
                        return whole.len() as u64 == n && on_disk(n).is_some_and(|tail| tail == whole);
                    }
                    _ => return false,
                }
            }
            return true;
        }
        let Ok(raw) = stream::fetch::fetch_vec(ctx, &item.url, item.range, stream::MAX_SEGMENT_BYTES).await else { return false };
        let data = match &item.key {
            None => raw,
            Some(k) => {
                let Ok(key) = stream::fetch::fetch_vec(ctx, &k.uri, None, 64).await else { return false };
                let Ok(key): Result<[u8; 16], _> = key.try_into() else { return false };
                match stream::fetch::decrypt_aes128_cbc(&key, &k.iv, raw) {
                    Ok(d) => d,
                    Err(_) => return false,
                }
            }
        };
        let Some(data) = track.with_init(saved.done - 1, data) else { return false };
        let caption;
        let slice = if matches!(track.role, stream::TrackRole::Vtt | stream::TrackRole::Ttml) {
            let Some(text) = stream::captions::text(track.role, saved.done - 1, &data) else { return false };
            caption = text;
            &caption[..]
        } else if track.fmp4 { &data[..] } else { super::stream_run::strip_ts_prefix(&data) };
        slice.len() as u64 == n && on_disk(n).is_some_and(|tail| stream::plan::last_segment_matches(saved, slice, &tail))
    }
}
