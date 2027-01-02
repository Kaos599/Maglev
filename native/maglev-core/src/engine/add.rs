//! Adding a torrent: resolving the source, holding it for the file choice, and the adds that wait for metadata.

use super::*;

use crate::source::{Discovery, MagnetInfo};

/// Keeps the hash out of governance until its membership and settings agree.
pub(super) struct AdmissionGuard {
    admitting: Arc<Mutex<HashMap<String, usize>>>,
    id: String,
}

impl AdmissionGuard {
    // Positive entries count overlapping installs. A removal is exclusive and
    // also closes task registration before the pending row is cleaned up.
    const REMOVING: usize = 0;

    pub(super) fn new(engine: &MaglevEngine, id: &str) -> Self {
        *engine.admitting.lock().entry(id.to_owned()).or_default() += 1;
        Self { admitting: engine.admitting.clone(), id: id.to_owned() }
    }

    /// The caller checks for existing ownership while holding the metadata lock.
    pub(super) fn for_removal(engine: &MaglevEngine, id: &str) -> Self {
        let previous = engine.admitting.lock().insert(id.to_owned(), Self::REMOVING);
        debug_assert!(previous.is_none());
        Self { admitting: engine.admitting.clone(), id: id.to_owned() }
    }

    pub(super) fn is_removing(engine: &MaglevEngine, id: &str) -> bool {
        engine.admitting.lock().get(id) == Some(&Self::REMOVING)
    }
}

impl Drop for AdmissionGuard {
    fn drop(&mut self) {
        let mut admitting = self.admitting.lock();
        match admitting.get_mut(&self.id) {
            Some(count) if *count > 1 => *count -= 1,
            Some(_) => { admitting.remove(&self.id); }
            None => {}
        }
    }
}

/// The longest a magnet's `xs` links may take together before the DHT lookup is tried.
const EXACT_SOURCE_TIMEOUT: Duration = Duration::from_secs(15);
/// A real `.torrent` is far smaller; a bigger answer is not one.
const MAX_EXACT_SOURCE_BYTES: usize = 10 * 1024 * 1024;
const MAX_EXACT_SOURCE_REDIRECTS: usize = 3;

/// Resolves names for `xs` links and web seeds and refuses any answer on the local network or in a reserved range, so
/// a public name that points at a router or a device at home (DNS rebinding) is never connected to.
struct PublicOnlyResolver;

impl reqwest::dns::Resolve for PublicOnlyResolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().trim_end_matches('.').to_ascii_lowercase();
        Box::pin(async move {
            let found: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), 0u16)).await?.collect();
            let kept: Vec<std::net::SocketAddr> =
                found.into_iter().filter(|a| !crate::http_dl::rules::is_non_public_ip(a.ip())).collect();
            if kept.is_empty() {
                return Err("That address is on the local network".into());
            }
            Ok(Box::new(kept.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

/// A client for servers named by a torrent or magnet link: https only, at most `MAX_EXACT_SOURCE_REDIRECTS`
/// redirects (each https and not local), names resolved by `PublicOnlyResolver`. With a proxy set, requests go
/// through it like every other connection (the proxy resolves names itself). `total` is the whole-request timeout.
pub(super) fn public_https_client(proxy: Option<&str>, total: Option<Duration>) -> Result<reqwest::Client, String> {
    public_client(proxy, total, false)
}

/// Only an explicitly supplied HTTP torrent may start in cleartext. A later
/// upgrade to HTTPS cannot be downgraded again.
fn public_client(proxy: Option<&str>, total: Option<Duration>, allow_http: bool) -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(move |attempt| {
        let scheme = attempt.url().scheme();
        let ok = (scheme == "https" || (allow_http && scheme == "http"
            && attempt.previous().last().is_some_and(|previous| previous.scheme() == "http")))
            && attempt.url().username().is_empty() && attempt.url().password().is_none()
            && attempt.url().host_str().is_some_and(|h| !crate::http_dl::rules::is_non_public_host(h));
        if attempt.previous().len() > MAX_EXACT_SOURCE_REDIRECTS {
            attempt.error("too many redirects")
        } else if !ok {
            attempt.error("redirect to an unsupported address")
        } else {
            attempt.follow()
        }
    });
    // Initial literals are checked at source admission and at web seed worker startup.
    // HTTP/1.1 only, as before reqwest's `http2` feature was on for link downloads: this client has no way back to
    // HTTP/1.1 when a host refuses an HTTP/2 client that isn't a browser (see `http_dl::client`).
    let mut builder = librqbit::maglev_tls::client_builder()
        .http1_only()
        .redirect(policy)
        .https_only(!allow_http)
        .dns_resolver(Arc::new(PublicOnlyResolver))
        .connect_timeout(Duration::from_secs(10));
    if let Some(total) = total {
        builder = builder.timeout(total);
    }
    if let Some(p) = proxy {
        builder = builder.proxy(reqwest::Proxy::all(p).map_err(|e| e.to_string())?);
    }
    builder.build().map_err(|e| e.to_string())
}

/// The web seeds one torrent may use: its magnet's `ws` links plus the `url-list` of its .torrent bytes, kept only
/// when they are public https (the same rule as `xs` links). A .torrent can name any address, so without this a
/// file could make the phone send requests to the router or a service on the phone itself.
pub(super) fn web_seeds_for(magnet_seeds: &[String], torrent_bytes: &[u8]) -> Vec<String> {
    let from_file = librqbit::torrent_from_bytes(torrent_bytes).map(|t| t.url_list).unwrap_or_default();
    let mut out: Vec<String> = Vec::new();
    for url in magnet_seeds.iter().chain(from_file.iter()) {
        if crate::source::is_fetchable_https(url) && !out.contains(url) {
            out.push(url.clone());
        }
    }
    out
}

/// Downloads a magnet's `xs` link. https only, at most `MAX_EXACT_SOURCE_REDIRECTS` redirects (each https and
/// public), `MAX_EXACT_SOURCE_BYTES` of body. Never fetched with a proxy set. The caller checks the info hash.
pub(super) async fn fetch_exact_source(url: &str, proxy: Option<&str>) -> Result<Bytes, String> {
    if !crate::source::is_fetchable_https(url) {
        return Err("not a public https link".into());
    }
    // The proxy resolves the name itself, so the address it picks can't be checked here. Like web seeds, the link is
    // skipped behind a proxy and the magnet falls back to the DHT.
    if proxy.is_some() {
        return Err("not fetched through a proxy".into());
    }
    let client = public_https_client(proxy, Some(EXACT_SOURCE_TIMEOUT))?;
    read_torrent(&client, url).await
}

async fn read_torrent(client: &reqwest::Client, url: &str) -> Result<Bytes, String> {
    let mut resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    if resp.content_length().is_some_and(|n| n > MAX_EXACT_SOURCE_BYTES as u64) {
        return Err("too big".into());
    }
    let mut body: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        if body.len() + chunk.len() > MAX_EXACT_SOURCE_BYTES {
            return Err("too big".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Bytes::from(body))
}

/// The same deadline covers both the remote read and listing the torrent.
async fn metadata_deadline<T>(limit: Option<Duration>, task: impl std::future::Future<Output = T>) -> Result<T, EngineError> {
    match limit {
        Some(d) => tokio::time::timeout(d, task).await.map_err(|_| {
            EngineError::new(ErrorCode::MetadataTimeout, "Couldn't find this torrent's info in time")
        }),
        None => Ok(task.await),
    }
}

#[cfg(test)]
#[tokio::test]
async fn metadata_deadline_includes_waiting_for_torrent_bytes() {
    let read = std::future::pending::<()>();
    let error = metadata_deadline(Some(Duration::from_millis(1)), read).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::MetadataTimeout);
}

/// What an add answers while another transfer holds one of its files.
const FILES_BUSY: &str = "Another transfer is using these files.";
/// A magnet's or a debrid hand-over's add tries again after this, then twice as long each time up to the most.
const PENDING_BUSY_FIRST_WAIT: Duration = Duration::from_millis(250);
const PENDING_BUSY_MAX_WAIT: Duration = Duration::from_secs(5);

fn files_busy() -> EngineError {
    EngineError::new(ErrorCode::InvalidState, FILES_BUSY)
}

/// True for the refusal `files_busy` makes: the add waits for the other transfer instead of failing.
fn is_files_busy(e: &EngineError) -> bool {
    e.code == ErrorCode::InvalidState && e.message == FILES_BUSY
}

impl MaglevEngine {
    // ---- adding ---------------------------------------------------------------------------------

    pub(super) async fn resolve_source(
        &self,
        src: &Source,
        raw: &str,
        limit: Option<Duration>,
    ) -> Result<Resolved, EngineError> {
        check_supported(src)?;
        // A magnet that names its .torrent (`xs`) is read from there first; with no answer it goes on to the DHT
        // and trackers as any magnet does.
        let web_seeds = match src {
            Source::Magnet(m) => {
                if let Some(mut r) = self.resolve_from_exact_sources(m, limit).await {
                    r.web_seeds = m.web_seeds.clone();
                    return Ok(r);
                }
                m.web_seeds.clone()
            }
            _ => Vec::new(),
        };
        let add = match src {
            Source::Magnet(_) => AddTorrent::from_url(raw.trim().to_string()),
            Source::Url(url) => {
                let proxy = self.config.lock().proxy_url.clone();
                let load = async {
                    let unavailable = |_| EngineError::new(
                        ErrorCode::Network, "Could not read that link. Open the .torrent file instead.",
                    );
                    // Android handles user-configured SOCKS and explicit LAN requests before JNI.
                    // Here the public resolver must see the destination, so never bypass a proxy.
                    if proxy.is_some() {
                        return Err(EngineError::new(ErrorCode::Unsupported, "Open the .torrent file instead."));
                    }
                    let http = url.get(..7).is_some_and(|s| s.eq_ignore_ascii_case("http://"));
                    let client = public_client(None, Some(EXACT_SOURCE_TIMEOUT), http).map_err(unavailable)?;
                    let bytes = read_torrent(&client, url).await.map_err(unavailable)?;
                    self.resolve_add(AddTorrent::from_bytes(bytes), None, Discovery::Normal).await
                };
                return metadata_deadline(limit, load).await?;
            }
            Source::File(path) => {
                let bytes = std::fs::read(path).map_err(|e| match e.kind() {
                    std::io::ErrorKind::PermissionDenied => EngineError::new(
                        ErrorCode::Permission,
                        "Maglev can't open that file. Check the file permission.",
                    ),
                    _ => EngineError::new(
                        ErrorCode::InvalidSource,
                        "Couldn't open that .torrent file",
                    ),
                })?;
                AddTorrent::from_bytes(bytes)
            }
        };
        let discovery = match src {
            Source::Magnet(m) => m.discovery,
            _ => Discovery::Normal,
        };
        let mut resolved = self.resolve_add(add, limit, discovery).await?;
        resolved.web_seeds = web_seeds;
        Ok(resolved)
    }

    /// Reads the `xs` links of a magnet in order and returns the first `.torrent` whose info hash is the
    /// magnet's. A link that fails, is too big, is not a torrent (a Cloudflare page) or has another hash is
    /// skipped; `None` means the caller falls back to the DHT.
    async fn resolve_from_exact_sources(&self, m: &MagnetInfo, limit: Option<Duration>) -> Option<Resolved> {
        if m.exact_sources.is_empty() {
            return None;
        }
        // A short caller limit leaves room for the DHT lookup that follows a miss.
        let budget = limit.map(|l| l / 2).unwrap_or(EXACT_SOURCE_TIMEOUT).min(EXACT_SOURCE_TIMEOUT);
        let started = Instant::now();
        let proxy = self.config.lock().proxy_url.clone();
        for url in &m.exact_sources {
            let left = budget.checked_sub(started.elapsed())?;
            let attempt = async {
                let bytes = fetch_exact_source(url, proxy.as_deref()).await.ok()?;
                let r = self.resolve_add(AddTorrent::from_bytes(bytes), Some(Duration::from_secs(10)), Discovery::Normal).await.ok()?;
                r.info_hash.eq_ignore_ascii_case(&m.info_hash).then_some(r)
            };
            if let Ok(Some(r)) = tokio::time::timeout(left, attempt).await {
                return Some(r);
            }
        }
        None
    }

    /// Lists a torrent's files from whatever `add` carries, without adding it to the session.
    async fn resolve_add(
        &self,
        add: AddTorrent<'static>,
        limit: Option<Duration>,
        discovery: Discovery,
    ) -> Result<Resolved, EngineError> {
        let opts = AddTorrentOptions {
            list_only: true,
            private_discovery: discovery == Discovery::Private,
            ..Default::default()
        };
        let fut = self.session.add_torrent(add, Some(opts));
        let res = metadata_deadline(limit, fut).await?;
        match res {
            Ok(AddTorrentResponse::ListOnly(r)) => {
                let name = r
                    .info
                    .name()
                    .map(|n| n.into_owned())
                    .unwrap_or_else(|| "Unnamed torrent".to_string());
                let mut files = Vec::new();
                let mut count = 0usize;
                for (i, d) in r.info.iter_file_details().enumerate() {
                    count += 1;
                    if d.attrs().padding {
                        continue;
                    }
                    files.push(FileEntry {
                        index: i as u32,
                        path: d.filename.to_string(),
                        length: d.len,
                    });
                }
                Ok(Resolved {
                    // Many sites that ask for an account never set the flag, so the indexer's word is enough on its own.
                    private: discovery == Discovery::Private || r.info.info().private,
                    info_hash: r.info_hash.as_string(),
                    name,
                    file_count: count,
                    total_bytes: r.info.lengths().total_length(),
                    files,
                    torrent_bytes: r.torrent_bytes,
                    web_seeds: Vec::new(),
                })
            }
            Ok(_) => Err(EngineError::internal("Unexpected answer while reading the torrent")),
            Err(e) => Err(classify_add_error(&format!("{e:#}"))),
        }
    }

    /// Registers a magnet resolve and starts the side task that counts unique DHT peer addresses.
    fn begin_resolve(&self, info_hash: &str, private_discovery: bool) -> Result<ResolveGuard, EngineError> {
        let hash = Id20::from_str(info_hash)
            .map_err(|_| EngineError::new(ErrorCode::InvalidSource, "This magnet link has an info hash that isn't valid"))?;
        let dht_on = !private_discovery && self.session.get_dht().is_some();
        let started = self.resolves.begin(info_hash, dht_on);
        let task = if dht_on {
            let registry = self.resolves.clone();
            let session = self.session.clone();
            let key = info_hash.to_string();
            let generation = started.generation;
            Some(self.handle.spawn(async move {
                // Same call librqbit makes for a magnet (session.rs make_peer_rx): a stream of SocketAddr.
                let stream = session
                    .get_dht()
                    .map(|dht| dht.get_peers(hash, None));
                if let Some(mut stream) = stream {
                    while let Some(addr) = stream.next().await {
                        registry.record_peer(&key, generation, addr);
                    }
                }
            }))
        } else {
            None
        };
        Ok(ResolveGuard {
            registry: self.resolves.clone(),
            key: info_hash.to_string(),
            generation: started.generation,
            cancel: started.cancel,
            task,
        })
    }

    pub fn resolve_metadata(&self, source: &str, timeout_ms: i64) -> Result<Metadata, EngineError> {
        let src = parse_source(source)?;
        let limit = Duration::from_millis(timeout_ms.clamp(1_000, 600_000) as u64);
        // Only magnets have activity to report and can be cancelled.
        let guard = match &src {
            Source::Magnet(m) => Some(self.begin_resolve(&m.info_hash, m.discovery == Discovery::Private)?),
            _ => None,
        };
        let cancel = guard.as_ref().map(|g| g.cancel.clone());
        let resolving = self.resolve_source(&src, source, Some(limit));
        // The inner timeout produces METADATA_TIMEOUT; the outer one is only a safety net.
        let r = self.run(limit + Duration::from_secs(5), async move {
            match cancel {
                Some(c) => tokio::select! {
                    r = resolving => r,
                    _ = c.notified() => Err(EngineError::new(
                        ErrorCode::Cancelled,
                        "Cancelled",
                    )),
                },
                None => resolving.await,
            }
        })??;
        drop(guard);
        // A magnet cannot supply replacement bytes. A retry already installing
        // a live handle is also a duplicate, even before admission finishes.
        let can_repair = matches!(src, Source::File(_))
            && self.session.is_restore_deferred(&r.info_hash)
            && self.find(Self::parse_id(&r.info_hash)?.1).is_none()
            && !self.debrid.has_hash(&r.info_hash);
        let torrent_file_digest = (matches!(src, Source::File(_)) && !r.private)
            .then(|| crate::debrid::jobs::torrent_file_digest(&r.torrent_bytes));
        Ok(Metadata {
            can_repair,
            torrent_file_digest,
            info_hash: r.info_hash,
            name: r.name,
            total_bytes: r.total_bytes,
            files: r.files,
        })
    }

    /// Peers found so far for a magnet that is resolving right now.
    pub fn resolve_activity(&self, info_hash: &str) -> Result<ActivitySnapshot, EngineError> {
        let (id, _) = Self::parse_id(info_hash)?;
        self.resolves.snapshot(&id).ok_or_else(EngineError::not_found)
    }

    /// Stops a running magnet resolve. `nativeResolveMetadata` then answers `CANCELLED`.
    pub fn cancel_resolve(&self, info_hash: &str) -> Result<(), EngineError> {
        let (id, _) = Self::parse_id(info_hash)?;
        if self.resolves.cancel(&id) {
            Ok(())
        } else {
            Err(EngineError::not_found())
        }
    }

    /// Adds a resolved torrent to the session, or holds it for the user's folder choice (see `hold_for_choice`).
    pub(super) async fn add_resolved(&self, r: &Resolved, opts: &AddOptions) -> Result<AddOutcome, EngineError> {
        self.install_resolved(r, opts, None).await
    }

    async fn install_resolved(
        &self, r: &Resolved, opts: &AddOptions, pending: Option<(&str, &mut Option<AdmissionGuard>)>,
    ) -> Result<AddOutcome, EngineError> {
        // Per-file choices replace `only_files` when both are given.
        let planned: Option<PriorityPlan> = match &opts.file_priorities {
            Some(entries) => {
                let valid: Vec<usize> = r.files.iter().map(|f| f.index as usize).collect();
                Some(plan_priorities(entries, &valid, r.file_count)?)
            }
            None => None,
        };
        let only_files: Option<Vec<usize>> = match &planned {
            Some(p) => Some(p.included.iter().copied().collect()),
            None => opts
                .only_files
                .as_ref()
                .map(|v| v.iter().map(|i| *i as usize).collect()),
        };
        // Files a take-over left as another app's (nothing in them matched) are kept out: they are asked about, never
        // opened, so librqbit neither fails on them nor writes over them.
        let only_files: Option<Vec<usize>> = if opts.foreign_left.is_empty() {
            only_files
        } else {
            let left: HashSet<usize> = opts.foreign_left.iter().map(|i| *i as usize).collect();
            let base = only_files.unwrap_or_else(|| r.files.iter().map(|f| f.index as usize).collect());
            Some(base.into_iter().filter(|i| !left.contains(i)).collect())
        };
        let sort_cfg = self.config.lock().sort_by_type.clone();
        // A folder the user picked for a held torrent is used as it is: no type folder, no `<name>` subfolder.
        let should_sort = !opts.folder_exact && opts.sort.unwrap_or(sort_cfg.enabled);
        // Names frozen at Add win over the current config, so a rename in between changes nothing.
        let sort_folders = opts.sort_folders.clone().unwrap_or_else(|| sort_cfg.folders.clone());
        let explicit_root = opts.output_folder.as_deref().map(str::trim).filter(|f| !f.is_empty());
        // Nothing can be made in a closed folder, and what is in it can't be judged. So the whole add waits, the choice of
        // the type folder and the look at the files that are there with it, and runs once the folder is open.
        let root = explicit_root.map(PathBuf::from).unwrap_or_else(|| self.default_dir.clone());
        if let Some(why) = shut(&root) {
            self.own_pending(r, pending)?;
            self.wait_for_folder(r, opts, &root, should_sort.then_some(sort_folders), why)?;
            return Ok(AddOutcome::Waiting);
        }
        let (base_dir, sorted_into, sort_fallback) = if should_sort {
            let included_files: Vec<crate::sort::PreviewFile> = r
                .files
                .iter()
                .filter(|f| {
                    only_files
                        .as_ref()
                        .map(|inc| inc.contains(&(f.index as usize)))
                        .unwrap_or(true)
                })
                .map(|f| crate::sort::PreviewFile {
                    name: f.path.clone(),
                    size: f.length,
                })
                .collect();
            let chosen_type = pick_type_folder(&sort_folders, opts.category.as_deref(), &included_files);
            match chosen_type {
                Some(ref folder_name) => {
                    let (dir, into, fb) = crate::relocate::resolve_type_subfolder(&root, folder_name)
                        .map_err(|e| {
                            let (code, msg) = classify_runtime_error(&format!("{e:#}"));
                            EngineError::new(code, msg)
                        })?;
                    (Some(dir), into, fb)
                }
                None => (explicit_root.map(PathBuf::from), None, false),
            }
        } else {
            (explicit_root.map(PathBuf::from), None, false)
        };
        // The folder librqbit will write in. With no folder given it uses its default folder, plus the torrent's
        // name for a torrent with several files, the way `subfolder_for` does.
        let explicit = base_dir.is_some();
        let dir = match subfolder_for(&r.name, r.file_count) {
            Some(s) if !opts.folder_exact => base_dir.unwrap_or_else(|| self.default_dir.clone()).join(s),
            _ => base_dir.unwrap_or_else(|| self.default_dir.clone()),
        };
        // Skipped files are never opened, so they don't count.
        let included: Vec<(String, u64)> = r
            .files
            .iter()
            .filter(|f| only_files.as_ref().is_none_or(|o| o.contains(&(f.index as usize))))
            .map(|f| (f.path.clone(), f.length))
            .collect();
        let rel: Vec<String> = included.iter().map(|(p, _)| p.clone()).collect();
        let indexed: Vec<(u32, String, u64)> = r
            .files
            .iter()
            .filter(|f| only_files.as_ref().is_none_or(|o| o.contains(&(f.index as usize))))
            .map(|f| (f.index as u32, f.path.clone(), f.length))
            .collect();
        // The included files are claimed from the first look at them until librqbit has opened them, the same claim a
        // take-over (of another torrent, or a file link) holds while it swaps a file. Whichever comes second waits, so
        // librqbit never opens a file in the middle of a swap and a swap never starts under an add that has looked.
        // Refused here, no file is opened, held or written; only the type folder the add sorts into may exist by now.
        // The add can be tried again once the other one ends (`run_pending` does that on its own).
        let keys: Vec<String> = rel.iter().map(|p| crate::takeover::claim_key(&dir.join(p))).collect();
        let Some(_claim) = crate::takeover::claim(keys) else {
            return Err(files_busy());
        };
        // Looked at by name and size before librqbit opens anything: the counts for the sheet, and which files are
        // Maglev's own (their check result decides below whether the torrent may start).
        let (existing, own) = existing_in(&dir, &indexed, &can_open_for_write);
        // Files left by an earlier install belong to another UID (Android 11+) and can't be opened for writing.
        // A file longer than the torrent's would be cut to the torrent's length by librqbit before any piece is
        // checked, losing whatever was at its end. Either way the torrent waits for the user's choice; it never
        // moves to another folder, starts over or touches the file on its own.
        let hold = if foreign_file_in(&dir, &rel, &can_open_for_write) {
            Some(None)
        } else if longer_file_in(&dir, &included) {
            Some(Some(HOLD_LONGER))
        } else {
            None
        };
        #[cfg(test)]
        if let Some(hook) = self.after_inspection.lock().take() {
            hook();
        }
        self.own_pending(r, pending)?;
        if let Some(reason) = hold {
            self.hold_for_choice(r, opts, &dir, sorted_into, sort_fallback, reason, existing)?;
            return Ok(AddOutcome::Held);
        }
        // Looked up before librqbit opens anything (it reuses files already there): a batch's Undo deletes the files
        // only when none was there, so it never removes files that were on disk before this add.
        let were_there = rel.iter().any(|p| dir.join(p).exists());
        // The files that were already Maglev's are judged once librqbit's check has ended: until then the planner
        // leaves the torrent alone (`gate`), so nothing is written over a file that matches nothing before the
        // user is asked.
        self.meta.lock().update(&r.info_hash.to_ascii_lowercase(), |m| {
            m.files_were_there = Some(were_there);
            // Another app's files a take-over left are known not to match: asked about with the gate's own verdict, or
            // at once when there is nothing of Maglev's to check.
            if own.is_empty() && !opts.foreign_left.is_empty() {
                m.health = Some(HEALTH_FILES_MISMATCH.to_string());
                m.queued = false;
            }
            m.gate = own;
            m.ready = None;
            m.mismatch = opts.foreign_left.clone();
        });
        // The checked folder is always passed. librqbit would pick its own for a torrent with spaces around its name
        // (it keeps them, `subfolder_for` trims them) or with no name at all (it uses the longest file's name), and
        // the files must be written in the folder that was checked.
        let output_folder = Some(dir.to_string_lossy().into_owned());
        let add_opts = AddTorrentOptions {
            // Always added paused; the planner starts it when a slot is free.
            paused: true,
            // Reuse files that are already on disk instead of failing.
            overwrite: true,
            only_files,
            output_folder,
            // The magnet's `ws` links and the file's own `url-list`, both filtered. `replace_web_seeds` makes this list
            // the only one, so an unfiltered `url-list` inside the bytes is never merged back in.
            web_seeds: Some(web_seeds_for(&r.web_seeds, &r.torrent_bytes)),
            replace_web_seeds: true,
            keep_missing_files: opts.keep_missing_files,
            // The session saves this, so a torrent with no private flag stays off public discovery after a restart too.
            private_discovery: r.private,
            ..Default::default()
        };
        // librqbit publishes before awaiting persistence and calling start(paused).
        // Keep governance off this handle through that call and the settings below.
        let _admission = AdmissionGuard::new(self, &r.info_hash);
        match self
            .session
            .add_torrent(AddTorrent::from_bytes(r.torrent_bytes.clone()), Some(add_opts))
            .await
        {
            Ok(AddTorrentResponse::Added(_, handle)) => {
                let defaults = self.meta.lock().get_mut(&r.info_hash)
                    .map(|m| std::mem::take(&mut m.pending_trackers)).unwrap_or_default();
                if !r.private && handle.maglev_private() == Some(false) && !defaults.is_empty() {
                    self.install_default_trackers(&r.info_hash, &handle, defaults);
                }
                if let Some(p) = planned {
                    handle.set_file_priority_order(p.order);
                    self.remember_first_files(&r.info_hash, p.first);
                }
                if opts.down_limit_bps.is_some() || opts.up_limit_bps.is_some() {
                    self.remember_limits(
                        &r.info_hash,
                        TorrentLimits::new(
                            opts.down_limit_bps.unwrap_or(0),
                            opts.up_limit_bps.unwrap_or(0),
                        ),
                    );
                }
                // Covers limits given with the add and limits stored while a magnet was still resolving.
                self.apply_saved_limits(&r.info_hash, &handle);
                self.apply_no_seed(&r.info_hash, &handle);
                Ok(AddOutcome::Added { sorted_into, sort_fallback })
            }
            Ok(AddTorrentResponse::AlreadyManaged(_, _)) => {
                Err(EngineError::duplicate(r.info_hash.clone()))
            }
            Ok(AddTorrentResponse::ListOnly(_)) => {
                Err(EngineError::internal("Unexpected answer while adding the torrent"))
            }
            // The folder can close between the look at it and here.
            Err(e) => match (classify_add_error(&format!("{e:#}")), shut(&root)) {
                (e, Some(why)) if e.code == ErrorCode::Permission => {
                    warn!("the folder closed during an add: {}", e.message);
                    self.wait_for_folder(r, opts, &root, should_sort.then_some(sort_folders), why)?;
                    Ok(AddOutcome::Waiting)
                }
                (e, _) => Err(e),
            },
        }
    }

    /// Inspection may have outlived the row. Serialize this last ownership check and the reservation with delete, leaving
    /// all I/O outside the lock.
    fn own_pending(&self, r: &Resolved, pending: Option<(&str, &mut Option<AdmissionGuard>)>) -> Result<(), EngineError> {
        if let Some((id, publication)) = pending {
            let meta = self.meta.lock();
            if id != r.info_hash || !meta.contains(id) || AdmissionGuard::is_removing(self, id)
                || !self.owns_pending_attempt(id)
            {
                return Err(EngineError::not_found());
            }
            *publication = Some(AdmissionGuard::new(self, id));
        }
        Ok(())
    }

    /// Keeps a torrent out of the session while `root`, the folder it is for, is closed. Its `.torrent` is saved like that
    /// of a torrent held for a choice, and its record keeps the choices as they were given, so the add that runs once the
    /// folder is open (`go_on_held`) is the same one. `sort_folders`: the type folder names at this moment, when it sorts.
    fn wait_for_folder(
        &self, r: &Resolved, opts: &AddOptions, root: &Path, sort_folders: Option<crate::config::SortByTypeFolders>, why: Shut,
    ) -> Result<(), EngineError> {
        let id = r.info_hash.to_ascii_lowercase();
        let path = held_torrent_path(&self.session_dir, &id);
        write_atomic(&path, &r.torrent_bytes)
            .map_err(|_| EngineError::internal("Maglev couldn't save this torrent. Try again."))?;
        let pending = PendingAdd {
            source: path.to_string_lossy().into_owned(),
            name: Some(r.name.clone()),
            only_files: opts.only_files.clone(),
            output_folder: Some(root.to_string_lossy().into_owned()),
            sequential: opts.sequential,
            file_priorities: opts.file_priorities.clone(),
            error: None,
            sort: Some(sort_folders.is_some()),
            category: opts.category.clone(),
            sort_folders,
            folder_exact: opts.folder_exact,
            keep_missing_files: opts.keep_missing_files,
            foreign_left: opts.foreign_left.clone(),
            total_bytes: r.total_bytes,
        };
        self.meta.lock().update(&id, |m| {
            m.private_discovery = r.private;
            m.pending = Some(pending);
            m.web_seeds = r.web_seeds.clone();
            m.resolving_since_ms = None;
            m.gate.clear();
            hold_for_storage(m, why);
        }).ok_or_else(EngineError::not_found)?;
        if opts.down_limit_bps.is_some() || opts.up_limit_bps.is_some() {
            self.remember_limits(
                &id,
                TorrentLimits::new(opts.down_limit_bps.unwrap_or(0), opts.up_limit_bps.unwrap_or(0)),
            );
        }
        self.save_meta();
        Ok(())
    }

    /// Lets go of a torrent that waited for its folder outside the session: a new one runs its add, and a saved one that
    /// couldn't be loaded is loaded. One whose folder is still closed goes on waiting, and is asked about again.
    pub(super) fn go_on_held(self: &Arc<Self>, id: &str, hash: Id20) -> Result<(), EngineError> {
        let deferred = self.session.deferred_folders().into_iter().find(|(key, _, _)| key == id).map(|(_, folder, _)| folder);
        let pending = self.meta.lock().get(id).and_then(|m| m.pending.clone());
        let folder = deferred.clone()
            .or_else(|| pending.as_ref().and_then(|p| p.output_folder.as_deref()).map(PathBuf::from))
            .unwrap_or_else(|| self.default_dir.clone());
        let storage_issue = || shut(&folder).or_else(|| {
            deferred.as_ref()?;
            let mut looks = START_CHECK_STAT_BUDGET;
            refused_name(&self.session_dir, id, &folder, &mut looks).map(|_| Shut::Access)
        });
        let why = storage_issue();
        let news = self.meta.lock().update(id, |m| match why {
            Some(why) => {
                let access = why == Shut::Access;
                std::mem::replace(&mut m.access_off, access) != access
            }
            None => {
                m.health = None;
                m.access_off = false;
                if m.paused_by.as_deref() == Some(HEALTH_STORAGE_UNAVAILABLE) {
                    m.paused_by = None;
                    m.queued = true;
                }
                true
            }
        });
        // Asked every few seconds while it waits: saved only when it is news.
        if news == Some(true) {
            self.save_meta();
        }
        if why.is_some() {
            return Ok(());
        }
        if deferred.is_some() {
            let loaded = self.retry_saved(id, hash, None);
            // The card or access can disappear again during restore. An unrelated failure must stay actionable.
            if loaded.is_err() && self.session.is_restore_deferred(id) {
                if let Some(reason) = storage_issue() {
                    self.meta.lock().update(id, |m| hold_for_storage(m, reason));
                    self.save_meta();
                }
            }
            return loaded;
        }
        // Also for one that you paused: it is added paused, like any other.
        if let Some(p) = pending {
            self.spawn_pending(id.to_string(), p);
        }
        Ok(())
    }

    /// Keeps a torrent out of the session until the user chooses a folder, because `dir` holds its files
    /// from an earlier install, or (`reason` `longer`) a file of the same name that is bigger than the torrent's. Its `.torrent` is saved under `<sessionDir>/held/` and its record becomes a
    /// pending entry tagged `files_foreign`, stopped. Nothing in `dir` is opened, created or moved.
    /// The type folder it was sorted into is recorded now, because the add that follows the user's choice
    /// uses the folder as it is and doesn't sort again; the copy to a picked storage folder still needs it.
    /// Lock order: the meta lock only, released before `save_meta` writes the file.
    fn hold_for_choice(
        &self,
        r: &Resolved,
        opts: &AddOptions,
        dir: &Path,
        sorted_into: Option<String>,
        sort_fallback: bool,
        reason: Option<&str>,
        existing: ExistingFiles,
    ) -> Result<(), EngineError> {
        let id = r.info_hash.to_ascii_lowercase();
        let path = held_torrent_path(&self.session_dir, &id);
        write_atomic(&path, &r.torrent_bytes)
            .map_err(|_| EngineError::internal("Maglev couldn't save this torrent. Try again."))?;
        let pending = PendingAdd {
            source: path.to_string_lossy().into_owned(),
            name: Some(r.name.clone()),
            only_files: opts.only_files.clone(),
            output_folder: Some(dir.to_string_lossy().into_owned()),
            sequential: opts.sequential,
            file_priorities: opts.file_priorities.clone(),
            error: None,
            // The folder is already decided (type folder included); sorting again would change it.
            sort: Some(false),
            category: None,
            sort_folders: None,
            folder_exact: true,
            // This record resumes only after an explicit choice of a different folder.
            keep_missing_files: false,
            foreign_left: Vec::new(),
            total_bytes: r.total_bytes,
        };
        {
            let mut meta = self.meta.lock();
            meta.update(&id, |m| {
                // The metadata is known here, so an unclassified result that turned out public is ordinary now.
                m.private_discovery = r.private;
                m.pending = Some(pending);
                m.health = Some(HEALTH_FILES_FOREIGN.to_string());
                m.hold_reason = reason.map(str::to_string);
                m.existing = Some(existing);
                m.paused_by = Some(HEALTH_FILES_FOREIGN.to_string());
                m.queued = false;
                m.resolving_since_ms = None;
                m.sorted_into = sorted_into;
                m.sort_fallback = sort_fallback;
            }).ok_or_else(EngineError::not_found)?;
        }
        if opts.down_limit_bps.is_some() || opts.up_limit_bps.is_some() {
            self.remember_limits(
                &id,
                TorrentLimits::new(opts.down_limit_bps.unwrap_or(0), opts.up_limit_bps.unwrap_or(0)),
            );
        }
        self.save_meta();
        Ok(())
    }

    pub(crate) fn is_known(&self, id: &str, hash: Id20) -> bool {
        self.session.is_restore_deferred(id) || self.find(hash).is_some() || self.meta.lock().contains(id)
    }

    /// Add from the app. A torrent a debrid job already fetches is refused: two copies of the same download would
    /// fight for the same files.
    pub fn add_torrent(
        self: &Arc<Self>,
        source: &str,
        options_json: &str,
    ) -> Result<AddResult, EngineError> {
        crate::debrid::host::refuse_if_debrid_owns(&self.debrid, source)?;
        self.add_torrent_with(source, options_json, true)
    }

    /// The add itself, without the debrid check: "Download with Maglev instead" hands a job's own torrent over while
    /// that job still holds the hash.
    pub(crate) fn add_torrent_unchecked(
        self: &Arc<Self>,
        source: &str,
        options_json: &str,
    ) -> Result<AddResult, EngineError> {
        self.add_torrent_with(source, options_json, false)
    }

    /// `check_debrid`: a .torrent file or web address shows its hash only once read, so the debrid check for those
    /// runs here, after the metainfo is parsed (a magnet's hash was checked before).
    fn add_torrent_with(
        self: &Arc<Self>,
        source: &str,
        options_json: &str,
        check_debrid: bool,
    ) -> Result<AddResult, EngineError> {
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err(EngineError::not_initialized());
        }
        let mut opts: AddOptions = if options_json.trim().is_empty() || options_json.trim() == "null" {
            AddOptions::default()
        } else {
            serde_json::from_str(options_json)
                .map_err(|_| EngineError::internal("The download options couldn't be read"))?
        };
        let pause_epoch = opts.host_pause_epoch.unwrap_or_else(torrent_pause_epoch);
        if opts.sort.is_none() {
            opts.sort = Some(self.config.lock().sort_by_type.enabled);
        }
        opts.stats = opts.stats.take().and_then(|t| t.cleaned());
        let src = parse_source(source)?;
        let stale_repair = || EngineError::new(
            ErrorCode::InvalidState,
            "The torrent or its file changed. Open the original .torrent file again.",
        );
        if opts.repair_info_hash.is_some() && (!check_debrid || !matches!(src, Source::File(_))) {
            return Err(stale_repair());
        }
        if opts.restore_from_backup
            && (!check_debrid || !opts.paused || !matches!(src, Source::Magnet(_)))
        {
            return Err(EngineError::new(ErrorCode::InvalidState, "Couldn't restore this torrent."));
        }
        let now = now_secs();
        let ticket = opts.host_ticket.clone();

        let initial_meta = |pending: Option<PendingAdd>| TorrentMeta {
            pending_trackers: if opts.restore_from_backup || opts.repair_info_hash.is_some() {
                Vec::new()
            } else {
                opts.default_trackers.clone()
            },
            backup_actions_armed: true,
            private_discovery: matches!(&src, Source::Magnet(m) if m.discovery != Discovery::Normal),
            host_ticket: opts.host_ticket.clone(),
            // A magnet starts its metadata lookup now.
            resolving_since_ms: pending.as_ref().map(|_| now_ms()),
            added_at: now,
            paused_by: if opts.paused {
                Some(PAUSED_BY_USER.to_string())
            } else {
                None
            },
            queued: !opts.paused,
            sequential: opts.sequential,
            pending,
            timing: Timing::new(),
            stats: opts.stats.clone(),
            ..Default::default()
        };

        let result = match &src {
            Source::Magnet(m) => {
                let (id, hash) = Self::parse_id(&m.info_hash)?;
                if self.session.is_restore_deferred(&id) {
                    return Err(EngineError::duplicate(id));
                }
                if self.is_known(&id, hash) {
                    if opts.restore_from_backup || m.discovery != Discovery::Normal {
                        return Err(EngineError::duplicate(id));
                    }
                    let merged = self.merge_duplicate_trackers(&id, &m.trackers);
                    return Err(EngineError::duplicate_merged(id, merged));
                }
                let pending = PendingAdd {
                    source: source.trim().to_string(),
                    name: m.name.clone(),
                    only_files: opts.only_files.clone(),
                    output_folder: opts.output_folder.clone(),
                    sequential: opts.sequential,
                    file_priorities: opts.file_priorities.clone(),
                    error: None,
                    sort: opts.sort,
                    category: opts.category.clone(),
                    sort_folders: (opts.sort == Some(true))
                        .then(|| self.config.lock().sort_by_type.folders.clone()),
                    folder_exact: opts.restore_from_backup && opts.restore_folder_exact
                        && opts.output_folder.as_deref().is_some_and(|folder| !folder.trim().is_empty()),
                    keep_missing_files: opts.keep_missing_files,
                    foreign_left: Vec::new(),
                    total_bytes: 0,
                };
                let mut initial = initial_meta(Some(pending.clone()));
                let (claim, result) = if opts.restore_from_backup {
                    initial.backup_instance_id = crate::meta::backup_instance_id();
                    self.claim_restored(&id, initial, pause_epoch)?
                } else {
                    let claim = self.claim_fresh(&id, initial)
                        .ok_or_else(|| EngineError::duplicate(id.clone()))?;
                    let transfer_instance = self.save_fresh_ticket(&id, ticket.as_deref())?;
                    let backup_instance_id = self.meta.lock().get(&id).and_then(|row| row.backup_instance_id.clone());
                    (claim, Self::pending_add_result(&id, transfer_instance, backup_instance_id))
                };
                if opts.down_limit_bps.is_some() || opts.up_limit_bps.is_some() {
                    self.remember_limits(
                        &id,
                        TorrentLimits::new(
                            opts.down_limit_bps.unwrap_or(0),
                            opts.up_limit_bps.unwrap_or(0),
                        ),
                    );
                }
                self.register_pending(id, pending, Some(claim));
                if opts.restore_from_backup {
                    // The saved claim already owns its receipt. Shutdown after the
                    // commit must not turn this accepted add into a rejection.
                    return Ok(result);
                }
                result
            }
            Source::Url(_) | Source::File(_) => {
                let mut resolved = self.run(
                    Duration::from_secs(50),
                    self.resolve_source(&src, source, Some(Duration::from_secs(45))),
                )??;
                if let Some(expected) = &opts.tracker_only_hash {
                    if !expected.eq_ignore_ascii_case(&resolved.info_hash) {
                        return Err(EngineError::new(
                            ErrorCode::InvalidSource,
                            "This file is for a different torrent. Try another result.",
                        ));
                    }
                    resolved.private = true;
                }
                let (id, hash) = Self::parse_id(&resolved.info_hash)?;
                let deferred = self.session.is_restore_deferred(&id);
                // Only Restore submits the preview hash. If removal wins after
                // validation, retry_saved fails under the runtime lock.
                if let Some(expected) = &opts.repair_info_hash {
                    if expected != &id || !deferred || self.find(hash).is_some() || self.debrid.has_hash(&id) {
                        return Err(stale_repair());
                    }
                    self.retry_saved_with_ticket(&id, hash, Some(resolved.torrent_bytes), opts.host_ticket.as_deref())?;
                    return self.record_torrent_add(ticket.as_deref(), pause_epoch, AddResult {
                        transfer_instance: None,
                        repaired: true,
                        info_hash: id.clone(),
                        id,
                        backup_instance_id: None,
                        needs_choice: None,
                        hold_reason: None,
                        existing: None,
                    });
                }
                // Queue, automatic shares and background adds have no authority
                // to restore a previously active transfer or change its trackers.
                if deferred {
                    return Err(EngineError::duplicate(id));
                }
                if check_debrid && self.debrid.has_hash(&id) {
                    return Err(EngineError::duplicate_in_debrid(id));
                }
                if self.is_known(&id, hash) {
                    if resolved.private {
                        return Err(EngineError::duplicate(id));
                    }
                    let urls = announce_urls_from_torrent(&resolved.torrent_bytes);
                    let merged = self.merge_duplicate_trackers(&id, &urls);
                    return Err(EngineError::duplicate_merged(id, merged));
                }
                if self.shutting_down.load(Ordering::SeqCst) {
                    return Err(EngineError::not_initialized());
                }
                let mut meta = initial_meta(None);
                meta.private_discovery = resolved.private;
                let claim = self.claim_fresh(&id, meta)
                    .ok_or_else(|| EngineError::duplicate(id.clone()))?;
                let transfer_instance = self.save_fresh_ticket(&id, ticket.as_deref())?;
                let backup_instance_id = self.meta.lock().get(&id).and_then(|row| row.backup_instance_id.clone());
                let owner = self.clone();
                let install = async move { owner.install_fresh(claim, resolved, opts).await };
                // Only resolution has a deadline. Once local publication starts, Android
                // needs its actual result for queue marks, Pause all and folder imports.
                let held = self.handle.block_on(self.owned_install(install))?;
                let _ = self.run(OP_TIMEOUT, self.tick_soon());
                let (hold_reason, existing) = if held {
                    let meta = self.meta.lock();
                    (meta.get(&id).and_then(hold_reason_of), meta.get(&id).and_then(existing_of))
                } else {
                    (None, None)
                };
                AddResult {
                    transfer_instance,
                    repaired: false,
                    info_hash: id.clone(),
                    id,
                    backup_instance_id,
                    needs_choice: held.then(|| HEALTH_FILES_FOREIGN.to_string()),
                    hold_reason,
                    existing,
                }
            }
        };
        self.record_torrent_add(ticket.as_deref(), pause_epoch, result)
    }

    fn save_fresh_ticket(
        &self, id: &str, ticket: Option<&str>,
    ) -> Result<Option<String>, EngineError> {
        crate::persistence::on_disk(|| {
            let _save = self.meta_save_lock.lock();
            let mut meta = self.meta.lock();
            if self.shutting_down.load(Ordering::SeqCst) {
                meta.remove(id);
                return Err(EngineError::not_initialized());
            }
            let token = crate::transfer_instance::new();
            meta.update(id, |m| m.transfer_instance = token.clone());
            if let Err(e) = meta.save() {
                warn!("could not save torrent add: {e}");
                if ticket.is_some() {
                    meta.remove(id);
                    return Err(EngineError::internal("Maglev couldn't save this torrent. Try again."));
                }
                meta.update(id, |m| m.transfer_instance = None);
                return Ok(None);
            }
            Ok(token)
        })
    }

    fn record_torrent_add(
        &self, ticket: Option<&str>, pause_epoch: u64, result: AddResult,
    ) -> Result<AddResult, EngineError> {
        if let Some(ticket) = ticket {
            let mut meta = self.meta.lock();
            if self.shutting_down.load(Ordering::SeqCst) {
                return Err(EngineError::not_initialized());
            }
            let row = meta.get_mut(&result.id)
                .filter(|row| row.host_ticket.as_deref() == Some(ticket))
                .ok_or_else(EngineError::not_found)?;
            row.host_pause_epoch = Some(pause_epoch);
            row.host_add_result = Some(Box::new(result.clone()));
        }
        Ok(result)
    }

    pub fn recover_torrent_add(&self, ticket: &str) -> Result<AddResult, EngineError> {
        self.meta.lock().data.torrents.values()
            .find(|m| m.host_ticket.as_deref() == Some(ticket))
            .and_then(|m| m.host_add_result.as_deref().cloned())
            .ok_or_else(EngineError::not_found)
    }

    /// Release only the owning ticket. A late Pause all must have its Android membership before release.
    pub(crate) fn finish_torrent_add(&self, ticket: &str, pause_for_all: bool, abandon: bool) -> TorrentTicketFinish {
        self.finish_torrent_add_with_epoch(ticket, pause_for_all, abandon, torrent_pause_epoch)
    }

    pub(super) fn finish_torrent_add_with_epoch(
        &self, ticket: &str, pause_for_all: bool, abandon: bool, read_pause_epoch: impl FnOnce() -> u64,
    ) -> TorrentTicketFinish {
        crate::persistence::on_disk(|| {
            let _save = self.meta_save_lock.lock();
            let mut meta = self.meta.lock();
            if self.shutting_down.load(Ordering::SeqCst) {
                return TorrentTicketFinish::Failed;
            }
            let Some((id, row)) = meta.data.torrents.iter_mut().find(|(_, m)| m.host_ticket.as_deref() == Some(ticket)) else {
                return TorrentTicketFinish::Failed;
            };
            if !abandon && row.host_add_result.is_none() {
                return TorrentTicketFinish::Failed;
            }
            let id = id.clone();
            let previous = row.clone();
            if pause_for_all || abandon {
                Self::mark_user_paused(row);
            }
            let pause_epoch = row.host_pause_epoch.filter(|_| {
                !pause_for_all && !abandon
                    && !matches!(row.paused_by.as_deref(), Some(PAUSED_BY_USER | PAUSED_BY_SEED_LIMIT))
                    && !matches!(row.health.as_deref(), Some(
                        HEALTH_FILES_CHANGED | HEALTH_FILES_MISSING | HEALTH_FILES_FOREIGN | HEALTH_FILES_MISMATCH | HEALTH_NO_PEERS
                    ))
                    && row.last_error.is_none()
                    && !row.pending.as_ref().and_then(|pending| pending.only_files.as_ref()).is_some_and(Vec::is_empty)
                    && !Id20::from_str(&id).ok().and_then(|hash| self.find(hash)).is_some_and(|h| nothing_selected(&h))
            });

            // Keep the ticket on disk through the slow write. A restart before the next checkpoint
            // will expose it paused, including when a late tap leaves this handoff unfinished.
            if let Err(e) = meta.save() {
                warn!("could not finish torrent add ticket: {e}");
                if !abandon {
                    meta.insert(&id, previous);
                    return TorrentTicketFinish::Failed;
                }
            }

            // This read orders publication against a Pause all tap. The metadata lock still hides
            // the row from lists and the scheduler. There is no disk work after the decision.
            if pause_epoch.is_some_and(|sampled| read_pause_epoch() > sampled) {
                return TorrentTicketFinish::PauseRequired;
            }
            meta.update(&id, |row| {
                row.host_ticket = None;
                row.host_pause_epoch = None;
                row.host_add_result = None;
            });
            TorrentTicketFinish::Published
        })
    }

    fn pending_add_result(
        id: &str, transfer_instance: Option<String>, backup_instance_id: Option<String>,
    ) -> AddResult {
        AddResult {
            transfer_instance,
            repaired: false,
            info_hash: id.to_owned(),
            id: id.to_owned(),
            backup_instance_id,
            needs_choice: None,
            hold_reason: None,
            existing: None,
        }
    }

    pub(super) fn claim_restored(
        &self, id: &str, mut initial: TorrentMeta, pause_epoch: u64,
    ) -> Result<(AdmissionGuard, AddResult), EngineError> {
        if initial.backup_instance_id.is_none() {
            return Err(crate::transfer_instance::not_saved());
        }
        crate::persistence::on_disk(|| {
            let _save = self.meta_save_lock.lock();
            let mut meta = self.meta.lock();
            if self.shutting_down.load(Ordering::SeqCst) {
                return Err(EngineError::not_initialized());
            }
            initial.transfer_instance = Some(crate::transfer_instance::new()
                .ok_or_else(crate::transfer_instance::not_saved)?);
            let result = Self::pending_add_result(
                id, initial.transfer_instance.clone(), initial.backup_instance_id.clone(),
            );
            if initial.host_ticket.is_some() {
                initial.host_pause_epoch = Some(pause_epoch);
                initial.host_add_result = Some(Box::new(result.clone()));
            }
            let claim = self.claim_fresh_locked(&mut meta, id, initial)
                .ok_or_else(|| EngineError::duplicate(id.to_owned()))?;
            // A tick or the shutdown checkpoint must never save the inserted row
            // between a failed publication and its rollback.
            if let Err(e) = meta.save() {
                warn!("could not save restored torrent add: {e}");
                meta.remove(id);
                return Err(crate::transfer_instance::not_saved());
            }
            Ok((claim, result))
        })
    }

    pub(super) fn claim_fresh(&self, id: &str, initial: TorrentMeta) -> Option<AdmissionGuard> {
        self.claim_fresh_locked(&mut self.meta.lock(), id, initial)
    }

    fn claim_fresh_locked(
        &self, meta: &mut MetaStore, id: &str, initial: TorrentMeta,
    ) -> Option<AdmissionGuard> {
        // Both file and magnet callers can pass is_known before either has inserted a row.
        if meta.contains(id) || self.admitting.lock().contains_key(id) {
            return None;
        }
        // A file may wait longer than the orphan grace period before its worker runs.
        // Transfer ownership with the job, starting under the same lock as the insert.
        let claim = AdmissionGuard::new(self, id);
        meta.insert(id, initial);
        Some(claim)
    }

    pub(super) async fn owned_install(
        &self,
        install: impl Future<Output = Result<bool, EngineError>> + Send + 'static,
    ) -> Result<bool, EngineError> {
        // The same worker owns session publication and metadata cleanup through completion.
        super::tick::off_workers(&self.handle, move || install)
            .await
            .map_err(|_| EngineError::internal("Couldn't finish adding this torrent"))?
    }

    pub(super) async fn install_fresh(
        &self, claim: AdmissionGuard, resolved: Resolved, opts: AddOptions,
    ) -> Result<bool, EngineError> {
        let id = &claim.id;
        debug_assert_eq!(id, &resolved.info_hash);
        match self.add_resolved(&resolved, &opts).await {
            Ok(AddOutcome::Added { sorted_into, sort_fallback }) => {
                self.meta.lock().update(id, |m| {
                    m.sorted_into = sorted_into;
                    m.sort_fallback = sort_fallback;
                });
                self.save_meta();
                Ok(false)
            }
            Ok(AddOutcome::Held) => Ok(true),
            // The record is written, and there is nothing to ask.
            Ok(AddOutcome::Waiting) => Ok(false),
            Err(e) => {
                self.meta.lock().remove(id);
                self.save_meta();
                Err(e)
            }
        }
    }

    pub(super) fn spawn_pending(self: &Arc<Self>, id: String, pending: PendingAdd) {
        self.register_pending(id, pending, None);
    }

    /// Register under the same locks as Remove. A fresh magnet keeps its claim
    /// until its settings are saved and its task can take over.
    fn register_pending(self: &Arc<Self>, id: String, pending: PendingAdd, claim: Option<AdmissionGuard>) {
        let meta = self.meta.lock();
        if AdmissionGuard::is_removing(self, &id)
            || meta.get(&id).and_then(|m| m.pending.as_ref()) != Some(&pending)
        {
            return;
        }
        let me = self.clone();
        let task_id = id.clone();
        let mut tasks = self.pending_tasks.lock();
        let task = self.handle.spawn(async move {
            me.run_pending(id, pending).await;
        });
        tasks.insert(task_id, task);
        drop(claim);
    }

    /// Called with metadata locked, in the same lock order as expiry. A retry
    /// can have exactly the same source and folder while the old task is stopping.
    fn owns_pending_attempt(&self, id: &str) -> bool {
        let me = tokio::task::try_id();
        self.pending_tasks.lock().get(id).is_some_and(|task| Some(task.id()) == me)
    }

    /// Hand off from peer lookup to installation under the same lock that expires lookups.
    /// Once resolved, a wait for the files or the session store is not a wait for peers.
    fn begin_pending_install(&self, id: &str, pending: &PendingAdd) -> bool {
        let mut meta = self.meta.lock();
        if !self.owns_pending_attempt(id) {
            return false;
        }
        let Some(m) = meta.get_mut(id) else { return false };
        if m.health.as_deref() == Some(HEALTH_NO_PEERS) || !m.pending.as_ref().is_some_and(|p| {
            p.source == pending.source
                && p.output_folder == pending.output_folder
                && p.folder_exact == pending.folder_exact
        }) {
            return false;
        }
        if m.resolving_since_ms.take().is_some() {
            meta.mark_dirty();
        }
        true
    }

    pub(super) async fn run_pending(self: Arc<Self>, id: String, pending: PendingAdd) {
        let mut publication = None;
        let mut private = None;
        let outcome: Result<AddOutcome, EngineError> = async {
            let src = parse_source(&pending.source)?;
            // Counts the peers the DHT returns, so the pending row can say how many it has found.
            // Dropped when the lookup ends or the task is aborted. Keyed by the pending id (the normalised hex
            // hash), which is what the pending row looks the count up by; a base32 magnet's own hash differs.
            let _lookup = match &src {
                Source::Magnet(m) => Some(self.begin_resolve(&id, m.discovery == Discovery::Private)?),
                _ => None,
            };
            // Pending work uses the original discovery policy even after a restart.
            let mut resolved = self.resolve_source(&src, &pending.source, None).await?;
            // A torrent that is held waits as a plain file, so its restriction and its magnet's web seeds are read from
            // its record.
            if let (Source::File(_), Some(m)) = (&src, self.meta.lock().get(&id)) {
                resolved.private |= m.private_discovery;
                resolved.web_seeds.extend(m.web_seeds.iter().cloned());
            }
            private = Some(resolved.private);
            let opts = AddOptions {
                default_trackers: Vec::new(),
                host_ticket: None,
                host_pause_epoch: None,
                repair_info_hash: None,
                restore_from_backup: false,
                restore_folder_exact: false,
                only_files: pending.only_files.clone(),
                paused: false,
                output_folder: pending.output_folder.clone(),
                sequential: pending.sequential,
                file_priorities: pending.file_priorities.clone(),
                // Limits for a magnet were saved to the sidecar when it was added.
                down_limit_bps: None,
                up_limit_bps: None,
                sort: pending.sort,
                category: pending.category.clone(),
                stats: None,
                tracker_only_hash: None,
                sort_folders: pending.sort_folders.clone(),
                folder_exact: pending.folder_exact,
                foreign_left: pending.foreign_left.clone(),
                keep_missing_files: pending.keep_missing_files,
            };
            // Another transfer holding one of these files is a wait, not an error: tried again, a little later each
            // time, until it lets go. Removed, or answered differently, meanwhile: add nothing.
            let mut wait = PENDING_BUSY_FIRST_WAIT;
            loop {
                if !self.begin_pending_install(&id, &pending) {
                    return Err(EngineError::not_found());
                }
                match self.install_resolved(&resolved, &opts, Some((&id, &mut publication))).await {
                    Err(e) if is_files_busy(&e) => {
                        tokio::time::sleep(wait).await;
                        wait = (wait * 2).min(PENDING_BUSY_MAX_WAIT);
                    }
                    other => break other,
                }
            }
        }
        .await;
        let mut held_copy: Option<PathBuf> = None;
        // The torrent is in the session already: the session says whether it is restricted. Asked before the record is locked.
        if matches!(&outcome, Err(e) if e.code == ErrorCode::Duplicate) {
            let there = Self::parse_id(&id).ok().and_then(|(_, h)| self.find(h));
            private = there.map(|h| h.maglev_private().unwrap_or(true));
        }
        {
            let mut meta = self.meta.lock();
            // A resolution error can bypass begin_pending_install entirely.
            if !self.owns_pending_attempt(&id) {
                return;
            }
            match outcome {
                // Held for the user's folder choice: `hold_for_choice` already wrote the record.
                Ok(AddOutcome::Held) => {}
                // Held until its folder is open: `wait_for_folder` did too.
                Ok(AddOutcome::Waiting) => {}
                Ok(AddOutcome::Added { sorted_into, sort_fallback }) => {
                    meta.update(&id, |m| {
                        // An unclassified result is settled by its metadata: private rules, or no restriction left.
                        m.private_discovery = private.unwrap_or(m.private_discovery);
                        m.pending = None;
                        m.resolving_since_ms = None;
                        // `add_resolved` may just have asked about files a take-over found different (nothing of
                        // Maglev's left to check): that question must survive, or the torrent would count as done
                        // with nothing selected.
                        if m.health.as_deref() != Some(HEALTH_FILES_MISMATCH) {
                            m.health = None;
                        }
                        m.web_seeds = Vec::new();
                        // A folder the user picked for a held torrent isn't sorted again; the type folder
                        // recorded when it was held stays, so the copy to a storage folder still uses it.
                        if !pending.folder_exact {
                            m.sorted_into = sorted_into;
                            m.sort_fallback = sort_fallback;
                        }
                    });
                    // A torrent that was held is in the session now; its saved copy is no longer needed.
                    let held = held_torrent_path(&self.session_dir, &id);
                    if Path::new(&pending.source) == held.as_path() {
                        held_copy = Some(held);
                    }
                }
                Err(e) if e.code == ErrorCode::Duplicate => {
                    meta.update(&id, |m| {
                        m.private_discovery = private.unwrap_or(m.private_discovery);
                        m.pending = None;
                        m.resolving_since_ms = None;
                    });
                }
                Err(e) => {
                    meta.update(&id, |m| {
                        if m.health.as_deref() == Some(HEALTH_NO_PEERS) {
                            return;
                        }
                        // Only the add this run was for gets its error; a stale run leaves the record alone.
                        let same = |p: &PendingAdd| p.source == pending.source && p.output_folder == pending.output_folder;
                        if let Some(p) = m.pending.as_mut().filter(|p| same(p)) {
                            p.error = Some(ErrorInfo {
                                code: e.code,
                                message: e.message.clone(),
                            });
                        }
                    });
                }
            }
        }
        // File work only once the meta lock is released.
        if let Some(held) = held_copy {
            let _ = std::fs::remove_file(&held);
        }
        self.save_meta();
        // Only this task's own entry: a folder answer may already have started the next add under this id.
        let me = tokio::task::try_id();
        let mut tasks = self.pending_tasks.lock();
        if tasks.get(&id).is_some_and(|t| Some(t.id()) == me) {
            tasks.remove(&id);
        }
    }

    pub(super) fn resume_pending_adds(self: &Arc<Self>) {
        let todo: Vec<(String, PendingAdd)> = {
            let meta = self.meta.lock();
            meta.data
                .torrents
                .iter()
                .filter_map(|(id, m)| m.pending.clone().map(|p| (id.clone(), p)))
                .collect()
        };
        for (id, mut p) in todo {
            // A crash can leave both the pending add and its saved session row.
            if self.session.is_restore_deferred(&id) {
                continue;
            }
            let in_session = Self::parse_id(&id).ok().and_then(|(_, h)| self.find(h));
            if let Some(h) = in_session {
                // Closed after the add and before this record was saved. The session's record has the settled answer.
                let private = h.maglev_private().unwrap_or(true);
                self.meta.lock().update(&id, |m| {
                    m.private_discovery = private;
                    m.pending = None;
                    m.resolving_since_ms = None;
                });
                continue;
            }
            // Held for the user's folder choice: it waits, untouched, until the user answers.
            let held = self
                .meta
                .lock()
                .get(&id)
                .map(|m| m.health.as_deref() == Some(HEALTH_FILES_FOREIGN))
                .unwrap_or(false);
            // Choosing a folder clears the hold before the worker replaces the saved file.
            // Older saves omit the privacy bit. Trust only our own copy with a matching hash.
            // Match by filename like sweep_held_torrents because Android aliases the data directory.
            let retained = held_torrent_path(&self.session_dir, &id);
            if held || Path::new(&p.source).file_name() == retained.file_name() {
                let public = Self::parse_id(&id).ok().is_some_and(|(key, hash)| {
                    std::fs::read(held_torrent_path(&self.session_dir, &key)).ok().is_some_and(|bytes| {
                        librqbit::torrent_from_bytes(&bytes)
                            .is_ok_and(|t| t.info_hash == hash && !t.info.data.private)
                    })
                });
                if !public {
                    self.meta.lock().update(&id, |m| m.private_discovery = true);
                }
            }
            if held {
                continue;
            }
            // Waits for its folder: Kotlin lets it go once that is open (`go_on_held`).
            if self.meta.lock().get(&id).is_some_and(waits_for_storage) {
                continue;
            }
            p.error = None;
            // The lookup starts over, so its clock does too. A magnet that had given up (`no_peers`)
            // stays quiet until the user or the hourly retry asks again.
            let given_up = self
                .meta
                .lock()
                .get(&id)
                .map(|m| m.health.as_deref() == Some(HEALTH_NO_PEERS))
                .unwrap_or(false);
            // A restart inside the ten minute window keeps the clock; otherwise a magnet on a phone whose
            // engine restarts every few minutes would never reach `no_peers`.
            let timeout_secs = self.config.lock().peer_timeout_secs;
            self.meta.lock().update(&id, |m| {
                m.pending = Some(p.clone());
                if !given_up {
                    m.resolving_since_ms = Some(carry_resolving_since(
                        m.resolving_since_ms,
                        now_ms(),
                        peer_timeout_ms(timeout_secs),
                    ));
                }
            });
            if !given_up {
                self.spawn_pending(id, p);
            }
        }
    }
}

impl MaglevEngine {
    /// Runs `op` on a torrent while it is paused. A live torrent is paused first and started again
    /// afterwards, under the tick lock, as `remove_files` does. A torrent that is checking or in error
    /// is `INVALID_STATE`.
    pub(super) async fn with_paused<T, E: std::fmt::Display>(
        &self,
        id: &str,
        h: &Handle20,
        op: impl FnOnce() -> Result<T, E>,
    ) -> Result<T, EngineError> {
        let _tick = self.tick_lock.lock().await;
        self.reject_if_moving(id)?;
        let was_live = match h.stats().state {
            TorrentStatsState::Live => true,
            TorrentStatsState::Paused => false,
            _ => {
                return Err(EngineError::new(
                    ErrorCode::InvalidState,
                    "Wait until the torrent has been checked.",
                ))
            }
        };
        if was_live {
            // librqbit restarts its upload counter when a torrent goes live again.
            let uploaded_now = h.stats().uploaded_bytes;
            self.meta.lock().update(id, |m| {
                let (_, base, last) = uploaded_total(m.uploaded_base, m.last_uploaded_seen, uploaded_now);
                m.uploaded_base = base;
                m.last_uploaded_seen = last;
            });
            self.session.pause(h).await.map_err(|e| {
                let (code, message) = classify_runtime_error(&format!("{e:#}"));
                EngineError::new(code, message)
            })?;
        }
        let result = op();
        if was_live {
            if let Err(e) = self.session.unpause(h).await {
                warn!("could not restart the torrent: {e:#}");
                self.meta.lock().update(id, |m| {
                    if m.paused_by.is_none() {
                        m.queued = true;
                    }
                });
            } else {
                self.repause_if_held(id, h).await;
            }
        }
        result.map_err(|e| {
            let (code, message) = classify_runtime_error(&format!("{e:#}"));
            if code == ErrorCode::Internal {
                EngineError::internal("Couldn't change those files. Try again in a moment.")
            } else {
                EngineError::new(code, message)
            }
        })
    }

    #[cfg(test)]
    pub fn resolve_files(
        self: &Arc<Self>, id: &str, action: &str, indices_json: &str, dir: &str,
    ) -> Result<(), EngineError> {
        self.resolve_unshared_files(id, action, indices_json, dir, &SavedElsewhere::new())
    }

    /// `nativeResolveFiles`: what the user chose for files that went missing or changed, and the
    /// Needs your choice answers. `stop`, `again` (Use same folder), `folder` (Pick a folder),
    /// `recheck` (for changed files) and `skip_mismatch` / `replace_mismatch` (files that were there and don't match). A torrent held before it was added takes only `folder`.
    #[cfg(test)]
    pub fn resolve_unshared_files(
        self: &Arc<Self>,
        id: &str,
        action: &str,
        indices_json: &str,
        dir: &str,
        saved: &SavedElsewhere,
    ) -> Result<(), EngineError> {
        self.resolve_files_checked(id, action, indices_json, dir, "null", saved)
    }

    pub fn resolve_files_checked(
        self: &Arc<Self>,
        id: &str,
        action: &str,
        indices_json: &str,
        dir: &str,
        file_selection_json: &str,
        saved: &SavedElsewhere,
    ) -> Result<(), EngineError> {
        if action == "stop" {
            let selection: super::control::FileRemovalSelection = serde_json::from_str(file_selection_json)
                .map_err(|_| crate::transfer_instance::stale())?;
            let indices: HashSet<u32> = serde_json::from_str(indices_json)
                .map_err(|_| EngineError::new(ErrorCode::InvalidSource, "The file choices couldn't be read"))?;
            if selection.files.iter().map(|file| file.index).collect::<HashSet<_>>() != indices {
                return Err(crate::transfer_instance::stale());
            }
            return self.remove_selected_files(id, &selection, true, saved).map(|_| ());
        }
        let (id, hash) = Self::parse_id(id)?;
        let Some(h) = self.find(hash) else {
            return self.resolve_held(&id, action, dir);
        };
        let busy = |why: &str| EngineError::new(ErrorCode::InvalidState, why);
        if self.moves.lock().contains_key(&id) {
            return Err(busy("This torrent is moving. Wait for the move to finish."));
        }
        if matches!(rq_state(&h.stats()), RqState::Initializing { .. }) {
            return Err(busy("Wait until the torrent has been checked."));
        }
        let bad_indices = || EngineError::new(ErrorCode::InvalidArgument, "The file choices couldn't be read");
        let parse_indices = || -> Result<Vec<u32>, EngineError> {
            let v: Vec<u32> = serde_json::from_str(indices_json).map_err(|_| bad_indices())?;
            if v.is_empty() {
                return Err(EngineError::new(ErrorCode::InvalidArgument, "Pick at least one file"));
            }
            Ok(v)
        };
        match action {
            "again" => {
                let indices = parse_indices()?;
                super::move_on::folder_is_read_only(&h)?;
                let set = self.valid_file_set(&h, &indices)?;
                self.run(DELETE_TIMEOUT, self.with_paused(&id, &h, || h.forget_files_data(&set)))??;
                // Progress went down on purpose; the snapshot of those files is stale.
                // A resume that found the files gone left a FILES_MISSING error behind; the planner
                // never restarts an errored torrent, so it would stay stopped after "Download again".
                // The tag, the count and the pause the tag left go in one update, so no tick sees the torrent let go
                // while still tagged. A seed-limit stop goes too (waived until finished again); a pause by the user
                // stays (`release_for_download`).
                self.meta.lock().update(&id, |m| {
                    m.max_progress_bytes = 0;
                    if m.last_error.as_ref().map(|e| e.code) == Some(ErrorCode::FilesMissing) {
                        m.last_error = None;
                    }
                    m.health = None;
                    m.lost_files.clear();
                    m.missing.clear();
                    release_for_download(m);
                });
                self.save_meta();
                self.forget_file_snapshot(&id);
            }
            "folder" => {
                self.refuse_folder_change_if_debrid_owns(&id)?;
                let picked = picked_dir(dir)?;
                let current = h.output_folder().to_path_buf();
                let (is_mismatch, mismatch) = {
                    let meta = self.meta.lock();
                    match meta.get(&id).filter(|m| m.health.as_deref() == Some(HEALTH_FILES_MISMATCH)) {
                        Some(m) => (true, m.mismatch.clone()),
                        None => (false, Vec::new()),
                    }
                };
                let mut only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
                let mut restored_only: Option<Vec<usize>> = None;
                if is_mismatch && !mismatch.is_empty() {
                    let set = self.valid_file_set(&h, &mismatch)?;
                    if let Some(ref mut o) = only {
                        if !set.is_subset(o) {
                            o.extend(set.iter().copied());
                            let mut sorted: Vec<usize> = o.iter().copied().collect();
                            sorted.sort_unstable();
                            restored_only = Some(sorted);
                        }
                    }
                }
                let (file_count, rel) = h
                    .with_metadata(|md| {
                        let rel: Vec<String> = md
                            .file_infos
                            .iter()
                            .enumerate()
                            .filter(|(i, fi)| !fi.attrs.padding && only.as_ref().is_none_or(|o| o.contains(i)))
                            .map(|(_, fi)| fi.relative_filename.to_string_lossy().into_owned())
                            .collect();
                        (md.file_infos.len(), rel)
                    })
                    .map_err(|_| busy("Wait until the torrent has been checked."))?;
                let name = h.name().unwrap_or_default();
                let target = choose_torrent_dir(&picked, &name, file_count, &rel, &|p| p.exists());
                if target == current {
                    if is_mismatch {
                        return Err(EngineError::new(
                            ErrorCode::Permission,
                            "That folder holds the old files. Pick a different folder.",
                        ));
                    }
                    // The same folder helps only once the files are back; otherwise the choice stays open.
                    let stats = h.stats();
                    let still_gone = self
                        .judge_files(&id, &h, &stats)
                        .map(|(_, states)| states.iter().any(|(_, s)| *s == FileState::Missing))
                        .unwrap_or(true);
                    if still_gone {
                        return Err(EngineError::new(
                            ErrorCode::FilesMissing,
                            "Those files still aren't in that folder.",
                        ));
                    }
                    self.run(DELETE_TIMEOUT, self.recheck_async(&id, hash, &h, None, None, false))??;
                } else {
                    // Checked like an add: never write into an earlier install's files or a folder Maglev
                    // can't write, so the torrent is never left without a folder.
                    if foreign_file_in(&target, &rel, &can_open_for_write) {
                        return Err(foreign_folder_error());
                    }
                    probe_writable(&target).map_err(|_| {
                        crate::folder_access::refusal(
                            &target,
                            EngineError::new(ErrorCode::Permission, "Maglev can't write to that folder. Pick another one."),
                        )
                    })?;
                    // Same as Move without copying: add the torrent back at the new folder and check it, so
                    // pieces already there are kept. The old files stay where they are.
                    self.run(
                        DELETE_TIMEOUT,
                        self.recheck_async(
                            &id,
                            hash,
                            &h,
                            Some(target.to_string_lossy().into_owned()),
                            restored_only,
                            false,
                        ),
                    )??;
                    let old = current.to_string_lossy().into_owned();
                    self.meta.lock().update(&id, |m| {
                        m.old_folder = Some(old);
                        if is_mismatch && m.health.as_deref() == Some(HEALTH_FILES_MISMATCH) {
                            m.health = None;
                        }
                        m.mismatch.clear();
                        m.kept_aside.clear();
                        m.ready = None;
                        if m.paused_by.as_deref() == Some(HEALTH_FILES_MISMATCH) {
                            m.paused_by = None;
                            m.queued = true;
                        }
                    });
                }
                self.set_meta_health(&id, None);
            }
            "recheck" => {
                self.run(DELETE_TIMEOUT, self.recheck_async(&id, hash, &h, None, None, true))??;
                self.set_meta_health(&id, None);
            }
            // The answer to `files_mismatch`: files that were there and match nothing. Skip them leaves them exactly
            // as they are and downloads the rest; Replace deletes them and downloads them fresh.
            "skip_mismatch" | "replace_mismatch" => {
                let mismatch: Vec<u32> = {
                    let meta = self.meta.lock();
                    match meta.get(&id).filter(|m| m.health.as_deref() == Some(HEALTH_FILES_MISMATCH)) {
                        Some(m) => m.mismatch.clone(),
                        None => return Err(busy("Nothing here is waiting for a choice.")),
                    }
                };
                let set = self.valid_file_set(&h, &mismatch)?;
                if action == "skip_mismatch" {
                    let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
                    let keep: HashSet<usize> = h
                        .with_metadata(|md| {
                            md.file_infos
                                .iter()
                                .enumerate()
                                .filter(|(i, fi)| !fi.attrs.padding && only.as_ref().is_none_or(|o| o.contains(i)) && !set.contains(i))
                                .map(|(i, _)| i)
                                .collect()
                        })
                        .map_err(|_| busy("Wait until the torrent has been checked."))?;
                    self.run(OP_TIMEOUT, async {
                        self.session.update_only_files(&h, &keep).await.map_err(|_| {
                            EngineError::internal("Couldn't skip those files right now. Try again in a moment.")
                        })
                    })??;
                } else {
                    super::move_on::folder_is_read_only(&h)?;
                    if !self.files_to_keep(&id, &h, Some(&set), saved).is_empty() {
                        return Err(super::move_on::old_files_stay());
                    }
                    // The torrent forgets what it held of them and lets go of the files; the old bytes are then deleted
                    // here, so nothing of the file that matched nothing is left to be mistaken for a download.
                    let folder = h.output_folder().to_path_buf();
                    let names: Vec<PathBuf> = h
                        .with_metadata(|md| {
                            set.iter().filter_map(|i| md.file_infos.get(*i)).map(|fi| fi.relative_filename.clone()).collect()
                        })
                        .map_err(|_| busy("Wait until the torrent has been checked."))?;
                    self.run(
                        DELETE_TIMEOUT,
                        self.with_paused(&id, &h, || -> Result<(), String> {
                            h.forget_files_data(&set).map_err(|e| format!("{e:#}"))?;
                            for rel in &names {
                                match std::fs::remove_file(folder.join(rel)) {
                                    Ok(()) => {}
                                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                                    Err(e) => return Err(e.to_string()),
                                }
                            }
                            Ok(())
                        }),
                    )??;
                    // Another app's file a take-over left was kept out of the torrent; now that it is gone it downloads.
                    let only: Option<HashSet<usize>> = h.only_files().map(|o| o.into_iter().collect());
                    if let Some(only) = only.filter(|o| !set.is_subset(o)) {
                        let all: HashSet<usize> = only.union(&set).copied().collect();
                        self.run(OP_TIMEOUT, async {
                            self.session.update_only_files(&h, &all).await.map_err(|_| {
                                EngineError::internal("Couldn't add those files back right now. Try again in a moment.")
                            })
                        })??;
                    }
                    self.forget_file_snapshot(&id);
                }
                self.meta.lock().update(&id, |m| {
                    m.health = None;
                    m.mismatch.clear();
                    m.kept_aside.clear();
                    // The planner paused it under this tag; clearing the tag lets it queue again.
                    if m.paused_by.as_deref() == Some(HEALTH_FILES_MISMATCH) {
                        m.paused_by = None;
                        m.queued = true;
                    }
                });
                self.save_meta();
            }
            _ => {
                return Err(EngineError::new(
                    ErrorCode::InvalidArgument,
                    "That isn't something Maglev can do with these files",
                ))
            }
        }
        let _ = self.run(OP_TIMEOUT, self.tick_soon());
        Ok(())
    }

    /// Pick a folder for a torrent held before it was added (`files_foreign`). The chosen folder is
    /// checked like an add: the same folder again, or an earlier install's files there, keep it held and
    /// answer `PERMISSION`, so the dialog can come back. Otherwise the torrent is added there and checked;
    /// the earlier install's files stay where they are.
    ///
    /// Lock order: the debrid store is asked first with no engine lock held; the meta lock is taken twice,
    /// briefly, and never across disk work. The second section re-checks that the torrent is still held with
    /// the same `.torrent` before it switches it, so two answers at once can't both add it.
    fn resolve_held(self: &Arc<Self>, id: &str, action: &str, dir: &str) -> Result<(), EngineError> {
        self.refuse_folder_change_if_debrid_owns(id)?;
        let (pending, longer) = {
            let meta = self.meta.lock();
            let m = meta.get(id).ok_or_else(EngineError::not_found)?;
            if m.health.as_deref() != Some(HEALTH_FILES_FOREIGN) {
                // Still known but no longer held: an earlier answer already gave it a folder and its add is
                // under way (it isn't in the session yet, so it came here).
                if m.pending.as_ref().is_some_and(|p| p.folder_exact) {
                    return Err(EngineError::new(ErrorCode::InvalidState, "This torrent already has a folder."));
                }
                return Err(EngineError::not_found());
            }
            (m.pending.clone().ok_or_else(EngineError::not_found)?, m.hold_reason.as_deref() == Some(HOLD_LONGER))
        };
        if action != "folder" {
            return Err(EngineError::new(ErrorCode::InvalidArgument, "Pick a folder for this torrent first."));
        }
        let picked = picked_dir(dir)?;
        let bytes = std::fs::read(&pending.source)
            .map_err(|_| EngineError::internal("This torrent's info is gone. Remove it and add it again."))?;
        let (name, file_count, files) = torrent_files(&bytes, &pending)?;
        let rel: Vec<String> = files.iter().map(|(p, _)| p.clone()).collect();
        let target = choose_torrent_dir(&picked, &name, file_count, &rel, &|p| p.exists());
        let old = pending.output_folder.clone().unwrap_or_default();
        // Picking the folder that holds the old files, or its parent (which lands in the same `<name>`
        // folder), would only meet the same files again.
        if target.as_path() == Path::new(&old) {
            let message = if longer {
                "That folder holds the bigger file. Pick a different folder."
            } else {
                "That folder holds the old files. Pick a different folder."
            };
            return Err(EngineError::new(ErrorCode::Permission, message));
        }
        if foreign_file_in(&target, &rel, &can_open_for_write) {
            return Err(foreign_folder_error());
        }
        if longer_file_in(&target, &files) {
            return Err(longer_folder_error());
        }
        probe_writable(&target)
            .map_err(|_| {
                let e = EngineError::new(ErrorCode::Permission, "Maglev can't write to that folder. Pick another one.");
                crate::folder_access::refusal(&target, e)
            })?;
        let source = pending.source.clone();
        let mut next = pending;
        next.output_folder = Some(target.to_string_lossy().into_owned());
        next.folder_exact = true;
        next.error = None;
        let mut switched = false;
        self.meta.lock().update(id, |m| {
            let still_held = m.health.as_deref() == Some(HEALTH_FILES_FOREIGN)
                && m.pending.as_ref().is_some_and(|p| p.source == source);
            if !still_held {
                return;
            }
            switched = true;
            m.pending = Some(next.clone());
            m.health = None;
            m.hold_reason = None;
            m.existing = None;
            if m.paused_by.as_deref() == Some(HEALTH_FILES_FOREIGN) {
                m.paused_by = None;
            }
            m.queued = true;
            m.old_folder = (!old.is_empty()).then(|| old.clone());
        });
        if !switched {
            return Err(EngineError::new(ErrorCode::InvalidState, "This torrent already has a folder."));
        }
        self.save_meta();
        self.spawn_pending(id.to_string(), next);
        Ok(())
    }

    /// A torrent a debrid job still fetches keeps its folder: the job's own downloads write there. A job that
    /// handed the torrent over ("Download directly") no longer counts, so a torrent held at that hand-over can
    /// still be given a folder. Asked with no engine lock held, because the debrid store takes its own lock and
    /// may call back into the engine.
    pub(super) fn refuse_folder_change_if_debrid_owns(&self, id: &str) -> Result<(), EngineError> {
        if self.debrid.owns_hash(id) {
            return Err(EngineError::new(
                ErrorCode::InvalidState,
                "A debrid service is downloading this torrent. Its folder can't change.",
            ));
        }
        Ok(())
    }

    /// The indices as a set, checked against the torrent's real (non-padding) files.
    fn valid_file_set(&self, h: &Handle20, indices: &[u32]) -> Result<HashSet<usize>, EngineError> {
        let valid: HashSet<usize> = h
            .with_metadata(|md| {
                md.file_infos
                    .iter()
                    .enumerate()
                    .filter(|(_, fi)| !fi.attrs.padding)
                    .map(|(i, _)| i)
                    .collect::<HashSet<usize>>()
            })
            .map_err(|_| EngineError::not_found())?;
        let mut set = HashSet::with_capacity(indices.len());
        for i in indices {
            let idx = *i as usize;
            if !valid.contains(&idx) {
                return Err(EngineError::new(
                    ErrorCode::InvalidArgument,
                    "One of those files isn't in the torrent",
                ));
            }
            set.insert(idx);
        }
        Ok(set)
    }
}
