# Auto speed and memory experiments

[Final 26-case report](expanded.md) · [Original 20](matrix.md) · [Six extra workloads](field.md) · [Two concurrent downloads](final-memory.md) · [Four concurrent downloads](four.md)

All 520 transfers verified. Maglev Auto recorded the unique lowest median in **15/26**, including 12/23 HTTP and 3/3 private torrents. It was within 5% of the fastest in 22 cases. Twelve wins exceeded both 5% and 4 ms against every competitor with a majority of paired rounds faster against each. The remaining wins were small (13.8 versus 14.3 ms, only two paired wins), shared (2.690 versus 2.693 s) and opens-up (2.982 versus 3.135 s). Five observations per cell are sensitive to host load and trial order. This is an observed majority on the fixed suite, with no statistical confidence claim.

Maglev beat aria2-next in 17 cases, Mister in 24 and FluxDown in 21. The 4 → 8 → 16 → 2 case took 9.378 s versus 16.079 s for aria2-next. Single-process RSS first places were tied at 13 each with aria2-next. See [raw original cases](matrix.jsonl), [additional cases](field.jsonl) and [hashes](binaries.sha256). The two speed passes used different payload seeds, without a paired historical control. The memory runs included that control.

### Six additional scenarios

| Workload | Earlier Auto → final median seconds | Interpretation |
| --- | --- | --- |
| mobile-rtt | 8.444 → 8.486 | A shared 2 MiB/s budget leaves little scope for parallel gains. The probe adds a response delay. aria2-next won. |
| mobile-tail | 0.913 → 0.763 | Measuring setup and publishing progress earlier lets a spare connection help the slow range. Maglev won. |
| recover-limit | 7.116 → 4.703 | Waiting for a periodic report could miss newly opened slots. Timed, progress-gated recovery narrowed the gap to Mister at 4.656 s. |
| large-fast | 0.260 → 0.222 | Moving full writes to the blocking pool reduced retained memory. Maglev won this run. FluxDown won the first pass, so speed is less stable than the memory improvement. |
| delayed-limit | 6.530 → 5.012 | Repeated 180 ms setups cost time on two slots. Combining untouched ranges helped. FluxDown still led at 4.928 s. |
| edge-redirect | 1.010 → 1.017 | The probe and per-range redirects add round trips. aria2-next led at 0.650 s. Reusing a redirect target would require preserving authorization and expiry semantics. |

The largest remaining gap is the original no-validator case (2.417 versus 0.328 s). Maglev keeps its single-response protection against mixing revisions. Torrent times include process exit and seeding behavior. No changes were made to the torrent engine in this iteration.

[Method and adapters](../../README.md) · [Earlier five-round baseline](../v2/README.md) · [Memory samples](memory.jsonl) · [Memory table](memory.md) · [Pilot data](pilots/)

## Memory and disk writes

In the earlier 128 MiB test each full application buffer entered Tokio's blocking section on a runtime worker. Allocator retention was a suspect because RSS rose well beyond the write buffers. In a Linux diagnostic, limiting glibc to one arena reduced single-process RSS from 50,244 / 48,272 / 49,556 KiB to 22,072 / 26,116 / 21,260 KiB. This experiment does not isolate one cause or predict the Android allocator. No allocator setting ships.

For Auto over 32 MiB without Boost, a lane now moves its buffer and incoming bytes to the blocking pool for a full write and awaits the result. Each lane has at most one outstanding write. A stop closes admission, revokes queued work and drains active writes before syncing or letting a replacement run start. Progress is published after writing. The 4 MiB primary buffer budget excludes network, runtime and allocator memory.

The first comparison used the same Maglev binary as the first five-round speed pass, with the previous Auto at `73835e59f` as baseline. See [binary hashes](memory.sha256). All 90 pairs passed byte verification. On two 128 MiB files, median sampled peak PSS fell from 90.5 to 31.8 MiB, RSS from 102.3 to 48.2 MiB. Only 4, 8 and 4 overlapping samples qualified for the new build compared with 11, 9 and 6 for the baseline. Faster downloads can hide peaks. On mobile-rtt PSS rose from 22.8 to 23.1 MiB. Tiny downloads lacked enough samples.

Run from `experiments/engines` with the binaries staged in `MAGLEV_BENCH_ENGINES`. These runs share a four-CPU quota and disk. Compilation, tests and other workers can add noise. Each comparison rotates engine order. Results describe these Linux adapters in fresh processes, including startup and shutdown. The app still defaults to manual eight. The torrent cases use one private seed.

```sh
BENCH_ROUNDS=5 BENCH_SEED=5309 ./confirm.sh results/first
taskset -c 0 ./memory-suite.sh --engines baseline maglev aria mister fluxdown --rounds 3 --output memory.jsonl
python3 memory_summary.py --cpu 0 memory.jsonl --output memory.md
```

## Iterations

Pilot rows are development diagnostics and excluded from scoring. The start pilot evaluated scheduling. The disk pilot moved writes off the worker but failed cancellation review. The fence pilot added cancellation and draining. The early pilot added earlier tail measurements. [Ten constrained-origin traces](single-traces.jsonl) show requests overlapping server cleanup. In one run a 429 arrived at 2312.5 ms while the origin recorded return from its prior final write at 2312.8 ms. The next successful body began around 3772 ms. These server-side observations are consistent with a slot reuse race. They do not prove how a remote CDN schedules cleanup.

The [first 520 transfers](first.md) at `696c9b32f` yielded 13/26 unique lowest medians, 11 passing the stronger margin. All files verified. See the [original cases](first-matrix.jsonl), [additional cases](first-field.jsonl) and [binary hashes](first-binaries.sha256). One recovering-limit transfer took 9.17 seconds while others took 4.52–4.75 seconds. The one-slot median was 4.28 seconds and the two-slot median was 3.39 seconds.

The release pilot added a one-millisecond pause when recycling constrained slots. The progress pilot also rechecked recovery on first written progress, preserving the deadline and the requirement that every active connection has made progress. All five opens-up samples reached eight slots, with median 2.87 seconds. One-slot and two-slot medians were 3.15 and 2.72 seconds. The delay costs some time on hosts that release their slots immediately. All 263 pilot transfers, including the rejected variant, remain separate from the two full comparisons.

## Confirmation at 3aacc4bee

[Two downloads](final-memory.md) · [10 ms follow-up](dense.md) · [Four downloads](four.md) · [Memory binary hashes](final-memory.sha256)

The same previous Auto control and competitor binaries were used again. On two 128 MiB downloads the median sampled peak PSS fell from 82.2 to 38.8 MiB (53%), RSS from 94.2 to 54.6 MiB. Smaller cases were mixed. Mobile-tail rose from 25.9 to 28.0 MiB, disconnect rose from 27.9 to 28.1 MiB and recover-limit held at 18.7 MiB. aria2-next used less PSS on mobile-rtt and recover-limit. All 90 pairs passed verification.

A second sampling run used 10 ms sleeps between scans for large-fast and disconnect. Large-fast PSS fell from 72.6 to 27.5 MiB. Disconnect rose from 27.3 to 27.9 MiB. Sampling frequency can alter scheduling and allocation. These are independent trials. Do not combine them into one estimate. The four-download test uses the same 10 ms delay and requires simultaneous observation of all four processes. Each table has the corresponding raw JSONL alongside it.

```sh
BENCH_ROUNDS=5 BENCH_SEED=6343 ./confirm.sh results/confirmation
taskset -c 0 ./memory-suite.sh --engines baseline maglev aria mister fluxdown --rounds 3 --output final-memory.jsonl
taskset -c 0 ./memory-suite.sh --engines baseline maglev aria mister fluxdown --rounds 3 --cases large-fast disconnect --interval .01 --output dense.jsonl
taskset -c 0 ./memory-suite.sh --engines baseline maglev aria mister fluxdown --rounds 3 --cases large-fast disconnect --interval .01 --downloads 4 --output four.jsonl
for run in final-memory dense four; do
    python3 memory_summary.py --cpu 0 "$run.jsonl" --output "$run.md"
done
```

Four 128 MiB transfers used 67.0 MiB median sampled peak PSS versus 143.3 MiB for previous Auto, 176.4 MiB for aria2-next, 110.1 MiB for Mister and 222.3 MiB for FluxDown. RSS fell from 176.8 to 103.7 MiB versus previous Auto. For four disconnects PSS fell from 44.7 to 42.4 MiB while RSS increased from 78.4 to 82.0 MiB. All 30 additional pairs and 30 groups of four verified.
