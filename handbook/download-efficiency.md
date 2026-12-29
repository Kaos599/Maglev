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

### Measured follow-up

The [Linux suite](../experiments/engines/README.md) records real CLI and Rust engine runs with synthetic HTTP origins and a private torrent peer. Its old Auto control includes the initial fixes above. See the [results and rejected tuning passes](../experiments/engines/results/v1/README.md).

| Observation | Action and guard |
| --- | --- |
| Four starting connections could not fill an origin that opened to sixteen. | Double on measured gains and ease back after refusals. Keep the lower ceiling after a failed trial, preserve Retry-After and leave Boost at six primary plus two mobile. |
| A single slow response determined completion time. | Hand off part of its tail only after a measured advantage, with the existing range and ownership checks. |
| More slots raised peak memory. | Use 256 KiB write blocks on wide Auto plans. Sixteen buffers still total 4 MiB. Additional writes can cost more on Android shared storage. |
| A 6 MiB file stayed on one connection despite verified range support. | Allow splits from 4 MiB, retain the minimum 1 MiB planned part and keep Boost off below 8 MiB. |
| A broken response waited through the first backoff despite successfully writing a substantial prefix. | Permit one online primary reconnect per run after 512 KiB of newly written data. Disk failures, server status codes and later interruptions retain their handling. |
| Torrent verification sometimes finished paused after the planner requested a start. | Wake the planner when the check completes and re-evaluate current rules. Keep the periodic pass. |

### How to compare speed

Run the same file and range-capable local server against both revisions on the same phone. Alternate the order and record median and p95 completion, requests, bytes received, peak memory and final file equality. Repeat with throttling, high latency, a slow tail, ignored ranges and dropped connections. For torrents use the same controlled seeds and file selection. A local search timing or a saved allocation measures only that operation. Neither establishes an end-to-end speed ranking.

### Second pass on Auto

The [saved profiles and results](../experiments/engines/results/v2/README.md) distinguish request timing, completion, process CPU and concurrent memory. Experimental Auto remains opt-in. The application still defaults to eight manual parts.

| Area | Finding and decision |
| --- | --- |
| Scheduling | On the 24 MiB per-flow fixture the sixteenth payload request arrived at 515 ms with earlier Auto, 20 ms with manual 16 and 17 ms with aria2-next. Start at four. Only fresh compact downloads with no Boost connection, no speed limit and normal memory can grow early. During the first 480 ms, double after each complete set of valid range responses. Stop on a completion, retry or refusal. Keep the normal measured controller after startup. |
| Overload | Direct fan-out on the two-slot fixture caused 14 refusals. A long probe alone cannot authorize growth. Use at most one initial range per full MiB up to 32, keep trial timeouts, discard unconfirmed growth on a stall and drop idle clients above demand. |
| Tail | On a compact plan a slow writer can dominate a subsecond transfer. After 250 ms consider a smaller handoff only when a completed lane was at least four times faster, and over a second of work and 512 KiB remain. If the first responses took at least a quarter of a reporting interval, target one extra write block for the original owner, capped at half the remaining range. The owner must still yield its tail safely. |
| Memory and I/O | Keep at most 4 MiB of planned primary write blocks with 512, 256 or 128 KiB per worker. This excludes sockets, TLS, task state and client pools. Wider plans can increase CPU use and system memory. |
| Cold starts | The numeric IPv4 LAN path persisted its pin separately. Save it during add. Preserve DNS checks for hostnames. Skip finished-name scans in folders without finished rows. Index only same-folder names for new unnamed rows. |
| Open issues | aria2-next can use its initial GET as payload and reuse the redirected destination. Maglev's validator probe adds latency and redirected parts may repeat the redirect. Retain validator, host and redirect policy checks. |

Reviewed against [rust-skills 1.7.0](https://github.com/leonardomso/rust-skills/tree/0e94a9e517cb2539bfd30694f5d785f610c27374). Applied profiling and equal release settings (perf-profile-first, perf-release-profile), deferred clones and filtered collection construction (own-borrow-over-clone, perf-iter-lazy), bounded writes (perf-io-buffering), structured task ownership (async-joinset-structured, async-cancel-safety) and independent atomic counters (conc-atomic-ordering). The readiness bits carry no file data. The coordinator still owns worker admission. No compiler flag or forced inlining change was needed.

### Recovery after a timed refusal

On compact Auto plans a positive Retry-After for each excess request in the first refusal burst permits an earlier capacity check. Wait at least the server's deadline and a jittered one-second minimum. Probe one connection at a time. After admitting a probe, wait 125 ms for the first step. Later steps can follow every 62.5 ms if every active worker has written data. A refusal resets the sequence. A single surviving connection can keep that shorter base for the first refused probe only when the probe also received a positive hint. The second wait is then at least two seconds. A missing or zero hint, another failed probe or whole-download refusal restores ordinary backoff. A timer checks capacity when due. While more work can be admitted, a first write after at least 64 KiB can wake the coordinator to recheck progress. On servers already refusing excess work below four slots, wait one millisecond after a completion before recycling a slot to reduce overlap with server cleanup. Manual plans retain the original policy. See the [driver tests](../native/maglev-core/src/http_dl/driver/segments.rs) for deadline and mixed-hint checks, and the [model](../specs/adaptive-connections/README.md) for admission invariants.

### Large transfers and compact ranges

See the [third evaluation and memory measurements](../experiments/engines/results/v3/README.md). For Auto above 32 MiB without Boost, each lane can have one full buffer write in the blocking pool. Closing the write gate before draining it prevents a paused download from modifying a replacement run. A worker publishes written offsets before leaving the gate. The allocator experiment was specific to Linux.

Compact ranges now use 128 KiB write blocks, with up to 4 MiB across 32 lanes. On compact plans use the initial response time to estimate whether moving a slow tail can pay for the new request. After a slow opening and an initial capacity refusal, combine only untouched, unclaimed ranges beyond the first four, retaining two waves per surviving slot. This reduces repeated response delays but can leave fewer requests available if the server suddenly expands. Downloads without a validator retain the existing single-response rule.

### Constrained origins and ignored ranges

[Iteration five](../experiments/engines/results/v5/README.md) records the eight previous losses and the extra stress cases. If a fresh compact run loses a recovery probe, it can combine never-issued ranges into one balanced wave when measured aggregate progress predicts that it will finish before the next permitted capacity check. No retry deadline changes. A slow opening keeps the existing two-wave policy.

For fresh Auto downloads, an eligible full 200 response to the one-byte probe can pass to the transfer started by that same admission step. Never retain it on a record or across a queue wait. A one-byte 200 is ambiguous. Recheck by normal GET and preserve the changed-file error on a size mismatch. Keep the existing single-response rule for unvalidated fresh downloads.
