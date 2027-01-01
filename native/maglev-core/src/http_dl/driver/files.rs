//! The files of a finished or removed download: final names, stream parts and deleting what is left.

use super::*;
use crate::moves::{hard_link, rename_no_replace, rename_no_replace_noted};
use std::io::Read;

// ---- files --------------------------------------------------------------------------------------------------------

#[cfg(test)]
pub(super) fn finish_files(rec: &mut DlRecord) -> Result<(), String> {
    finish_files_reserved(rec, &duplicates::ReservedNames::new())
}

/// Renames the part file to a free final name and removes the sidecar.
pub(super) fn finish_files_reserved(rec: &mut DlRecord, reserved: &duplicates::ReservedNames) -> Result<(), String> {
    finish_files_with(rec, reserved, hard_link, |_, _| {})
}

/// What is left of a finish that stopped after the part was moved into the folder made for that.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CutFinish {
    /// Nothing: the part is back at its own name, or it never left.
    Settled,
    /// This download's part, which can't go back because another file has its name.
    NameTaken,
    /// A file that nothing shows to be this download's.
    Unknown,
    /// Storage can't be seen or refuses the move.
    Refused(Event),
}

/// Restore an interrupted rename-only publication before looking up the unfinished row's checkpoint. Run at start-up and
/// before a transfer goes on: with the card out, the move back fails too and only the next try can make it. Until this
/// answers the row must not start over: a new part drops the identity the folder is named after, and the file in
/// it would never be found again.
pub(super) fn recover_final_part(rec: &DlRecord) -> CutFinish {
    settle_name(rec);
    let Some((dir, _)) = final_recovery_dir(rec) else { return CutFinish::Settled };
    let gone = |e: &io::Error| CutFinish::Refused(folder_closed(Path::new(&rec.folder)).unwrap_or_else(|| {
        match io_event(e, 0) { Event::Transient { .. } => Event::Eacces, ev => ev }
    }));
    match dir.symlink_metadata() {
        Ok(meta) if meta.is_dir() => {}
        Ok(_) => return CutFinish::Settled,
        // On a card that is out nothing can be seen, which says nothing about the folder.
        Err(e) if e.kind() == io::ErrorKind::NotFound && folder_closed(Path::new(&rec.folder)).is_none() => return CutFinish::Settled,
        Err(e) => return gone(&e),
    }
    let pinned = dir.join("part");
    let part = part_path(Path::new(&rec.folder), &rec.name);
    // Stopped before the part moved here: only the name was reserved, and an empty file would block the next finish.
    if publication::drop_empty(&pinned) || duplicates::absent(&pinned) {
        let _ = std::fs::remove_dir(dir);
        return CutFinish::Settled;
    }
    match publication::whose(rec, &pinned) {
        publication::Whose::Own(_) => {}
        publication::Whose::CannotTell(ev) => return CutFinish::Refused(ev),
        _ => return CutFinish::Unknown,
    }
    // At the part's name only a record shows whose it is. Where another one is in the way it is finished from here.
    let side = sidecar_path(Path::new(&rec.folder), &rec.name);
    match publication::read_regular(&pinned) {
        Ok(file) if !publication::matches_checkpoint(rec, &file) => {
            if !duplicates::absent(&side) { return CutFinish::NameTaken; }
            if let Some(Err(e)) = publication::whole_record(rec, &file).map(|sc| sc.save(&side)) { return gone(&e); }
        }
        Ok(_) => {}
        Err(e) => return gone(&e),
    }
    // Stopped on the way back: the part's own name is only reserved.
    publication::drop_empty(&part);
    // An occupied name leaves both files alone. A repeated restore can try again after it is freed.
    match rename_no_replace(&pinned, &part) {
        Ok(()) => {
            let _ = std::fs::remove_dir(dir);
            CutFinish::Settled
        }
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => CutFinish::NameTaken,
        Err(e) => gone(&e),
    }
}

/// Moves the file a cut-off finish left in its hidden folder to a free name beside it, where a file manager shows it.
/// Nothing is written over. False when storage refuses.
pub(super) fn set_aside_final_part(rec: &DlRecord) -> bool {
    let Some((dir, _)) = final_recovery_dir(rec) else { return true };
    let folder = Path::new(&rec.folder);
    let taken = |n: &str| {
        [final_path(folder, n), part_path(folder, n), sidecar_path(folder, n)].iter().any(|path| !duplicates::absent(path))
    };
    for _ in 0..5 {
        match take_name(rec, &dir.join("part"), &unique_name(&rec.name, taken)) {
            Ok(()) => {
                let _ = std::fs::remove_dir(dir);
                return true;
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(_) => return false,
        }
    }
    false
}

pub(super) fn final_recovery_dir(rec: &DlRecord) -> Option<(PathBuf, publication::Identity)> {
    let (dev, ino) = rec.part_identity?;
    if !safe_id(rec) || !plain_name(&rec.name) {
        return None;
    }
    let dir = Path::new(&rec.folder).join(format!(".maglev-finalize-{}-{dev:x}-{ino:x}", rec.id));
    Some((dir, (dev, ino)))
}

/// Whether the row's id can be part of a file name in its folder.
fn safe_id(rec: &DlRecord) -> bool {
    !rec.folder.is_empty() && !rec.id.is_empty() && rec.id.len() <= 64
        && rec.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn plain_name(name: &str) -> bool {
    Path::new(name).file_name() == Some(std::ffi::OsStr::new(name))
}

/// The longest time between the note and the empty file it announces. A file made later counts as another app's.
const NOTE_LEAD: Duration = Duration::from_secs(2);

/// Every note's file starts with this.
const NAME_NOTE: &str = ".maglev-name-";

/// Holds the name this row is about to reserve, and a line end that shows it was written whole.
fn name_note(rec: &DlRecord) -> Option<PathBuf> {
    safe_id(rec).then(|| Path::new(&rec.folder).join(format!("{NAME_NOTE}{}", rec.id)))
}

/// The files a row's notes can be in. The second is for the next name while the first one's can't be settled yet.
fn name_notes(rec: &DlRecord) -> Vec<PathBuf> {
    name_note(rec).into_iter().flat_map(|first| {
        // No row's id has a dot in it, so this is never another row's first note.
        let second = first.with_file_name(format!("{NAME_NOTE}{}.2", rec.id));
        [first, second]
    }).collect()
}

/// Whether any row left a note in `folder`.
pub(super) fn has_name_note(folder: &Path) -> bool {
    std::fs::read_dir(folder).is_ok_and(|entries| {
        entries.flatten().any(|e| e.file_name().to_string_lossy().starts_with(NAME_NOTE))
    })
}

/// Moves the row's file to a final name nobody has. Where that name must be reserved with an empty file first, a note
/// says so before: Android can close Maglev inside the call that makes the file, so writing it down after is too late.
fn take_name(rec: &DlRecord, from: &Path, name: &str) -> io::Result<()> {
    let mut note = None;
    let done = rename_no_replace_noted(from, &final_path(Path::new(&rec.folder), name), || note = write_note(rec, name));
    // After any other error the empty file can still be there, so the note stays for the next try.
    if done.is_ok() || done.as_ref().is_err_and(|e| e.kind() == io::ErrorKind::AlreadyExists) {
        if let Some(note) = &note { let _ = std::fs::remove_file(note); }
    }
    done
}

/// A new file each time, because its date is what the empty file is compared with. A note that is still there leads to an
/// earlier name that could not be settled, so it is never written over. Without a note the finish goes on: only the
/// clean-up after a stop is lost.
fn write_note(rec: &DlRecord, name: &str) -> Option<PathBuf> {
    use std::io::Write;
    name_notes(rec).into_iter().find_map(|note| {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&note).ok()?;
        let _ = file.write_all(format!("{name}\n").as_bytes());
        Some(note)
    })
}

/// Deletes the empty file that a finish left at its final name when it was stopped. A file with bytes, or one that was not
/// made right after the note, is another app's and stays.
pub(super) fn settle_name(rec: &DlRecord) {
    for note in name_notes(rec) { settle_note(rec, &note); }
}

fn settle_note(rec: &DlRecord, note: &Path) {
    let Ok(mut file) = publication::read_regular(note) else { return };
    let mut text = String::new();
    let Ok(noted) = file.metadata().and_then(|m| m.modified()) else { return };
    if file.read_to_string(&mut text).is_ok() {
        if let Some(name) = text.strip_suffix('\n').filter(|name| plain_name(name)) {
            let reserved = final_path(Path::new(&rec.folder), name);
            let made = reserved.symlink_metadata().and_then(|m| m.modified()).ok();
            if made.and_then(|at| at.duration_since(noted).ok()).is_some_and(|lead| lead <= NOTE_LEAD)
                && !publication::retire_empty(&reserved)
                && crate::moves::is_reserved(&reserved)
            {
                // Storage refused to delete it, so the note stays for the next try, also when the row finishes under another
                // name before that.
                return;
            }
        }
    }
    let _ = std::fs::remove_file(note);
}

fn finish_files_with(
    rec: &mut DlRecord,
    reserved: &duplicates::ReservedNames,
    link: impl FnOnce(&Path, &Path) -> io::Result<()>,
    mut before_publish: impl FnMut(&Path, &Path),
) -> Result<(), String> {
    let folder = PathBuf::from(&rec.folder);
    settle_name(rec);
    if rec.mux_needed {
        // Kotlin wrote `<name>` (joined stream parts or extracted audio track). Remove any staging parts and sidecar.
        let len = std::fs::metadata(final_path(&folder, &rec.name)).map_err(|e| e.to_string())?.len();
        if rec.stream.is_some() {
            if !remove_stream_parts(rec) {
                rec.notice = Some("Saved the file. Some temporary files were left in the download folder.".into());
            }
        } else {
            let part = part_path(&folder, &rec.name);
            if let publication::Whose::Own(own) = publication::whose(rec, &part) {
                own.delete();
            } else if publication::older_part(rec) && part.metadata().is_ok_and(|m| Some(m.len()) == rec.size) {
                let _ = std::fs::remove_file(&part);
            }
            let _ = std::fs::remove_file(sidecar_path(&folder, &rec.name));
        }
        // The file Kotlin wrote has no number of its own on record.
        rec.part_identity = None;
        rec.mux_needed = false;
        rec.mux_progress = None;
        rec.ts_fallback = None;
        rec.ts_fallback_identity = None;
        rec.size = Some(len);
        rec.held = len;
        return Ok(());
    }
    let old = rec.name.clone();
    let part = part_path(&folder, &old);
    let choose = |wanted: &str| duplicates::available_name(wanted, |n| {
        duplicates::name_taken(&folder, n, reserved, Some(&old))
    });
    let occupied = || io::Error::new(io::ErrorKind::AlreadyExists, "The download name is still taken. Try again.");
    // A finish that was cut off left the whole file in its own folder, and another file has the part's name; or it was
    // closed after the last rename. Neither goes by the part's name.
    if rec.stream.is_none() && rec.part_identity.is_some() {
        let final_name = final_path(&folder, &old);
        if publication::read_regular(&part).is_err() && matches!(publication::whose(rec, &final_name), publication::Whose::Own(_)) {
            return finished_as(rec, &old, old.clone());
        }
        if recover_final_part(rec) == CutFinish::NameTaken {
            let Some((dir, _)) = final_recovery_dir(rec) else { return Err("The download folder is missing".into()) };
            let pinned = dir.join("part");
            let wanted = with_sniffed_extension(&old, publication::read_regular(&pinned).ok().as_ref());
            for _ in 0..5 {
                let name = choose(&wanted).ok_or_else(|| occupied().to_string())?;
                match take_name(rec, &pinned, &name) {
                    Ok(()) => {
                        let _ = std::fs::remove_dir(dir);
                        return finished_as(rec, &old, name);
                    }
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(e) => return Err(e.to_string()),
                }
            }
            return Err("The download name is still taken. Try again.".into());
        }
    }
    let opened = publication::read_regular(&part);
    // A stream that couldn't be rewrapped into an MP4 (`finish_mux` cleared `mux_needed`) keeps its bytes as they came:
    // an MPEG-TS file, so it takes the `.ts` name it would have had without the rewrap.
    let wanted = if rec.remux_to_mp4 {
        rec.ts_fallback.clone().unwrap_or_else(|| ts_name(&old))
    } else if rec.stream.is_none() && !has_extension(&old) {
        with_sniffed_extension(&old, opened.as_ref().ok())
    } else {
        old.clone()
    };
    let (name, _) = match opened {
        Ok(file) => {
            // A memory card can give a file another inode number while it downloads. What the saved record describes is
            // still published, under its new identity and with no right to delete it.
            let now = publication::identity(&file).map_err(|e| e.to_string())?;
            if !rec.remux_to_mp4
                && rec.part_identity.is_some_and(|id| id != now)
                && matches!(publication::whose(rec, &part), publication::Whose::Own(_))
            {
                rec.part_identity = Some(now);
                rec.part_created = false;
                rec.part_migrated = true;
            }
            let identity = if rec.remux_to_mp4 {
                checked_ts_identity(rec, &file)
            } else {
                checked_identity(&file, rec.part_identity)
            }.map_err(|e| e.to_string())?;
            let name = publish_part(rec, &part, identity, link, |pinned, linked| {
                for _ in 0..5 {
                    let name = choose(&wanted).ok_or_else(occupied)?;
                    let dest = final_path(&folder, &name);
                    before_publish(&part, &dest);
                    if duplicates::name_taken(&folder, &name, reserved, Some(&old)) {
                        continue;
                    }
                    let installed = if linked {
                        hard_link(pinned, &dest)
                    } else if pinned == part {
                        // The direct stream path stays at its original name until the final rename.
                        // Check the reopened descriptor after choosing the name on every attempt.
                        let source = publication::read_regular(pinned)?;
                        checked_identity(&source, Some(identity))?;
                        take_name(rec, pinned, &name)
                    } else {
                        take_name(rec, pinned, &name)
                    };
                    match installed {
                        Ok(()) => return Ok(name),
                        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                        Err(e) => return Err(e),
                    }
                }
                Err(occupied())
            })?;
            (name, file)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound && rec.remux_to_mp4 && rec.ts_fallback.is_some() => {
            // A saved .ts name can already be in place when Android closed after the rename.
            let name = recover_ts_name(rec).ok_or("The downloaded stream is missing")?;
            let file = publication::read_regular(&final_path(&folder, &name)).map_err(|e| e.to_string())?;
            checked_ts_identity(rec, &file).map_err(|e| e.to_string())?;
            (name, file)
        }
        Err(e) => return Err(e.to_string()),
    };
    finished_as(rec, &old, name)
}

/// A stopped fallback may have published beside its saved name after a late
/// collision. Find that file by the identity saved before trying either name.
pub(super) fn recover_ts_name(rec: &DlRecord) -> Option<String> {
    let wanted = rec.ts_fallback.as_deref().filter(|n| plain_name(n))?;
    let folder = Path::new(&rec.folder);
    let expected = rec.ts_fallback_identity.or(rec.part_identity);
    let matches = |name: &str| publication::read_regular(&final_path(folder, name))
        .and_then(|file| checked_ts_identity(rec, &file)).is_ok();
    if matches(wanted) {
        return Some(wanted.to_owned());
    }
    // Older records can only refer to the exact name they saved.
    expected?;
    let (stem, ext) = match wanted.rfind('.') {
        Some(i) if i > 0 => wanted.split_at(i),
        _ => (wanted, ""),
    };
    let prefix = format!("{stem} (");
    let suffix = format!("){ext}");
    std::fs::read_dir(folder).ok()?.flatten().find_map(|entry| {
        let name = entry.file_name().into_string().ok()?;
        let counter = name.strip_prefix(&prefix)?.strip_suffix(&suffix)?;
        (counter.parse::<u32>().is_ok() && matches(&name)).then_some(name)
    })
}

/// The file has its final name: the saved record goes and the row describes the file that is there.
fn finished_as(rec: &mut DlRecord, old: &str, name: String) -> Result<(), String> {
    let file = publication::read_regular(&final_path(Path::new(&rec.folder), &name)).map_err(|e| e.to_string())?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    let _ = std::fs::remove_file(sidecar_path(Path::new(&rec.folder), old));
    rec.remux_to_mp4 = false;
    rec.ts_fallback = None;
    rec.ts_fallback_identity = None;
    // A stream's size was an estimate until now.
    if rec.stream.is_some() { rec.size = Some(len); }
    if rec.stream.is_none() { rec.tail = publication::tail(&file, &[(0, len)]); }
    rec.name = name;
    rec.held = rec.size.unwrap_or(rec.held);
    Ok(())
}

/// Last look: a name that still has no extension takes one from the file's first bytes.
fn with_sniffed_extension(name: &str, file: Option<&File>) -> String {
    match file.filter(|_| !has_extension(name)).and_then(sniff_file) {
        Some(ext) => format!("{name}.{ext}"),
        None => name.to_string(),
    }
}

fn checked_identity(file: &File, expected: Option<publication::Identity>) -> io::Result<publication::Identity> {
    let actual = publication::identity(file)?;
    if expected.is_some_and(|expected| expected != actual) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "The downloaded part changed. Try again."));
    }
    Ok(actual)
}

/// The fallback may add an identity for an unnumbered stream, but cannot
/// replace either identity already trusted by the download.
pub(super) fn checked_ts_identity(rec: &DlRecord, file: &File) -> io::Result<publication::Identity> {
    let identity = checked_identity(file, rec.part_identity)?;
    if rec.ts_fallback_identity.is_some_and(|expected| expected != identity) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "The downloaded part changed. Try again."));
    }
    Ok(identity)
}

/// Verify a captured directory entry. A check on the public part name alone cannot authorize a later move.
fn publish_part<T>(
    rec: &DlRecord,
    part: &Path,
    identity: publication::Identity,
    link: impl FnOnce(&Path, &Path) -> io::Result<()>,
    publish: impl FnOnce(&Path, bool) -> io::Result<T>,
) -> Result<T, String> {
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);
    let folder = part.parent().ok_or("The download folder is missing")?;
    let filename = part.file_name().ok_or("The downloaded part has no name")?;
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    let dir = loop {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = folder.join(format!(".maglev-finalize-{}-{n}", std::process::id()));
        match builder.create(&dir) {
            Ok(()) => break dir,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    };
    let pinned = dir.join(filename);
    let linked = link(part, &pinned).is_ok();
    let (dir, pinned) = if linked {
        (dir, pinned)
    } else {
        let _ = std::fs::remove_dir(&dir);
        if rec.stream.is_some() && rec.part_identity.is_none() {
            // Without a durable identity, a restart cannot recover an intermediate name.
            return publish(part, false).map_err(|e| e.to_string());
        }
        // Shared storage can reject links. Move the sole copy only to a slot a restored row can verify.
        let Some((dir, _)) = final_recovery_dir(rec).filter(|(_, recorded)| *recorded == identity) else {
            return Err("The downloaded part can't be moved safely. Its bytes are still in the download folder.".into());
        };
        let created = match builder.create(&dir) {
            Ok(()) => true,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists
                && dir.symlink_metadata().is_ok_and(|meta| meta.is_dir()) => false,
            Err(e) => return Err(e.to_string()),
        };
        let pinned = dir.join("part");
        if let Err(e) = rename_no_replace(part, &pinned) {
            if created {
                let _ = std::fs::remove_dir(&dir);
            }
            return Err(e.to_string());
        }
        (dir, pinned)
    };
    let result = publication::read_regular(&pinned)
        .and_then(|file| checked_identity(&file, Some(identity)))
        .and_then(|_| publish(&pinned, linked));
    if linked {
        let _ = std::fs::remove_file(&pinned);
        if result.is_ok() {
            publication::retire_path(part, Some(identity));
        }
    } else if let Err(e) = &result {
        if let Err(restore) = rename_no_replace(&pinned, part) {
            return Err(format!("{e}. Could not put the part back ({restore}); it is kept at {}", pinned.display()));
        }
    }
    let _ = std::fs::remove_dir(&dir);
    result.map_err(|e| e.to_string())
}

/// Makes the part file and its sidecar exist under `new` as well as `old` (hard links), and returns the old paths to
/// remove once the saved list holds `new`. `None`, with nothing changed, when a link can't be made: a move instead
/// would leave the saved record pointing at a name that is gone until the next save.
pub(super) fn stage_name(folder: &Path, old: &str, new: &str) -> Option<Vec<PathBuf>> {
    let (old_part, new_part) = (part_path(folder, old), part_path(folder, new));
    hard_link(&old_part, &new_part).ok()?;
    let mut leftovers = vec![old_part];
    let (old_side, new_side) = (sidecar_path(folder, old), sidecar_path(folder, new));
    if old_side.exists() {
        // The record names the file it is about.
        let Some(mut sc) = Sidecar::load(&old_side) else {
            let _ = std::fs::remove_file(&new_part);
            return None;
        };
        sc.name = new.to_string();
        // A record that is already there belongs to something else.
        if !duplicates::absent(&new_side) || sc.save(&new_side).is_err() {
            let _ = std::fs::remove_file(&new_part);
            return None;
        }
        leftovers.push(old_side);
    }
    Some(leftovers)
}

/// The extension of the part file's content, read from its first bytes.
pub(super) fn sniff_part(folder: &Path, name: &str) -> Option<&'static str> {
    sniff_file(&File::open(part_path(folder, name)).ok()?)
}

fn sniff_file(mut f: &File) -> Option<&'static str> {
    let mut buf = [0u8; 512];
    let mut got = 0;
    while got < buf.len() {
        match f.read(&mut buf[got..]) {
            Ok(0) | Err(_) => break,
            Ok(n) => got += n,
        }
    }
    sniff_extension(&buf[..got])
}

/// `Film 1080p.mp4` -> `Film 1080p.ts`: the name a stream keeps when its rewrap into an MP4 falls back.
pub(super) fn ts_name(name: &str) -> String {
    // `get` and not slicing: the name may be in any script, and a cut inside a character must not panic.
    let cut = name.len().saturating_sub(4);
    match (name.get(..cut), name.get(cut..)) {
        (Some(stem), Some(ext)) if !stem.is_empty() && ext.eq_ignore_ascii_case(".mp4") => format!("{stem}.ts"),
        _ => format!("{name}.ts"),
    }
}

pub(super) fn checkpoint_key(sc: &Sidecar) -> Option<[u8; 32]> {
    let bytes = serde_json::to_vec(sc).ok()?;
    ring::digest::digest(&ring::digest::SHA256, &bytes).as_ref().try_into().ok()
}

/// A public checkpoint can belong to another download that used the name while
/// this folder was unavailable. A video origin includes the site, id and quality.
pub(super) fn stream_checkpoint(rec: &DlRecord) -> Option<Sidecar> {
    let path = sidecar_path(Path::new(&rec.folder), &rec.name);
    if !path.symlink_metadata().ok()?.is_file() { return None; }
    let sc = Sidecar::load(&path)?;
    let side = sc.stream.as_ref()?;
    if sc.name != rec.name || sc.origin != sidecar_origin(rec)
        || match rec.relinked_checkpoint {
            Some(key) => checkpoint_key(&sc) != Some(key),
            None => sc.origin.is_none() && sc.url != safe_url(&rec.url) && sc.url != safe_url(&sidecar_url(rec)),
        }
        || !(1..=2).contains(&side.tracks.len())
        || side.tracks.iter().any(|t| t.done > t.total)
        || side.tracks.iter().try_fold(0u64, |n, t| n.checked_add(t.bytes)).is_none()
    {
        return None;
    }
    Some(sc)
}

/// Never construct an unlink path from public checkpoint data. Kotlin owns
/// its mux temporary file, which is never part of the Rust track receipt.
fn remove_stream_parts(rec: &DlRecord) -> bool {
    let folder = Path::new(&rec.folder);
    let path = sidecar_path(folder, &rec.name);
    let checkpoint = publication::read_regular(&path).and_then(|file| publication::identity(&file)).ok();
    let sc = stream_checkpoint(rec);
    let recorded = sc.as_ref().map(|side| {
        if side.stream_files.is_empty() && rec.relinked_checkpoint.is_some_and(|key| Some(key) == checkpoint_key(side)) {
            &rec.verified_stream_parts
        } else {
            &side.stream_files
        }
    });
    let mut confirmed = true;
    for suffix in [".part", ".video.part", ".audio.part", ".mux.tmp"] {
        let name = format!("{}{suffix}", rec.name);
        let file = folder.join(&name);
        if file.symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound) { continue; }
        let id = recorded.and_then(|parts| parts.iter().find(|(n, _)| *n == name)).map(|(_, id)| *id);
        confirmed &= suffix != ".mux.tmp" && id.is_some() && publication::retire_path(&file, id);
    }
    if confirmed && recorded.is_some_and(|parts| !parts.is_empty()) && checkpoint.is_some() {
        confirmed &= publication::retire_path(&path, checkpoint);
    }
    confirmed
}

/// Removes the part file and the sidecar (a restart after `FILE_CHANGED`).
pub(super) fn delete_partial(rec: &DlRecord) {
    if rec.keep_pending || rec.name.is_empty() {
        return;
    }
    let folder = PathBuf::from(&rec.folder);
    let part = part_path(&folder, &rec.name);
    if rec.stream.is_some() {
        remove_stream_parts(rec);
    } else if let publication::Whose::Own(own) = publication::whose(rec, &part) {
        own.delete();
    }
}

/// Android may report NotFound for a file that remains at its saved name.
fn unlink_current_file(path: &Path, unlink: impl FnOnce(&Path) -> io::Result<()>) -> bool {
    match unlink(path) {
        Ok(()) => true,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            path.symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
        }
        Err(_) => false,
    }
}

/// Delete files acts on the saved name, even if another app replaced the file.
pub(super) fn delete_current_file(rec: &DlRecord) -> Result<(), EngineError> {
    let folder = Path::new(&rec.folder);
    if card_is_out(folder) {
        return Err(actions::storage_error(&Event::StorageGone));
    }
    if folder.is_absolute() && plain_name(&rec.name) {
        let path = final_path(folder, &rec.name);
        match path.symlink_metadata() {
            Ok(meta) if meta.is_file() && unlink_current_file(&path, |file| std::fs::remove_file(file)) => {
                return Ok(());
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            _ => {}
        }
    }
    Err(EngineError::new(ErrorCode::Permission, "Couldn't delete the file. Check the folder and try again."))
}

/// An unfinished part needs its resume record. A finished row kept in storage needs no cleanup.
pub(super) fn delete_files(rec: &DlRecord, delete: bool, was_finished: bool) -> bool {
    if (was_finished && !delete) || rec.keep_pending || rec.name.is_empty() {
        return true;
    }
    let mut confirmed = !delete || !card_is_out(Path::new(&rec.folder));
    let folder = PathBuf::from(&rec.folder);
    let own = |path: &Path| match publication::whose(rec, path) {
        publication::Whose::Own(own) => Some(own),
        _ => None,
    };
    // Once the row is gone nothing leads to the folder of a finish that was cut off. Its file goes back to the part's name
    // and is handled as any part below. One that can't go back is deleted only when it is this download's.
    if !was_finished {
        match recover_final_part(rec) {
            CutFinish::Settled => {}
            CutFinish::Refused(_) => confirmed &= !delete,
            CutFinish::NameTaken | CutFinish::Unknown => {
                let slot = final_recovery_dir(rec).filter(|_| delete).map(|(dir, _)| dir);
                match slot.as_ref().and_then(|dir| own(&dir.join("part"))) {
                    Some(whole) => {
                        let gone = whole.delete();
                        confirmed &= gone;
                        if gone { let _ = slot.map(std::fs::remove_dir); }
                    }
                    None => {
                        set_aside_final_part(rec);
                        confirmed &= !delete;
                    }
                }
            }
        }
    }
    let part = part_path(&folder, &rec.name);
    if delete {
        let path = if was_finished { final_path(&folder, &rec.name) } else { part.clone() };
        if !was_finished && rec.stream.is_some() {
            confirmed &= remove_stream_parts(rec);
        } else {
            confirmed &= match publication::whose(rec, &path) {
                publication::Whose::Own(own) => own.delete(),
                publication::Whose::Nobody => true,
                publication::Whose::NotOwn | publication::Whose::CannotTell(_) => false,
            };
        }
    }
    let kept_part = !was_finished
        && (part.is_file() || [".video.part", ".audio.part"].iter().any(|s| folder.join(format!("{}{s}", rec.name)).is_file()));
    // Beside a part that isn't this download's the record stays too.
    if !kept_part && rec.stream.is_none() { let _ = std::fs::remove_file(sidecar_path(&folder, &rec.name)); }
    // Last, when what was deleted has made room. Once the row is gone nothing leads to its notes.
    settle_name(rec);
    confirmed
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn record(tag: &str) -> (PathBuf, DlRecord) {
        let folder = std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id()));
        std::fs::create_dir(&folder).unwrap();
        let name = "report.bin";
        let part = part_path(&folder, name);
        std::fs::write(&part, b"downloaded").unwrap();
        let file = File::open(part).unwrap();
        let identity = publication::identity(&file).unwrap();
        let rec = DlRecord {
            id: "dl_final".into(),
            folder: folder.to_string_lossy().into_owned(),
            name: name.into(),
            part_identity: Some(identity),
            size: Some(10),
            ..DlRecord::default()
        };
        publication::whole_record(&rec, &file).unwrap().save(&sidecar_path(&folder, name)).unwrap();
        (folder, rec)
    }

    #[test]
    fn unlink_not_found_requires_the_saved_name_to_be_gone() {
        let folder = std::env::temp_dir().join(format!("maglev-unlink-{}", std::process::id()));
        std::fs::create_dir(&folder).unwrap();
        let path = folder.join("report.bin");
        std::fs::write(&path, b"present").unwrap();

        let still_here = unlink_current_file(&path, |_| Err(io::ErrorKind::NotFound.into()));
        let gone = unlink_current_file(&path, |file| {
            std::fs::remove_file(file)?;
            Err(io::ErrorKind::NotFound.into())
        });
        std::fs::remove_dir(&folder).unwrap();

        assert!(!still_here);
        assert!(gone);
    }

    #[test]
    fn the_source_of_an_extracted_sound_goes_only_while_it_is_the_rows_own() {
        for (at_the_name, stays) in [(&b"downloaded"[..], false), (&b"another app's file"[..], true)] {
            let (folder, mut rec) = record("extracted-older");
            rec.part_identity = None;
            rec.resumable = true;
            rec.validator = Some("\"v\"".into());
            rec.mux_needed = true;
            let (part, side) = (part_path(&folder, &rec.name), sidecar_path(&folder, &rec.name));
            let mut older = publication::whole_record(&rec, &File::open(&part).unwrap()).unwrap();
            older.tail = None;
            older.save(&side).unwrap();
            std::fs::write(&part, at_the_name).unwrap();
            std::fs::write(folder.join(&rec.name), b"sound").unwrap();
            finish_files(&mut rec).unwrap();
            assert_eq!(part.exists(), stays);
            assert!(!side.exists());
            assert_eq!(rec.size, Some(5));
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn final_publication_keeps_a_competitor_that_arrives_after_name_selection() {
        let (folder, mut rec) = record("competitor");
        let mut inserted = false;
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), |from, to| std::fs::hard_link(from, to), |_, chosen| {
            if !inserted {
                std::fs::OpenOptions::new().write(true).create_new(true).open(chosen)
                    .unwrap().write_all(b"competitor").unwrap();
                inserted = true;
            }
        });
        let competitor = std::fs::read(folder.join("report.bin")).unwrap();
        let ours = std::fs::read(folder.join("report (1).bin")).ok();
        let part_left = part_path(&folder, "report.bin").exists();
        let side_left = sidecar_path(&folder, "report.bin").exists();
        std::fs::remove_dir_all(&folder).unwrap();

        assert_eq!(competitor, b"competitor");
        result.unwrap();
        assert_eq!(ours.as_deref(), Some(b"downloaded".as_slice()));
        assert_eq!(rec.name, "report (1).bin");
        assert!(!part_left && !side_left);
    }

    #[test]
    fn final_publication_refuses_a_substituted_recorded_part() {
        let (folder, mut rec) = record("substituted");
        let part = part_path(&folder, &rec.name);
        std::fs::rename(&part, folder.join("original")).unwrap();
        std::fs::write(&part, b"other data").unwrap();
        let result = finish_files(&mut rec);
        let substitute = std::fs::read(&part).ok();
        let checkpoint = std::fs::read(sidecar_path(&folder, "report.bin")).ok();
        let published = final_path(&folder, "report.bin").exists();
        std::fs::remove_dir_all(&folder).unwrap();

        assert!(result.is_err());
        assert_eq!(substitute.as_deref(), Some(b"other data".as_slice()));
        assert!(checkpoint.is_some_and(|saved| !saved.is_empty()));
        assert!(!published);
        assert_eq!(rec.name, "report.bin");
    }

    #[test]
    fn final_publication_never_publishes_a_part_swapped_during_handoff() {
        let (folder, mut rec) = record("late-swap");
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), |from, to| std::fs::hard_link(from, to), |part, _| {
            std::fs::rename(part, folder.join("original")).unwrap();
            std::fs::write(part, b"other data").unwrap();
        });
        let final_bytes = std::fs::read(final_path(&folder, "report.bin")).ok();
        let substitute = std::fs::read(part_path(&folder, "report.bin")).ok();
        std::fs::remove_dir_all(&folder).unwrap();

        assert_eq!(final_bytes.as_deref(), result.is_ok().then_some(b"downloaded".as_slice()));
        assert_eq!(substitute.as_deref(), Some(b"other data".as_slice()));
    }

    #[test]
    fn final_publication_without_hard_links_restores_the_part_after_a_collision() {
        let (folder, rec) = record("exclusive");
        let identity = rec.part_identity.unwrap();
        let part = part_path(&folder, &rec.name);
        let dest = final_path(&folder, &rec.name);
        std::fs::write(&dest, b"competitor").unwrap();
        let no_link = |_: &Path, _: &Path| Err(io::Error::from(io::ErrorKind::Unsupported));

        let result = publish_part(&rec, &part, identity, no_link, |pinned, linked| {
            assert!(!linked);
            assert!(!part.exists());
            rename_no_replace(pinned, &dest)
        });
        assert!(result.is_err());
        assert_eq!(std::fs::read(&dest).unwrap(), b"competitor");
        assert_eq!(std::fs::read(&part).unwrap(), b"downloaded");
        assert!(sidecar_path(&folder, &rec.name).is_file());

        let other = final_path(&folder, "report (1).bin");
        publish_part(&rec, &part, identity, no_link, |pinned, linked| {
            assert!(!linked);
            rename_no_replace(pinned, &other)
        }).unwrap();
        let published = File::open(other).unwrap();
        assert_eq!(publication::identity(&published).unwrap(), identity);
        assert!(!part.exists());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn final_publication_without_hard_links_checks_the_moved_inode() {
        let (folder, rec) = record("exclusive-swap");
        let part = part_path(&folder, &rec.name);
        let original = folder.join("original");
        let result: Result<(), _> = publish_part(
            &rec,
            &part,
            rec.part_identity.unwrap(),
            |from, _| {
                std::fs::rename(from, &original).unwrap();
                std::fs::write(from, b"other data").unwrap();
                Err(io::Error::from(io::ErrorKind::Unsupported))
            },
            |_, _| panic!("a substituted file must never reach publication"),
        );
        assert!(result.is_err());
        assert_eq!(std::fs::read(&part).unwrap(), b"other data");
        assert_eq!(std::fs::read(original).unwrap(), b"downloaded");
        std::fs::remove_dir_all(&folder).unwrap();
    }

    /// Android 7 to 15 answer this way for a download folder on shared storage.
    fn refusing(folder: &Path) -> crate::moves::refusing::Refusing {
        crate::moves::refusing::storage(folder, libc::EINVAL, libc::EPERM)
    }

    fn left_in(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(folder).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        names
    }

    #[test]
    fn a_download_finishes_on_storage_without_links_or_rename_flags() {
        let (folder, mut rec) = record("refused-finish");
        let _limits = refusing(&folder);
        finish_files(&mut rec).unwrap();
        assert_eq!(std::fs::read(folder.join("report.bin")).unwrap(), b"downloaded");
        assert_eq!(left_in(&folder), ["report.bin"]);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_taken_name_survives_a_finish_on_storage_without_links_or_rename_flags() {
        let (folder, mut rec) = record("refused-taken");
        let _limits = refusing(&folder);
        std::fs::write(folder.join("report.bin"), b"theirs").unwrap();
        finish_files(&mut rec).unwrap();
        assert_eq!(std::fs::read(folder.join("report.bin")).unwrap(), b"theirs");
        assert_eq!(std::fs::read(folder.join("report (1).bin")).unwrap(), b"downloaded");
        assert_eq!(rec.name, "report (1).bin");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_stop_right_after_a_name_was_reserved_can_still_finish() {
        for part_moved in [false, true] {
            let (folder, mut rec) = record(&format!("refused-stop-{part_moved}"));
            let _limits = refusing(&folder);
            let (dir, _) = final_recovery_dir(&rec).unwrap();
            let part = part_path(&folder, &rec.name);
            std::fs::create_dir(&dir).unwrap();
            if part_moved {
                // Stopped while the part was on its way back: its own name is reserved and empty.
                std::fs::rename(&part, dir.join("part")).unwrap();
                std::fs::write(&part, b"").unwrap();
            } else {
                std::fs::write(dir.join("part"), b"").unwrap();
            }
            recover_final_part(&rec);
            assert_eq!(std::fs::read(&part).unwrap(), b"downloaded");
            finish_files(&mut rec).unwrap();
            assert_eq!(left_in(&folder), ["report.bin"]);
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    /// Android closes Maglev after the final name was reserved and before the part moved there.
    fn stopped_on_the_final_name(tag: &str, stream: bool, closed: bool) -> (PathBuf, DlRecord) {
        let (folder, mut rec) = if stream { unrecorded_stream(tag) } else { record(tag) };
        let part = part_path(&folder, &rec.name);
        let _stop = crate::moves::refusing::stop_after_reserving(&final_path(&folder, &rec.name));
        assert!(finish_files(&mut rec).is_err());
        assert_eq!(std::fs::read(&part).unwrap(), b"downloaded");
        if closed && !stream {
            // A closed app doesn't bring the part back from the hidden folder.
            let (dir, _) = final_recovery_dir(&rec).unwrap();
            std::fs::create_dir(&dir).unwrap();
            std::fs::rename(&part, dir.join("part")).unwrap();
        }
        assert_eq!(std::fs::metadata(folder.join("report.bin")).unwrap().len(), 0);
        (folder, rec)
    }

    #[test]
    fn a_stop_on_the_final_name_leaves_no_empty_file() {
        for (stream, closed) in [(false, false), (false, true), (true, true)] {
            let tag = format!("stop-final-{stream}-{closed}");
            let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
            let (folder, mut rec) = stopped_on_the_final_name(&tag, stream, closed);
            recover_final_part(&rec);
            finish_files(&mut rec).unwrap();
            assert_eq!(rec.name, "report.bin");
            assert_eq!(std::fs::read(folder.join("report.bin")).unwrap(), b"downloaded");
            assert_eq!(left_in(&folder), ["report.bin"]);
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn a_removed_download_leaves_no_empty_file_at_its_final_name() {
        let tag = "stop-final-removed";
        let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
        let (folder, rec) = stopped_on_the_final_name(tag, false, true);
        delete_files(&rec, true, false);
        assert!(!left_in(&folder).iter().any(|n| n == "report.bin" || n.starts_with(".maglev-name")));
        std::fs::remove_dir_all(folder).unwrap();
    }

    /// Storage could make no folder at the next try, so the empty file is still at its name and the download has the next one.
    fn finished_beside_a_name_not_settled(tag: &str) -> (PathBuf, DlRecord) {
        let (folder, mut rec) = stopped_on_the_final_name(tag, false, true);
        let _full = crate::moves::refusing::no_new_folder(&folder);
        recover_final_part(&rec);
        finish_files(&mut rec).unwrap();
        assert_eq!(rec.name, "report (1).bin");
        assert_eq!(std::fs::read(folder.join("report (1).bin")).unwrap(), b"downloaded");
        assert_eq!(std::fs::metadata(folder.join("report.bin")).unwrap().len(), 0);
        (folder, rec)
    }

    #[test]
    fn a_name_that_could_not_be_settled_is_settled_later() {
        for case in ["later", "removed", "kept file"] {
            let tag = format!("stop-final-kept-{}", case.len());
            let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
            let (folder, rec) = finished_beside_a_name_not_settled(&tag);
            let left: &[&str] = match case {
                "later" => { settle_name(&rec); &["report (1).bin"] }
                "removed" => { delete_files(&rec, true, true); &[] }
                _ => {
                    let before = left_in(&folder);
                    delete_files(&rec, false, true);
                    assert_eq!(left_in(&folder), before);
                    settle_name(&rec);
                    &["report (1).bin"]
                }
            };
            assert_eq!(left_in(&folder), left, "{case}");
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn a_file_put_at_a_name_that_was_not_settled_yet_stays() {
        let tag = "stop-final-kept-foreign";
        let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
        let (folder, rec) = finished_beside_a_name_not_settled(tag);
        std::fs::write(folder.join("report.bin"), b"theirs").unwrap();
        settle_name(&rec);
        assert_eq!(std::fs::read(folder.join("report.bin")).unwrap(), b"theirs");
        assert_eq!(left_in(&folder), ["report (1).bin", "report.bin"]);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_second_stop_leaves_both_names_to_a_later_try() {
        let tag = "stop-final-twice";
        let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
        let (folder, mut rec) = stopped_on_the_final_name(tag, false, true);
        {
            let _full = crate::moves::refusing::no_new_folder(&folder);
            recover_final_part(&rec);
            let _stop = crate::moves::refusing::stop_after_reserving(&folder.join("report (1).bin"));
            assert!(finish_files(&mut rec).is_err());
            assert_eq!(std::fs::metadata(folder.join("report (1).bin")).unwrap().len(), 0);
        }
        finish_files(&mut rec).unwrap();
        assert_eq!(rec.name, "report.bin");
        assert_eq!(std::fs::read(folder.join("report.bin")).unwrap(), b"downloaded");
        assert_eq!(left_in(&folder), ["report.bin"]);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn only_the_empty_file_maglev_made_is_taken_away() {
        use std::time::{Duration, SystemTime};
        // Another app's file: with bytes, empty and made later, empty and older than the note.
        for (case, bytes, seconds) in [("bytes", &b"theirs"[..], 0i64), ("later", &b""[..], 60), ("earlier", &b""[..], -60)] {
            let tag = format!("stop-final-foreign-{case}");
            let _limits = refusing(&std::env::temp_dir().join(format!("maglev-final-{tag}-{}", std::process::id())));
            let (folder, mut rec) = stopped_on_the_final_name(&tag, false, true);
            let theirs = folder.join("report.bin");
            std::fs::remove_file(&theirs).unwrap();
            std::fs::write(&theirs, bytes).unwrap();
            let by = Duration::from_secs(seconds.unsigned_abs());
            let at = if seconds < 0 { SystemTime::now() - by } else { SystemTime::now() + by };
            std::fs::OpenOptions::new().write(true).open(&theirs).unwrap().set_modified(at).unwrap();
            recover_final_part(&rec);
            finish_files(&mut rec).unwrap();
            assert_eq!(std::fs::read(&theirs).unwrap(), bytes, "{case}");
            assert_eq!(rec.name, "report (1).bin", "{case}");
            assert_eq!(left_in(&folder), ["report (1).bin", "report.bin"], "{case}");
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn the_empty_file_counts_as_maglevs_for_two_seconds_after_the_note() {
        use std::time::{Duration, SystemTime};
        let (folder, rec) = record("note-lead");
        let (note, reserved) = (name_note(&rec).unwrap(), folder.join("report.bin"));
        let noted = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let set_time = |path: &Path, at: SystemTime| {
            std::fs::OpenOptions::new().write(true).open(path).unwrap().set_modified(at).unwrap();
        };
        for (at, goes) in [
            (noted - Duration::from_millis(100), false),
            (noted, true),
            (noted + Duration::from_secs(2), true),
            (noted + Duration::from_millis(2_100), false),
        ] {
            std::fs::write(&note, "report.bin\n").unwrap();
            std::fs::write(&reserved, b"").unwrap();
            set_time(&note, noted);
            set_time(&reserved, at);
            settle_name(&rec);
            assert_eq!(!reserved.exists(), goes, "{at:?} {noted:?}");
            assert!(!note.exists());
            let _ = std::fs::remove_file(&reserved);
        }
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_note_cut_short_or_naming_another_folder_takes_nothing_away() {
        for (case, text) in [("cut", "report.bin"), ("outside", "../report.bin\n"), ("nested", "sub/report.bin\n"), ("blank", "\n")] {
            let (folder, rec) = record(&format!("note-{case}"));
            let inner = folder.join("inner");
            std::fs::create_dir_all(inner.join("sub")).unwrap();
            let rec = DlRecord { folder: inner.to_string_lossy().into_owned(), ..rec };
            std::fs::write(name_note(&rec).unwrap(), text).unwrap();
            let empties = [folder.join("report.bin"), inner.join("report.bin"), inner.join("sub/report.bin")];
            for path in &empties { std::fs::write(path, b"").unwrap(); }
            settle_name(&rec);
            assert!(empties.iter().all(|path| path.exists()), "{case}");
            assert!(!name_note(&rec).unwrap().exists(), "{case}");
            std::fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn an_interrupted_finish_is_recovered_after_the_drive_was_renumbered() {
        let (folder, mut rec) = record("recover-renumbered");
        let (dev, ino) = rec.part_identity.unwrap();
        // The folder was named, and the identity saved, while the drive still had its earlier number.
        rec.part_identity = Some((dev + 1, ino));
        let (dir, _) = final_recovery_dir(&rec).unwrap();
        let part = part_path(&folder, &rec.name);
        std::fs::create_dir(&dir).unwrap();
        std::fs::rename(&part, dir.join("part")).unwrap();
        recover_final_part(&rec);
        assert_eq!(std::fs::read(&part).unwrap(), b"downloaded");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_finished_part_with_another_identity_is_published_when_its_record_matches() {
        let (folder, mut rec) = record("finish-renumbered");
        let _limits = refusing(&folder);
        rec.url = "https://example.test/report.bin".into();
        let (dev, ino) = rec.part_identity.unwrap();
        rec.part_identity = Some((dev, ino + 1));
        rec.part_created = true;
        assert!(finish_files(&mut rec).is_err(), "nothing but the name says whose file it is");
        let mut side = Sidecar::new(&rec.url, &rec.name, rec.size, rec.validator.clone());
        side.set_single_pos(10);
        side.tail = publication::tail_of(&File::open(part_path(&folder, &rec.name)).unwrap(), &side);
        side.save(&sidecar_path(&folder, &rec.name)).unwrap();
        finish_files(&mut rec).unwrap();
        assert_eq!(left_in(&folder), ["report.bin"]);
        assert!(!rec.part_created);
        std::fs::remove_dir_all(folder).unwrap();
    }

    fn interrupt_exclusive_publication(rec: &DlRecord) -> PathBuf {
        use std::cell::RefCell;
        use std::panic::{catch_unwind, AssertUnwindSafe};

        let part = part_path(Path::new(&rec.folder), &rec.name);
        let pinned = RefCell::new(None);
        let result = catch_unwind(AssertUnwindSafe(|| {
            let _: Result<(), _> = publish_part(
                rec,
                &part,
                rec.part_identity.unwrap(),
                |_, _| Err(io::Error::from(io::ErrorKind::Unsupported)),
                |path, linked| {
                    assert!(!linked);
                    assert!(!part.exists());
                    pinned.replace(Some(path.to_owned()));
                    panic!("process stopped before final publication");
                },
            );
        }));
        assert!(result.is_err());
        pinned.into_inner().unwrap()
    }

    #[test]
    fn final_recovery_restores_an_interrupted_rename_without_hard_links() {
        let (folder, rec) = record("recover-rename");
        let pinned = interrupt_exclusive_publication(&rec);
        recover_final_part(&rec);
        recover_final_part(&rec);
        let part = part_path(&folder, &rec.name);
        let restored = File::open(part).and_then(|f| publication::identity(&f)).ok();
        let checkpoint = std::fs::read(sidecar_path(&folder, &rec.name)).unwrap();
        let staged = pinned.exists();
        std::fs::remove_dir_all(folder).unwrap();

        assert_eq!(restored, rec.part_identity);
        assert!(!checkpoint.is_empty());
        assert!(!staged);
    }

    #[test]
    fn final_recovery_leaves_both_files_when_the_part_name_is_occupied() {
        let (folder, rec) = record("recover-occupied");
        let pinned = interrupt_exclusive_publication(&rec);
        let part = part_path(&folder, &rec.name);
        std::fs::write(&part, b"competitor").unwrap();
        recover_final_part(&rec);
        assert_eq!(std::fs::read(&part).unwrap(), b"competitor");
        assert_eq!(std::fs::read(&pinned).unwrap(), b"downloaded");
        std::fs::remove_file(&part).unwrap();
        recover_final_part(&rec);
        let restored = std::fs::read(part);
        std::fs::remove_dir_all(folder).unwrap();

        assert_eq!(restored.unwrap(), b"downloaded");
    }

    #[test]
    fn final_recovery_never_adopts_a_substitute_at_the_pinned_name() {
        let (folder, rec) = record("recover-substituted");
        let pinned = interrupt_exclusive_publication(&rec);
        std::fs::rename(&pinned, folder.join("original")).unwrap();
        std::fs::write(&pinned, b"substitute").unwrap();
        recover_final_part(&rec);
        assert!(!part_path(&folder, &rec.name).exists());
        assert_eq!(std::fs::read(&pinned).unwrap(), b"substitute");
        assert_eq!(std::fs::read(folder.join("original")).unwrap(), b"downloaded");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn final_recovery_ignores_other_rows_and_symlinked_recovery_directories() {
        let (folder, rec) = record("recover-path");
        let pinned = interrupt_exclusive_publication(&rec);
        let part = part_path(&folder, &rec.name);
        let other = DlRecord { id: "dl_other".into(), ..rec.clone() };
        recover_final_part(&other);
        assert!(!part.exists());

        let dir = pinned.parent().unwrap();
        let displaced = folder.join("displaced");
        std::fs::rename(dir, &displaced).unwrap();
        std::os::unix::fs::symlink(&displaced, dir).unwrap();
        recover_final_part(&rec);
        assert!(!part.exists());
        assert_eq!(std::fs::read(displaced.join("part")).unwrap(), b"downloaded");
        std::fs::remove_dir_all(folder).unwrap();
    }

    fn unrecorded_stream(tag: &str) -> (PathBuf, DlRecord) {
        let (folder, mut rec) = record(tag);
        rec.part_identity = None;
        rec.stream = Some(serde_json::from_value(serde_json::json!({
            "kind": "hls", "variant_id": "v", "segments_done": 1, "segments_total": 1,
        })).unwrap());
        (folder, rec)
    }

    fn no_hard_links(_: &Path, _: &Path) -> io::Result<()> {
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }

    #[test]
    fn final_recovery_finishes_unrecorded_streams_without_hard_links() {
        let (folder, mut rec) = unrecorded_stream("unrecorded-stream");
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), no_hard_links, |source, _| {
            assert_eq!(std::fs::read(source).unwrap(), b"downloaded");
        });
        let published = std::fs::read(folder.join("report.bin")).ok();
        let part_left = part_path(&folder, "report.bin").exists();
        let side_left = sidecar_path(&folder, "report.bin").exists();
        std::fs::remove_dir_all(folder).unwrap();

        result.unwrap();
        assert_eq!(published.as_deref(), Some(b"downloaded".as_slice()));
        assert!(!part_left && !side_left);
    }

    #[test]
    fn final_recovery_keeps_the_ts_fallback_without_hard_links() {
        let (folder, mut rec) = unrecorded_stream("unrecorded-ts");
        rec.remux_to_mp4 = true;
        rec.ts_fallback = Some("report.ts".into());
        let mut inserted = false;
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), no_hard_links, |source, dest| {
            assert_eq!(std::fs::read(source).unwrap(), b"downloaded");
            if !inserted {
                std::fs::OpenOptions::new().write(true).create_new(true).open(dest)
                    .unwrap().write_all(b"competitor").unwrap();
                inserted = true;
            }
        });
        let competitor = std::fs::read(folder.join("report.ts")).ok();
        let published = std::fs::read(folder.join("report (1).ts")).ok();
        std::fs::remove_dir_all(folder).unwrap();

        result.unwrap();
        assert_eq!(competitor.as_deref(), Some(b"competitor".as_slice()));
        assert_eq!(published.as_deref(), Some(b"downloaded".as_slice()));
        assert_eq!(rec.name, "report (1).ts");
        assert!(!rec.remux_to_mp4 && rec.ts_fallback.is_none());
    }

    #[test]
    fn final_recovery_rechecks_an_unrecorded_stream_before_direct_rename() {
        let (folder, mut rec) = unrecorded_stream("unrecorded-substitute");
        let mut swapped = false;
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), no_hard_links, |source, _| {
            std::fs::rename(source, folder.join("original")).unwrap();
            std::fs::write(source, b"substitute").unwrap();
            swapped = true;
        });
        let public = std::fs::read(folder.join("report.bin")).ok();
        let part = std::fs::read(part_path(&folder, "report.bin")).ok();
        std::fs::remove_dir_all(folder).unwrap();

        assert!(swapped);
        assert!(result.is_err());
        assert_eq!(part.as_deref(), Some(b"substitute".as_slice()));
        assert!(public.is_none());
    }

    #[test]
    fn final_recovery_keeps_unrecorded_plain_parts_at_their_original_name() {
        let (folder, mut rec) = record("recover-unknown");
        rec.part_identity = None;
        let part = part_path(&folder, &rec.name);
        let result = finish_files_with(&mut rec, &duplicates::ReservedNames::new(), no_hard_links, |_, _| panic!("plain part must stay in place"));
        let retained = std::fs::read(&part).ok();
        std::fs::remove_dir_all(folder).unwrap();

        assert!(result.is_err());
        assert_eq!(retained.as_deref(), Some(b"downloaded".as_slice()));
    }
}
