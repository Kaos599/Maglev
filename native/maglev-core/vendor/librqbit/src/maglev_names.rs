//! MAGLEV PATCH (hunk 38, see MAGLEV_PATCH.md): the names a torrent's files have on the disk, where these differ from the
//! torrent's own. A card can't hold every name a torrent can have. The names are given once, when the torrent comes to a
//! folder, and kept in the folder of the saved session. The torrent itself, its hash and what is shared stay as they are.
//!
//! One record holds the names for each folder the torrent was in. So the row of the saved session, which names the folder,
//! also chooses the names, and a move that a stop cuts off finds its files in either folder.

use std::{
    collections::BTreeMap,
    fs::File,
    io,
    path::{Component, Path, PathBuf},
};

use crate::file_info::FileInfo;

const RECORD: &str = "names.json";

/// The files whose name on the disk is not the torrent's, by index, with their path in the torrent's folder.
pub type Names = BTreeMap<usize, PathBuf>;

fn load(dir: &Path) -> io::Result<BTreeMap<String, Names>> {
    match std::fs::read(dir.join(RECORD)) {
        Ok(raw) => Ok(serde_json::from_slice(&raw)?),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(e),
    }
}

/// The names for a torrent in `folder`. Empty when they are the torrent's own. `dir`: `maglev_not_ours::dir_in`.
/// An error when nobody can say: the torrent's own names could then belong to somebody else's files.
pub fn read(dir: &Path, folder: &Path) -> io::Result<Names> {
    Ok(load(dir)?.into_iter().find(|(f, _)| Path::new(f) == folder).map(|(_, names)| names).unwrap_or_default())
}

/// Keeps the names for `folder`, next to those for other folders.
pub fn write(dir: &Path, folder: &Path, names: &Names) -> io::Result<()> {
    let mut all = load(dir)?;
    let before = all.len();
    all.retain(|f, _| Path::new(f) != folder);
    if names.is_empty() && all.len() == before {
        return Ok(());
    }
    if !names.is_empty() {
        all.insert(folder.to_string_lossy().into_owned(), names.clone());
    }
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join("names.json.tmp");
    let f = File::create(&tmp)?;
    serde_json::to_writer(&f, &all)?;
    f.sync_all()?;
    std::fs::rename(&tmp, dir.join(RECORD))
}

pub(crate) fn apply(files: &mut [FileInfo], names: &Names) -> anyhow::Result<()> {
    for (i, name) in names {
        let inside = name.components().all(|c| matches!(c, Component::Normal(_))) && name.file_name().is_some();
        let file = files.get_mut(*i).filter(|_| inside);
        file.ok_or_else(|| anyhow::anyhow!("the saved names are not this torrent's"))?.relative_filename = name.clone();
    }
    Ok(())
}
