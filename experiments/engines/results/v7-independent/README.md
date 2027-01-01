# Independent HTTP and torrent validation for PR #1214

[Full report](REPORT.md) · [All benchmark tables](benchmark-tables.md) · [Safety failures](tables/safety.md) · [Next investigation](NEXT.md)

**Request changes.** Reviewed v6, frozen v7 and integrated head all published a mixed file when two redirect targets used the same strong tag. All three also lost applicable server delays across replacement requests. These failures predate the completion-sampling change. Keep manual eight as the default. The following measurements are Linux diagnostics. They do not predict phone performance.

## Downloader comparison

Each case has five rotations. For each engine, take the median of its five observations in each case. The time column sums those case medians, while throughput, CPU and peak RSS are medians across cases. A clear lead beats each of the other three engines by over 5% and 4 ms on separate medians and wins a majority of paired rounds against each. Reviewed v6 was measured alongside them as an unranked control. The Maglev entry is frozen v7 Auto. The [integrated build](tables/fresh-head-pairs.md) was tested separately.

### New Linux x86-64 run under translation

All 23 HTTP cases were complete. Torrent verification is shown separately and excluded from every speed and resource column.

| Engine | Fastest | Clear | Within 5% | Time sum, s | MiB/s | CPU ms | RSS MiB | HTTP exact | Torrent exact |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Maglev Auto | 3 | 3 | 5 | 83.84 | 4.47 | 655 | 27.94 | 115/115 | 15/15 |
| aria2-next 3.1.5 | 15 | 11 | 16 | 78.70 | 4.99 | 496 | 31.58 | 115/115 | 15/15 |
| Mister 0.6.1 | 5 | 2 | 7 | 73.02 | 5.41 | 497 | 38.46 | 115/115 | 0/15 |
| FluxDown 0.6.14 | 0 | 0 | 0 | 116.19 | 3.94 | 1,178 | 72.98 | 115/115 | 12/15 |

Mister verified all 15 [tracker-address diagnostics](linux/emulated/mister-alias). Those did not replace the [18 original failures](tables/translated-main-failed.md). The presence of a correct file on these static workloads cannot establish revision safety or correct retry behavior.

### Archived native Linux x86-64 run

All 26 cases including the three private torrents. The [independent archive review](raw/archive.md) recomputes these results from the [original inputs](../v7/).

| Engine | Fastest | Clear | Within 5% | Time sum, s | MiB/s | CPU ms | RSS MiB | Exact |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Maglev Auto | 7 | 6 | 12 | 70.25 | 7.61 | 87 | 17.58 | 130/130 |
| aria2-next | 16 | 10 | 17 | 88.14 | 5.94 | 103 | 18.34 | 130/130 |
| Mister | 2 | 2 | 3 | 75.18 | 7.46 | 172 | 47.63 | 130/130 |
| FluxDown | 1 | 1 | 6 | 105.27 | 5.89 | 130 | 57.71 | 130/130 |

## Why aria2-next wins so often

Aria won 19 of 23 HTTP medians against Auto in the new campaign and 17 of 23 in the archive. It finished first against Auto in all ten paired trials on nine workloads across the two campaigns. See the [new pairs](tables/translated-main-pairs.md) and [archived pairs](tables/archive-main-pairs.md). The [scheduling review](reliability.md) covers the limits of the Maglev controller.

* **Earlier overlap.** On per-flow, both engines peaked at 16 active bodies. The eighth accepted body request arrived 49 ms after the first on aria and 267 ms on Auto by median in the new run. [Auto starts at four](../../../../native/maglev-core/src/http_dl/driver/segments.rs#L73) and requires evidence before expanding. [Aria defaults to 16](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/docs/options.md#L35-L37) and [assigns work to available slots](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/http/HttpTask.cc#L742-L818). The per-flow fixture gives each extra request independent bandwidth. Shared bandwidth removes most of the advantage.
* **Less repeated setup.** Aria starts an open-ended request, [retains the effective URL](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/http/HttpTask.cc#L1062-L1068) and [uses it for subsequent requests](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/http/HttpTask.cc#L836-L839). Maglev pays for a [one-byte probe](../../../../native/maglev-core/src/http_dl/driver.rs#L2196) and can repeat the redirect for each part. Edge-redirect took 34 requests for Auto and 17 for aria in both campaigns. A validated target tied to one transfer could address both wasted hops and mixed publication. An expiring or changed target requires revalidation before any partial bytes can be reused.
* **Different range choices.** The [aria planner](https://github.com/AnInsomniacy/aria2-next/blob/86d0a1b18eb0637bf299ac45b37952b34ddff038/src/http/SegmentPlanner.cc#L88-L180) considers startup cost and divides work predicted to finish last. It can also duplicate tails. Investigate a single-owner handoff within the current memory budget. Refrain from speculative copies. On short, aria used four bodies for 6 MiB. On no-validator it used eight. Maglev deliberately used one in each case. Keep the size floor and strong-validator rule.

The cost matters. Across 115 HTTP downloads the new origin wrote **504.39 MiB beyond the payloads for aria versus 2.95 MiB for Auto**, with 472 versus 146 refusals. The archive shows 525.93 versus 0.88 MiB and 492 versus 135 refusals. These totals include probes and abandoned writes. They do not measure the exact bytes delivered to a phone. Auto also repeated refused offsets early. The [server tables](tables/traffic.md) and [adversarial traces](fresh/safety1) show why neither speed nor fewer refusals proves correct behavior.

## Follow-up with matched settings

After the blind review I ran a separate [four-rotation diagnostic](matched/diagnostic.py) on the same translated binaries. Each file was 16 MiB. All [64 outputs](matched/output/matched.jsonl) verified with zero refusals. The direct and redirected cases each provide 3 MiB/s per flow and delay each response 80 ms. The redirect adds an 80 ms hop. Distance uses a 180 ms response delay. Shared caps the entire origin at 6 MiB/s.

| Case | Auto s | Manual 8 s | aria 8 s | aria default s | Manual 8 minus aria 8 paired ms | Auto minus aria default paired ms |
|---|---:|---:|---:|---:|---:|---:|
| Direct | 1.333 | 1.009 | 0.974 | 0.631 | +34.7 | +702.0 |
| Redirected | 1.866 | 1.175 | 1.049 | 0.715 | +132.1 | +1,149.3 |
| Distance | 1.872 | 1.208 | 1.171 | 0.841 | +37.4 | +1,027.9 |
| Shared | 2.829 | 2.832 | 2.799 | 2.808 | +35.4 | +21.7 |

Aria 8 sets both split and max-connection-per-server to eight. Manual eight also changes Maglev's range layout, so this comparison does not isolate connection count alone. The origin saw a median peak of nine active bodies for aria 8 on distance. Cancelled server handlers can overlap new work. On redirected, manual eight made 18 requests versus nine for aria 8. Manual eight took 29.62 MiB median peak RSS versus 35.35 MiB for aria 8 and wrote one median excess byte versus 160 KiB. These RSS figures cannot establish a four-download memory budget. The control with shared bandwidth argues against raising connection counts across the board.

## Evidence and reproduction

* [Report, revisions and build hashes](REPORT.md), [test command history](checks/record.txt), [test status](checks/status), [validation audit](checks/final-audit.log), [primary references](checks/sources.md) and [post-review checks](checks/postblind.log).
* [Native measurements](linux/native), [translated measurements](linux/emulated/suite), [native hashes](linux/head-build.sha256), [translated hashes](linux/emulated/binaries.sha256), [environment and launch steps](linux/commands.md).
* [Frozen new profiles](fresh/protocol.json), [timing](fresh/bench1), [memory](fresh/memory1), [dedicated memory repeat](fresh/memory2), [quieter run](fresh/quiet) and [integration smoke](fresh/integration). Files named head cover the integrated revision. Files named maglev cover frozen v7.
* [Matched protocol hashes](matched/freeze.txt), [launcher](matched/run.sh), [binary hashes](matched/output/binaries.sha256) and [public checksums](SHA256SUMS). Host logs, credentials, local checkouts, dependencies and executable builds are excluded.

Verify the public files with `shasum -a 256 -c SHA256SUMS` here. Run analysis in a scratch copy. The original scripts assume sibling checkouts named source, measure, v6 and v7 inside that copy, at the revisions in the report. For the table commands below only source is needed. Point it at the repository containing the original v7 data. The model and harness checks are distinct from the analysis tests.

```bash
python3 -B -m unittest test_tables
(cd fresh && python3 -B -m unittest test_checks)
(cd matched && python3 -B -m unittest test_modes)
(cd raw && python3 -B -m unittest)
bash archive.sh
bash render.sh
```

For new measurements, use an empty output tree, keeping only scripts, definitions and the helper files specified in the [Linux instructions](linux/commands.md). Rebuild the pinned executables first. The optional matched check runs with `bash matched/run.sh` after creating the translated image and instrumented harness. The launcher requires a new matched/output directory. Never pool replays with these samples.
