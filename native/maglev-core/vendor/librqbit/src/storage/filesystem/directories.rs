use std::{
    collections::HashMap,
    path::{Component, Path, PathBuf},
    sync::Arc,
};

use parking_lot::Mutex;

#[cfg(unix)]
use nix::{
    fcntl::{open, openat, AtFlags, OFlag},
    sys::stat::{fstat, fstatat, mkdirat, Mode},
    unistd::{unlinkat, UnlinkatFlags},
};

/// Shared by the live and paused file tables. A fresh session never guesses who
/// made an existing directory, even when its name is in the torrent.
#[derive(Debug)]
pub(super) struct Directories {
    root: PathBuf,
    created: Mutex<HashMap<PathBuf, (u64, u64)>>,
}

#[cfg(unix)]
fn flags() -> OFlag {
    // Traversal needs search permission. Listing a user's folder is unnecessary.
    #[cfg(any(target_os = "linux", target_os = "android"))]
    let access = OFlag::O_PATH;
    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    let access = OFlag::O_RDONLY;
    access | OFlag::O_DIRECTORY | OFlag::O_NOFOLLOW | OFlag::O_CLOEXEC
}

#[cfg(unix)]
fn member_error(error: nix::errno::Errno) -> anyhow::Error {
    super::MemberAccessDenied::classify(error.into())
}

impl Directories {
    pub fn new(root: PathBuf) -> Arc<Self> {
        Arc::new(Self { root, created: Mutex::default() })
    }

    #[cfg(unix)]
    pub fn prepare(&self, parent: &Path) -> anyhow::Result<()> {
        let relative = parent.strip_prefix(&self.root)?;
        std::fs::create_dir_all(&self.root).map_err(super::MemberAccessDenied::classify)?;
        if relative.as_os_str().is_empty() {
            return Ok(());
        }
        let mut current = open(&self.root, flags(), Mode::empty()).map_err(member_error)?;
        let mut path = PathBuf::new();
        for component in relative.components() {
            let Component::Normal(name) = component else { anyhow::bail!("invalid torrent folder") };
            path.push(name);
            current = match openat(&current, name, flags(), Mode::empty()) {
                Ok(fd) => fd,
                Err(nix::errno::Errno::ENOENT) => {
                    let made = match mkdirat(&current, name, Mode::from_bits_truncate(0o777)) {
                        Ok(()) => true,
                        Err(nix::errno::Errno::EEXIST) => false,
                        Err(e) => return Err(member_error(e)),
                    };
                    let fd = openat(&current, name, flags(), Mode::empty()).map_err(member_error)?;
                    if made {
                        let info = fstat(&fd).map_err(member_error)?;
                        self.created.lock().insert(path.clone(), (info.st_dev as u64, info.st_ino as u64));
                    }
                    fd
                }
                Err(e) => return Err(member_error(e)),
            };
        }
        Ok(())
    }

    #[cfg(not(unix))]
    pub fn prepare(&self, parent: &Path) -> anyhow::Result<()> {
        Ok(std::fs::create_dir_all(parent)?)
    }

    /// Called only after a real unlink. Removing an empty directory is best effort:
    /// a sibling or a concurrent new file must never turn a successful delete into a failure.
    #[cfg(unix)]
    pub fn prune(&self, file: &Path) {
        let mut created = self.created.lock();
        for path in file.ancestors().skip(1) {
            let Some(&identity) = created.get(path) else { break };
            let Some(name) = path.file_name() else { break };
            let Some(parent) = path.parent() else { break };
            let Ok(mut dir) = open(&self.root, flags(), Mode::empty()) else { break };
            for component in parent.components() {
                let Component::Normal(part) = component else { return };
                let Ok(next) = openat(&dir, part, flags(), Mode::empty()) else { return };
                dir = next;
            }
            let Ok(info) = fstatat(&dir, name, AtFlags::AT_SYMLINK_NOFOLLOW) else {
                created.remove(path);
                break;
            };
            if (info.st_dev as u64, info.st_ino as u64) != identity {
                created.remove(path);
                break;
            }
            if unlinkat(&dir, name, UnlinkatFlags::RemoveDir).is_err() {
                break;
            }
            created.remove(path);
        }
    }
}

#[cfg(all(test, unix))]
#[test]
fn denied_parent_is_a_member_access_error() -> anyhow::Result<()> {
    use std::fs::{set_permissions, Permissions};
    use std::os::unix::fs::PermissionsExt;

    let root = tempfile::tempdir()?;
    let dirs = Directories::new(root.path().to_owned());
    let denied = root.path().join("denied");
    std::fs::create_dir(&denied)?;
    set_permissions(&denied, Permissions::from_mode(0))?;
    let result = dirs.prepare(&denied.join("child"));
    set_permissions(&denied, Permissions::from_mode(0o700))?;
    // A privileged test runner can bypass mode bits.
    if let Err(error) = result {
        assert!(error.is::<super::MemberAccessDenied>());
    } else {
        use std::os::unix::fs::MetadataExt;
        assert_eq!(denied.metadata()?.uid(), 0);
    }
    Ok(())
}
