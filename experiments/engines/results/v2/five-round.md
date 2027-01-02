# Synthetic engine results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 0.019 | **0.014** | 0.652 | 0.052 |
| lan | 0.191 | 0.322 | 0.613 | **0.163** |
| short | **0.375** | 0.522 | 0.613 | 0.571 |
| per-flow | **0.544** | 0.799 | 2.134 | 3.086 |
| distance | 1.105 | **0.749** | 1.632 | 1.797 |
| shared | **2.692** | 2.700 | 3.134 | 2.747 |
| single | 3.042 | **3.028** | 3.640 | 3.074 |
| limited | **2.702** | 3.523 | 3.632 | 3.083 |
| elastic | **10.581** | 16.034 | 12.135 | 24.619 |
| opens-up | 3.168 | 5.729 | **2.632** | 6.099 |
| staggered | 4.017 | **3.871** | 4.152 | 3.983 |
| slow-lane | **0.562** | 0.714 | 1.132 | 2.200 |
| disconnect | **0.296** | 0.398 | 1.130 | 2.206 |
| busy | **1.034** | 4.531 | 1.635 | 1.827 |
| sequential | 2.426 | **2.418** | 2.639 | 2.451 |
| no-validator | 2.419 | **0.333** | 0.635 | 0.664 |
| redirect | **0.376** | 0.407 | 1.133 | 1.430 |
| bt-small | **0.076** | 5.160 | 2.045 | 5.349 |
| bt-medium | **3.673** | 8.042 | 5.053 | 5.345 |
| bt-large | **0.162** | 5.133 | 2.050 | 5.336 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 12, aria2-next 6, Mister 1, FluxDown 1.
Maglev beat aria2-next in 14, Mister in 18, FluxDown in 17.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 11 cases (short, per-flow, limited, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 14.000 | **11.266** | 47.625 | 57.484 |
| lan | **39.824** | 49.215 | 47.625 | 67.809 |
| short | 17.754 | **15.211** | 47.625 | 57.500 |
| per-flow | **20.094** | 27.117 | 47.625 | 57.707 |
| distance | **18.969** | 28.293 | 47.625 | 57.531 |
| shared | **19.066** | 21.145 | 47.625 | 57.602 |
| single | 15.383 | **12.945** | 47.625 | 55.699 |
| limited | 16.602 | **14.250** | 47.625 | 55.367 |
| elastic | 19.785 | **16.805** | 47.625 | 57.164 |
| opens-up | 17.637 | **14.953** | 47.625 | 57.758 |
| staggered | 16.555 | **15.297** | 47.625 | 57.852 |
| slow-lane | **20.051** | 27.152 | 47.625 | 61.688 |
| disconnect | **20.469** | 25.977 | 47.625 | 55.934 |
| busy | 16.375 | **12.840** | 47.625 | 57.484 |
| sequential | 14.273 | **12.711** | 47.625 | 53.449 |
| no-validator | **14.500** | 19.398 | 47.625 | 57.656 |
| redirect | **20.508** | 27.840 | 47.625 | 57.488 |
| bt-small | **15.586** | 17.445 | 47.625 | 82.691 |
| bt-medium | 15.383 | **15.320** | 47.625 | 41.602 |
| bt-large | **19.586** | 31.219 | 47.625 | 125.367 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 11.
Outright first places were New Auto 10, aria2-next 10, Mister 0, FluxDown 0.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 20.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.007** | 0.009 | 0.115 | 0.041 |
| lan | 0.124 | 0.134 | 0.153 | **0.106** |
| short | 0.040 | **0.030** | 0.110 | 0.074 |
| per-flow | 0.106 | **0.103** | 0.228 | 0.134 |
| distance | **0.060** | 0.070 | 0.194 | 0.155 |
| shared | 0.215 | 0.156 | 0.191 | **0.103** |
| single | **0.106** | 0.138 | 0.204 | 0.152 |
| limited | **0.095** | 0.114 | 0.255 | 0.115 |
| elastic | 0.576 | **0.292** | 0.456 | 0.419 |
| opens-up | **0.144** | 0.188 | 0.228 | 0.163 |
| staggered | 0.167 | **0.128** | 0.198 | 0.145 |
| slow-lane | **0.100** | 0.119 | 0.149 | 0.147 |
| disconnect | **0.059** | 0.071 | 0.194 | 0.111 |
| busy | **0.043** | 0.141 | 0.130 | 0.089 |
| sequential | 0.099 | **0.079** | 0.187 | 0.087 |
| no-validator | 0.086 | **0.061** | 0.130 | 0.068 |
| redirect | **0.057** | 0.079 | 0.130 | 0.102 |
| bt-small | **0.021** | 0.065 | 0.160 | 0.344 |
| bt-medium | 0.274 | **0.160** | 0.305 | 0.457 |
| bt-large | **0.082** | 0.184 | 0.277 | 0.353 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 11, aria2-next 7, Mister 0, FluxDown 2.
Maglev beat aria2-next in 12, Mister in 18, FluxDown in 14.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 13.02 | 18.12 | 0.38 | 4.77 |
| lan | 64 | 334.55 | 199.00 | 104.39 | 392.64 |
| short | 6 | 16.01 | 11.49 | 9.78 | 10.51 |
| per-flow | 24 | 44.08 | 30.05 | 11.25 | 7.78 |
| distance | 16 | 14.48 | 21.38 | 9.80 | 8.91 |
| shared | 16 | 5.94 | 5.93 | 5.11 | 5.82 |
| single | 12 | 3.94 | 3.96 | 3.30 | 3.90 |
| limited | 16 | 5.92 | 4.54 | 4.41 | 5.19 |
| elastic | 36 | 3.40 | 2.25 | 2.97 | 1.46 |
| opens-up | 24 | 7.58 | 4.19 | 9.12 | 3.94 |
| staggered | 20 | 4.98 | 5.17 | 4.82 | 5.02 |
| slow-lane | 24 | 42.67 | 33.63 | 21.20 | 10.91 |
| disconnect | 16 | 54.05 | 40.18 | 14.16 | 7.25 |
| busy | 12 | 11.60 | 2.65 | 7.34 | 6.57 |
| sequential | 12 | 4.95 | 4.96 | 4.55 | 4.90 |
| no-validator | 12 | 4.96 | 36.09 | 18.91 | 18.06 |
| redirect | 16 | 42.52 | 39.31 | 14.12 | 11.19 |
| bt-small | 4 | 52.84 | 0.78 | 1.96 | 0.75 |
| bt-medium | 16 | 4.36 | 1.99 | 3.17 | 2.99 |
| bt-large | 32 | 197.29 | 6.23 | 15.61 | 6.00 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 12.50 | 2 / 11.50 | 9 | 9.598 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.369 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 11.572 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.581 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.600 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 8 / 5.88 | 2 / 21.90 | 18 | 15.691 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.541 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.41 | 9 / 6.03 | 2 / 21.81 | 18 | 15.499 | True |
| aria2-next | 4 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.64 | 19 | 17.575 | True |
| aria2-next | 5 | 4 / 4.00 | 5 / 4.50 | 6 / 4.81 | 2 / 22.98 | 17 | 16.034 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.16 | 59 | 11.635 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 60 | 12.135 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.23 | 62 | 12.637 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.19 | 59 | 12.114 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.27 | 62 | 12.632 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.619 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.101 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.609 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.167 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.086 | True |
