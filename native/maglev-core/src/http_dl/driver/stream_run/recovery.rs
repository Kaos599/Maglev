use super::*;
use std::os::unix::fs::{FileExt, MetadataExt, OpenOptionsExt};
use stream::TrackRole;

type Stamp = (u64, u64, u64, i64, i64);

fn stamp(metadata: std::fs::Metadata) -> Option<Stamp> {
    metadata.is_file().then(|| (metadata.dev(), metadata.ino(), metadata.len(), metadata.mtime(), metadata.mtime_nsec()))
}

/// Hold the files used for verification and append through those same handles.
pub(super) struct Recovered {
    side: Sidecar,
    runs: Vec<(TrackRole, Stamp, TrackRun)>,
}

impl Recovered {
    pub(super) fn unchanged(&self, folder: &Path, name: &str) -> bool {
        if Sidecar::load(&sidecar_path(folder, name)).as_ref() != Some(&self.side) {
            return false;
        }
        [TrackRole::Main, TrackRole::Video, TrackRole::Audio].into_iter().all(|role| {
            let path = folder.join(plan::part_file_name(name, role));
            let entry = self.runs.iter().find(|(r, _, _)| plan::part_file_name(name, *r) == plan::part_file_name(name, role));
            match (entry, std::fs::symlink_metadata(path)) {
                (None, Err(e)) => e.kind() == std::io::ErrorKind::NotFound,
                (Some((_, expected, _)), Ok(info)) => stamp(info) == Some(*expected),
                _ => false,
            }
        })
    }

    pub(super) fn verified_parts(&self, name: &str) -> Vec<(String, (u64, u64))> {
        self.runs.iter().map(|(role, stamp, _)| (plan::part_file_name(name, *role), (stamp.0, stamp.1))).collect()
    }

    pub(super) fn into_runs(self) -> Vec<TrackRun> {
        self.runs.into_iter().map(|(_, _, run)| run).collect()
    }
}

pub(super) type Failure = continuity::Failure<FetchFail>;

/// An old position is usable only after comparing all saved bytes in writer
/// order, including the init map. A verified transfer never falls back to zero.
pub(super) async fn verify(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, memory: &Arc<stream::SegmentMemory>, folder: &Path, name: &str, held: u64, done: usize,
    tracks: &[TrackPlan], current: impl Fn() -> bool + Sync,
) -> Result<Recovered, Failure> {
    let mismatch = || Failure::Mismatch;
    let side = Sidecar::load(&sidecar_path(folder, name)).filter(|s| s.name == name).ok_or_else(mismatch)?;
    let saved = &side.stream.as_ref().ok_or_else(mismatch)?.tracks;
    if saved.len() != tracks.len() || held == 0
        || saved.iter().try_fold(0u64, |n, s| n.checked_add(s.bytes)) != Some(held)
        || saved.iter().try_fold(0usize, |n, s| n.checked_add(s.done)) != Some(done)
    {
        return Err(mismatch());
    }
    let mut runs = Vec::new();
    for (track, old) in tracks.iter().zip(saved) {
        let mut old = old.clone();
        track.leave_out_gaps(&mut old);
        let path = folder.join(plan::part_file_name(name, track.role));
        let mut file = OpenOptions::new().read(true).write(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(path).map_err(|_| mismatch())?;
        let before = file.metadata().ok().and_then(stamp).filter(|m| m.2 == old.bytes).ok_or_else(mismatch)?;
        let ok = check_prefix(ctx, versions, memory, &mut file, &old, track, true, &current).await?;
        runs.push((track.role, before, TrackRun {
            needs_sync: true,
            file: Arc::new(file), done: ok.done, bytes: ok.bytes, last_len: ok.last_len,
        }));
    }
    let recovered = Recovered { side, runs };
    if !current() || !recovered.unchanged(folder, name) {
        return Err(mismatch());
    }
    Ok(recovered)
}

/// Re-read precisely the committed bytes. An ordinary restart may have an unsynced
/// tail, while a legacy relink separately requires the exact original file length.
pub(super) async fn check_prefix(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, memory: &Arc<stream::SegmentMemory>,
    file: &mut File, old: &TrackSide, track: &TrackPlan, legacy: bool, current: &(impl Fn() -> bool + Sync),
) -> Result<continuity::VerifiedPosition, Failure> {
    let mismatch = || Failure::Mismatch;
    let pos = continuity::Checkpoint { done: old.done, total: old.total, bytes: old.bytes, last_len: old.last_len };
    if track.items.iter().take(old.done).any(|s| s.whole_file || (legacy && s.key.is_some())) {
        return Err(mismatch());
    }
    // An fMP4 track may start with an initialization map. A map alone
    // doesn't identify any of the media which would follow.
    let budget = memory.budget(MAX_SEGMENT_BYTES);
    let whole = fetch::WholeFile::default();
    if track.role == TrackRole::Vtt {
        verify_captions(ctx, versions, &budget, track, pos, file, current).await?;
        return Ok(continuity::VerifiedPosition { done: old.done, bytes: old.bytes, last_len: old.last_len.unwrap_or(0) });
    }
    std::io::Seek::rewind(file).map_err(|_| mismatch())?;
    let mut prefix = std::io::Read::take(file, old.bytes);
    continuity::verify(&mut prefix, pos, track.items.len(), if legacy { track.init_items } else { 0 }, |i| {
        // The previous item has been compared and dropped before the next fetch.
        if i > 0 { budget.release(i - 1); }
        let budget = &budget;
        let active = current();
        let whole = &whole;
        async move {
            if !active { return Err(FetchFail::Short); }
            as_written(ctx, versions, budget, track, i, Some(whole)).await?.ok_or(FetchFail::Short)
        }
    }).await
}

/// How long part `i` of a WebVTT track is in the file at `from`, when it is there. What a part is saved as depends on the
/// captions before it, which are read from the file too, and on the version of Maglev that saved it.
fn caption_at(file: &File, from: u64, i: usize, raw: &[u8]) -> Option<u64> {
    let (head, tail) = stream::captions::saved_ends(file, from).ok()?;
    let forms = [stream::captions::part(i, raw, &head, &tail), stream::captions::text(TrackRole::Vtt, i, raw)];
    forms.into_iter().flatten().find_map(|text| {
        let mut ours = vec![0u8; text.len()];
        (file.read_exact_at(&mut ours, from).is_ok() && ours == text).then_some(text.len() as u64)
    })
}

/// The same check for captions as `continuity::verify`: every saved part is where it should be, and nothing else is.
async fn verify_captions(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, budget: &stream::ByteBudget, track: &TrackPlan, held: continuity::Checkpoint, file: &File,
    current: &(impl Fn() -> bool + Sync),
) -> Result<(), Failure> {
    if held.done == 0 || held.done > held.total || held.total != track.items.len() {
        return Err(Failure::Mismatch);
    }
    let (mut at, mut last_len) = (0, 0);
    for i in 0..held.done {
        if !current() { return Err(Failure::Fetch(FetchFail::Short)); }
        let raw = fetched(ctx, versions, budget, track, i, None).await.map_err(Failure::Fetch)?.ok_or(Failure::Mismatch)?;
        budget.release(i);
        last_len = if raw.is_empty() && i + 1 == held.total { 0 } else { caption_at(file, at, i, &raw).ok_or(Failure::Mismatch)? };
        at += last_len;
    }
    if at != held.bytes || held.last_len.is_some_and(|saved| saved != last_len) {
        return Err(Failure::Mismatch);
    }
    Ok(())
}

/// Item `i` of a track as the writer appends it: decrypted, and without the image header some sites put before a
/// segment. None when what came can't be read. Not for WebVTT (`caption_at`).
async fn as_written(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, budget: &stream::ByteBudget, track: &TrackPlan, i: usize,
    whole: Option<&fetch::WholeFile>,
) -> Result<Option<Vec<u8>>, FetchFail> {
    let Some(mut data) = fetched(ctx, versions, budget, track, i, whole).await? else { return Ok(None) };
    if track.role == TrackRole::Ttml {
        return Ok(stream::captions::text(track.role, i, &data));
    }
    if !track.fmp4 {
        let trim = data.len() - strip_ts_prefix(&data).len();
        data.drain(..trim);
    }
    Ok(track.with_init(i, data))
}

/// Item `i` of a track, decrypted.
async fn fetched(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, budget: &stream::ByteBudget, track: &TrackPlan, i: usize,
    whole: Option<&fetch::WholeFile>,
) -> Result<Option<Vec<u8>>, FetchFail> {
    let item = &track.items[i];
    budget.open(i, item.range.map(|(_, len)| len));
    let mut data = match fetch::fetch_segment(ctx, &item.url, item.range, MAX_SEGMENT_BYTES, budget, i, versions).await {
        Err(FetchFail::Empty) => return Ok(Some(Vec::new())),
        Err(FetchFail::RangeIgnored) if whole.is_some() && item.range.is_some() => {
            whole.unwrap().fetch(ctx, &item.url, item.range.unwrap(), MAX_SEGMENT_BYTES, budget, i, versions).await?
        }
        other => other?,
    };
    if let Some(k) = &item.key {
        let Ok(key) = <[u8; 16]>::try_from(fetch::fetch_vec(ctx, &k.uri, None, 64).await?) else { return Ok(None) };
        let Ok(plain) = fetch::decrypt_aes128_cbc(&key, &k.iv, data) else { return Ok(None) };
        data = plain;
    }
    Ok(Some(data))
}

/// The parts a checkpoint describes, open for writing. Only `claim` makes one, and the transfer writes through these
/// handles, so a file put at the name later is never cut or written.
pub(super) struct Claimed {
    pub(super) side: Sidecar,
    /// In the order of the tracks. True when its bytes were compared with the server's.
    pub(super) files: Vec<(File, bool)>,
}

pub(super) enum ClaimFail {
    /// The server couldn't be asked, which says nothing about the parts.
    Fetch(FetchFail),
    Io(io::Error),
}

/// A sum of the last bytes of every part, for the checkpoint. A restart can give the whole drive another number, and
/// then this shows that the parts are still the ones this download wrote, without asking the server. None when nothing
/// is saved yet, or when a part doesn't hold or doesn't give the bytes it should have.
pub(super) fn ends<'a>(parts: impl Iterator<Item = (&'a File, u64)>) -> Option<String> {
    let mut ends = Vec::new();
    let mut any = false;
    for (file, bytes) in parts {
        ends.push(if bytes == 0 { "-".to_string() } else { publication::tail(file, &[(0, bytes)])? });
        any |= bytes > 0;
    }
    any.then(|| ends.join(" "))
}

/// Opens the parts of `side` when they are this download's. A name alone shows nothing, since the folder is the user's:
/// - The file's number is the saved one, and every part ends with what the checkpoint says. The number alone isn't
///   enough, since a new file can get the number of a deleted one. The drive's number may be another one.
/// - The checkpoint holds no ends, because nothing was saved yet or the parts couldn't be read at that moment. Then the
///   drive's number must be the saved one too, or the server is asked as below.
/// - The checkpoint holds no numbers (versions up to 1.8). Then each part must end with what the server sends for its
///   last saved item. That costs one item per track, once: the next checkpoint holds numbers and ends.
///
/// None when they are not, and nothing was changed.
pub(super) async fn claim(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, memory: &Arc<stream::SegmentMemory>, folder: &Path, name: &str, side: Sidecar,
    tracks: &[TrackPlan], current: impl Fn() -> bool + Sync,
) -> Result<Option<Claimed>, ClaimFail> {
    let Some(saved) = side.stream.as_ref().map(|s| &s.tracks).filter(|s| s.len() == tracks.len()) else { return Ok(None) };
    let numbered = !side.stream_files.is_empty();
    let mut same_drive = numbered;
    let mut files = Vec::with_capacity(tracks.len());
    for track in tracks {
        let part = plan::part_file_name(name, track.role);
        let path = folder.join(&part);
        let known = side.stream_files.iter().find(|(n, _)| *n == part).map(|(_, id)| *id);
        if numbered && known.is_none() { return Ok(None); }
        let file = match OpenOptions::new().read(true).write(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(&path) {
            Ok(file) => file,
            Err(e) => {
                // Its own part that can only be read is a storage problem, not another app's file. So is storage that
                // doesn't answer: nothing can be said about the part until it does.
                let own = known.is_some_and(|known| publication::read_regular(&path).and_then(|f| publication::identity(&f))
                    .is_ok_and(|id| id.1 == known.1));
                let answered = e.kind() == io::ErrorKind::NotFound
                    || matches!(e.raw_os_error(), Some(libc::ELOOP | libc::EISDIR | libc::ENXIO | libc::EACCES | libc::EPERM));
                return if own || !answered { Err(ClaimFail::Io(e)) } else { Ok(None) };
            }
        };
        let Ok(id) = publication::identity(&file) else { return Ok(None) };
        if known.is_some_and(|known| known.1 != id.1) { return Ok(None); }
        same_drive &= known == Some(id);
        files.push(file);
    }
    if side.tail.is_some() && ends(files.iter().zip(saved).map(|(file, old)| (file, old.bytes))) != side.tail {
        return Ok(None);
    }
    if same_drive || (numbered && side.tail.is_some()) {
        let files = files.into_iter().map(|file| (file, false)).collect();
        return Ok(Some(Claimed { side, files }));
    }

    let budget = memory.budget(MAX_SEGMENT_BYTES);
    let mut compared = false;
    for ((track, old), file) in tracks.iter().zip(saved).zip(&files) {
        let len = file.metadata().map_err(ClaimFail::Io)?.len();
        if old.done == 0 && old.bytes == 0 {
            // Nothing was saved to compare, so a file that holds something may be anyone's.
            if len != 0 && !numbered { return Ok(None); }
            continue;
        }
        match holds(ctx, versions, &budget, track, old, file, len, &current).await {
            Ok(true) => compared = true,
            // An answer that can't be compared proves nothing either.
            Ok(false) | Err(FetchFail::TooBig | FetchFail::RangeIgnored) => return Ok(None),
            Err(e) => return Err(ClaimFail::Fetch(e)),
        }
    }
    // The server took its time. The names must still lead to the files that were compared.
    let in_place = tracks.iter().zip(&files).all(|(track, file)| {
        let named = std::fs::symlink_metadata(folder.join(plan::part_file_name(name, track.role))).ok().and_then(stamp);
        named.is_some() && named == file.metadata().ok().and_then(stamp)
    });
    if !compared || !in_place { return Ok(None); }
    Ok(Some(Claimed { side, files: files.into_iter().map(|file| (file, true)).collect() }))
}

/// Whether the saved bytes of a part end with what the server sends for the last saved item, at exactly the place where the
/// writer put it. The same check as `last_segment_holds`, except that a request that failed is no answer: taken for other
/// bytes, one bad connection would leave the part behind and start the download over.
pub(super) async fn holds(
    ctx: &ReqCtx, versions: &fetch::RangeVersions, budget: &stream::ByteBudget, track: &TrackPlan, old: &TrackSide, file: &File, len: u64,
    current: &(impl Fn() -> bool + Sync),
) -> Result<bool, FetchFail> {
    if old.done == 0 || old.total != track.items.len() || old.done > old.total || old.bytes == 0 || old.bytes > len {
        return Ok(false);
    }
    // Many qualities share one initialization map. With nothing else saved, no byte behind it may be cut off.
    if old.done <= track.init_items && old.bytes != len {
        return Ok(false);
    }
    let on_disk = |from: u64, n: usize| {
        let mut bytes = vec![0u8; n];
        file.read_exact_at(&mut bytes, from).is_ok().then_some(bytes)
    };
    let mut last = old.done - 1;
    if track.items[last].whole_file {
        // It can be a whole film, so its middle and its end are compared. The start is mostly the format's own header.
        for (from, n) in crate::http_dl::existing::sample_slices(old.bytes).into_iter().rev().take(2) {
            if !current() { return Err(FetchFail::Short); }
            match fetch::fetch_slice(ctx, &track.items[last].url, old.bytes, from, n).await {
                Ok(theirs) if on_disk(from, theirs.len()).is_some_and(|ours| ours == theirs) => {}
                // Other bytes, or a file of another length.
                Ok(_) | Err(FetchFail::Short) => return Ok(false),
                Err(e) => return Err(e),
            }
        }
        return Ok(true);
    }
    if !current() { return Err(FetchFail::Short); }
    if track.role == TrackRole::Vtt {
        let Some(raw) = fetched(ctx, versions, budget, track, last, None).await? else { return Ok(false) };
        budget.release(last);
        // Without a saved length it is a part of an older version, which wrote every part in one way.
        let n = old.last_len.or_else(|| stream::captions::text(track.role, last, &raw).map(|t| t.len() as u64)).unwrap_or(0);
        return Ok(n > 0 && n <= old.bytes && (last > 0 || n == old.bytes) && caption_at(file, old.bytes - n, last, &raw) == Some(n));
    }
    let Some(mut item) = as_written(ctx, versions, budget, track, last, None).await? else { return Ok(false) };
    budget.release(last);
    if item.is_empty() {
        // Bytes of it were saved, so this is the server's trouble of the moment.
        if old.last_len.is_some() { return Err(FetchFail::Empty); }
        // The stream ends with a segment that holds nothing, so the one before it ends the part.
        if old.done != old.total || last == 0 { return Ok(false); }
        last -= 1;
        let Some(before) = as_written(ctx, versions, budget, track, last, None).await? else { return Ok(false) };
        budget.release(last);
        item = before;
    }
    let n = item.len() as u64;
    // The only saved item starts the part as well.
    if n == 0 || n > old.bytes || (last == 0 && n != old.bytes) || old.last_len.is_some_and(|saved| saved != n) {
        return Ok(false);
    }
    Ok(on_disk(old.bytes - n, item.len()).is_some_and(|ours| stream::ts::same_media(&ours, &item)))
}
