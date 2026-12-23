//! Opening a pathname never grants permission to truncate an existing file.

use std::fs::{File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::Path;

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

/// A missing or changed identity can follow an upgrade or a storage remount.
/// Never infer ownership from the pathname, size, or checkpoint alone.
pub(super) fn resume_identity_matches(r: &super::DlRecord) -> bool {
    if r.stream.is_some() || r.held == 0 { return true; }
    let Some(expected) = r.part_identity else { return true; };
    let path = super::part_path(Path::new(&r.folder), &r.name);
    read_regular(&path).and_then(|f| identity(&f)).is_ok_and(|actual| actual == expected)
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
    layout && sc.stream.is_none() && sc.name == r.name && sc.total == r.size && sc.validator == r.validator
        && (sc.url == super::safe_url(&super::sidecar_url(r)) || sc.url == super::safe_url(&r.url)
            || (r.kept_existing && super::sidecar_origin(r).is_some_and(|origin| sc.origin.as_deref() == Some(origin.as_str()))))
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
#[cfg(any(target_os = "linux", target_os = "android", target_os = "macos"))]
fn move_recovery_entry(dir: &File, name: &std::ffi::CStr, path: &Path, restore: bool) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::fd::AsRawFd;
    use std::os::unix::ffi::OsStrExt;
    let path = CString::new(path.as_os_str().as_bytes())?;
    let (from_fd, from, to_fd, to) = if restore {
        (dir.as_raw_fd(), name.as_ptr(), libc::AT_FDCWD, path.as_ptr())
    } else {
        (libc::AT_FDCWD, path.as_ptr(), dir.as_raw_fd(), name.as_ptr())
    };
    #[cfg(any(target_os = "linux", target_os = "android"))]
    // SAFETY: descriptors and NUL-terminated names remain valid during the call.
    let rc = unsafe { libc::syscall(libc::SYS_renameat2, from_fd, from, to_fd, to, 1u32) };
    #[cfg(target_os = "macos")]
    // SAFETY: descriptors and NUL-terminated names remain valid during the call.
    let rc = unsafe { libc::renameatx_np(from_fd, from, to_fd, to, libc::RENAME_EXCL) };
    if rc == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(any(target_os = "linux", target_os = "android", target_os = "macos")))]
fn move_recovery_entry(_: &File, _: &std::ffi::CStr, _: &Path, _: bool) -> io::Result<()> {
    Err(io::Error::new(ErrorKind::Unsupported, "Exclusive rename unavailable"))
}

/// Recover only the inode recorded before the move. Unknown entries are left
/// untouched, including when the destination or recovery directory changed.
pub(super) fn recover_legacy_part(rec: &mut super::DlRecord) {
    let Some(receipt) = rec.legacy_recovery.clone() else { return; };
    let valid_dir_name = receipt.directory.strip_prefix(".maglev-legacy-")
        .and_then(|s| s.split_once('-'))
        .is_some_and(|(pid, n)| !pid.is_empty() && !n.is_empty()
            && pid.bytes().all(|b| b.is_ascii_digit()) && n.bytes().all(|b| b.is_ascii_digit()));
    if receipt.row_id != rec.id || receipt.name != rec.name || receipt.folder != rec.folder
        || !valid_dir_name || rec.name.is_empty() || Path::new(&rec.name).file_name() != Some(std::ffi::OsStr::new(&rec.name))
    { return; }
    let folder = Path::new(&rec.folder);
    let path = super::part_path(folder, &rec.name);
    let Ok((dir, dir_id)) = open_recovery_dir(&folder.join(&receipt.directory)) else { return; };
    if dir_id != receipt.directory_identity { return; }

    let current = read_regular(&path).and_then(|f| identity(&f));
    if current.as_ref().ok() == Some(&receipt.original_identity) {
        rec.legacy_recovery = None;
        return;
    }
    #[cfg(unix)]
    let original = recovery_entry(&dir, c"original").and_then(|f| identity(&f));
    #[cfg(not(unix))]
    let original: io::Result<Identity> = Err(io::Error::new(ErrorKind::Unsupported, "Unsupported"));
    if original.ok() != Some(receipt.original_identity) { return; }
    if current.as_ref().ok() == Some(&receipt.copy_identity) {
        rec.part_identity = Some(receipt.copy_identity);
        rec.part_created = false;
        rec.part_migrated = true;
        rec.legacy_recovery = None;
        return;
    }
    // A failed open can also mean a symlink or an inaccessible entry. The
    // exclusive rename is the final authority on whether the name is empty.
    if current.is_ok() { return; }
    if move_recovery_entry(&dir, c"original", &path, true).is_err() { return; }
    if read_regular(&path).and_then(|f| identity(&f)).ok() != Some(receipt.original_identity) {
        // A same-directory substitution raced the move. Preserve the entry.
        let _ = move_recovery_entry(&dir, c"original", &path, false);
        return;
    }
    rec.legacy_recovery = None;
}

/// Copy only checkpointed ranges into an exclusively created file. The old
/// inode is never opened for writing and remains available in recovery.
fn isolate_legacy(path: &Path, row: &super::DlRecord, fresh: bool,
    journal: impl FnOnce(super::record::LegacyRecovery) -> io::Result<()>) -> io::Result<(File, Identity)> {
    use std::io::{Read, Seek, SeekFrom};
    let invalid = || io::Error::new(ErrorKind::InvalidData, "Legacy checkpoint changed");
    let mut source = read_regular(path)?;
    let old_id = identity(&source)?;
    if row.part_identity.is_some_and(|id| id != old_id) { return Err(invalid()); }
    let side_path = super::sidecar_path(Path::new(&row.folder), &row.name);
    let sc = super::Sidecar::load(&side_path).ok_or_else(invalid)?;
    if !checkpoint_matches(row, &source, &sc, fresh && row.held == 0)
        || (fresh && (row.held != 0 || sc.held() != 0))
    { return Err(invalid()); }

    let dir = recovery_dir(path)?;
    let (dir_handle, directory_identity) = open_recovery_dir(&dir)?;
    let result = (|| -> io::Result<(File, Identity)> {
        let (mut copy, id) = create_recovery_copy(&dir_handle)?;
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
        move_recovery_entry(&dir_handle, c"original", path, false)?;
        #[cfg(unix)]
        let displaced = recovery_entry(&dir_handle, c"original").and_then(|f| identity(&f)).ok();
        #[cfg(not(unix))]
        let displaced: Option<Identity> = None;
        if displaced != Some(old_id) {
            let _ = move_recovery_entry(&dir_handle, c"original", path, true);
            return Err(invalid());
        }
        #[cfg(unix)]
        let staged_id = recovery_entry(&dir_handle, c"copy").and_then(|f| identity(&f)).ok();
        #[cfg(not(unix))]
        let staged_id: Option<Identity> = None;
        if staged_id != Some(id) {
            let _ = move_recovery_entry(&dir_handle, c"original", path, true);
            return Err(invalid());
        }
        if let Err(e) = move_recovery_entry(&dir_handle, c"copy", path, true) {
            let _ = move_recovery_entry(&dir_handle, c"original", path, true);
            return Err(e);
        }
        if read_regular(path).and_then(|f| identity(&f)).ok() != Some(id) {
            return Err(invalid());
        }
        Ok((copy, id))
    })();
    // Keep recovery entries on failure. Their names may have been substituted.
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
    let Some(parent) = path.parent() else { return false; };
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = loop {
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = parent.join(format!(".maglev-recovery-{}-{n}", std::process::id()));
        match std::fs::create_dir(&dir) {
            Ok(()) => break dir,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return false,
        }
    };
    let saved = dir.join("entry");
    if std::fs::rename(path, &saved).is_err() { let _ = std::fs::remove_dir(&dir); return false; }
    if let Some(expected) = expected {
        if read_regular(&saved).and_then(|f| identity(&f)).ok() == Some(expected) {
            if !preserve { let _ = std::fs::remove_file(&saved); }
        } else {
            // Never retire a checkpoint after a substitution. If the original
            // name is occupied again, keep the displaced bytes for recovery.
            if rename_exclusive(&saved, path).is_ok() { let _ = std::fs::remove_dir(&dir); }
            return false;
        }
    }
    let _ = std::fs::remove_dir(&dir);
    true
}

/// Atomically moves an entry to an empty name. Unsupported filesystems leave both paths alone.
pub(super) fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(any(target_os = "linux", target_os = "android", target_os = "macos"))]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;

        let from = CString::new(from.as_os_str().as_bytes())?;
        let to = CString::new(to.as_os_str().as_bytes())?;
        #[cfg(any(target_os = "linux", target_os = "android"))]
        let rc = {
            const RENAME_NOREPLACE: libc::c_uint = 1;
            // SAFETY: both paths are NUL-terminated and valid for the duration of the call.
            unsafe {
                libc::syscall(libc::SYS_renameat2, libc::AT_FDCWD, from.as_ptr(), libc::AT_FDCWD, to.as_ptr(), RENAME_NOREPLACE)
            }
        };
        #[cfg(target_os = "macos")]
        // SAFETY: both paths are NUL-terminated and valid for the duration of the call.
        let rc = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
        if rc == 0 {
            return Ok(());
        }
        return Err(io::Error::last_os_error());
    }
    #[cfg(not(any(target_os = "linux", target_os = "android", target_os = "macos")))]
    Err(io::Error::new(io::ErrorKind::Unsupported, "Exclusive rename unavailable"))
}

impl super::Downloads {
    /// Reserve a different name when an old, non-resumable part has no
    /// recorded identity. Its bytes and checkpoint remain at their old paths.
    pub(super) fn reserve_unidentified_restart(&self, id: &str, old: &str) -> Result<(), super::Event> {
        {
            let mut inner = self.inner.lock();
            let r = inner.records.get(id).ok_or(super::Event::ValidatorChanged)?;
            if r.name != old || r.part_created { return Err(super::Event::ValidatorChanged); }
            let name = self.keep_name(&inner, Path::new(&r.folder), old, Some(id))
                .filter(|name| name != old).ok_or(super::Event::ValidatorChanged)?;
            let r = inner.records.get_mut(id).unwrap();
            Self::retire_checkpoint(r);
            r.name = name;
            r.part_identity = None;
            r.part_migrated = false;
            r.keep_pending = false;
            r.keep_started = false;
        }
        if !self.save() { return Err(super::Event::StorageGone); }
        Ok(())
    }

    pub(super) fn isolate_legacy_for_restart(&self, id: &str, source: &File) -> Result<File, super::Event> {
        let row = self.update(id, |r, _| r.clone()).ok_or(super::Event::ValidatorChanged)?;
        let path = super::part_path(Path::new(&row.folder), &row.name);
        if !resume_identity_matches(&row) || read_regular(&path).and_then(|f| identity(&f)).ok() != identity(source).ok() {
            return Err(super::Event::ValidatorChanged);
        }
        self.open_download_part(id, &path, true)
    }

    /// Persist the descriptor identity before any caller can size or write it.
    pub(super) fn open_download_part(&self, id: &str, path: &Path, fresh: bool) -> Result<File, super::Event> {
        let row = self.update(id, |r, _| r.clone()).ok_or(super::Event::ValidatorChanged)?;
        let expected = row.part_identity;
        let map_error = |e: io::Error| {
            if matches!(e.kind(), ErrorKind::AlreadyExists | ErrorKind::NotFound | ErrorKind::InvalidData) {
                super::Event::ValidatorChanged
            } else {
                super::io_event(&e, 0)
            }
        };
        let managed = (row.part_created || row.part_migrated) && expected.is_some();
        let (file, actual, created, migrated) = if !managed && path.symlink_metadata().is_ok() {
            let (file, actual) = isolate_legacy(path, &row, fresh, |receipt| {
                let recorded = self.update(id, |r, _| {
                    if r.id != row.id || r.name != row.name || r.folder != row.folder
                        || r.part_identity != row.part_identity || r.legacy_recovery.is_some()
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
        } else if !managed {
            // A missing legacy path cannot be reopened with an inferred identity.
            // Only exclusive creation may claim a new pathname.
            if !fresh || expected.is_some() { return Err(super::Event::ValidatorChanged); }
            let (file, actual) = open_part(path, true, None).map_err(map_error)?;
            (file, actual, true, false)
        } else {
            let (file, actual) = open_part(path, fresh, expected).map_err(map_error)?;
            (file, actual, row.part_created, row.part_migrated)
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
