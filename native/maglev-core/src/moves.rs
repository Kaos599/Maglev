//! Moves a file to a name nobody else has, on every kind of storage Android puts in front of an app.
//!
//! Shared storage takes neither of the two calls that do this in one step. From Android 11 it is a FUSE file system that
//! answers EINVAL to any rename flag, before that sdcardfs or an older FUSE layer that has no hard links and no flags, and
//! Android's security policy refuses hard links to apps everywhere. So both are tried, and storage that knows neither gets
//! the name reserved first: creating a file exclusively fails when the name is taken, whoever took it, and the rename then
//! replaces only that empty file.

use std::ffi::{CStr, CString};
use std::fs::File;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

/// Renames `from` to `to` only while nothing is at `to`. Fails with `AlreadyExists` then, and leaves both alone.
pub(crate) fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    rename_no_replace_at(None, from, None, to)
}

/// The same, with a call right before `to` is reserved with an empty file. Storage that moves in one step never makes it.
pub(crate) fn rename_no_replace_noted(from: &Path, to: &Path, reserving: impl FnOnce()) -> io::Result<()> {
    move_no_replace(None, from, None, to, reserving)
}

/// The same with either name taken from an open directory, so a folder swapped for another one can't redirect the move.
pub(crate) fn rename_no_replace_at(from_dir: Option<&File>, from: &Path, to_dir: Option<&File>, to: &Path) -> io::Result<()> {
    move_no_replace(from_dir, from, to_dir, to, || {})
}

fn move_no_replace(from_dir: Option<&File>, from: &Path, to_dir: Option<&File>, to: &Path, reserving: impl FnOnce()) -> io::Result<()> {
    let a = Name { dir: dir_fd(from_dir), name: CString::new(from.as_os_str().as_bytes())? };
    let b = Name { dir: dir_fd(to_dir), name: CString::new(to.as_os_str().as_bytes())? };
    match flagged(&a, &b, refused(from, to).map(|(flags, _)| flags)) {
        Err(e) if unsupported(&e) => {}
        done => return done,
    }
    // Nothing to move: say so before a name is reserved for it.
    a.look()?;
    match link(&a, &b, refused(from, to).map(|(_, links)| links)) {
        Ok(()) => {
            return a.unlink().inspect_err(|_| {
                // Still at its old name, so the new one goes again.
                let _ = b.unlink();
            })
        }
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(e),
        // Every other answer means no links here. Android's own is EACCES, whatever the storage could do.
        Err(_) => {}
    }
    reserving();
    #[cfg(test)]
    if refusing::stops(to) {
        b.reserve()?;
        return Err(io::Error::from(io::ErrorKind::Interrupted));
    }
    reserve_and_rename(&a, &b, || {})
}

/// Puts `from` at `to`, where a move that was stopped left the empty file it had reserved the name with. Anything with bytes
/// in it stays. The look comes right before the rename.
pub(crate) fn rename_over_reserved(from: &Path, to: &Path) -> io::Result<()> {
    if !is_reserved(to) {
        return Err(io::Error::from(io::ErrorKind::AlreadyExists));
    }
    std::fs::rename(from, to)
}

/// Whether an empty file has the name, which is what a reservation looks like.
pub(crate) fn is_reserved(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() == 0)
}

pub(crate) fn hard_link(from: &Path, to: &Path) -> io::Result<()> {
    if let Some((_, links)) = refused(from, to) {
        return Err(io::Error::from_raw_os_error(links));
    }
    std::fs::hard_link(from, to)
}

/// A name, relative to an open directory or to the working directory.
struct Name {
    dir: RawFd,
    name: CString,
}

fn dir_fd(dir: Option<&File>) -> RawFd {
    dir.map_or(libc::AT_FDCWD, |d| d.as_raw_fd())
}

fn answer(rc: libc::c_int) -> io::Result<()> {
    if rc == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

impl Name {
    fn at(&self) -> (RawFd, *const libc::c_char) {
        (self.dir, CStr::as_ptr(&self.name))
    }

    /// Device, inode and size of what has this name, without following a symlink.
    fn look(&self) -> io::Result<(u64, u64, u64)> {
        let mut st = std::mem::MaybeUninit::<libc::stat>::uninit();
        let (dir, name) = self.at();
        // SAFETY: the name is NUL-terminated and `st` is large enough; it is read only after the call filled it.
        answer(unsafe { libc::fstatat(dir, name, st.as_mut_ptr(), libc::AT_SYMLINK_NOFOLLOW) })?;
        // SAFETY: fstatat succeeded, so the structure is initialised.
        let st = unsafe { st.assume_init() };
        Ok((st.st_dev as u64, st.st_ino, st.st_size as u64))
    }

    fn unlink(&self) -> io::Result<()> {
        let (dir, name) = self.at();
        // SAFETY: the name is NUL-terminated and valid during the call.
        answer(unsafe { libc::unlinkat(dir, name, 0) })
    }

    /// Creates an empty file here, or fails when the name is taken.
    fn reserve(&self) -> io::Result<File> {
        let (dir, name) = self.at();
        // SAFETY: the name is NUL-terminated and valid during the call.
        let fd = unsafe {
            libc::openat(dir, name, libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC, 0o600 as libc::c_uint)
        };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: openat returned a new descriptor that nothing else owns.
        Ok(unsafe { File::from_raw_fd(fd) })
    }
}

/// "This storage or this kernel can't do that", as opposed to a move that failed.
fn unsupported(e: &io::Error) -> bool {
    let code = e.raw_os_error();
    [libc::EINVAL, libc::ENOSYS, libc::EOPNOTSUPP, libc::ENOTSUP, libc::EPERM].iter().any(|c| code == Some(*c))
}

/// One call that never replaces. Android's filter for app system calls has allowed renameat2 since it began in Android 8,
/// and Android 7 has no filter, so an old phone answers with an error and never stops the app.
fn flagged(a: &Name, b: &Name, refused: Option<i32>) -> io::Result<()> {
    if let Some(code) = refused {
        return Err(io::Error::from_raw_os_error(code));
    }
    let ((from_dir, from), (to_dir, to)) = (a.at(), b.at());
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        const RENAME_NOREPLACE: libc::c_uint = 1;
        // SAFETY: both names are NUL-terminated and valid during the call.
        let rc = unsafe { libc::syscall(libc::SYS_renameat2, from_dir, from, to_dir, to, RENAME_NOREPLACE) };
        answer(if rc == 0 { 0 } else { -1 })
    }
    #[cfg(target_os = "macos")]
    // SAFETY: both names are NUL-terminated and valid during the call.
    return answer(unsafe { libc::renameatx_np(from_dir, from, to_dir, to, libc::RENAME_EXCL) });
    #[cfg(not(any(target_os = "linux", target_os = "android", target_os = "macos")))]
    {
        let _ = (from_dir, from, to_dir, to);
        Err(io::Error::from_raw_os_error(libc::ENOSYS))
    }
}

fn link(a: &Name, b: &Name, refused: Option<i32>) -> io::Result<()> {
    if let Some(code) = refused {
        return Err(io::Error::from_raw_os_error(code));
    }
    let ((from_dir, from), (to_dir, to)) = (a.at(), b.at());
    // SAFETY: both names are NUL-terminated and valid during the call.
    answer(unsafe { libc::linkat(from_dir, from, to_dir, to, 0) })
}

/// Takes the name with an empty file and renames over that file. Nothing that was at the name before can be replaced. What
/// is left is another app putting its own bytes into, or its own file in place of, a file that is a moment old: that is
/// looked for right before the rename. A stop in between leaves the empty file, never a lost one.
fn reserve_and_rename(a: &Name, b: &Name, reserved: impl FnOnce()) -> io::Result<()> {
    use std::os::unix::fs::MetadataExt;
    let held = b.reserve()?;
    let ours = held.metadata()?;
    let untouched = || b.look().is_ok_and(|now| now == (ours.dev(), ours.ino(), 0));
    reserved();
    if !untouched() {
        return Err(io::Error::from(io::ErrorKind::AlreadyExists));
    }
    let ((from_dir, from), (to_dir, to)) = (a.at(), b.at());
    // SAFETY: both names are NUL-terminated and valid during the call.
    let done = answer(unsafe { libc::renameat(from_dir, from, to_dir, to) });
    if done.is_err() && untouched() {
        let _ = b.unlink();
    }
    done
}

#[cfg(not(test))]
fn refused(_: &Path, _: &Path) -> Option<(i32, i32)> {
    None
}

#[cfg(test)]
fn refused(from: &Path, to: &Path) -> Option<(i32, i32)> {
    refusing::answers(from, to)
}

/// Storage that refuses hard links and rename flags, as shared storage does on most Android versions. Every move whose
/// path is under the folder answers as that storage would, on any thread, so a whole download can run against it.
#[cfg(test)]
pub(crate) mod refusing {
    use std::path::{Path, PathBuf};

    static FOLDERS: std::sync::Mutex<Vec<(PathBuf, i32, i32)>> = std::sync::Mutex::new(Vec::new());

    pub(crate) struct Refusing(PathBuf);

    pub(crate) fn storage(folder: &Path, flags: i32, links: i32) -> Refusing {
        FOLDERS.lock().unwrap().push((folder.to_owned(), flags, links));
        Refusing(folder.to_owned())
    }

    impl Drop for Refusing {
        fn drop(&mut self) {
            FOLDERS.lock().unwrap().retain(|(folder, _, _)| *folder != self.0);
        }
    }

    static STOPS: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

    pub(crate) struct Stop(PathBuf);

    /// Android closes Maglev between the reserved name and the rename, for every move into the folder.
    pub(crate) fn stop_after_reserving(folder: &Path) -> Stop {
        STOPS.lock().unwrap().push(folder.to_owned());
        Stop(folder.to_owned())
    }

    impl Drop for Stop {
        fn drop(&mut self) {
            STOPS.lock().unwrap().retain(|folder| *folder != self.0);
        }
    }

    static SIZED: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

    pub(crate) struct SizedStop(PathBuf);

    /// Android closes Maglev right after a new part in the folder was given its full size.
    pub(crate) fn stop_after_sizing(folder: &Path) -> SizedStop {
        SIZED.lock().unwrap().push(folder.to_owned());
        SizedStop(folder.to_owned())
    }

    impl Drop for SizedStop {
        fn drop(&mut self) {
            SIZED.lock().unwrap().retain(|folder| *folder != self.0);
        }
    }

    static FULL: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

    pub(crate) struct Full(PathBuf);

    /// No room for another resume record in the folder.
    pub(crate) fn full(folder: &Path) -> Full {
        FULL.lock().unwrap().push(folder.to_owned());
        Full(folder.to_owned())
    }

    impl Drop for Full {
        fn drop(&mut self) {
            FULL.lock().unwrap().retain(|folder| *folder != self.0);
        }
    }

    pub(crate) fn is_full(folder: &Path) -> bool {
        FULL.lock().unwrap().iter().any(|f| f == folder)
    }

    static NO_FOLDERS: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

    pub(crate) struct NoFolders(PathBuf);

    /// Storage makes no new folder in `folder` for a file on its way out.
    pub(crate) fn no_new_folder(folder: &Path) -> NoFolders {
        NO_FOLDERS.lock().unwrap().push(folder.to_owned());
        NoFolders(folder.to_owned())
    }

    impl Drop for NoFolders {
        fn drop(&mut self) {
            NO_FOLDERS.lock().unwrap().retain(|folder| *folder != self.0);
        }
    }

    pub(crate) fn makes_no_folder(folder: &Path) -> bool {
        NO_FOLDERS.lock().unwrap().iter().any(|f| f == folder)
    }

    type Call = Box<dyn FnOnce() + Send>;
    static WHILE_SIZED: std::sync::Mutex<Vec<(PathBuf, Call)>> = std::sync::Mutex::new(Vec::new());

    /// Runs `f` once, right after a new part in the folder was given its full size.
    pub(crate) fn once_sized(folder: &Path, f: impl FnOnce() + Send + 'static) {
        WHILE_SIZED.lock().unwrap().push((folder.to_owned(), Box::new(f)));
    }

    pub(crate) fn stops_once_sized(folder: &Path) -> bool {
        let call = {
            let mut calls = WHILE_SIZED.lock().unwrap();
            calls.iter().position(|(f, _)| f == folder).map(|i| calls.remove(i).1)
        };
        if let Some(call) = call { call(); }
        SIZED.lock().unwrap().iter().any(|f| f == folder)
    }

    pub(super) fn stops(to: &Path) -> bool {
        STOPS.lock().unwrap().iter().any(|folder| to.starts_with(folder))
    }

    pub(super) fn answers(from: &Path, to: &Path) -> Option<(i32, i32)> {
        FOLDERS.lock().unwrap().iter().find(|(f, _, _)| from.starts_with(f) || to.starts_with(f)).map(|(_, a, b)| (*a, *b))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn folder(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-moves-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn names(d: &Path) -> Vec<String> {
        let mut n: Vec<String> = std::fs::read_dir(d).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        n.sort();
        n
    }

    #[test]
    fn storage_without_links_or_flags_still_moves_and_never_replaces() {
        let d = folder("refused");
        for flags in [libc::EINVAL, libc::ENOSYS, libc::EOPNOTSUPP, libc::ENOTSUP, libc::EPERM] {
            for links in [libc::EPERM, libc::EACCES, libc::ENOSYS, libc::EOPNOTSUPP] {
                let _limits = refusing::storage(&d, flags, links);
                std::fs::write(d.join("part"), b"ours").unwrap();
                std::fs::write(d.join("taken"), b"theirs").unwrap();
                let e = rename_no_replace(&d.join("part"), &d.join("taken")).unwrap_err();
                assert_eq!(e.kind(), io::ErrorKind::AlreadyExists, "{flags} {links}");
                assert_eq!(std::fs::read(d.join("taken")).unwrap(), b"theirs");
                assert_eq!(std::fs::read(d.join("part")).unwrap(), b"ours");
                rename_no_replace(&d.join("part"), &d.join("free")).unwrap();
                assert_eq!(std::fs::read(d.join("free")).unwrap(), b"ours");
                assert_eq!(names(&d), ["free", "taken"]);
                std::fs::remove_file(d.join("free")).unwrap();
            }
        }
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_stopped_move_ends_over_its_own_empty_file_and_nothing_else() {
        let d = folder("reserved");
        std::fs::write(d.join("part"), b"ours").unwrap();
        std::fs::write(d.join("name"), b"t").unwrap();
        assert!(rename_over_reserved(&d.join("part"), &d.join("name")).is_err());
        assert_eq!(std::fs::read(d.join("name")).unwrap(), b"t");
        std::fs::write(d.join("name"), b"").unwrap();
        assert!(rename_over_reserved(&d.join("gone"), &d.join("name")).is_err());
        rename_over_reserved(&d.join("part"), &d.join("name")).unwrap();
        assert_eq!(names(&d), ["name"]);
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_missing_file_leaves_no_empty_name_behind() {
        let d = folder("missing");
        let _limits = refusing::storage(&d, libc::EINVAL, libc::EPERM);
        assert_eq!(rename_no_replace(&d.join("gone"), &d.join("free")).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert!(names(&d).is_empty());
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_real_storage_error_is_not_taken_for_a_missing_feature() {
        let d = folder("error");
        let _limits = refusing::storage(&d, libc::EIO, libc::EPERM);
        std::fs::write(d.join("part"), b"ours").unwrap();
        assert_eq!(rename_no_replace(&d.join("part"), &d.join("free")).unwrap_err().raw_os_error(), Some(libc::EIO));
        assert_eq!(names(&d), ["part"]);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn a_file_put_in_place_of_the_reserved_name_is_kept() {
        let d = folder("raced");
        for replaced in [false, true] {
            std::fs::write(d.join("part"), b"ours").unwrap();
            let name = |n: &str| Name { dir: libc::AT_FDCWD, name: CString::new(d.join(n).as_os_str().as_bytes()).unwrap() };
            let e = reserve_and_rename(&name("part"), &name("final"), || {
                if replaced {
                    std::fs::write(d.join("other"), b"").unwrap();
                    std::fs::rename(d.join("other"), d.join("final")).unwrap();
                } else {
                    std::fs::write(d.join("final"), b"theirs").unwrap();
                }
            }).unwrap_err();
            assert_eq!(e.kind(), io::ErrorKind::AlreadyExists);
            assert_eq!(std::fs::read(d.join("final")).unwrap(), if replaced { b"".as_slice() } else { b"theirs" });
            assert_eq!(std::fs::read(d.join("part")).unwrap(), b"ours");
            std::fs::remove_file(d.join("final")).unwrap();
        }
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_move_out_of_an_open_directory_works_without_links_or_flags() {
        let d = folder("opened");
        std::fs::create_dir(d.join("private")).unwrap();
        std::fs::write(d.join("private/part"), b"ours").unwrap();
        let _limits = refusing::storage(&d, libc::EINVAL, libc::EPERM);
        let dir = File::open(d.join("private")).unwrap();
        rename_no_replace_at(Some(&dir), Path::new("part"), None, &d.join("free")).unwrap();
        assert_eq!(std::fs::read(d.join("free")).unwrap(), b"ours");
        rename_no_replace_at(None, &d.join("free"), Some(&dir), Path::new("back")).unwrap();
        assert_eq!(names(&d.join("private")), ["back"]);
        std::fs::remove_dir_all(d).unwrap();
    }
}
