# Independent recomputation of the archived v7 measurements

These tables use only archived observations. No new runs enter this analysis. The original files are under [the pinned source](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7). Reproduce in this folder with `python3 -m unittest -v` and `python3 evidence.py`. The scripts use the Python standard library. The original reports and PR description were excluded. The turnover collection file contains an embedded reporting function. Its code was visible during collector inspection and was never invoked or imported.

**Assessment — Request changes.** The archive contains repeated requests at the same offset before the 429 delay expired in both revisions. This is an inherited defect. The new code improves some setup-sensitive transfers but the main suite does not establish a general improvement. The intended recovery workload slowed. No inference about Android, TLS, shared-runtime memory or public swarms follows.

## Evidence and method

All 1,322 single-download timing rows and 112 four-process memory rows report success, zero exits and no timeout. The runner checks complete payload equality. Original files are unavailable for a second byte comparison. There are no failed timing cells. Checks cover all 165 entries selected in [hashes.csv](hashes.csv), including the frozen checkout script manifest and the archived JSONL. The matrix and field files equal the byte concatenations of their four shards. Only the merged rows count. Every case has complete mode-by-round cells and balanced positions. Archived hashes detect substitutions since manifest creation. Only the unseen rows contain per-observation build, worker CPU, quota and seed. The remaining cohorts depend on run-level records.

The [frozen build script](https://github.com/Kaos599/Maglev/blob/7db0be58da928f434a2a140d7a158d357f256fec/experiments/engines/setup-maglev.sh) sets opt-level 3, 16 codegen units and LTO=false. At these settings [Cargo](https://doc.rust-lang.org/cargo/reference/profiles.html#lto) allows local thin LTO. The literal string off has different semantics. The [crate release profile](https://github.com/Kaos599/Maglev/blob/7db0be58da928f434a2a140d7a158d357f256fec/native/maglev-core/Cargo.toml) specifies size optimization, full LTO and one codegen unit. Rust Skills 1.7.0 rules perf-release-profile and perf-profile-first support keeping the profiles separate and testing a change against the measured bottleneck.

The [frozen hashes](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/binaries.sha256) match all five timing campaign manifests. The [rival hashes](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/suite/binaries.sha256) and [Mister companion](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/suite/mister-app.sha256) are separate. The [integration smoke data](integration.csv) points to 573d1d65533248f939db85c7a4ed642771e5f767, a different binary and revision from the requested c1f8f83c. All four HTTP and three private torrent outputs passed. Both integrity files encode four pure-A completions and six expected rejections. The two integrity files have identical hashes and contain no build identifier. Sixteen size-boundary checks passed. Two 502 checks observed 30.002454 and 48.003289 seconds before the retry. The busy case records no decision times to establish 503 compliance.

**Notation.** maglev = v7 Auto, baseline = v6 Auto, default = v7 manual eight, old8 = v6 manual eight. The [medians](medians.csv) are separate medians by case, mode and campaign. The [pairs](pairs.csv) subtract the reference from the candidate within the same iteration, then take the median. Negative wall deltas favor the candidate. Δ% compares separate medians relative to the reference. Paired % is the median of individual percentage changes. All rankings use the recorded 0.1 ms precision before display rounding. The [raw-derived data](observations.csv), [every paired or marginal slowdown](regressions.csv), [all omitted-round comparisons](omit.csv) and [scores](scores.csv) retain the differences obscured by summaries. Omission index −1 includes every round.

## Cold-process comparison

A clear lead uses separate median wall times over 5% and 4 ms lower, plus a strict majority of paired rounds faster, separately against each of aria, mister and fluxdown. The control stays outside that ranking. An alternative applying both margins to the paired medians yields the same six clear leads. Three involve private torrents, whose HTTP scheduling code did not change. The fourth HTTP median lead, shared, misses the clear threshold.

| Round removed | Fastest | Tied | Within 5% | Clear | Paired clear |
|---|---|---|---|---|---|
| none | 7 | 0 | 12 | 6 | 6 |
| 0 | 8 | 0 | 11 | 6 | 6 |
| 1 | 7 | 0 | 12 | 6 | 6 |
| 2 | 8 | 0 | 12 | 6 | 6 |
| 3 | 8 | 0 | 11 | 6 | 6 |
| 4 | 7 | 0 | 10 | 6 | 6 |

| Case | v6 ms | v7 ms | aria ms | mister ms | fluxdown ms | Clear |
|---|---|---|---|---|---|---|
| bt-large | 149.7 | 155.2 | 6029.0 | 2050.7 | 5371.9 | yes |
| bt-medium | 3499.9 | 3530.3 | 9033.7 | 5045.3 | 5331.4 | yes |
| bt-small | 68.2 | 71.2 | 6031.7 | 2029.6 | 5362.4 | yes |
| busy | 1032.9 | 1029.7 | 4518.9 | 1653.3 | 1821.4 | yes |
| delayed-limit | 5676.3 | 5661.4 | 4379.6 | 6157.7 | 6432.7 |  |
| disconnect | 780.1 | 787.2 | 398.4 | 1114.0 | 2213.5 |  |
| distance | 1724.4 | 1727.4 | 754.0 | 1632.8 | 1758.4 |  |
| edge-redirect | 1706.6 | 1677.5 | 642.0 | 1134.1 | 1745.3 |  |
| elastic | 10037.6 | 9347.7 | 16525.3 | 12131.3 | 24622.8 | yes |
| lan | 240.4 | 158.6 | 375.3 | 612.7 | 208.6 | yes |
| large-fast | 502.0 | 267.5 | 604.0 | 614.4 | 249.3 |  |
| limited | 2745.6 | 2734.7 | 2689.8 | 3165.0 | 4076.7 |  |
| mobile-rtt | 8689.4 | 8701.9 | 8336.0 | 8656.1 | 8592.4 |  |
| mobile-tail | 1806.5 | 1800.4 | 809.6 | 1630.4 | 2984.6 |  |
| no-validator | 2421.5 | 2418.1 | 329.0 | 653.2 | 680.9 |  |
| opens-up | 4521.4 | 4278.1 | 5717.8 | 3131.1 | 6096.5 |  |
| per-flow | 1297.0 | 1294.9 | 790.8 | 2113.7 | 3083.7 |  |
| recover-limit | 7577.3 | 7780.0 | 6524.2 | 4657.8 | 8063.4 |  |
| redirect | 879.4 | 865.1 | 396.0 | 1114.3 | 1419.7 |  |
| sequential | 2422.3 | 2424.8 | 2423.0 | 2619.1 | 2453.9 |  |
| shared | 2698.9 | 2689.7 | 2698.3 | 3136.6 | 2747.6 |  |
| short | 2023.3 | 2024.2 | 525.6 | 614.2 | 561.4 |  |
| single | 3044.3 | 3048.1 | 3016.7 | 3633.5 | 3055.4 |  |
| slow-lane | 1308.7 | 1299.7 | 710.7 | 1132.3 | 2264.5 |  |
| small | 15.7 | 13.3 | 12.9 | 615.3 | 59.7 |  |
| staggered | 4458.4 | 4462.8 | 3871.1 | 4130.3 | 4008.8 |  |

The five-round total for v7 Auto exceeds the control by 755.6 ms. The medians for large-fast improve by 234.5 ms but the median paired change is −76.6 ms and one v7 round takes 649.4 ms. The elastic comparison improves by 689.9 ms between medians and only 20.9 ms within paired rounds. Omitting a round can reverse that paired sign. The 2.4 ms improvement on small has only two faster pairs. LAN v6 spans 111.2–287.0 ms. Treat cold launch and machine load as competing explanations.

## Server delays

The [decision audit](refusals.csv) compares each advertised wait against the next request beginning at exactly the refused offset on the same origin. [Early repeats](early.csv) exclude concurrent traffic for other offsets. The comparison starts the wait at the server decision, before the client receives the response. This makes the delta-seconds test conservative. HTTP-date waits use the actual emitted duration. Counts in this table include each repeated refusal again as an independent response. [RFC 6585 §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) and [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) define the server signal. This review uses the requested server-delay guarantee, without claiming a mandatory host-wide embargo for each 429.

| Campaign | Mode | 429s | With wait | Start repeated | Early | Early date | Worst early ms |
|---|---|---|---|---|---|---|---|
| unseen | baseline | 143 | 131 | 143 | 14 | 0 | 998.84 |
| unseen | maglev | 138 | 126 | 138 | 11 | 0 | 959.06 |
| unseen | old8 | 326 | 298 | 326 | 67 | 6 | 1079.75 |
| unseen | default | 325 | 297 | 325 | 64 | 4 | 797.45 |
| unseen-memory | baseline | 103 | 103 | 103 | 0 | 0 | 0 |
| unseen-memory | maglev | 98 | 98 | 98 | 0 | 0 | 0 |
| unseen-memory | old8 | 225 | 225 | 225 | 47 | 0 | 564.26 |
| unseen-memory | default | 224 | 224 | 224 | 47 | 0 | 561.4 |

For v7 Auto, [empty-queue](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/unseen/speed-1.jsonl) iteration 0 refused offset 0 at 0.000399 s for 1 s and served it again at 0.477385 s. All four iterations repeat early. On fixed-three iteration 2 offset 5,234,688 was refused at 2.251422 s and retried at 2.292364 s. The scheduler enqueues the rejected index without an individual deadline. It limits new capacity trials but refills an existing slot as soon as the slot frees. Preserve the explicit deadline on retry work regardless of admission path. Revalidate timing after the change. The unscored HTTP-date trial also has different requested durations in nominally matched rounds.

## CPU, server load and wall totals

Sums are descriptive for the observed mix and can be dominated by slow runs. CPU uses wait4, while peak RSS in medians.csv is a process high-water reading. HTTP requests include probes, redirects and refused bodies. Excess is server bytes sent minus verified payload, including probes and bytes the client may never read. Peak is maximum simultaneous admitted HTTP GET bodies over 1 KiB. Peer connections on torrents are cumulative. The archive lacks exact retries outside the decision traces. A repeated start is a proxy, since an interrupted range can reconnect at a later offset.

| Campaign | Mode | Rows | Wall s | CPU s | Req | Refused | Excess B | Peak |
|---|---|---|---|---|---|---|---|---|
| suite | maglev | 130 | 359.308 | 15.9106 | 1990 | 135 | 922317 | 16 |
| suite | aria | 130 | 437.6347 | 15.4395 | 1835 | 492 | 551481344 | 23 |
| suite | mister | 130 | 377.2411 | 25.4516 | 2197 | 934 | 214629504 | 9 |
| suite | fluxdown | 130 | 521.1675 | 20.4647 | 725 | 96 | 215533459 | 5 |
| suite | baseline | 130 | 358.5524 | 17.3611 | 1990 | 135 | 918362 | 16 |
| pilot | baseline | 36 | 144.3423 | 6.5305 | 786 | 66 | 233213 | 16 |
| pilot | maglev | 36 | 136.0133 | 5.8889 | 796 | 68 | 235501 | 16 |
| pilot | old8 | 36 | 151.769 | 6.3948 | 474 | 94 | 239177 | 8 |
| pilot | default | 36 | 159.5758 | 7.2268 | 474 | 94 | 235924 | 8 |
| regressions | baseline | 48 | 99.1528 | 5.1682 | 668 | 28 | 44 | 12 |
| regressions | maglev | 48 | 96.49 | 4.9703 | 668 | 28 | 44 | 12 |
| regressions | old8 | 48 | 87.3091 | 4.7214 | 480 | 76 | 133751 | 8 |
| regressions | default | 48 | 87.3886 | 4.5167 | 480 | 76 | 167067 | 8 |
| unseen | baseline | 52 | 217.018 | 9.388 | 1067 | 143 | 52 | 8 |
| unseen | maglev | 52 | 214.275 | 9.4681 | 1062 | 138 | 52 | 8 |
| unseen | old8 | 52 | 220.1057 | 9.6879 | 842 | 326 | 52 | 8 |
| unseen | default | 52 | 219.6488 | 9.1426 | 841 | 325 | 52 | 8 |
| turnover | baseline | 64 | 99.6258 | 5.8947 | 1064 | 0 | 64 | 16 |
| turnover | maglev | 64 | 98.4531 | 6.5066 | 1064 | 0 | 64 | 16 |
| regressions-memory | baseline | 16 | 26.4262 | — | 806 | 0 | 1549282 | 12 |
| regressions-memory | maglev | 16 | 26.4096 | — | 810 | 0 | 9611940 | 12 |
| regressions-memory | old8 | 16 | 27.4354 | — | 513 | 0 | 5648444 | 8 |
| regressions-memory | default | 16 | 25.7379 | — | 513 | 0 | 3747833 | 8 |
| unseen-memory | baseline | 12 | 58.0168 | — | 919 | 103 | 48 | 12 |
| unseen-memory | maglev | 12 | 47.5477 | — | 914 | 98 | 48 | 12 |
| unseen-memory | old8 | 12 | 42.4633 | — | 657 | 225 | 48 | 8 |
| unseen-memory | default | 12 | 41.371 | — | 657 | 224 | 32816 | 8 |

The five-round comparison saves 1.4505 CPU s against v6, but the delay sweep costs 0.6119 CPU s more. Counts of requests and refusals are identical between Auto builds in the main and regression timing suites. Concurrent regression batches sent about 9.61 MB excess on v7 Auto versus 1.55 MB on v6. In fast-disk iteration 2 alone v7 Auto had 6,644,694 excess bytes and reached 179,041 KiB sampled PSS.

## Timing effects and sensitivity

Each table gives the separate medians in milliseconds, their relative change, paired median change and paired percentage, faster pairs, extremes of the paired median after omitting each round, and paired CPU and RSS changes. The [full comparison CSV](pairs.csv) includes all three rivals, manual eight in both revisions, goodput, network counters and sampled memory. [Observed counts by campaign](totals.csv) keep memory repetitions separate.

### suite · maglev against baseline

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| bt-large | 155.2 | 149.7 | +3.67 | -7.60 | -5.16 | 3/5 | -10.95 … +18.60 | -2.40 | +164 |
| bt-medium | 3530.3 | 3499.9 | +0.87 | +25.00 | +0.71 | 1/5 | +19.55 … +48.45 | +20.80 | +184 |
| bt-small | 71.2 | 68.2 | +4.40 | -0.90 | -1.32 | 3/5 | -11.05 … +3.50 | +3.20 | +872 |
| busy | 1029.7 | 1032.9 | -0.31 | -5.50 | -0.53 | 4/5 | -7.85 … -5.30 | -9.00 | +352 |
| delayed-limit | 5661.4 | 5676.3 | -0.26 | -8.10 | -0.14 | 5/5 | -17.45 … -7.90 | -23.70 | +552 |
| disconnect | 787.2 | 780.1 | +0.91 | +8.00 | +1.03 | 2/5 | +2.65 … +12.80 | -8.00 | +64 |
| distance | 1727.4 | 1724.4 | +0.17 | +2.10 | +0.12 | 2/5 | -3.15 … +3.20 | -9.80 | -244 |
| edge-redirect | 1677.5 | 1706.6 | -1.71 | -33.20 | -1.95 | 4/5 | -268.80 … -26.40 | -22.00 | +1240 |
| elastic | 9347.7 | 10037.6 | -6.87 | -20.90 | -0.22 | 3/5 | -366.35 … +50.35 | -9.50 | +244 |
| lan | 158.6 | 240.4 | -34.03 | -95.10 | -33.14 | 3/5 | -103.10 … -24.15 | -73.50 | -988 |
| large-fast | 267.5 | 502.0 | -46.71 | -76.60 | -22.26 | 4/5 | -168.50 … -60.50 | -87.10 | +588 |
| limited | 2734.7 | 2745.6 | -0.40 | -25.00 | -0.91 | 4/5 | -29.65 … -12.75 | -9.80 | +100 |
| mobile-rtt | 8701.9 | 8689.4 | +0.14 | +12.50 | +0.14 | 2/5 | +5.65 … +20.95 | +38.10 | -64 |
| mobile-tail | 1800.4 | 1806.5 | -0.34 | -2.30 | -0.13 | 4/5 | -16.05 … -1.85 | -34.20 | -312 |
| no-validator | 2418.1 | 2421.5 | -0.14 | -2.80 | -0.12 | 5/5 | -3.10 … -2.55 | -15.30 | -96 |
| opens-up | 4278.1 | 4521.4 | -5.38 | -243.00 | -5.42 | 4/5 | -244.05 … -124.20 | -15.70 | -36 |
| per-flow | 1294.9 | 1297.0 | -0.16 | -2.10 | -0.16 | 3/5 | -11.75 … +4.30 | -43.60 | -100 |
| recover-limit | 7780.0 | 7577.3 | +2.68 | +179.80 | +2.36 | 2/5 | +74.20 … +191.25 | -36.70 | +256 |
| redirect | 865.1 | 879.4 | -1.63 | -14.40 | -1.64 | 3/5 | -18.95 … -7.00 | -21.60 | -332 |
| sequential | 2424.8 | 2422.3 | +0.10 | +1.30 | +0.05 | 2/5 | +0.60 … +4.50 | +23.30 | -4 |
| shared | 2689.7 | 2698.9 | -0.34 | -9.20 | -0.34 | 3/5 | -16.35 … -3.80 | +12.30 | -640 |
| short | 2024.2 | 2023.3 | +0.04 | +0.90 | +0.04 | 2/5 | -0.85 … +1.05 | +4.00 | +64 |
| single | 3048.1 | 3044.3 | +0.12 | +3.80 | +0.12 | 2/5 | +0.55 … +18.85 | -3.80 | +52 |
| slow-lane | 1299.7 | 1308.7 | -0.69 | -10.40 | -0.79 | 5/5 | -13.70 … -8.25 | -53.80 | -656 |
| small | 13.3 | 15.7 | -15.29 | +0.10 | +0.76 | 2/5 | -2.20 … +0.35 | +0.30 | +36 |
| staggered | 4462.8 | 4458.4 | +0.10 | +23.30 | +0.52 | 1/5 | +13.85 … +26.50 | -8.20 | -156 |

### suite · maglev against aria

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| bt-large | 155.2 | 6029.0 | -97.43 | -5588.60 | -97.23 | 5/5 | -5733.15 … -5240.25 | -114.50 | -15984 |
| bt-medium | 3530.3 | 9033.7 | -60.92 | -5509.50 | -60.95 | 5/5 | -5526.70 … -5032.60 | +34.20 | -400 |
| bt-small | 71.2 | 6031.7 | -98.82 | -5957.80 | -98.82 | 5/5 | -5959.85 … -5957.75 | -27.20 | -1620 |
| busy | 1029.7 | 4518.9 | -77.21 | -3482.40 | -77.09 | 5/5 | -3485.80 … -3470.95 | -34.10 | +3340 |
| delayed-limit | 5661.4 | 4379.6 | +29.27 | +1278.70 | +29.20 | 1/5 | +1171.85 … +1278.95 | +69.90 | +1436 |
| disconnect | 787.2 | 398.4 | +97.59 | +388.80 | +97.59 | 0/5 | +386.05 … +392.45 | -23.60 | -7628 |
| distance | 1727.4 | 754.0 | +129.10 | +972.50 | +128.98 | 0/5 | +970.75 … +981.35 | -9.30 | -10688 |
| edge-redirect | 1677.5 | 642.0 | +161.29 | +1033.70 | +161.01 | 0/5 | +1028.85 … +1036.70 | -13.40 | -8256 |
| elastic | 9347.7 | 16525.3 | -43.43 | -6141.00 | -37.46 | 5/5 | -6670.25 … -5869.95 | +84.40 | +1764 |
| lan | 158.6 | 375.3 | -57.74 | -216.70 | -57.74 | 4/5 | -280.30 … -166.60 | -140.80 | -18532 |
| large-fast | 267.5 | 604.0 | -55.71 | -262.40 | -49.52 | 4/5 | -278.75 … -250.10 | -147.40 | -34880 |
| limited | 2734.7 | 2689.8 | +1.67 | +47.30 | +1.76 | 1/5 | +36.50 … +153.75 | +15.40 | +1440 |
| mobile-rtt | 8701.9 | 8336.0 | +4.39 | +353.50 | +4.24 | 0/5 | +346.45 … +373.55 | +154.90 | +972 |
| mobile-tail | 1800.4 | 809.6 | +122.38 | +988.80 | +122.13 | 0/5 | +987.65 … +988.95 | -0.70 | -8920 |
| no-validator | 2418.1 | 329.0 | +634.98 | +2089.10 | +634.98 | 0/5 | +2087.45 … +2090.55 | -0.20 | -5976 |
| opens-up | 4278.1 | 5717.8 | -25.18 | -1438.00 | -25.15 | 4/5 | -1530.25 … -870.75 | -11.40 | +1736 |
| per-flow | 1294.9 | 790.8 | +63.75 | +502.90 | +63.75 | 0/5 | +498.35 … +503.50 | -39.70 | -8436 |
| recover-limit | 7780.0 | 6524.2 | +19.25 | +1016.60 | +15.40 | 0/5 | +1010.50 … +1131.35 | +89.50 | +1284 |
| redirect | 865.1 | 396.0 | +118.46 | +469.70 | +118.49 | 0/5 | +469.35 … +473.95 | -20.40 | -10240 |
| sequential | 2424.8 | 2423.0 | +0.07 | +7.00 | +0.29 | 2/5 | +2.10 … +8.20 | -6.80 | +748 |
| shared | 2689.7 | 2698.3 | -0.32 | -9.00 | -0.33 | 5/5 | -11.85 … -6.60 | -10.20 | -4232 |
| short | 2024.2 | 525.6 | +285.12 | +1499.80 | +286.00 | 0/5 | +1496.95 … +1504.00 | +29.20 | -1632 |
| single | 3048.1 | 3016.7 | +1.04 | +34.50 | +1.14 | 0/5 | +26.00 … +41.60 | +34.40 | +1992 |
| slow-lane | 1299.7 | 710.7 | +82.88 | +585.30 | +82.37 | 0/5 | +583.95 … +588.30 | -24.50 | -9012 |
| small | 13.3 | 12.9 | +3.10 | +0.40 | +3.10 | 1/5 | +0.35 … +2.45 | +0.50 | +1920 |
| staggered | 4462.8 | 3871.1 | +15.29 | +589.70 | +15.23 | 0/5 | +581.00 … +608.65 | +40.90 | +1388 |

### suite · maglev against mister

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| bt-large | 155.2 | 2050.7 | -92.43 | -1886.00 | -92.40 | 5/5 | -1896.75 … -1880.30 | -190.10 | -28696 |
| bt-medium | 3530.3 | 5045.3 | -30.03 | -1514.40 | -29.98 | 5/5 | -1539.80 … -1512.20 | -79.50 | -32908 |
| bt-small | 71.2 | 2029.6 | -96.49 | -1956.60 | -96.49 | 5/5 | -1958.30 … -1955.90 | -109.10 | -32008 |
| busy | 1029.7 | 1653.3 | -37.72 | -623.60 | -37.72 | 5/5 | -625.40 … -614.10 | -114.40 | -31560 |
| delayed-limit | 5661.4 | 6157.7 | -8.06 | -500.10 | -8.12 | 5/5 | -752.75 … -492.15 | -61.60 | -31796 |
| disconnect | 787.2 | 1114.0 | -29.34 | -334.30 | -29.79 | 5/5 | -334.40 … -330.70 | -74.20 | -28888 |
| distance | 1727.4 | 1632.8 | +5.79 | +96.10 | +5.89 | 0/5 | +94.20 … +102.40 | -110.70 | -29656 |
| edge-redirect | 1677.5 | 1134.1 | +47.91 | +544.00 | +47.99 | 0/5 | +542.80 … +545.30 | -74.30 | -28392 |
| elastic | 9347.7 | 12131.3 | -22.95 | -2311.90 | -19.91 | 5/5 | -2548.45 … -1929.00 | +9.10 | -28160 |
| lan | 158.6 | 612.7 | -74.11 | -454.10 | -74.11 | 5/5 | -458.80 … -446.45 | -209.30 | -16208 |
| large-fast | 267.5 | 614.4 | -56.46 | -367.80 | -57.89 | 4/5 | -380.25 … -306.30 | -75.80 | -2264 |
| limited | 2734.7 | 3165.0 | -13.60 | -428.10 | -13.66 | 3/5 | -676.00 … -112.75 | -95.40 | -31520 |
| mobile-rtt | 8701.9 | 8656.1 | +0.53 | +67.70 | +0.78 | 2/5 | -6.70 … +74.60 | +62.70 | -31880 |
| mobile-tail | 1800.4 | 1630.4 | +10.43 | +179.70 | +11.11 | 0/5 | +174.90 … +183.25 | -53.20 | -29452 |
| no-validator | 2418.1 | 653.2 | +270.19 | +1766.20 | +270.35 | 0/5 | +1765.55 … +1785.65 | -58.20 | -33988 |
| opens-up | 4278.1 | 3131.1 | +36.63 | +1147.00 | +36.63 | 0/5 | +1138.80 … +1259.45 | -73.40 | -30680 |
| per-flow | 1294.9 | 2113.7 | -38.74 | -818.80 | -38.74 | 5/5 | -824.50 … -816.90 | -108.90 | -27952 |
| recover-limit | 7780.0 | 4657.8 | +67.03 | +3106.70 | +66.48 | 0/5 | +3000.70 … +3381.40 | -5.70 | -32356 |
| redirect | 865.1 | 1114.3 | -22.36 | -249.60 | -22.45 | 5/5 | -257.45 … -248.90 | -68.60 | -29244 |
| sequential | 2424.8 | 2619.1 | -7.42 | -193.40 | -7.39 | 5/5 | -215.35 … -190.80 | -77.50 | -34032 |
| shared | 2689.7 | 3136.6 | -14.25 | -447.20 | -14.26 | 5/5 | -458.15 … -446.50 | -96.00 | -30264 |
| short | 2024.2 | 614.2 | +229.57 | +1411.60 | +229.83 | 0/5 | +1406.55 … +1413.65 | -46.30 | -34032 |
| single | 3048.1 | 3633.5 | -16.11 | -567.00 | -15.61 | 4/5 | -583.50 … -565.20 | -58.30 | -32564 |
| slow-lane | 1299.7 | 1132.3 | +14.78 | +170.20 | +15.02 | 0/5 | +168.10 … +176.30 | -84.90 | -29372 |
| small | 13.3 | 615.3 | -97.84 | -600.90 | -97.83 | 5/5 | -601.45 … -600.55 | -93.10 | -34352 |
| staggered | 4462.8 | 4130.3 | +8.05 | +329.00 | +7.96 | 0/5 | +319.35 … +353.00 | -55.90 | -30856 |

### suite · maglev against fluxdown

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| bt-large | 155.2 | 5371.9 | -97.11 | -5204.70 | -97.10 | 5/5 | -5218.50 … -5165.95 | -277.20 | -105096 |
| bt-medium | 3530.3 | 5331.4 | -33.78 | -1801.10 | -33.78 | 5/5 | -1820.25 … -1787.80 | -94.00 | -25264 |
| bt-small | 71.2 | 5362.4 | -98.67 | -5291.60 | -98.69 | 5/5 | -5315.30 … -5290.00 | -315.90 | -66428 |
| busy | 1029.7 | 1821.4 | -43.47 | -791.30 | -43.51 | 5/5 | -794.45 … -790.00 | -45.50 | -41788 |
| delayed-limit | 5661.4 | 6432.7 | -11.99 | -775.10 | -12.05 | 3/5 | -976.80 … +35.70 | +42.20 | -42028 |
| disconnect | 787.2 | 2213.5 | -64.44 | -1430.90 | -64.51 | 5/5 | -1432.90 … -1425.60 | -52.00 | -39152 |
| distance | 1727.4 | 1758.4 | -1.76 | -30.60 | -1.74 | 4/5 | -32.95 … -29.80 | -17.60 | -39680 |
| edge-redirect | 1677.5 | 1745.3 | -3.88 | -69.60 | -3.99 | 5/5 | -70.40 … -67.00 | -33.20 | -39156 |
| elastic | 9347.7 | 24622.8 | -62.04 | -13976.00 | -56.76 | 5/5 | -14030.95 … -12875.05 | -5.30 | -38120 |
| lan | 158.6 | 208.6 | -23.97 | -66.50 | -29.03 | 4/5 | -90.70 … -58.25 | -84.60 | -34744 |
| large-fast | 267.5 | 249.3 | +7.30 | +17.00 | +6.83 | 2/5 | -2.05 … +17.60 | -39.90 | -22240 |
| limited | 2734.7 | 4076.7 | -32.92 | -1342.00 | -32.92 | 5/5 | -1355.40 … -1047.55 | -11.70 | -41848 |
| mobile-rtt | 8701.9 | 8592.4 | +1.27 | +103.10 | +1.20 | 0/5 | +99.55 … +119.75 | +138.60 | -43496 |
| mobile-tail | 1800.4 | 2984.6 | -39.68 | -1184.70 | -39.72 | 5/5 | -1185.45 … -1166.75 | -28.40 | -41236 |
| no-validator | 2418.1 | 680.9 | +255.13 | +1735.40 | +254.87 | 0/5 | +1728.65 … +1743.25 | -24.60 | -44300 |
| opens-up | 4278.1 | 6096.5 | -29.83 | -1816.80 | -29.84 | 5/5 | -1818.05 … -1816.75 | -1.30 | -40852 |
| per-flow | 1294.9 | 3083.7 | -58.01 | -1796.40 | -58.30 | 5/5 | -1801.85 … -1792.15 | -32.20 | -39996 |
| recover-limit | 7780.0 | 8063.4 | -3.51 | -302.80 | -3.75 | 4/5 | -420.15 … -284.25 | +48.70 | -42560 |
| redirect | 865.1 | 1419.7 | -39.06 | -556.10 | -39.20 | 5/5 | -559.95 … -554.85 | -28.90 | -39624 |
| sequential | 2424.8 | 2453.9 | -1.19 | -31.70 | -1.29 | 5/5 | -31.90 … -31.40 | -16.10 | -39936 |
| shared | 2689.7 | 2747.6 | -2.11 | -60.80 | -2.21 | 5/5 | -61.75 … -58.25 | -14.10 | -40752 |
| short | 2024.2 | 561.4 | +260.56 | +1459.70 | +259.92 | 0/5 | +1459.45 … +1464.90 | +4.90 | -42392 |
| single | 3048.1 | 3055.4 | -0.24 | -5.80 | -0.19 | 3/5 | -13.50 … +3.45 | +2.40 | -42244 |
| slow-lane | 1299.7 | 2264.5 | -42.61 | -968.60 | -42.69 | 5/5 | -969.10 … -939.15 | -71.60 | -43876 |
| small | 13.3 | 59.7 | -77.72 | -45.70 | -77.28 | 5/5 | -46.05 … -43.70 | -37.80 | -44228 |
| staggered | 4462.8 | 4008.8 | +11.33 | +453.30 | +11.33 | 0/5 | +452.50 … +473.20 | +18.10 | -42708 |

### pilot · maglev against baseline

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| delayed-limit | 5712.0 | 5736.75 | -0.43 | -20.05 | -0.32 | 2/4 | -137.90 … +97.80 | -35.20 | -228 |
| disconnect | 781.7 | 800.35 | -2.33 | -19.65 | -2.42 | 3/4 | -35.20 … -4.10 | -22.45 | -818 |
| distance | 1740.3 | 1725.25 | +0.87 | +10.45 | +0.60 | 1/4 | +8.70 … +12.20 | -2.50 | +514 |
| edge-redirect | 1679.4 | 2182.55 | -23.05 | -501.30 | -22.97 | 4/4 | -511.00 … -491.60 | -57.10 | +1338 |
| elastic | 9930.5 | 10348.55 | -4.04 | -1027.15 | -9.22 | 3/4 | -1934.00 … -120.30 | -17.45 | +46 |
| per-flow | 1290.75 | 1292.65 | -0.15 | -6.30 | -0.49 | 3/4 | -7.70 … -4.90 | +5.65 | +114 |
| recover-limit | 7808.7 | 7793.8 | +0.19 | +108.00 | +1.43 | 2/4 | -3.70 … +219.70 | -1.25 | -100 |
| shared | 2692.45 | 2698.0 | -0.21 | -4.05 | -0.15 | 3/4 | -4.40 … -3.70 | -0.40 | -30 |
| slow-lane | 1380.5 | 1301.15 | +6.10 | +22.15 | +1.71 | 2/4 | -7.40 … +51.70 | +18.30 | -724 |

### pilot · default against old8

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| delayed-limit | 4975.05 | 5010.9 | -0.72 | +6.05 | +0.12 | 2/4 | -2.90 … +15.00 | +17.35 | +530 |
| disconnect | 536.3 | 536.3 | +0.00 | +0.00 | -0.00 | 2/4 | -2.30 … +2.30 | -24.25 | -496 |
| distance | 1066.45 | 1067.2 | -0.07 | -3.30 | -0.31 | 3/4 | -5.20 … -1.40 | -14.95 | -56 |
| edge-redirect | 1022.55 | 1032.25 | -0.94 | -9.45 | -0.91 | 3/4 | -18.00 … -0.90 | -23.35 | -278 |
| elastic | 17275.55 | 16275.95 | +6.14 | +1252.55 | +7.89 | 0/4 | +1006.90 … +1498.20 | +72.35 | -8 |
| per-flow | 1541.05 | 1544.4 | -0.22 | -3.35 | -0.22 | 2/4 | -8.80 … +2.10 | +22.60 | +50 |
| recover-limit | 7902.8 | 8036.0 | -1.66 | -133.20 | -1.65 | 2/4 | -273.90 … +7.50 | -31.55 | -308 |
| shared | 2692.45 | 2692.9 | -0.02 | +0.95 | +0.04 | 2/4 | -2.50 … +4.40 | +26.45 | -408 |
| slow-lane | 1766.2 | 1771.05 | -0.27 | -5.50 | +0.29 | 2/4 | -198.20 … +187.20 | -3.70 | -670 |

### pilot · maglev against default

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| delayed-limit | 5712.0 | 4975.05 | +14.81 | +769.00 | +15.57 | 1/4 | +724.60 … +813.40 | -59.95 | -1028 |
| disconnect | 781.7 | 536.3 | +45.76 | +244.75 | +45.73 | 0/4 | +237.60 … +251.90 | +9.45 | -628 |
| distance | 1740.3 | 1066.45 | +63.19 | +678.05 | +63.56 | 0/4 | +670.50 … +685.60 | +15.15 | -344 |
| edge-redirect | 1679.4 | 1022.55 | +64.24 | +657.35 | +64.29 | 0/4 | +649.70 … +665.00 | +20.30 | +638 |
| elastic | 9930.5 | 17275.55 | -42.52 | -7703.25 | -44.70 | 4/4 | -8684.50 … -6722.00 | -207.10 | +3332 |
| per-flow | 1290.75 | 1541.05 | -16.24 | -249.60 | -16.15 | 4/4 | -250.80 … -248.40 | +0.45 | +1000 |
| recover-limit | 7808.7 | 7902.8 | -1.19 | -8.00 | -0.10 | 3/4 | -12.30 … -3.70 | -23.55 | -1226 |
| shared | 2692.45 | 2692.45 | +0.00 | -0.25 | -0.01 | 2/4 | -2.10 … +1.60 | -3.75 | +952 |
| slow-lane | 1380.5 | 1766.2 | -21.84 | -308.35 | -17.55 | 4/4 | -322.60 … -294.10 | +26.40 | +108 |

### regressions · maglev against baseline

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| distant-hop | 1718.8 | 2204.85 | -22.04 | -490.20 | -22.23 | 3/4 | -490.50 … -489.90 | -10.65 | +1314 |
| fast-disk | 1491.6 | 1476.55 | +1.02 | +29.05 | +1.96 | 1/4 | +9.90 … +48.20 | -45.15 | -1794 |
| flat-hop | 866.7 | 850.05 | +1.96 | +15.80 | +1.86 | 0/4 | +12.70 … +18.90 | +16.55 | -182 |
| metro | 1731.0 | 1729.0 | +0.12 | -14.40 | -0.83 | 2/4 | -37.90 … +9.10 | -3.75 | -380 |
| no-tag | 1410.1 | 1408.9 | +0.09 | +0.20 | +0.01 | 2/4 | -0.20 … +0.60 | +10.45 | -122 |
| permit | 2075.2 | 2059.05 | +0.78 | +10.60 | +0.52 | 1/4 | +8.90 … +12.30 | +19.00 | -570 |
| radio | 2985.95 | 2978.9 | +0.24 | +7.05 | +0.24 | 1/4 | +4.10 … +10.00 | -2.85 | +184 |
| reopening | 3180.2 | 3315.3 | -4.08 | -172.85 | -5.23 | 3/4 | -194.00 … -151.70 | +26.60 | +150 |
| short-quota | 1723.1 | 1721.65 | +0.08 | -0.10 | -0.01 | 2/4 | -0.20 … +0.00 | +3.45 | -278 |
| variable | 3917.1 | 3917.2 | -0.00 | +31.50 | +0.82 | 1/4 | +5.90 … +57.10 | -0.85 | -746 |
| weak-peer | 1816.65 | 1818.5 | -0.10 | -2.75 | -0.15 | 2/4 | -6.20 … +0.70 | -10.45 | -436 |
| wide | 1088.6 | 1346.2 | -19.14 | -258.05 | -19.16 | 4/4 | -259.80 … -256.30 | -79.80 | -1446 |

### regressions · default against old8

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| distant-hop | 909.55 | 910.1 | -0.06 | -1.80 | -0.20 | 3/4 | -2.20 … -1.40 | -9.75 | -100 |
| fast-disk | 1395.3 | 1376.2 | +1.39 | +16.75 | +1.22 | 1/4 | +5.40 … +28.10 | +20.05 | +572 |
| flat-hop | 1074.7 | 1064.75 | +0.93 | -2.15 | -0.20 | 3/4 | -2.30 … -2.00 | +12.20 | -108 |
| metro | 1620.75 | 1619.0 | +0.11 | +2.20 | +0.14 | 1/4 | +1.40 … +3.00 | -0.95 | -68 |
| no-tag | 1411.2 | 1411.55 | -0.02 | +2.20 | +0.16 | 1/4 | +1.90 … +2.50 | -2.50 | -164 |
| permit | 2011.2 | 2004.45 | +0.34 | +0.60 | +0.02 | 2/4 | -4.30 … +5.50 | -3.20 | -660 |
| radio | 2626.5 | 2615.1 | +0.44 | +12.80 | +0.49 | 1/4 | +6.90 … +18.70 | +2.00 | -490 |
| reopening | 3003.2 | 2999.85 | +0.11 | +9.35 | +0.31 | 2/4 | -8.70 … +27.40 | -5.75 | -350 |
| short-quota | 1723.1 | 1723.05 | +0.00 | +0.55 | +0.03 | 1/4 | +0.10 … +1.00 | +8.00 | -22 |
| variable | 3528.85 | 3527.0 | +0.05 | +1.85 | +0.06 | 2/4 | -26.20 … +29.90 | +9.65 | -50 |
| weak-peer | 1487.55 | 1491.55 | -0.27 | +3.10 | +0.21 | 1/4 | +2.70 … +3.50 | -3.90 | -56 |
| wide | 1030.65 | 1034.4 | -0.36 | -4.90 | -0.47 | 3/4 | -5.30 … -4.50 | -88.85 | -2604 |

### regressions · maglev against default

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| distant-hop | 1718.8 | 909.55 | +88.97 | +806.95 | +88.97 | 0/4 | +803.90 … +810.00 | +17.10 | -1516 |
| fast-disk | 1491.6 | 1395.3 | +6.90 | +86.95 | +6.21 | 0/4 | +82.50 … +91.40 | +9.70 | -1584 |
| flat-hop | 866.7 | 1074.7 | -19.35 | -203.70 | -18.96 | 4/4 | -204.30 … -203.10 | -3.60 | -162 |
| metro | 1731.0 | 1620.75 | +6.80 | +113.40 | +7.01 | 0/4 | +103.90 … +122.90 | +5.75 | -1022 |
| no-tag | 1410.1 | 1411.2 | -0.08 | -2.90 | -0.21 | 3/4 | -3.10 … -2.70 | +1.60 | +84 |
| permit | 2075.2 | 2011.2 | +3.18 | +61.65 | +3.07 | 0/4 | +38.00 … +85.30 | +4.40 | -1278 |
| radio | 2985.95 | 2626.5 | +13.69 | +357.80 | +13.62 | 0/4 | +357.20 … +358.40 | +3.70 | -554 |
| reopening | 3180.2 | 3003.2 | +5.89 | +193.20 | +6.43 | 0/4 | +145.70 … +240.70 | +21.50 | -354 |
| short-quota | 1723.1 | 1723.1 | +0.00 | -1.55 | -0.09 | 3/4 | -2.50 … -0.60 | -4.60 | -122 |
| variable | 3917.1 | 3528.85 | +11.00 | +397.30 | +11.32 | 0/4 | +388.80 … +405.80 | +16.15 | -1048 |
| weak-peer | 1816.65 | 1487.55 | +22.12 | +326.65 | +21.96 | 0/4 | +322.50 … +330.80 | +19.75 | -534 |
| wide | 1088.6 | 1030.65 | +5.62 | +56.20 | +5.44 | 0/4 | +56.10 … +56.30 | +12.20 | -178 |

### unseen · maglev against baseline

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| broken-hop | 1392.5 | 1260.55 | +10.47 | +136.05 | +10.81 | 1/4 | +123.90 … +148.20 | +19.65 | -432 |
| cycling | 6451.0 | 6553.4 | -1.56 | -140.65 | -2.14 | 3/4 | -207.20 … -74.10 | -16.85 | -138 |
| date-hint | 4418.25 | 4273.2 | +3.39 | +191.85 | +4.62 | 1/4 | +184.70 … +199.00 | +22.80 | -618 |
| early-small | 4566.65 | 4511.4 | +1.22 | +55.35 | +1.23 | 1/4 | +30.90 … +79.80 | +7.05 | -670 |
| early-wide | 4419.05 | 4388.2 | +0.70 | -98.80 | -2.17 | 3/4 | -127.50 … -70.10 | -6.90 | +280 |
| empty-queue | 773.85 | 771.05 | +0.36 | +14.60 | +1.96 | 0/4 | +5.00 … +24.20 | +0.75 | +1080 |
| fixed-one | 7240.2 | 7189.35 | +0.71 | +50.05 | +0.69 | 1/4 | +49.70 … +50.40 | -14.70 | -146 |
| fixed-three | 2788.85 | 2750.95 | +1.38 | +44.45 | +1.62 | 1/4 | +29.80 … +59.10 | -4.55 | +88 |
| flat-rate | 3894.85 | 3896.75 | -0.05 | -4.30 | -0.11 | 2/4 | -12.50 … +3.90 | +7.85 | -50 |
| late-small | 4546.0 | 4588.5 | -0.93 | -65.40 | -1.42 | 3/4 | -75.10 … -55.70 | -1.95 | +212 |
| late-wide | 4418.9 | 4493.65 | -1.66 | -269.90 | -6.00 | 3/4 | -398.00 … -141.80 | -25.50 | +264 |
| no-hint | 4528.45 | 4458.0 | +1.58 | +51.05 | +1.19 | 0/4 | +42.00 … +60.10 | -11.15 | +290 |
| slow-survivor | 4298.5 | 4320.9 | -0.52 | -36.40 | -0.83 | 3/4 | -60.40 … -12.40 | +5.70 | -94 |

### unseen · default against old8

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| broken-hop | 882.0 | 878.8 | +0.36 | +2.50 | +0.29 | 2/4 | -9.00 … +14.00 | +4.75 | -154 |
| cycling | 6979.05 | 6699.15 | +4.18 | +291.90 | +4.38 | 1/4 | +238.00 … +345.80 | +6.60 | +102 |
| date-hint | 4638.8 | 4628.95 | +0.21 | -32.35 | -0.68 | 2/4 | -72.60 … +7.90 | -2.70 | -8 |
| early-small | 4632.5 | 4639.75 | -0.16 | -9.85 | -0.21 | 3/4 | -12.50 … -7.20 | +23.75 | -370 |
| early-wide | 4630.95 | 4543.8 | +1.92 | +89.70 | +2.02 | 2/4 | -9.20 … +188.60 | -7.00 | +492 |
| empty-queue | 773.45 | 834.15 | -7.28 | -65.20 | -7.30 | 3/4 | -124.30 … -6.10 | -1.10 | -60 |
| fixed-one | 6778.45 | 6830.15 | -0.76 | -22.25 | -0.32 | 2/4 | -65.00 … +20.50 | -12.30 | -250 |
| fixed-three | 2603.45 | 2586.45 | +0.66 | +16.15 | +0.63 | 2/4 | -3.40 … +35.70 | -37.35 | -1204 |
| flat-rate | 3713.35 | 3725.25 | -0.32 | -13.35 | -0.36 | 2/4 | -27.20 … +0.50 | -24.05 | -502 |
| late-small | 4632.0 | 4636.7 | -0.10 | -127.30 | -2.75 | 3/4 | -253.00 … -1.60 | -46.00 | -246 |
| late-wide | 4632.65 | 4636.5 | -0.08 | +125.75 | +2.87 | 1/4 | +2.20 … +249.30 | +20.70 | -438 |
| no-hint | 4649.75 | 4507.9 | +3.15 | +144.75 | +3.29 | 1/4 | +33.70 … +255.80 | -14.10 | +740 |
| slow-survivor | 4979.95 | 4985.7 | -0.12 | -5.75 | -0.11 | 3/4 | -9.90 … -1.60 | -38.15 | +32 |

### unseen · maglev against default

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| broken-hop | 1392.5 | 882.0 | +57.88 | +511.95 | +58.21 | 0/4 | +459.00 … +564.90 | +42.00 | -1572 |
| cycling | 6451.0 | 6979.05 | -7.57 | -514.85 | -7.38 | 4/4 | -600.90 … -428.80 | +33.00 | -310 |
| date-hint | 4418.25 | 4638.8 | -4.75 | -92.50 | -2.01 | 3/4 | -153.30 … -31.70 | +7.95 | -844 |
| early-small | 4566.65 | 4632.5 | -1.42 | -63.15 | -1.36 | 4/4 | -78.80 … -47.50 | -48.40 | -594 |
| early-wide | 4419.05 | 4630.95 | -4.58 | -142.15 | -3.07 | 3/4 | -145.60 … -138.70 | -17.30 | -974 |
| empty-queue | 773.85 | 773.45 | +0.05 | +1.40 | +0.19 | 2/4 | -2.80 … +5.60 | -3.60 | +46 |
| fixed-one | 7240.2 | 6778.45 | +6.81 | +441.25 | +6.53 | 0/4 | +401.20 … +481.30 | +32.95 | -548 |
| fixed-three | 2788.85 | 2603.45 | +7.12 | +187.40 | +7.20 | 0/4 | +160.30 … +214.50 | +20.25 | +826 |
| flat-rate | 3894.85 | 3713.35 | +4.89 | +213.60 | +5.75 | 0/4 | +208.90 … +218.30 | +15.30 | -158 |
| late-small | 4546.0 | 4632.0 | -1.86 | -29.95 | -0.64 | 2/4 | -81.00 … +21.10 | +12.85 | -498 |
| late-wide | 4418.9 | 4632.65 | -4.61 | -408.70 | -8.82 | 4/4 | -532.10 … -285.30 | -26.80 | -258 |
| no-hint | 4528.45 | 4649.75 | -2.61 | -148.95 | -3.17 | 4/4 | -210.60 … -87.30 | +17.05 | -710 |
| slow-survivor | 4298.5 | 4979.95 | -13.68 | -684.70 | -13.74 | 4/4 | -706.70 … -662.70 | -20.65 | -666 |

### turnover · maglev against baseline

| Case | Cand. | Ref. | Δ% | Paired ms | Paired % | Faster | Omit range ms | CPU ms | RSS KiB |
|---|---|---|---|---|---|---|---|---|---|
| flow-0 | 939.9 | 939.4 | +0.05 | -1.30 | -0.14 | 3/4 | -1.50 … -1.10 | -11.30 | +18 |
| flow-1 | 2046.85 | 1839.15 | +11.29 | +4.30 | +0.23 | 1/4 | +1.20 … +7.40 | +44.20 | +586 |
| flow-2 | 1379.7 | 1374.6 | +0.37 | -2.60 | -0.19 | 3/4 | -3.80 … -1.40 | +2.85 | -176 |
| flow-3 | 1924.8 | 1923.55 | +0.06 | -2.25 | -0.12 | 3/4 | -3.40 … -1.10 | -13.30 | -2 |
| flow-4 | 1701.85 | 2000.0 | -14.91 | -298.15 | -14.91 | 4/4 | -299.10 … -297.20 | +1.15 | +600 |
| flow-5 | 1313.25 | 1296.3 | +1.31 | +4.50 | +0.35 | 2/4 | -7.90 … +16.90 | +28.15 | +760 |
| flow-6 | 979.25 | 983.3 | -0.41 | -7.80 | -0.78 | 2/4 | -21.20 … +5.60 | +3.30 | -184 |
| flow-7 | 896.75 | 865.55 | +3.60 | +26.45 | +3.06 | 0/4 | +8.60 … +44.30 | +32.10 | +1316 |
| shared-0 | 1079.5 | 1071.3 | +0.77 | +9.20 | +0.86 | 1/4 | +3.80 … +14.60 | +7.25 | +176 |
| shared-1 | 2064.75 | 2081.95 | -0.83 | -12.65 | -0.60 | 2/4 | -26.30 … +1.00 | +33.35 | +516 |
| shared-2 | 1720.1 | 1721.85 | -0.10 | -0.35 | -0.02 | 2/4 | -1.10 … +0.40 | +8.65 | +156 |
| shared-3 | 2477.0 | 2502.25 | -1.01 | -14.50 | -0.58 | 3/4 | -26.20 … -2.80 | +16.85 | +70 |
| shared-4 | 1876.05 | 1994.5 | -5.94 | -120.35 | -6.03 | 4/4 | -121.30 … -119.40 | -1.65 | +834 |
| shared-5 | 1655.3 | 1646.25 | +0.55 | +10.50 | +0.64 | 0/4 | +8.80 … +12.20 | +19.55 | +718 |
| shared-6 | 1243.8 | 1242.2 | +0.13 | +1.60 | +0.13 | 1/4 | +1.30 … +1.90 | +12.10 | +410 |
| shared-7 | 1148.55 | 1137.15 | +1.00 | +15.30 | +1.35 | 1/4 | +7.80 … +22.80 | +10.40 | +584 |

The archived independent profiles expose broken-hop at +136.05 ms paired, slower in three of four rounds and +123.9 to +148.2 ms paired after deleting any round. The response sweep has a stable gain at flow-4, whereas flow-1 shows +11.29% between medians and only +4.3 ms paired. Manual eight also shifts in the pilot elastic and independent empty-queue trials. That variation weakens any interpretation attributing every shift to Auto. On the 12 known workloads, v7 Auto is slower than v7 manual eight on nine paired medians.

## Concurrent process memory

Values in MiB are medians of four batch peaks. Anon and File are sampled at each total PSS peak, then summarized separately. RSS is the independently highest sampled process-tree sum. These RSS values count shared pages multiple times. The [Linux memory accounting reference](https://docs.kernel.org/filesystems/proc.html) describes the rollups. The observed wall time starts after child creation. Four independent origins run four cold processes. No CPU accounting or end-to-end per-client throughput is available for this pass.

| Campaign | Case | Mode | PSS | Anon | File | RSS | Worst PSS | Worst gap ms |
|---|---|---|---|---|---|---|---|---|
| regressions-memory | fast-disk | baseline | 97.09 | 84.96 | 12.19 | 133.62 | 137.18 | 267 |
| regressions-memory | fast-disk | maglev | 55.82 | 43.45 | 12.34 | 91.88 | 174.84 | 312 |
| regressions-memory | fast-disk | old8 | 97.73 | 85.56 | 12.25 | 134.43 | 129.10 | 442 |
| regressions-memory | fast-disk | default | 96.30 | 84.18 | 12.26 | 133.32 | 123.41 | 511 |
| regressions-memory | flat-hop | baseline | 21.85 | 9.68 | 12.18 | 58.59 | 23.93 | 240 |
| regressions-memory | flat-hop | maglev | 21.86 | 9.69 | 11.93 | 58.20 | 22.22 | 78 |
| regressions-memory | flat-hop | old8 | 22.06 | 9.97 | 12.06 | 58.81 | 22.48 | 85 |
| regressions-memory | flat-hop | default | 22.29 | 10.01 | 12.13 | 58.46 | 23.15 | 110 |
| regressions-memory | metro | baseline | 33.57 | 21.23 | 12.30 | 70.59 | 34.01 | 67 |
| regressions-memory | metro | maglev | 33.35 | 21.29 | 12.09 | 70.02 | 39.15 | 278 |
| regressions-memory | metro | old8 | 36.70 | 24.45 | 12.25 | 73.48 | 43.79 | 241 |
| regressions-memory | metro | default | 37.05 | 24.84 | 12.27 | 73.49 | 39.65 | 147 |
| regressions-memory | weak-peer | baseline | 40.00 | 27.80 | 12.20 | 76.57 | 40.30 | 138 |
| regressions-memory | weak-peer | maglev | 40.46 | 28.06 | 12.37 | 76.87 | 43.44 | 324 |
| regressions-memory | weak-peer | old8 | 50.44 | 38.26 | 12.12 | 87.38 | 58.08 | 396 |
| regressions-memory | weak-peer | default | 47.10 | 34.88 | 12.21 | 83.43 | 60.92 | 171 |
| unseen-memory | early-wide | baseline | 29.84 | 17.76 | 12.15 | 66.64 | 30.77 | 105 |
| unseen-memory | early-wide | maglev | 31.84 | 19.69 | 12.14 | 68.51 | 32.80 | 132 |
| unseen-memory | early-wide | old8 | 34.60 | 22.64 | 12.02 | 71.71 | 35.38 | 238 |
| unseen-memory | early-wide | default | 35.41 | 23.42 | 12.21 | 71.69 | 35.92 | 244 |
| unseen-memory | fast-disk | baseline | 93.10 | 81.04 | 12.16 | 130.21 | 112.04 | 295 |
| unseen-memory | fast-disk | maglev | 80.50 | 68.41 | 12.09 | 117.33 | 107.48 | 429 |
| unseen-memory | fast-disk | old8 | 91.69 | 79.67 | 11.90 | 129.07 | 102.61 | 306 |
| unseen-memory | fast-disk | default | 63.56 | 51.63 | 12.21 | 100.28 | 124.56 | 415 |
| unseen-memory | flat-rate | baseline | 29.68 | 17.53 | 12.14 | 66.77 | 31.83 | 150 |
| unseen-memory | flat-rate | maglev | 30.65 | 18.84 | 11.81 | 67.56 | 31.75 | 111 |
| unseen-memory | flat-rate | old8 | 33.79 | 21.86 | 11.99 | 70.95 | 36.88 | 118 |
| unseen-memory | flat-rate | default | 34.47 | 22.26 | 12.21 | 70.73 | 35.11 | 118 |

The isolated fast-disk median v7 Auto PSS falls to 55.82 MiB from 97.09 MiB, but the maximum reaches 174.84 MiB, of which 162.47 MiB is anonymous. The separate concurrent timing-plus-memory pass gives v7 Auto 80.50 MiB versus 93.10 MiB. Early-wide and flat-rate v7 Auto medians increase. The requested 25 ms sampling interval is a sleep between scans. Recorded gaps reach 511 ms, long enough to miss major peaks. The histories support neither a uniform memory reduction nor a tight memory bound.

## Profile-guided next experiment

The separate [instrumented recovery traces](recovery.csv) show a final refusal around 2.51 s. The origin reopens at about 3 s, with ten ranges queued. Server waits end at 3.510 and 3.514 s, local capacity-trial deadlines at 7.019 and 6.910 s, and the first additional admission at 7.258 and 7.008 s. The [frozen v7 scheduler](https://github.com/Kaos599/Maglev/blob/7db0be58da928f434a2a140d7a158d357f256fec/native/maglev-core/src/http_dl/driver/segments.rs) skips the new completion sample while next_try is set. Once server waits are enforced, profile one bounded trial after the explicit delay and demonstrable forward progress. Keep the hard server floor, and compare refusal count and bytes on fixed, changing and shared caps. The historical instrumented traces establish a hypothesis that still requires v7 measurement.

In the separate [instrumented fast-disk runs](buffers.csv) all 345.5 MiB were written in each batch. Maximum single write duration spans roughly 66–379 ms. Summed worker durations overlap, so they cannot be subtracted from wall time. Correlate allocation and writer lifetimes on a common clock and sample from a second CPU before changing buffer size or offloading I/O.
