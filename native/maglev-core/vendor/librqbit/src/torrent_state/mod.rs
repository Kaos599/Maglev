pub mod initializing;
pub mod live;
pub mod paused;
pub mod stats;
mod streaming;
pub mod utils;

use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::Weak;
use std::sync::atomic::Ordering;
use std::time::Duration;

use anyhow::Context;
use anyhow::bail;
use arc_swap::ArcSwapOption;
use buffers::ByteBufOwned;
use bytes::Bytes;
use futures::FutureExt;
use futures::future::BoxFuture;
use librqbit_core::hash_id::Id20;
use librqbit_core::lengths::Lengths;

use librqbit_core::spawn_utils::spawn_with_cancel;
use librqbit_core::torrent_metainfo::ValidatedTorrentMetaV1Info;
pub use live::*;
use parking_lot::RwLock;

use tokio::sync::Notify;
use tokio::time::timeout;
use tokio_stream::StreamExt;
use tokio_util::sync::CancellationToken;
use tracing::debug;
use tracing::debug_span;
use tracing::trace;
use tracing::warn;

use crate::Session;
use crate::chunk_tracker::ChunkTracker;
use crate::file_info::FileInfo;
use crate::file_ops::{FileOps, files_in_piece};
use crate::limits::LimitsConfig;
use crate::session::TorrentId;
use crate::spawn_utils::BlockingSpawner;
use crate::storage::{BoxStorageFactory, StaleSelectedFile};
use crate::stream_connect::StreamConnector;
use crate::torrent_state::stats::LiveStats;
use crate::type_aliases::FileInfos;
use crate::type_aliases::PeerStream;

use initializing::TorrentStateInitializing;

use self::paused::TorrentStatePaused;
pub use self::stats::{TorrentStats, TorrentStatsState};
pub use self::streaming::FileStream;

// State machine transitions.
//
// - error -> initializing
// - initializing -> paused
// - paused -> live
// - live -> paused
//
// - initializing -> error
// - live -> error
pub enum ManagedTorrentState {
    Initializing(Arc<TorrentStateInitializing>),
    Paused(TorrentStatePaused),
    Live(Arc<TorrentStateLive>),
    Error(anyhow::Error),

    // This is used when swapping between states, outside world should never see it.
    None,
}

impl ManagedTorrentState {
    pub fn name(&self) -> &'static str {
        match self {
            ManagedTorrentState::Initializing(_) => "initializing",
            ManagedTorrentState::Paused(_) => "paused",
            ManagedTorrentState::Live(_) => "live",
            ManagedTorrentState::Error(_) => "error",
            ManagedTorrentState::None => "<invalid: none>",
        }
    }

    fn assert_paused(self) -> TorrentStatePaused {
        match self {
            Self::Paused(paused) => paused,
            _ => panic!("Expected paused state"),
        }
    }

    pub(crate) fn take(&mut self) -> Self {
        std::mem::replace(self, Self::None)
    }
}

pub(crate) struct ManagedTorrentLocked {
    // The torrent might not be in "paused" state technically,
    // but the intention might be for it to stay paused.
    //
    // This should change only on "unpause".
    pub(crate) paused: bool,
    /// Blocks resume and file selection changes until checked removal settles.
    pub(crate) notice_removal: bool,
    /// Detached file versions from a failed live transfer. No open handles.
    pub(crate) failed_files: Option<crate::type_aliases::FileStorage>,
    pub(crate) state: ManagedTorrentState,
    pub(crate) only_files: Option<Vec<usize>>,
}

#[derive(Default)]
pub(crate) struct ManagedTorrentOptions {
    pub force_tracker_interval: Option<Duration>,
    pub peer_connect_timeout: Option<Duration>,
    pub peer_read_write_timeout: Option<Duration>,
    pub peer_max_request_window: Option<usize>,
    pub allow_overwrite: bool,
    /// MAGLEV PATCH (hunk 27): see `AddTorrentOptions::keep_missing_files`.
    pub keep_missing_files: bool,
    /// MAGLEV PATCH: see `AddTorrentOptions::private_discovery`.
    pub private_discovery: bool,
    /// MAGLEV PATCH (hunk 35): see `AddTorrentOptions::read_only_files`.
    pub read_only_files: bool,
    pub output_folder: PathBuf,
    pub ratelimits: LimitsConfig,
    pub initial_peers: Vec<SocketAddr>,
    pub peer_limit: Option<usize>,
    #[cfg(feature = "disable-upload")]
    pub _disable_upload: bool,
}

impl ManagedTorrentOptions {
    #[cfg(feature = "disable-upload")]
    pub fn disable_upload(&self) -> bool {
        self._disable_upload
    }

    #[cfg(not(feature = "disable-upload"))]
    pub const fn disable_upload(&self) -> bool {
        false
    }
}

// Torrent bencodee "info" + some precomputed fields based on it for frequent access.
pub struct TorrentMetadata {
    pub info: ValidatedTorrentMetaV1Info<ByteBufOwned>,
    pub torrent_bytes: Bytes,
    pub info_bytes: Bytes,
    pub file_infos: FileInfos,
}

impl TorrentMetadata {
    /// Initial checking resizes included files. Neither restore nor retry may cut a longer file.
    pub(crate) fn check_member_lengths(&self, folder: &Path, only: Option<&[usize]>) -> anyhow::Result<()> {
        let selected = only.map(|v| v.iter().copied().collect::<HashSet<_>>());
        for (idx, file) in self.file_infos.iter().enumerate() {
            if file.attrs.padding || selected.as_ref().is_some_and(|ids| !ids.contains(&idx)) {
                continue;
            }
            match std::fs::metadata(folder.join(&file.relative_filename)) {
                Ok(m) if m.is_file() && m.len() > file.len => {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::FileTooLarge, "saved file exceeds torrent length",
                    ).into());
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(crate::storage::filesystem::MemberAccessDenied::classify(e)),
            }
        }
        Ok(())
    }

    pub(crate) fn new(
        info: ValidatedTorrentMetaV1Info<ByteBufOwned>,
        torrent_bytes: Bytes,
        info_bytes: Bytes,
    ) -> anyhow::Result<Self> {
        let file_infos = info
            .iter_file_details_ext()
            .map(|fd| {
                Ok::<_, anyhow::Error>(FileInfo {
                    relative_filename: fd.details.filename.to_pathbuf(),
                    offset_in_torrent: fd.offset,
                    piece_range: fd.pieces,
                    len: fd.details.len,
                    attrs: fd.details.attrs(),
                })
            })
            .collect::<anyhow::Result<Vec<FileInfo>>>()?;

        Ok(Self {
            info,
            torrent_bytes,
            info_bytes,
            file_infos,
        })
    }

    pub fn lengths(&self) -> &Lengths {
        self.info.lengths()
    }
}

/// Common information about torrent shared among all possible states.
///
// The reason it's not inlined into ManagedTorrent is to break the Arc cycle:
// ManagedTorrent contains the current torrent state, which in turn needs access to a bunch
// of stuff, but it shouldn't access the state.
pub struct ManagedTorrentShared {
    pub id: TorrentId,
    pub info_hash: Id20,
    pub(crate) spawner: BlockingSpawner,
    pub trackers: HashSet<url::Url>,
    pub peer_id: Id20,
    pub span: tracing::Span,
    pub(crate) options: ManagedTorrentOptions,
    pub(crate) connector: Arc<StreamConnector>,
    pub(crate) storage_factory: BoxStorageFactory,
    pub(crate) session: Weak<Session>,

    // "dn" from magnet link
    pub(crate) magnet_name: Option<String>,

    pub(crate) client_name_and_version: String,

    // MAGLEV PATCH: user-chosen download order of file indices (see MAGLEV_PATCH.md).
    // Read when the torrent goes live; None means "keep the default sort by file name".
    pub(crate) file_priority_order: parking_lot::Mutex<Option<Vec<usize>>>,

    // MAGLEV PATCH: per-torrent speed limits chosen by the user (see MAGLEV_PATCH.md).
    // Read when the torrent goes live; None means "use `options.ratelimits`".
    pub(crate) ratelimits_override: parking_lot::Mutex<Option<LimitsConfig>>,

    // MAGLEV PATCH (hunk 33, "Stop when done"): once every selected piece is in, no piece data is sent to any peer.
    // Read on every chunk the writer sends, so it holds from the finishing piece on, whatever the embedder's
    // own planning loop is doing.
    pub(crate) maglev_no_seed: std::sync::atomic::AtomicBool,

    // MAGLEV PATCH: scoped to this admission, including across pause/resume.
    pub(crate) maglev_verified: Option<crate::session::VerifiedCallbacks>,

    /// The web seeds (BEP 19) of the torrent.
    pub(crate) web_seeds: crate::webseed::WebSeeds, // MAGLEV PATCH (webseed backport)
    // MAGLEV PATCH (T1): tracker list edited by the user (see MAGLEV_PATCH.md).
    // `trackers` above never changes; `None` here means "use `trackers`".
    pub(crate) trackers_override: parking_lot::Mutex<Option<HashSet<url::Url>>>,
    // MAGLEV PATCH (hunk 25): the include set the next storage `init` opens files for. Set just before
    // `create_and_init` (`Session::add_torrent`, and the restart from the error state in `start`).
    // `None` means every file.
    pub(crate) init_only_files: parking_lot::Mutex<Option<Vec<usize>>>,
}

impl ManagedTorrentShared {
    pub(crate) fn client_name_and_version(&self) -> &str {
        &self.client_name_and_version
    }

    /// MAGLEV PATCH: true when the metadata says private, or the torrent was added with a restriction the metadata lacks.
    pub(crate) fn is_private(&self, metadata: &TorrentMetadata) -> bool {
        self.options.private_discovery || metadata.info.info().private
    }
}

pub struct ManagedTorrent {
    // Static torrent configuration that doesn't change.
    pub shared: Arc<ManagedTorrentShared>,
    // Torrent metadata. Maybe be None when the magnet is resolving (not implemented yet)
    pub metadata: ArcSwapOption<TorrentMetadata>,
    pub(crate) state_change_notify: Notify,
    pub(crate) locked: RwLock<ManagedTorrentLocked>,
}

impl ManagedTorrent {
    pub fn id(&self) -> TorrentId {
        self.shared.id
    }

    pub fn name(&self) -> Option<String> {
        if let Some(m) = &*self.metadata.load() {
            return m
                .info
                .name()
                .map(|n| n.into_owned())
                .or_else(|| self.shared.magnet_name.clone());
        }
        self.shared.magnet_name.clone()
    }

    pub fn shared(&self) -> &ManagedTorrentShared {
        &self.shared
    }

    /// The resolved on-disk folder this torrent's files are written under.
    pub fn output_folder(&self) -> &Path {
        &self.shared.options.output_folder
    }

    /// MAGLEV PATCH (hunk 35): see `AddTorrentOptions::read_only_files`.
    pub fn maglev_read_only(&self) -> bool {
        self.shared.options.read_only_files
    }

    /// MAGLEV PATCH: true when this torrent may use only its own tracker, because its metadata says so or because it was
    /// added with `AddTorrentOptions::private_discovery`. None while neither is known.
    pub fn maglev_private(&self) -> Option<bool> {
        let metadata = self.metadata.load();
        match metadata.as_ref() {
            Some(m) => Some(self.shared.is_private(m)),
            None => self.shared.options.private_discovery.then_some(true),
        }
    }

    pub fn with_metadata<R>(
        &self,
        mut f: impl FnMut(&Arc<TorrentMetadata>) -> R,
    ) -> anyhow::Result<R> {
        let r = self.metadata.load();
        let r = r.as_ref().context("torrent is not resolved")?;
        Ok(f(r))
    }

    pub fn info_hash(&self) -> Id20 {
        self.shared.info_hash
    }

    pub fn only_files(&self) -> Option<Vec<usize>> {
        self.locked.read().only_files.clone()
    }

    /// MAGLEV PATCH: sets the order in which files are downloaded (file indices, most urgent first).
    ///
    /// Indices that are out of range or repeated are ignored, and files missing from `order` are
    /// tried after the listed ones, in index order. The order is stored so that it also applies the
    /// next time the torrent goes live (after pause, or after initializing); if the torrent is live
    /// now, the live list is replaced at once.
    pub fn set_file_priority_order(&self, order: Vec<usize>) {
        *self.shared.file_priority_order.lock() = Some(order.clone());
        if let Some(live) = self.live() {
            live.set_file_priority_order(order);
        }
    }

    /// MAGLEV PATCH: sets this torrent's own speed limits (`None` = no per-torrent limit in that direction).
    ///
    /// The limits are stored so that they also apply the next time the torrent goes live (after pause,
    /// or after initializing); if the torrent is live now, its limiter is updated at once. The session
    /// limits (`Session::ratelimits`) still apply on top of these.
    pub fn set_ratelimits(&self, cfg: LimitsConfig) {
        *self.shared.ratelimits_override.lock() = Some(cfg);
        if let Some(live) = self.live() {
            live.set_ratelimits(cfg);
        }
    }

    /// MAGLEV PATCH (hunk 33): `true` stops all upload of this torrent once it is finished: no peer is unchoked
    /// after that, piece requests are dropped, and chunks already queued are not written. Downloading is untouched.
    pub fn set_maglev_no_seed(&self, on: bool) {
        self.shared.maglev_no_seed.store(on, Ordering::Release);
    }

    /// MAGLEV PATCH (hunk 33): the value `set_maglev_no_seed` last stored.
    pub fn maglev_no_seed(&self) -> bool {
        self.shared.maglev_no_seed.load(Ordering::Acquire)
    }

    /// MAGLEV PATCH (T3): the announce URLs this torrent uses now, sorted. It is the edited list when
    /// `set_trackers` was called, otherwise the list the torrent was added with.
    pub fn trackers(&self) -> Vec<String> {
        let mut v: Vec<String> = match &*self.shared.trackers_override.lock() {
            Some(set) => set.iter().map(|u| u.to_string()).collect(),
            None => self.shared.trackers.iter().map(|u| u.to_string()).collect(),
        };
        v.sort();
        v
    }

    /// MAGLEV PATCH (T3): replaces the announce URLs. Entries that do not parse as URLs are dropped.
    ///
    /// The new list is read by `Session::make_peer_rx_managed_torrent` (T4), which runs each time the
    /// torrent is started or unpaused. A torrent that is live keeps announcing to the old list until it
    /// is paused and unpaused; the caller does that when it wants the change to take effect at once.
    pub fn set_trackers(&self, urls: Vec<String>) {
        let set: HashSet<url::Url> = urls
            .iter()
            .filter_map(|u| url::Url::parse(u).ok())
            .collect();
        *self.shared.trackers_override.lock() = Some(set);
    }

    /// MAGLEV PATCH (hunk 25, see MAGLEV_PATCH.md): drops the open handle of file `idx`, so the next
    /// write re-opens (re-creates) it by path. Works while the torrent is initializing, paused or live;
    /// in any other state there is no storage and it does nothing.
    pub fn close_file(&self, idx: usize) -> anyhow::Result<()> {
        let g = self.locked.read();
        match &g.state {
            ManagedTorrentState::Initializing(i) => i.files.close_file(idx),
            ManagedTorrentState::Paused(p) => p.files.close_file(idx),
            ManagedTorrentState::Live(l) => l.files.close_file(idx),
            ManagedTorrentState::Error(_) | ManagedTorrentState::None => Ok(()),
        }
    }

    pub fn with_state<R>(&self, f: impl FnOnce(&ManagedTorrentState) -> R) -> R {
        f(&self.locked.read().state)
    }

    pub(crate) fn with_state_mut<R>(&self, f: impl FnOnce(&mut ManagedTorrentState) -> R) -> R {
        f(&mut self.locked.write().state)
    }

    pub(crate) fn with_chunk_tracker<R>(
        &self,
        f: impl FnOnce(&ChunkTracker) -> R,
    ) -> anyhow::Result<R> {
        let g = self.locked.read();
        match &g.state {
            ManagedTorrentState::Paused(p) => Ok(f(&p.chunk_tracker)),
            ManagedTorrentState::Live(l) => Ok(f(l
                .lock_read("chunk_tracker")
                .get_chunks()
                .context("error getting chunks")?)),
            _ => bail!("no chunk tracker, torrent neither paused nor live"),
        }
    }

    /// Get the live state if the torrent is live.
    pub fn live(&self) -> Option<Arc<TorrentStateLive>> {
        let g = self.locked.read();
        match &g.state {
            ManagedTorrentState::Live(live) => Some(live.clone()),
            _ => None,
        }
    }

    // Get live torrent but wait a bit until it's initialized if it is
    pub(crate) async fn live_wait_initializing(
        &self,
        duration: Duration,
    ) -> Option<Arc<TorrentStateLive>> {
        timeout(duration, self.wait_until_initialized())
            .await
            .ok()?
            .ok()?;
        self.live()
    }

    fn stop_with_error(&self, error: anyhow::Error, origin: &Arc<TorrentStateLive>) {
        let mut g = self.locked.write();
        // A queued error can arrive after pause, removal or a later resume.
        if !matches!(&g.state, ManagedTorrentState::Live(live) if Arc::ptr_eq(live, origin)) {
            return;
        }
        g.failed_files = match origin.pause() {
            Ok(paused) => paused.files.detach_after_failure().then_some(paused.files),
            Err(err) => {
                warn!(id = self.shared.id, "error stopping failed torrent: {err:#}");
                None
            }
        };
        g.state = ManagedTorrentState::Error(error);
        self.state_change_notify.notify_waiters();
    }

    /// peer_rx: the peer stream. If start_paused=false, must be set.
    /// start_paused: if set, the torrent will initialize (check file integrity), but will not start
    pub(crate) fn start(
        self: &Arc<Self>,
        peer_rx: Option<PeerStream>,
        start_paused: bool,
    ) -> anyhow::Result<()> {
        fn _start<'a>(
            t: &'a Arc<ManagedTorrent>,
            peer_rx: Option<PeerStream>,
            start_paused: bool,
            session: Arc<Session>,
            g: Option<parking_lot::RwLockWriteGuard<'a, ManagedTorrentLocked>>,
            token: CancellationToken,
        ) -> anyhow::Result<()> {
            let mut g = g.unwrap_or_else(|| t.locked.write());
            if g.notice_removal {
                bail!("torrent is being removed");
            }

            match &g.state {
                ManagedTorrentState::Live(_) => {
                    bail!("torrent is already live");
                }
                ManagedTorrentState::Initializing(init) => {
                    let init = init.clone();
                    init.clear_pause_request();
                    if !init.try_start_check() {
                        return Ok(());
                    }

                    let t = t.clone();
                    let span = t.shared().span.clone();
                    let token = token.clone();

                    spawn_with_cancel(
                        debug_span!(parent: span.clone(), "initialize_and_start"),
                        "initialize_and_start",
                        token.clone(),
                        async move {
                            let concurrent_init_semaphore =
                                session.concurrent_initialize_semaphore.clone();
                            let _permit = concurrent_init_semaphore
                                .acquire()
                                .await
                                .context("bug: concurrent init semaphore was closed")?;

                            let check_result = init.check().await;
                            let mut g = t.locked.write();
                            init.finish_check();
                            if !matches!(&g.state, ManagedTorrentState::Initializing(current) if Arc::ptr_eq(current, &init)) {
                                return Ok(());
                            }

                            match check_result {
                                Ok(paused) => {
                                    g.failed_files = None;
                                    // MAGLEV PATCH: use the completed check, never progress bytes.
                                    // No peer writer can race the check decision before _start.
                                    if let Some(checked) = t.shared().maglev_verified.as_ref()
                                        .and_then(|hooks| hooks.checked.as_ref())
                                    {
                                        let selected = paused.hns();
                                        checked(selected.total() > 0 && selected.finished());
                                    }
                                    g.state = ManagedTorrentState::Paused(paused);
                                    t.state_change_notify.notify_waiters();
                                    _start(&t, peer_rx, start_paused, session, Some(g), token)
                                }
                                Err(err) => {
                                    if init.is_pause_requested() {
                                        debug!("initial check paused");
                                        t.state_change_notify.notify_waiters();
                                        return Ok(());
                                    }

                                    let result = anyhow::anyhow!("{:?}", err);
                                    // Close tentative descriptors before publishing Error. Keep the
                                    // detached receipts, including any exclusive retry creations.
                                    if g.failed_files.is_some() {
                                        init.files.detach_after_failure();
                                    }
                                    g.state = ManagedTorrentState::Error(err);
                                    t.state_change_notify.notify_waiters();
                                    Err(result)
                                }
                            }
                        },
                    );
                    Ok(())
                }
                ManagedTorrentState::Paused(_) => {
                    if start_paused {
                        return Ok(());
                    }
                    let paused = g.state.take().assert_paused();
                    let (tx, rx) = tokio::sync::oneshot::channel();
                    let live = TorrentStateLive::new(paused, tx, token.clone())?;
                    g.state = ManagedTorrentState::Live(live.clone());
                    t.state_change_notify.notify_waiters();

                    spawn_fatal_errors_receiver(t, Arc::downgrade(&live), rx, token);
                    if let Some(peer_rx) = peer_rx {
                        spawn_peer_adder(&live, peer_rx);
                    }
                    Ok(())
                }
                ManagedTorrentState::Error(_) => {
                    let metadata = t.metadata.load_full().expect("TODO");
                    metadata.check_member_lengths(t.output_folder(), g.only_files.as_deref())?;
                    *t.shared.init_only_files.lock() = g.only_files.clone(); // MAGLEV PATCH (hunk 25)
                    let files = match g.failed_files.as_ref() {
                        Some(prior) => prior.open_retry(t.shared(), &metadata)?,
                        None => t.shared.storage_factory.create_and_init(t.shared(), &metadata)?,
                    };
                    let initializing = Arc::new(TorrentStateInitializing::new(
                        t.shared.clone(),
                        metadata.clone(),
                        g.only_files.clone(),
                        files,
                        true,
                    ));
                    g.state = ManagedTorrentState::Initializing(initializing.clone());
                    t.state_change_notify.notify_waiters();

                    // Recurse.
                    _start(t, peer_rx, start_paused, session, Some(g), token)
                }
                ManagedTorrentState::None => bail!("bug: torrent is in empty state"),
            }
        }

        let session = self
            .shared
            .session
            .upgrade()
            .context("session is dead, cannot start torrent")?;
        let mut g = self.locked.write();
        g.paused = start_paused;
        let cancellation_token = session.cancellation_token().child_token();

        _start(
            self,
            peer_rx,
            start_paused,
            session,
            Some(g),
            cancellation_token,
        )
    }

    pub fn is_paused(&self) -> bool {
        self.locked.read().paused
    }

    /// Pause the torrent if it's live.
    pub(crate) fn pause(&self) -> anyhow::Result<()> {
        let mut g = self.locked.write();
        match &g.state {
            ManagedTorrentState::Live(live) => {
                let paused = live.pause()?;
                g.state = ManagedTorrentState::Paused(paused);
                g.paused = true;
                self.state_change_notify.notify_waiters();
                Ok(())
            }
            ManagedTorrentState::Initializing(init) => {
                let init = init.clone();
                g.paused = true;
                init.request_pause();
                self.state_change_notify.notify_waiters();
                Ok(())
            }
            ManagedTorrentState::Paused(_) => {
                bail!("torrent is already paused");
            }
            ManagedTorrentState::Error(_) => {
                bail!("can't pause torrent in error state")
            }
            ManagedTorrentState::None => bail!("bug: torrent is in empty state"),
        }
    }

    /// Check the entire included set before revoking the instance. Keep the selection
    /// fixed through the session commit without holding the state lock across an await.
    pub(crate) fn freeze_file_removal(&self, keep: &std::collections::HashSet<usize>) -> anyhow::Result<(NoticeRemoval<'_>, Vec<usize>)> {
        let metadata = self.metadata.load_full().ok_or(StaleSelectedFile)?;
        let mut g = self.locked.write();
        let files = Self::removal_storage(&g)?;
        let included = Self::removal_files(&metadata, g.only_files.clone(), keep)?;
        for &index in &included {
            files.check_selected_file(index, &metadata.file_infos[index].relative_filename)?;
        }
        g.notice_removal = true;
        Ok((NoticeRemoval(self), included))
    }

    fn removal_storage(g: &ManagedTorrentLocked) -> anyhow::Result<&crate::type_aliases::FileStorage> {
        match &g.state {
            ManagedTorrentState::Paused(paused) => Ok(&paused.files),
            ManagedTorrentState::Live(live) => Ok(&live.files),
            ManagedTorrentState::Error(_) => Ok(g.failed_files.as_ref().ok_or(StaleSelectedFile)?),
            _ => Err(StaleSelectedFile.into()),
        }
    }

    /// The chosen files in order, or every file when `only` is None, without padding and those to keep.
    fn removal_files(
        metadata: &TorrentMetadata, only: Option<Vec<usize>>, keep: &HashSet<usize>,
    ) -> anyhow::Result<Vec<usize>> {
        let mut files = only.unwrap_or_else(|| (0..metadata.file_infos.len()).collect());
        files.sort_unstable();
        files.dedup();
        if files.last().is_some_and(|&index| index >= metadata.file_infos.len()) {
            return Err(StaleSelectedFile.into());
        }
        files.retain(|&index| !metadata.file_infos[index].attrs.padding && !keep.contains(&index));
        Ok(files)
    }

    /// MAGLEV PATCH (hunk 24): the files of a removal that need `prove_files` first, because only their change time moved.
    /// `only`: the chosen files, or None for every file the torrent includes. Reads no bytes. A file that changed in any
    /// other way is an error. While the torrent is being checked the list is empty: the removal itself refuses then.
    pub fn files_to_prove(
        &self, only: Option<&HashSet<usize>>, keep: &HashSet<usize>,
    ) -> anyhow::Result<Vec<usize>> {
        let metadata = self.metadata.load_full().ok_or(StaleSelectedFile)?;
        let g = self.locked.read();
        let Ok(storage) = Self::removal_storage(&g) else { return Ok(Vec::new()) };
        let chosen = only.map(|files| files.iter().copied().collect()).or_else(|| g.only_files.clone());
        let mut files = Self::removal_files(&metadata, chosen, keep)?;
        let mut error = None;
        files.retain(|&index| {
            let file = &metadata.file_infos[index];
            error.is_none() && match storage.start_proof(index, &file.relative_filename, file.len) {
                Ok(proof) => proof.is_some(),
                Err(e) => {
                    error = Some(e);
                    false
                }
            }
        });
        error.map_or(Ok(files), Err)
    }

    /// MAGLEV PATCH (hunk 24): proves by the torrent's own piece hashes that these files hold the torrent's bytes, so that
    /// a removal may take them although their change time moved. An error means that they are not proved. Deletes nothing.
    ///
    /// It can read many GB, so it holds no lock while it reads and lets other work in after each piece. A caller can drop it
    /// there. It needs every piece of the files whole: a piece that is missing, or that reaches into a neighbour that is
    /// gone, proves nothing.
    pub async fn prove_files(&self, files: &[usize]) -> anyhow::Result<()> {
        let metadata = self.metadata.load_full().ok_or(StaleSelectedFile)?;
        let infos = &metadata.file_infos;
        let stop = self.shared.session.upgrade().context("session is dead")?.cancellation_token().clone();
        // On shared storage the read itself can bring out a new change time. Such a file gets one more read.
        for _ in 0..2 {
            let proofs = {
                let g = self.locked.read();
                let storage = Self::removal_storage(&g)?;
                let mut proofs = Vec::new();
                for &index in files {
                    let file = infos.get(index).ok_or(StaleSelectedFile)?;
                    // The version is taken here, before the first byte is read.
                    if let Some(proof) = storage.start_proof(index, &file.relative_filename, file.len)? {
                        proofs.push((index, proof));
                    }
                }
                proofs
            };
            let mut pieces: Vec<u32> = proofs.iter()
                .filter(|(index, _)| infos[*index].len > 0)
                .flat_map(|(index, _)| infos[*index].piece_range.clone())
                .collect();
            pieces.sort_unstable();
            pieces.dedup();
            for piece in pieces {
                anyhow::ensure!(!stop.is_cancelled(), "the session is stopping");
                let right = self.shared.spawner
                    .block_in_place_with_semaphore(|| self.check_piece_for_removal(&metadata, piece))
                    .await?;
                if !right {
                    return Err(StaleSelectedFile.into());
                }
                tokio::task::yield_now().await;
            }
            let g = self.locked.read();
            let storage = Self::removal_storage(&g)?;
            let moved = proofs.iter().filter(|(index, proof)| {
                storage.finish_proof(*index, &infos[*index].relative_filename, proof).is_err()
            }).count();
            if moved == 0 {
                return Ok(());
            }
        }
        Err(StaleSelectedFile.into())
    }

    /// Reads through descriptors of its own, so the torrent can go on, pause or fail meanwhile.
    fn check_piece_for_removal(&self, metadata: &TorrentMetadata, piece: u32) -> anyhow::Result<bool> {
        let lengths = metadata.info.lengths();
        let piece = lengths.validate_piece_index(piece).ok_or(StaleSelectedFile)?;
        let members = files_in_piece(&metadata.file_infos, lengths, piece);
        let files = {
            let g = self.locked.read();
            Self::removal_storage(&g)?.open_for_proof(&members)
        };
        let right = files.and_then(|files| FileOps::new(&metadata.info, &files, &metadata.file_infos).check_piece(piece));
        // The error names the file, which the log must not.
        Ok(right.unwrap_or_else(|_| {
            warn!(%piece, "could not read a piece to prove a file that is being removed");
            false
        }))
    }

    /// Closes live writes under the piece lock before a notification may remove the row.
    pub(crate) fn freeze_unfinished(&self) -> anyhow::Result<Option<NoticeRemoval<'_>>> {
        let mut g = self.locked.write();
        match &g.state {
            ManagedTorrentState::Live(live) => {
                let Some(paused) = live.pause_unfinished()? else { return Ok(None) };
                g.state = ManagedTorrentState::Paused(paused);
                g.paused = true;
                self.state_change_notify.notify_waiters();
            }
            ManagedTorrentState::Paused(paused) if !paused.hns().finished() => {}
            _ => return Ok(None),
        }
        g.notice_removal = true;
        Ok(Some(NoticeRemoval(self)))
    }

    /// Get stats.
    pub fn stats(&self) -> TorrentStats {
        use stats::TorrentStatsState as S;
        let mut resp = TorrentStats {
            total_bytes: self
                .metadata
                .load()
                .as_ref()
                .map(|r| r.info.lengths().total_length())
                .unwrap_or_default(),
            file_progress: Vec::new(),
            state: S::Error,
            error: None,
            progress_bytes: 0,
            uploaded_bytes: 0,
            finished: false,
            live: None,
        };

        {
            let g = self.locked.read();
            match &g.state {
                ManagedTorrentState::Initializing(i) => {
                    resp.state = S::Initializing { paused: g.paused };
                    resp.progress_bytes = i.checked_bytes.load(Ordering::Relaxed);
                }
                ManagedTorrentState::Paused(p) => {
                    resp.state = S::Paused;
                    let hns = p.hns();
                    resp.total_bytes = hns.total();
                    resp.progress_bytes = hns.progress();
                    resp.finished = hns.finished();
                    resp.file_progress = p.chunk_tracker.per_file_have_bytes().to_owned();
                }
                ManagedTorrentState::Live(l) => {
                    resp.state = S::Live;
                    let live_stats = LiveStats::from(l.as_ref());
                    let hns = l.get_hns().unwrap_or_default();
                    resp.total_bytes = hns.total();
                    resp.progress_bytes = hns.progress();
                    resp.finished = hns.finished();
                    resp.uploaded_bytes = l.get_uploaded_bytes();
                    resp.file_progress = l
                        .lock_read("file_progress")
                        .get_chunks()
                        .ok()
                        .map(|c| c.per_file_have_bytes().to_owned())
                        .unwrap_or_default();
                    resp.live = Some(live_stats);
                }
                ManagedTorrentState::Error(e) => {
                    resp.state = S::Error;
                    resp.error = Some(format!("{e:?}"))
                }
                ManagedTorrentState::None => {
                    resp.state = S::Error;
                    resp.error = Some("bug: torrent in broken \"None\" state".to_string());
                }
            }
        }

        resp
    }

    #[inline(never)]
    pub fn wait_until_initialized(&self) -> BoxFuture<'_, anyhow::Result<()>> {
        async move {
            // TODO: rewrite, this polling is horrible
            loop {
                let done = self.with_state(|s| match s {
                    ManagedTorrentState::Initializing(_) => Ok(false),
                    ManagedTorrentState::Error(e) => bail!("{:?}", e),
                    ManagedTorrentState::None => bail!("bug: torrent state is None"),
                    _ => Ok(true),
                })?;
                if done {
                    return Ok(());
                }
                let _ = timeout(
                    Duration::from_millis(100),
                    self.state_change_notify.notified(),
                )
                .await;
            }
        }
        .boxed()
    }

    #[inline(never)]
    pub fn wait_until_completed(&self) -> BoxFuture<'_, anyhow::Result<()>> {
        async move {
            // TODO: rewrite, this polling is horrible
            let live = loop {
                let live = self.with_state(|s| match s {
                    ManagedTorrentState::Initializing(_) | ManagedTorrentState::Paused(_) => {
                        Ok(None)
                    }
                    ManagedTorrentState::Live(l) => Ok(Some(l.clone())),
                    ManagedTorrentState::Error(e) => bail!("{:?}", e),
                    ManagedTorrentState::None => bail!("bug: torrent state is None"),
                })?;
                if let Some(live) = live {
                    break live;
                }
                let _ = timeout(Duration::from_secs(1), self.state_change_notify.notified()).await;
            };

            live.wait_until_completed().await;
            Ok(())
        }
        .boxed()
    }

    // Returns true if needed to unpause torrent.
    // This is just implementation detail - it's easier to pause/unpause than to tinker with internals.
    pub(crate) fn update_only_files(&self, only_files: &HashSet<usize>) -> anyhow::Result<()> {
        let metadata = self.metadata.load();
        let metadata = metadata.as_ref().context("torrent is not resolved")?;
        let file_count = metadata.file_infos.len();
        for f in only_files.iter().copied() {
            if f >= file_count {
                anyhow::bail!("only_files contains invalid value {f}")
            }
        }

        // if live, need to update chunk tracker
        // - if already finished: need to pause, then unpause (to reopen files etc)
        // if paused, need to update chunk tracker

        let mut g = self.locked.write();
        if g.notice_removal {
            bail!("torrent is being removed");
        }
        match &mut g.state {
            ManagedTorrentState::Initializing(_) => bail!("can't update initializing torrent"),
            ManagedTorrentState::Error(_) => {}
            ManagedTorrentState::None => {}
            ManagedTorrentState::Paused(p) => {
                p.update_only_files(only_files)?;
            }
            ManagedTorrentState::Live(l) => {
                l.update_only_files(only_files)?;
            }
        };

        g.only_files = Some(only_files.iter().copied().collect());
        Ok(())
    }

    /// MAGLEV PATCH (hunk 25, see MAGLEV_PATCH.md): the data of `files` is gone or no longer trusted.
    /// Clears the have bits of every piece that overlaps them (boundary pieces too), keeps the files in the
    /// selection so they download again, and drops their open handles. Returns the verified bytes they held.
    /// Only works while the torrent is paused; the caller pauses a live torrent first and starts it again.
    pub fn forget_files_data(&self, files: &HashSet<usize>) -> anyhow::Result<u64> {
        let metadata = self.metadata.load();
        let metadata = metadata.as_ref().context("torrent is not resolved")?;
        let file_infos = &metadata.file_infos;
        for f in files.iter().copied() {
            match file_infos.get(f) {
                Some(fi) if !fi.attrs.padding => {}
                _ => anyhow::bail!("forget_files_data contains invalid value {f}"),
            }
        }
        let mut g = self.locked.write();
        let selection: HashSet<usize> = match &g.only_files {
            Some(o) => o.iter().copied().collect(),
            None => (0..file_infos.len()).collect(),
        };
        match &mut g.state {
            ManagedTorrentState::Paused(p) => p.forget_files_data(&selection, files),
            _ => bail!("torrent must be paused to forget file data"),
        }
    }

    /// MAGLEV PATCH (hunk 24, see MAGLEV_PATCH.md): deletes the data of `remove` and stops downloading
    /// those files. Returns the verified bytes they held.
    ///
    /// Only works while the torrent is paused (the caller pauses a live torrent first and starts it
    /// again afterwards), because a live torrent has pieces in flight and open writers on the files.
    /// The selection shrinks by `remove`, and may become empty: `Some(vec![])` means "download nothing" (only
    /// `None` means every file), so it must never be turned back into `None`. A partial
    /// failure only drops the successfully removed prefix from the selection.
    pub fn remove_files_data(&self, remove: &HashSet<usize>) -> anyhow::Result<u64> {
        let metadata = self.metadata.load();
        let metadata = metadata.as_ref().context("torrent is not resolved")?;
        let file_infos = &metadata.file_infos;
        for f in remove.iter().copied() {
            match file_infos.get(f) {
                Some(fi) if !fi.attrs.padding => {}
                _ => anyhow::bail!("remove_files contains invalid value {f}"),
            }
        }

        let mut g = self.locked.write();
        let current: Vec<usize> = match &g.only_files {
            Some(o) => o.clone(),
            None => (0..file_infos.len()).collect(),
        };
        if g.notice_removal {
            bail!("torrent is being removed");
        }
        let only_files: HashSet<usize> = current
            .into_iter()
            .filter(|i| file_infos.get(*i).map(|fi| !fi.attrs.padding).unwrap_or(false))
            .collect();
        let outcome = match &mut g.state {
            ManagedTorrentState::Paused(p) => p.remove_files_data(only_files, remove)?,
            _ => bail!("torrent must be paused to remove files"),
        };
        g.only_files = Some(outcome.only_files.into_iter().collect());
        match outcome.io_error {
            Some(e) => Err(e),
            None => Ok(outcome.freed_bytes),
        }
    }
}

pub type ManagedTorrentHandle = Arc<ManagedTorrent>;

fn spawn_fatal_errors_receiver(
    state: &Arc<ManagedTorrent>,
    origin: Weak<TorrentStateLive>,
    rx: tokio::sync::oneshot::Receiver<anyhow::Error>,
    token: CancellationToken,
) {
    let span = state.shared.span.clone();
    let id = state.shared.id;
    let info_hash = state.shared.info_hash;
    let state = Arc::downgrade(state);
    spawn_with_cancel::<&'static str>(
        debug_span!(parent: span, "fatal_errors_receiver"),
        "fatal_errors_receiver",
        token,
        async move {
            let e = match rx.await {
                Ok(e) => e,
                Err(_) => return Ok(()),
            };
            if let Some(state) = state.upgrade() {
                if let Some(origin) = origin.upgrade() { state.stop_with_error(e, &origin); }
            } else {
                warn!(
                    ?id,
                    ?info_hash,
                    "tried to stop the torrent with error, but couldn't upgrade the arc"
                );
            }
            Ok(())
        },
    );
}

fn spawn_peer_adder(live: &Arc<TorrentStateLive>, mut peer_rx: PeerStream) {
    live.spawn(
        debug_span!(parent: live.torrent().span.clone(), "external_peer_adder"),
        format!("[{}]external_peer_adder", live.shared.id),
        {
            let live = live.clone();
            async move {
                let live = {
                    let weak = Arc::downgrade(&live);
                    drop(live);
                    weak
                };

                loop {
                    match timeout(Duration::from_secs(5), peer_rx.next()).await {
                        Ok(Some(peer)) => {
                            trace!(?peer, "received peer");
                            let live = match live.upgrade() {
                                Some(live) => live,
                                None => return Ok(()),
                            };
                            live.add_peer_if_not_seen(peer)?;
                        }
                        Ok(None) => {
                            debug!("peer_rx closed, closing peer adder");
                            return Ok(());
                        }
                        // If timeout, check if the torrent is live.
                        Err(_) if live.strong_count() == 0 => {
                            debug!("timed out waiting for peers, torrent isn't live, closing peer adder");
                            return Ok(());
                        }
                        Err(_) => continue,
                    }
                }
            }
        },
    );
}


/// Stops a concurrent resume or file selection change from finishing the frozen torrent.
pub(crate) struct NoticeRemoval<'a>(&'a ManagedTorrent);

impl Drop for NoticeRemoval<'_> {
    fn drop(&mut self) {
        self.0.locked.write().notice_removal = false;
    }
}

#[cfg(all(test, unix))]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn whole_delete_after_fatal_write_checks_original_included_files() -> anyhow::Result<()> {
    use crate::{AddTorrent, AddTorrentOptions, SessionOptions};
    use sha1w::{ISha1, Sha1};

    use std::os::unix::fs::MetadataExt;
    fn held(path: &Path) -> bool {
        let expected = std::fs::metadata(path).unwrap();
        std::fs::read_dir("/dev/fd").or_else(|_| std::fs::read_dir("/proc/self/fd")).unwrap()
            .flatten().filter_map(|f| f.file_name().to_str()?.parse::<i32>().ok())
            .any(|fd| {
                let mut stat = std::mem::MaybeUninit::<nix::libc::stat>::uninit();
                // SAFETY: fstat writes the whole structure on success. A closed fd fails.
                unsafe {
                    if nix::libc::fstat(fd, stat.as_mut_ptr()) != 0 { return false; }
                    let m = stat.assume_init();
                    (m.st_dev as u64, m.st_ino as u64) == (expected.dev(), expected.ino())
                }
            })
    }
    // One shared piece and an empty final member. Directory enumeration cannot change the indices.
    let mut torrent = b"d4:infod5:filesld6:lengthi16384e4:pathl3:oneeed6:lengthi16384e4:pathl3:twoeed6:lengthi16384e4:pathl5:threeeed6:lengthi0e4:pathl5:emptyeee4:name4:test12:piece lengthi65536e6:pieces20:".to_vec();
    let mut hash = Sha1::new();
    hash.update(&[1u8; 3 * 16384]);
    torrent.extend_from_slice(&hash.finish());
    torrent.extend_from_slice(b"ee");
    for case in [
        "retry_changed_before_write", "retry_long", "retry_combined", "retry_swapped", "retry_empty_long", "retry_short", "skip_long",
        "delete", "retry", "replaced", "edited", "unlinked", "retry_missing",
        "retry_added", "retry_empty", "retry_failed",
        "check_delete", "check_swapped", "check_added", "check_created",
    ] {
        let replaced = matches!(case, "replaced" | "edited" | "check_swapped");
        let fail_check = case.starts_with("check_");
        let dir = tempfile::tempdir()?;
        for name in ["one", "two", "three"] {
            std::fs::write(dir.path().join(name), [1u8; 16384])?;
        }
        let empty = dir.path().join("empty");
        if case == "retry_empty" {
            std::fs::write(&empty, [])?;
        }

        let session = Session::new_with_opts(
            dir.path().to_owned(),
            SessionOptions {
                fastresume: fail_check,
                persistence: fail_check.then(|| crate::SessionPersistenceConfig::Json {
                    folder: Some(dir.path().join("session")),
                }),
                listen: None,
                dht: None,
                disable_local_service_discovery: true,
                disable_trackers: true,
                ..Default::default()
            },
        ).await?;
        let handle = session.add_torrent(
            AddTorrent::from_bytes(torrent.clone()),
            Some(AddTorrentOptions {
                only_files: (case != "retry_empty").then_some(vec![0, 2]),
                output_folder: Some(dir.path().to_string_lossy().into_owned()),
                overwrite: true,
                paused: false,
                ..Default::default()
            }),
        ).await?.into_handle().unwrap();
        timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
        let paths = handle.with_metadata(|m| {
            [0, 1, 2].map(|i| dir.path().join(&m.file_infos[i].relative_filename))
        })?;
        let [first, skipped, last] = paths;
        // A negative offset fails without changing the original descriptor's version.
        let live = handle.live().unwrap();
        assert!(held(&first));
        if case == "retry_changed_before_write" {
            std::fs::write(&first, [6u8; 16384])?;
            // Ensure deterministic invalidation even on coarse timestamp filesystems.
            std::fs::File::open(&first)?.set_modified(std::time::UNIX_EPOCH)?;
        }
        let err = live.files.pwrite_all_vectored(0, i64::MAX as u64 + 1, [
            std::io::IoSlice::new(b"x"), std::io::IoSlice::new(b"y")
        ]).unwrap_err();
        assert!(err.is::<std::io::Error>() || err.is::<nix::errno::Errno>(), "{err:#}");
        handle.stop_with_error(err, &live);
        assert!(matches!(handle.stats().state, TorrentStatsState::Error));
        assert!(!held(&first) && !held(&skipped) && !held(&last), "failed files pin disk space after unlink");
        assert!(handle.remove_files_data(&HashSet::from([0])).is_err());
        if case == "retry_changed_before_write" {
            std::fs::rename(&first, dir.path().join("changed"))?;
            std::fs::write(&first, [7u8; 16384])?;
            assert!(session.unpause(&handle).await.is_err(), "retry adopted a different file");
            let refused = session.remove_for_good(handle.id().into(), true, || panic!("revoked")).await;
            assert!(refused.unwrap_err().is::<StaleSelectedFile>());
            assert_eq!(std::fs::read(&first)?, [7u8; 16384]);
            session.remove_for_good(handle.id().into(), false, || Ok(())).await?;
            session.stop().await;
            continue;
        }
        if fail_check {
            if case == "check_added" {
                std::fs::write(&skipped, [3u8; 16384])?;
                session.update_only_files(&handle, &HashSet::from([0, 1, 2])).await?;
            }
            if case == "check_created" {
                std::fs::remove_file(&first)?;
            }
            let blocked = dir.path().join("session").join(format!("{:?}.bitv.tmp", handle.info_hash()));
            std::fs::create_dir(&blocked)?;
            session.unpause(&handle).await?;
            let err = timeout(Duration::from_secs(10), handle.wait_until_initialized()).await?.unwrap_err();
            assert!(format!("{err:#}").contains("error storing initial check bitfield"), "{err:#}");
            std::fs::remove_dir(&blocked)?;
            assert!(!held(&first) && !held(&skipped) && !held(&last));
            if case == "check_created" {
                assert_eq!(std::fs::metadata(&first)?.len(), 0);
            }
            if case == "check_added" {
                let rejected = session.remove_for_good(handle.id().into(), true, || panic!("revoked")).await;
                assert!(rejected.unwrap_err().is::<StaleSelectedFile>());
                assert_eq!(std::fs::read(&skipped)?, [3u8; 16384]);
                session.update_only_files(&handle, &HashSet::from([0, 2])).await?;
            }
        }
        if case == "retry_empty" {
            std::fs::remove_file(&empty)?;
            session.unpause(&handle).await?;
            timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
            assert_eq!(std::fs::metadata(&empty)?.len(), 0);
            session.remove_for_good(handle.id().into(), false, || Ok(())).await?;
            session.stop().await;
            continue;
        }
        if matches!(case, "retry_long" | "retry_empty_long" | "skip_long") {
            let (path, index, bytes) = if case == "retry_empty_long" {
                (&empty, 3, vec![7u8])
            } else {
                (&skipped, 1, vec![7u8; 16385])
            };
            std::fs::write(path, &bytes)?;
            if case == "skip_long" {
                session.unpause(&handle).await?;
                timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
            } else {
                session.update_only_files(&handle, &HashSet::from([0, index, 2])).await?;
                let retry = session.unpause(&handle).await;
                if retry.is_ok() {
                    timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
                }
                assert_eq!(std::fs::metadata(path)?.len(), bytes.len() as u64, "{case}");
                assert!(retry.is_err(), "{case}");
            }
            assert_eq!(std::fs::read(path)?, bytes);
            session.remove_for_good(handle.id().into(), false, || Ok(())).await?;
            session.stop().await;
            continue;
        }
        if matches!(case, "retry_failed" | "retry_combined" | "retry_swapped") {
            if case != "retry_failed" {
                std::fs::remove_file(&first)?;
            }
            std::fs::remove_file(&skipped)?;
            std::fs::create_dir(&skipped)?;
            session.update_only_files(&handle, &HashSet::from([0, 1, 2])).await?;
            assert!(session.unpause(&handle).await.is_err());
            session.update_only_files(&handle, &HashSet::from([0, 2])).await?;
            std::fs::remove_dir(&skipped)?;
            std::fs::write(&skipped, [1u8; 16384])?;
            assert!(!held(&first) && !held(&last));
            if case == "retry_swapped" {
                // A different empty file must not inherit proof of our exclusive creation.
                assert_eq!(std::fs::metadata(&first)?.len(), 0);
                std::fs::rename(&first, dir.path().join("original"))?;
                std::fs::write(&first, [])?;
                assert!(session.unpause(&handle).await.is_err());
                let rejected = session.remove_for_good(handle.id().into(), true, || panic!("revoked")).await;
                assert!(rejected.unwrap_err().is::<StaleSelectedFile>());
                assert!(first.exists() && last.exists());
                session.remove_for_good(handle.id().into(), false, || Ok(())).await?;
                session.stop().await;
                continue;
            }
        }
        if matches!(case, "retry_added" | "retry_short") {
            if case == "retry_short" {
                std::fs::write(&skipped, [1u8; 100])?;
            }
            session.update_only_files(&handle, &HashSet::from([0, 1, 2])).await?;
            session.unpause(&handle).await?;
            timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
            assert!(held(&skipped), "normal retry opens newly included files");
            session.remove_for_good(handle.id().into(), false, || Ok(())).await?;
            session.stop().await;
            continue;
        }
        let foreign = if replaced { &last } else { &skipped };
        if case == "check_swapped" {
            std::fs::rename(foreign, dir.path().join("original"))?;
        } else if case != "edited" {
            std::fs::remove_file(foreign)?;
        }
        let replacement = if case == "edited" { vec![2; 16385] } else { vec![2; 16384] };
        std::fs::write(foreign, &replacement)?;
        if matches!(case, "unlinked" | "retry_missing") {
            std::fs::remove_file(&last)?;
        }
        if matches!(case, "retry" | "retry_missing" | "retry_combined") {
            session.unpause(&handle).await?;
            timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
            assert!(held(&first) && held(&last), "normal retry restores missing files");
            let resumed = handle.live().unwrap();
            assert!(!Arc::ptr_eq(&live, &resumed));
            handle.stop_with_error(anyhow::anyhow!("late error"), &live);
            assert!(Arc::ptr_eq(&handle.live().unwrap(), &resumed));
            handle.stop_with_error(anyhow::anyhow!("new failure"), &resumed);
            assert!(matches!(handle.stats().state, TorrentStatsState::Error));
            assert!(!held(&first) && !held(&last));
        }

        let id = handle.id();
        if replaced {
            assert!(session.unpause(&handle).await.is_err());
            assert!(matches!(handle.stats().state, TorrentStatsState::Error));
        } else {
            let blocked = session.remove_for_good(id.into(), true, || anyhow::bail!("abort")).await;
            assert_eq!(blocked.unwrap_err().to_string(), "abort");
        }
        let mut callbacks = 0;
        let result = session.remove_for_good(id.into(), true, || {
            callbacks += 1;
            Ok(())
        }).await;
        assert_eq!(callbacks, usize::from(!replaced));
        if replaced {
            assert!(result.unwrap_err().is::<StaleSelectedFile>());
            assert!(session.get(id.into()).is_some());
            assert!(first.exists());
            session.remove_for_good(id.into(), false, || Ok(())).await?;
        } else {
            result?;
            assert!(!first.exists());
            assert!(!last.exists());
        }
        assert_eq!(std::fs::read(foreign)?, replacement);
        assert!(session.get(id.into()).is_none());
        session.stop().await;
    }
    Ok(())
}

#[cfg(all(test, unix))]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn piece_hashes_decide_when_only_the_change_time_moved() -> anyhow::Result<()> {
    use crate::{AddTorrent, AddTorrentOptions, SessionOptions};
    use sha1w::{ISha1, Sha1};
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    // Three files in one piece. The one in the middle is skipped.
    let mut torrent = b"d4:infod5:filesld6:lengthi16384e4:pathl3:oneeed6:lengthi16384e4:pathl3:twoeed6:lengthi16384e4:pathl5:threeeee4:name4:test12:piece lengthi65536e6:pieces20:".to_vec();
    let mut hash = Sha1::new();
    hash.update(&[1u8; 3 * 16384]);
    torrent.extend_from_slice(&hash.finish());
    torrent.extend_from_slice(b"ee");
    for case in [
        "paused", "paused, edited",
        "failed", "failed, edited", "failed, neighbour missing", "failed, neighbour changed",
    ] {
        let dir = tempfile::tempdir()?;
        let [one, two, three] = ["one", "two", "three"].map(|name| dir.path().join(name));
        for path in [&one, &two, &three] {
            std::fs::write(path, [1u8; 16384])?;
        }
        let session = Session::new_with_opts(
            dir.path().to_owned(),
            SessionOptions {
                listen: None,
                dht: None,
                disable_local_service_discovery: true,
                disable_trackers: true,
                ..Default::default()
            },
        ).await?;
        let handle = session.add_torrent(
            AddTorrent::from_bytes(torrent.clone()),
            Some(AddTorrentOptions {
                only_files: Some(vec![0, 2]),
                output_folder: Some(dir.path().to_string_lossy().into_owned()),
                overwrite: true,
                paused: case.starts_with("paused"),
                ..Default::default()
            }),
        ).await?.into_handle().unwrap();
        timeout(Duration::from_secs(10), handle.wait_until_initialized()).await??;
        let keep = HashSet::new();
        assert!(handle.files_to_prove(None, &keep)?.is_empty(), "{case}");

        let changed = || std::fs::metadata(&one).map(|m| (m.ctime(), m.ctime_nsec())).unwrap();
        let before = changed();
        if case.ends_with("edited") {
            let date = std::fs::metadata(&one)?.modified()?;
            std::fs::write(&one, [9u8; 16384])?;
            std::fs::File::options().write(true).open(&one)?.set_modified(date)?;
        }
        while changed() == before {
            std::thread::sleep(Duration::from_millis(2));
            std::fs::set_permissions(&one, std::fs::Permissions::from_mode(0o600))?;
        }
        if let Some(live) = handle.live() {
            handle.stop_with_error(anyhow::anyhow!("stopped"), &live);
            assert!(matches!(handle.stats().state, TorrentStatsState::Error));
        }
        match case {
            "failed, neighbour missing" => std::fs::remove_file(&two)?,
            "failed, neighbour changed" => std::fs::write(&two, [9u8; 16384])?,
            _ => {}
        }

        let id = handle.id();
        let asked = handle.files_to_prove(None, &keep)?;
        assert_eq!(asked, [0], "{case}");
        let unproved = session.remove_for_good(id.into(), true, || panic!("revoked")).await;
        assert!(unproved.unwrap_err().is::<StaleSelectedFile>(), "{case}");
        let proved = handle.prove_files(&asked).await;
        if matches!(case, "paused" | "failed") {
            proved?;
            assert!(handle.files_to_prove(None, &keep)?.is_empty(), "{case}");
            session.remove_for_good(id.into(), true, || Ok(())).await?;
            assert!(!one.exists() && !three.exists(), "{case}");
        } else {
            assert!(proved.unwrap_err().is::<StaleSelectedFile>(), "{case}");
            let refused = session.remove_for_good(id.into(), true, || panic!("revoked")).await;
            assert!(refused.unwrap_err().is::<StaleSelectedFile>(), "{case}");
            assert!(one.exists() && three.exists(), "{case}");
            session.remove_for_good(id.into(), false, || Ok(())).await?;
        }
        assert_eq!(two.exists(), case != "failed, neighbour missing", "{case}");
        session.stop().await;
    }
    Ok(())
}
