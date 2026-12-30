# Full benchmark tables

Use **maglev** for the candidate in the named group, **baseline** for v6 Auto, **default** for the candidate at manual eight and **old8** for v6 at manual eight. In fresh-head and isolated-head the candidate is the integrated head. Archive tables are recomputed from archived raw rows. Translated means the x86-64 run under Docker Desktop translation. Other new groups use Linux arm64.

Differences are candidate minus comparator. Positive means slower or more resource use. In the tables below, Δ paired is the median of within-round time differences. Δ median % compares separate medians. Faster counts strictly shorter times. Omit range is the minimum and maximum paired median in milliseconds after dropping one round. Auto − eight is the paired median within the candidate build.

| Group | Medians | Paired | Sensitivity | Regressions | Failures |
|---|---|---|---|---|---|
| archive-main | [All modes](tables/archive-main-medians.md) | [Pairs](tables/archive-main-pairs.md) | [Omit one](tables/archive-main-omit.md) | [Slower or larger](tables/archive-main-regressions.md) | — |
| archive-regressions | [All modes](tables/archive-regressions-medians.md) | [Pairs](tables/archive-regressions-pairs.md) | [Omit one](tables/archive-regressions-omit.md) | [Slower or larger](tables/archive-regressions-regressions.md) | — |
| archive-regressions-memory | [All modes](tables/archive-regressions-memory-medians.md) | [Pairs](tables/archive-regressions-memory-pairs.md) | — | [Slower or larger](tables/archive-regressions-memory-regressions.md) | — |
| archive-turnover | [All modes](tables/archive-turnover-medians.md) | [Pairs](tables/archive-turnover-pairs.md) | [Omit one](tables/archive-turnover-omit.md) | [Slower or larger](tables/archive-turnover-regressions.md) | — |
| archive-unseen | [All modes](tables/archive-unseen-medians.md) | [Pairs](tables/archive-unseen-pairs.md) | [Omit one](tables/archive-unseen-omit.md) | [Slower or larger](tables/archive-unseen-regressions.md) | — |
| archive-unseen-memory | [All modes](tables/archive-unseen-memory-medians.md) | [Pairs](tables/archive-unseen-memory-pairs.md) | — | [Slower or larger](tables/archive-unseen-memory-regressions.md) | — |
| fresh-head | [All modes](tables/fresh-head-medians.md) | [Pairs](tables/fresh-head-pairs.md) | [Omit one](tables/fresh-head-omit.md) | [Slower or larger](tables/fresh-head-regressions.md) | — |
| fresh-head-memory | [All modes](tables/fresh-head-memory-medians.md) | [Pairs](tables/fresh-head-memory-pairs.md) | — | [Slower or larger](tables/fresh-head-memory-regressions.md) | — |
| fresh-maglev | [All modes](tables/fresh-maglev-medians.md) | [Pairs](tables/fresh-maglev-pairs.md) | [Omit one](tables/fresh-maglev-omit.md) | [Slower or larger](tables/fresh-maglev-regressions.md) | — |
| fresh-maglev-memory | [All modes](tables/fresh-maglev-memory-medians.md) | [Pairs](tables/fresh-maglev-memory-pairs.md) | — | [Slower or larger](tables/fresh-maglev-memory-regressions.md) | — |
| isolated-head-memory | [All modes](tables/isolated-head-memory-medians.md) | [Pairs](tables/isolated-head-memory-pairs.md) | — | [Slower or larger](tables/isolated-head-memory-regressions.md) | — |
| isolated-maglev-memory | [All modes](tables/isolated-maglev-memory-medians.md) | [Pairs](tables/isolated-maglev-memory-pairs.md) | — | [Slower or larger](tables/isolated-maglev-memory-regressions.md) | — |
| native-main | [All modes](tables/native-main-medians.md) | [Pairs](tables/native-main-pairs.md) | [Omit one](tables/native-main-omit.md) | [Slower or larger](tables/native-main-regressions.md) | — |
| native-regressions | [All modes](tables/native-regressions-medians.md) | [Pairs](tables/native-regressions-pairs.md) | [Omit one](tables/native-regressions-omit.md) | [Slower or larger](tables/native-regressions-regressions.md) | — |
| native-regressions-memory | [All modes](tables/native-regressions-memory-medians.md) | [Pairs](tables/native-regressions-memory-pairs.md) | — | [Slower or larger](tables/native-regressions-memory-regressions.md) | — |
| native-turnover | [All modes](tables/native-turnover-medians.md) | [Pairs](tables/native-turnover-pairs.md) | [Omit one](tables/native-turnover-omit.md) | [Slower or larger](tables/native-turnover-regressions.md) | — |
| native-unseen | [All modes](tables/native-unseen-medians.md) | [Pairs](tables/native-unseen-pairs.md) | [Omit one](tables/native-unseen-omit.md) | [Slower or larger](tables/native-unseen-regressions.md) | — |
| native-unseen-memory | [All modes](tables/native-unseen-memory-medians.md) | [Pairs](tables/native-unseen-memory-pairs.md) | — | [Slower or larger](tables/native-unseen-memory-regressions.md) | — |
| quiet | [All modes](tables/quiet-medians.md) | [Pairs](tables/quiet-pairs.md) | [Omit one](tables/quiet-omit.md) | [Slower or larger](tables/quiet-regressions.md) | — |
| translated-main | [All modes](tables/translated-main-medians.md) | [Pairs](tables/translated-main-pairs.md) | [Omit one](tables/translated-main-omit.md) | [Slower or larger](tables/translated-main-regressions.md) | [Failures](tables/translated-main-failed.md) |

[Per-case throughput and CPU comparison index](tables/overview.md) · [Server metrics](tables/traffic.md) · [All memory peaks and sampling gaps](tables/memory-samples.md) · [Translated clear-lead sensitivity](tables/translated-main-leads.md) · [Archive clear-lead sensitivity](tables/archive-main-leads.md)

Timing medians include goodput in MiB/s, CPU milliseconds, individual peak RSS in MiB, origin request and refusal counts, bytes written in excess of file size and peak active bodies. See the server table for summed duplicate bytes and repeated starts. A dash denotes missing, inapplicable or incomplete data. Only complete cells enter comparisons. Cases with all positive or negative differences remain in the full tables regardless of size.

## Five clients, translated Linux x86-64

Separate medians in seconds over five rounds. The last column compares v7 with the three non-Maglev clients.

| Case | v6 | v7 | aria2-next | Mister | FluxDown | Clear lead |
|---|---|---|---|---|---|---|
| bt-large | 1.150 | 1.258 | 7.228 | 0/5 valid | 10.934 | incomplete |
| bt-medium | 5.908 | 6.679 | 12.815 | 0/5 valid | 3/5 valid | incomplete |
| bt-small | 1.340 | 1.094 | 6.323 | 0/5 valid | 4/5 valid | incomplete |
| busy | 1.589 | 1.480 | 4.780 | 2.220 | 2.847 | yes |
| delayed-limit | 5.855 | 5.924 | 5.863 | 6.623 | 6.667 | no |
| disconnect | 1.490 | 1.293 | 0.909 | 1.294 | 3.139 | no |
| distance | 2.370 | 2.424 | 1.161 | 1.742 | 2.550 | no |
| edge-redirect | 1.987 | 1.905 | 0.884 | 1.098 | 2.185 | no |
| elastic | 15.925 | 11.506 | 17.091 | 12.725 | 28.472 | yes |
| lan | 0.909 | 1.727 | 0.805 | 1.141 | 1.238 | no |
| large-fast | 0.636 | 0.559 | 0.911 | 0.612 | 0.868 | yes |
| limited | 3.522 | 4.756 | 3.284 | 3.767 | 4.367 | no |
| mobile-rtt | 8.882 | 8.915 | 8.481 | 8.607 | 8.915 | no |
| mobile-tail | 2.027 | 2.020 | 1.076 | 1.796 | 3.576 | no |
| no-validator | 2.870 | 3.030 | 0.842 | 0.722 | 1.654 | no |
| opens-up | 5.024 | 4.696 | 6.146 | 3.536 | 8.017 | no |
| per-flow | 1.900 | 1.682 | 1.153 | 2.187 | 4.167 | no |
| recover-limit | 7.931 | 8.170 | 6.919 | 4.620 | 8.322 | no |
| redirect | 3.175 | 1.770 | 1.678 | 2.064 | 4.064 | no |
| sequential | 2.898 | 2.722 | 2.702 | 2.682 | 3.489 | no |
| shared | 3.258 | 3.577 | 3.205 | 3.405 | 6.106 | no |
| short | 2.511 | 2.496 | 0.884 | 1.295 | 1.814 | no |
| single | 4.121 | 5.195 | 4.183 | 3.949 | 4.178 | no |
| slow-lane | 2.037 | 2.109 | 1.179 | 1.783 | 3.445 | no |
| small | 0.705 | 0.586 | 0.297 | 0.737 | 1.266 | no |
| staggered | 5.135 | 5.303 | 4.264 | 4.415 | 4.840 | no |

## Native comparison, five rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| bt-large | 0.175 | 0.141 | 0.183 | 22.4 | -19.7 | 2 | -7.7 to 87.2 | -42.1 |
| bt-medium | 5.023 | 3.729 | 4.476 | -697.1 | -25.8 | 4 | -858.2 to -438.1 | -188.1 |
| bt-small | 0.268 | 0.346 | 0.206 | 9.6 | 28.8 | 2 | -8.7 to 18.9 | 128.1 |
| busy | 1.042 | 1.049 | 0.802 | -5.9 | 0.7 | 4 | -83.0 to -5.8 | 238.1 |
| delayed-limit | 6.715 | 7.393 | 5.820 | 713.8 | 10.1 | 0 | 684.7 to 747.1 | 1677.9 |
| disconnect | 1.335 | 1.762 | 1.196 | -28.4 | 32.0 | 3 | -42.8 to 99.5 | 543.2 |
| distance | 1.761 | 1.746 | 1.120 | 4.3 | -0.9 | 2 | -3.8 to 33.3 | 630.8 |
| edge-redirect | 2.402 | 2.692 | 1.603 | 266.1 | 12.1 | 1 | 179.5 to 431.4 | 1063.5 |
| elastic | 9.633 | 10.682 | 16.308 | 1341.5 | 10.9 | 1 | 1149.8 to 1863.0 | -5078.9 |
| lan | 0.405 | 0.217 | 0.270 | -163.6 | -46.3 | 4 | -173.4 to -84.5 | -27.1 |
| large-fast | 2.305 | 1.473 | 1.594 | -584.9 | -36.1 | 4 | -1041.8 to -410.6 | -390.4 |
| limited | 2.761 | 2.765 | 2.738 | -58.6 | 0.1 | 3 | -95.6 to 33.5 | -1.0 |
| mobile-rtt | 9.918 | 9.991 | 10.553 | 300.4 | 0.7 | 1 | 224.8 to 621.4 | -497.8 |
| mobile-tail | 2.569 | 2.750 | 2.767 | 266.9 | 7.0 | 2 | 93.2 to 275.9 | -16.7 |
| no-validator | 2.668 | 2.711 | 3.012 | -36.2 | 1.6 | 3 | -55.5 to -2.4 | -123.1 |
| opens-up | 4.534 | 4.563 | 5.056 | 107.8 | 0.6 | 1 | 68.5 to 121.6 | -525.3 |
| per-flow | 1.893 | 2.053 | 1.905 | 309.2 | 8.5 | 2 | 112.5 to 323.6 | -189.9 |
| recover-limit | 8.965 | 8.450 | 9.467 | -975.3 | -5.7 | 4 | -1131.8 to -745.1 | -615.6 |
| redirect | 1.225 | 0.925 | 0.706 | -164.9 | -24.5 | 4 | -232.4 to -156.7 | 225.7 |
| sequential | 2.643 | 2.699 | 3.104 | 54.5 | 2.1 | 2 | 12.7 to 55.2 | -87.0 |
| shared | 3.069 | 3.048 | 2.793 | -21.2 | -0.7 | 3 | -126.5 to -8.3 | 16.4 |
| short | 2.206 | 2.147 | 2.086 | -2.8 | -2.7 | 3 | -17.6 to 12.3 | 4.6 |
| single | 4.253 | 3.750 | 3.329 | -8.2 | -11.8 | 3 | -156.2 to 21.8 | 123.6 |
| slow-lane | 1.732 | 1.653 | 1.939 | -6.4 | -4.5 | 3 | -36.4 to 134.7 | -369.5 |
| small | 0.419 | 0.568 | 0.333 | 108.4 | 35.7 | 1 | 83.6 to 186.8 | 83.4 |
| staggered | 4.618 | 4.856 | 5.392 | 219.4 | 5.1 | 2 | 103.7 to 228.5 | -671.5 |

## Frozen v7, new workloads, five rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| edge | 1.076 | 1.032 | 0.609 | -15.9 | -4.1 | 4 | -18.2 to -11.8 | 433.7 |
| embargo | 1.368 | 1.349 | 0.831 | -6.2 | -1.4 | 3 | -13.2 to -2.5 | 496.9 |
| ferry | 2.038 | 2.045 | 1.959 | 7.1 | 0.3 | 1 | 6.0 to 7.5 | 86.1 |
| flap | 2.627 | 2.651 | 2.461 | 23.9 | 0.9 | 2 | -25.1 to 29.3 | 127.3 |
| fracture | 3.341 | 3.439 | 3.150 | 89.0 | 3.0 | 1 | 59.1 to 98.0 | 241.3 |
| narrow | 2.391 | 2.396 | 2.405 | 10.8 | 0.2 | 2 | 1.2 to 16.6 | 8.4 |
| orbit | 2.335 | 2.052 | 1.196 | -433.3 | -12.1 | 4 | -466.6 to -267.8 | 820.9 |
| plateau | 1.924 | 1.969 | 1.833 | 41.5 | 2.3 | 1 | 26.6 to 71.4 | 131.3 |
| relay | 0.977 | 1.024 | 0.840 | 29.1 | 4.8 | 2 | 10.2 to 49.8 | 129.8 |
| sluice | 4.650 | 4.854 | 4.726 | 96.0 | 4.4 | 2 | 36.5 to 169.3 | -50.5 |

## Integrated head, new workloads, five rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| edge | 1.858 | 1.897 | 1.229 | 108.6 | 2.1 | 2 | -14.6 to 112.1 | 568.5 |
| embargo | 1.424 | 1.413 | 0.948 | -30.3 | -0.8 | 3 | -50.6 to 1.1 | 514.3 |
| ferry | 2.612 | 3.016 | 3.196 | -63.7 | 15.5 | 3 | -69.4 to 39.9 | -162.1 |
| flap | 4.027 | 3.271 | 3.508 | -560.4 | -18.8 | 4 | -658.7 to -321.1 | 143.6 |
| fracture | 4.260 | 4.243 | 4.177 | 168.1 | -0.4 | 2 | 75.8 to 172.5 | 82.8 |
| narrow | 2.925 | 3.138 | 2.965 | 140.6 | 7.3 | 2 | 60.5 to 176.8 | 163.9 |
| orbit | 3.417 | 3.588 | 1.897 | 171.3 | 5.0 | 2 | 52.5 to 1105.8 | 1691.4 |
| plateau | 2.003 | 1.968 | 1.915 | -57.3 | -1.7 | 3 | -90.0 to -15.3 | 78.2 |
| relay | 1.056 | 1.113 | 0.849 | 4.5 | 5.3 | 2 | -1.4 to 165.4 | 151.4 |
| sluice | 5.869 | 5.531 | 5.538 | -489.4 | -5.8 | 4 | -716.6 to -413.6 | -7.6 |

## Known regressions, four rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| distant-hop | 2.414 | 1.920 | 1.247 | -494.8 | -20.5 | 4 | -498.0 to -491.5 | 672.7 |
| fast-disk | 1.751 | 1.743 | 1.688 | 30.9 | -0.4 | 2 | -83.6 to 145.4 | 103.3 |
| flat-hop | 0.974 | 0.951 | 1.331 | -23.4 | -2.4 | 3 | -33.6 to -13.3 | -318.2 |
| metro | 1.893 | 2.119 | 1.867 | 168.1 | 12.0 | 1 | 62.5 to 273.6 | 251.5 |
| no-tag | 1.624 | 1.665 | 1.708 | 28.6 | 2.5 | 2 | -19.2 to 76.5 | -55.2 |
| permit | 2.568 | 2.444 | 2.383 | -110.8 | -4.8 | 3 | -151.4 to -70.1 | -25.6 |
| radio | 3.255 | 3.219 | 2.854 | -51.4 | -1.1 | 4 | -83.5 to -19.2 | 343.6 |
| reopening | 3.451 | 3.608 | 3.364 | 125.8 | 4.5 | 1 | 62.2 to 189.3 | 307.8 |
| short-quota | 2.036 | 1.955 | 2.038 | -174.2 | -4.0 | 4 | -253.2 to -95.1 | -45.4 |
| variable | 4.676 | 4.567 | 3.993 | -37.2 | -2.3 | 2 | -117.2 to 42.8 | 321.6 |
| weak-peer | 2.065 | 2.027 | 1.832 | 61.1 | -1.8 | 2 | -35.1 to 157.3 | 239.5 |
| wide | 1.578 | 1.532 | 1.239 | -148.5 | -2.9 | 3 | -188.2 to -108.8 | 305.6 |

## Independent v7 profiles, four rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| broken-hop | 1.300 | 1.633 | 0.951 | 336.6 | 25.6 | 0 | 250.3 to 422.8 | 441.8 |
| cycling | 6.831 | 6.558 | 6.742 | -475.4 | -4.0 | 3 | -797.1 to -153.8 | -125.0 |
| date-hint | 5.782 | 4.506 | 4.723 | -1354.0 | -22.1 | 3 | -2648.2 to -59.8 | -173.9 |
| early-small | 4.879 | 4.887 | 4.804 | 88.5 | 0.2 | 1 | 36.7 to 140.2 | 188.5 |
| early-wide | 4.822 | 4.733 | 4.907 | -16.4 | -1.8 | 2 | -54.0 to 21.2 | -184.3 |
| empty-queue | 0.876 | 1.070 | 0.829 | 126.0 | 22.1 | 0 | 65.6 to 186.3 | 131.4 |
| fixed-one | 7.501 | 8.403 | 7.452 | 793.4 | 12.0 | 1 | 192.3 to 1394.4 | 837.2 |
| fixed-three | 2.864 | 2.818 | 3.296 | -65.2 | -1.6 | 2 | -155.4 to 24.9 | -339.2 |
| flat-rate | 4.333 | 4.283 | 3.852 | -10.1 | -1.1 | 2 | -97.8 to 77.7 | 426.2 |
| late-small | 8.425 | 4.861 | 4.851 | -3563.7 | -42.3 | 3 | -4010.8 to -3116.6 | 53.5 |
| late-wide | 4.944 | 6.966 | 4.791 | 1661.8 | 40.9 | 2 | -418.7 to 3742.4 | 1658.9 |
| no-hint | 4.607 | 4.880 | 5.346 | 300.6 | 5.9 | 0 | 229.1 to 372.2 | -126.8 |
| slow-survivor | 4.425 | 4.406 | 5.172 | 33.8 | -0.4 | 1 | 12.8 to 54.8 | -738.9 |

## Response delays, four rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| flow-0 | 1.642 | 1.682 | — | 98.6 | 2.5 | 2 | -307.9 to 505.1 | — |
| flow-1 | 2.593 | 2.140 | — | -493.4 | -17.5 | 4 | -673.1 to -313.6 | — |
| flow-2 | 1.863 | 1.805 | — | 85.1 | -3.1 | 1 | 52.1 to 118.1 | — |
| flow-3 | 2.526 | 2.674 | — | 194.3 | 5.8 | 2 | -48.9 to 437.6 | — |
| flow-4 | 2.544 | 2.835 | — | 291.8 | 11.5 | 2 | -85.2 to 668.8 | — |
| flow-5 | 1.520 | 1.712 | — | 211.7 | 12.6 | 0 | 190.6 to 232.7 | — |
| flow-6 | 1.703 | 1.551 | — | 2.4 | -8.9 | 2 | -176.6 to 181.3 | — |
| flow-7 | 1.355 | 1.424 | — | 96.9 | 5.1 | 0 | 87.8 to 106.0 | — |
| shared-0 | 1.360 | 1.421 | — | -0.1 | 4.5 | 2 | -2.8 to 2.5 | — |
| shared-1 | 2.426 | 2.422 | — | 49.5 | -0.2 | 1 | 5.9 to 93.2 | — |
| shared-2 | 2.320 | 2.098 | — | -186.4 | -9.6 | 3 | -259.2 to -113.7 | — |
| shared-3 | 2.796 | 3.035 | — | 152.9 | 8.6 | 1 | 12.9 to 292.9 | — |
| shared-4 | 2.531 | 2.506 | — | -25.8 | -1.0 | 4 | -32.2 to -19.3 | — |
| shared-5 | 1.927 | 2.340 | — | 438.4 | 21.4 | 0 | 366.2 to 510.7 | — |
| shared-6 | 1.493 | 1.638 | — | 154.6 | 9.7 | 0 | 83.2 to 226.0 | — |
| shared-7 | 1.804 | 1.929 | — | 124.4 | 6.9 | 2 | -44.0 to 292.8 | — |

## Separate low-contention repeat, four rounds

| Case | v6 s | Auto s | Eight s | Δ paired ms | Δ median % | Faster | Omit range ms | Auto − eight ms |
|---|---|---|---|---|---|---|---|---|
| distant-hop | 2.240 | 1.756 | — | -482.6 | -21.6 | 3 | -490.7 to -474.4 | — |
| ferry | 2.052 | 2.062 | — | 9.7 | 0.5 | 1 | 3.8 to 15.6 | — |
| flow-4 | 2.033 | 1.893 | — | -139.6 | -6.9 | 4 | -265.3 to -13.9 | — |
| flow-5 | 1.325 | 1.318 | — | -3.1 | -0.5 | 3 | -4.7 to -1.5 | — |
| metro | 1.792 | 1.734 | — | -69.7 | -3.2 | 4 | -105.1 to -34.2 | — |
| recover-limit | 7.807 | 7.929 | — | 105.7 | 1.6 | 1 | 13.4 to 197.9 | — |
| shared-5 | 1.677 | 1.688 | — | 0.3 | 0.6 | 2 | -3.3 to 4.0 | — |

## Four-process memory

The first two numbers are separate medians of sampled simultaneous peak PSS. The three differences are medians of paired differences in MiB. Component differences need not sum to the total. Memory groups ending in maglev refer to frozen v7. The isolated passes used the same workloads after all timing work finished.

| Group | Case | v6 | Auto | Δ PSS | Δ anon | Δ file |
|---|---|---|---|---|---|---|
| native-unseen | early-wide | 33.82 | 32.85 | -1.40 | -1.52 | 0.09 |
| native-unseen | fast-disk | 105.68 | 113.23 | 7.55 | 8.21 | 0.12 |
| native-unseen | flat-rate | 28.84 | 31.69 | 2.08 | 1.93 | 0.11 |
| native-regressions | fast-disk | 97.40 | 91.63 | -7.34 | -7.63 | 0.32 |
| native-regressions | flat-hop | 19.14 | 18.99 | -0.09 | -0.40 | 0.31 |
| native-regressions | metro | 30.58 | 30.49 | -0.25 | -0.56 | 0.31 |
| native-regressions | weak-peer | 37.69 | 45.43 | 8.10 | 7.82 | 0.28 |
| fresh-maglev | ferry | 31.48 | 32.36 | 0.26 | 0.14 | 0.11 |
| fresh-maglev | plateau | 44.88 | 38.10 | -0.67 | -0.75 | 0.12 |
| fresh-maglev | relay | 35.45 | 30.97 | -4.48 | -4.60 | 0.12 |
| fresh-head | ferry | 43.21 | 41.96 | 1.73 | 1.72 | 0.01 |
| fresh-head | plateau | 84.99 | 71.63 | -7.50 | -7.46 | 0.00 |
| fresh-head | relay | 41.62 | 39.08 | -2.45 | -2.42 | -0.04 |
| isolated-maglev | ferry | 31.66 | 31.99 | 0.42 | 0.29 | 0.12 |
| isolated-maglev | plateau | 34.98 | 31.64 | -3.54 | -3.66 | 0.12 |
| isolated-maglev | relay | 32.03 | 30.93 | -1.25 | -1.38 | 0.12 |
| isolated-head | ferry | 32.68 | 32.10 | -0.76 | -0.76 | -0.00 |
| isolated-head | plateau | 35.07 | 32.34 | -1.73 | -1.73 | 0.00 |
| isolated-head | relay | 31.66 | 33.85 | 2.21 | 2.21 | -0.00 |
