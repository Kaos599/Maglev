# Download efficiency ledger

Acceptance rules for this review

- HTTP and Rust I/O. Compare adaptive splitting, retries, tail latency and write overhead. Preserve range integrity, resume, cancellation and byte limits. Prove reduced work or correct recovery with regression tests.
- Torrents and streaming. Compare scheduling, media requests and peer processing. Preserve file selection, ordering and bounded memory. Test observable output.
- Search and browser. Compare lookup, duplicate work, capture and filtering. Preserve ranking, privacy and blocking decisions. Test actual production logic.
- Other features. Identify parity, policy choices and unverified claims separately. Avoid speculative concurrency increases and new defaults without measurements.

## Evidence and decisions

The baseline is Maglev `8068c760b` on dev. These are independent changes to Maglev. No third-party source was imported. The comparison uses pinned sources so that the implementation can be checked separately from marketing claims.

- **FluxDown** ([website documentation](https://github.com/zerx-lab/FluxDown/blob/4d1a5f37e2942f26103984cd1e5ffc69d16b0464/website-v2/src/content/docs/en/protocols/http.md), [Rust coordinator](https://github.com/zerx-lab/FluxDown/tree/4d1a5f37e2942f26103984cd1e5ffc69d16b0464/native/engine/src/segment_coordinator)). The live domain returned HTTP 403 here. Its published site source describes segmentation and fallback. The coordinator shows what runs.
- **aria2-next** ([C++ HTTP engine](https://github.com/AnInsomniacy/aria2-next/tree/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/http), [protocols](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/README.md)). This is a libcurl and libtorrent implementation. Its scheduling decisions transfer across languages.
- **Mister Download Manager** ([Rust crates](https://github.com/anefzaoui/misterdownloadmanager/tree/d891c222688a5488372048307d20342723438534/crates), [benchmark setup](https://github.com/anefzaoui/misterdownloadmanager/blob/d891c222688a5488372048307d20342723438534/README.md#the-benchmark-in-detail)). Its local comparison with IDM does not establish Android throughput against Maglev.

### Fixed in this branch

| Area | Evidence and problem | Change and verification |
| --- | --- | --- |
| Interrupted HTTP writes | FluxDown `worker.rs` reports full storage and counts recorded progress. Maglev discarded the last write error on a broken connection. Split retries reset even for received bytes that never reached the file. | Route write failures through existing storage handling in `driver/segments.rs` and `driver/transfer.rs`. Reset part retries only after the written offset advances. Exercise a truncated local response against a file and Linux `/dev/full`. |
| Server throttling | Mister `engine/src/download.rs::retry_after` accepts a date. Maglev ignored that form and could ask again too soon. | Parse both HTTP forms in `http_dl/rules.rs`. Keep exponential backoff as the floor and the existing ten-minute cap on the server hint. Test against a fixed clock. |
| HTTP buffers | FluxDown `file_sync.rs` sizes buffers to the work. Mister writes contiguous data directly. Maglev reserved 512 KiB for even a small final range and copied complete input blocks. | Reserve at most the requested range for split reads. Bypass the copy for a full block with no pending prefix. Test offsets, input pointers, pending bytes and failed writes in `write_buf_tests.rs`. Small network chunks still use batching. |
| Playback | Applying the same sizing principle to Maglev's loopback server revealed a 64 KiB initialization for even a one-byte seek. | Grow the reusable buffer only as far as the largest request, up to 64 KiB. Clamp before converting to a phone-sized integer. Test small, repeated and oversized lengths in `streaming.rs`. |
| Torrent telemetry | Mister `torrent/src/lib.rs::peers_of` consumes owned peer data. Maglev cloned client names and held the rate cache lock during sorting. | Move addresses and client names, extract matching cache entries in one pass and release the lock before ranking. Preserve the previous samples, sort keys and 100-peer display limit in `engine/snapshot.rs`. |
| Search | [aria2-next's ED2K results](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/ed2k/Searches.cc) merge by hash with running maxima. Maglev already groups by hash, then sorted each group twice and built temporary arrays. | Select winners and combine metadata in one pass per group. Sort only distinct providers. Check ties, private magnets, source priority, missing fields and alternate torrent URLs in `scripts/test-search.js`. |
| Browser blocking | Mister and Maglev both cache compiled adblock engines. Two local costs remained in Maglev, copying every cosmetic exception and compiling a whitespace pattern per hosts line. | Deserialize exceptions directly into the set used for matching. Reuse one regex for the bundled miner list. Exercise empty and duplicate exceptions and multi-host lines with mixed whitespace. |

### Already covered or needs evidence

| Candidate | Decision |
| --- | --- |
| More connections, speculative tail racing | Maglev's adaptive window and `tail_keep` already redistribute slow work. aria2-next `SegmentPlanner::minSplitFor` also accounts for request startup time. Compare p95 completion, duplicate bytes and 429 rates under high latency and per-host limits before adding a race or raising caps on mobile. |
| Low-memory HLS and DASH | FluxDown `mem_budget.rs` uses 8, 16 or 32 MiB HLS tiers. Maglev has an ordered byte budget and makes room for the first missing segment. Measure peak memory and stalls on low-RAM Android devices before changing it. |
| Torrent sources and discovery | FluxDown and Mister expose web seeds. Maglev already has bounded web-seed workers in `vendor/librqbit/src/webseed/worker.rs`. Retain existing peer and tracker privacy rules. No measured reason to replace librqbit with libtorrent. |
| Range fallback | FluxDown can stage a second full copy after ignored ranges. Extra storage and metered traffic require an explicit policy. Preserve Maglev's existing resume and validator checks. |
| Protocols, automation and search scope | aria2-next offers SFTP, ED2K and RPC. FluxDown also offers FTP and ED2K. Mister offers remote control and watched folders. These expand the product and permission surface. None demonstrates faster transfers for existing links. Keep source selection and browser interception opt-in as currently configured. |

### How to compare speed

Run the same file and range-capable local server against both revisions on the same phone. Alternate the order and record median and p95 completion, requests, bytes received, peak memory and final file equality. Repeat with throttling, high latency, a slow tail, ignored ranges and dropped connections. For torrents use the same controlled seeds and file selection. A local search timing or a saved allocation measures only that operation. Neither establishes an end-to-end speed ranking.
