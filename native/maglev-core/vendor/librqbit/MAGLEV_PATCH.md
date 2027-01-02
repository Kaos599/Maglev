# Maglev patch to librqbit 9.1.0

## Restricted discovery

`src/session.rs`: `AddTorrentOptions.private_discovery` defaults to false. A restricted magnet lookup requires a usable
supplied tracker, removes initial peers, and suppresses DHT, local discovery and session trackers before metadata is
known. The caller must carry the restriction through every metadata retry.

With metadata known, the option makes the torrent private whatever its own flag says, because many private trackers never
set it. `ManagedTorrentOptions.private_discovery` keeps it, `SerializedTorrent.private_discovery` saves it (missing in
older state and left out when false), and a restored torrent gets it back before its first announce. Every check of the
info dictionary's flag now asks `ManagedTorrentShared::is_private`, and `ManagedTorrent::maglev_private` gives the embedder
the same answer. The Postgres store, which Maglev does not build, does not save it.

A private torrent uses one tracker. `keep_private_tracker` picks the first usable one, `announce` before `announce-list`
(`add_torrent` puts `announce` first for a private file only), or the first when none is usable. `add_torrent_internal` does
this before the list goes into `ManagedTorrentShared.trackers`, a `HashSet` with no order, so that set holds only the chosen
tracker. The saved .torrent file keeps them all, so every restart and recheck picks the same one again.

Known private torrents also no longer inherit session trackers when they have zero or one tracker. Ordinary public discovery
keeps its existing sources. The embedder must separately suppress its own DHT activity counter for restricted reads.

The metadata reader in `src/peer_info_reader/mod.rs` does not exchange peers. It now advertises peer exchange as
disabled until metadata is known. In `src/torrent_state/live/mod.rs` a managed private torrent also sets the extension
ID to zero, matching the existing check that keeps peer exchange off.

Source: the crates.io package `librqbit 9.1.0` (tag v9.1.0 of github.com/ikatson/rqbit).
Wired in by `[patch.crates-io] librqbit = { path = "vendor/librqbit" }` in `native/maglev-core/Cargo.toml`.

Not copied from the package: `webui/` (an npm project, only used by the `webui` feature, which Maglev keeps off)
and `Cargo.lock`. Everything else is byte-identical except the hunks below.

Why (hunks 1-6): librqbit downloads files in a hardcoded order (sorted by file name, `// TODO: make it configurable`).
Maglev's "Download first" needs to change that order at run time. `ChunkTracker::iter_queued_pieces`
(`src/chunk_tracker.rs:236`) walks `file_priorities` in list order, so replacing that list is enough.

`file_priorities` lives in `TorrentStateLocked`, behind `TorrentStateLive::_locked: RwLock` (`live/mod.rs:131`, `:166`),
so the live list can be replaced under `lock_write`. It is rebuilt every time the torrent goes live
(`TorrentStateLive::new`), so the chosen order is also stored in `ManagedTorrentShared`.

## Hunks (line numbers are in the patched files)

1. `src/torrent_state/mod.rs:198-201` (struct `ManagedTorrentShared`, first new field)
   New field `pub(crate) file_priority_order: parking_lot::Mutex<Option<Vec<usize>>>`. `None` keeps the upstream order.
   The `Shared` struct is used because `TorrentStateLive::new` only has `paused.shared`, not the `ManagedTorrent`.
2. `src/session.rs:1379` (the only constructor of `ManagedTorrentShared`, in `add_torrent`)
   Adds `file_priority_order: Default::default()`.
3. `src/torrent_state/mod.rs:265-276` (`impl ManagedTorrent`)
   New public method `set_file_priority_order(&self, order: Vec<usize>)`. It stores the order, then calls
   `self.live()` (which takes `locked.read()`). A concurrent paused-to-live transition holds `locked.write()` while it
   builds the live state, so either the new live state reads the stored order, or `live()` waits and then updates it.
4. `src/torrent_state/live/mod.rs:175-190`
   New private fn `normalize_file_priority_order(order, file_count)`: drops out-of-range and repeated indices, then
   appends the indices that were not listed, in index order. The result always has `file_count` unique entries.
5. `src/torrent_state/live/mod.rs:278-282` (`TorrentStateLive::new`)
   After the upstream default list is built, replaces it with the stored order when one exists.
6. `src/torrent_state/live/mod.rs:721-726` (`impl TorrentStateLive`)
   New `pub(crate) fn set_file_priority_order(&self, order)`: `lock_write`, then replaces `file_priorities`.

12. `src/limits.rs:15-26` (new `CHUNK_MAX`, `burst_for`) and `src/limits.rs:36` (`Limit::new_inner`)
    The quota is `Quota::per_second(bps).allow_burst(burst_for(bps))` instead of `Quota::per_second(bps)`.
    `burst_for(bps) = min(bps, max(CHUNK_MAX, bps / 8))`, `CHUNK_MAX` = 16 KiB. Why: `per_second` sets the burst to one
    full second of quota, so a 512 KB/s limit averaged 630 KB/s with peaks near 1 MB/s on device. The burst is now about
    125 ms of traffic. It stays at least one chunk (the largest `until_n_ready` request: `CHUNK_SIZE` = 16 KiB, used at
    `live/mod.rs:1752,1758,483,492`), so governor never returns `InsufficientCapacity`. Applies to session and per-torrent limits
    (same struct). Sources: https://docs.rs/governor/0.10.0/governor/struct.Quota.html (`per_second`, `allow_burst`),
    https://docs.rs/governor/0.10.0/governor/struct.RateLimiter.html (`until_n_ready` fails when n > capacity).
    Test: `torrent_limits::tests::burst_is_strict_but_never_below_one_chunk` in maglev-core (imports `librqbit::limits::burst_for`).

Behaviour notes: the order only changes which file's pieces are requested first. It does not weight bandwidth.
Already-requested pieces are not cancelled. Files that are not selected (`only_files`) are skipped by
`iter_queued_pieces` through the `queue_pieces` filter, wherever they sit in the list.

26. `src/storage/filesystem/fs.rs` (`ensure_file_length`)
    Returns early when the open file already has the wanted length. `TorrentStateInitializing` calls it for every
    included file on each start (`torrent_state/initializing.rs`, "Ensure file lengths are correct"); `ftruncate` to the
    same length still updates the file's mtime on Linux/Android, so a finished torrent's files read as "changed" by
    Maglev's file-health check (`file_health.rs`, size and mtime) after every restart. Found on device (0.19 test).

## Per-torrent speed limits (hunks 7-11)

Why: librqbit builds the per-torrent limiter (`TorrentStateLive::ratelimits`) once, from
`AddTorrentOptions.ratelimits` (`ManagedTorrentOptions.ratelimits`, stored immutably in `ManagedTorrentShared.options`),
when the live state is created. Maglev changes it at run time, so the chosen limit is stored in `ManagedTorrentShared`
(same reason as the priority order: `TorrentStateLive::new` only has `paused.shared`) and the live limiter is updated in place.

Checked, no patch needed: the DOWNLOAD path already acquires the per-torrent limiter, then the session limiter
(`src/torrent_state/live/mod.rs:1752` `self.state.ratelimits.prepare_for_download(..)`, then `:1758`
`session.ratelimits.prepare_for_download(..)`), and the upload path does the same (`:479`, `:488`). So no extra call was added.
`Limits::set_download_bps` / `set_upload_bps` (`src/limits.rs`) take `&self` and swap the limiter atomically.

7. `src/torrent_state/mod.rs:203-205` (struct `ManagedTorrentShared`)
   New field `pub(crate) ratelimits_override: parking_lot::Mutex<Option<LimitsConfig>>`. `None` keeps `options.ratelimits`.
   `LimitsConfig` was already imported at `torrent_state/mod.rs:43`.
8. `src/session.rs:1380` (the only constructor of `ManagedTorrentShared`, in `add_torrent`)
   Adds `ratelimits_override: Default::default()`.
9. `src/torrent_state/mod.rs:278-288` (`impl ManagedTorrent`)
   New public method `set_ratelimits(&self, cfg: LimitsConfig)`. It stores `cfg`, then calls `self.live()` and updates the
   live limiter if there is one. Same race argument as hunk 3: a concurrent paused-to-live transition either reads the stored
   value or `live()` waits for it and then updates it.
10. `src/torrent_state/live/mod.rs:290-294` (`TorrentStateLive::new`)
    `Limits::new(..)` now takes the stored override when one exists, otherwise `paused.shared.options.ratelimits` as before.
11. `src/torrent_state/live/mod.rs:728-732` (`impl TorrentStateLive`)
    New `pub(crate) fn set_ratelimits(&self, cfg: crate::limits::LimitsConfig)`: sets the download and upload bps on the live limiter.

Behaviour notes: `None` in `LimitsConfig` means "no per-torrent limit" in that direction. Session limits still apply on top.
The limiter's burst is now `burst_for(bps)` (hunk 12) and librqbit asks for one 16 KiB chunk at a time, so a quota under
16 KiB/s makes the limiter refuse the request and ends the peer task. Maglev raises smaller non-zero values to 16 KiB/s
before calling `set_ratelimits` (`src/torrent_limits.rs`).


## Web seeds, BEP 19 (hunks 13-23)

Source: https://github.com/ikatson/rqbit/pull/739 (open, head 272a3bf, "feat(webseed): download from BEP 19 web seeds"),
applied with `patch -p3` onto the 9.1.0 sources; every hunk below applied without fuzz except the two marked CONFLICT.
`librqbit-core` 9.1.0 is vendored next to this crate (`vendor/librqbit-core`, `[patch.crates-io]`): crates.io package
contents, no LICENSE file in the package (the Apache-2.0 notice from `vendor/librqbit/LICENSE` was copied in), plus the PR's
core hunks (`grep -rn "web_seed\|url_list\|name_utf8\|path_utf8" vendor/librqbit-core/src`).

Taken from the PR:

13. `librqbit-core/src/web_seed.rs` (new): `MAX_WEB_SEEDS` = 64, `is_web_seed_url`, `push_web_seed`, `web_seed_file_url`
    (libtorrent's URL mapping, byte-wise percent encoding), `deserialize_url_list` (string or list, garbage skipped).
14. `librqbit-core/src/lib.rs` (`pub mod web_seed`), `magnet.rs` (`Magnet::web_seeds`, `ws=` parsed and written),
    `torrent_metainfo.rs` (`TorrentMetaV1::url_list`, `TorrentMetaV1Info::name_utf8`, `TorrentMetaV1File::path_utf8`;
    BEP 17 `httpseeds` stays ignored; `url-list` is outside the info dict so the info hash is unchanged).
15. `src/webseed/mod.rs` (new): `WebSeeds` list, `WebSeedState`, `WebSeedStats`, `ManagedTorrent::web_seeds()`,
    `Session::add_web_seed` / `remove_web_seed`, `merge_web_seed_urls`; `src/lib.rs` exports `WebSeedState`, `WebSeedStats`.
16. `src/webseed/worker.rs` (new): one manager task per live torrent, up to 4 workers (one per web seed), runs of up to 8
    pieces / 2 MiB fetched with one HTTP range request per file; padding and empty files are never requested (zeros are fed
    locally); transient errors (timeout, 5xx, 429, 408) back off 2 s doubling to 5 min and honour `Retry-After` (seconds form,
    max 10 min, never shorter than the backoff); 404/403/410/416 mark one file missing; wrong range answers disable the mirror
    for the run; a mirror is disabled after 2 pieces that failed the hash check (and only when the mirror supplied all chunks
    of the piece). Download rate: each filled chunk (at most `CHUNK_SIZE` = 16 KiB, the hunk 12 burst floor) waits on the
    torrent limiter and then the session limiter before it is written.
17. `src/torrent_state/live/web_seed.rs` (new, child of `live`): `web_seed_reserve` (same `acquire_piece` as peers, then
    consecutive queued pieces inside the same file), `web_seed_owns`, `web_seed_release`, `wait_for_web_seed_download_rate`.
18. `src/torrent_state/live/mod.rs`: `mod web_seed;`, `crate::webseed::spawn_web_seeds(&state)` at the end of
    `TorrentStateLive::new`, and `on_received_piece` split: the write/verify tail is now `TorrentStateLive::process_received_chunk`
    (counts `received` bytes, so padding zeros are not counted), which returns `PieceHashFailed` on a failed hash
    (peers still die on it, as before).
19. `src/piece_tracker.rs` (`reserve_queued` + test), `src/chunk_tracker.rs` (`is_piece_queued`).
20. `src/session.rs`: `AddTorrentOptions::{web_seeds, replace_web_seeds, disable_web_seeds}`,
    `SessionOptions::disable_web_seeds`, `Session::disable_web_seeds`, `InternalAddResult::web_seeds` (from the magnet's `ws`
    or the torrent's `url_list`), `reqwest_client` and `try_update_persistence_metadata` made `pub(crate)`.
    CONFLICT with hunks 2/8 (`ManagedTorrentShared` literal): both lines kept, `web_seeds: WebSeeds::new(..)` added after them.
21. `src/torrent_state/mod.rs`: `ManagedTorrentShared::web_seeds`. CONFLICT with hunks 1/7 (same struct tail): new field
    added after `ratelimits_override`.
22. `src/session_persistence/{mod,json}.rs`: web seeds (and the per-torrent disable flag) are saved in the JSON state, so a
    seed removed at run time stays removed after a restart (`replace_web_seeds` is set when the list was stored). This is
    not Postgres persistence; Maglev uses JSON.
23. Struct-literal fixes for the new core fields: `src/create_torrent_file.rs` (`name_utf8`, `path_utf8`, `url_list` only),
    `src/upnp_server_adapter.rs` (test data).

Dropped: Postgres persistence (`session_persistence/postgres.rs`; it is behind the `postgres` feature, which Maglev keeps
off, but that file would need the two new `SerializedTorrent` fields if the feature were ever turned on), the HTTP API
(`api.rs`, `http_api/handlers/*`), the `create_torrent_file.rs` piece-count fix and its tests (create-torrent change), the
`rqbit` CLI, the `tokio/process` dev-dependency, the libtorrent interop tests, and the in-process e2e tests
(`tests/e2e_webseed.rs`, `tests/web_seed_server.rs`; they need upstream test helpers that 9.1.0 does not have, `fake_peer`,
`e2e_have`). The unit tests that live inside the taken files are kept (`web_seed.rs`, `magnet.rs`, `torrent_metainfo.rs`,
`webseed/mod.rs`, `webseed/worker.rs`, `piece_tracker.rs`, `session_persistence/mod.rs`).

Maglev wiring (`native/maglev-core/src/engine.rs`): `Snapshot.web_seeds` = `ManagedTorrent::web_seeds().len()`; the peers list
gets one row per web seed with `client: "Web seed"`, the URL's host as `addr`, and a speed computed from
`WebSeedStats::downloaded_bytes`.

## Remove a file's data (hunk 24)

Why: librqbit can deselect a file (`update_only_files`) but never forgets pieces it already has, and never deletes
a single file of a running torrent. Maglev's "Remove" needs both, and the have bits must go too or a restart (fast
resume) would claim bytes that are gone.

Grounding (upstream code, unchanged): `ChunkTracker` keeps `have` (a `BoxBitV`, disk-backed through the session's bitfield
factory), `queue_pieces`, `chunk_status`, `selected`, `per_file_bytes` and `hns` (`chunk_tracker.rs:15-45`).
Nothing upstream clears a have bit; the only writers are `mark_piece_downloaded` (`:272`) and `ChunkTracker::new`.
`update_only_files` (`:328`) re-derives `selected`, requeues and recomputes `hns`. `per_file_bytes` is rebuilt by
`recalculate_per_file_bytes` (`:187`). The persisted bitfield is flushed by `BitV::flush` (`bitv.rs:141`, `DiskBackedBitV`);
fast resume (`initializing.rs:86-187`) validates one claimed piece per file by hash and clears the whole bitfield if any
fails, so stale have bits would also force a full recheck. `FilesystemStorage` opens every file at `init`
(`storage/filesystem/fs.rs:125-180`), `remove_file` is a plain `std::fs::remove_file` (`:90`), `ensure_file_length` is `set_len` on the open handle (`:94`), and a failed chunk write is
fatal to the torrent (`live/mod.rs:1924-1933`). That last point is why the work is done on a *paused* torrent:
a live one has in-flight pieces and open writers, and closing a handle under them would put the torrent in ERROR.

24. Four additions, all named `remove_files_data`:
    - `src/chunk_tracker.rs:385` `ChunkTracker::remove_files_data(file_infos, new_only_files, removed) -> Result<u64>`:
      runs `update_only_files`, then for every piece in `piece_range` of a removed file clears the have bit and the piece's
      chunk bits and sets its queue bit to `selected[piece]`; recomputes `per_file_bytes` and `hns`. Returns the verified
      bytes the removed files held. Test: `chunk_tracker::tests::test_remove_files_data_clears_inside_and_boundary_pieces`.
    - `src/torrent_state/paused.rs` `TorrentStatePaused::remove_files_data`: check all selected paths against their
      storage descriptors and last known file versions before changing the chunk tracker. Recheck each path immediately
      before unlinking it. Every part of a version has to match. When only the change time of an open file moved
      (`OpenedFileLocked::follow_change_time`), the file is `unproved`: Android can set that time without a write, and an
      edit that puts the modification time back looks the same. It stays unproved through later writes and after the
      descriptor closes, and is refused until `ManagedTorrent::prove_files` has checked all its pieces. Once a descriptor is
      closed the inode number can be used again, so there a moved change time is refused at once, also when the file is
      opened again (`OpenedFileLocked::hold`). A refusal logs the kept and the found version. Truncate and keep a
      descriptor only after the filesystem reports that it has no linked names.
      Stop at the first unlink error. Update selection and tracker only for files already removed, flush the bitfield
      if anything was removed, then report the error.
    - `src/torrent_state/mod.rs` `ManagedTorrent::files_to_prove` and `prove_files`: the caller runs both before a removal
      with files. `files_to_prove` only looks at versions. `prove_files` notes each version
      (`TorrentStorage::start_proof`), checks every piece of those files with `FileOps::check_piece` through descriptors of
      its own (`open_for_proof`), and accepts the files only if nothing moved meanwhile (`finish_proof`). It holds no lock
      while it reads, yields after each piece so that a caller can drop it, and stops when the session stops. Files whose
      version moved during the read are read once more. Tests: `piece_hashes_decide_when_only_the_change_time_moved`
      and the unit tests in `opened_file.rs`.
    - `src/torrent_state/mod.rs:690` `ManagedTorrent::remove_files_data(&HashSet<usize>) -> Result<u64>`: validates indices
      (in range, not padding), computes the new include set (it may be empty: nothing selected, stored as `Some(vec![])`,
      never `None`, which would mean every file), requires `Paused`, runs the above under
      `locked.write()`, then stores `only_files`.
    - `src/session.rs:1645` `Session::remove_files_data(handle, indices)`: the call above plus
      `try_update_persistence_metadata` (the include set lives in the session JSON, `session_persistence/json.rs:148`).
    A live torrent is paused first and started again by the caller (`engine.rs`), exactly as reannounce does, except
    when no file is left selected: such a torrent has nothing to download and stays paused.
    An empty include set survives a restart: the session JSON stores `only_files` as `[]`, `into_add_torrent` hands it
    back as `Some(vec![])`, `compute_only_files` keeps it, and `compute_selected_pieces` then selects no piece. Only the
    magnet form (`so=`) reads an empty list as "none given", and it is used only when no `.torrent` bytes are stored, which
    cannot be the case for a torrent that had files to remove. Test:
    `session_persistence::tests::test_empty_only_files_round_trip`.

Boundary pieces: every piece that overlaps a removed file, wholly inside or shared with a kept file, loses its have bit.
A shared piece cannot be verified without the deleted bytes, so it is downloaded again and rewrites the kept file's bytes
unchanged. The boundary piece's bytes that belong to the removed file are written again too (the piece is one write
stream). On Unix, a retained descriptor with no linked names receives those bytes until it closes.
Restart skips deselected files at initialization. A later boundary write can recreate the file.

On Unix, both selected and whole-torrent removal call `Directories::prune` only after an actual unlink.
Cleanup is best effort. It walks upward below the output root, removing only empty directories with a
matching device and inode recorded after creation by this storage. A nonempty directory can be tried again
after a sibling is removed. Restart loses the records. Creation and capture of the directory identity are separate
syscalls, as are the final identity check and removal. Neither pair prevents a concurrent rename.

25. Open only included files, and `close_file` (also `forget_files_data` for "Download again").
    - `src/storage/filesystem/fs.rs` `FilesystemStorage::init`: a skipped file gets a lazy handle. No
      `create_dir_all`, no 0-byte file, no handle. The include set comes from the new `ManagedTorrentShared::init_only_files`
      (`src/torrent_state/mod.rs`, a `Mutex<Option<Vec<usize>>>`), because `StorageFactory::create_and_init(shared, metadata)` has no
      room for it. It is set in `Session::add_torrent` (`src/session.rs`, the `ManagedTorrentShared` literal, from the `only_files` that
      call computed) and just before `create_and_init` in the error-to-initializing branch of `ManagedTorrent::start`.
    - `src/storage/filesystem/opened_file.rs`: `OpenedFile::close` (drops the `File`, keeps the path), `reopen(create)` and
      `lock_or_open(create)`. A closed file with a path opens by that path; a file with no path (padding, or the old storage after
      `take()`, which `mem::take`s the path away) stays closed and still gives `FsFileIsNone`, so pausing keeps working as before.
    - `src/storage/filesystem/fs.rs` can create a missing file and its folders on first write. Reads and length
      changes never create files. The initial check treats a missing file as missing pieces.
    - `src/storage/mod.rs`: `TorrentStorage::close_file(&self, file_id) -> Result<()>` with a default that does nothing, forwarded by
      `impl TorrentStorage for Box<U>`. The three middlewares in `storage/middleware` (feature `storage_middleware`, not built by
      Maglev) do not forward it.
    - `src/torrent_state/mod.rs` `ManagedTorrent::close_file(idx)`: closes the handle in the initializing, paused or live storage
      (other states do nothing). The live storage is the same `Box<dyn TorrentStorage>` that `TorrentStatePaused::files` hands over
      on unpause, so a closed handle stays closed across pause and unpause.
    - `src/torrent_state/{mod,paused}.rs` `ManagedTorrent::forget_files_data(&HashSet<usize>) -> Result<u64>` and
      `TorrentStatePaused::forget_files_data`: the hunk-24 chunk tracker call (`ChunkTracker::remove_files_data`) with the files left
      in the selection, so their pieces (boundary pieces too) lose their have bits and are queued again; then `close_file` for each and
      a flush of the persisted bitfield. Nothing is deleted from disk. Requires `Paused`, like `remove_files_data`.
    Why: a file deleted from outside keeps an open handle to the deleted inode, and pre-hunk `init` made a 0-byte file for every skipped
    file. After this hunk the engine calls `close_file` for every included file it finds gone, so the next write re-creates it.

To rebase on a new librqbit version: re-apply hunks 1-12, 24 and 25 (`grep -rn "MAGLEV PATCH" src`) and hunks 13-23 (web seed
files are whole files; diff them against the PR or its merged form).

## Live tracker list (hunks T1-T4)

How librqbit holds trackers (checked, v9.1.0): `ManagedTorrentShared.trackers: HashSet<url::Url>` (`src/torrent_state/mod.rs:186`) is
filled once in `add_torrent` (`src/session.rs:1358`, from the .torrent announce list, the magnet `tr=` params and
`AddTorrentOptions.trackers`) and is never mutated. It is read each time a peer stream is built:
`Session::make_peer_rx_managed_torrent` (`src/session.rs:1528`, called from `unpause` at `:1635`) passes it to `make_peer_rx`, which hands
the set to `TrackerComms::start` (`:1595`) as a fixed set; each tracker gets its own announce task for the life of that peer stream.
So there is no API to change trackers on a torrent, live or not, and a live torrent keeps announcing to the set it started with.
The new list therefore takes effect when the peer stream is rebuilt, which is what pause + unpause does (the `nativeReannounce` mechanism).

The hunks keep `trackers` as it is (it stays the list the torrent was added with) and add an override next to it, the same way hunks 1-3 and 7-9 do:

T1. `src/torrent_state/mod.rs:207-209` (struct `ManagedTorrentShared`)
    New field `pub(crate) trackers_override: parking_lot::Mutex<Option<HashSet<url::Url>>>`. `None` keeps `trackers`; `Some(empty)` means no trackers.
T2. `src/session.rs:1381` (the only constructor of `ManagedTorrentShared`, in `add_torrent`)
    Adds `trackers_override: Default::default()`.
T3. `src/torrent_state/mod.rs:294-316` (`impl ManagedTorrent`)
    New public `trackers(&self) -> Vec<String>` (the override if set, else `trackers`; sorted) and `set_trackers(&self, urls: Vec<String>)`
    (parses each with `url::Url::parse`, drops the ones that fail, stores the set). Strings are used so maglev-core needs no `url` dependency.
    `set_trackers` does not touch a live torrent: it only changes what the next peer stream is built from.
T4. `src/session.rs:1534-1541` (`make_peer_rx_managed_torrent`)
    Reads the override when there is one, otherwise `trackers`, before calling `make_peer_rx`.

Not patched: `session_persistence/json.rs:139` still writes the original set, so after a restart librqbit brings back the original list. Maglev keeps
its own edits in `<sessionDir>/maglev-trackers.json` (`native/maglev-core/src/trackers.rs`) and applies them again after every restore, recheck and move
(`engine.rs` `apply_saved_trackers`). The session-wide `SessionOptions.trackers` still apply on top (`make_peer_rx`, `src/session.rs:1588`).
A private torrent uses only one tracker, picked from its file before the set is filled (see "Restricted discovery"), so Maglev refuses to edit the list of a private torrent.

To rebase on a new librqbit version: re-apply the twelve hunks above and T1-T4 (`grep -rn "MAGLEV PATCH" src`), hunk 27, hunks 28-30 and hunk 34 below.

## Keep files deleted while the app was closed (hunk 27)

Why: on restore, `Session::new_with_opts` adds every persisted torrent, and `add_torrent` runs `FilesystemStorage::init`, which opens
every included file with `create(true)`. A file deleted while Maglev was closed came back empty, the fastresume check then failed and the
torrent started over from 0% with no message. Maglev now checks each persisted torrent's files against its saved bitfield before the session
starts (`engine.rs`, `lost_while_closed`) and asks the user instead.

- `src/session.rs` `SessionOptions::hold_on_restore: HashSet<Id20>` (default empty). `new_with_opts` takes it at the start; the restore loop
  sets `paused = true` and `keep_missing_files = true` on the `AddTorrentOptions` of each torrent in the set.
- `src/session.rs` `AddTorrentOptions::keep_missing_files: bool` (`#[serde(skip)]`, so not persisted), copied into the new
  `ManagedTorrentOptions::keep_missing_files` (`src/torrent_state/mod.rs`) in `add_torrent`.
- `src/storage/filesystem/fs.rs` `FilesystemStorage::init`: with the flag, a missing non-empty included file gets a lazy handle
  (hunk 25) instead of being created. The initial check reads it as missing pieces, `ensure_file_length` logs a warning for it (it never
  creates), and its first write creates it, which only happens after the user's choice, because the torrent stays paused until then.
  An empty file is still created: it has no pieces, so no write would ever create it, and the copy out of a staging folder needs it.

A torrent re-added by Maglev (Recheck, Move, Pick a folder) goes through `add_torrent` without the flag and creates its files as before.

## Reaching peers: half-open cap and reachability counters (hunks 28-30)

Why: a torrent whose swarm is mostly home and mobile users behind carrier NAT can sit at "Connecting to peers" with
thousands of addresses and no connection. Each outgoing connect takes one of the torrent's `peer_semaphore` permits
(`peer_limit`, Maglev's "Connections per torrent") from before the connect until the peer dies, so dead addresses fill
every slot for the whole connect timeout and incoming peers are refused (`add_incoming_peer`, `try_acquire_owned`). And
librqbit's connect counters are per session and count a timed-out connect as neither a success nor an error, so a log
cannot say whether the addresses were unreachable, wanted encryption, or only answered over uTP.

Not patched (session options in Maglev's `engine.rs` `build_options`): IPv6 (`ipv4_only: false`, `[::]` dual-stack listen,
IPv6 DHT), `ListenerMode::TcpAndUtp`, and the connect timeout (`ConnectionOptions.peer_opts.connect_timeout`).

28. `src/torrent_state/live/mod.rs` (half-open cap)
    - New free fn `pub fn half_open_limit(peer_limit) = max(1, peer_limit * 2 / 3)` (next to hunk 4).
    - `TorrentStateLive`: new field `half_open_semaphore: Arc<Semaphore>`, built from the same `peer_limit` in `new`.
    - `task_peer_adder`: acquires a half-open permit, then the peer permit (that order, so a peer permit is never held
      while waiting), and passes both to `task_manage_outgoing_peer` (new third parameter).
    - `PeerHandler`: new field `half_open: Mutex<Option<OwnedSemaphorePermit>>` (`None` for incoming peers);
      `on_connected` takes and drops it, so the slot frees the moment the socket connects. A failed connect frees it when
      the handler drops at the end of the task, right after `on_peer_died`.
    Effect: at most two thirds of the slots wait on the network; the rest stay for connected and incoming peers.
29. `src/maglev_diag.rs` (new, `pub mod maglev_diag` in `src/lib.rs`): `Outcome`, `classify(&Error, handshake_done)`,
    `ConnectDiagAtomic` (per torrent, by v4/v6: attempts, connected over tcp/utp/other, handshakes, and one counter per
    outcome), `ConnectDiag`/`FamilyDiag` snapshots, `IncomingDiagAtomic`/`IncomingDiag`, and `pub use` of
    `half_open_limit`. No addresses are stored.
30. Wiring the counters:
    - `src/peer_connection.rs`: new `PeerConnectionHandler::maglev_on_connect_kind(kind)` (default no-op), called right
      after `on_connected` in `manage_peer_outgoing` with the transport that won the race.
    - `src/torrent_state/live/mod.rs`: field `maglev_connect_diag` on `TorrentStateLive`; `PeerHandler.handshake_done`
      (set in `on_handshake` for outgoing peers); `task_manage_outgoing_peer` counts the attempt and, when the peer task
      ends, `classify`s its result; new `pub fn maglev_connect_diag(&self) -> ConnectDiag`, which also walks the peer table
      once for seen / live / connecting / queued / dead / never tried (queued with no outgoing attempt and no incoming
      connection) / seen over IPv6.
    - `src/session.rs`: field `maglev_incoming: IncomingDiagAtomic` on `Session` (set in `new_with_opts`);
      `check_incoming_connection` counts each accepted connection by transport and whether its handshake parsed (a parse
      failure is `garbage`, nearly always an encrypted peer); new `pub fn maglev_incoming_diag(&self)`.
    Tests: `native/maglev-core/src/peer_diag.rs` (classifier, half-open limit, the log line). They live in maglev-core
    because this vendored crate's own tests do not run in CI.

## Boost: extra download-only peers over mobile data (hunks M1-M8)

Why: with Boost on, Maglev keeps mobile data up next to Wi-Fi. A downloading torrent can add a few peers over it so the
two lines add up. Everything about mobile data itself (which network, the cancel when a VPN comes up, the data limit)
stays in Maglev's `boost.rs`; a mobile peer is a SOCKS5 connection to Boost's relay on 127.0.0.1, reusing librqbit's own
SOCKS5 client (`SocksProxyConfig`), so this crate only picks which peers go there and keeps them download only.

M1. `src/maglev_mobile.rs` (new, `pub mod maglev_mobile` in `src/lib.rs`): the `MobileLine` trait the app installs with
    `set_mobile_line` (`proxy_url()`, `incoming_on_mobile(&TcpStream)`, `reaches(&SocketAddr)` defaulting to public
    addresses only), `slots_for(peer_limit) = clamp(peer_limit / 4, 1, 8)`, the session budget `SESSION_MAX` = 20 with
    `SessionSlot` (RAII), `session_live()`, `CHOKED_DROP` (60 s) and `WATCH_EVERY` (5 s).
M2. `src/stream_connect.rs`: `ConnectionKind::Mobile` (serde `"mobile"`); `StreamConnector.maglev_mobile` and
    `StreamConnector::maglev_mobile(proxy_url, ipv4_only)` (TCP through the proxy only, tagged `Mobile`);
    `maglev_has_proxy()`. Stats for `Mobile` share the `socks` counters.
M3. `src/torrent_state/live/peers/stats/mod.rs`: `live_mobile` in `AggregatePeerStats`. `src/maglev_diag.rs`: `Mobile`
    counts as `connected_other`.
M4. `src/peer_connection.rs`: `PeerConnectionHandler::maglev_upload_allowed()` (default true). When false the writer
    sends no `Unchoke` (the peer stays choked, the state every connection starts in) and skips any `ReadChunkRequest`.
M5. `src/torrent_state/live/mod.rs`, peer adder: `enum OutgoingSlot { Wifi, Mobile }`. An address takes a Wi-Fi slot
    (half-open then peer permit, both `try_acquire`) whenever there is room; only when there is none may
    `maglev_mobile_slot` give it a mobile slot (not private, not finished, no user proxy, `reaches`, a free per-torrent
    mobile permit, a session slot, a proxy URL). Otherwise it waits for Wi-Fi as upstream does, looking again every
    `WATCH_EVERY` while a line is installed. `task_manage_outgoing_peer(addr, slot, half_open: Option<_>)` dials a
    mobile peer through its own connector and has no half-open slot.
M6. Same file, `PeerHandler.maglev_mobile`: `on_download_request` drops (and counts in `maglev_mobile_refused`) a
    mobile peer's requests; `ut_metadata` requests from it are ignored and our extended handshake offers it
    `ut_metadata` id 0 (BEP 10 "not supported"; the `m` dictionary can't omit a key); no PEX task is started for it;
    each chunk it writes for the first time adds to its piece's mobile share in the chunk tracker
    (`maglev_add_mobile`; reset with the piece's chunks in `mark_piece_broken_if_not_have`), and the share moves to
    `maglev_mobile_bytes` under the `mark_piece_downloaded` lock, before the progress moves, when the piece passes its
    hash check (`process_received_chunk` takes a `mobile` flag; web seeds pass false). New
    `pub fn maglev_mobile_stats() -> (bytes, refused)`.
M7. Same file, `maglev_watch_mobile_peer`, raced with the requester and the connection: ends a mobile peer when the
    torrent finished (not needed), when `proxy_url()` is gone, or when it is not a seed and kept us choked for
    `CHOKED_DROP` (an error, so the address is retried later with backoff, possibly over Wi-Fi).
M8. `src/listen.rs`, TCP `accept`: a connection for which `refuse_incoming` is true (it came in over mobile data) is
    closed and the next one awaited, without the error path's 10 s pause.
Tests: `native/maglev-core/src/boost_torrent.rs` (a seeder reached through the relay, a mobile peer never uploaded to,
private torrents and Wi-Fi first) and the slot and address tests in `src/maglev_mobile.rs`.

## Peer connection encryption (hunks E1-E11)

Message Stream Encryption (the obfuscated BitTorrent handshake and RC4 stream that libtorrent, qBittorrent and
Transmission speak). Released librqbit has none. The handshake code is ported from rqbit's open pull request
"feat(mse): Message Stream Encryption (MSE) support" by lingdianshiren, head commit
`9b7877cbd884f77c8923e81287b6ed4bf2b2c67f` (https://github.com/ikatson/rqbit/pull/633), Apache-2.0 like the rest of
this crate. Each ported file keeps a header naming that source and listing what Maglev changed. If upstream releases
MSE and Maglev moves to that release, delete `src/mse/` and re-point the hooks.

New files (all of `src/mse/`):
- `mse/dh768.rs`: ported unchanged (768-bit key exchange on `crypto-bigint`).
- `mse/stream.rs`: the RC4 reader is ported; the writer is rewritten. Upstream's writer, when ciphertext was pending,
  flushed it on the next call and reported the *new* buffer as written, so a caller that dropped a pending write and
  wrote different bytes lost them. Maglev's writer keeps keystream ahead and only uses up what the socket accepted,
  so it behaves like a plain socket under Pending, short writes and dropped writes. No flush is needed.
- `mse/mod.rs`: ported handshake (`outgoing`, `incoming_encrypted`, key derivation). The pad, VC and req1 scans read
  into a buffer instead of one byte per await; the responder's crypto_select must be exactly RC4 (header-only is
  never used); on incoming, IA may be longer than the handshake and the bytes after it are handed on ahead of the
  stream; the incoming modular powers run on a blocking thread behind the limiter; secrets and pads come from
  `HandshakeParams` so tests can fix them.
- `mse/policy.rs` (new; the redial idea is from upstream's `stream_connect.rs`): `Policy` (Prefer / Require /
  Disable, default Disable so nothing changes until Maglev sets it), `MseContext` (per-address memory: 4,096
  entries, 30 minutes; incoming limiter: 8 at once, 20 per second; `shed` counter; logs the median of the first 20
  key exchanges once at info level), `connect_outgoing` (encrypted first, one plain redial under Prefer, a callback
  right after each socket opens so the half-open slot is freed before the handshake), `accept_incoming` (plain or
  encrypted by the first 20 bytes; under Disable it is the old `read_handshake`).
- `mse/tests.rs`: upstream's tests (adapted) plus known answers and a full wire transcript computed independently in
  Python, RFC 6229, pad and read-count bounds, the crypto field, the policy table, the tarpit, the half-open slot,
  the incoming flood, and an ignored `cost` test that prints the key exchange median and RC4 speed.

Hunks:

E1. `src/lib.rs:68-69`: `pub mod mse;`.
E2. `Cargo.toml:157-159` (`crypto-bigint` 0.7) and `:245-247` (`rc4` 0.2); both MIT OR Apache-2.0 (RustCrypto).
    SHA-1 goes through the existing `sha1w` wrapper; `rand` was already a dependency.
E3. `src/error.rs:44-50`: `Error::EncryptionRefused` (we require it, the peer did not do it) and
    `Error::EncryptionBusy` (incoming shed before any key exchange). `maglev_diag::classify` sorts the first into
    `Outcome::EncryptionRefused` (see hunk 29 below); the incoming diag counts the second as `shed`.
E4. `src/stream_connect.rs:46-48`, `:57` (`ConnectionOptions`, `Default`): field `maglev_encryption: mse::Policy`,
    default `Disable`, so upstream behaviour is unchanged unless the caller asks.
E5. `src/stream_connect.rs:76-77` (`StreamConnectorArgs`), `:148-149`, `:177`, `:182-185` (`StreamConnector`, `new`,
    accessor): field `maglev_mse: Arc<mse::MseContext>` and `pub(crate) fn maglev_mse()`. `MseContext` has a hand
    written `Debug` (policy only) and `Default` (`Disable`), which the derives of both structs need.
    With Boost (M2, M5): `StreamConnector::maglev_mobile(proxy_url, ipv4_only, maglev_mse)` (`stream_connect.rs:189-206`)
    takes the session's context, and `maglev_mobile_slot` passes `connector.maglev_mse().clone()`
    (`torrent_state/live/mod.rs:756-758`), so a mobile peer follows the same policy and memory; a default context would
    connect plain under Require. Test: `native/maglev-core/src/boost_torrent.rs` `a_mobile_peer_is_encrypted_under_always`.
E6. `src/session.rs:784-790`: the session builds one `MseContext` from `opts.connect.maglev_encryption` (Disable when
    `connect` is unset) and hands it to the connector.
E7. `src/peer_connection.rs:40-42`: `PeerConnectionHandler::maglev_on_encrypted(encrypted, fell_back)`, default no-op.
E8. `src/peer_connection.rs:237-263`, `:270-280`, `:295-300` (`manage_peer_outgoing`): the connect and our handshake
    move into `mse::policy::connect_outgoing`. Its callback runs right after each socket opens, before any handshake
    byte, and calls `on_connected` and `maglev_on_connect_kind` there, so the half-open slot is freed and the connect
    counted exactly when they were before (and again for a plain redial). Then the peer's handshake is read and
    checked as before; a failed read after a plain-from-memory try calls `forget(addr)` (`connect_outgoing` itself
    forgets on a failed connect or handshake write of that try); an accepted one calls
    `maglev_on_encrypted` and, after a fallback, `plain_worked(addr)`. Plain streams come back unwrapped.
E9. `src/peer_connection.rs:203-205` (`manage_peer_incoming`): `maglev_on_encrypted(incoming.maglev_encrypted, false)`
    before `on_handshake`.
E10. `src/session.rs:585-586` (`CheckedIncomingConnection.maglev_encrypted`), `:973`, `:999-1027`, `:1057`
    (`check_incoming_connection`): `read_buf.read_handshake(..)` becomes `mse::policy::accept_incoming(..)` with the
    session's context, after the block list and allow list as before. The torrents' info hashes are read from
    `db.torrents` only when an encrypted peer reaches the step that needs them. `handshake_result` sees the result as
    before; an encrypted success also calls `maglev_incoming.encrypted()`, because both successes are `Ok(())` there.
E11. `src/torrent_state/live/mod.rs:1412-1421` (`PeerHandler`): `maglev_on_encrypted` bumps the torrent's
    `encrypted` and `plain_fallbacks` counters, for outgoing peers only like the other per-torrent connect counters
    (incoming encrypted peers are counted session-wide). `:964-971`: `maglev_connect_diag()` copies them into the
    snapshot. No per-peer flag and no peer-stats field.

Hunk 29 (`src/maglev_diag.rs`) grows for encryption: `Outcome::EncryptionRefused` (`:40-42`), mapped from
`Error::EncryptionRefused` in `classify` before the catch-all (`:93`); `FamilyAtomic.outcomes` 9 → 10 (`:109`,
`:123`, `:144`, `:165`); `ConnectDiagAtomic` `encrypted` and `plain_fallbacks` with `encryption()` and
`encryption_snapshot()` (`:175-176`, `:214-232`), copied into `ConnectDiag` (`:250-253`); `IncomingDiag` gains
`encrypted`, `plain_refused` and `shed` (`:262-271`, `:281-283`, `:319-321`), `handshake_result` maps
`EncryptionRefused` to `plain_refused` and `EncryptionBusy` to `shed` (`:299-300`), and `encrypted()` (`:306-311`).

Outside `src/`: `examples/simulate_traffic.rs:191`, `:281`: `..Default::default()` in its two `ConnectionOptions`
literals, which name every field.

Tests: `src/tests/e2e.rs:380-656` (`maglev_encryption`): one seeder and one leecher on loopback, every pair of
policies over TCP and Prefer/Prefer and Require/Require over uTP. Encrypted pairs check the torrent's and the
incoming `encrypted` counters and that a TCP byte tap between them never sees `BitTorrent protocol`; Prefer against
Disable checks one plain fallback and that the address is remembered as plain; Require against Disable (either way)
checks that no data arrives at any point in at least 15 s, kept open until the retry is refused too. `src/tests/e2e_another_local_client.rs:88-104`,
`:153-158`: `E2E_ENCRYPTION=prefer|require|disable` for the ignored tests against a local client.

Running these tests: this crate is not a workspace member, so `cargo test -p librqbit` refuses to run. Add
`[workspace] members = [".", "vendor/librqbit"]` to `native/maglev-core/Cargo.toml` locally, run
`cargo test -p librqbit --lib -- mse maglev_encryption`, then restore `Cargo.toml` and `Cargo.lock`. CI does not run them.

## Web seed client

`src/session.rs` (`SessionOptions::web_seed_client`, `Session::web_seed_client`) and `src/webseed/worker.rs` (`Worker::new`):
the web seed workers use the embedder's HTTP client when one is set, and the session's own otherwise. Maglev sets one
that is https only, resolves names to public addresses only and refuses local redirect targets, because a seed URL is
chosen by whoever made the .torrent or the magnet link. `SessionOptions::web_seed_url_ok` is asked in
`run_worker` before a seed is used (an IP literal never reaches the resolver, and restored seeds skip the add path).

## HTTP/1.1 only for the session's client (hunk H1)

`src/session.rs` (`Session::new_with_opts`, where `reqwest_client` is built): `.http1_only()` on the builder. Why: Maglev
turns on reqwest's `http2` feature for its own link downloads, and cargo features unify, so without this the session's
client (https trackers, the default web seed client, blocklist loads) would offer h2 in the TLS handshake. Some
Cloudflare sites refuse an HTTP/2 client that isn't a browser, and this client has no way back to HTTP/1.1, so it stays
on HTTP/1.1 as before the feature was on.

## TLS through ring on kernels without getrandom (hunks R1-R3)

Why: reqwest's `rustls` feature brings aws-lc. On Linux before 3.17 there is no getrandom(2), and aws-lc's random source
then sleeps, 250 ms at a time, until the kernel reports 256 bits of entropy (aws-lc-sys 0.47.0,
`aws-lc/crypto/rand_extra/urandom.c:353-374`). On those kernels /dev/urandom refills itself from the same pool whenever it
holds 192 bits and leaves 128 (`xfer_secondary_pool` and `account` in drivers/char/random.c), so 256 may never come. On an
Android 7.0 emulator with a 3.10 kernel the pool stayed between 158 and 186 and the first https request was never sent.
ring reads through the getrandom crate, which waits until /dev/random is readable. That takes 64 bits, and it is asked
once per process.

R1. `src/maglev_tls.rs` (new, `pub mod maglev_tls` in `src/lib.rs`): `client_builder()` returns `reqwest::Client::builder()`.
    Its first call asks the kernel for getrandom the way aws-lc does (`init_try_getrandom_once` in the same file) and,
    on ENOSYS only, installs ring as the process's provider. On 32-bit ARM that provider puts ChaCha20-Poly1305 before
    AES-GCM, because ring 0.17 has no AES instructions there (`src/cpu/arm/linux.rs`).
R2. `Cargo.toml`: the new optional dependency `rustls` with `ring` and no other feature, on through `rust-tls`.
    `reqwest/rustls` stays, and so does `sha1w/sha1-ring`: in spite of its name it is aws-lc, and hashing asks for no
    random bytes. Everything else that needs some (DHT, uTP, peer ids, MSE) takes them from the `rand` crate.
R3. `src/session.rs` (`Session::new_with_opts`, both builders), `src/http_api_client.rs` and the ignored test in
    `src/ip_ranges.rs` start from `maglev_tls::client_builder()`. The session's client is built before port forwarding
    starts, because `librqbit-upnp` makes a client of its own.

With getrandom nothing is installed: reqwest finds no provider and takes its own aws-lc (reqwest 0.13.5,
`src/async_impl/client.rs:721-723` and `:2499-2511`), as without this patch. With ring a server sees the same nine cipher
suites and TLS 1.2 and 1.3, but no X25519MLKEM768 key exchange (aws-lc offers it last) and no signatures by P-521 or
ML-DSA keys.

Checks: `C-ENG-TLS` in `scripts/test-p3-reality-contracts.js`, and `src/http_dl/tls_tests.rs` in maglev-core, which CI runs.

## Save the bitfield when a torrent pauses (hunk 31)

Why: the have-pieces bitfield is written to `<sessionDir>/<hash>.bitv` only after every `FLUSH_BITV_EVERY_BYTES` of completed pieces and when a
torrent finishes. `Session::stop` pauses each torrent but did not write it, so the pieces completed since the last write were forgotten when the
session was stopped. The VPN rule stops and rebuilds the session (network-off), and the torrent then came back up to 16 MiB behind: those
pieces were checked as missing and downloaded again. A pause inside a running session kept its state in memory, which hid the loss.

- `src/torrent_state/live/mod.rs` `LiveTorrent::pause`: calls `try_flush_bitv` before the piece tracker is taken. It only queues the snapshot to the
  flusher task, so it never waits on the disk; `Session::stop` already waits a second for that task before cancelling.
- The unflushed counter is raised to at least 1 first, so the save is forced. `process_received_chunk` sets the have bit under one lock and
  `on_piece_completed` adds to the counter under a later one; a pause between the two saw a zero counter, skipped the save, and took the tracker, so
  that piece was lost too.

## Save the bitfield every few seconds too (hunk 32)

Why: hunk 31 saves the bitfield when a torrent pauses, but a process that is killed never pauses: an app update ends the
process, and so does Android reclaiming memory. Pieces completed since the last save (up to `FLUSH_BITV_EVERY_BYTES`,
16 MiB) were then checked as missing at the next start, and the shown percent went back (53.4% before an update, 52%
after, on a torrent the old build had paused without saving).

- `src/torrent_state/live/mod.rs`: `TorrentStateLocked::last_bitv_flush: Instant` (set in `TorrentStateLive::new` and after
  every successful `try_flush_bitv`), `FLUSH_BITV_EVERY` = 10 s, and `bitv_flush_due(unflushed, since_last)`, which
  `on_piece_completed` now asks instead of the byte check alone: save at 16 MiB as before, or once 10 s have passed
  with at least one new piece. The save is the same async snapshot to the flusher task.
- `src/maglev_diag.rs` re-exports `bitv_flush_due` and both limits. Test (in maglev-core, which can run librqbit's code but
  not its tests): `peer_diag::tests::bitfield_is_saved_by_size_or_every_few_seconds`.

## No upload after finishing, for "Stop when done" (hunk 33)

Why: Maglev's planner stops a finished torrent with "Stop when done" on, but it runs about once a second and can wait
longer on its own lock (a move, a recheck). Peers that already had the torrent unchoked would keep pulling pieces in that
gap. The user asked for nothing to be uploaded once the download is complete, so librqbit itself refuses from the
finishing piece on.

- `src/torrent_state/mod.rs` (struct `ManagedTorrentShared`): new field `maglev_no_seed: AtomicBool`; `impl ManagedTorrent`:
  `set_maglev_no_seed(bool)` and `maglev_no_seed()`. Kept in the shared state, so it holds across pause and live.
- `src/session.rs` (the only constructor of `ManagedTorrentShared`): `maglev_no_seed: Default::default()` (off).
- `src/torrent_state/live/mod.rs`: `TorrentStateLive::maglev_no_seed_now()` = flag && `is_finished()` (the flag is read
  first, so a seeding torrent never takes the piece lock for this). `PeerHandler::maglev_upload_allowed` is false while it
  holds: no unchoke for a peer that connects after, and the writer's guard (`peer_connection.rs`, the
  `ReadChunkRequest` arm added for mobile peers) drops any chunk queued before. `on_download_request` drops the request.

Behaviour notes: downloading is untouched, and so is upload while the torrent is still downloading (`is_finished` is
false). A chunk the writer is already sending when the last piece is verified can still go out. Maglev sets the flag when a
torrent is added, re-added or restored at start, when the setting or the torrent's own choice changes, and on every pass.

## Remove a torrent on a full phone (hunk 34)

If persistence fails, `Session::delete` keeps the torrent and its files. A full phone could therefore block
the removal that would free space.

- `src/session.rs`: `Session::remove_for_good`, which `forget_deferred` follows too. `Session::delete` is as before, for a
  move, which adds the torrent back. Both run `delete_with`.
- `src/session_persistence/mod.rs`: `SessionPersistenceStore::delete_when_full`, by default `delete`.
- `src/session_persistence/json.rs`: when the save fails for lack of room (`is_full`), `note_removal` renames
  `<hash>.torrent` to `<hash>.<save number>.removed` and empties it. From that rename on the torrent is removed, and
  `Session` attempts file deletion only if requested. `SerializedSessionDatabase` has a new field `saves`, 0 in a list from before it,
  that each save raises. `JsonSessionPersistenceStore::new` leaves out the rows whose note names the save it read and
  deletes every other note, so a note never takes a torrent that was added again. A save that lands deletes the notes.
- A save that fails leaves an empty `session.json.tmp` instead of half a file that keeps the last blocks.

Model: `specs/torrent-removal/FullRemoval.tla`. Tests (in maglev-core, Linux only, a save into `/dev/full`):
`engine::tests::a_torrent_is_removed_with_its_files_on_a_full_phone_and_stays_removed`,
`a_note_of_an_earlier_removal_never_takes_the_torrent_added_again`, `only_remove_goes_on_without_a_saved_session`,
`a_torrent_that_couldnt_load_is_removed_on_a_full_phone_and_stays_removed` (for `forget_deferred`).

## Files that are only read (hunk 35)

Why: Maglev can go on sharing a torrent from files it can't prove to be its own. It must never write into them or delete
them, whatever is asked of the torrent, so the storage itself refuses.

- `src/session.rs`: `AddTorrentOptions::read_only_files`, off by default. `ManagedTorrentOptions` keeps it,
  `SerializedTorrent` saves it in the same row as the folder (left out when off), and `ManagedTorrent::maglev_read_only`
  gives it back.
- `src/storage/filesystem/fs.rs`: with it on, no file or folder is made, a write or a change of length fails with
  `READ_ONLY_FILES`, and deleting a file or a folder does nothing and is no error.

Tests (in maglev-core): `engine::move_on::tests::files_taken_without_proof_*`.

### Verified download receipts

`SessionOptions::maglev_verified` in `src/session.rs` optionally binds a callback
to each admitted handle before it can go live, including restored handles.
`ManagedTorrentShared` in `src/torrent_state/mod.rs` keeps it across pauses.
In `src/torrent_state/live/mod.rs` a successful incoming piece hash check
invokes the callback only when that piece is selected and the selection is
complete. Initial file checks, streaming unselected files and seeding cannot
earn a receipt. The callback runs under the piece lock and only touches the
separate receipt journal. It must never acquire engine metadata or session
locks or call back into the torrent.

For a persisted session entry, the optional restore callback receives the
result of the first successful initial check before the handle can go live.
Completion requires a nonempty selection with no needed bytes. Maglev uses
this only to baseline a previously untracked generation. This check never
creates a receipt. Incomplete checks leave later downloaded pieces eligible.

An explicit recheck passes its original generation in the non-persisted
`maglev_recheck_key` option. The same initialization hook reports whether
the selected files verified. Only a matching staged recheck can settle
imported files without credit. Fresh adds, moves and rollback omit the key.


### Unfinished notification removal

`Session::remove_unfinished` checks the live chunk tracker under the same
write lock that accepts the last piece. It freezes writes only if the
torrent is still unfinished. The managed handle blocks Resume and file
selection changes until deletion commits or refuses. A paused torrent
checks its saved tracker under the managed state lock. Initializing and
errored handles refuse a notification action. Explicit removal with
Keep files can still retire either.

### Whole-torrent deletion and retry

For Delete files, `Session::delete_with` freezes the selection and checks
every included non-padding file before committing removal. It refuses
initializing torrents. Errored torrents need records from a failed live
transfer. Each path is checked again before unlinking. Failure at this
stage returns `TorrentFilesUnconfirmed` and the torrent stays removed.

On Unix, `OpenedFile` checks the device, inode and expected size after
each write to a tracked file, including a short write. If the next write fails without changing that
recorded version, the file keeps its prior deletion rights. An unexplained change
on failure permits at most Retry with a matching version. A same-size
replacement fails the version check. Retry refuses oversized members.
If a later open or initial piece check fails, only exclusive creation
establishes a new record. Tentative handles do not replace the failed
transfer's file records until that check succeeds.

See the `transfer_instance`, `whole_delete` and `prunes_only_empty_engine_directories`
tests in maglev-core. The Unix tests for fatal errors, short writes and
partial-file replacement run in librqbit's own library test target.

## Torrent chunk writes on Unix

In `src/storage/filesystem/opened_file.rs`, the writer checks the descriptor and reopens it if necessary under the same exclusive lock that protects file versions. A contiguous receive buffer goes straight to `FileExt::write_at`. Split buffers use `pwritev` where the offset fits. Both paths keep the short-write loop, interruption checks and version comparisons used for safe retry and removal.

## Torrent file lookup

In `src/file_ops.rs`, reads, writes and piece checks use binary search on the ordered file offsets from torrent metadata. Empty files consume no bytes. The iterator preserves the original storage indices across file boundaries and padding. The test `file_spans_keep_storage_indices` checks every byte against a linear walk.

### Peer message scheduling

The loops in `src/peer_connection.rs` charge each incoming message and outgoing batch to
[Tokio's cooperative budget](https://docs.rs/tokio/latest/tokio/task/coop/fn.consume_budget.html).
This keeps buffered reads cooperative without an unconditional yield on every message.
The writer combines up to 16 immediately available block requests in one write. It stops
at the first other command and handles it next. Upload checks and keepalive deadlines are unchanged.

## IPv6 proxy addresses

In `src/stream_connect.rs`, parse SOCKS5 and SOCKS5H URL hosts before handing them to the socket resolver.
An IPv6 literal retains brackets in a URL and loses them in the separate host and port tuple.

## Pieces that are lost, and pieces that are only said to be saved (hunks 36-41)

Model: `specs/torrent-pieces/`.

36. `src/torrent_state/initializing.rs` `validate_fastresume`: only `Ok(true)` from `check_piece` is a good piece. Upstream
    asked `is_err()`, so a wrong hash (`Ok(false)`) passed and the saved bitfield was trusted over damaged files.
    Test: `peer_diag::tests::wire::a_damaged_file_is_found_at_the_next_start`.
37. `src/piece_tracker.rs` `InflightPiece::checking`, `begin_check`; `src/torrent_state/live/mod.rs`
    `process_received_chunk`: a piece stays in flight while its hash is checked, and can't be stolen then. Upstream took it out first, so a
    pause or a failed read during the check left it neither queued, in flight nor had until the next start. A piece that
    can't be read back three times stops the torrent with the error, as a failed write does (`maglev_check_unreadable`).
    A file turned off and on again does not queue a piece that is being checked (`update_only_files`).
    Test: `torrent_state::live::tests::a_piece_that_cannot_be_read_back_is_tried_again_then_stops_the_torrent`.
38. Chokes and blocks already written. `src/torrent_state/live/mod.rs` `on_i_am_choked` forgets the requests the peer had
    not answered (`LivePeerState::forget_inflight_requests`) and gives its pieces back. `src/chunk_tracker.rs`
    `maglev_requeue` keeps the written chunks of a piece that goes back to the queue (a choke, a lost peer, a pause), and
    the requester asks only for the rest (`chunk_wanted`), also after a steal. It stops asking when the piece is no
    longer its own. A piece that failed a check once always starts from nothing, also after a steal
    (`maglev_failed_check`, `maglev_change_owner`), so blocks from several peers can spoil it only once. When such a mix fails,
    `PieceHashFailed::shared` is set and the peer that completed it stays: the bad block may be another's. `begin_check` scales the time of a part to a whole piece, so the steal thresholds mean what they did.
    Test: `peer_diag::tests::wire::a_choke_gives_the_requests_back_and_keeps_the_blocks`.
39. `src/session.rs` `PeerRxTorrentInfo`: trackers get `left` = 16 KiB while a magnet's size is unknown, and the whole size
    while the files are checked. Upstream sent 0, or close to it, which says "seeder".
    Test: `peer_diag::tests::wire::a_magnet_does_not_tell_the_tracker_it_is_a_seeder`.
40. `src/peer_connection.rs` `PEER_IDLE_LIMIT`, `maglev_may_stay_silent`; `src/read_buf.rs` `read_message_or_wait`: the 10 s read
    timeout now ends a peer that owes us a block or stopped inside a message. One that owes nothing may be silent for
    150 s: keep-alives come about every two minutes, so every seed that kept us choked used to be dropped after 10 s.
    With every peer slot taken the 10 s hold for all, as upstream: silent peers must not keep out the ones waiting for a slot.
    Test: `peer_diag::tests::wire::a_silent_peer_that_owes_nothing_is_kept`.
41. `src/storage/filesystem/unsynced.rs` (new), `src/storage/mod.rs` (`unsynced_files`, `note_unsynced`),
    `src/storage/filesystem/{fs,opened_file}.rs`, `src/bitv.rs`, `src/torrent_state/initializing.rs` (`sync_checked_files`):
    the files written since the last save are synced before the bitfield that names their pieces is written. Cost: one
    `fdatasync` per written file and save, so at most every 16 MiB or 10 s (hunks 31 and 32), on a blocking thread and with no lock
    held. Saves that pile up behind a slow disk become one. When a sync fails, no piece is added to the saved bitfield
    until the torrent starts again, and the next checked piece stops it with the error (`on_piece_completed`, `UnsyncedFiles::failure`);
    the retry checks everything, over a fresh list of files (`open_retry`). `Session::stop` still waits one second, so on a slow card the last save may be missed; those
    pieces are then fetched again. Files that are only read (hunk 35) are left out.
    Tests: `storage::filesystem::unsynced::tests`, `storage::filesystem::fs::pieces_are_saved_only_after_their_files_are_synced`,
    `torrent_state::live::tests::a_failed_sync_stops_the_torrent_at_the_next_piece`.

The unit tests in `src/piece_tracker.rs` cover hunks 37 and 38.

## TCP peer sockets

In `stream_connect.rs` and `listen.rs`, direct, incoming and SOCKS5 peers use Tokio's owned TCP halves with TCP_NODELAY for small control messages. The SOCKS5 handshake completes before the transport is unwrapped. Proxy selection, mobile restrictions and encryption stay unchanged.

## Web seed count

`src/webseed/mod.rs` exposes `ManagedTorrent::web_seed_count` so a transfer list poll reads the list length without copying each seed’s URL and last error. Disabled seeds still count. Peer details retain the complete statistics.
