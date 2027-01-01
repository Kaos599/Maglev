# Auto sampling at range completion

[Plan and sources](protocol.md) · [Trace evidence](diagnostics/README.md) · [Five-round comparison](expanded.md) · [Paired changes](suite/paired.md) · [Independent profiles](unseen/report.md) · [Reproduction](reproduce.md)

The clearest benefit is on some downloads with repeated setup delays. Keep manual eight as the default. This change leaves the 8 MiB split threshold, maximum of sixteen primary Auto connections without Boost, server waits and strong validator rules in place. The scheduler stayed frozen after the first timed candidate. A later [integration check](integration/README.md) covers the branch after bringing in new changes from dev.

## What changed

A periodic check can keep landing just after a worker starts its next range. The [v6 trace](diagnostics/README.md) showed this on edge-redirect. The controller discarded an interval even though all four workers had written before the first one finished. [Auto](../../../../native/maglev-core/src/http_dl/driver/segments.rs) can now take the same rate measurement immediately before refilling the slot. It needs full occupancy, progress on each current request, an eligible measurement window and enough queued work for both the replacement and the extra connection. A flat trial can still roll back at the last refill.

On recover-limit, local backoff lasted well past the server deadline. A successful probe consumed the last queued range. Growing faster after that probe could not have helped. The controller keeps the existing waits. Files without a usable validator continue on one stream.

Separate blind scheduling and correctness reviews challenged the first version before benchmarking. A reconnect could reuse a previous request’s progress. A flat trial could miss its last opportunity to shrink. The revised [model and negative controls](../../../../specs/adaptive-connections/README.md), a truncated-response loopback test and controller tests cover these cases. Both reviewers approved the revision. The control is reviewed v6 at `ae5eb60e0`. The engine revision is `9a6007333`. See the [revisions](revisions.txt) and [release hashes](binaries.sha256).

## Five-round comparison

All 650 transfers verified. The [main set](matrix.md) and [six additional cases](field.md) rotate five builds. Rank Auto against aria2-next 3.1.5, Mister 0.6.1 and FluxDown 0.6.14. The v6 row below substitutes the control for the candidate against the very same rival runs. The previous [v6 campaign](../v6/README.md) had ten outright leads on a different run.

| Auto build | Fastest median | Clear leads | Within 5% of fastest |
|---|---:|---:|---:|
| v6 control | 6/26 | 5/26 | 10/26 |
| Candidate | 7/26 | 6/26 | 12/26 |

The candidate led on four HTTP cases and three private torrents. A clear lead requires over 5%, over 4 ms and a majority of faster rounds against each rival. Shared fell short of that margin. Dropping the same rotation for everyone gave seven to eight leads. Torrent code did not change.

Against v6, five separate medians improved by more than 5% and none regressed that much. The [paired differences](suite/paired.md) show why the size of the gain is uncertain.

| Case | v6 s | Auto s | Paired change ms | Faster rounds |
|---|---:|---:|---:|---:|
| small | 0.0157 | 0.0133 | +0.1 | 2/5 |
| lan | 0.2404 | 0.1586 | −95.1 | 3/5 |
| elastic | 10.0376 | 9.3477 | −20.9 | 3/5 |
| opens-up | 4.5214 | 4.2781 | −243.0 | 4/5 |
| large-fast | 0.5020 | 0.2675 | −76.6 | 4/5 |
| edge-redirect | 1.7066 | 1.6775 | −33.2 | 4/5 |
| recover-limit | 7.5773 | 7.7800 | +179.8 | 2/5 |

The small case is below the split threshold. The scheduler cannot explain that gain. On edge-redirect v6 ran faster than in the pilot and the median advantage shrank to 1.7%. The first changing-cap case remains slower than Mister at 4.6578 s. On no-validator Auto took 2.4181 s, close to the 2.4 s single-stream payload floor.

Across the 130 pairs Auto finished sooner 78 times. Median paired changes were −2.75 ms wall, −8.6 ms CPU and +18 KiB RSS. CPU medians rose over 5% on sequential, mobile-rtt, bt-small and bt-medium. Peak RSS medians rose over 5% on large-fast and edge-redirect. Both Auto builds made 1,990 HTTP requests and received 135 refusals. Excess server bytes including probes rose from 918,362 to 922,317. Mister reported exactly 48,768 KiB RSS on 125 of 130 launches, limiting conclusions about its real footprint.

Summing every round gives 359.3080 s for Auto versus 358.5524 s for v6. The geometric mean of the 26 candidate-to-v6 median ratios was 0.9524. Omitting lan and large-fast as a sensitivity check raises it to 0.9908. The improvement is concentrated. No field case produced a clear competitive lead.

## How broadly did it help?

- The [pilot](pilot/README.md) verified 144 transfers. Auto saved a median paired 501 ms on edge-redirect, but manual eight still beat Auto by 657 ms. Keep these timings separate because some local checks overlapped.
- The [12 known profiles](regressions/speed.md) verified 192 transfers. Median times fell from 1.346 to 1.089 s on wide and 2.205 to 1.719 s on distant-hop. The other ten stayed within 5% of v6. Auto beat v6 in 22 of 48 pairs and lost to manual eight in 38 of 48. Both Auto builds made 668 requests and received 28 refusals. The [paired table](regressions/paired.md) includes CPU, peak RSS, requests, refusals and excess HTTP bytes against both v6 and the current default. On distant-hop Auto used 1,314 KiB more peak RSS than v6 and finished 807 ms behind manual eight by paired median.
- The [independent profiles](unseen/report.md) were frozen at `b30321962` before implementation. All 208 timing outputs verified. Exclude date-hint from speed comparisons because HTTP-date precision gave each client a different delay. Of the other 12, late-wide improved by 6.0% and broken-hop regressed by 10.8% by median paired relative change. On late-wide the separate medians differed by just 1.7%. One pair alone saved 2.77 s. On broken-hop Auto lost three of four pairs and used the same median 34 requests as v6, versus 20 for manual eight. All worker logs matched the scheduled rows despite an [unexplained outer shell exit](unseen/logs/README.md). No rounds were replaced.
- The [delay sweep](turnover/report.md) verified 128 transfers on eight seeded setups with per-flow and shared bandwidth. Auto won 32 of 64 pairs. Median paired changes were −0.35 ms wall, +9.85 ms CPU and +268 KiB RSS. Both versions reached the same median peak body count on the pair with 265.52 ms setup delay (flow-4 and shared-4). Auto saved 298 and 120 ms respectively and won all four rotations on each. On flow-1 separate medians worsened from 1.839 to 2.047 s even though the median paired difference was only +4 ms. Four rotations cannot establish a tail improvement.

## Memory and safety

The [independent memory pass](unseen/report.md#four-concurrent-processes) verified 192 outputs. The [known memory profiles](regressions/memory.md) verified 256. Each batch ran four cold processes on separate origins. Median sampled peak PSS on early-wide rose from 29.84 to 31.84 MiB and flat-rate from 29.68 to 30.65 MiB. Most of the increase was anonymous memory. Fast-disk fell from 93.10 to 80.50 MiB in the independent pass and from 97.1 to 55.8 MiB in the known profiles. The large variation precludes a general memory claim. In the third [known fast-disk rotation](regressions/memory.jsonl), Auto reached 179,041 KiB versus 93,952 KiB on v6. The origins sent 6,644,694 bytes beyond the four payloads, including probes. The first and third origins handled 19 and 18 requests respectively, up from the usual 17. That batch accounted for most of the excess traffic in the entire known memory group. None of the eight Auto batches in the independent fast-disk pass exceeded one extra byte per file.

A separate [diagnostic build](buffers/README.md) observed 2–4 MiB of overlapping write-buffer capacity per process. That cannot account for the PSS spread by itself. Writes are synchronous. The trace measures entry and write times, with no attribution to a physical disk queue.

All ten [integrity cases](integrity.jsonl) met expectations, including six deliberate rejections without publication. All sixteen [boundary transfers](limits.jsonl) verified. At 32 MiB and one byte above, Auto peaked at sixteen bodies and manual at eight. The two 502 retries waited 30.002 and 48.003 seconds at the same offset.

There is a separate limit to [429 handling](unseen/report.md#retrying-a-refused-range). With another connection serving, the existing controller delays expansion but can reuse a freed slot. Of 126 hinted refusals Auto requested the same offset early 11 times, each at lower observed occupancy. V6 did so 14 times in 131 refusals. The origin sees active bodies, not scheduler intent. This behavior does not guarantee a wait per offset. The tests `a_refused_part_starts_on_the_first_free_connection` and `one_allowed_connection_goes_from_part_to_part_without_a_wait` require continued service at the allowed count.

These are Linux loopback measurements. They give no estimate of phone storage, Android memory, battery, heat, TLS, HTTP/2 or public swarm performance. Torrent fixtures use a single private seed. Completion time includes each adapter’s startup and shutdown.
