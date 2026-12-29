# Independent HTTP checks

All 208 timed and 192 concurrently sampled outputs verified byte for byte. Four rotations use the same payload in each paired round. Auto is experimental. Manual eight remains the app default. These cases do not enter the 26-case score.

## Paired wall time

Each delta is the median of four candidate Auto minus reference times from launch through exit. Percentages use the median of the four relative changes. Negative means faster. Counts show rounds with shorter Auto times. Four rounds cannot establish tail latency.

| Case | vs reviewed Auto s | Change | Faster | vs candidate eight s | Change | Faster |
|---|---:|---:|---:|---:|---:|---:|
| date-hint | — | — | — | — | — | — |
| early-small | +0.0554 | +1.2% | 1/4 | -0.0631 | -1.4% | 4/4 |
| early-wide | -0.0988 | -2.2% | 3/4 | -0.1421 | -3.1% | 3/4 |
| late-small | -0.0654 | -1.4% | 3/4 | -0.0299 | -0.6% | 2/4 |
| late-wide | -0.2699 | -6.0% | 3/4 | -0.4087 | -8.8% | 4/4 |
| fixed-one | +0.0501 | +0.7% | 1/4 | +0.4413 | +6.5% | 0/4 |
| fixed-three | +0.0444 | +1.6% | 1/4 | +0.1874 | +7.2% | 0/4 |
| flat-rate | -0.0043 | -0.1% | 2/4 | +0.2136 | +5.7% | 0/4 |
| no-hint | +0.0511 | +1.2% | 0/4 | -0.1490 | -3.2% | 4/4 |
| cycling | -0.1406 | -2.1% | 3/4 | -0.5149 | -7.4% | 4/4 |
| slow-survivor | -0.0364 | -0.8% | 3/4 | -0.6847 | -13.7% | 4/4 |
| empty-queue | +0.0146 | +2.0% | 0/4 | +0.0014 | +0.2% | 2/4 |
| broken-hop | +0.1360 | +10.8% | 1/4 | +0.5119 | +58.2% | 0/4 |

## Calendar delay diagnostic

Date headers have one-second precision. The actual requested waits depend on the clock at refusal, so date-hint is excluded from speed comparisons. Times below are the requested delays in seconds at the origin, in refusal order.

| Round | Mode | Requested waits |
|---:|---|---|
| 1 | baseline | 1.2420, 1.2414, 1.2410 |
| 1 | maglev | 1.0646, 1.0643, 1.0640 |
| 1 | old8 | 1.6988, 1.6984, 1.6983, 1.6968, 1.6965, 1.6961, 1.6959 |
| 1 | default | 1.0544, 1.0541, 1.0537, 1.0535, 1.0532, 1.0531, 1.0529 |
| 2 | baseline | 1.8878, 1.8874, 1.8873 |
| 2 | maglev | 1.7883, 1.7881, 1.7879 |
| 2 | old8 | 1.2639, 1.2638, 1.2634, 1.2633, 1.2631, 1.2629, 1.2628 |
| 2 | default | 1.6179, 1.6177, 1.6174, 1.6170, 1.6166, 1.6165, 1.6164 |
| 3 | baseline | 1.1588, 1.1582, 1.1581 |
| 3 | maglev | 1.9791, 1.9788, 1.9787 |
| 3 | old8 | 1.2179, 1.2174, 1.2172, 1.2169, 1.2167, 1.2164, 1.2163 |
| 3 | default | 1.5544, 1.5542, 1.5540, 1.5537, 1.5532, 1.5530, 1.5527 |
| 4 | baseline | 1.3058, 1.3056, 1.3054 |
| 4 | maglev | 1.8226, 1.8146, 1.8140 |
| 4 | old8 | 1.9007, 1.8996, 1.8993, 1.8992, 1.8991, 1.8989, 1.8989 |
| 4 | default | 1.0475, 1.0469, 1.0467, 1.0466, 1.0466, 1.0464, 1.0462 |

## Retrying a refused range

Count the next request at the same starting offset after a 429 with a delay. Early means before the requested time at the origin. The final column counts early requests where at least as many bodies were still active as at refusal. A smaller count is consistent with slot reuse. The fixture measures server occupancy, not client decisions.

| Mode | Hinted refusals | Early | Early with no occupancy drop |
|---|---:|---:|---:|
| baseline | 131 | 14 | 2 |
| maglev | 126 | 11 | 0 |
| old8 | 298 | 67 | 1 |
| default | 297 | 64 | 1 |

## Timing medians

baseline and old8 are reviewed Auto and manual eight. maglev and default are candidate Auto and manual eight. CPU is user plus system time. RSS is the process high water mark. Duplicate bytes are repeated offsets in completed server writes, including probes. A client can discard bytes.

| Case | Mode | Wall s | CPU s | RSS MiB | Requests | Refusals | Peak bodies | Duplicate bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| early-small | baseline | 4.5114 | 0.1864 | 17.24 | 20.5 | 3.5 | 3.0 | 1.0 |
| early-small | maglev | 4.5667 | 0.1891 | 16.53 | 20.5 | 3.5 | 3.0 | 1.0 |
| early-small | old8 | 4.6398 | 0.1918 | 17.28 | 16.0 | 7.0 | 3.0 | 1.0 |
| early-small | default | 4.6325 | 0.2243 | 17.11 | 16.0 | 7.0 | 3.0 | 1.0 |
| early-wide | baseline | 4.3882 | 0.1943 | 16.62 | 20.0 | 3.0 | 4.0 | 1.0 |
| early-wide | maglev | 4.4191 | 0.1759 | 16.88 | 20.0 | 3.0 | 4.0 | 1.0 |
| early-wide | old8 | 4.5438 | 0.2097 | 17.20 | 16.0 | 7.0 | 3.0 | 1.0 |
| early-wide | default | 4.6310 | 0.1954 | 17.65 | 16.0 | 7.0 | 3.0 | 1.0 |
| late-small | baseline | 4.5885 | 0.1759 | 16.49 | 21.0 | 4.0 | 3.0 | 1.0 |
| late-small | maglev | 4.5460 | 0.1890 | 16.68 | 20.5 | 3.5 | 3.0 | 1.0 |
| late-small | old8 | 4.6367 | 0.2095 | 17.32 | 16.0 | 7.0 | 3.0 | 1.0 |
| late-small | default | 4.6320 | 0.1717 | 17.08 | 16.0 | 7.0 | 3.0 | 1.0 |
| late-wide | baseline | 4.4937 | 0.1993 | 16.73 | 20.0 | 3.0 | 4.0 | 1.0 |
| late-wide | maglev | 4.4189 | 0.1724 | 16.83 | 20.0 | 3.0 | 4.0 | 1.0 |
| late-wide | old8 | 4.6365 | 0.1846 | 17.54 | 16.0 | 7.0 | 3.0 | 1.0 |
| late-wide | default | 4.6326 | 0.2011 | 17.08 | 16.0 | 7.0 | 3.0 | 1.0 |
| fixed-one | baseline | 7.1894 | 0.2576 | 16.14 | 21.0 | 4.0 | 1.0 | 1.0 |
| fixed-one | maglev | 7.2402 | 0.2383 | 15.86 | 21.0 | 4.0 | 1.0 | 1.0 |
| fixed-one | old8 | 6.8301 | 0.2169 | 16.64 | 17.0 | 8.0 | 1.0 | 1.0 |
| fixed-one | default | 6.7784 | 0.2100 | 16.43 | 17.0 | 8.0 | 1.0 | 1.0 |
| fixed-three | baseline | 2.7510 | 0.1311 | 17.02 | 18.0 | 1.0 | 3.0 | 1.0 |
| fixed-three | maglev | 2.7889 | 0.1237 | 17.18 | 18.0 | 1.0 | 3.0 | 1.0 |
| fixed-three | old8 | 2.5865 | 0.1384 | 17.77 | 14.0 | 5.0 | 3.0 | 1.0 |
| fixed-three | default | 2.6035 | 0.1099 | 16.60 | 14.0 | 5.0 | 3.0 | 1.0 |
| flat-rate | baseline | 3.8967 | 0.1394 | 16.43 | 20.0 | 3.0 | 3.0 | 1.0 |
| flat-rate | maglev | 3.8948 | 0.1538 | 16.46 | 20.0 | 3.0 | 3.0 | 1.0 |
| flat-rate | old8 | 3.7252 | 0.1656 | 16.95 | 16.0 | 7.0 | 2.0 | 1.0 |
| flat-rate | default | 3.7134 | 0.1452 | 16.61 | 16.0 | 7.0 | 2.0 | 1.0 |
| no-hint | baseline | 4.4580 | 0.2002 | 16.80 | 20.0 | 3.0 | 4.0 | 1.0 |
| no-hint | maglev | 4.5284 | 0.2127 | 17.13 | 20.0 | 3.0 | 3.5 | 1.0 |
| no-hint | old8 | 4.5079 | 0.2242 | 17.43 | 16.0 | 7.0 | 3.0 | 1.0 |
| no-hint | default | 4.6498 | 0.2040 | 17.98 | 16.0 | 7.0 | 3.0 | 1.0 |
| date-hint | baseline | — | 0.1601 | 16.91 | 20.0 | 3.0 | 4.0 | 1.0 |
| date-hint | maglev | — | 0.1885 | 16.28 | 20.0 | 3.0 | 4.0 | 1.0 |
| date-hint | old8 | — | 0.1858 | 17.31 | 16.0 | 7.0 | 3.0 | 1.0 |
| date-hint | default | — | 0.1884 | 17.30 | 16.0 | 7.0 | 3.0 | 1.0 |
| cycling | baseline | 6.5534 | 0.3540 | 17.08 | 21.0 | 3.0 | 3.0 | 1.0 |
| cycling | maglev | 6.4510 | 0.3261 | 17.08 | 21.0 | 3.0 | 3.0 | 1.0 |
| cycling | old8 | 6.6991 | 0.2749 | 17.27 | 17.0 | 7.0 | 3.0 | 1.0 |
| cycling | default | 6.9790 | 0.3006 | 17.37 | 17.0 | 7.0 | 3.0 | 1.0 |
| slow-survivor | baseline | 4.3209 | 0.1369 | 17.09 | 20.0 | 3.0 | 4.0 | 1.0 |
| slow-survivor | maglev | 4.2985 | 0.1538 | 17.01 | 20.0 | 3.0 | 4.0 | 1.0 |
| slow-survivor | old8 | 4.9857 | 0.1947 | 17.44 | 16.0 | 7.0 | 4.0 | 1.0 |
| slow-survivor | default | 4.9800 | 0.1699 | 17.46 | 16.0 | 7.0 | 3.0 | 1.0 |
| empty-queue | baseline | 0.7711 | 0.0357 | 16.39 | 10.0 | 1.0 | 3.0 | 1.0 |
| empty-queue | maglev | 0.7738 | 0.0344 | 17.33 | 10.0 | 1.0 | 3.0 | 1.0 |
| empty-queue | old8 | 0.8341 | 0.0418 | 17.02 | 14.0 | 5.0 | 3.0 | 1.0 |
| empty-queue | default | 0.7734 | 0.0432 | 17.22 | 14.0 | 5.0 | 3.0 | 1.0 |
| broken-hop | baseline | 1.2606 | 0.1015 | 19.21 | 34.0 | 0.0 | 8.0 | 1.0 |
| broken-hop | maglev | 1.3925 | 0.1075 | 18.78 | 34.0 | 0.0 | 8.0 | 1.0 |
| broken-hop | old8 | 0.8788 | 0.0513 | 19.69 | 20.0 | 0.0 | 8.0 | 1.0 |
| broken-hop | default | 0.8820 | 0.0587 | 19.60 | 20.0 | 0.0 | 8.0 | 1.0 |

## Four concurrent processes

The memory pass uses its own executable copies. Four cold processes use independent loopback origins. These Linux measurements cannot establish Android memory use. Values in MiB are medians of sampled process-tree peaks. Components come from each round’s peak PSS sample. RSS can double count shared pages. File PSS excludes unmapped page cache. Polling every 25 ms plus scan time can miss peaks. A round needs three observations with all four roots. A descendant that exits or has an unreadable rollup can be missed. Missing fields or insufficient samples give unknown.

| Case | Mode | RSS | PSS | Anonymous PSS | File PSS | Shared memory PSS |
|---|---|---:|---:|---:|---:|---:|
| early-wide | baseline | 66.64 | 29.84 | 17.76 | 12.15 | 0.00 |
| early-wide | maglev | 68.51 | 31.84 | 19.69 | 12.14 | 0.00 |
| early-wide | old8 | 71.71 | 34.60 | 22.64 | 12.02 | 0.00 |
| early-wide | default | 71.69 | 35.41 | 23.42 | 12.21 | 0.00 |
| flat-rate | baseline | 66.77 | 29.68 | 17.53 | 12.14 | 0.00 |
| flat-rate | maglev | 67.56 | 30.65 | 18.84 | 11.81 | 0.00 |
| flat-rate | old8 | 70.95 | 33.79 | 21.86 | 11.99 | 0.00 |
| flat-rate | default | 70.73 | 34.47 | 22.26 | 12.21 | 0.00 |
| fast-disk | baseline | 130.21 | 93.10 | 81.04 | 12.16 | 0.00 |
| fast-disk | maglev | 117.33 | 80.50 | 68.41 | 12.09 | 0.00 |
| fast-disk | old8 | 129.07 | 91.69 | 79.67 | 11.90 | 0.00 |
| fast-disk | default | 100.28 | 63.56 | 51.63 | 12.21 | 0.00 |
