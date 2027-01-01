# Post-review engine checks

[Fresh HTTP cases](speed.md) · [Dedicated memory run](isolated.md) · [Expanded suite](expanded.md) · [Integrity traces](integrity.jsonl) · [Retry and size boundary traces](limits.jsonl)

The comparison uses the previous PR at `eb9d388ea` and the reviewed engine at `9e6a841f0`. The control binary hash matches [v5](../v5/binaries.sha256). Both use the release profile in [setup-maglev.sh](../../setup-maglev.sh). The default remains eight manual parts. Auto is experimental.

## Correctness and resource limits

* In both modes the 6 and 12 MiB same-second revision tests published one coherent file. Earlier code combined 1 MiB of A with 5 MiB of B. Separate tests interrupted a whole response after a probe advertised a strong tag. Missing, duplicate and weak tags each caused a controlled stop without publication. These six expected nonzero exits are integrity checks, excluded from timing. Some servers that omit a previously advertised tag can now require a fresh link or restart. Date-only checkpoints restart from zero. A date-only media file larger than one bounded request can lose the speed benefit of multiple ranges.
* A trial returned HTTP 502 with a server delay longer than the 10-second initial-response timeout. Requests at the same starting offset arrived again after 30.003 and 48.061 seconds for 30- and 48-second delays. Both files verified. The latter crosses the aggregate stall timer. A separate negative model test cancels a waiting worker and violates the delay invariant as expected.
* On a 10 MiB/s shared link with 31 ms response delay, Auto reached 16 simultaneous bodies at both 32 MiB and 32 MiB plus one byte. Before review it reached 32 and 16. The new four-round medians were 3.375 and 3.349 seconds, against 3.324 and 3.318 for manual eight. Both modes verified all outputs. Removing the discontinuity did not give Auto an advantage on the shared link.

## Twelve additional workloads

The definitions were frozen at `49a1d3d6a` before the new builds. They use different parameters and combinations on the same synthetic HTTP/1.1 fixture. The four rotated rounds verified all 192 outputs. The candidate was changed after the first two runs for integrity checks only. No tuning followed these workloads. [First](iterations/first/speed.md) and [second](iterations/second/speed.md) development builds have separate hashes, raw rows and memory samples. The second also has interrupted-response traces. Neither enters the final medians.

Auto was more than 5% faster on one profile and more than 5% slower on five. Summing one median per case gives 25.04 instead of 21.95 seconds, with summed median request counts falling from 188.5 to 167 and refusals from 12 to 7. These sums describe this workload mix only. Fewer requests do not establish a general speed or energy saving.

| Profile | Previous Auto | New Auto | Observation |
| --- | ---: | ---: | --- |
| short-quota | 0.502 s | 1.737 s | Restoring the 8 MiB threshold removes six-way parallelism on a 6.875 MiB per-flow fixture. |
| distant-hop | 1.145 s | 2.222 s | Repeated redirect and response delays are costly with four active bodies instead of ten. |
| weak-peer | 1.155 s | 1.829 s | Median peak occupancy fell from 19 to 10 on the skewed origin. |
| permit | 2.259 s | 2.112 s | The origin permits one concurrent body. |

Manual eight stayed within 5% of its previous wall time on eleven profiles. Short-quota rose from 0.435 to 1.730 seconds. This is the cost of restoring the production split threshold. Peak process RSS rose by over 5% in three Auto cases and fell by over 5% in one. For manual eight it fell by over 5% in three and rose by over 5% in none.

## Four simultaneous downloads

Use the [dedicated repeat](isolated.md) for comparison. The [first samples](memory.md) overlapped other jobs using the same executable pages and can understate PSS. The repeat used separate binary copies, the same scenario and mode rotation and the same 25 ms polling interval. Both sets verified 256 outputs each. Each value below is the median of four sampled peak PSS sums in MiB.

| Profile | Previous Auto | New Auto | Previous 8 | New 8 |
| --- | ---: | ---: | ---: | ---: |
| metro | 36.2 | 33.6 | 42.2 | 35.7 |
| flat-hop | 21.5 | 21.5 | 21.6 | 22.3 |
| weak-peer | 57.4 | 39.9 | 45.3 | 41.4 |
| fast-disk | 75.6 | 84.5 | 105.9 | 92.8 |

Auto used 17.6 MiB less on weak-peer but 8.9 MiB more on fast-disk. Manual eight used less on three profiles and slightly more on flat-hop. No general reduction in resident memory was established.

## Original and expanded comparison

All 650 outputs verified across five complete rotations, including the previous PR as an unranked control. The [expanded report](expanded.md) uses [500 original](suite/matrix.jsonl) and [150 additional](suite/field.jsonl) measurements. The same worker groups ran different cases in parallel. The median is wall time through process exit. Polling and service shutdown differ, particularly on torrents. See the separate HTTP coverage and concurrency columns in the report.

| Metric | Result |
| --- | ---: |
| Auto outright leads | 10 of 26 |
| HTTP outright leads | 7 of 23 |
| Private torrent outright leads | 3 of 3 |
| Clear leads, over 5% and 4 ms and a majority of faster pairs against each competitor | 8 of 26 |
| Outright leads after dropping one rotation | 9–10 of 26 |
| Median times better by over 5% versus previous Auto | 4 of 26 |
| Median times worse by over 5% versus previous Auto | 13 of 26 |

The small-file case tied aria2-next at 17.9 ms. Shared and sequential leads were only 0.2 and 1.5 ms. The revised scheduler still led on the changing 4→8→16→2 cap, taking 9.328 seconds against 9.441 for the control. On recover-limit, waiting for proven capacity took 7.614 seconds against 4.615 for the control. Unrestricted per-flow, delayed and redirected origins also penalized slower expansion. These costs remain visible. The earlier 19/26 score belongs to a superseded build.

The runner was edited during execution to add the companion preflight. Its final shell reporting step failed after writing all observations. Both merged JSONL files matched their original worker shards byte for byte. Running the summarizer on the saved files and replaying the reporting steps with the corrected script produced the same report.

## Reproduction

Run from `experiments/engines` on the reviewed tree. Use Rust 1.100.0 and the prerequisites in [the benchmark guide](../../README.md). The same adapter, manual settings, seed, and verifier apply to both Maglev revisions. The shipped control executable was retained from v5 and checked against its manifest. Rebuild locally with the baseline ref below. Relinking or another build environment may change binary hashes.

```sh
export MAGLEV_BENCH_ENGINES="$(mktemp -d)"
./setup-competitors.sh
MAGLEV_BASELINE_REF=eb9d388ea ./setup-maglev.sh --baseline
./compare-holdout.sh results/new-holdout
unshare -Urn -- bash -ec 'ip link set lo up; python3 recheck.py results/new-holdout/integrity.jsonl; taskset -c 0 python3 recheck_limits.py results/new-holdout/limits.jsonl'
BENCH_CONTROL=1 BENCH_ROUNDS=5 BENCH_SEED=39117 ./confirm.sh results/new-suite
mkdir -p results/new-memory
memory_bin=$(mktemp -d)
cp -L "$MAGLEV_BENCH_ENGINES"/{baseline,maglev} "$memory_bin"
MAGLEV_BENCH_ENGINES="$memory_bin" taskset -c 0 ./memory-suite.sh --engines baseline maglev old8 default \
    --cases metro flat-hop weak-peer fast-disk --downloads 4 --rounds 4 --interval .025 \
    --output results/new-memory/isolated.jsonl
python3 memory_summary.py results/new-memory/isolated.jsonl --rounds 4 --engines baseline maglev old8 default \
    --cpu 0 --output results/new-memory/isolated.md
```

The saved timing groups each used one CPU numbered 1–4. CPU 0 hosted memory sampling and separate regressions. The four-CPU quota and storage were shared. Some native tests, builds and diagnostic runs overlapped. The commands above run stages sequentially for cleaner reproduction. RSS includes shared pages. PSS assigns their cost proportionally. Both miss some transient peaks. Four separate cold processes do not model four jobs in one Android process. These fixtures do not measure TLS, HTTP/2, public swarms, Android storage, mobile power consumption or true radio behavior.

The first competitor launch was stopped after 126 rows because a copied Mister CLI lacked the companion application. All those observations were excluded. The entire suite was restarted with the original package symlinks and the same seed. The preflight in confirm.sh now checks that executable. Use the [suite hashes](suite/binaries.sha256) and [companion hash](suite/mister-app.sha256) for that run. The top-level hashes describe the four-mode holdout run.
