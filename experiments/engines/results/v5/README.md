# Constrained origins and whole responses

[Final 26-case report](expanded.md) · [Original 20](matrix.md) · [Six additional cases](field.md) · [Memory with two](retest-2.md) · [Memory with four](retest-4.md)

## Guarded confirmation

All 650 transfers verified. Using unique lowest five-run medians, Auto led **19/26**, including 16/23 HTTP and 3/3 private torrents. Fourteen leads exceeded 5% and 4 ms with a majority of faster paired rounds against each rival. Shared, opens-up, staggered, sequential and recover-limit had narrower leads. Maglev was within 5% of the fastest on 21 cases. Against identical competitor medians the previous Auto build would have led 15/26. See the [original](matrix.jsonl) and [additional](field.jsonl) observations, [settings](settings.txt) and [binary hashes](binaries.sha256).

Compared with the preceding 18/26 evaluation, Maglev picked up limited, staggered and sequential but lost small and delayed-limit. Staggered improved from the concurrent control's 4.096 to 3.697 s in all five pairs. Sequential fell only 11 ms, with one request instead of two. Delayed-limit was nearly unchanged from the control even though aria2-next won that workload in this run. The seven losses were small, distance, single, no-validator, mobile-rtt, delayed-limit and edge-redirect. Results describe a local cold-process experiment. Private torrent exit behavior, resource contention and polling affect timings. No torrent implementation changed.

### Regression checks

Relative to the paired control, eight completion medians fell by over 5% and four rose by over 5%. A [ten-round repeat](variance.jsonl) on the four slower cases brought bt-small, short and slow-lane within 2% of their controls. Small remained 5 ms slower, so a [60-round isolated repeat](tiny.jsonl) followed after other jobs finished. The new median was 17.70 versus 17.95 ms for the control (32 of 60 faster) and 13.80 ms for aria2-next. The Maglev adapter checks completion every 5 ms. The 60-round peak RSS median was 14,474 versus 13,718 KiB, an increase of 756 KiB. Across the main comparison, RSS rose over 5% in nine cases and fell over 5% in one. Do not infer a general memory improvement from the smaller requested buffer. These diagnostics are excluded from scoring.

```sh
taskset -c 0 ./benchmark.sh --engines baseline maglev --cases small short slow-lane bt-small --rounds 10 --seed 12103 --output variance.jsonl
taskset -c 0 ./benchmark.sh --engines baseline maglev aria --cases small --rounds 60 --seed 12439 --output tiny.jsonl
```

[Previous results](../v4/README.md) · [Pilot data](pilots/) · [Method](../../README.md)

## Architecture review

A public GitHub search covered Rust transfer engines and runtime implementations. Project descriptions are design references, not independent speed measurements.

* [Snatch](https://github.com/derniercri/snatch/blob/devel/README.md) describes falling back to a single thread without partial responses. Here the normal probe already receives the whole response if the server ignores Range. A fresh Auto download can now give that response directly to the immediately admitted single-stream worker.
* [Zing](https://github.com/TharukRenuja/zing/blob/main/README.md) describes adaptive concurrency and racing the last blocks. Maglev measures progress but avoids sending duplicate speculative requests while a host is refusing extra slots. It can instead combine the remaining unissued ranges after a failed capacity check.
* [OctoHeft](https://github.com/Th3Gold3nRainbow/OctoHeft/blob/main/README.md) describes adaptive concurrency, strict range checks and Windows preallocation. Android storage does not share NTFS-specific behavior. Preserve Maglev's validated layouts, storage checks and existing server backoff.
* [Tokio file I/O](https://github.com/tokio-rs/tokio/blob/master/tokio/src/fs/mod.rs) explains the cost of repeated blocking jobs. [Bytes](https://github.com/tokio-rs/bytes/blob/master/src/bytes.rs) supports shared views. Following [Rust Skills](https://github.com/leonardomso/rust-skills/tree/0e94a9e517cb2539bfd30694f5d785f610c27374), the new path transfers ownership of the response without collecting it. Single-stream write buffers now request at most the remaining known bytes, retaining a 512 KiB maximum block. A 256 KiB file thus requests 256 KiB less initial capacity. This does not guarantee lower resident memory.
* [HTTP semantics, combining parts](https://github.com/httpwg/http-core/blob/main/rfc9110.xml#L8831-L8844) requires a common strong validator for safe combination. Equal sizes or matching samples cannot rule out a changed unsampled region. The no-validator case stays on a single response. Its 12 MiB payload at 5 MiB/s per connection takes at least 2.4 seconds on that path. The prior aria2-next median of 0.325 seconds used eight connections. There is no integrity-preserving route to that time on this fixture with the current single-origin evidence.

## Eight previous losses

| Case | Hypothesis and action |
| --- | --- |
| single | Serial 1 MiB requests encounter per-request overhead. Combine remaining work after the failed probe if aggregate written progress predicts completion before the next capacity check. The 3 s transfer floor leaves little room. |
| limited | Same policy with two survivors. Balance short work before issuing the larger final ranges. |
| staggered | A recovery probe can precede a brief capacity increase. Later probes must respect backoff. Combining work saves repeated 60 ms setups during that wait. |
| sequential | The server ignored the one-byte range. Avoid discarding the full response and starting a second request. The single-stream payload floor is 2.4 s. |
| no-validator | No trusted version identifier. Retain protection against stitching different revisions. |
| distance | Response setup repeats at each growth wave. Tried moving work to earlier lanes after measuring slow headers. |
| edge-redirect | A temporary redirect repeats per request. A redacted display address cannot become an authorized reusable destination. The balance experiment below removed no redirects. |
| mobile-rtt | Probe latency adds to an 8 s payload floor. The probe precedes admission, storage and duplicate decisions. Requesting a larger body speculatively could spend metered data on paused or queued jobs. |

## Experiments and rejection criteria

[First pilot](pilots/pilot.jsonl) used seed 9349, five rounds and the previous build, candidate and aria2-next on seven workloads. The two Maglev builds ran recover-limit separately. The 115 outputs verified. Staggered fell from 4.038 to 3.768 s, 23 to 18 requests. Single fell from 3.067 to 3.055 s. Sequential dropped from two requests to one. Adversarial review led to replacing the last-lane rate estimate with the aggregate rate since startup. The final code also excludes one-byte responses, drops retained bodies before conflicting file comparisons and exits on stale ownership.

[Delayed-wave pilot](pilots/wave.jsonl) used seed 9451, five rounds and both Maglev builds. The 60 outputs verified. It shifted up to a third of the second wave's original byte count from later lanes to earlier ones after slow headers. Distance fell from 1.090 to 1.043 s and edge-redirect from 1.027 to 0.991 s, but shared mobile RTT rose from 8.442 to 8.529 s. Rejected because setup delay alone could not establish an advantage on a shared link. Neither pilot enters the confirmation score.

The whole-response path accepts only classified, unencoded, non-multipart 200 responses longer than one byte without Content-Range. A queued, paused or conflicting transfer discards the response. The worker still owns the file turn and uses the normal validation, pacing, retry and publication code. Tests exercise exact data, truncation, a contradictory one-byte 200, a user pause and an occupied queue. The contradictory response must fail the existing changed-file check. The compact suffix model checked 51,156 states. It checks layout and queue invariants after admission, not the accuracy of timing predictions.

## First confirmation and follow-up

[First comparison](first-expanded.md) · [Raw original cases](first-matrix.jsonl) · [Raw additional cases](first-field.jsonl) · [Two processes](paired-2.md) · [Four processes](paired-4.md)

At `c0db3663d` all 650 speed transfers verified. The new Auto led 17/26, with 14 stronger leads and 21 within 5% of the fastest. The previous Auto would have won 12 against the same rivals. Staggered improved in all five pairs from a median 4.035 to 3.718 s, with 23 → 15 requests. The ordinary flat server went from two requests to one. The older build typically discarded about 32 KiB on its first request, not the entire 12 MiB file. Edge-redirect took 6% longer than the paired control. All 84 first-pass memory groups verified. Peak PSS was mixed, including 17.9 → 18.0 MiB on two one-slot downloads and 27.2 → 25.7 MiB on four.

[Additional stress run](stress.jsonl) · [After the guard](guard-stress.jsonl)

The extra cases run separately from the fixed 26. These are medians of three comparisons against the same previous Auto binary, in seconds. They are development and regression tests. The cap-tail result prompted the guard, so these cases are not independent validation.

| Case | First control | First Auto | Repeat control | Guarded Auto |
| --- | ---: | ---: | ---: | ---: |
| flat-latency | 1.0214 | 0.7689 | 1.0382 | 0.7750 |
| flat-redirect | 1.5355 | 1.3090 | 1.5706 | 1.2989 |
| shared-cap | 4.1507 | 4.0379 | 4.1764 | 3.9800 |
| cap-returns | 6.7991 | 6.9691 | 7.2580 | 7.0880 |
| cap-tail | 2.0467 | 2.1653 | 2.0637 | 2.0579 |
| cap-drop | 2.0635 | 2.0360 | 2.0858 | 2.1580 |

Both flat origins enforce latency before sending a full 200. The guarded build issued one request instead of two on flat-latency, and two instead of four on flat-redirect. Both were faster in each pair. The first cap-tail run was 5.8% slower in all three pairs. The new guard requires no surviving opening range and at least two complete waves of untouched requests before combining them. The repeat used 21 requests on both builds and the medians were within 6 ms. This tests load imbalance more than capacity recovery because little remained when the cap rose. The four non-flat timings stayed within 5% of their repeat controls.

## Reproduction

Use the [existing setup](../../README.md) with the previous build at `60e91db35` staged as `baseline`. Both builds use Auto and identical release settings. Check the adjacent settings and binary hashes. The speed suite rotates all five engines through each position. The baseline is excluded from the four-way rankings. The first confirmation used seed 10301. The repeat uses 11437. The stress command is identical for both. The pilot hashes name development binaries, separate from the full runs.

```sh
BENCH_CONTROL=1 BENCH_ROUNDS=5 BENCH_SEED=11437 ./confirm.sh results/repeat
taskset -c 0 ./benchmark.sh --stress --engines baseline maglev --seed 10639 --rounds 3 --output guard-stress.jsonl
mkdir -p /tmp/memory-builds
cp -L "$MAGLEV_BENCH_ENGINES"/{maglev,baseline} /tmp/memory-builds/
for n in 2 4; do
    MAGLEV_BENCH_ENGINES=/tmp/memory-builds taskset -c 0 ./memory-suite.sh --engines baseline maglev \
        --cases short single limited staggered sequential no-validator disconnect \
        --rounds 3 --downloads "$n" --interval .025 --output "retest-$n.jsonl"
    python3 memory_summary.py --cpu 0 "retest-$n.jsonl" --output "retest-$n.md" --engines baseline maglev
done
```

Speed groups ran on CPUs 1–4. Memory and stress ran on CPU 0, with separate copies of the binaries for memory sampling. The host shared a four-CPU quota and storage. Some compilation and native tests overlapped. Small differences and cold-start timings are sensitive to scheduling. RSS counts shared pages in full per process and PSS apportions them. Neither captures every transient peak or predicts Android memory use. Each memory table has an adjacent JSONL of the same name.

## Repeat memory measurements

[Two downloads](retest-2.md) · [Four downloads](retest-4.md) · [Ten-round follow-up](dense.md)

Both the first and the guarded build verified all 252 output files in their respective three-round memory trials. With four simultaneous transfers the guarded build used 22.0 versus 22.8 MiB median sampled peak PSS for sequential and 29.1 versus 29.6 MiB for limited. It used 22.8 versus 21.7 MiB without a validator. Four disconnects went from 37.5 to 45.7 MiB. In the denser follow-up that gap narrowed to 37.2 versus 38.0 MiB. There is no consistent overall resident-memory reduction in this pass. Tiny files often finished before three scans observed all four processes, so their memory result is unknown. All 160 outputs in the follow-up verified. Keep the follow-up separate because timing and observation cadence differ.

```sh
MAGLEV_BENCH_ENGINES=/tmp/memory-builds taskset -c 0 ./memory-suite.sh --engines baseline maglev \
    --cases small disconnect --rounds 10 --downloads 4 --interval .005 --output dense.jsonl
python3 memory_summary.py --cpu 0 dense.jsonl --rounds 10 --engines baseline maglev --output dense.md
```
