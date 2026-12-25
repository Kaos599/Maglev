//! Whether Android lets Maglev write in a folder a torrent already has.
//!
//! On Android 11 and later an app without access to all files can make files by path only inside Download and
//! Documents. When that access is taken away, a torrent's files in another folder may look gone. Opening the torrent
//! would then make them again, so this is asked before a session is restored.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// True for a folder in Android's shared storage where new files need access to all files.
pub fn needs_access(folder: &Path) -> bool {
    let Some(path) = folder.to_str() else { return false };
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    if parts.first() != Some(&"storage") || parts.len() < 2 {
        return false;
    }
    // /storage/emulated/<user>/... and /storage/self/primary/... name the phone, /storage/<card>/... a card.
    let top = if matches!(parts[1], "emulated" | "self") { 3 } else { 2 };
    match parts.get(top) {
        Some(name) => !["download", "documents", "android"].contains(&name.to_ascii_lowercase().as_str()),
        None => true,
    }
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

/// A folder that must wait. Only folders that need the access are tried, so others cost nothing at start.
pub fn must_wait(folder: &Path) -> bool {
    needs_access(folder) && write_refused(folder)
}

#[cfg(test)]
mod tests {
    use super::*;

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
