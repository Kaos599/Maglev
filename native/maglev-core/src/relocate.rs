//! Moving a torrent's files to another folder.
//!
//! Path planning, progress math and the file operations live here and are unit tested on any host.
//! The engine glue (pausing, forget + re-add, rollback of the torrent) is in `engine/storage.rs`.
//!
//! A move runs for minutes when it copies, and any other app can put a file at any name meanwhile. So nothing here replaces
//! a file, and only a file this move made or placed itself is deleted or put back.

use std::collections::{BTreeSet, HashSet};
use std::fs::{File, Metadata, OpenOptions};
use std::io::{Error, ErrorKind, Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::error::{EngineError, ErrorCode};
use crate::move_note::MoveNote;
use crate::types::subfolder_for;

/// Files that cannot be renamed are copied in chunks of this size.
pub const COPY_CHUNK: usize = 1024 * 1024;

/// Bytes handled so far out of the bytes that must move. Shared with the snapshot builder.
#[derive(Debug, Default)]
pub struct MoveProgress {
    done: AtomicU64,
    total: AtomicU64,
}

impl MoveProgress {
    pub fn new(total: u64) -> Self {
        Self {
            done: AtomicU64::new(0),
            total: AtomicU64::new(total),
        }
    }

    pub fn add(&self, n: u64) {
        self.done.fetch_add(n, Ordering::Relaxed);
    }

    pub fn reset_done(&self) {
        self.done.store(0, Ordering::Relaxed);
    }

    pub fn fraction(&self) -> f64 {
        progress_fraction(
            self.done.load(Ordering::Relaxed),
            self.total.load(Ordering::Relaxed),
        )
    }
}

/// 0 to 1 by bytes. With nothing to move the answer is 0 (the move then ends at once).
pub fn progress_fraction(done: u64, total: u64) -> f64 {
    if total == 0 {
        return 0.0;
    }
    (done as f64 / total as f64).clamp(0.0, 1.0)
}

/// Where the torrent's files end up for a chosen folder: a multi-file torrent gets
/// `<dest>/<name>/`, a single file goes straight into `<dest>`. Same rule as adding with a custom folder.
pub fn destination_folder(dest_dir: &Path, name: &str, file_count: usize) -> PathBuf {
    match subfolder_for(name, file_count) {
        Some(sub) => dest_dir.join(crate::disk_names::folder_name(dest_dir, sub)),
        None => dest_dir.to_path_buf(),
    }
}

/// Checks the chosen folder against the torrent's current one.
/// `own_folder` is true when the current folder belongs to this torrent alone (a multi-file torrent).
/// Errors: `INVALID_SOURCE` for a relative path, `UNSUPPORTED` for the same folder or a move into itself.
pub fn check_destination(
    dest_dir: &Path,
    old_folder: &Path,
    new_folder: &Path,
    own_folder: bool,
) -> Result<(), EngineError> {
    if !dest_dir.is_absolute() {
        return Err(EngineError::new(
            ErrorCode::InvalidSource,
            "Pick a folder to move this torrent to",
        ));
    }
    if new_folder == old_folder {
        return Err(EngineError::new(
            ErrorCode::Unsupported,
            "This torrent is already in that folder",
        ));
    }
    if own_folder && new_folder.starts_with(old_folder) {
        return Err(EngineError::new(
            ErrorCode::Unsupported,
            "Pick a folder outside this torrent's own folder",
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileMove {
    /// Path inside the torrent folder.
    pub rel: PathBuf,
    pub from: PathBuf,
    pub to: PathBuf,
}

/// One entry per relative path. A path that could leave the torrent folder (`..`, absolute) is dropped.
pub fn plan_moves(old_folder: &Path, new_folder: &Path, rels: &[PathBuf]) -> Vec<FileMove> {
    rels.iter()
        .filter(|r| {
            !r.as_os_str().is_empty() && r.components().all(|c| matches!(c, Component::Normal(_)))
        })
        .map(|r| FileMove {
            rel: r.clone(),
            from: old_folder.join(r),
            to: new_folder.join(r),
        })
        .collect()
}

/// `plan_moves` with the names the files get in the new folder. `rel` stays the path in the old one.
pub fn plan_renames(
    old_folder: &Path, new_folder: &Path, rels: &[PathBuf], renamed: &std::collections::HashMap<PathBuf, PathBuf>,
) -> Vec<FileMove> {
    let mut moves = plan_moves(old_folder, new_folder, rels);
    for m in &mut moves {
        m.to = new_folder.join(crate::disk_names::new_name(renamed, &m.rel));
    }
    moves
}

/// What a move says when the folder has a file of another owner at one of the names.
pub const NAMES_TAKEN: &str = "That folder already has files with the same names";

/// Maps a file system error to the code shown on the torrent. Uses Linux errno values, which Android shares.
pub fn move_error(e: &std::io::Error) -> (ErrorCode, String) {
    match e.raw_os_error() {
        // ENOSPC, EDQUOT
        Some(28) | Some(122) => {
            return (
                ErrorCode::DiskFull,
                "Not enough space to move the files. Free up some space, then try again.".to_string(),
            )
        }
        // EPERM, EACCES, EROFS
        Some(1) | Some(13) | Some(30) => {
            return (
                ErrorCode::Permission,
                "Maglev can't write to that folder. Pick another folder and try again.".to_string(),
            )
        }
        _ => {}
    }
    if e.kind() == ErrorKind::AlreadyExists {
        return (ErrorCode::Internal, NAMES_TAKEN.to_string());
    }
    if e.kind() == ErrorKind::PermissionDenied {
        return (
            ErrorCode::Permission,
            "Maglev can't write to that folder. Pick another folder and try again.".to_string(),
        );
    }
    (
        ErrorCode::Internal,
        "Couldn't move the files. Try again.".to_string(),
    )
}

static PROBE_SEQ: AtomicU64 = AtomicU64::new(0);

/// Creates (or reuses) `dir` and checks that a file can be written there.
pub fn probe_writable(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let seq = PROBE_SEQ.fetch_add(1, Ordering::Relaxed);
    let probe = dir.join(format!(".maglev-write-test-{}-{seq}", std::process::id()));
    {
        let mut f = std::fs::File::create(&probe)?;
        f.write_all(b"x")?;
    }
    match std::fs::remove_file(&probe) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

/// Resolves `<base>/<type_folder>`, checking that a file can be created there.
/// Non-ENOSPC errors (e.g. permission denied or a regular file in the way) fall back cleanly
/// to `<base>` with `sort_fallback = true`. ENOSPC propagates so storage-full isn't masked.
pub fn resolve_type_subfolder(
    base: &Path,
    type_folder: &str,
) -> std::io::Result<(PathBuf, Option<String>, bool)> {
    let clean = crate::config::clean_folder_name(type_folder);
    if clean.is_empty() {
        return Ok((base.to_path_buf(), None, false));
    }
    let candidate = base.join(&clean);
    match probe_writable(&candidate) {
        Ok(()) => Ok((candidate, Some(clean), false)),
        Err(e) if matches!(e.raw_os_error(), Some(28) | Some(122)) => Err(e),
        Err(_) => Ok((base.to_path_buf(), Some(clean), true)),
    }
}

/// `resolve_type_subfolder` for a file that also belongs in a folder of its own (a playlist or album): resolves
/// `<base>/<type_folder>/<inner>`, or `<base>/<inner>` when `type_folder` is empty. The returned name is the path
/// below `base` (`Videos/Mix`), which is also what a copy into a picked folder uses. Falls back to `<base>` the same way.
pub fn resolve_type_subfolder_in(
    base: &Path,
    type_folder: &str,
    inner: Option<&str>,
) -> std::io::Result<(PathBuf, Option<String>, bool)> {
    let inner = inner.map(crate::config::clean_folder_name).filter(|s| !s.is_empty());
    let Some(inner) = inner else {
        return resolve_type_subfolder(base, type_folder);
    };
    let outer = crate::config::clean_folder_name(type_folder);
    if outer.is_empty() {
        return resolve_type_subfolder(base, &inner);
    }
    let candidate = base.join(&outer).join(&inner);
    let rel = format!("{outer}/{inner}");
    match probe_writable(&candidate) {
        Ok(()) => Ok((candidate, Some(rel), false)),
        Err(e) if matches!(e.raw_os_error(), Some(28) | Some(122)) => Err(e),
        Err(_) => Ok((base.to_path_buf(), Some(rel), true)),
    }
}

/// Which file has a name, and what it looked like.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Mark {
    dev: u64,
    ino: u64,
    len: u64,
    mtime: (i64, i64),
}

impl Mark {
    pub(crate) fn of(m: &Metadata) -> Self {
        Mark { dev: m.dev(), ino: m.ino(), len: m.len(), mtime: (m.mtime(), m.mtime_nsec()) }
    }

    /// What has this name itself, also when that is a link.
    pub(crate) fn at(path: &Path) -> std::io::Result<Self> {
        path.symlink_metadata().map(|m| Mark::of(&m))
    }

    /// Whether `now` is this file after a start or with its card back in, when it can have another number. A card rounds the
    /// date down, to two seconds at most. A file that was written to since is newer.
    pub(crate) fn same_after_stop(&self, now: &Mark) -> bool {
        let nanos = |t: (i64, i64)| i128::from(t.0) * 1_000_000_000 + i128::from(t.1);
        let late = nanos(self.mtime) - nanos(now.mtime);
        self.len == now.len && ((0..2_000_000_000).contains(&late) || other_zone(self.mtime, now.mtime))
    }

    pub(crate) fn len(&self) -> u64 {
        self.len
    }

    /// The same file, whether or not somebody wrote into it since.
    fn same_file(&self, other: &Mark) -> bool {
        (self.dev, self.ino) == (other.dev, other.ino)
    }
}

/// Whether `now` is the date `noted` as a FAT card gives it in another time zone. FAT keeps the time of the clock on the wall
/// in steps of two seconds, so all dates on a card shift by quarters of an hour when the phone's zone or summer time changes.
pub(crate) fn other_zone(noted: (i64, i64), now: (i64, i64)) -> bool {
    const QUARTER: i64 = 15 * 60;
    /// From the first zone to the last one.
    const MOST: i64 = 26 * 60 * 60;
    if now.1 != 0 || now.0 % 2 != 0 {
        return false;
    }
    let shift = (noted.0 - noted.0.rem_euclid(2)) - now.0;
    shift != 0 && shift.abs() <= MOST && shift % QUARTER == 0
}

/// Whether anything has this name.
pub fn is_taken(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

/// Copies `from` to `to` in `COPY_CHUNK` pieces, then syncs it. `to` has to be free: a file that is there stays as it is. A
/// copy that fails deletes only the file it made.
fn copy_new(from: &Path, to: &Path, progress: &MoveProgress) -> std::io::Result<File> {
    let mut src = File::open(from)?;
    let mut dst = OpenOptions::new().write(true).create_new(true).open(to)?;
    let copied = (|| -> std::io::Result<()> {
        let mut buf = vec![0u8; COPY_CHUNK];
        let mut all = 0;
        loop {
            let n = src.read(&mut buf)?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n])?;
            all += n as u64;
            progress.add(n as u64);
        }
        dst.sync_all()?;
        if dst.metadata()?.len() != all {
            return Err(Error::other("the copy is not whole"));
        }
        Ok(())
    })();
    if let Err(e) = copied {
        // Another file can have the name by now.
        let made = dst.metadata().map(|m| Mark::of(&m));
        if made.is_ok_and(|made| Mark::at(to).is_ok_and(|now| now.same_file(&made))) {
            let _ = std::fs::remove_file(to);
        }
        return Err(e);
    }
    Ok(dst)
}

pub fn copy_file_chunked(from: &Path, to: &Path, progress: &MoveProgress) -> std::io::Result<()> {
    copy_new(from, to, progress).map(|_| ())
}

/// A file as this move left it at its new name.
#[derive(Debug)]
pub struct Placed {
    mark: Mark,
    /// Kept open, because a FAT card can give a file another inode number once nobody has it open.
    _open: Option<File>,
}

/// Copies `from` to `to` and leaves `from` where it is. The mark of `from` comes back too, as it was before the copy.
fn copy_beside(from: &Path, to: &Path, progress: &MoveProgress) -> std::io::Result<(Placed, Mark)> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let read = Mark::of(&std::fs::metadata(from)?);
    let copy = copy_new(from, to, progress)?;
    let mark = Mark::of(&copy.metadata()?);
    Ok((Placed { mark, _open: Some(copy) }, read))
}

/// Deletes the copy at `to` while it is still the one that was made, and `from` still the file it was made from. In any
/// other case it may be the last whole copy, or somebody else's file, and stays.
fn drop_copy(from: &Path, read: &Mark, to: &Path, made: &Mark) -> std::io::Result<()> {
    let there = std::fs::metadata(from).is_ok_and(|m| Mark::of(&m) == *read);
    if !there || Mark::at(to)? != *made {
        return Err(Error::other("the files changed, so the copy stays"));
    }
    std::fs::remove_file(to)
}

/// Renames `from` to `to`, which has to be free. If the rename fails (for example across volumes, EXDEV), the file is
/// copied in chunks and synced, and the source is removed when it is still the file that was read. Creates the target's
/// parent folder. `rename` must fail with `AlreadyExists` when `to` is taken.
pub fn move_file_with(
    from: &Path,
    to: &Path,
    progress: &MoveProgress,
    rename: impl Fn(&Path, &Path) -> std::io::Result<()>,
) -> std::io::Result<Placed> {
    move_file_noted(from, to, progress, rename, |_| Ok(()))
}

/// The same. `copied` is told what a whole copy looks like before the source goes, which stays when that fails.
fn move_file_noted(
    from: &Path,
    to: &Path,
    progress: &MoveProgress,
    rename: impl Fn(&Path, &Path) -> std::io::Result<()>,
    copied: impl FnOnce(&Mark) -> std::io::Result<()>,
) -> std::io::Result<Placed> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let (mark, open) = (Mark::at(from)?, File::open(from).ok());
    match rename(from, to) {
        Ok(()) => {
            progress.add(mark.len);
            return Ok(Placed { mark, _open: open });
        }
        Err(e) if e.kind() == ErrorKind::AlreadyExists => return Err(e),
        Err(_) => {}
    }
    // `open` stays until the end, so the source keeps its inode number while it is compared.
    let (placed, read) = copy_beside(from, to, progress)?;
    // The name of the copy has to be on the storage too. Not every storage can sync a folder.
    if let Some(folder) = to.parent().and_then(|p| File::open(p).ok()) {
        let _ = folder.sync_all();
    }
    let removed = copied(&placed.mark).and_then(|()| std::fs::metadata(from)).and_then(|m| {
        if Mark::of(&m) != read {
            return Err(Error::other("the file changed while it was copied"));
        }
        std::fs::remove_file(from)
    });
    if let Err(e) = removed {
        if let Err(stays) = drop_copy(from, &read, to, &placed.mark) {
            warn!("a copy stays: {stays}");
        }
        return Err(e);
    }
    Ok(placed)
}

/// Moves a file to a name that is free. Nothing that has the name, or comes to have it, is replaced.
pub fn move_file(from: &Path, to: &Path, progress: &MoveProgress) -> std::io::Result<Placed> {
    move_file_with(from, to, progress, crate::moves::rename_no_replace)
}

/// So many files of one move are kept open at most. An app may have only about a thousand open.
const KEPT_OPEN: usize = 100;

/// A file this move put at its new name. The way back touches it only while it is still that file.
#[derive(Debug)]
pub struct Moved {
    file: FileMove,
    placed: Placed,
    /// The source, when it stayed where it was and this is a copy of it.
    source: Option<Mark>,
}

impl Moved {
    /// A file that an earlier run of the move put there. `source` as above.
    pub(crate) fn found(file: &FileMove, now: Mark, source: Option<Mark>) -> Self {
        Self { file: file.clone(), placed: Placed { mark: now, _open: None }, source }
    }

    pub(crate) fn file(&self) -> &FileMove {
        &self.file
    }

    fn undo(&self, progress: &MoveProgress, note: &mut MoveNote) -> std::io::Result<()> {
        let FileMove { from, to, .. } = &self.file;
        if let Some(source) = &self.source {
            return drop_copy(from, source, to, &self.placed.mark);
        }
        if !Mark::at(to)?.same_file(&self.placed.mark) {
            return Err(Error::other("another file has its name"));
        }
        if is_taken(from) {
            return Err(Error::from(ErrorKind::AlreadyExists));
        }
        if let Err(e) = note.back(&self.file.rel) {
            // A full phone needs the way back most, and a stop during it leaves a half copy at worst.
            warn!("could not note that a file goes back: {e}");
        }
        move_file(to, from, progress).map(|_| ())
    }
}

#[derive(Debug)]
pub struct MoveFailure {
    pub error: Error,
    /// Files already moved before the failure, in order. Pass to `rollback`.
    pub done: Vec<Moved>,
}

/// Moves every file whose source exists, or copies it when the files must `stay` where they are. A missing source is
/// skipped (the file was never downloaded). Stops at the first error and reports what was already moved. `done`: what an
/// earlier run of this move put there. Every step goes into `note` before it is taken.
pub(crate) fn execute_moves(
    moves: &[FileMove], progress: &MoveProgress, stay: bool, note: &mut MoveNote, mut done: Vec<Moved>,
) -> Result<Vec<Moved>, MoveFailure> {
    let before: HashSet<PathBuf> = done.iter().map(|d| d.file.rel.clone()).collect();
    for m in moves {
        if before.contains(&m.rel) || !m.from.is_file() {
            continue;
        }
        match move_one(m, progress, stay, note) {
            Ok((mut placed, source)) => {
                if done.len() >= KEPT_OPEN {
                    placed._open = None;
                }
                done.push(Moved { file: m.clone(), placed, source });
            }
            Err(error) => return Err(MoveFailure { error, done }),
        }
    }
    Ok(done)
}

fn move_one(
    m: &FileMove, progress: &MoveProgress, stay: bool, note: &mut MoveNote,
) -> std::io::Result<(Placed, Option<Mark>)> {
    if is_taken(&m.to) {
        return Err(Error::from(ErrorKind::AlreadyExists));
    }
    note.going(&m.rel, &Mark::at(&m.from)?)?;
    if !stay {
        let rename = crate::moves::rename_no_replace;
        return move_file_noted(&m.from, &m.to, progress, rename, |copy| note.made(&m.rel, copy)).map(|placed| (placed, None));
    }
    let (placed, read) = copy_beside(&m.from, &m.to, progress)?;
    if let Err(e) = note.made(&m.rel, &placed.mark) {
        if let Err(stays) = drop_copy(&m.from, &read, &m.to, &placed.mark) {
            warn!("a copy stays: {stays}");
        }
        return Err(e);
    }
    Ok((placed, Some(read)))
}

/// Whether a file turned up in the new folder at a name whose own file was not there to move. The torrent would take it for
/// its own.
pub fn turned_up(moves: &[FileMove], done: &[Moved]) -> bool {
    let put: HashSet<&Path> = done.iter().map(|d| d.file.to.as_path()).collect();
    moves.iter().any(|m| !put.contains(m.to.as_path()) && is_taken(&m.to))
}

/// Undoes what this move did, last first: moved files go back, copies go. Returns the moved files that couldn't go back.
/// They stay whole at the new name. A file that came to have the old name is never replaced.
pub(crate) fn rollback(done: &[Moved], note: &mut MoveNote) -> Vec<FileMove> {
    let scratch = MoveProgress::default();
    let mut stuck = Vec::new();
    for d in done.iter().rev() {
        if let Err(e) = d.undo(&scratch, note) {
            warn!("could not undo the move of a file: {e}");
            if d.source.is_none() {
                stuck.push(d.file.clone());
            }
        }
    }
    stuck
}

/// Every folder strictly below `base` that holds one of `rels`, deepest first.
pub fn dirs_deepest_first(base: &Path, rels: &[PathBuf]) -> Vec<PathBuf> {
    let mut set: BTreeSet<PathBuf> = BTreeSet::new();
    for rel in rels {
        let mut dir = base.join(rel);
        while dir.pop() && dir != base && dir.starts_with(base) {
            set.insert(dir.clone());
        }
    }
    let mut dirs: Vec<PathBuf> = set.into_iter().collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
    dirs
}

/// Removes the folders that held `rels`, if they are empty, and then `base` itself when `remove_base`.
/// A folder that still has other files is left alone. Errors are ignored.
pub fn remove_empty_dirs(base: &Path, rels: &[PathBuf], remove_base: bool) {
    for d in dirs_deepest_first(base, rels) {
        let _ = std::fs::remove_dir(&d);
    }
    if remove_base {
        let _ = std::fs::remove_dir(base);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn execute_moves(moves: &[FileMove], progress: &MoveProgress, stay: bool) -> Result<Vec<Moved>, MoveFailure> {
        super::execute_moves(moves, progress, stay, &mut MoveNote::nowhere(), Vec::new())
    }

    fn rollback(done: &[Moved]) -> Vec<FileMove> {
        super::rollback(done, &mut MoveNote::nowhere())
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-move-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn write(path: &Path, bytes: &[u8]) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    #[test]
    fn a_fat_date_in_another_time_zone_is_the_same_date() {
        let noted = (1_700_000_001, 250_000_000);
        assert!(other_zone(noted, (1_700_000_000 + 3_600, 0)));
        assert!(other_zone(noted, (1_700_000_000 - 5 * 3_600 - 1_800, 0)));
        // Another time, a date no FAT card can hold, and more than any zone.
        assert!(!other_zone(noted, (1_700_000_000 + 3_602, 0)));
        assert!(!other_zone(noted, (1_700_000_000 + 3_600, 1)));
        assert!(!other_zone(noted, (1_700_000_000 + 48 * 3_600, 0)));
        assert!(!other_zone(noted, (1_700_000_000, 0)), "that is no other zone");
    }

    #[test]
    fn destination_follows_the_torrent_layout() {
        let d = Path::new("/sdcard/Download/Maglev");
        assert_eq!(
            destination_folder(d, "Show S01", 3),
            PathBuf::from("/sdcard/Download/Maglev/Show S01")
        );
        assert_eq!(destination_folder(d, "movie.mkv", 1), d.to_path_buf());
        // a name that cannot be a folder falls back to the chosen folder itself
        assert_eq!(destination_folder(d, "../evil", 3), d.to_path_buf());
    }

    #[test]
    fn destination_checks() {
        let old = Path::new("/a/Show");
        // same folder
        assert_eq!(
            check_destination(Path::new("/a"), old, Path::new("/a/Show"), true)
                .unwrap_err()
                .code,
            ErrorCode::Unsupported
        );
        // into itself (multi-file only)
        assert_eq!(
            check_destination(Path::new("/a/Show/inner"), old, Path::new("/a/Show/inner/Show"), true)
                .unwrap_err()
                .code,
            ErrorCode::Unsupported
        );
        // a single file may move into a sub folder of its current folder
        assert!(check_destination(
            Path::new("/a/Show/inner"),
            Path::new("/a/Show"),
            Path::new("/a/Show/inner"),
            false
        )
        .is_ok());
        // relative path
        assert_eq!(
            check_destination(Path::new("rel"), old, Path::new("rel/Show"), true)
                .unwrap_err()
                .code,
            ErrorCode::InvalidSource
        );
        // a normal move, trailing slash on the old folder does not matter
        assert!(check_destination(Path::new("/b"), Path::new("/a/Show/"), Path::new("/b/Show"), true).is_ok());
    }

    #[test]
    fn plan_moves_maps_paths_and_drops_unsafe_ones() {
        let rels = vec![
            PathBuf::from("a.mkv"),
            PathBuf::from("sub/b.srt"),
            PathBuf::from("../escape"),
            PathBuf::from("/abs"),
            PathBuf::new(),
        ];
        let plan = plan_moves(Path::new("/old"), Path::new("/new/T"), &rels);
        assert_eq!(plan.len(), 2);
        assert_eq!(plan[0].from, PathBuf::from("/old/a.mkv"));
        assert_eq!(plan[0].to, PathBuf::from("/new/T/a.mkv"));
        assert_eq!(plan[1].from, PathBuf::from("/old/sub/b.srt"));
        assert_eq!(plan[1].to, PathBuf::from("/new/T/sub/b.srt"));
    }

    #[test]
    fn progress_math() {
        assert_eq!(progress_fraction(0, 0), 0.0);
        assert_eq!(progress_fraction(50, 200), 0.25);
        assert_eq!(progress_fraction(300, 200), 1.0);
        let p = MoveProgress::new(1000);
        assert_eq!(p.fraction(), 0.0);
        p.add(250);
        assert_eq!(p.fraction(), 0.25);
        p.reset_done();
        assert_eq!(p.fraction(), 0.0);
    }

    #[test]
    fn error_codes_for_io_errors() {
        let full = std::io::Error::from_raw_os_error(28);
        assert_eq!(move_error(&full).0, ErrorCode::DiskFull);
        let denied = std::io::Error::from_raw_os_error(13);
        assert_eq!(move_error(&denied).0, ErrorCode::Permission);
        let kind = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert_eq!(move_error(&kind).0, ErrorCode::Permission);
        let other = std::io::Error::other("boom");
        assert_eq!(move_error(&other).0, ErrorCode::Internal);
    }

    #[test]
    fn chunked_copy_matches_the_source_across_chunk_boundaries() {
        let dir = temp_dir("copy");
        let src = dir.join("src.bin");
        // a bit more than two chunks, with a recognisable pattern
        let data: Vec<u8> = (0..(COPY_CHUNK * 2 + 123)).map(|i| (i % 251) as u8).collect();
        write(&src, &data);
        let dst = dir.join("out/dst.bin");
        std::fs::create_dir_all(dst.parent().unwrap()).unwrap();
        let p = MoveProgress::new(data.len() as u64);
        copy_file_chunked(&src, &dst, &p).unwrap();
        assert_eq!(std::fs::read(&dst).unwrap(), data);
        assert_eq!(p.fraction(), 1.0);
        assert!(src.exists());
        // a copy that cannot start leaves no partial target
        let missing = dir.join("none.bin");
        let bad = dir.join("out/bad.bin");
        assert!(copy_file_chunked(&missing, &bad, &p).is_err());
        assert!(!bad.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn move_uses_rename_when_it_works() {
        let dir = temp_dir("rename");
        let from = dir.join("a/f.bin");
        write(&from, b"hello");
        let to = dir.join("b/c/f.bin");
        let p = MoveProgress::new(5);
        move_file(&from, &to, &p).unwrap();
        assert!(!from.exists());
        assert_eq!(std::fs::read(&to).unwrap(), b"hello");
        assert_eq!(p.fraction(), 1.0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn move_falls_back_to_copy_when_rename_is_refused() {
        let dir = temp_dir("exdev");
        let from = dir.join("f.bin");
        let data = vec![7u8; COPY_CHUNK + 10];
        write(&from, &data);
        let to = dir.join("other/f.bin");
        let p = MoveProgress::new(data.len() as u64);
        // 18 is EXDEV
        move_file_with(&from, &to, &p, |_, _| Err(std::io::Error::from_raw_os_error(18))).unwrap();
        assert!(!from.exists(), "the source is removed after the copy");
        assert_eq!(std::fs::read(&to).unwrap(), data);
        assert_eq!(p.fraction(), 1.0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn execute_skips_missing_files_and_rollback_restores_the_rest() {
        let dir = temp_dir("exec");
        let old = dir.join("old/T");
        let new = dir.join("new/T");
        write(&old.join("a.bin"), b"aaaa");
        write(&old.join("sub/b.bin"), b"bb");
        let rels = vec![
            PathBuf::from("a.bin"),
            PathBuf::from("sub/b.bin"),
            PathBuf::from("never-downloaded.bin"),
        ];
        let plan = plan_moves(&old, &new, &rels);
        let p = MoveProgress::new(6);
        let done = execute_moves(&plan, &p, false).unwrap();
        assert_eq!(done.len(), 2);
        assert!(new.join("sub/b.bin").exists() && !old.join("a.bin").exists());
        assert_eq!(p.fraction(), 1.0);

        assert!(rollback(&done).is_empty());
        assert_eq!(std::fs::read(old.join("a.bin")).unwrap(), b"aaaa");
        assert_eq!(std::fs::read(old.join("sub/b.bin")).unwrap(), b"bb");
        assert!(!new.join("a.bin").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn execute_reports_what_was_done_before_a_failure() {
        let dir = temp_dir("fail");
        let old = dir.join("old");
        let new = dir.join("new");
        write(&old.join("a.bin"), b"aa");
        write(&old.join("b.bin"), b"bb");
        // the second target's parent is a regular file, so creating it fails
        write(&new.join("blocked"), b"x");
        let plan = vec![
            FileMove {
                rel: "a.bin".into(),
                from: old.join("a.bin"),
                to: new.join("a.bin"),
            },
            FileMove {
                rel: "b.bin".into(),
                from: old.join("b.bin"),
                to: new.join("blocked/b.bin"),
            },
        ];
        let p = MoveProgress::new(4);
        let fail = execute_moves(&plan, &p, false).unwrap_err();
        assert_eq!(fail.done.len(), 1);
        assert!(old.join("b.bin").exists(), "the failing file stays where it was");
        assert!(rollback(&fail.done).is_empty());
        assert!(old.join("a.bin").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn plan(dir: &Path, names: &[&str]) -> Vec<FileMove> {
        let rels: Vec<PathBuf> = names.iter().map(PathBuf::from).collect();
        plan_moves(&dir.join("old"), &dir.join("new"), &rels)
    }

    fn other_volume(_: &Path, _: &Path) -> std::io::Result<()> {
        Err(Error::from_raw_os_error(18))
    }

    #[test]
    fn a_file_that_turned_up_is_never_replaced_or_deleted() {
        let dir = temp_dir("taken");
        let (from, to) = (dir.join("f.bin"), dir.join("new/f.bin"));
        write(&from, b"ours");
        write(&to, b"theirs");
        let p = MoveProgress::default();
        for e in [
            move_file(&from, &to, &p).unwrap_err(),
            move_file_with(&from, &to, &p, other_volume).unwrap_err(),
            copy_file_chunked(&from, &to, &p).unwrap_err(),
        ] {
            assert_eq!(e.kind(), ErrorKind::AlreadyExists);
            assert_eq!(move_error(&e).1, NAMES_TAKEN);
        }
        // A copy that can't even read its source has made nothing, so it has nothing to delete.
        assert!(copy_file_chunked(&dir.join("gone.bin"), &to, &p).is_err());
        assert_eq!(std::fs::read(&to).unwrap(), b"theirs");
        assert_eq!(std::fs::read(&from).unwrap(), b"ours");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Shared storage knows neither links nor rename flags on most phones.
    #[test]
    fn a_file_that_turned_up_stays_on_storage_without_rename_flags() {
        let dir = temp_dir("taken-fuse");
        let _limits = crate::moves::refusing::storage(&dir, 22, 1);
        let (from, to) = (dir.join("f.bin"), dir.join("new/f.bin"));
        write(&from, b"ours");
        write(&to, b"theirs");
        let p = MoveProgress::default();
        assert_eq!(move_file(&from, &to, &p).unwrap_err().kind(), ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&to).unwrap(), b"theirs");
        std::fs::remove_file(&to).unwrap();
        move_file(&from, &to, &p).unwrap();
        assert!(!from.exists() && std::fs::read(&to).unwrap() == b"ours");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_move_leaves_what_turned_up_in_both_folders() {
        let dir = temp_dir("both");
        for name in ["a", "b", "c"] {
            write(&dir.join("old").join(name), name.as_bytes());
        }
        write(&dir.join("new/c"), b"theirs");
        let moves = plan(&dir, &["a", "b", "c"]);
        let fail = execute_moves(&moves, &MoveProgress::default(), false).unwrap_err();
        assert_eq!((fail.error.kind(), fail.done.len()), (ErrorKind::AlreadyExists, 2));
        // One comes to an old name, and one takes the place of a moved file.
        write(&dir.join("old/a"), b"theirs");
        write(&dir.join("another"), b"theirs");
        std::fs::rename(dir.join("another"), dir.join("new/b")).unwrap();
        let stuck: Vec<PathBuf> = rollback(&fail.done).into_iter().map(|m| m.rel).collect();
        assert_eq!(stuck, [PathBuf::from("b"), PathBuf::from("a")]);
        for theirs in ["old/a", "new/b", "new/c"] {
            assert_eq!(std::fs::read(dir.join(theirs)).unwrap(), b"theirs", "{theirs}");
        }
        assert_eq!(std::fs::read(dir.join("new/a")).unwrap(), b"a", "whole at the new place");
        assert_eq!(std::fs::read(dir.join("old/c")).unwrap(), b"c");
        assert!(!dir.join("old/b").exists(), "nothing of theirs was moved");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn copies_go_only_while_the_files_they_were_made_from_are_there() {
        let dir = temp_dir("copies");
        for name in ["a", "b", "c", "d"] {
            write(&dir.join("old").join(name), name.as_bytes());
        }
        let moves = plan(&dir, &["a", "b", "c", "d", "never-downloaded"]);
        let done = execute_moves(&moves, &MoveProgress::default(), true).unwrap();
        assert_eq!(done.len(), 4);
        std::fs::remove_file(dir.join("old/b")).unwrap();
        std::fs::write(dir.join("old/c"), b"changed").unwrap();
        std::fs::write(dir.join("new/d"), b"theirs").unwrap();
        assert!(rollback(&done).is_empty(), "no file has to go back");
        assert!(!dir.join("new/a").exists() && dir.join("old/a").exists());
        assert_eq!(std::fs::read(dir.join("new/b")).unwrap(), b"b", "the last whole copy");
        assert_eq!(std::fs::read(dir.join("new/c")).unwrap(), b"c", "the last whole copy");
        assert_eq!(std::fs::read(dir.join("new/d")).unwrap(), b"theirs");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_file_that_turned_up_for_a_missing_one_is_seen() {
        let dir = temp_dir("turned-up");
        write(&dir.join("old/a"), b"a");
        let moves = plan(&dir, &["a", "missing"]);
        let done = execute_moves(&moves, &MoveProgress::default(), false).unwrap();
        assert!(!turned_up(&moves, &done));
        write(&dir.join("new/missing"), b"theirs");
        assert!(turned_up(&moves, &done));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn empty_source_folders_are_removed_but_folders_with_other_files_stay() {
        let dir = temp_dir("clean");
        let base = dir.join("T");
        std::fs::create_dir_all(base.join("a/b")).unwrap();
        std::fs::create_dir_all(base.join("keep")).unwrap();
        write(&base.join("keep/other.txt"), b"x");
        let rels = vec![PathBuf::from("a/b/f.bin"), PathBuf::from("keep/f.bin"), PathBuf::from("g.bin")];
        let dirs = dirs_deepest_first(&base, &rels);
        assert_eq!(dirs, vec![base.join("a/b"), base.join("a"), base.join("keep")]);
        remove_empty_dirs(&base, &rels, true);
        assert!(!base.join("a").exists());
        assert!(base.join("keep/other.txt").exists());
        assert!(base.exists(), "the base is not empty, so it stays");

        std::fs::remove_file(base.join("keep/other.txt")).unwrap();
        remove_empty_dirs(&base, &rels, true);
        assert!(!base.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn probe_creates_the_folder_and_leaves_nothing_behind() {
        let dir = temp_dir("probe");
        let target = dir.join("x/y");
        probe_writable(&target).unwrap();
        assert!(target.is_dir());
        assert_eq!(std::fs::read_dir(&target).unwrap().count(), 0);
        // a path under a regular file cannot be created
        write(&dir.join("file"), b"x");
        assert!(probe_writable(&dir.join("file/sub")).is_err());
        let (fallback_dir, into, fallback) = resolve_type_subfolder(&dir, "file").unwrap();
        assert_eq!(fallback_dir, dir);
        assert_eq!(into.as_deref(), Some("file"));
        assert!(fallback);
        let (ok_dir, ok_into, ok_fb) = resolve_type_subfolder(&dir, "Videos").unwrap();
        assert_eq!(ok_dir, dir.join("Videos"));
        assert_eq!(ok_into.as_deref(), Some("Videos"));
        assert!(!ok_fb);
        assert!(ok_dir.is_dir());

        // Concurrent probes of the same folder must never collide or false-fail.
        let handles: Vec<_> = (0..12)
            .map(|_| {
                let d = ok_dir.clone();
                std::thread::spawn(move || {
                    for _ in 0..8 {
                        probe_writable(&d).unwrap();
                    }
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        assert_eq!(std::fs::read_dir(&ok_dir).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
