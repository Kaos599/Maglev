//! Opening a pathname never grants permission to truncate an existing file.

use std::fs::{File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::Path;

use crate::moves::{is_reserved, rename_no_replace, rename_no_replace_at};

pub(super) type Identity = (u64, u64);

#[cfg(unix)]
pub(super) fn identity(file: &File) -> io::Result<Identity> {
    use std::os::unix::fs::MetadataExt;
    let meta = file.metadata()?;
    if !meta.is_file() { return Err(io::Error::new(ErrorKind::InvalidData, "Not a regular file")); }
    Ok((meta.dev(), meta.ino()))
}

#[cfg(not(unix))]
pub(super) fn identity(_: &File) -> io::Result<Identity> {
    Err(io::Error::new(ErrorKind::Unsupported, "File identity unavailable"))
}

/// Create exclusively, or open without truncation and verify the descriptor.
/// The caller must persist the identity before writing any bytes.
pub(super) fn open_part(path: &Path, fresh: bool, expected: Option<Identity>) -> io::Result<(File, Identity)> {
    let mut options = OpenOptions::new();
    options.read(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    if expected.is_none() {
        if !fresh { return Err(io::Error::new(ErrorKind::InvalidData, "Missing file identity")); }
        options.create_new(true);
    }

    let file = options.open(path)?;
    let actual = identity(&file)?;
    if expected.is_some_and(|id| id != actual) {
        return Err(io::Error::new(ErrorKind::InvalidData, "Download file changed"));
    }
    Ok((file, actual))
}

/// Opens `part` to put what was written to it on storage (`Downloads::sync_part`). Nothing is changed in the file, and a
/// link or a pipe at that name is refused.
pub(super) fn open_to_sync(part: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(part)?;
    identity(&file)?;
    Ok(file)
}

pub(super) fn read_regular(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    identity(&file)?;
    Ok(file)
}

/// Whose the file at a path is.
pub(super) enum Whose {
    /// This download's.
    Own(OwnPart),
    /// Somebody else's, or nothing shows whose. It is never touched, and the download goes on under a free name.
    NotOwn,
    /// There is no file.
    Nobody,
    /// The card is out or storage doesn't answer. Nothing changes until it does, in the list and the saved record either.
    CannotTell(super::Event),
}

/// A file that is this download's. Only `whose` makes one, and a part is opened for writing, or deleted by Start over or
/// Remove, through it alone, so neither can work on a file by its name.
pub(super) struct OwnPart {
    path: std::path::PathBuf,
    pub(super) id: Identity,
    /// How many of its bytes count, as its saved record says.
    pub(super) held: u64,
    /// Every byte is in.
    pub(super) whole: bool,
    /// A version up to 1.7 made it, so Start over may delete it as one that this version made.
    pub(super) older: bool,
    /// The saved record that fits it.
    side: Option<std::path::PathBuf>,
}

impl OwnPart {
    /// For writing. The open file is checked again: the name can have gone to another file since.
    fn open(&self) -> io::Result<File> { open_part(&self.path, false, Some(self.id)).map(|(file, _)| file) }

    /// Moves it out of reach first and looks again there, so a file put at the name meanwhile is never the one that goes.
    /// The record that describes it goes too.
    pub(super) fn delete(self) -> bool {
        let gone = retire_entry(&self.path, Some(self.id), false);
        if let Some(side) = self.side.filter(|_| gone) { let _ = std::fs::remove_file(side); }
        gone
    }
}

/// The one answer to whose the file at `path` is: the part's own name, the folder of a finish that was cut off, or the
/// final name. Its number says so while the storage keeps it, beside a saved record that fits. A card that was put back, or
/// a restart, can change the number of an untouched file; then the bytes before the saved position do. A record at 0 knows
/// no bytes, and length alone says nothing. A part that a version up to 1.7 left has no number: `from_older` and
/// `begun_by_older` say what proves it.
pub(super) fn whose(r: &super::DlRecord, path: &Path) -> Whose {
    let answer = look(r, path);
    // Asked last. With the card pulled out meanwhile, every look above finds nothing.
    super::folder_closed(Path::new(&r.folder)).map_or(answer, Whose::CannotTell)
}

/// Inspection identified an existing partial, but the writer has not opened it yet.
pub(super) fn pending_adoption(r: &super::DlRecord) -> bool {
    r.adopted && r.stream.is_none() && r.part_identity.is_some() && !r.part_created && !r.part_migrated
}

fn look(r: &super::DlRecord, path: &Path) -> Whose {
    let folder = Path::new(&r.folder);
    let refused = |e: &io::Error| Whose::CannotTell(super::storage_event(e));
    let file = match read_regular(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Whose::Nobody,
        Err(e) if e.kind() == ErrorKind::PermissionDenied && refused_own(r, path) => return Whose::CannotTell(super::Event::AccessOff),
        // A folder, a link, or another app's file that Maglev may not read, in a folder that can be read.
        Err(e) if e.kind() == ErrorKind::InvalidData || e.raw_os_error() == Some(libc::ELOOP)
            || (e.kind() == ErrorKind::PermissionDenied && std::fs::read_dir(folder).is_ok()) => return Whose::NotOwn,
        Err(e) => return refused(&e),
    };
    let side = super::sidecar_path(folder, &r.name);
    let (mut no_record, mut recorded_at) = (false, None);
    let record = match File::open(&side) {
        Ok(saved) => { recorded_at = written_at(&saved); super::Sidecar::load(&side) }
        Err(e) if e.kind() == ErrorKind::NotFound => { no_record = true; None }
        Err(e) => return refused(&e),
    };
    let (id, len) = match identity(&file).and_then(|id| Ok((id, file.metadata()?.len()))) {
        Ok(found) => found,
        Err(e) => return refused(&e),
    };
    // A drive can be renumbered on its own, so only the file's own number counts.
    let same = r.part_identity.is_some_and(|saved| saved.1 == id.1);
    let record = record.filter(|sc| checkpoint_matches(r, &file, sc, true));
    // An identity observed during the probe grants no ownership by itself. Keep the
    // original file untouched if the proof or the layout changed before the first write.
    if pending_adoption(r) {
        let Some(sc) = &record else { return Whose::NotOwn };
        if !same || path != super::part_path(folder, &r.name) || sc.tail.is_none()
            || sc.total != r.size || r.held == 0 || sc.resume_offset() != r.held
            || !super::same_target(r, super::target_key(&sc.url))
        {
            return Whose::NotOwn;
        }
    }
    let held = record.as_ref().map_or(0, |sc| sc.held());
    let full = r.size == Some(len);
    let unnumbered = r.part_identity.is_none();
    let older = path == super::part_path(folder, &r.name) && match &record {
        Some(sc) => unnumbered && sc.tail.is_none() && from_older(r, &file)
            && written_at(&file).zip(recorded_at).is_some_and(|(part, saved)| part <= saved.saturating_add(RECORD_LAG)),
        None => no_record && (same || unnumbered) && begun_by_older(r, &file),
    };
    let own = if path == super::final_path(folder, &r.name) {
        same && (full || r.state == super::State::Finished) || (r.tail.is_some() && r.tail == tail(&file, &[(0, len)]))
    } else if path != super::part_path(folder, &r.name) {
        // The folder it is in is named after this row and the file's number.
        same || record.as_ref().is_some_and(|sc| sc.held() > 0 && sc.tail.as_ref().is_none_or(|t| tail_of(&file, sc).as_ref() == Some(t)))
    } else {
        match &record {
            Some(sc) if sc.held() > 0 => match &sc.tail {
                Some(saved) => tail_of(&file, sc).as_ref() == Some(saved),
                // Saved by an older version. A row without a number goes by what is past the positions of its record.
                None => same || older || (unnumbered && only_unwritten_past(&file, sc)),
            },
            Some(_) => same || older,
            // Closed between making the part and saving its record, which comes before the first byte.
            None => (same && r.part_created && len == 0) || older,
        }
    };
    if !own { return Whose::NotOwn; }
    // Only a finished part is ever moved to the other two places.
    let whole = path != super::part_path(folder, &r.name) || (full && held == len);
    Whose::Own(OwnPart { path: path.to_path_buf(), id, held, whole, older, side: record.map(|_| side) })
}

/// Whether `path` is this download's own file by its number, which can be read of a file that Android won't open while the
/// access is off.
#[cfg(not(unix))]
fn refused_own(_: &super::DlRecord, _: &Path) -> bool {
    false
}

/// See above.
#[cfg(unix)]
fn refused_own(r: &super::DlRecord, path: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    crate::folder_access::file_refused(path)
        && r.part_identity.is_some_and(|saved| std::fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.ino() == saved.1))
}

/// How many seconds after its saved record a part of a version up to 1.7 can last have been written. That version saved the
/// record every two seconds and at every stop. A file written later than this is not explained by the record: another app
/// can have put it there.
const RECORD_LAG: i64 = 60;

/// Whether `file` is as a version up to 1.7 left it: that version saved the row, the file has the row's full size, which it
/// gave every part at once, and nobody has written to it since this version first read the row. Never enough alone: a saved
/// record must fit too, no older than `RECORD_LAG` before the last write, or `begun_by_older` must hold. A finished row has
/// no part: one at its name is another row's.
fn from_older(r: &super::DlRecord, file: &File) -> bool {
    let Some(seen) = r.from_older.filter(|_| r.stream.is_none() && r.state != super::State::Finished) else { return false };
    file.metadata().is_ok_and(|m| r.size == Some(m.len())) && written_at(file).is_some_and(|at| at <= seen)
}

/// For a part that isn't proven to be an older version's, before anything could make it look so. This version saves the
/// record again for a new link, and the time of that one says nothing about the file.
pub(super) fn forget_older(r: &mut super::DlRecord) {
    r.from_older = None;
    r.older_held = None;
}

/// How many blank bytes at the end show that a part is unfinished. Many complete files end in a few zeros.
const BLANK_END: u64 = 4096;

/// Whether `file`, with no record beside it, is the part that a version up to 1.7 began on a server that can't go on from
/// the middle. It kept no record there. The file was written after the row was added, and its end is still blank, which the
/// end of another app's whole file is not. The download starts over in it, so none of its bytes count.
fn begun_by_older(r: &super::DlRecord, file: &File) -> bool {
    let Some(held) = r.older_held.filter(|_| !r.keep_started && from_older(r, file)) else { return false };
    if written_at(file).is_none_or(|at| at < r.added_at) || r.size.is_none_or(|n| n.saturating_sub(held) < BLANK_END) { return false; }
    let mut at = super::Sidecar::new(&r.url, &r.name, r.size, None);
    at.set_single_pos(held);
    only_unwritten_past(file, &at)
}

/// When the file was last written, in Unix seconds.
fn written_at(file: &File) -> Option<i64> {
    use std::os::unix::fs::MetadataExt;
    file.metadata().ok().map(|m| m.mtime())
}

/// Where the bytes of a row are now.
pub(super) enum Found {
    /// Its part, at the part's name.
    Part(OwnPart),
    /// The whole file, in the folder of a finish that was cut off or already under the final name.
    Whole,
    /// Another file has the part's name, and it stays there.
    Taken,
    Nothing,
}

/// Looks for a row's own bytes in the three places they can be, and first brings back a finish that was cut off. An error,
/// with nothing changed, while storage can't tell.
pub(super) fn find(r: &super::DlRecord) -> Result<Found, super::Event> {
    use super::CutFinish;
    let folder = Path::new(&r.folder);
    match super::files::recover_final_part(r) {
        CutFinish::Settled => {}
        CutFinish::NameTaken => return Ok(Found::Whole),
        CutFinish::Refused(ev) => return Err(ev),
        CutFinish::Unknown => if !super::files::set_aside_final_part(r) { return Err(super::Event::Eacces) },
    }
    match whose(r, &super::part_path(folder, &r.name)) {
        Whose::CannotTell(ev) => return Err(ev),
        Whose::Own(part) => return Ok(Found::Part(part)),
        // An older version's part is copied before anything is written.
        Whose::NotOwn if older_part(r) => return Ok(Found::Taken),
        _ => {}
    }
    match whose(r, &super::final_path(folder, &r.name)) {
        // Closed between the last rename and the save of the list.
        Whose::Own(_) => Ok(Found::Whole),
        Whose::CannotTell(ev) => Err(ev),
        _ if super::duplicates::absent(&super::part_path(folder, &r.name)) => Ok(Found::Nothing),
        _ => Ok(Found::Taken),
    }
}

/// The last bytes before each saved position, as a short sum: another file of the same length has others.
pub(super) fn tail_of(file: &File, sc: &super::Sidecar) -> Option<String> {
    tail(file, &sc.segments.iter().map(|s| (s.start, s.pos.min(s.end.saturating_add(1)))).collect::<Vec<_>>())
}

pub(super) fn tail(file: &File, ranges: &[(u64, u64)]) -> Option<String> {
    use std::os::unix::fs::FileExt;
    let mut sum = 0xcbf2_9ce4_8422_2325_u64;
    let mut any = false;
    for (start, end) in ranges.iter().filter(|(start, end)| end > start) {
        let n = (end - start).min(4096);
        let mut buf = vec![0u8; n as usize];
        file.read_exact_at(&mut buf, end - n).ok()?;
        for b in buf { sum = (sum ^ u64::from(b)).wrapping_mul(0x100_0000_01b3); }
        any = true;
    }
    any.then(|| format!("{sum:016x}"))
}

/// The record of a part with every byte in. None while the size isn't known.
pub(super) fn whole_record(r: &super::DlRecord, file: &File) -> Option<super::Sidecar> {
    let mut sc = super::Sidecar::new(&super::sidecar_url(r), &r.name, r.size, r.validator.clone()).with_origin(super::sidecar_origin(r));
    sc.set_single_pos(r.size?);
    if r.keep_started { sc.origin = super::Downloads::keep_stamp(r, &sc.segments); }
    sc.tail = tail_of(file, &sc);
    Some(sc)
}

/// Puts into a record what will show its file again. False, and nothing may be saved, when the file at the name isn't the
/// one the row opened: the record that is there still describes the row's own.
pub(super) fn describe(r: &super::DlRecord, sc: &mut super::Sidecar) -> bool {
    let Some(saved) = r.part_identity.filter(|_| r.stream.is_none()) else { return true };
    match read_regular(&super::part_path(Path::new(&r.folder), &r.name)) {
        Ok(file) if identity(&file).is_ok_and(|id| id.1 == saved.1) => {
            sc.tail = tail_of(&file, sc);
            true
        }
        _ => false,
    }
}

/// An older version's part, with a record and no number: its saved bytes are copied out and it stays as it is.
pub(super) fn older_part(r: &super::DlRecord) -> bool {
    r.part_identity.is_none() && super::can_resume(r.resumable, r.validator.as_deref(), r.size)
        && read_regular(&super::part_path(Path::new(&r.folder), &r.name)).is_ok_and(|file| legacy_identity(r, &file, r.held == 0))
}

fn same_link(r: &super::DlRecord, sc: &super::Sidecar) -> bool {
    sc.url == super::safe_url(&super::sidecar_url(r)) || sc.url == super::safe_url(&r.url)
        || (r.kept_existing && super::sidecar_origin(r).is_some_and(|origin| sc.origin.as_deref() == Some(origin.as_str())))
}

/// Whether `file` is what the row's saved record describes, wherever the file is now.
pub(super) fn matches_checkpoint(r: &super::DlRecord, file: &File) -> bool {
    legacy_identity(r, file, false)
}

/// Removes an empty file, which is all a reserved name holds. True when there was one and it is gone. For a name only
/// Maglev uses; a final name goes through [`retire_empty`].
pub(super) fn drop_empty(path: &Path) -> bool {
    is_reserved(path) && std::fs::remove_file(path).is_ok()
}

/// Removes the empty file at a name other apps use too. One of them can write into it after the first look, so it is moved
/// into a hidden folder and looked at again there. With bytes it goes back to its name, or stays in that folder when the
/// name has been taken meanwhile. True when there was an empty file and it is gone.
pub(super) fn retire_empty(path: &Path) -> bool {
    retire_empty_with(path, || {})
}

fn retire_empty_with(path: &Path, after_look: impl FnOnce()) -> bool {
    if !is_reserved(path) { return false; }
    after_look();
    let Some(dir) = path.parent().and_then(hidden_dir) else { return false; };
    let saved = dir.join("entry");
    let moved = std::fs::rename(path, &saved).is_ok();
    let gone = moved && is_reserved(&saved) && std::fs::remove_file(&saved).is_ok();
    if moved && !gone { let _ = rename_no_replace(&saved, path); }
    // Not empty when the file stayed, so then the folder stays too.
    let _ = std::fs::remove_dir(&dir);
    gone
}

/// A new folder in `parent` that file managers don't show, for a file on its way out.
fn hidden_dir(parent: &Path) -> Option<std::path::PathBuf> {
    #[cfg(test)]
    if crate::moves::refusing::makes_no_folder(parent) { return None; }
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    loop {
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = parent.join(format!(".maglev-recovery-{}-{n}", std::process::id()));
        match std::fs::create_dir(&dir) {
            Ok(()) => return Some(dir),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return None,
        }
    }
}

/// Bind a pre-upgrade row to the file described by its checkpoint.
/// The descriptor is opened first so a later pathname substitution is harmless.
pub(super) fn legacy_identity(r: &super::DlRecord, file: &File, allow_zero: bool) -> bool {
    let side = super::sidecar_path(Path::new(&r.folder), &r.name);
    let Some(sc) = super::Sidecar::load(&side) else { return false; };
    checkpoint_matches(r, file, &sc, allow_zero)
}

fn checkpoint_matches(r: &super::DlRecord, file: &File, sc: &super::Sidecar, allow_zero: bool) -> bool {
    let length = file.metadata().map(|m| m.len()).unwrap_or(0);
    let layout = match sc.segments.as_slice() {
        [s] => s.start == 0 && s.end == sc.total.map_or(u64::MAX, |n| n.saturating_sub(1))
            && s.pos <= sc.total.unwrap_or(u64::MAX),
        segs => sc.total.is_some_and(|total| super::segments::valid_layout(segs, total)),
    };
    layout && sc.stream.is_none() && sc.name == r.name && (sc.total == r.size || sc.total.is_none()) && sc.validator == r.validator
        && same_link(r, sc)
        && (sc.held() > 0 || sc.is_split() || allow_zero) && length >= sc.resume_offset()
        && (!sc.is_split() || Some(length) == sc.total)
        && (!r.keep_started || sc.origin == super::Downloads::keep_stamp(r, &sc.segments))
}

/// Reserve a directory on the same filesystem for the original legacy file.
fn recovery_dir(path: &Path) -> io::Result<std::path::PathBuf> {
    let parent = path.parent().ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "Missing parent"))?;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    loop {
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = parent.join(format!(".maglev-legacy-{}-{n}", std::process::id()));
        let mut builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        match builder.create(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
}

/// Open the recovery directory without following a substituted symlink.
#[cfg(unix)]
fn open_recovery_dir(path: &Path) -> io::Result<(File, Identity)> {
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let dir = OpenOptions::new().read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_NONBLOCK).open(path)?;
    let meta = dir.metadata()?;
    if !meta.is_dir() { return Err(io::Error::new(ErrorKind::InvalidData, "Not a directory")); }
    Ok((dir, (meta.dev(), meta.ino())))
}

#[cfg(not(unix))]
fn open_recovery_dir(_: &Path) -> io::Result<(File, Identity)> {
    Err(io::Error::new(ErrorKind::Unsupported, "Directory identity unavailable"))
}

#[cfg(unix)]
fn recovery_entry(dir: &File, name: &std::ffi::CStr) -> io::Result<File> {
    use std::os::fd::{AsRawFd, FromRawFd};
    // SAFETY: the name is static and the directory descriptor remains open.
    let fd = unsafe { libc::openat(dir.as_raw_fd(), name.as_ptr(),
        libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC) };
    if fd < 0 { return Err(io::Error::last_os_error()); }
    // SAFETY: openat returned a new descriptor owned by this File.
    let file = unsafe { File::from_raw_fd(fd) };
    identity(&file)?;
    Ok(file)
}

#[cfg(unix)]
fn create_recovery_copy(dir: &File) -> io::Result<(File, Identity)> {
    use std::os::fd::{AsRawFd, FromRawFd};
    // SAFETY: the name is static and the directory descriptor remains open.
    let fd = unsafe { libc::openat(dir.as_raw_fd(), c"copy".as_ptr(),
        libc::O_RDWR | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC, 0o600) };
    if fd < 0 { return Err(io::Error::last_os_error()); }
    // SAFETY: openat returned a new descriptor owned by this File.
    let file = unsafe { File::from_raw_fd(fd) };
    let id = identity(&file)?;
    Ok((file, id))
}

#[cfg(not(unix))]
fn create_recovery_copy(_: &File) -> io::Result<(File, Identity)> {
    Err(io::Error::new(ErrorKind::Unsupported, "Exclusive creation unavailable"))
}

/// Move the entry relative to the pinned directory without replacing a name.
fn move_recovery_entry(dir: &File, name: &str, path: &Path, restore: bool) -> io::Result<()> {
    if restore {
        rename_no_replace_at(Some(dir), Path::new(name), None, path)
    } else {
        rename_no_replace_at(None, path, Some(dir), Path::new(name))
    }
}

/// Removes the unused copy and then the directory, which stays when it still holds anything.
fn clear_recovery(dir: &File, path: &Path, copy: Identity) {
    if recovery_entry(dir, c"copy").and_then(|f| identity(&f)).is_ok_and(|now| now.1 == copy.1) {
        let _ = std::fs::remove_file(path.join("copy"));
    }
    drop_empty(&path.join("original"));
    let _ = std::fs::remove_dir(path);
}

fn is_recovery_name(name: &str) -> bool {
    let number = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    name.strip_prefix(".maglev-legacy-").and_then(|s| s.split_once('-')).is_some_and(|(pid, n)| number(pid) && number(n))
}

/// Recover only the inode recorded before the move. Unknown entries are left
/// untouched, including when the destination or recovery directory changed.
pub(super) fn recover_legacy_part(rec: &mut super::DlRecord) {
    let Some(receipt) = rec.legacy_recovery.clone() else { return; };
    if receipt.row_id != rec.id || receipt.name != rec.name || receipt.folder != rec.folder
        || !is_recovery_name(&receipt.directory) || rec.name.is_empty() || Path::new(&rec.name).file_name() != Some(std::ffi::OsStr::new(&rec.name))
    { return; }
    let folder = Path::new(&rec.folder);
    let path = super::part_path(folder, &rec.name);
    let dir_path = folder.join(&receipt.directory);
    let Ok((dir, dir_id)) = open_recovery_dir(&dir_path) else { return; };

    // A restart can renumber the drive, so the inode numbers decide. A memory card changes those too, and then only the
    // saved record can tell which file is which.
    let same = |now: &io::Result<Identity>, saved: Identity| now.as_ref().is_ok_and(|now| now.1 == saved.1);
    let known_dir = dir_id.1 == receipt.directory_identity.1;
    let original = recovery_entry(&dir, c"original");
    let original_id = original.as_ref().map_err(|e| io::Error::from(e.kind())).and_then(identity);
    let known = known_dir && same(&original_id, receipt.original_identity);
    let ours = known || original.as_ref().is_ok_and(|f| matches_checkpoint(rec, f));
    // Stopped on the way back: the part's own name is only reserved. A copy that was published can be empty too.
    let published = known_dir && same(&read_regular(&path).and_then(|f| identity(&f)), receipt.copy_identity);
    if ours && !published && original.as_ref().is_ok_and(|f| f.metadata().is_ok_and(|m| m.len() > 0)) { drop_empty(&path); }
    let part = read_regular(&path);
    let current = part.as_ref().map_err(|e| io::Error::from(e.kind())).and_then(identity);
    if known_dir && same(&current, receipt.original_identity) {
        clear_recovery(&dir, &dir_path, receipt.copy_identity);
        rec.legacy_recovery = None;
        return;
    }
    if !ours { return; }
    let copied = known_dir && same(&current, receipt.copy_identity);
    if copied || (!known && part.as_ref().is_ok_and(|f| matches_checkpoint(rec, f))) {
        rec.part_identity = current.ok();
        rec.part_created = false;
        rec.part_migrated = true;
        rec.legacy_recovery = None;
        return;
    }
    // A failed open can also mean a symlink or an inaccessible entry. The
    // exclusive rename is the final authority on whether the name is empty.
    if current.is_ok() { return; }
    if move_recovery_entry(&dir, "original", &path, true).is_err() { return; }
    if read_regular(&path).and_then(|f| identity(&f)).ok() != original_id.ok() {
        // A same-directory substitution raced the move. Preserve the entry.
        let _ = move_recovery_entry(&dir, "original", &path, false);
        return;
    }
    clear_recovery(&dir, &dir_path, receipt.copy_identity);
    rec.legacy_recovery = None;
}

/// How much never-written space at the end of a range shows that a file is still being downloaded.
const BLANK: u64 = 1024 * 1024;

/// Whether everything past the saved positions is what Maglev leaves there: space nobody has written yet, perhaps after a
/// writer that was a little ahead of its last saved position. Going on then overwrites nothing of anybody else's. A file
/// with other bytes up to its end is not explained by the record.
fn only_unwritten_past(file: &File, sc: &super::Sidecar) -> bool {
    use std::os::unix::fs::FileExt;
    let Ok(length) = file.metadata().map(|m| m.len()) else { return false; };
    // Nothing is unwritten in a complete file, or in one that only grows, as on a memory card.
    if Some(sc.held()) == sc.total || length < sc.total.unwrap_or(0) { return false; }
    sc.segments.iter().all(|s| {
        let end = s.end.saturating_add(1).min(length);
        if s.pos >= end { return true; }
        let from = s.pos.max(end.saturating_sub(BLANK));
        let mut tail = vec![0u8; (end - from) as usize];
        file.read_exact_at(&mut tail, from).is_ok() && tail.iter().all(|b| *b == 0)
    })
}

/// For a file that holds bytes its record doesn't explain. Copy only checkpointed ranges into an exclusively created file.
/// The old inode is never opened for writing and remains available in recovery: nothing shows Maglev made it.
fn isolate_legacy(path: &Path, row: &super::DlRecord, fresh: bool,
    journal: impl FnOnce(super::record::LegacyRecovery) -> io::Result<()>) -> io::Result<(File, Identity)> {
    use std::io::{Read, Seek, SeekFrom};
    let invalid = || io::Error::new(ErrorKind::InvalidData, "Legacy checkpoint changed");
    let mut source = read_regular(path)?;
    let old_id = identity(&source)?;
    let side_path = super::sidecar_path(Path::new(&row.folder), &row.name);
    let sc = super::Sidecar::load(&side_path).ok_or_else(invalid)?;
    if !checkpoint_matches(row, &source, &sc, fresh && row.held == 0)
        || (fresh && (row.held != 0 || sc.held() != 0))
    { return Err(invalid()); }

    let dir = recovery_dir(path)?;
    let (dir_handle, directory_identity) = open_recovery_dir(&dir)?;
    let mut made = None;
    let result = (|| -> io::Result<(File, Identity)> {
        let (mut copy, id) = create_recovery_copy(&dir_handle)?;
        made = Some(id);
        if !fresh {
            if sc.is_split() { copy.set_len(sc.total.ok_or_else(invalid)?)?; }
            for segment in &sc.segments {
                let count = segment.pos.saturating_sub(segment.start);
                if count == 0 { continue; }
                source.seek(SeekFrom::Start(segment.start))?;
                copy.seek(SeekFrom::Start(segment.start))?;
                if io::copy(&mut (&mut source).take(count), &mut copy)? != count { return Err(invalid()); }
            }
        }
        copy.sync_all()?;
        copy.seek(SeekFrom::Start(0))?;
        let directory = dir.file_name().ok_or_else(invalid)?.to_string_lossy().into_owned();
        journal(super::record::LegacyRecovery {
            row_id: row.id.clone(), name: row.name.clone(), folder: row.folder.clone(),
            directory, directory_identity, original_identity: old_id, copy_identity: id,
        })?;
        // Never replace an entry inside the recovery directory.
        move_recovery_entry(&dir_handle, "original", path, false)?;
        let displaced = recovery_entry(&dir_handle, c"original").and_then(|f| identity(&f)).ok();
        if displaced != Some(old_id) {
            let _ = move_recovery_entry(&dir_handle, "original", path, true);
            return Err(invalid());
        }
        let staged_id = recovery_entry(&dir_handle, c"copy").and_then(|f| identity(&f)).ok();
        if staged_id != Some(id) {
            let _ = move_recovery_entry(&dir_handle, "original", path, true);
            return Err(invalid());
        }
        if let Err(e) = move_recovery_entry(&dir_handle, "copy", path, true) {
            let _ = move_recovery_entry(&dir_handle, "original", path, true);
            return Err(e);
        }
        if read_regular(path).and_then(|f| identity(&f)).ok() != Some(id) {
            return Err(invalid());
        }
        Ok((copy, id))
    })();
    // With the original still at its own name the copy is of no use, and a full disk needs its room back. Otherwise the
    // entries stay for recovery: their names may have been substituted.
    if result.is_err() && read_regular(path).and_then(|f| identity(&f)).ok() == Some(old_id) {
        match made {
            Some(id) => clear_recovery(&dir_handle, &dir, id),
            None => { let _ = std::fs::remove_dir(&dir); }
        }
    }
    result
}

/// Move a retired entry into a newly created directory before inspecting it.
/// Unknown legacy entries are retained there. A substituted known file is
/// restored without replacement when possible, or retained for recovery.
pub(super) fn retire_path(path: &Path, expected: Option<Identity>) -> bool {
    retire_entry(path, expected, false)
}

/// Keep the checkpoint bytes even when its identity matches.
pub(super) fn preserve_checkpoint(path: &Path) {
    let Some(expected) = read_regular(path).and_then(|f| identity(&f)).ok() else { return; };
    retire_entry(path, Some(expected), true);
}

fn retire_entry(path: &Path, expected: Option<Identity>, preserve: bool) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return false; };
    if !meta.is_file() { return false; }
    let Some(actual) = read_regular(path).and_then(|f| identity(&f)).ok() else { return false; };
    if expected.is_some_and(|id| id != actual) { return false; }
    let preserve = preserve || expected.is_none();
    let expected = Some(actual);
    let Some(dir) = path.parent().and_then(hidden_dir) else { return false; };
    let saved = dir.join("entry");
    if std::fs::rename(path, &saved).is_err() { let _ = std::fs::remove_dir(&dir); return false; }
    if let Some(expected) = expected {
        if read_regular(&saved).and_then(|f| identity(&f)).ok() == Some(expected) {
            if !preserve { let _ = std::fs::remove_file(&saved); }
        } else {
            // Never retire a checkpoint after a substitution. If the original
            // name is occupied again, keep the displaced bytes for recovery.
            if rename_no_replace(&saved, path).is_ok() { let _ = std::fs::remove_dir(&dir); }
            return false;
        }
    }
    let _ = std::fs::remove_dir(&dir);
    true
}

impl super::Downloads {
    /// Settles whose the files of this download are, before anything counts on them: for Resume, for the link check of a
    /// retry and at every start of a transfer. True when the whole file is there and only has to be finished. A file that
    /// isn't this download's stays, and the row gets a free name. An error, with nothing changed, while storage can't tell.
    pub(super) fn claim_part(&self, id: &str) -> Result<bool, super::Event> {
        {
            let mut inner = self.inner.lock();
            let stop_open = inner.live.get(id).is_some_and(|live| live.stopped.is_some());
            let Some(r) = inner.records.get_mut(id) else { return Ok(false) };
            if r.stream.is_some() || r.keep_pending || r.name.is_empty() { return Ok(false); }
            let (folder, old) = (Path::new(&r.folder).to_path_buf(), r.name.clone());
            let free = match find(r)? {
                Found::Part(part) => {
                    // The count in memory can be ahead of what was saved. That of a stop still being saved is right: the
                    // transfer saves it before it asks here again.
                    if !stop_open { r.held = part.held; }
                    // Older versions could stitch same-second revisions under a date.
                    // Fetch a complete response even if that checkpoint claims every byte.
                    return Ok(part.whole && r.validator.as_deref().is_none_or(crate::http_dl::rules::strong_etag));
                }
                Found::Whole => return Ok(true),
                Found::Taken if older_part(r) => return Ok(false),
                Found::Taken => false,
                // A record without its part is free to be replaced only when it is this download's.
                Found::Nothing => super::duplicates::absent(&super::sidecar_path(&folder, &old))
                    || (!r.keep_started && matches!(super::Downloads::owned_checkpoint(r), Ok(Some(_)))),
            };
            if free && r.held == 0 && r.part_identity.is_none() { return Ok(false); }
            // Nothing is left to go on from. What is there, a record without its part too, stays as it is.
            let name = if free { old } else {
                self.keep_name(&inner, &folder, &old, Some(id)).filter(|name| *name != old).ok_or(super::Event::Eacces)?
            };
            let Some(r) = inner.records.get_mut(id) else { return Ok(false) };
            super::Downloads::retire_checkpoint(r);
            r.name = name;
            r.part_identity = None;
            r.part_created = false;
            r.part_migrated = false;
            forget_older(r);
            if !free { r.keep_started = false; }
            if let Some(live) = inner.live.get_mut(id) {
                live.sidecar_changed();
                live.stopped = None;
                live.acct = Some(0);
            }
        }
        if self.save() { Ok(false) } else { Err(super::Event::StorageGone) }
    }

    /// Persist the descriptor identity before any caller can size or write it.
    pub(super) fn open_download_part(&self, id: &str, path: &Path, fresh: bool) -> Result<File, super::Event> {
        let row = self.update(id, |r, _| r.clone()).ok_or(super::Event::ValidatorChanged)?;
        // If the part vanished after the claim, only its suffix has space reserved.
        if fresh && pending_adoption(&row) { return Err(super::Event::ValidatorChanged); }
        let expected = row.part_identity;
        let map_error = |e: io::Error| {
            if matches!(e.kind(), ErrorKind::AlreadyExists | ErrorKind::NotFound | ErrorKind::InvalidData) {
                super::Event::ValidatorChanged
            } else {
                super::io_event(&e, 0)
            }
        };
        let (file, actual, created, migrated) = match whose(&row, path) {
            Whose::CannotTell(ev) => return Err(ev),
            Whose::Own(part) => {
                let same = expected == Some(part.id) && (row.part_created || row.part_migrated);
                // Maglev made it, only in an older version.
                let created = part.older || (same && row.part_created);
                (part.open().map_err(map_error)?, part.id, created, !created)
            }
            // Only exclusive creation may claim a new pathname.
            Whose::Nobody if fresh && row.legacy_recovery.is_none() => {
                let (file, actual) = open_part(path, true, None).map_err(map_error)?;
                (file, actual, true, false)
            }
            Whose::NotOwn if older_part(&row) => {
                let (file, actual) = isolate_legacy(path, &row, fresh, |receipt| {
                let recorded = self.update(id, |r, _| {
                    // A receipt left by a try that put the original back describes nothing any more.
                    let open = r.legacy_recovery.as_ref().is_some_and(|old| old.original_identity != receipt.original_identity);
                    if r.id != row.id || r.name != row.name || r.folder != row.folder
                        || r.part_identity != row.part_identity || open
                    { return false; }
                    r.legacy_recovery = Some(receipt);
                    true
                });
                if recorded != Some(true) || !self.save() {
                    return Err(io::Error::other("Could not save legacy recovery"));
                }
                Ok(())
            }).map_err(map_error)?;
                (file, actual, false, true)
            }
            _ => return Err(super::Event::ValidatorChanged),
        };
        let recorded = self.update(id, |r, _| {
            if r.part_identity != expected { return false; }
            r.part_identity = Some(actual);
            r.part_created = created;
            r.part_migrated = migrated;
            r.legacy_recovery = None;
            true
        });
        if recorded != Some(true) { return Err(super::Event::ValidatorChanged); }
        if !self.save() { return Err(super::Event::StorageGone); }
        Ok(file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn legacy_checkpoint_never_writes_source_inode() {
        use std::io::{Read, Seek, SeekFrom, Write};
        for offset in [0, 4] {
            let dir = std::env::temp_dir().join(format!("maglev-legacy-inode-{}-{offset}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let path = super::super::part_path(&dir, "a.bin");
            std::fs::write(&path, b"foreign bytes").unwrap();
            let mut original = read_regular(&path).unwrap();
            let row = super::super::DlRecord {
                id: "dl_legacy".into(), url: "https://example.test/a.bin".into(),
                name: "a.bin".into(), folder: dir.to_string_lossy().into_owned(),
                size: Some(13), validator: Some("v1".into()), resumable: true,
                held: offset, state: super::super::State::Downloading, ..Default::default()
            };
            let mut side = super::super::Sidecar::new(&row.url, &row.name, row.size, row.validator.clone());
            side.set_single_pos(offset);
            side.save(&super::super::sidecar_path(&dir, "a.bin")).unwrap();
            let d = super::super::Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
            {
                let mut inner = d.inner.lock();
                inner.records.insert(row.id.clone(), row);
                inner.live.insert("dl_legacy".into(), Default::default());
            }
            let mut out = d.open_download_part("dl_legacy", &path, offset == 0).unwrap();
            assert_ne!(identity(&out).unwrap(), identity(&original).unwrap());
            out.seek(SeekFrom::Start(offset)).unwrap();
            out.write_all(b"new").unwrap();
            original.seek(SeekFrom::Start(0)).unwrap();
            let mut bytes = Vec::new();
            original.read_to_end(&mut bytes).unwrap();
            assert_eq!(bytes, b"foreign bytes");
            assert!(d.update("dl_legacy", |r, _| r.part_migrated && !r.part_created).unwrap());
            drop((out, original, d));
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[cfg(unix)]
    #[test]
    fn legacy_crash_restores_bound_original_without_clobbering() {
        use std::os::unix::fs::MetadataExt;
        for case in ["missing", "competitor", "foreign", "wrong-row", "published", "swapped-dir", "before-move"] {
            let root = std::env::temp_dir().join(format!("maglev-legacy-crash-{}-{case}", std::process::id()));
            std::fs::create_dir(&root).unwrap();
            let path = super::super::part_path(&root, "a.bin");
            std::fs::write(&path, b"original").unwrap();
            let original_identity = identity(&read_regular(&path).unwrap()).unwrap();
            let dir = recovery_dir(&path).unwrap();
            let meta = std::fs::metadata(&dir).unwrap();
            let (copy, copy_identity) = open_part(&dir.join("copy"), true, None).unwrap();
            drop(copy);
            let mut rec = super::super::DlRecord {
                id: "dl_crash".into(), name: "a.bin".into(), folder: root.to_string_lossy().into_owned(),
                ..Default::default()
            };
            rec.legacy_recovery = Some(super::super::record::LegacyRecovery {
                row_id: rec.id.clone(), name: rec.name.clone(), folder: rec.folder.clone(),
                directory: dir.file_name().unwrap().to_string_lossy().into_owned(),
                directory_identity: (meta.dev(), meta.ino()), original_identity, copy_identity,
            });
            if case != "before-move" { std::fs::rename(&path, dir.join("original")).unwrap(); }
            match case {
                "competitor" => std::fs::write(&path, b"competitor").unwrap(),
                "foreign" => {
                    std::fs::rename(dir.join("original"), root.join("saved")).unwrap();
                    std::fs::write(dir.join("original"), b"foreign").unwrap();
                }
                "swapped-dir" => {
                    std::fs::rename(&dir, root.join("saved-dir")).unwrap();
                    std::fs::create_dir(&dir).unwrap();
                    std::fs::write(dir.join("original"), b"foreign").unwrap();
                }
                "wrong-row" => rec.id = "different".into(),
                "published" => std::fs::rename(dir.join("copy"), &path).unwrap(),
                _ => {}
            }
            // Recovery runs on a deserialized row after process death.
            rec = serde_json::from_slice(&serde_json::to_vec(&rec).unwrap()).unwrap();
            recover_legacy_part(&mut rec);
            match case {
                "missing" => { assert_eq!(std::fs::read(&path).unwrap(), b"original"); assert!(rec.legacy_recovery.is_none()); }
                "competitor" => { assert_eq!(std::fs::read(&path).unwrap(), b"competitor"); assert_eq!(std::fs::read(dir.join("original")).unwrap(), b"original"); }
                "foreign" => { assert!(!path.exists()); assert_eq!(std::fs::read(dir.join("original")).unwrap(), b"foreign"); }
                "wrong-row" => { assert!(!path.exists()); assert_eq!(std::fs::read(dir.join("original")).unwrap(), b"original"); }
                "swapped-dir" => { assert!(!path.exists()); assert_eq!(std::fs::read(dir.join("original")).unwrap(), b"foreign"); assert_eq!(std::fs::read(root.join("saved-dir/original")).unwrap(), b"original"); }
                "before-move" => { assert_eq!(std::fs::read(&path).unwrap(), b"original"); assert!(rec.legacy_recovery.is_none()); }
                "published" => { assert_eq!(rec.part_identity, Some(copy_identity)); assert!(rec.part_migrated); assert!(rec.legacy_recovery.is_none()); }
                _ => unreachable!(),
            }
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[cfg(unix)]
    #[test]
    fn legacy_journal_failure_leaves_original_in_place() {
        let root = std::env::temp_dir().join(format!("maglev-legacy-journal-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let path = super::super::part_path(&root, "a.bin");
        std::fs::write(&path, b"original").unwrap();
        let row = super::super::DlRecord {
            id: "dl_journal".into(), url: "https://example.test/a.bin".into(),
            name: "a.bin".into(), folder: root.to_string_lossy().into_owned(),
            size: Some(8), validator: Some("v1".into()), held: 4, ..Default::default()
        };
        let mut side = super::super::Sidecar::new(&row.url, &row.name, row.size, row.validator.clone());
        side.set_single_pos(4);
        side.save(&super::super::sidecar_path(&root, &row.name)).unwrap();
        let old = identity(&read_regular(&path).unwrap()).unwrap();
        assert!(isolate_legacy(&path, &row, false, |receipt| {
            assert_eq!(receipt.original_identity, old);
            Err(io::Error::other("Journal unavailable"))
        }).is_err());
        assert_eq!(identity(&read_regular(&path).unwrap()).unwrap(), old);
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        std::fs::remove_dir_all(root).unwrap();
    }

    /// A part of `length` bytes with a saved record that says `held` of them are in, and the row they belong to.
    fn saved(tag: &str, bytes: &[u8], held: u64, total: u64) -> (std::path::PathBuf, std::sync::Arc<super::super::Downloads>) {
        let dir = std::env::temp_dir().join(format!("maglev-part-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(super::super::part_path(&dir, "a.bin"), bytes).unwrap();
        let row = super::super::DlRecord {
            id: "dl_saved".into(), url: "https://example.test/a.bin".into(),
            name: "a.bin".into(), folder: dir.to_string_lossy().into_owned(),
            size: Some(total), validator: Some("v1".into()), resumable: true,
            held, state: super::super::State::Downloading, ..Default::default()
        };
        let mut side = super::super::Sidecar::new(&row.url, &row.name, row.size, row.validator.clone());
        side.set_single_pos(held);
        side.save(&super::super::sidecar_path(&dir, "a.bin")).unwrap();
        let d = super::super::Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
        {
            let mut inner = d.inner.lock();
            inner.live.insert(row.id.clone(), Default::default());
            inner.records.insert(row.id.clone(), row);
        }
        (dir, d)
    }

    fn folders_in(dir: &Path) -> usize {
        std::fs::read_dir(dir).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with(".maglev-")).count()
    }

    #[tokio::test]
    async fn an_older_part_goes_on_in_place_without_a_second_copy() {
        const MB: usize = 1024 * 1024;
        // Paused cleanly, and killed with a writer a little ahead of its saved position. The rest was never written.
        for (tag, ahead) in [("clean", 0), ("ahead", 5000)] {
            let mut bytes = vec![7u8; MB + ahead];
            bytes.resize(4 * MB, 0);
            let (dir, d) = saved(tag, &bytes, MB as u64, 4 * MB as u64);
            let path = super::super::part_path(&dir, "a.bin");
            let before = identity(&read_regular(&path).unwrap()).unwrap();
            let file = d.open_download_part("dl_saved", &path, false).unwrap();
            assert_eq!(identity(&file).unwrap(), before, "{tag}: the same file, not a copy");
            assert_eq!(folders_in(&dir), 0, "{tag}");
            // Without an exclusive create there is no right to delete it.
            assert!(d.update("dl_saved", |r, _| r.part_migrated && !r.part_created && r.part_identity == Some(before)).unwrap());
            drop((file, d));
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[tokio::test]
    async fn bytes_the_record_does_not_explain_are_kept_on_storage_without_links_or_flags() {
        let (dir, d) = saved("unexplained", b"foreign bytes", 4, 13);
        let _limits = crate::moves::refusing::storage(&dir, libc::EINVAL, libc::EPERM);
        let path = super::super::part_path(&dir, "a.bin");
        let original = read_regular(&path).unwrap();
        let file = d.open_download_part("dl_saved", &path, false).unwrap();
        assert_ne!(identity(&file).unwrap(), identity(&original).unwrap());
        let folder = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().path())
            .find(|p| p.file_name().unwrap().to_string_lossy().starts_with(".maglev-legacy-")).unwrap();
        assert_eq!(std::fs::read(folder.join("original")).unwrap(), b"foreign bytes");
        drop((file, original, d));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_kept_original_comes_back_after_the_drive_was_renumbered() {
        // The numbers of the drive change with every restart of the phone, those of the files too on a memory card.
        for (tag, inodes) in [("drive", 0), ("card", 7)] {
            let root = std::env::temp_dir().join(format!("maglev-legacy-renumbered-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let dir = root.join(".maglev-legacy-1-0");
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("original"), b"original").unwrap();
            std::fs::write(dir.join("copy"), b"orig").unwrap();
            let id = |p: &Path| {
                let (dev, ino) = { use std::os::unix::fs::MetadataExt; let m = std::fs::metadata(p).unwrap(); (m.dev(), m.ino()) };
                (dev + 1, ino + inodes)
            };
            let mut row = super::super::DlRecord {
                id: "dl_renumbered".into(), url: "https://example.test/a.bin".into(),
                name: "a.bin".into(), folder: root.to_string_lossy().into_owned(),
                size: Some(8), validator: Some("v1".into()), held: 4, ..Default::default()
            };
            row.legacy_recovery = Some(super::super::record::LegacyRecovery {
                row_id: row.id.clone(), name: row.name.clone(), folder: row.folder.clone(),
                directory: ".maglev-legacy-1-0".into(), directory_identity: id(&dir),
                original_identity: id(&dir.join("original")), copy_identity: id(&dir.join("copy")),
            });
            let mut side = super::super::Sidecar::new(&row.url, &row.name, row.size, row.validator.clone());
            side.set_single_pos(4);
            side.save(&super::super::sidecar_path(&root, &row.name)).unwrap();
            recover_legacy_part(&mut row);
            assert_eq!(std::fs::read(super::super::part_path(&root, "a.bin")).unwrap(), b"original", "{tag}");
            assert!(row.legacy_recovery.is_none(), "{tag}: an open receipt would stop every later resume");
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn a_failed_copy_leaves_nothing_behind() {
        let root = std::env::temp_dir().join(format!("maglev-legacy-left-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir(&root).unwrap();
        let path = super::super::part_path(&root, "a.bin");
        std::fs::write(&path, b"original").unwrap();
        let row = super::super::DlRecord {
            id: "dl_left".into(), url: "https://example.test/a.bin".into(),
            name: "a.bin".into(), folder: root.to_string_lossy().into_owned(),
            size: Some(8), validator: Some("v1".into()), held: 4, ..Default::default()
        };
        let mut side = super::super::Sidecar::new(&row.url, &row.name, row.size, row.validator.clone());
        side.set_single_pos(4);
        side.save(&super::super::sidecar_path(&root, &row.name)).unwrap();
        for _ in 0..3 {
            assert!(isolate_legacy(&path, &row, false, |_| Err(io::Error::other("Journal unavailable"))).is_err());
        }
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        assert_eq!(folders_in(&root), 0);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_empty_file_goes_only_while_it_is_still_empty() {
        let root = std::env::temp_dir().join(format!("maglev-retire-empty-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir(&root).unwrap();
        // Shared storage has no rename that refuses to replace, so the way back goes through a reserved name.
        let _limits = crate::moves::refusing::storage(&root, libc::EINVAL, libc::EPERM);
        let path = root.join("report.bin");
        assert!(!retire_empty(&path), "there is none");
        std::fs::write(&path, b"").unwrap();
        assert!(retire_empty(&path));
        assert!(!path.exists());
        assert_eq!(folders_in(&root), 0);
        // Another app writes into it right after the look.
        std::fs::write(&path, b"").unwrap();
        assert!(!retire_empty_with(&path, || std::fs::write(&path, b"theirs").unwrap()));
        assert_eq!(std::fs::read(&path).unwrap(), b"theirs");
        assert_eq!(folders_in(&root), 0);
        assert!(!retire_empty(&path), "a file with bytes is never moved");
        assert_eq!(std::fs::read(&path).unwrap(), b"theirs");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn fresh_and_resume_reject_substitutions() {
        let dir = std::env::temp_dir().join(format!("maglev-publication-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("part");
        let (file, identity) = open_part(&path, true, None).unwrap();
        drop(file);
        std::fs::rename(&path, dir.join("original")).unwrap();
        std::fs::write(&path, b"foreign").unwrap();
        assert!(open_part(&path, true, None).is_err());
        assert!(open_part(&path, false, Some(identity)).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"foreign");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn resume_keeps_owned_bytes() {
        let dir = std::env::temp_dir().join(format!("maglev-publication-resume-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("part");
        let (file, identity) = open_part(&path, true, None).unwrap();
        use std::io::Write;
        (&file).write_all(b"owned").unwrap();
        drop(file);
        assert!(open_part(&path, false, Some(identity)).is_ok());
        assert_eq!(std::fs::read(&path).unwrap(), b"owned");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
