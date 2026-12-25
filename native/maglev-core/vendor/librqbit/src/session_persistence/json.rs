use std::{any::TypeId, collections::HashMap, path::PathBuf};

use crate::{
    api::TorrentIdOrHash,
    bitv::{BitV, DiskBackedBitV},
    bitv_factory::BitVFactory,
    session::TorrentId,
    spawn_utils::BlockingSpawner,
    storage::filesystem::FilesystemStorageFactory,
    torrent_state::ManagedTorrentHandle,
    type_aliases::BF,
};
use anyhow::{Context, bail};
use async_trait::async_trait;
use futures::{StreamExt, stream::BoxStream};
use itertools::Itertools;
use librqbit_core::Id20;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tracing::{debug, trace, warn};

use super::{SerializedTorrent, SessionPersistenceStore};

#[derive(Serialize, Deserialize, Default)]
struct SerializedSessionDatabase {
    torrents: HashMap<usize, SerializedTorrent>,
    // MAGLEV PATCH (hunk 34): the number of this save. A note of a removal counts for one save only.
    #[serde(default)]
    saves: u64,
    // The notes in the folder. The next save leaves their rows out itself, and they go after it.
    #[serde(skip)]
    notes: Vec<PathBuf>,
}

const NOTE_SUFFIX: &str = ".removed"; // MAGLEV PATCH (hunk 34)

// MAGLEV PATCH (hunk 34): no room left, on the storage or in the app's quota.
fn is_full(err: &anyhow::Error) -> bool {
    err.chain()
        .filter_map(|e| e.downcast_ref::<std::io::Error>())
        .any(|e| matches!(e.kind(), std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded))
}

pub struct JsonSessionPersistenceStore {
    output_folder: PathBuf,
    db_filename: PathBuf,
    db_content: tokio::sync::RwLock<SerializedSessionDatabase>,
    spawner: BlockingSpawner,
}

impl std::fmt::Debug for JsonSessionPersistenceStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "JSON database: {:?}", self.output_folder)
    }
}

impl JsonSessionPersistenceStore {
    pub async fn new(output_folder: PathBuf, spawner: BlockingSpawner) -> anyhow::Result<Self> {
        let db_filename = output_folder.join("session.json");
        tokio::fs::create_dir_all(&output_folder)
            .await
            .with_context(|| {
                format!("couldn't create directory {output_folder:?} for session storage")
            })?;

        let mut db: SerializedSessionDatabase = match tokio::fs::File::open(&db_filename).await {
            Ok(f) => {
                let mut buf = Vec::new();
                let mut rdr = tokio::io::BufReader::new(f);
                rdr.read_to_end(&mut buf).await?;

                serde_json::from_reader(&buf[..]).context("error deserializing session database")?
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Default::default(),
            Err(e) => {
                return Err(e).context(format!("error opening session file {db_filename:?}"));
            }
        };

        // MAGLEV PATCH (hunk 34)
        let mut store = Self {
            db_filename,
            output_folder,
            db_content: Default::default(),
            spawner,
        };
        store
            .spawner
            .block_in_place(|| store.apply_notes(&mut db))
            .context("error reading the notes of removed torrents")?;
        store.db_content = tokio::sync::RwLock::new(db);
        Ok(store)
    }

    // MAGLEV PATCH (hunk 34): leaves out the torrents that were removed while the session couldn't be saved. A note that
    // names another save is left from before that save, which has the truth.
    fn apply_notes(&self, db: &mut SerializedSessionDatabase) -> anyhow::Result<()> {
        for entry in std::fs::read_dir(&self.output_folder)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some((hash, save)) = name.strip_suffix(NOTE_SUFFIX).and_then(|n| n.rsplit_once('.')) else {
                continue;
            };
            let Ok(save) = save.parse::<u64>() else { continue };
            if save != db.saves {
                let _ = std::fs::remove_file(entry.path());
                continue;
            }
            db.torrents.retain(|_, t| format!("{:?}", t.info_hash) != hash);
            // Closed before it went: with it, the torrent added again would count pieces that were deleted.
            let _ = std::fs::remove_file(self.output_folder.join(format!("{hash}.bitv")));
            db.notes.push(entry.path());
        }
        if !db.notes.is_empty()
            && let Err(e) = self.flush(db)
        {
            debug!("the notes of removed torrents stay: {e:#}");
        }
        Ok(())
    }

    // MAGLEV PATCH (hunk 34): notes a removal without the room a save needs. The torrent's own file gets the note's name,
    // which takes no new block, and is emptied after that. Only a torrent without one needs a new, empty file.
    fn note_removal(&self, db: &mut SerializedSessionDatabase, info_hash: &Id20) -> bool {
        let note = self.output_folder.join(format!("{info_hash:?}.{}{NOTE_SUFFIX}", db.saves));
        let noted = std::fs::rename(self.torrent_bytes_filename(info_hash), &note).is_ok()
            || std::fs::rename(self.bitv_filename(info_hash), &note).is_ok()
            || std::fs::File::create(&note).is_ok();
        if noted {
            let _ = std::fs::File::create(&note);
            db.notes.push(note);
        }
        noted
    }

    fn delete_row(&self, db: &mut SerializedSessionDatabase, id: TorrentId, when_full: bool) -> anyhow::Result<()> {
        let t = db.torrents.remove(&id)
            .with_context(|| format!("error deleting: didn't find torrent id={id}"))?;
        // MAGLEV PATCH (hunk 34)
        let mut noted = false;
        if let Err(err) = self.flush(db) {
            noted = when_full && is_full(&err) && self.note_removal(db, &t.info_hash);
            if !noted {
                db.torrents.insert(id, t);
                return Err(err);
            }
        }
        // Finish private cleanup in this poll. The caller can now detach
        // without a cancellation point after the JSON row was removed.
        for tf in [
            self.torrent_bytes_filename(&t.info_hash),
            self.bitv_filename(&t.info_hash),
        ] {
            match std::fs::remove_file(&tf) {
                Ok(()) => debug!(filename=?tf, "removed"),
                Err(e) if noted && e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => warn!(error=?e, filename=?tf, "error removing"),
            }
        }
        // Those two can have made the room.
        if noted && let Err(e) = self.flush(db) {
            debug!("the session is saved again once there is room: {e:#}");
        }
        Ok(())
    }

    async fn to_hash(&self, id: TorrentIdOrHash) -> anyhow::Result<Id20> {
        match id {
            TorrentIdOrHash::Id(id) => self
                .db_content
                .read()
                .await
                .torrents
                .get(&id)
                .map(|v| *v.info_hash())
                .context("not found"),
            TorrentIdOrHash::Hash(h) => Ok(h),
        }
    }

    // Run under the database lock on a blocking thread. A cancellable file
    // operation could outlive the lock or skip the in-memory rollback.
    fn flush(&self, db_content: &mut SerializedSessionDatabase) -> anyhow::Result<()> {
        // MAGLEV PATCH (hunk 34): each save gets the next number, and only one that landed keeps it.
        db_content.saves += 1;
        if let Err(e) = self.write(db_content) {
            db_content.saves -= 1;
            return Err(e);
        }
        // Their rows are in no saved list any more. One that can't go names an older save.
        for note in std::mem::take(&mut db_content.notes) {
            let _ = std::fs::remove_file(note);
        }
        Ok(())
    }

    fn write(&self, db_content: &SerializedSessionDatabase) -> anyhow::Result<()> {
        let tmp_filename = self.db_filename.with_extension("json.tmp");
        let data = serde_json::to_vec(db_content).context("error serializing")?;
        if let Err(e) = std::fs::write(&tmp_filename, data) {
            // MAGLEV PATCH (hunk 34): half a file would keep the last free blocks.
            let _ = std::fs::File::create(&tmp_filename);
            return Err(e).with_context(|| format!("error writing {tmp_filename:?}"));
        }
        std::fs::rename(&tmp_filename, &self.db_filename)
            .context("error renaming persistence file")?;
        trace!(?tmp_filename, "wrote persistence");
        Ok(())
    }

    fn torrent_bytes_filename(&self, info_hash: &Id20) -> PathBuf {
        self.output_folder.join(format!("{info_hash:?}.torrent"))
    }

    fn bitv_filename(&self, info_hash: &Id20) -> PathBuf {
        self.output_folder.join(format!("{info_hash:?}.bitv"))
    }

    async fn update_db(
        &self,
        id: TorrentId,
        torrent: &ManagedTorrentHandle,
        write_torrent_file: bool,
    ) -> anyhow::Result<()> {
        if !torrent
            .shared
            .storage_factory
            .is_type_id(TypeId::of::<FilesystemStorageFactory>())
        {
            bail!("storages other than FilesystemStorageFactory are not supported");
        }

        let st = SerializedTorrent {
            trackers: torrent
                .shared()
                .trackers
                .iter()
                .map(|u| u.to_string())
                .collect(),
            info_hash: torrent.info_hash(),
            // we don't serialize this here, but to a file instead.
            torrent_bytes: Default::default(),
            only_files: torrent.only_files().clone(),
            is_paused: torrent.is_paused(),
            web_seeds: Some(torrent.web_seed_urls()),
            disable_web_seeds: torrent.web_seeds_disabled_for_torrent(),
            private_discovery: torrent.shared().options.private_discovery, // MAGLEV PATCH
            read_only_files: torrent.shared().options.read_only_files, // MAGLEV PATCH (hunk 35)
            output_folder: torrent.shared().options.output_folder.clone(),
        };

        let torrent_bytes = torrent
            .metadata
            .load()
            .as_ref()
            .map(|i| i.torrent_bytes.clone())
            .unwrap_or_default();

        // A new add has no previous sidecar to protect. A saved-row retry
        // must never truncate the only metadata that can restore that row.
        let writes_sidecar = write_torrent_file && !torrent_bytes.is_empty();
        let replaces_sidecar = writes_sidecar && self.db_content.read().await.torrents.contains_key(&id);
        if writes_sidecar && !replaces_sidecar {
            let torrent_bytes_file = self.torrent_bytes_filename(&torrent.info_hash());
            match tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&torrent_bytes_file)
                .await
            {
                Ok(mut f) => {
                    if let Err(e) = f.write_all(&torrent_bytes).await {
                        warn!(error=?e, file=?torrent_bytes_file, "error writing torrent bytes")
                    }
                }
                Err(e) => {
                    warn!(error=?e, file=?torrent_bytes_file, "error opening torrent bytes file")
                }
            }
        }

        let mut db = self.db_content.write().await;
        // A removed handle can finish a metadata update after its ID has been reused.
        // Only a new store may create a row, and neither write may replace another hash.
        match db.torrents.get(&id) {
            Some(current) if current.info_hash != st.info_hash => bail!("torrent ID changed owner"),
            None if !write_torrent_file => bail!("torrent was removed"),
            _ => {}
        }
        // A move can reuse both ID and hash. Check the live handle under the
        // JSON lock so a metadata update cannot race past the replacement store.
        if !write_torrent_file {
            let current = torrent.shared().session.upgrade()
                .and_then(|session| session.get(TorrentIdOrHash::Id(id)));
            if !current.is_some_and(|owner| std::sync::Arc::ptr_eq(&owner, torrent)) {
                bail!("torrent handle changed owner");
            }
        }
        self.spawner.block_in_place(|| {
            if replaces_sidecar {
                // The old and new metadata describe the same hash. A crash
                // before the JSON rename still leaves that hash restorable.
                let filename = self.torrent_bytes_filename(&st.info_hash);
                let tmp = filename.with_extension("torrent.tmp");
                std::fs::write(&tmp, &torrent_bytes).context("writing replacement torrent metadata")?;
                std::fs::rename(&tmp, &filename).context("installing replacement torrent metadata")?;
            }
            let previous = db.torrents.insert(id, st);
            if let Err(err) = self.flush(&mut db) {
                if let Some(old) = previous {
                    db.torrents.insert(id, old);
                } else {
                    db.torrents.remove(&id);
                }
                return Err(err);
            }
            Ok(())
        })
    }
}

#[async_trait::async_trait]
impl BitVFactory for JsonSessionPersistenceStore {
    async fn load(&self, id: TorrentIdOrHash) -> anyhow::Result<Option<Box<dyn BitV>>> {
        let h = self.to_hash(id).await?;
        let filename = self.bitv_filename(&h);
        match DiskBackedBitV::new(filename, self.spawner.clone()).await {
            Ok(bitv) => Ok(Some(bitv.into_dyn())),
            Err(e) => {
                if let Some(e) = e.downcast_ref::<std::io::Error>()
                    && matches!(e.kind(), std::io::ErrorKind::NotFound)
                {
                    return Ok(None);
                }
                return Err(e);
            }
        }
    }

    async fn clear(&self, id: TorrentIdOrHash) -> anyhow::Result<()> {
        let h = self.to_hash(id).await?;
        let filename = self.bitv_filename(&h);
        // No pending unlink can outlive a cancelled Recheck and erase the
        // bitfield written by its next attempt.
        self.spawner.block_in_place(|| std::fs::remove_file(&filename))
            .with_context(|| format!("error removing {filename:?}"))
    }

    async fn store_initial_check(
        &self,
        id: TorrentIdOrHash,
        b: BF,
    ) -> anyhow::Result<Box<dyn BitV>> {
        let h = self.to_hash(id).await?;
        let filename = self.bitv_filename(&h);
        let tmp_filename = format!("{}.tmp", filename.to_str().context("bug")?);
        let mut dst = tokio::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp_filename)
            .await
            .with_context(|| format!("error opening {filename:?}"))?;
        tokio::io::copy(&mut b.as_raw_slice(), &mut dst)
            .await
            .context("error writing bitslice to {filename:?}")?;
        tokio::fs::rename(&tmp_filename, &filename)
            .await
            .with_context(|| format!("error renaming {tmp_filename:?} to {filename:?}"))?;
        trace!(?filename, "stored initial check bitfield");
        Ok(DiskBackedBitV::new(filename.clone(), self.spawner.clone())
            .await
            .with_context(|| format!("error constructing MmapBitV from file {filename:?}"))?
            .into_dyn())
    }
}

#[async_trait]
impl SessionPersistenceStore for JsonSessionPersistenceStore {
    // MAGLEV PATCH (hunk 36)
    fn maglev_not_ours_dir(&self, info_hash: &Id20) -> Option<PathBuf> {
        Some(crate::maglev_not_ours::dir_in(&self.output_folder, &info_hash.as_string()))
    }

    async fn next_id(&self) -> anyhow::Result<TorrentId> {
        Ok(self
            .db_content
            .read()
            .await
            .torrents
            .keys()
            .copied()
            .max()
            .map(|max| max + 1)
            .unwrap_or(0))
    }

    async fn delete(&self, id: TorrentId) -> anyhow::Result<()> {
        debug!(?id, "attempting to delete");
        let mut db = self.db_content.write().await;
        self.spawner.block_in_place(|| self.delete_row(&mut db, id, false))
    }

    // MAGLEV PATCH (hunk 34)
    async fn delete_when_full(&self, id: TorrentId) -> anyhow::Result<()> {
        debug!(?id, "attempting to delete, also without room to save");
        let mut db = self.db_content.write().await;
        self.spawner.block_in_place(|| self.delete_row(&mut db, id, true))
    }

    async fn get(&self, id: TorrentId) -> anyhow::Result<SerializedTorrent> {
        let mut st = self
            .db_content
            .read()
            .await
            .torrents
            .get(&id)
            .cloned()
            .context("no torrent found")?;
        let mut buf = Vec::new();
        let torrent_bytes_filename = self.torrent_bytes_filename(&st.info_hash);
        let mut torrent_bytes_file = match tokio::fs::File::open(&torrent_bytes_filename).await {
            Ok(f) => f,
            Err(e) => {
                warn!(error=?e, filename=?torrent_bytes_filename, "error opening torrent bytes file");
                return Ok(st);
            }
        };
        if let Err(e) = torrent_bytes_file.read_to_end(&mut buf).await {
            warn!(error=?e, filename=?torrent_bytes_filename, "error reading torrent bytes file");
        } else {
            st.torrent_bytes = buf.into();
        }
        return Ok(st);
    }

    async fn stream_all(
        &self,
    ) -> anyhow::Result<BoxStream<'_, anyhow::Result<(TorrentId, SerializedTorrent)>>> {
        let all_ids = self
            .db_content
            .read()
            .await
            .torrents
            .keys()
            .copied()
            .collect_vec();
        Ok(futures::stream::iter(all_ids)
            .then(move |id| async move { self.get(id).await.map(move |st| (id, st)) })
            .boxed())
    }

    async fn store(&self, id: TorrentId, torrent: &ManagedTorrentHandle) -> anyhow::Result<()> {
        self.update_db(id, torrent, true).await
    }

    async fn update_metadata(
        &self,
        id: TorrentId,
        torrent: &ManagedTorrentHandle,
    ) -> anyhow::Result<()> {
        self.update_db(id, torrent, false).await
    }
}
