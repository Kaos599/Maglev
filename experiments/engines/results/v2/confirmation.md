# Synthetic engine results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 0.017 | **0.013** | 0.619 | 0.054 |
| lan | 0.253 | **0.214** | 0.633 | 0.266 |
| short | **0.363** | 0.516 | 0.635 | 0.563 |
| per-flow | **0.539** | 0.788 | 2.133 | 3.085 |
| distance | 1.094 | **0.764** | 1.637 | 1.751 |
| shared | 2.695 | **2.688** | 3.158 | 2.756 |
| single | 4.504 | 3.080 | 3.637 | **3.061** |
| limited | 2.707 | **2.692** | 3.612 | 3.135 |
| elastic | **9.537** | 15.431 | 12.164 | 28.071 |
| opens-up | 4.371 | 5.726 | **3.132** | 6.112 |
| staggered | 4.428 | **3.875** | 4.178 | 3.983 |
| slow-lane | **0.565** | 0.714 | 1.168 | 2.320 |
| disconnect | **0.295** | 0.396 | 1.132 | 2.205 |
| busy | **1.032** | 4.023 | 1.653 | 1.825 |
| sequential | 2.428 | **2.416** | 2.658 | 2.463 |
| no-validator | 2.418 | **0.331** | 0.638 | 0.677 |
| redirect | **0.378** | 0.392 | 1.118 | 1.418 |
| bt-small | **0.074** | 6.051 | 2.032 | 5.335 |
| bt-medium | **3.862** | 8.172 | 5.059 | 5.504 |
| bt-large | **0.152** | 5.075 | 2.054 | 5.311 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 13.
Outright first places were New Auto 10, aria2-next 8, Mister 1, FluxDown 1.
Maglev beat aria2-next in 11, Mister in 16, FluxDown in 17.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 9 cases (short, per-flow, elastic, slow-lane, disconnect, busy, bt-small, bt-medium, bt-large).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 14.137 | **11.242** | 47.625 | 57.477 |
| lan | 37.344 | **36.711** | 47.625 | 67.668 |
| short | 17.539 | **15.090** | 47.625 | 55.805 |
| per-flow | **20.340** | 27.664 | 47.625 | 57.977 |
| distance | **18.898** | 28.309 | 47.625 | 57.555 |
| shared | **18.832** | 21.430 | 47.625 | 57.715 |
| single | 15.664 | **12.879** | 47.625 | 57.590 |
| limited | 16.309 | **14.535** | 47.625 | 57.438 |
| elastic | 19.641 | **16.785** | 47.625 | 57.281 |
| opens-up | 16.965 | **15.215** | 47.625 | 56.145 |
| staggered | 16.004 | **15.328** | 47.625 | 57.203 |
| slow-lane | **20.031** | 26.426 | 47.625 | 63.602 |
| disconnect | **20.402** | 26.535 | 47.625 | 58.023 |
| busy | 15.965 | **12.781** | 47.625 | 57.129 |
| sequential | 14.492 | **12.824** | 47.625 | 53.449 |
| no-validator | **14.379** | 19.211 | 47.625 | 57.598 |
| redirect | **20.477** | 28.375 | 47.625 | 57.520 |
| bt-small | **15.945** | 17.449 | 47.625 | 80.316 |
| bt-medium | 15.379 | **15.281** | 47.625 | 39.191 |
| bt-large | **19.762** | 32.000 | 47.625 | 123.000 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 9, aria2-next 11, Mister 0, FluxDown 0.
Maglev beat aria2-next in 9, Mister in 20, FluxDown in 20.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.007** | 0.008 | 0.102 | 0.044 |
| lan | 0.179 | **0.127** | 0.253 | 0.183 |
| short | 0.032 | **0.024** | 0.137 | 0.056 |
| per-flow | 0.103 | **0.096** | 0.172 | 0.139 |
| distance | **0.058** | 0.107 | 0.161 | 0.104 |
| shared | 0.139 | **0.108** | 0.185 | 0.117 |
| single | 0.190 | 0.227 | 0.215 | **0.145** |
| limited | 0.127 | **0.116** | 0.197 | 0.193 |
| elastic | 0.516 | 0.399 | **0.339** | 0.409 |
| opens-up | 0.212 | 0.216 | 0.242 | **0.182** |
| staggered | 0.166 | 0.172 | 0.259 | **0.142** |
| slow-lane | **0.049** | 0.101 | 0.215 | 0.194 |
| disconnect | **0.070** | 0.082 | 0.152 | 0.133 |
| busy | **0.040** | 0.104 | 0.166 | 0.101 |
| sequential | 0.106 | **0.091** | 0.177 | 0.091 |
| no-validator | 0.092 | **0.054** | 0.161 | 0.099 |
| redirect | **0.064** | 0.069 | 0.171 | 0.084 |
| bt-small | **0.020** | 0.048 | 0.122 | 0.289 |
| bt-medium | 0.351 | **0.192** | 0.333 | 0.339 |
| bt-large | **0.073** | 0.176 | 0.219 | 0.399 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 8.
Outright first places were New Auto 8, aria2-next 8, Mister 1, FluxDown 3.
Maglev beat aria2-next in 11, Mister in 18, FluxDown in 13.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 14.37 | 18.66 | 0.40 | 4.59 |
| lan | 64 | 252.57 | 299.35 | 101.14 | 240.87 |
| short | 6 | 16.51 | 11.63 | 9.45 | 10.66 |
| per-flow | 24 | 44.50 | 30.46 | 11.25 | 7.78 |
| distance | 16 | 14.63 | 20.93 | 9.77 | 9.14 |
| shared | 16 | 5.94 | 5.95 | 5.07 | 5.81 |
| single | 12 | 2.66 | 3.90 | 3.30 | 3.92 |
| limited | 16 | 5.91 | 5.94 | 4.43 | 5.10 |
| elastic | 36 | 3.77 | 2.33 | 2.96 | 1.28 |
| opens-up | 24 | 5.49 | 4.19 | 7.66 | 3.93 |
| staggered | 20 | 4.52 | 5.16 | 4.79 | 5.02 |
| slow-lane | 24 | 42.46 | 33.64 | 20.54 | 10.34 |
| disconnect | 16 | 54.27 | 40.38 | 14.13 | 7.26 |
| busy | 12 | 11.63 | 2.98 | 7.26 | 6.58 |
| sequential | 12 | 4.94 | 4.97 | 4.52 | 4.87 |
| no-validator | 12 | 4.96 | 36.22 | 18.80 | 17.73 |
| redirect | 16 | 42.37 | 40.83 | 14.32 | 11.29 |
| bt-small | 4 | 53.84 | 0.66 | 1.97 | 0.75 |
| bt-medium | 16 | 4.14 | 1.96 | 3.16 | 2.91 |
| bt-large | 32 | 209.84 | 6.30 | 15.58 | 6.03 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| New Auto | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.00 | 8 | 15.237 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.537 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.330 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 8 / 5.69 | 2 / 22.16 | 18 | 15.674 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 8 / 5.69 | 2 / 22.05 | 17 | 15.431 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.50 | 8 / 5.78 | 2 / 22.02 | 17 | 15.315 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.29 | 67 | 12.651 | True |
| Mister | 2 | 4 / 4.00 | 8 / 7.75 | 8 / 8.25 | 2 / 16.29 | 60 | 12.164 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.14 | 60 | 12.121 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.122 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.071 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.641 | True |
