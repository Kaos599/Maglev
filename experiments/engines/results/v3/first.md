# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.016** | 0.019 | 0.635 | 0.050 |
| lan | 0.196 | 0.356 | 0.632 | **0.139** |
| short | **0.361** | 0.531 | 0.637 | 0.569 |
| per-flow | **0.542** | 0.800 | 2.135 | 3.087 |
| distance | 1.098 | **0.759** | 1.639 | 1.757 |
| shared | **2.690** | 2.697 | 3.131 | 2.749 |
| single | 4.276 | **3.028** | 3.719 | 3.058 |
| limited | 3.386 | 3.189 | 3.647 | **3.141** |
| elastic | **9.319** | 16.029 | 12.433 | 28.064 |
| opens-up | 3.157 | 5.722 | **3.115** | 6.112 |
| staggered | 4.030 | **3.874** | 4.114 | 3.987 |
| slow-lane | **0.558** | 0.711 | 1.134 | 2.214 |
| disconnect | **0.290** | 0.397 | 1.137 | 2.217 |
| busy | **1.034** | 4.043 | 1.655 | 1.850 |
| sequential | 2.426 | **2.418** | 2.631 | 2.453 |
| no-validator | 2.417 | **0.334** | 0.672 | 0.663 |
| redirect | **0.373** | 0.395 | 1.153 | 1.422 |
| bt-small | **0.085** | 6.038 | 2.036 | 5.325 |
| bt-medium | **3.507** | 9.037 | 5.051 | 5.377 |
| bt-large | **0.157** | 5.132 | 2.049 | 5.351 |
| mobile-rtt | 8.443 | **8.331** | 8.639 | 8.574 |
| mobile-tail | **0.751** | 0.809 | 1.659 | 2.997 |
| recover-limit | 4.736 | 6.683 | **4.638** | 8.051 |
| large-fast | 0.277 | 1.020 | 0.632 | **0.247** |
| delayed-limit | 4.957 | 5.293 | 6.617 | **4.853** |
| edge-redirect | 1.017 | **0.640** | 1.141 | 1.748 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 19.
Outright first places were New Auto 13, aria2-next 7, Mister 2, FluxDown 4.
Maglev beat aria2-next in 18, Mister in 22, FluxDown in 19.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 11 cases (short, per-flow, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large, mobile-tail).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 13.992 | **11.305** | 47.625 | 57.641 |
| lan | **22.586** | 31.738 | 47.625 | 65.750 |
| short | 17.605 | **15.035** | 47.625 | 57.496 |
| per-flow | **20.656** | 27.379 | 47.625 | 59.648 |
| distance | **19.301** | 28.246 | 47.625 | 57.781 |
| shared | **19.008** | 20.859 | 47.625 | 57.766 |
| single | 16.156 | **12.879** | 47.625 | 57.531 |
| limited | 16.289 | **14.285** | 47.625 | 57.379 |
| elastic | 19.730 | **16.824** | 47.625 | 57.250 |
| opens-up | 18.051 | **14.965** | 47.625 | 57.703 |
| staggered | 16.246 | **15.219** | 47.625 | 57.246 |
| slow-lane | **20.219** | 26.188 | 47.625 | 61.699 |
| disconnect | **20.414** | 27.242 | 47.625 | 57.523 |
| busy | 16.363 | **12.828** | 47.625 | 57.570 |
| sequential | 14.434 | **12.789** | 47.625 | 55.227 |
| no-validator | **14.488** | 19.070 | 47.625 | 57.637 |
| redirect | **20.344** | 28.004 | 47.625 | 57.703 |
| bt-small | **16.762** | 18.402 | 47.625 | 82.629 |
| bt-medium | **15.242** | 15.410 | 47.625 | 39.652 |
| bt-large | **19.656** | 27.941 | 47.625 | 124.934 |
| mobile-rtt | 18.043 | **14.676** | 47.625 | 57.855 |
| mobile-tail | **19.965** | 26.457 | 47.625 | 57.969 |
| recover-limit | 17.402 | **14.164** | 47.625 | 57.625 |
| large-fast | **22.895** | 77.672 | 47.625 | 67.719 |
| delayed-limit | 15.879 | **14.031** | 47.625 | 57.355 |
| edge-redirect | **19.965** | 27.152 | 47.625 | 57.559 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 14.
Outright first places were New Auto 14, aria2-next 12, Mister 0, FluxDown 0.
Maglev beat aria2-next in 14, Mister in 26, FluxDown in 26.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.008** | 0.009 | 0.110 | 0.041 |
| lan | 0.137 | 0.116 | 0.154 | **0.091** |
| short | **0.025** | 0.037 | 0.135 | 0.064 |
| per-flow | **0.102** | 0.112 | 0.241 | 0.137 |
| distance | 0.104 | **0.085** | 0.173 | 0.086 |
| shared | 0.189 | 0.123 | 0.218 | **0.104** |
| single | 0.174 | 0.101 | 0.173 | **0.096** |
| limited | 0.173 | 0.148 | 0.220 | **0.113** |
| elastic | 0.312 | 0.290 | 0.373 | **0.267** |
| opens-up | 0.180 | 0.203 | 0.243 | **0.163** |
| staggered | 0.191 | 0.175 | 0.247 | **0.142** |
| slow-lane | 0.098 | **0.080** | 0.213 | 0.112 |
| disconnect | **0.066** | 0.067 | 0.151 | 0.096 |
| busy | **0.069** | 0.132 | 0.163 | 0.107 |
| sequential | **0.091** | 0.091 | 0.178 | 0.093 |
| no-validator | 0.089 | 0.066 | 0.157 | **0.064** |
| redirect | **0.052** | 0.086 | 0.178 | 0.099 |
| bt-small | **0.021** | 0.045 | 0.136 | 0.272 |
| bt-medium | 0.201 | **0.157** | 0.304 | 0.347 |
| bt-large | **0.086** | 0.178 | 0.189 | 0.356 |
| mobile-rtt | 0.400 | 0.135 | 0.275 | **0.124** |
| mobile-tail | **0.059** | 0.093 | 0.252 | 0.156 |
| recover-limit | 0.324 | 0.277 | 0.214 | **0.188** |
| large-fast | **0.130** | 0.390 | 0.213 | 0.168 |
| delayed-limit | 0.317 | 0.244 | 0.227 | **0.136** |
| edge-redirect | 0.119 | **0.083** | 0.162 | 0.088 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 11.
Outright first places were New Auto 11, aria2-next 4, Mister 0, FluxDown 11.
Maglev beat aria2-next in 12, Mister in 22, FluxDown in 13.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 15.43 | 13.23 | 0.39 | 4.96 |
| lan | 64 | 326.70 | 179.57 | 101.20 | 461.43 |
| short | 6 | 16.63 | 11.30 | 9.42 | 10.55 |
| per-flow | 24 | 44.28 | 30.02 | 11.24 | 7.77 |
| distance | 16 | 14.57 | 21.07 | 9.76 | 9.11 |
| shared | 16 | 5.95 | 5.93 | 5.11 | 5.82 |
| single | 12 | 2.81 | 3.96 | 3.23 | 3.92 |
| limited | 16 | 4.73 | 5.02 | 4.39 | 5.09 |
| elastic | 36 | 3.86 | 2.25 | 2.90 | 1.28 |
| opens-up | 24 | 7.60 | 4.19 | 7.70 | 3.93 |
| staggered | 20 | 4.96 | 5.16 | 4.86 | 5.02 |
| slow-lane | 24 | 43.04 | 33.76 | 21.17 | 10.84 |
| disconnect | 16 | 55.10 | 40.31 | 14.07 | 7.22 |
| busy | 12 | 11.60 | 2.97 | 7.25 | 6.49 |
| sequential | 12 | 4.95 | 4.96 | 4.56 | 4.89 |
| no-validator | 12 | 4.97 | 35.94 | 17.86 | 18.11 |
| redirect | 16 | 42.87 | 40.53 | 13.88 | 11.25 |
| bt-small | 4 | 46.95 | 0.66 | 1.96 | 0.75 |
| bt-medium | 16 | 4.56 | 1.77 | 3.17 | 2.98 |
| bt-large | 32 | 204.21 | 6.24 | 15.62 | 5.98 |
| mobile-rtt | 16 | 1.90 | 1.92 | 1.85 | 1.87 |
| mobile-tail | 24 | 31.95 | 29.67 | 14.47 | 8.01 |
| recover-limit | 24 | 5.07 | 3.59 | 5.17 | 2.98 |
| large-fast | 128 | 462.59 | 125.49 | 202.56 | 518.43 |
| delayed-limit | 24 | 4.84 | 4.53 | 3.63 | 4.95 |
| edge-redirect | 16 | 15.73 | 24.99 | 14.02 | 9.15 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.310 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 7.75 | 16 / 13.00 | 2 / 11.25 | 9 | 9.395 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.326 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.319 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.291 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.68 | 18 | 15.817 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.538 | True |
| aria2-next | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 16 | 16.029 | True |
| aria2-next | 4 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.66 | 18 | 15.579 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.543 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 62 | 12.433 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.22 | 60 | 12.137 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.22 | 60 | 12.133 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.22 | 61 | 12.642 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.30 | 62 | 12.635 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.088 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.078 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.074 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.084 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.064 | True |
