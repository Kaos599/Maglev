//! `maglev-debrid.json`: the job records, written atomically before a locked function returns.
//!
//! A file that cannot be read is moved to `maglev-debrid.corrupt-<time>.json` (the newest three are kept) and the
//! store starts empty, the way `maglev-downloads.json` does. One unreadable job does not lose the others. The file
//! never holds a token, a direct link or a `requestdl` URL: `Job` has no field for any of them.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::machine::Job;
use super::Service;
use crate::meta::write_atomic;

pub const FILE: &str = "maglev-debrid.json";
const KEEP_BACKUPS: usize = 3;

#[derive(Serialize, Deserialize, Default)]
struct StoreFile {
    version: u32,
    jobs: Vec<Value>,
    #[serde(default)]
    lost_adds: Vec<Value>,
}

/// A create that got no answer and whose row the user has removed since. Until `until_ms` the service may still be
/// making the copy, so the same torrent added again on the same account waits for that moment before it looks.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LostAdd {
    pub service: Service,
    pub account_id: String,
    pub infohash: String,
    pub until_ms: i64,
}

pub struct Loaded {
    pub jobs: Vec<Job>,
    /// Entries that could not be read, as they were. They are written back on every save: a job this version cannot
    /// read (a newer one's, or a damaged one) may still hold an add that was sent, and its copy has to come off.
    pub kept: Vec<Value>,
    pub lost_adds: Vec<LostAdd>,
    /// How many entries that is.
    pub skipped: usize,
    /// The whole file was not JSON.
    pub unreadable: bool,
}

pub fn path_in(dir: &Path) -> PathBuf {
    dir.join(FILE)
}

/// Read the jobs. A missing file is an empty store.
pub fn parse(bytes: &[u8]) -> Loaded {
    let Ok(file) = serde_json::from_slice::<StoreFile>(bytes) else {
        return Loaded { jobs: Vec::new(), kept: Vec::new(), lost_adds: Vec::new(), skipped: 0, unreadable: true };
    };
    let mut jobs = Vec::new();
    let mut kept = Vec::new();
    for v in file.jobs {
        match serde_json::from_value::<Job>(v.clone()) {
            Ok(mut j) if !j.id.is_empty() => {
                // Old versions could infer ownership from a hash. Keep the reference
                // as history even if cancellation clears the active copy on restart.
                if v.get("creation_confirmed").is_none() && v["added_by_maglev"] == true && j.service_id.is_some() {
                    let receipt = super::machine::RetainedCopy {
                        account_id: j.premiumize_account.clone().or_else(|| j.account_id.clone()),
                        service_id: j.service_id.clone(),
                        spent: false,
                    };
                    if !j.retained_copies.contains(&receipt) {
                        j.retained_copies.push(receipt);
                    }
                }
                jobs.push(j);
            }
            _ => kept.push(v),
        }
    }
    let skipped = kept.len();
    let lost_adds = file.lost_adds.into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect();
    Loaded { jobs, kept, lost_adds, skipped, unreadable: false }
}

#[cfg(test)]
pub fn load(dir: &Path, now_secs: i64) -> (Vec<Job>, Vec<Value>, Vec<LostAdd>) {
    let (jobs, kept, lost_adds, _) = load_with_status(dir, now_secs);
    (jobs, kept, lost_adds)
}

/// Preserve the difference between no jobs and an unknown activity state for optional notices.
pub(super) fn load_with_status(dir: &Path, now_secs: i64) -> (Vec<Job>, Vec<Value>, Vec<LostAdd>, bool) {
    let bytes = match std::fs::read(path_in(dir)) {
        Ok(bytes) => bytes,
        Err(e) => return (Vec::new(), Vec::new(), Vec::new(), e.kind() != std::io::ErrorKind::NotFound),
    };
    let loaded = parse(&bytes);
    if loaded.unreadable || loaded.skipped > 0 {
        tracing::warn!("the debrid jobs file has unreadable entries; keeping a copy");
        let backup = dir.join(format!("maglev-debrid.corrupt-{now_secs}.json"));
        if loaded.unreadable {
            if std::fs::rename(path_in(dir), &backup).is_err() {
                let _ = std::fs::write(&backup, &bytes);
                let _ = std::fs::remove_file(path_in(dir));
            }
        } else {
            let _ = std::fs::write(&backup, &bytes);
        }
        prune_backups(dir);
    }
    (loaded.jobs, loaded.kept, loaded.lost_adds, loaded.unreadable || loaded.skipped > 0)
}

pub fn save(dir: &Path, jobs: &[&Job], kept: &[Value], lost_adds: &[LostAdd]) -> std::io::Result<()> {
    let mut all: Vec<Value> = jobs.iter().map(|j| serde_json::to_value(j)).collect::<Result<_, _>>().map_err(std::io::Error::other)?;
    all.extend(kept.iter().cloned());
    let file = serde_json::json!({ "version": 1, "jobs": all, "lost_adds": lost_adds });
    let bytes = serde_json::to_vec(&file).map_err(std::io::Error::other)?;
    write_atomic(&path_in(dir), &bytes)
}

fn prune_backups(dir: &Path) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut names: Vec<String> = rd
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("maglev-debrid.corrupt-"))
        .collect();
    names.sort();
    while names.len() > KEEP_BACKUPS {
        let old = names.remove(0);
        let _ = std::fs::remove_file(dir.join(old));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::debrid::Service;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("maglev-debrid-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn saves_and_loads_without_any_secret_field() {
        let d = tmp("roundtrip");
        let j = Job::new("dj_1".into(), Service::TorBox, "magnet:?xt=urn:btih:abc".into(), "abc".into(), 5);
        save(&d, &[&j], &[], &[]).unwrap();
        let text = std::fs::read_to_string(path_in(&d)).unwrap();
        assert!(!text.contains("token") && !text.contains("http"));
        let (back, _, _) = load(&d, 1);
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].id, "dj_1");
        assert_eq!(back[0].phase, j.phase);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn one_bad_entry_does_not_lose_the_others_and_a_copy_is_kept() {
        let d = tmp("partial");
        std::fs::write(
            path_in(&d),
            r#"{"version":1,"jobs":[{"id":"dj_ok","service":"alldebrid","phase":"ready"},{"id":"dj_bad","service":"nope"},{"x":1}]}"#,
        )
        .unwrap();
        let (jobs, kept, _) = load(&d, 42);
        assert_eq!(jobs.len(), 1);
        // The entries that could not be read are written back, not dropped.
        assert_eq!(kept.len(), 2);
        let jr = jobs[0].clone();
        save(&d, &[&jr], &kept, &[]).unwrap();
        assert!(std::fs::read_to_string(path_in(&d)).unwrap().contains("dj_bad"));
        assert_eq!(jobs[0].service, Service::AllDebrid);
        assert!(d.join("maglev-debrid.corrupt-42.json").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_file_that_is_not_json_is_moved_aside() {
        let d = tmp("corrupt");
        std::fs::write(path_in(&d), "not json").unwrap();
        assert!(load(&d, 7).0.is_empty());
        assert!(!path_in(&d).exists());
        assert!(d.join("maglev-debrid.corrupt-7.json").exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
