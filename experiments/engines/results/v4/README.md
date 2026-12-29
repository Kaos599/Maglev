# Compact write buffers and connection recovery

[Previous confirmation](../v3/README.md) · [Pilot samples](pilots/) · [Method](../../README.md)

## Rust changes and evidence

The [Rust Skills review](../../../../handbook/download-efficiency.md) guided profiling, write buffering and cancellation checks. There is no experiment separating the effect of the advice from the implementation. The following results are specific to the changes tested.

* Large Auto transfers above 32 MiB without Boost already use bounded blocking-pool writes. [Earlier measurements](../v3/final-memory.md) showed 82.2 → 38.8 MiB median peak PSS for two 128 MiB files and [143.3 → 67.0 MiB for four](../v3/four.md). Those are historical comparisons against the build before that change. Both builds here include it.
* The [pool pilot](pilots/pool.jsonl) extended offloading to all compact Auto transfers. Median RSS was higher on eight of nine scenarios and recover-limit went from 4.464 to 4.736 seconds. Rejected. Smaller jobs keep their existing synchronous write path.
* The [lean pilot](pilots/lean.jsonl) capped compact write buffers at 128 KiB per active range. For six lanes, reserved block capacity drops from 3 MiB to 768 KiB. For 16 lanes it drops from 4 to 2 MiB. Plans above 16 already used 128 KiB. Compact Auto still excludes resumed, rate-limited, low-memory and Boost runs at startup. Short-file median RSS fell from 17,464 to 15,828 KiB. CPU rose from 22.7 to 26.2 ms. More frequent writes may cost more on slow storage.
* The same candidate shortened the interval between successful capacity checks after positive server hints. It retains the first 125 ms gap. Later intervals can be 62.5 ms if every active lane has written data. Refusals restore backoff and server deadlines remain binding. Pilot recover-limit fell from 4.568 to 4.478 seconds. The two changes were measured together, so individual contributions cannot be inferred.

## Why the six extra scenarios were difficult

The [earlier run](../v2/five-round-field.md) lost all six. The [next run](../v3/field.md) won mobile-tail and large-fast. The following diagnostics use medians of its [raw observations](../v3/field.jsonl). Body time spans the origin's first through last send and excludes earlier setup.

| Case | Evidence and decision |
| --- | --- |
| mobile-rtt | Both engines reached 16 active responses. Maglev's body phase was 8.271 s versus 8.309 s for aria2-next. The extra 150 ms probe explains most of the 161 ms total-time gap. More slots cannot remove it. |
| edge-redirect | Maglev requested 34 URLs versus 17 for aria2-next. Repeated redirects and staged ramp-up cost time. A probe can run before destination and duplicate resolution. Reusing a sanitized URL or treating this temporary redirect as cacheable risks incorrect requests. |
| recover-limit | Maglev reached six slots with five refusals versus Mister's 26 refusals. The 47 ms gap motivated the progressive recovery experiment above. |
| delayed-limit | Both Maglev and FluxDown reached two slots and saw three refusals. Maglev issued 12 requests versus seven. Prior batching cut response delays. Retain two waves so newly available slots can still do work. |
| mobile-tail | The earlier scheduler waited too long for evidence of the last slow worker. Prior changes used earlier written progress and observed setup latency to reassign part of the tail. |
| large-fast | Repeated full buffers caused runtime worker handoffs. Keep the prior bounded write path. Local-copy timing is particularly sensitive to other jobs. |

## Reproduction

From `experiments/engines`, stage the previous Maglev Auto from `3025bb1b0` as `baseline`, the candidate as `maglev` and the same pinned competitors. The fifth binary is a paired control, excluded from four-way rankings. Each engine runs first once per case over five rounds. Scripts record engine order, seed and hashes. The four speed workers use CPUs 1–4. CPU 0 runs concurrent memory sampling. These jobs share a four-CPU quota and disk. Local tests and the end of a pilot also overlapped startup.

```sh
BENCH_CONTROL=1 BENCH_ROUNDS=5 BENCH_SEED=7523 ./confirm.sh results/paired
mkdir -p /tmp/memory-builds
cp -L "$MAGLEV_BENCH_ENGINES"/{maglev,baseline} /tmp/memory-builds/
for n in 2 4; do
    MAGLEV_BENCH_ENGINES=/tmp/memory-builds taskset -c 0 ./memory-suite.sh --engines baseline maglev \
        --cases short shared disconnect mobile-rtt mobile-tail recover-limit large-fast \
        --rounds 3 --downloads "$n" --interval .025 --output "paired-$n.jsonl"
    python3 memory_summary.py --cpu 0 "paired-$n.jsonl" --output "paired-$n.md" --engines baseline maglev
done
```

The separate executable copies prevent other speed jobs sharing the same executable pages from distorting PSS. Other shared libraries and scheduling still affect the figures. The pilot memory runs used 10 ms sleeps and shared executable paths with speed jobs. Keep them separate. All pilots used the default seed, and none count toward the final standings.
