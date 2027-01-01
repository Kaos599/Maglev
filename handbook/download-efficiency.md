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
| Range fallback | FluxDown can stage a second full copy after ignored ranges. Extra storage and metered traffic require an explicit policy. Require a strong ETag for new splits and check each response before combining ranges. |
| Protocols, automation and search scope | aria2-next offers SFTP, ED2K and RPC. FluxDown also offers FTP and ED2K. Mister offers remote control and watched folders. These expand the product and permission surface. None demonstrates faster transfers for existing links. Keep source selection and browser interception opt-in as currently configured. |

### Measured follow-up

The [Linux suite](../experiments/engines/README.md) records real CLI and Rust engine runs with synthetic HTTP origins and a private torrent peer. Its old Auto control includes the initial fixes above. See the [results and rejected tuning passes](../experiments/engines/results/v1/README.md).

| Observation | Action and guard |
| --- | --- |
| Four starting connections could not fill an origin that opened to sixteen. | Double on measured gains and ease back after refusals. Keep the lower ceiling after a failed trial, preserve Retry-After and leave Boost at six primary plus two mobile. |
| A single slow response determined completion time. | Hand off part of its tail only after a measured advantage, with the existing range and ownership checks. |
| More slots raised peak memory. | Use 256 KiB write blocks on wide Auto plans. Sixteen buffers still total 4 MiB. Additional writes can cost more on Android shared storage. |
| A 6 MiB file benefited from extra connections on a per-flow origin. | Restore the 8 MiB split threshold. The per-flow gain did not establish an advantage on shared links. |
| A broken response waited through the first backoff despite successfully writing a substantial prefix. | Permit one online primary reconnect per run after 512 KiB of newly written data. Disk failures, server status codes and later interruptions retain their handling. |
| Torrent verification sometimes finished paused after the planner requested a start. | Wake the planner when the check completes and re-evaluate current rules. Keep the periodic pass. |

### How to compare speed

Run the same file and range-capable local server against both revisions on the same phone. Alternate the order and record median and p95 completion, requests, bytes received, peak memory and final file equality. Repeat with throttling, high latency, a slow tail, ignored ranges and dropped connections. For torrents use the same controlled seeds and file selection. A local search timing or a saved allocation measures only that operation. Neither establishes an end-to-end speed ranking.

### Findings from the independent review

The [second](../experiments/engines/results/v2/README.md), [third](../experiments/engines/results/v3/README.md) and [fifth](../experiments/engines/results/v5/README.md) reports document earlier builds. Their rankings include process startup and exit. The competitors have different adapters and shutdown costs. The historical 19/26 covers experimental Auto against three competitors on Linux, with only 14 leads satisfying the stronger margin. It is not a rating of the current build or an Android measurement. The app defaults to eight manual parts.

| Observation | Decision |
| --- | --- |
| Two 6 MiB revisions shared a modification timestamp and differed in weak ETags. Both Auto and manual eight published mixed bytes. | Require a strong ETag when starting a split, and require an exact match on its range responses. A date cannot prove byte identity. |
| A 502 asked the client to wait 30 seconds. The trial watchdog reissued that range after about 11 seconds. | Distinguish an answered trial from an unanswered request. Test a retry delay longer than the watchdog window. |
| Header-driven growth used 32 connections on a shared 32 MiB transfer and 16 one byte above it. Manual eight used less memory and finished sooner. | Remove header-triggered admission. Start Auto at up to four and require payload progress for rate trials. Cap primary concurrency at sixteen without Boost. |
| Scheduling depended on the number and timing of particular refusals. | Remove compact-only batching, short recovery intervals, the one-millisecond slot delay and the special second-refusal policy. Keep the measured controller and ordinary backoff. |
| The asynchronous disk write path changed at 32 MiB. The pause regression exercised a smaller download. | Remove the special offload path and its separate cancellation mechanism. Preserve normal write ordering and progress publication. |
| A server can ignore a one-byte range and send an entire file. | A fresh Auto transfer can reuse the eligible full 200 response if it starts immediately. Paused, queued or conflicting transfers discard the response. Preserve ownership, size, encoding and content checks. |
| The startup path persisted numeric IPv4 LAN pins separately and scanned unrelated names. | Persist numeric pins at add, keep DNS checks for hostnames, skip finished-name scans in folders with no finished rows and index only relevant reserved names. |
| The torrent wake test manually consumed a notification. The browser test deduplicated input before parsing. | Drive the real planner loop with a quick check and a check that outlasts the notification waiter. Pass raw duplicate selectors to the same parser used by JNI. |

Reviewed against [rust-skills 1.7.0](https://github.com/leonardomso/rust-skills/tree/0e94a9e517cb2539bfd30694f5d785f610c27374). Use equivalent release settings and profile real transfers, defer clones, bound buffers by remaining work, keep task ownership with the coordinator and test externally visible behavior.

### Auto sampling at completion

The [v7 measurements](../experiments/engines/results/v7/README.md) compare the current scheduler with reviewed v6 at `ae5eb60e0`. The [traces](../experiments/engines/results/v7/diagnostics/README.md) explain why quicker growth after recovery could not help the first changing-cap example. The final queued range was already in service. Keep local backoff and server delays. On a redirected download, regular checks repeatedly missed full occupancy during request setup. Auto can now check the same rate window before replacing a successful worker. Each current request must have written bytes. A reconnect starts with no credit. A flat trial can drain at the last refill. See the [model and controls](../specs/adaptive-connections/README.md).

All 650 comparison transfers verified. Against the same three competitors in the same five rotations, Auto moved from six outright leads to seven and from five clear leads to six. Five case medians improved by over 5% against v6 and none worsened by that much. The median paired change across 130 comparisons was −2.75 ms, with −8.6 ms CPU and +18 KiB peak RSS. Recover-limit still lost 180 ms by paired median. Manual eight remains the default.

Two of the [known workloads](../experiments/engines/results/v7/regressions/paired.md) gained over 5%. The [independent workloads](../experiments/engines/results/v7/unseen/report.md) included a 10.8% paired slowdown on broken-hop. One four-file fast-disk batch used 83 MiB more peak PSS and sent an extra 6.6 MB beyond the payloads despite lower median PSS across four rotations. The [setup delay sweep](../experiments/engines/results/v7/turnover/report.md) split the 64 pairs evenly. No broad speed or memory claim follows.

The long 502 checks preserved the requested delay. Existing handling of 429 with active siblings limits growth and allows a freed slot to serve another range. The independent origin saw 11 early requests at a previously refused offset after 126 hints on Auto, all at lower occupancy, versus 14 after 131 on v6. This policy does not guarantee a separate delay per offset.
