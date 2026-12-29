# Why the controller missed a window

All observations here use the reviewed engine at `ae5eb60e0`, the same adapter, one cold process and one CPU (0). These are diagnostic traces. Some overlapped local builds and tests. Only the separate uninstrumented rotations count for comparisons.

## Capacity recovery

In [the first trace](recover-limit.jsonl) the origin initially allowed one body. The longest initial server deadline was 1.009 s from the probe. Local jittered backoff lasted until 2.386 s. Auto checked on the next eligible report at 2.507 s. This request was refused because the origin still admitted one body. It opened to six at about 3.007 s.

The second server deadline was 3.508 s. The local wait went to 7.192 s, another 3.684 s. A check at 7.257 s admitted a second body and used the last queued range. The final useful byte arrived at 7.761 s, the last write finished at 7.762 s and the post-dispatch observation was at 7.769 s. Faster growth after proving a gain from the second slot could not help that transfer. The uninstrumented [origin log](origin-v6.jsonl) also shows a replacement encountering a busy origin during turnover. The log cannot tell when the kernel or client consumed the bytes. Keep the server and local deadlines.

## Sampling at turnover

On [edge-redirect](complete/edge-redirect.jsonl) the report at 445,809 µs saw one of four workers with a confirmed write. All four had written by 447,643 µs. A worker finished at 693,729 µs after 3 MiB of aggregate payload since the report. A replacement started at 693,848 µs. The next report at 695,988 µs saw a worker without a write and discarded the interval. The origin log shows four successive groups of four. In contrast [slow-lane](complete/slow-lane.jsonl) reached eight and then sixteen, and [disconnect](complete/disconnect.jsonl) reached eight. Reusing temporary redirects, relaxing validation or increasing the ceiling would not address this sampling problem.

## Trace protocol

From the repository root make a separate worktree at the reviewed control. Apply one patch there with `git apply` and build with its `experiments/engines/setup-maglev.sh` in a fresh binary directory. Run the driver from the current experiments/engines directory. Each launch uses seed 91573 and a new path in an existing empty output directory. Times are monotonic microseconds from the first probe. Counters are snapshots. Sort by us for concurrent events. The active count tracks worker lifetimes, while running counts slots the coordinator has yet to reclaim. Neither measures live server bodies.

- [Origin only](origin-v6.py) uses the unmodified baseline. Run with `PYTHONPATH=.` and the baseline directory.
- [Original patch](trace.patch) observes publication after dispatch returns. The adapter could see Finished and exit before logging it. The [first runner](initial-runner.py) stopped at shared-cap, then at cap-returns in [the repeat](repeat/transfers.jsonl). The [complete pass](complete/transfers.jsonl) continued past [missing events](complete/trace-warnings.txt). All 20 outputs in these three runs verified and all final counters matched the file sizes. Missing publication times are unknown. The first two runs use the original runner as trace_recovery.py.
- [Revised patch](finish.patch) records publication at the successful transition, before releasing the state lock. Both patches are diagnostic only. Neither is compiled into the candidate.

For the revised trace, point MAGLEV_BENCH_ENGINES at the patched binary directory and run the following command from experiments/engines.

```sh
mkdir trace-output
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 trace_recovery.py trace-output'
```

All eleven [revised traces](finish/transfers.jsonl) verified and recorded publication with a confirmed write count equal to the file size. The optional instrumentation measures a single transfer per process. Its extra time and locking disqualify these values from speed comparisons.
