//! Whether Android lets Maglev write in a folder a torrent already has.
//!
//! On Android 11 and later an app without access to all files can make files by path only inside Download and
//! Documents. When that access is taken away, a torrent's files in another folder may look gone. Opening the torrent
//! would then make them again, so this is asked before a session is restored.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use parking_lot::Mutex;

use crate::error::{EngineError, ErrorCode, ALL_FILES_ACCESS_OFF_MSG};

/// True while Android has this access, this build can be given it and it is off. Kotlin knows and says so. Until it does,
/// and wherever nobody can give the access, a refused write is about something else and keeps its own error.
static ACCESS_OFF: AtomicBool = AtomicBool::new(cfg!(test));

pub fn set_access_off(off: bool) {
    ACCESS_OFF.store(off, Ordering::SeqCst);
}

/// The root of the drive, for a folder in Android's shared storage where new files need access to all files.
fn closed_root(folder: &Path) -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(root) = tests::shared_root(folder) {
        return Some(root);
    }
    let path = folder.to_str()?;
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    if parts.first() != Some(&"storage") || parts.len() < 2 {
        return None;
    }
    // /storage/emulated/<user>/... and /storage/self/primary/... name the phone, /storage/<card>/... a card.
    let top = if matches!(parts[1], "emulated" | "self") { 3 } else { 2 };
    if parts.get(top).is_some_and(|name| ["download", "documents", "android"].contains(&name.to_ascii_lowercase().as_str())) {
        return None;
    }
    Some(PathBuf::from(format!("/{}", parts[..top.min(parts.len())].join("/"))))
}

/// True for a folder in Android's shared storage where new files need access to all files.
pub fn needs_access(folder: &Path) -> bool {
    closed_root(folder).is_some()
}

/// The folder, or its nearest parent that is there.
fn nearest_dir(folder: &Path) -> Option<PathBuf> {
    folder.ancestors().find(|d| d.is_dir()).map(Path::to_path_buf)
}

/// True when a new file in `folder` is refused. Any other failure (a full or read-only drive) is not a refusal and is
/// left to the checks that own it.
pub fn write_refused(folder: &Path) -> bool {
    nearest_dir(folder).is_some_and(|dir| {
        matches!(crate::relocate::probe_writable(&dir), Err(e) if e.kind() == ErrorKind::PermissionDenied)
    })
}

/// A folder that must wait for the access. Only folders that need it are tried, so others cost nothing. With the card out
/// there is no folder to try, and that is a missing card.
pub fn must_wait(folder: &Path) -> bool {
    waits(folder, ACCESS_OFF.load(Ordering::SeqCst))
}

fn waits(folder: &Path, access_off: bool) -> bool {
    access_off && closed_root(folder).is_some_and(|root| root.is_dir()) && write_refused(folder)
}

pub fn access_off() -> bool {
    #[cfg(test)]
    if tests::any_shared() {
        return true;
    }
    ACCESS_OFF.load(Ordering::SeqCst)
}

/// True when the access is off and Android won't open this file, which is there, for writing.
pub fn file_refused(path: &Path) -> bool {
    access_off()
        && matches!(std::fs::OpenOptions::new().read(true).write(true).open(path), Err(e) if e.kind() == ErrorKind::PermissionDenied)
        && path.is_file()
}

/// Which stay of its card a folder is in, or `None` when it is on no card. A look at files counts only when this is the
/// same before and after it. Valid as long as Maglev runs.
///
/// It is the device number of the card's own file system and the number of the watch on its root (`mounts`). The device
/// number alone is not enough: the next stay can get the same one. But the kernel ends the watch as it takes a file system
/// down, before the number is free again, so another drive changes neither and a new stay changes one of them.
///
/// Where the root can't be watched, it is the device number and when any drive last came or went. That never misses a
/// stay, but then another drive counts as this card: its files are read again, and one with no checked piece can be asked
/// about.
pub type Stay = Option<(u64, i64, i64)>;

pub fn stay_of(folder: &Path) -> Stay {
    use std::os::unix::fs::MetadataExt;
    let root = crate::http_dl::rules::card_root(folder)?;
    if let Some((drive, watch)) = mounts::watched(&root) {
        return Some((drive, watch, -1));
    }
    let drive = std::fs::metadata(&root).map(|m| m.dev()).unwrap_or(0);
    let (secs, nanos) = beside(&root).unwrap_or_default();
    Some((drive, secs, nanos))
}

/// The date of the folder that holds the drives, which changes when one comes or goes.
fn beside(root: &Path) -> Option<(i64, i64)> {
    use std::os::unix::fs::MetadataExt;
    let m = std::fs::metadata(root.parent()?).ok()?;
    Some((m.mtime(), m.mtime_nsec()))
}

/// When a drive last came or went, in milliseconds: after a card's new stay, that stay began then or before.
pub fn drives_changed_ms(folder: &Path) -> Option<i64> {
    beside(&crate::http_dl::rules::card_root(folder)?).map(|(secs, nanos)| secs * 1000 + nanos / 1_000_000)
}

/// Watches on the roots of cards. A watch holds no file open, so Android doesn't end Maglev for it when a card goes.
#[cfg(any(target_os = "linux", target_os = "android"))]
mod mounts {
    use std::collections::HashMap;
    use std::ffi::CString;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    use std::path::{Path, PathBuf};

    use parking_lot::Mutex;

    #[derive(Default)]
    struct Card {
        /// The live watch and the device it was put on.
        watch: Option<(i32, u64)>,
        /// How many watches this root has had. A new one is a new stay, as nobody looked in between.
        placed: i64,
    }

    struct Watches {
        fd: OwnedFd,
        cards: HashMap<PathBuf, Card>,
    }

    static WATCHES: Mutex<Option<Watches>> = Mutex::new(None);

    /// The device of the card's root and the number of its watch. With the card out the device is 0. `None` when the root
    /// is there and can't be watched.
    pub fn watched(root: &Path) -> Option<(u64, i64)> {
        let mut all = WATCHES.lock();
        if all.is_none() {
            // SAFETY: the call takes no pointer. A descriptor it returns belongs to nobody else.
            let fd = unsafe { libc::inotify_init1(libc::IN_NONBLOCK | libc::IN_CLOEXEC) };
            if fd < 0 {
                return None;
            }
            // SAFETY: `fd` is open and owned here only.
            *all = Some(Watches { fd: unsafe { OwnedFd::from_raw_fd(fd) }, cards: HashMap::new() });
        }
        all.as_mut()?.look(root)
    }

    impl Watches {
        fn look(&mut self, root: &Path) -> Option<(u64, i64)> {
            self.drop_ended();
            let fd = self.fd.as_raw_fd();
            let card = self.cards.entry(root.to_path_buf()).or_default();
            let device = || std::fs::metadata(root).map(|m| m.dev()).unwrap_or(0);
            let now = device();
            // Another file system lies over the one that is watched, or the card is out.
            if let Some((watch, _)) = card.watch.filter(|(_, on)| *on != now) {
                forget(fd, watch);
                card.watch = None;
            }
            if now == 0 {
                return Some((0, card.placed));
            }
            if card.watch.is_none() {
                let path = CString::new(root.as_os_str().as_bytes()).ok()?;
                let what = libc::IN_MOVE_SELF | libc::IN_DELETE_SELF | libc::IN_ONLYDIR;
                // SAFETY: `path` ends in a zero byte and lives through the call.
                let watch = unsafe { libc::inotify_add_watch(fd, path.as_ptr(), what) };
                if watch < 0 {
                    return None;
                }
                card.placed += 1;
                // Read again: the watch may be on a card that came since. A card that goes now ends the watch.
                card.watch = Some((watch, device()));
            }
            card.watch.map(|(_, on)| (on, card.placed))
        }

        /// Forgets the watches whose file system or folder has gone.
        fn drop_ended(&mut self) {
            const HEAD: usize = std::mem::size_of::<libc::inotify_event>();
            let mut buf = [0u8; 4096];
            loop {
                // SAFETY: the kernel writes at most `buf.len()` bytes into `buf`.
                let read = unsafe { libc::read(self.fd.as_raw_fd(), buf.as_mut_ptr().cast(), buf.len()) };
                let Some(read) = usize::try_from(read).ok().filter(|n| *n >= HEAD) else { return };
                let mut at = 0;
                while at + HEAD <= read {
                    // SAFETY: `HEAD` bytes from `at` are inside what was read, and any bytes make a valid event.
                    let event = unsafe { std::ptr::read_unaligned(buf.as_ptr().add(at).cast::<libc::inotify_event>()) };
                    at += HEAD + event.len as usize;
                    // Every event asked for ends a watch. -1 says that some were lost.
                    for card in self.cards.values_mut() {
                        if card.watch.is_some_and(|(watch, _)| watch == event.wd || event.wd == -1) {
                            if let Some((watch, _)) = card.watch.take() {
                                forget(self.fd.as_raw_fd(), watch);
                            }
                        }
                    }
                }
            }
        }
    }

    /// Fails when the kernel has ended the watch itself, which is as good.
    fn forget(fd: i32, watch: i32) {
        // SAFETY: the call takes no pointer.
        unsafe { libc::inotify_rm_watch(fd, watch as _) };
    }
}

#[cfg(not(any(target_os = "linux", target_os = "android")))]
mod mounts {
    pub fn watched(_: &std::path::Path) -> Option<(u64, i64)> {
        None
    }
}

/// How long `must_wait_lately` keeps an answer. Each try is a file that Android's media library sees.
const KEPT: Duration = if cfg!(test) { Duration::ZERO } else { Duration::from_secs(5) };

/// `must_wait` for a pass that comes by every second.
pub fn must_wait_lately(folder: &Path) -> bool {
    static ANSWERS: Mutex<Vec<(PathBuf, Instant, bool)>> = Mutex::new(Vec::new());
    if !ACCESS_OFF.load(Ordering::SeqCst) || !needs_access(folder) {
        return false;
    }
    let mut answers = ANSWERS.lock();
    answers.retain(|(_, at, _)| at.elapsed() < KEPT);
    if let Some((_, _, waits)) = answers.iter().find(|(f, ..)| f == folder) {
        return *waits;
    }
    let waits = must_wait(folder);
    answers.push((folder.to_path_buf(), Instant::now(), waits));
    waits
}

/// The answer to a call that can't write in `folder`: the access, when that is the reason, else `other`.
pub fn refusal(folder: &Path, other: EngineError) -> EngineError {
    if must_wait(folder) {
        EngineError::new(ErrorCode::AllFilesAccessOff, ALL_FILES_ACCESS_OFF_MSG)
    } else {
        other
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    static SHARED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    pub(super) fn shared_root(folder: &Path) -> Option<PathBuf> {
        SHARED.lock().iter().find(|root| folder.starts_with(root)).cloned()
    }

    /// A folder that stands for the phone's shared storage. Closed, files that are there can still be read and written
    /// and a new one is refused, which is what Android does when the access is taken away.
    pub(crate) struct Shared(PathBuf);

    pub(crate) fn any_shared() -> bool {
        !SHARED.lock().is_empty()
    }

    impl Shared {
        pub(crate) fn new(dir: &Path) -> Self {
            SHARED.lock().push(dir.to_path_buf());
            Shared(dir.to_path_buf())
        }

        fn mode(dir: &Path, mode: u32) {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(mode)).unwrap();
        }

        /// False as root, who may write anywhere: there is nothing to test then.
        pub(crate) fn close(&self) -> bool {
            Self::mode(&self.0, 0o555);
            must_wait(&self.0)
        }

        pub(crate) fn open(&self) {
            Self::mode(&self.0, 0o755);
        }
    }

    impl Drop for Shared {
        fn drop(&mut self) {
            SHARED.lock().retain(|root| *root != self.0);
            if self.0.is_dir() { Self::mode(&self.0, 0o755); }
        }
    }

    static CARDS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    pub(crate) fn card_root(folder: &Path) -> Option<PathBuf> {
        CARDS.lock().iter().find(|root| folder.starts_with(root)).cloned()
    }

    /// A folder that stands for a card: pulled out, its own folder is gone with everything in it.
    pub(crate) struct Card(PathBuf);

    impl Card {
        pub(crate) fn new(dir: &Path) -> Self {
            std::fs::create_dir_all(dir).unwrap();
            CARDS.lock().push(dir.to_path_buf());
            Card(dir.to_path_buf())
        }

        pub(crate) fn pull(&self) {
            std::fs::rename(&self.0, self.0.with_extension("out")).unwrap();
        }

        pub(crate) fn put_back(&self) {
            std::fs::rename(self.0.with_extension("out"), &self.0).unwrap();
        }
    }

    impl Drop for Card {
        fn drop(&mut self) {
            CARDS.lock().retain(|root| *root != self.0);
        }
    }

    #[test]
    fn a_card_that_is_out_does_not_wait_for_the_access() {
        assert!(needs_access(Path::new("/storage/0A1B-2C3D/Films")));
        assert!(!must_wait(Path::new("/storage/0A1B-2C3D/Films/A")));
    }

    #[test]
    fn a_closed_folder_keeps_its_files_writable_and_refuses_new_ones() {
        let dir = std::env::temp_dir().join(format!("maglev-shared-closed-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("old"), b"1").unwrap();
        let shared = Shared::new(&dir);
        assert!(!must_wait_lately(&dir.join("A")));
        if shared.close() {
            assert!(must_wait_lately(&dir.join("A")));
            assert!(!waits(&dir, false), "refused for another reason: Android 10, or the access is on");
            std::fs::write(dir.join("old"), b"2").unwrap();
            assert!(std::fs::write(dir.join("new"), b"2").is_err());
            let other = || EngineError::new(ErrorCode::Permission, "x");
            assert_eq!(refusal(&dir, other()).code, ErrorCode::AllFilesAccessOff);
            shared.open();
            assert_eq!(refusal(&dir, other()).code, ErrorCode::Permission);
        }
        drop(shared);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_folders_android_closes_need_the_access() {
        for (path, needs) in [
            ("/storage/emulated/0/Download/Maglev/x", false),
            ("/storage/emulated/0/Documents", false),
            ("/storage/emulated/0/Android/data/com.maglev/files/Download/Staging", false),
            ("/storage/emulated/0/Torrents/x", true),
            ("/storage/emulated/0/Movies", true),
            ("/storage/self/primary/Torrents", true),
            ("/storage/1A2B-3C4D/download/x", false),
            ("/storage/1A2B-3C4D/Films", true),
            ("/storage/1A2B-3C4D", true),
            ("/data/user/0/com.maglev/files", false),
            ("relative/Torrents", false),
        ] {
            assert_eq!(needs_access(Path::new(path)), needs, "{path}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_refused_folder_is_told_apart_and_nothing_is_made() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("maglev-folder-access-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!write_refused(&dir.join("not/there")));
        assert!(!dir.join("not").exists());
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        // Root may write anywhere, so there is nothing to see then.
        if std::fs::write(dir.join("root"), b"").is_err() {
            assert!(write_refused(&dir.join("not/there")));
        }
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
