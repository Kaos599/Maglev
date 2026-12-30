# Synthetic engine results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.018** | 0.024 | 0.626 | 0.069 |
| lan | 0.272 | **0.209** | 0.639 | 0.210 |
| short | **0.362** | 0.524 | 0.633 | 0.594 |
| per-flow | **0.552** | 0.811 | 2.154 | 3.089 |
| distance | 1.259 | **0.752** | 1.618 | 1.764 |
| shared | **2.697** | 2.699 | 3.163 | 2.751 |
| single | 3.083 | **3.024** | 3.643 | 3.055 |
| limited | **2.712** | 4.188 | 3.614 | 4.072 |
| elastic | **10.631** | 16.539 | 12.613 | 28.070 |
| opens-up | 4.273 | 4.575 | **3.114** | 6.106 |
| staggered | 4.231 | **3.874** | 4.136 | 3.997 |
| slow-lane | **0.562** | 0.713 | 1.117 | 2.230 |
| disconnect | **0.287** | 0.398 | 1.148 | 2.217 |
| busy | **1.073** | 4.519 | 1.642 | 1.884 |
| sequential | 2.428 | **2.419** | 2.655 | 2.459 |
| no-validator | 2.420 | **0.333** | 0.695 | 0.675 |
| redirect | **0.395** | 0.434 | 1.137 | 1.433 |
| bt-small | **0.097** | 6.047 | 2.037 | 5.338 |
| bt-medium | **3.614** | 8.543 | 5.045 | 5.352 |
| bt-large | **0.332** | 6.037 | 2.060 | 5.453 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 13, aria2-next 6, Mister 1, FluxDown 0.
Maglev beat aria2-next in 14, Mister in 17, FluxDown in 16.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 12 cases (small, short, per-flow, limited, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 14.156 | **11.102** | 47.625 | 57.105 |
| lan | **36.566** | 48.465 | 47.625 | 67.582 |
| short | 17.660 | **15.199** | 47.625 | 57.746 |
| per-flow | **20.379** | 28.285 | 47.625 | 59.801 |
| distance | **18.066** | 27.367 | 47.625 | 57.820 |
| shared | **18.316** | 20.555 | 47.625 | 57.707 |
| single | 16.453 | **12.902** | 47.625 | 55.805 |
| limited | 16.223 | **14.410** | 47.625 | 57.398 |
| elastic | 20.066 | **16.707** | 47.625 | 57.219 |
| opens-up | 16.945 | **14.969** | 47.625 | 57.656 |
| staggered | 16.398 | **15.184** | 47.625 | 55.387 |
| slow-lane | **21.250** | 26.387 | 47.625 | 59.691 |
| disconnect | **20.023** | 27.367 | 47.625 | 57.453 |
| busy | 16.902 | **12.828** | 47.625 | 57.430 |
| sequential | 14.395 | **12.590** | 47.625 | 53.469 |
| no-validator | **14.285** | 19.191 | 47.625 | 57.719 |
| redirect | **20.566** | 28.004 | 47.625 | 57.516 |
| bt-small | **16.199** | 18.223 | 47.625 | 83.312 |
| bt-medium | 15.574 | **15.457** | 47.625 | 39.285 |
| bt-large | **19.219** | 32.031 | 47.625 | 125.117 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 11.
Outright first places were New Auto 10, aria2-next 10, Mister 0, FluxDown 0.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 20.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.008** | 0.009 | 0.148 | 0.059 |
| lan | 0.183 | **0.146** | 0.233 | 0.151 |
| short | **0.027** | 0.029 | 0.132 | 0.074 |
| per-flow | **0.102** | 0.186 | 0.234 | 0.142 |
| distance | 0.121 | **0.064** | 0.147 | 0.111 |
| shared | 0.155 | **0.111** | 0.228 | 0.116 |
| single | 0.168 | 0.146 | 0.210 | **0.102** |
| limited | 0.133 | 0.194 | 0.189 | **0.114** |
| elastic | 0.395 | **0.366** | 0.471 | 0.415 |
| opens-up | 0.238 | 0.264 | 0.323 | **0.163** |
| staggered | 0.260 | 0.200 | 0.213 | **0.160** |
| slow-lane | 0.115 | **0.107** | 0.243 | 0.134 |
| disconnect | **0.036** | 0.079 | 0.157 | 0.132 |
| busy | 0.140 | **0.078** | 0.160 | 0.146 |
| sequential | 0.114 | 0.113 | 0.199 | **0.093** |
| no-validator | 0.092 | **0.063** | 0.199 | 0.077 |
| redirect | **0.059** | 0.072 | 0.150 | 0.103 |
| bt-small | **0.042** | 0.067 | 0.140 | 0.294 |
| bt-medium | 0.271 | **0.225** | 0.298 | 0.449 |
| bt-large | 0.249 | **0.193** | 0.276 | 0.529 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 6.
Outright first places were New Auto 6, aria2-next 9, Mister 0, FluxDown 5.
Maglev beat aria2-next in 8, Mister in 19, FluxDown in 11.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 14.04 | 10.42 | 0.40 | 3.64 |
| lan | 64 | 235.64 | 305.64 | 100.17 | 304.76 |
| short | 6 | 16.57 | 11.45 | 9.48 | 10.10 |
| per-flow | 24 | 43.50 | 29.57 | 11.14 | 7.77 |
| distance | 16 | 12.71 | 21.29 | 9.89 | 9.07 |
| shared | 16 | 5.93 | 5.93 | 5.06 | 5.82 |
| single | 12 | 3.89 | 3.97 | 3.29 | 3.93 |
| limited | 16 | 5.90 | 3.82 | 4.43 | 3.93 |
| elastic | 36 | 3.39 | 2.18 | 2.85 | 1.28 |
| opens-up | 24 | 5.62 | 5.25 | 7.71 | 3.93 |
| staggered | 20 | 4.73 | 5.16 | 4.84 | 5.00 |
| slow-lane | 24 | 42.74 | 33.66 | 21.49 | 10.76 |
| disconnect | 16 | 55.69 | 40.25 | 13.94 | 7.22 |
| busy | 12 | 11.19 | 2.66 | 7.31 | 6.37 |
| sequential | 12 | 4.94 | 4.96 | 4.52 | 4.88 |
| no-validator | 12 | 4.96 | 36.01 | 17.27 | 17.78 |
| redirect | 16 | 40.50 | 36.82 | 14.07 | 11.17 |
| bt-small | 4 | 41.32 | 0.66 | 1.96 | 0.75 |
| bt-medium | 16 | 4.43 | 1.87 | 3.17 | 2.99 |
| bt-large | 32 | 96.41 | 5.30 | 15.53 | 5.87 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.631 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 7.72 | 16 / 12.53 | 2 / 11.75 | 10 | 11.114 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 11 | 9.642 | True |
| aria2-next | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.539 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.547 | True |
| aria2-next | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.537 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.30 | 63 | 12.830 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.29 | 62 | 12.613 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.10 | 53 | 11.632 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.070 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.093 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.096 | True |
