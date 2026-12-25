//! Taking over another app's files in a torrent's folder.
//!
//! On Android 11 and later a file another app wrote (or an earlier install of Maglev) can be seen by path but not
//! opened, so librqbit can't read it. Once the user has allowed the folder, Kotlin opens each such file read-only
//! through the document provider and hands the descriptor here. The bytes are copied into a temporary file Maglev
//! owns (`.<name>.maglev-take`) while the torrent's pieces are hashed, reading across file ends in torrent order so a
//! piece shared by two files is checked whole. A file most of whose checked pieces match (pieces of only zeros don't
//! count) is swapped in: the original is
//! looked at again (size, date, first and last MiB), deleted through the provider, and the copy renamed to the real
//! name without replacing anything. A file with nothing checkable stays as it is and is asked about.
//!
//! Every step is written to a small journal first, so Android closing Maglev at any point leaves either the original
//! file or a complete copy of it, and `recover` puts things straight on the next start.

use std::collections::BTreeMap;
use std::fs::File;
use std::io;
use std::os::unix::fs::{FileExt, MetadataExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use sha1w::ISha1;
use tracing::warn;

/// The suffix of a take-over copy. The leading dot keeps it out of galleries while it is incomplete.
pub const TEMP_SUFFIX: &str = ".maglev-take";
/// How much of each end of the file is read again before the original is deleted: a file rewritten in place within
/// the same second keeps its size and date, and these bytes catch that.
const ENDS_LEN: u64 = 1024 * 1024;
/// Free space kept on top of the file being copied, so the copy never fills the phone to the last byte.
pub const SPACE_MARGIN: u64 = 64 * 1024 * 1024;

/// What Kotlin does through the document provider for a take-over. Paths are absolute.
pub trait ProviderIo {
    /// Opens the file read-only through the folder grant. None when it can't.
    fn open(&mut self, path: &str) -> Option<File>;
    /// Deletes the file through the folder grant. True when it is gone.
    fn delete(&mut self, path: &str) -> bool;
}

/// The temporary copy of `real` for the run tagged `tag` (from its download or torrent id, so two runs never share
/// one): a hidden file next to it.
pub fn temp_path(real: &Path, tag: &str) -> PathBuf {
    let name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tag = if tag.is_empty() { String::new() } else { format!(".{tag}") };
    real.with_file_name(format!(".{name}{tag}{TEMP_SUFFIX}"))
}

/// A short tag for temporary names from a download or torrent id: its last 10 letters and digits, enough to tell
/// runs apart without making a long file name longer.
pub fn run_tag(id: &str) -> String {
    let chars: Vec<char> = id.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    chars[chars.len().saturating_sub(10)..].iter().collect()
}

/// Ids and real paths a take-over is working on, across every run in this process.
static BUSY: std::sync::Mutex<std::collections::BTreeSet<String>> = std::sync::Mutex::new(std::collections::BTreeSet::new());

/// Holds keys in `BUSY` until dropped.
#[derive(Debug)]
pub struct Claim(Vec<String>);

/// The claim key of a file: one name for one file, however the caller spelled its folder. The deepest folder on the
/// way that exists is resolved (symlinks, `.`, `..`), Android's other names for shared storage (`/sdcard`,
/// `/data/media/0`) become `/storage/emulated/0`, and trailing slashes go. Without this a take-over given
/// `/sdcard/Download/a` and an add given `/storage/emulated/0/Download/a` would each claim the same file.
pub fn claim_key(path: &Path) -> String {
    // The file itself is never resolved: a symlink at its name is a file of its own to librqbit's rename.
    let (mut base, mut rest) = match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => (parent.to_path_buf(), vec![name.to_os_string()]),
        _ => (path.to_path_buf(), Vec::new()),
    };
    let resolved = loop {
        if let Ok(real) = base.canonicalize() {
            break Some(real);
        }
        match (base.file_name().map(|n| n.to_os_string()), base.parent()) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                base = parent.to_path_buf();
            }
            _ => break None,
        }
    };
    let full = match resolved {
        Some(mut real) => {
            real.extend(rest.iter().rev());
            real
        }
        None => path.to_path_buf(),
    };
    let mut key = full.to_string_lossy().into_owned();
    for alias in ["/sdcard", "/data/media/0"] {
        if key == alias || key.starts_with(&format!("{alias}/")) {
            key = format!("/storage/emulated/0{}", &key[alias.len()..]);
            break;
        }
    }
    while key.len() > 1 && key.ends_with('/') {
        key.pop();
    }
    key
}

/// Claims every key, or none when one is already claimed: two runs on one file would each delete what the other
/// still needs.
pub fn claim(keys: Vec<String>) -> Option<Claim> {
    // Android's shared storage has one file for two names that differ only in case.
    let keys: Vec<String> = keys.into_iter().map(|k| k.to_lowercase()).collect();
    let mut busy = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    if keys.iter().any(|k| busy.contains(k)) {
        return None;
    }
    busy.extend(keys.iter().cloned());
    Some(Claim(keys))
}

impl Drop for Claim {
    fn drop(&mut self) {
        let mut busy = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        for k in &self.0 {
            busy.remove(k);
        }
    }
}

/// One file of the torrent, in torrent order.
#[derive(Debug, Clone)]
pub struct LayoutFile {
    pub offset: u64,
    pub len: u64,
    pub padding: bool,
    pub rel: String,
}

/// The torrent's pieces and files, as the take-over needs them. Whoever builds a path from `rel` asks for the names on the
/// disk first (`on_disk`, `planned`): a card can't hold every name of a torrent.
#[derive(Debug, Clone)]
pub struct Layout {
    pub piece_len: u64,
    pub hashes: Vec<[u8; 20]>,
    pub files: Vec<LayoutFile>,
}

impl Layout {
    pub fn from_torrent(bytes: &[u8]) -> Option<Layout> {
        let t = librqbit::torrent_from_bytes(bytes).ok()?;
        let info = t.info.data.validate().ok()?;
        let piece_len = u64::from(info.info().piece_length);
        let raw: &[u8] = info.info().pieces.as_ref();
        if piece_len == 0 || raw.len() % 20 != 0 {
            return None;
        }
        let hashes = raw.chunks(20).map(|c| c.try_into().unwrap_or([0; 20])).collect();
        let mut offset = 0;
        let files = info
            .iter_file_details()
            .map(|d| {
                let f = LayoutFile { offset, len: d.len, padding: d.attrs().padding, rel: d.filename.to_string() };
                offset += d.len;
                f
            })
            .collect();
        Some(Layout { piece_len, hashes, files })
    }

    /// With the names the files have in `folder`, the folder in the torrent's saved row. None also when the saved names can't
    /// be read: the torrent's own could be those of somebody else's files.
    pub fn on_disk(bytes: &[u8], session_dir: &Path, id: &str, folder: &Path) -> Option<Layout> {
        let names = crate::disk_names::saved(session_dir, id, folder).ok()?;
        Some(Self::from_torrent(bytes)?.named(&names))
    }

    /// With the names the files get when the torrent is added in `folder`.
    pub fn planned(bytes: &[u8], folder: &Path) -> Option<Layout> {
        let layout = Self::from_torrent(bytes)?;
        let names = crate::disk_names::plan(layout.real_names(), folder);
        Some(layout.named(&names))
    }

    pub fn named(mut self, names: &crate::disk_names::Names) -> Layout {
        for (i, name) in names {
            if let Some(f) = self.files.get_mut(*i) {
                f.rel = name.to_string_lossy().into_owned();
            }
        }
        self
    }

    /// Index and path of every file but the padding.
    pub fn real_names(&self) -> impl Iterator<Item = (usize, &str)> {
        self.files.iter().enumerate().filter(|(_, f)| !f.padding).map(|(i, f)| (i, f.rel.as_str()))
    }

    fn total(&self) -> u64 {
        self.files.last().map(|f| f.offset + f.len).unwrap_or(0)
    }

    /// Byte range of piece `p` in the torrent.
    fn piece_range(&self, p: usize) -> (u64, u64) {
        let start = p as u64 * self.piece_len;
        (start, (start + self.piece_len).min(self.total()))
    }

    /// The pieces that hold some byte of file `i`.
    fn pieces_of(&self, i: usize) -> std::ops::Range<usize> {
        let f = &self.files[i];
        if f.len == 0 {
            return 0..0;
        }
        (f.offset / self.piece_len) as usize..((f.offset + f.len - 1) / self.piece_len) as usize + 1
    }
}

/// Where the bytes of one torrent file can be read during a take-over.
pub enum Source {
    /// Another app's file, through the descriptor the provider gave.
    Fd(File),
    /// Maglev's own file, by path.
    Own(PathBuf),
    /// A padding file: zeros by definition.
    Zeros,
    /// Not there, longer than the torrent's file, or not to be read: the pieces it touches can't be checked yet.
    Missing,
}

/// Reads torrent bytes from `start` into `buf` from the files' sources. False when any byte can't be read.
fn read_span(layout: &Layout, sources: &[Source], start: u64, buf: &mut [u8]) -> bool {
    let end = start + buf.len() as u64;
    for (i, f) in layout.files.iter().enumerate() {
        let (fs, fe) = (f.offset, f.offset + f.len);
        if fe <= start || fs >= end || f.len == 0 {
            continue;
        }
        let (a, b) = (start.max(fs), end.min(fe));
        let out = &mut buf[(a - start) as usize..(b - start) as usize];
        let ok = match sources.get(i) {
            Some(Source::Fd(file)) => file.read_exact_at(out, a - fs).is_ok(),
            Some(Source::Own(p)) => File::open(p).and_then(|file| file.read_exact_at(out, a - fs)).is_ok(),
            Some(Source::Zeros) => {
                out.fill(0);
                true
            }
            _ => false,
        };
        if !ok {
            return false;
        }
    }
    true
}

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h = sha1w::Sha1::new();
    h.update(data);
    h.finish()
}

/// Checks piece `p` against its hash, reading every file it touches. None when a byte of it can't be read.
pub fn piece_ok(layout: &Layout, sources: &[Source], p: usize, buf: &mut Vec<u8>) -> Option<bool> {
    let (s, e) = layout.piece_range(p);
    buf.resize((e - s) as usize, 0);
    read_span(layout, sources, s, buf).then(|| layout.hashes.get(p) == Some(&sha1(buf)))
}

/// What copying one file found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct CopyResult {
    /// Pieces touching the file that hashed right. Pieces of only zeros are counted in neither field.
    pub good: u32,
    /// Pieces touching the file that could be checked at all.
    pub checked: u32,
}

impl CopyResult {
    /// The file is the torrent's: most of its checked pieces match. One matching piece among many wrong ones is a
    /// different file that happens to share a piece (a common intro, a run of the same bytes), not this one.
    pub fn is_match(&self) -> bool {
        self.good > 0 && self.good * 2 > self.checked
    }
}

/// Copies file `index` (its source must be `Source::Fd`) into `temp`, hashing the pieces it holds. `progress` gets the
/// torrent offset reached. Returns None when `cancel` was set; the temp is then incomplete and the caller deletes it.
pub fn copy_and_hash(
    layout: &Layout,
    sources: &[Source],
    index: usize,
    temp: &Path,
    cancel: &AtomicBool,
    progress: &dyn Fn(u64),
) -> io::Result<Option<CopyResult>> {
    let Some(Source::Fd(src)) = sources.get(index) else {
        return Err(io::Error::other("no descriptor for this file"));
    };
    let f = &layout.files[index];
    let size = src.metadata()?.len().min(f.len);
    // Never opened over a file already there: a copy at this name may be the only one of a file whose original is
    // deleted, and truncating it would lose that file.
    let out = std::fs::OpenOptions::new().write(true).create_new(true).open(temp)?;
    let mut result = CopyResult::default();
    let mut buf = Vec::new();
    let mut piece = Vec::new();
    for p in layout.pieces_of(index) {
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let (ps, pe) = layout.piece_range(p);
        // The part of this piece that is in this file and on disk.
        let (a, b) = (ps.max(f.offset), pe.min(f.offset + size));
        if a >= b {
            break;
        }
        buf.resize((b - a) as usize, 0);
        src.read_exact_at(&mut buf, a - f.offset)?;
        out.write_all_at(&buf, a - f.offset)?;
        // A piece that lies wholly in what was just read is hashed from it. One that reaches into another file, or
        // past what is on disk, is read whole from every file it touches.
        let (verdict, blank) = if a == ps && b == pe {
            (Some(layout.hashes.get(p) == Some(&sha1(&buf))), buf.iter().all(|x| *x == 0))
        } else {
            let v = piece_ok(layout, sources, p, &mut piece);
            (v, piece.iter().all(|x| *x == 0))
        };
        // A piece of only zeros says nothing: a file another app made and never filled holds exactly that, and it
        // matches any torrent whose piece is zeros too.
        if let (Some(ok), false) = (verdict, blank) {
            result.checked += 1;
            result.good += u32::from(ok);
        }
        progress(b);
    }
    out.sync_all()?;
    Ok(Some(result))
}

/// The size and modified time of a file, as saved when its copy starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Stamp {
    pub size: u64,
    pub mtime_s: i64,
    pub mtime_ns: i64,
}

impl Stamp {
    pub fn of(file: &File) -> io::Result<Stamp> {
        let m = file.metadata()?;
        Ok(Stamp { size: m.len(), mtime_s: m.mtime(), mtime_ns: m.mtime_nsec() })
    }
}

/// True when `fresh` (the original, opened again) still is the file that was copied into `temp`: same size and date
/// as when the copy started, and the same first and last MiB.
pub fn unchanged(stamp: &Stamp, fresh: &File, temp: &Path) -> bool {
    let Ok(now) = Stamp::of(fresh) else { return false };
    let Ok(copy) = File::open(temp) else { return false };
    if now != *stamp || copy.metadata().map(|m| m.len()).ok() != Some(stamp.size) {
        return false;
    }
    let n = stamp.size.min(ENDS_LEN);
    let same = |at: u64| {
        let (mut x, mut y) = (vec![0u8; n as usize], vec![0u8; n as usize]);
        fresh.read_exact_at(&mut x, at).is_ok() && copy.read_exact_at(&mut y, at).is_ok() && x == y
    };
    same(0) && same(stamp.size - n)
}

/// Renames `from` to `to` only while nothing is at `to`: the other app may have made the file again, and a plain
/// rename would replace it. Fails with `AlreadyExists` then.
pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    crate::moves::rename_no_replace(from, to)
}

/// Puts a complete copy whose original is deleted beside a file that came back at the real name: renamed to the first
/// free name like `A (1).mkv`, never over anything. Returns the new path.
pub fn put_aside(temp: &Path, real: &Path) -> io::Result<PathBuf> {
    let dir = real.parent().ok_or_else(|| io::Error::other("no folder"))?;
    let name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    // Another app may take the free name between the look and the rename; the rename never replaces, so look again.
    for _ in 0..5 {
        let free = crate::http_dl::content_disposition::unique_name(&name, |n| dir.join(n).symlink_metadata().is_ok());
        let to = dir.join(free);
        match rename_no_replace(temp, &to) {
            Ok(()) => return Ok(to),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::from(io::ErrorKind::AlreadyExists))
}

/// Why a take-over stopped without finishing. Shown as the "Can't use these files" sheet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TakeoverFailed {
    /// `space`, `access` or `removed`.
    pub reason: String,
    /// For `space`: how many more bytes the copy needs.
    #[serde(default)]
    pub more_bytes: u64,
}

impl TakeoverFailed {
    pub fn new(reason: &str, more_bytes: u64) -> Self {
        TakeoverFailed { reason: reason.to_string(), more_bytes }
    }
}

/// One file's place in the swap.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    /// The copy is being written; it may be cut short.
    Copying,
    /// The copy is complete and holds at least one matching piece; the original is still there.
    Copied,
    /// The original is about to be deleted through the provider.
    Deleting,
    /// The original is deleted; the copy must be renamed to the real name.
    Gone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    /// The real file, absolute.
    pub path: String,
    pub step: Step,
    pub stamp: Stamp,
}

/// The saved swap record of one torrent: `<sessionDir>/takeover/<id>.json`, keyed by file index.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Journal {
    pub files: BTreeMap<u32, Entry>,
}

pub fn journal_dir(session_dir: &Path) -> PathBuf {
    session_dir.join("takeover")
}

pub fn journal_path(session_dir: &Path, id: &str) -> PathBuf {
    journal_dir(session_dir).join(format!("{id}.json"))
}

impl Journal {
    pub fn load(path: &Path) -> Journal {
        std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    /// Written before the step it records is taken. An empty journal is removed.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        if self.files.is_empty() {
            return match std::fs::remove_file(path) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            };
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let bytes = serde_json::to_vec(self).map_err(io::Error::other)?;
        crate::meta::write_atomic(path, &bytes)
    }
}

/// Nothing is at the path. A look that failed for any other reason says nothing about the file.
fn missing(path: &Path) -> bool {
    path.symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
}

/// The complete copy is there and only an empty file has the real name: a stop between reserving that name and the rename.
/// The other app's file was never empty when it was copied, so the copy is the only one.
fn stopped_on_reserved_name(e: &Entry, real: &Path, temp: &Path) -> bool {
    e.stamp.size > 0
        && temp.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() == e.stamp.size)
        && crate::moves::is_reserved(real)
}

/// Whether the file at the real name can still be the one that was copied, by its size and date. A record without them
/// says nothing against it.
fn may_be_original(stamp: &Stamp, real: &Path) -> bool {
    stamp.size == 0 || real.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() == stamp.size && m.mtime() == stamp.mtime_s)
}

/// Deletes a copy whose original is still there. False, with the copy kept, when the file at the real name is shorter
/// than what was copied: the copy then holds bytes that are nowhere else. False too when storage refuses the delete, so
/// the record keeps a copy no file manager shows.
pub fn drop_copy(e: &Entry, real: &Path, temp: &Path) -> bool {
    if !real.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() >= e.stamp.size) {
        return false;
    }
    std::fs::remove_file(temp).is_ok() || missing(temp)
}

/// Puts one journal straight after Android closed Maglev, and before every run. A copy cut short is deleted (the
/// original is untouched). A complete copy whose original is gone is renamed into place, or, when a file came back at
/// the name, beside it under a free name: a later copy must never be written over the only one. An empty file at the name
/// is one Maglev reserved it with, and the copy takes its place. A copy whose delete may not have happened goes back to
/// `Copied` while the original's size and date are there, so the next run looks at it again before deleting it. An entry
/// with no copy left has nothing to put anywhere and goes; no file is touched for it.
/// Returns the names copies were put aside under, for the user.
pub fn recover_journal(j: &mut Journal, tag: &str) -> Vec<String> {
    let mut keep = BTreeMap::new();
    let mut aside = Vec::new();
    for (i, mut e) in std::mem::take(&mut j.files) {
        let real = PathBuf::from(&e.path);
        let temp = temp_path(&real, tag);
        if !real.parent().is_some_and(|p| p.is_dir()) {
            // The folder, or the card it is on, can't be seen: a missing file says nothing about the copy, so the
            // entry waits as it is until the storage is back.
            keep.insert(i, e);
            continue;
        }
        if e.step != Step::Copying && missing(&temp) {
            // The card can go between the look at the folder and the look for the copy.
            if !real.parent().is_some_and(|p| p.is_dir()) {
                keep.insert(i, e);
                continue;
            }
            // Closed after the copy was renamed (into place, or beside a file that came back) or dropped, and before that
            // was saved. A file of another size at the name is one that came back; the next run looks at it as at any other.
            if real.symlink_metadata().is_ok_and(|m| m.len() != e.stamp.size) {
                warn!("a file at a name being taken over isn't the one that was copied; its record goes");
            } else if missing(&real) {
                warn!("neither the copy nor the original of a file being taken over is left; its record goes");
            }
            continue;
        }
        match e.step {
            Step::Copying => {
                let _ = std::fs::remove_file(&temp);
                continue;
            }
            _ if stopped_on_reserved_name(&e, &real, &temp) => {
                if crate::moves::rename_over_reserved(&temp, &real).is_ok() {
                    continue;
                }
                // Not moved yet: the step stays, never `Copied`, which would say the original is there.
            }
            Step::Copied => {}
            Step::Deleting | Step::Gone => {
                if missing(&real) {
                    // The original is gone: the copy is the only one, and it goes into place first.
                    if rename_no_replace(&temp, &real).is_ok() {
                        continue;
                    }
                } else if e.step == Step::Deleting && may_be_original(&e.stamp, &real) {
                    e.step = Step::Copied;
                } else if let Ok(to) = put_aside(&temp, &real) {
                    // Another file is at the name: the copy may be the only one of the file that was deleted.
                    aside.push(to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
                    continue;
                }
                // Not moved yet (storage busy, no free name): the copy keeps its temporary name and stays listed.
            }
        }
        keep.insert(i, e);
    }
    j.files = keep;
    aside
}

/// A torrent is removed: its take-over record goes, and nothing of it is left behind. A copy whose original is deleted
/// is put in place (or beside a file at the name) first, since it is the only one; so is one whose original has lost bytes
/// since. A copy whose original is still there whole is deleted. A copy that can't be renamed now, and entries on storage
/// that can't be seen, stay listed: the next start tries again (`forget_removed`), and so does the same torrent added again,
/// before anything is copied.
pub fn forget(session_dir: &Path, id: &str) {
    let path = journal_path(session_dir, id);
    let tag = run_tag(id);
    let mut j = Journal::load(&path);
    recover_journal(&mut j, &tag);
    j.files.retain(|_, e| {
        let real = PathBuf::from(&e.path);
        let seen = real.parent().is_some_and(|p| p.is_dir());
        let temp = temp_path(&real, &tag);
        if !seen || e.step != Step::Copied {
            return true;
        }
        // The other app deleted its file after it was copied: the copy is the only one and gets the real name.
        let settled = drop_copy(e, &real, &temp)
            || (missing(&real) && rename_no_replace(&temp, &real).is_ok())
            || put_aside(&temp, &real).is_ok();
        if !settled {
            // Under its temporary name no file manager shows it. As `Gone` the next start puts it at a name of its own.
            e.step = Step::Gone;
            warn!("a removed torrent's file couldn't get its name back; the next start tries again");
        }
        !settled
    });
    let _ = j.save(&path);
}

/// Records of torrents that aren't in the list any more: Android closed Maglev between the removal and `forget`, or the
/// storage couldn't be seen then. Nothing else would ever look at them.
pub fn forget_removed(session_dir: &Path, listed: impl Fn(&str) -> bool) {
    for id in journal_ids(session_dir) {
        if !listed(&id) {
            forget(session_dir, &id);
        }
    }
}

/// Ids with a saved take-over record, empty ones aside.
pub fn journal_ids(session_dir: &Path) -> Vec<String> {
    let Ok(rd) = std::fs::read_dir(journal_dir(session_dir)) else { return Vec::new() };
    let mut ids: Vec<String> = rd
        .flatten()
        .filter_map(|e| e.path().file_name()?.to_str()?.strip_suffix(".json").map(str::to_string))
        .filter(|id| !Journal::load(&journal_path(session_dir, id)).files.is_empty())
        .collect();
    ids.sort();
    ids
}

/// What start-up found in the saved journals.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Recovered {
    /// Ids whose take-over still has entries waiting.
    pub waiting: Vec<String>,
    /// `(id, name)` of each copy put aside beside a file that came back at its name.
    pub aside: Vec<(String, String)>,
}

/// Runs `recover_journal` on every saved journal, before the session starts and before anything sweeps temporary
/// files.
pub fn recover(session_dir: &Path) -> Recovered {
    let mut out = Recovered::default();
    let Ok(rd) = std::fs::read_dir(journal_dir(session_dir)) else { return out };
    for ent in rd.flatten() {
        let p = ent.path();
        let Some(id) = p.file_name().and_then(|n| n.to_str()).and_then(|n| n.strip_suffix(".json")) else { continue };
        let mut j = Journal::load(&p);
        for name in recover_journal(&mut j, &run_tag(id)) {
            out.aside.push((id.to_string(), name));
        }
        let _ = j.save(&p);
        if !j.files.is_empty() {
            out.waiting.push(id.to_string());
        }
    }
    out.waiting.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    // One file, one key: a symlinked folder, a folder not made yet, trailing slashes and Android's other names for
    // shared storage all come out as the same name.
    #[test]
    fn claim_keys_name_one_file_one_way() {
        let d = tmp("claim-key");
        let real = d.join("real");
        std::fs::create_dir_all(&real).unwrap();
        std::os::unix::fs::symlink(&real, d.join("link")).unwrap();
        let key = claim_key(&real.join("a.bin"));
        assert_eq!(claim_key(&d.join("link").join("a.bin")), key);
        assert_eq!(claim_key(&d.join("link").join(".").join("a.bin")), key);
        assert_eq!(claim_key(&d.join("link/new/a.bin")), claim_key(&real.join("new/a.bin")));
        assert_eq!(claim_key(Path::new("/sdcard/Download/x/a.bin")), "/storage/emulated/0/Download/x/a.bin");
        assert_eq!(claim_key(Path::new("/data/media/0/Download/x/")), "/storage/emulated/0/Download/x");
        assert_eq!(claim_key(Path::new("/sdcardx/a.bin")), "/sdcardx/a.bin");
        let _ = std::fs::remove_dir_all(&d);
    }

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-take-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// Keeps the text of every log line of this thread.
    struct Lines(std::sync::Arc<std::sync::Mutex<String>>);
    impl tracing::Subscriber for Lines {
        fn enabled(&self, _: &tracing::Metadata<'_>) -> bool {
            true
        }
        fn new_span(&self, _: &tracing::span::Attributes<'_>) -> tracing::span::Id {
            tracing::span::Id::from_u64(1)
        }
        fn record(&self, _: &tracing::span::Id, _: &tracing::span::Record<'_>) {}
        fn record_follows_from(&self, _: &tracing::span::Id, _: &tracing::span::Id) {}
        fn event(&self, event: &tracing::Event<'_>) {
            struct Text<'a>(&'a mut String);
            impl tracing::field::Visit for Text<'_> {
                fn record_debug(&mut self, _: &tracing::field::Field, value: &dyn std::fmt::Debug) {
                    self.0.push_str(&format!("{value:?}\n"));
                }
            }
            event.record(&mut Text(&mut self.0.lock().unwrap()));
        }
        fn enter(&self, _: &tracing::span::Id) {}
        fn exit(&self, _: &tracing::span::Id) {}
    }

    // Neither file is left: the user lost one, and the log is the only place that can say when.
    #[test]
    fn a_record_with_neither_file_left_is_said_in_the_log() {
        let d = tmp("both-gone");
        for step in [Step::Copied, Step::Deleting, Step::Gone] {
            let mut j = Journal::default();
            let stamp = Stamp { size: 3, mtime_s: 1, mtime_ns: 0 };
            j.files.insert(0, Entry { path: d.join("a").to_string_lossy().into_owned(), step, stamp });
            let said = std::sync::Arc::default();
            tracing::subscriber::with_default(Lines(std::sync::Arc::clone(&said)), || recover_journal(&mut j, "t"));
            assert!(j.files.is_empty());
            let said = said.lock().unwrap().clone();
            assert!(said.contains("neither the copy nor the original"), "{step:?}: {said:?}");
            assert!(!said.contains(&*d.to_string_lossy()), "no path in the log: {said:?}");
        }
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Two files of 6 bytes with 4-byte pieces: piece 1 is bytes 4..8, the end of a and the start of b.
    fn layout(data: &[u8]) -> Layout {
        let hashes = data.chunks(4).map(sha1).collect();
        let files = vec![
            LayoutFile { offset: 0, len: 6, padding: false, rel: "a".into() },
            LayoutFile { offset: 6, len: 6, padding: false, rel: "b".into() },
        ];
        Layout { piece_len: 4, hashes, files }
    }

    #[test]
    fn a_piece_shared_by_two_files_is_checked_whole_and_a_missing_neighbour_leaves_it_unchecked() {
        let d = tmp("span");
        let data: Vec<u8> = (1..=12).collect();
        let l = layout(&data);
        std::fs::write(d.join("a"), &data[..6]).unwrap();
        std::fs::write(d.join("b"), &data[6..]).unwrap();
        let fd = || File::open(d.join("a")).unwrap();
        let no = AtomicBool::new(false);
        // b is there: piece 0 (inside a) and piece 1 (across a and b) both check.
        let sources = vec![Source::Fd(fd()), Source::Own(d.join("b"))];
        let r = copy_and_hash(&l, &sources, 0, &d.join("a.take"), &no, &|_| {}).unwrap().unwrap();
        assert_eq!(r, CopyResult { good: 2, checked: 2 });
        assert_eq!(std::fs::read(d.join("a.take")).unwrap(), &data[..6], "the copy holds every byte");
        // A copy already at the temporary name is never written over: it may be the only one of some file.
        let sources = vec![Source::Fd(fd()), Source::Own(d.join("b"))];
        assert!(copy_and_hash(&l, &sources, 0, &d.join("a.take"), &no, &|_| {}).is_err());
        assert_eq!(std::fs::read(d.join("a.take")).unwrap(), &data[..6], "left as it was");
        std::fs::remove_file(d.join("a.take")).unwrap();
        // b missing: the shared piece can't be checked yet.
        let sources = vec![Source::Fd(fd()), Source::Missing];
        let r = copy_and_hash(&l, &sources, 0, &d.join("a.take"), &no, &|_| {}).unwrap().unwrap();
        assert_eq!(r, CopyResult { good: 1, checked: 1 });
        // b holds other bytes: the shared piece is checked and is wrong.
        std::fs::remove_file(d.join("a.take")).unwrap();
        std::fs::write(d.join("b"), [0u8; 6]).unwrap();
        let sources = vec![Source::Fd(fd()), Source::Own(d.join("b"))];
        let r = copy_and_hash(&l, &sources, 0, &d.join("a.take"), &no, &|_| {}).unwrap().unwrap();
        assert_eq!(r, CopyResult { good: 1, checked: 2 });
        // Cancel stops the copy.
        std::fs::remove_file(d.join("a.take")).unwrap();
        let yes = AtomicBool::new(true);
        assert_eq!(copy_and_hash(&l, &sources, 0, &d.join("a.take"), &yes, &|_| {}).unwrap(), None);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn only_most_pieces_matching_counts_and_zeros_never_do() {
        let d = tmp("evidence");
        let data: Vec<u8> = (1..=12).collect();
        let one = |hashes: Vec<[u8; 20]>| Layout {
            piece_len: 4,
            hashes,
            files: vec![LayoutFile { offset: 0, len: 12, padding: false, rel: "a".into() }],
        };
        let no = AtomicBool::new(false);
        let run = |l: &Layout, bytes: &[u8]| {
            std::fs::write(d.join("a"), bytes).unwrap();
            let _ = std::fs::remove_file(d.join("a.take"));
            let sources = vec![Source::Fd(File::open(d.join("a")).unwrap())];
            copy_and_hash(l, &sources, 0, &d.join("a.take"), &no, &|_| {}).unwrap().unwrap()
        };
        let l = one(data.chunks(4).map(sha1).collect());
        // One matching piece and two wrong ones: another file that shares a piece, never taken over.
        let mut b = data.clone();
        b[4..].fill(9);
        let r = run(&l, &b);
        assert_eq!(r, CopyResult { good: 1, checked: 3 });
        assert!(!r.is_match());
        // Two of three: the torrent's file, with a piece another app got wrong.
        b[4..8].copy_from_slice(&data[4..8]);
        assert!(run(&l, &b).is_match());
        // A torrent of zeros and a file of zeros: nothing to go on.
        let zeros = one(vec![sha1(&[0u8; 4]); 3]);
        let r = run(&zeros, &[0u8; 12]);
        assert_eq!(r, CopyResult { good: 0, checked: 0 });
        assert!(!r.is_match());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_small_file_with_no_piece_of_its_own_has_nothing_checkable() {
        let d = tmp("small");
        // b (2 bytes) sits inside piece 1 with a and c missing around it.
        let data: Vec<u8> = (1..=12).collect();
        let l = Layout {
            piece_len: 4,
            hashes: data.chunks(4).map(sha1).collect(),
            files: vec![
                LayoutFile { offset: 0, len: 5, padding: false, rel: "a".into() },
                LayoutFile { offset: 5, len: 2, padding: false, rel: "b".into() },
                LayoutFile { offset: 7, len: 5, padding: false, rel: "c".into() },
            ],
        };
        std::fs::write(d.join("b"), &data[5..7]).unwrap();
        let sources = vec![Source::Missing, Source::Fd(File::open(d.join("b")).unwrap()), Source::Missing];
        let no = AtomicBool::new(false);
        let r = copy_and_hash(&l, &sources, 1, &d.join("b.take"), &no, &|_| {}).unwrap().unwrap();
        assert_eq!(r.checked, 0, "never taken over unchecked");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_file_changed_since_its_copy_is_seen() {
        let d = tmp("restat");
        let orig = d.join("f");
        std::fs::write(&orig, vec![7u8; 3000]).unwrap();
        let stamp = Stamp::of(&File::open(&orig).unwrap()).unwrap();
        std::fs::copy(&orig, d.join("t")).unwrap();
        assert!(unchanged(&stamp, &File::open(&orig).unwrap(), &d.join("t")));
        // Same size, a byte changed at the end: the date or the last bytes give it away.
        let mut b = vec![7u8; 3000];
        b[2999] = 8;
        std::fs::write(&orig, &b).unwrap();
        assert!(!unchanged(&stamp, &File::open(&orig).unwrap(), &d.join("t")));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn rename_never_replaces_a_file_at_the_name() {
        let d = tmp("rename");
        std::fs::write(d.join("t"), b"copy").unwrap();
        std::fs::write(d.join("f"), b"theirs").unwrap();
        assert!(rename_no_replace(&d.join("t"), &d.join("f")).is_err());
        assert_eq!(std::fs::read(d.join("f")).unwrap(), b"theirs");
        std::fs::remove_file(d.join("f")).unwrap();
        rename_no_replace(&d.join("t"), &d.join("f")).unwrap();
        assert_eq!(std::fs::read(d.join("f")).unwrap(), b"copy");
        assert!(!d.join("t").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn start_up_puts_every_step_straight() {
        let d = tmp("recover");
        let entry = |name: &str, step: Step| Entry { path: d.join(name).to_string_lossy().into_owned(), step, stamp: Stamp::default() };
        // copying: the copy is cut short and deleted, the original stays.
        std::fs::write(d.join("a"), b"orig").unwrap();
        std::fs::write(temp_path(&d.join("a"), "id1"), b"or").unwrap();
        // copied: kept for the next run.
        std::fs::write(d.join("b"), b"orig").unwrap();
        std::fs::write(temp_path(&d.join("b"), "id1"), b"orig").unwrap();
        // deleting, original still there: back to copied, looked at again before any delete.
        std::fs::write(d.join("c"), b"orig").unwrap();
        std::fs::write(temp_path(&d.join("c"), "id1"), b"orig").unwrap();
        // gone: the copy is the only one and is renamed first.
        std::fs::write(temp_path(&d.join("e"), "id1"), b"only").unwrap();
        // gone, with a file made again at the name: the only copy goes beside it, never under it or over it.
        std::fs::write(d.join("g"), b"theirs").unwrap();
        std::fs::write(temp_path(&d.join("g"), "id1"), b"only g").unwrap();
        let mut j = Journal::default();
        j.files.insert(0, entry("a", Step::Copying));
        j.files.insert(1, entry("b", Step::Copied));
        j.files.insert(2, entry("c", Step::Deleting));
        j.files.insert(3, entry("e", Step::Gone));
        j.files.insert(4, entry("g", Step::Gone));
        let session = d.join("session");
        j.save(&journal_path(&session, "id1")).unwrap();
        let got = recover(&session);
        assert_eq!(got.waiting, vec!["id1".to_string()]);
        assert_eq!(got.aside, vec![("id1".to_string(), "g (1)".to_string())]);
        assert_eq!(std::fs::read(d.join("g")).unwrap(), b"theirs");
        assert_eq!(std::fs::read(d.join("g (1)")).unwrap(), b"only g");
        assert!(!temp_path(&d.join("g"), "id1").exists());
        let after = Journal::load(&journal_path(&session, "id1"));
        assert_eq!(after.files.keys().copied().collect::<Vec<_>>(), vec![1, 2]);
        assert_eq!(after.files[&2].step, Step::Copied);
        assert!(!temp_path(&d.join("a"), "id1").exists());
        assert_eq!(std::fs::read(d.join("a")).unwrap(), b"orig");
        assert_eq!(std::fs::read(d.join("e")).unwrap(), b"only");
        assert!(!temp_path(&d.join("e"), "id1").exists());
        // Storage that can't be seen (a card taken out): every entry waits as it was, the only copy included.
        let card = d.join("card");
        let mut j2 = Journal::default();
        j2.files.insert(0, Entry { path: card.join("x").to_string_lossy().into_owned(), step: Step::Copying, stamp: Stamp::default() });
        j2.files.insert(1, Entry { path: card.join("y").to_string_lossy().into_owned(), step: Step::Gone, stamp: Stamp::default() });
        j2.save(&journal_path(&session, "id2")).unwrap();
        assert_eq!(recover(&session).waiting, vec!["id1".to_string(), "id2".to_string()]);
        assert_eq!(Journal::load(&journal_path(&session, "id2")), j2);
        // An empty journal is removed.
        Journal::default().save(&journal_path(&session, "id1")).unwrap();
        assert!(!journal_path(&session, "id1").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    const ONLY: &[u8] = b"the only copy";

    /// A file's folder and record as a stop at `step` leaves them, with the complete copy there and the original deleted.
    fn cut_short(tag: &str, step: Step) -> (PathBuf, PathBuf, PathBuf) {
        let d = tmp(tag);
        let real = d.join("a.mkv");
        std::fs::write(temp_path(&real, "id1"), ONLY).unwrap();
        let mut j = Journal::default();
        let stamp = Stamp { size: ONLY.len() as u64, mtime_s: 1, mtime_ns: 0 };
        j.files.insert(0, Entry { path: real.to_string_lossy().into_owned(), step, stamp });
        let session = d.join("session");
        j.save(&journal_path(&session, "id1")).unwrap();
        (d, real, session)
    }

    fn settled(real: &Path, session: &Path, what: &str) {
        assert_eq!(std::fs::read(real).unwrap(), ONLY, "{what}: the bytes are at the real name");
        assert!(!temp_path(real, "id1").exists(), "{what}");
        assert!(!journal_path(session, "id1").exists(), "{what}: nothing is owed");
    }

    #[test]
    fn a_stop_at_any_step_after_the_delete_never_loses_the_only_copy() {
        for step in [Step::Deleting, Step::Gone] {
            // Stopped before the name was reserved, or right after it: the name is empty then.
            for reserved in [false, true] {
                for removed in [false, true] {
                    let what = format!("{step:?} reserved={reserved} removed={removed}");
                    let (d, real, session) = cut_short("stop-once", step);
                    let _limits = crate::moves::refusing::storage(&d, libc::EINVAL, libc::EPERM);
                    if reserved { std::fs::write(&real, b"").unwrap(); }
                    if removed { forget(&session, "id1"); } else { assert!(recover(&session).aside.is_empty(), "{what}"); }
                    settled(&real, &session, &what);
                    std::fs::remove_dir_all(d).unwrap();
                }
            }
        }
    }

    #[test]
    fn two_stops_in_a_row_never_lose_the_only_copy() {
        for step in [Step::Deleting, Step::Gone] {
            for removed in [false, true] {
                let what = format!("{step:?} removed={removed}");
                let (d, real, session) = cut_short("stop-twice", step);
                let _limits = crate::moves::refusing::storage(&d, libc::EINVAL, libc::EPERM);
                {
                    let _stop = crate::moves::refusing::stop_after_reserving(&d);
                    recover(&session);
                    assert_eq!(std::fs::read(&real).unwrap(), b"", "{what}: stopped after reserving");
                    assert_eq!(std::fs::read(temp_path(&real, "id1")).unwrap(), ONLY, "{what}");
                }
                if removed { forget(&session, "id1"); } else { recover(&session); }
                settled(&real, &session, &what);
                std::fs::remove_dir_all(d).unwrap();
            }
        }
    }

    // An earlier version read the reserved name as the original and saved that.
    #[test]
    fn a_record_that_took_the_reserved_name_for_the_original_is_put_right() {
        let (d, real, session) = cut_short("stop-saved", Step::Copied);
        std::fs::write(&real, b"").unwrap();
        recover(&session);
        settled(&real, &session, "copied");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_file_another_app_made_at_the_name_stays_and_so_does_the_only_copy() {
        for step in [Step::Deleting, Step::Gone] {
            for theirs in [b"other's bytes".as_slice(), b"short"] {
                for removed in [false, true] {
                    let what = format!("{step:?} {} removed={removed}", theirs.len());
                    let (d, real, session) = cut_short("stop-theirs", step);
                    let _limits = crate::moves::refusing::storage(&d, libc::EINVAL, libc::EPERM);
                    std::fs::write(&real, theirs).unwrap();
                    if removed { forget(&session, "id1"); } else { recover(&session); }
                    assert_eq!(std::fs::read(&real).unwrap(), theirs, "{what}");
                    assert_eq!(std::fs::read(d.join("a (1).mkv")).unwrap(), ONLY, "{what}: beside it");
                    std::fs::remove_dir_all(d).unwrap();
                }
            }
        }
    }

    #[test]
    fn the_untouched_original_is_known_again_and_its_copy_goes_with_the_torrent() {
        let (d, real, session) = cut_short("stop-original", Step::Deleting);
        std::fs::write(&real, ONLY).unwrap();
        let mut j = Journal::load(&journal_path(&session, "id1"));
        j.files.get_mut(&0).unwrap().stamp = Stamp::of(&File::open(&real).unwrap()).unwrap();
        j.save(&journal_path(&session, "id1")).unwrap();
        assert_eq!(recover(&session).waiting, vec!["id1".to_string()]);
        assert_eq!(Journal::load(&journal_path(&session, "id1")).files[&0].step, Step::Copied);
        // Cut to a part of itself meanwhile: the copy holds bytes the name no longer has.
        std::fs::write(&real, b"the").unwrap();
        forget(&session, "id1");
        assert_eq!(std::fs::read(&real).unwrap(), b"the");
        assert_eq!(std::fs::read(d.join("a (1).mkv")).unwrap(), ONLY);
        std::fs::remove_dir_all(d).unwrap();
    }

    // Android closed Maglev after the copy got its name and before the record was saved: nothing is left to move.
    #[test]
    fn a_stop_after_the_rename_and_before_the_record_leaves_nothing_owed() {
        for step in [Step::Copied, Step::Deleting, Step::Gone] {
            // In place, or beside a file that came back at the name.
            for beside in [false, true] {
                for removed in [false, true] {
                    let what = format!("{step:?} beside={beside} removed={removed}");
                    let (d, real, session) = cut_short("stop-renamed", step);
                    let theirs = b"other's bytes, and more of them".as_slice();
                    let copy = if beside { d.join("a (1).mkv") } else { real.clone() };
                    std::fs::rename(temp_path(&real, "id1"), &copy).unwrap();
                    if beside { std::fs::write(&real, theirs).unwrap(); }
                    if removed { forget(&session, "id1"); } else { assert!(recover(&session).waiting.is_empty(), "{what}"); }
                    assert!(!journal_path(&session, "id1").exists(), "{what}: nothing is owed");
                    assert_eq!(std::fs::read(&copy).unwrap(), ONLY, "{what}");
                    if beside { assert_eq!(std::fs::read(&real).unwrap(), theirs, "{what}"); }
                    std::fs::remove_dir_all(d).unwrap();
                }
            }
        }
    }

    // The other app deleted its file after it was copied, then the torrent was removed.
    #[test]
    fn a_copy_gets_the_name_of_a_vanished_original_when_its_torrent_goes() {
        for refusing in [false, true] {
            let (d, real, session) = cut_short("vanished", Step::Copied);
            let _limits = refusing.then(|| crate::moves::refusing::storage(&d, libc::EINVAL, libc::EPERM));
            forget(&session, "id1");
            settled(&real, &session, "vanished");
            std::fs::remove_dir_all(d).unwrap();
        }
    }

    // The folder refuses the rename just then: the copy stays listed, and the next start gives it its name.
    #[test]
    fn a_copy_that_could_not_be_renamed_is_tried_again_at_the_next_start() {
        use std::os::unix::fs::PermissionsExt;
        let (d, real, session) = cut_short("vanished-later", Step::Copied);
        std::fs::set_permissions(&d, std::fs::Permissions::from_mode(0o555)).unwrap();
        forget(&session, "id1");
        std::fs::set_permissions(&d, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(std::fs::read(temp_path(&real, "id1")).unwrap(), ONLY);
        recover(&session);
        settled(&real, &session, "next start");
        std::fs::remove_dir_all(d).unwrap();
    }
}
