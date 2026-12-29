# Synthetic engine results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.018 | 0.020 | **0.015** | 0.639 | 0.056 |
| lan | 0.307 | 0.164 | 0.202 | 0.635 | **0.160** |
| short | 2.030 | 0.529 | **0.518** | 0.634 | 0.557 |
| per-flow | 3.037 | 1.289 | **0.792** | 2.115 | 3.083 |
| distance | 1.914 | 1.732 | **0.753** | 1.614 | 1.760 |
| shared | 2.694 | **2.693** | 2.699 | 3.134 | 2.747 |
| single | 3.043 | 4.288 | **3.020** | 3.682 | 3.054 |
| limited | 2.708 | **2.713** | 3.527 | 3.644 | 4.076 |
| elastic | 13.041 | **10.526** | 15.415 | 12.113 | 28.068 |
| opens-up | 5.047 | 4.279 | 4.554 | **3.112** | 6.100 |
| staggered | 4.836 | 4.525 | **3.877** | 4.134 | 3.981 |
| slow-lane | 6.693 | 1.302 | **0.710** | 1.120 | 2.269 |
| disconnect | 1.672 | 0.785 | **0.403** | 1.135 | 2.204 |
| busy | 1.155 | **1.040** | 4.523 | 1.661 | 1.827 |
| sequential | 2.437 | 2.431 | **2.423** | 2.658 | 2.459 |
| no-validator | 2.432 | 2.429 | **0.335** | 0.632 | 0.672 |
| redirect | 1.381 | 0.992 | **0.399** | 1.143 | 1.415 |
| bt-small | 0.085 | **0.071** | 6.035 | 2.051 | 5.331 |
| bt-medium | 3.683 | **3.575** | 9.028 | 5.049 | 5.378 |
| bt-large | 0.219 | **0.231** | 6.030 | 2.050 | 5.349 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 10.
Outright first places were New Auto 7, aria2-next 11, Mister 1, FluxDown 1.
Maglev beat aria2-next in 9, Mister in 14, FluxDown in 16.
Against old Auto, 12 were more than 5% lower and 3 more than 5% higher out of 20.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 14.113 | 14.098 | **12.039** | 47.625 | 61.277 |
| lan | 33.594 | **35.871** | 43.875 | 47.625 | 69.758 |
| short | 14.488 | 16.543 | **16.172** | 47.625 | 57.668 |
| per-flow | 17.613 | **20.270** | 28.094 | 47.625 | 59.816 |
| distance | 16.934 | **18.602** | 29.180 | 47.625 | 59.434 |
| shared | 16.863 | **17.957** | 21.703 | 47.625 | 59.715 |
| single | 16.246 | 15.582 | **13.586** | 47.625 | 57.543 |
| limited | 16.758 | 16.633 | **15.094** | 47.625 | 57.602 |
| elastic | 17.566 | 20.117 | **18.234** | 47.625 | 59.059 |
| opens-up | 17.520 | 18.273 | **15.957** | 47.625 | 57.848 |
| staggered | 17.492 | 16.762 | **16.113** | 47.625 | 59.461 |
| slow-lane | 17.621 | **19.445** | 27.273 | 47.625 | 62.113 |
| disconnect | 17.227 | **18.984** | 27.289 | 47.625 | 57.254 |
| busy | 16.984 | 16.371 | **13.660** | 47.625 | 59.625 |
| sequential | 14.137 | 14.246 | **13.672** | 47.625 | 55.195 |
| no-validator | 14.371 | **14.383** | 19.871 | 47.625 | 59.520 |
| redirect | 16.926 | **19.023** | 28.676 | 47.625 | 59.602 |
| bt-small | 16.629 | **15.938** | 18.086 | 47.625 | 86.098 |
| bt-medium | 15.367 | **15.176** | 15.754 | 47.625 | 41.281 |
| bt-large | 19.605 | **19.531** | 39.648 | 47.625 | 126.098 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 14.
Outright first places were New Auto 11, aria2-next 9, Mister 0, FluxDown 0.
Maglev beat aria2-next in 11, Mister in 20, FluxDown in 20.
Against old Auto, 0 were more than 5% lower and 9 more than 5% higher out of 20.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.009 | **0.008** | 0.009 | 0.128 | 0.045 |
| lan | 0.196 | **0.100** | 0.118 | 0.296 | 0.116 |
| short | 0.077 | 0.036 | **0.024** | 0.113 | 0.063 |
| per-flow | 0.149 | **0.096** | 0.104 | 0.184 | 0.119 |
| distance | 0.084 | 0.106 | **0.066** | 0.161 | 0.112 |
| shared | 0.145 | 0.108 | **0.094** | 0.195 | 0.115 |
| single | 0.113 | 0.121 | **0.087** | 0.200 | 0.088 |
| limited | 0.143 | **0.111** | 0.116 | 0.215 | 0.112 |
| elastic | 0.517 | 0.417 | **0.193** | 0.342 | 0.262 |
| opens-up | 0.252 | 0.177 | 0.151 | 0.231 | **0.146** |
| staggered | 0.166 | 0.173 | 0.136 | 0.204 | **0.115** |
| slow-lane | 0.189 | 0.148 | **0.105** | 0.207 | 0.140 |
| disconnect | 0.072 | 0.095 | **0.083** | 0.152 | 0.110 |
| busy | 0.039 | **0.061** | 0.126 | 0.175 | 0.082 |
| sequential | 0.100 | 0.082 | **0.070** | 0.181 | 0.084 |
| no-validator | 0.101 | 0.086 | **0.069** | 0.139 | 0.084 |
| redirect | 0.099 | 0.106 | 0.101 | 0.142 | **0.080** |
| bt-small | 0.029 | **0.016** | 0.053 | 0.158 | 0.291 |
| bt-medium | 0.223 | 0.178 | **0.172** | 0.258 | 0.269 |
| bt-large | 0.089 | **0.155** | 0.182 | 0.294 | 0.377 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 8.
Outright first places were New Auto 7, aria2-next 10, Mister 0, FluxDown 3.
Maglev beat aria2-next in 7, Mister in 19, FluxDown in 13.
Against old Auto, 12 were more than 5% lower and 6 more than 5% higher out of 20.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 13.59 | 12.44 | 16.56 | 0.39 | 4.49 |
| lan | 64 | 208.47 | 390.01 | 317.46 | 100.71 | 399.25 |
| short | 6 | 2.96 | 11.33 | 11.57 | 9.47 | 10.77 |
| per-flow | 24 | 7.90 | 18.62 | 30.30 | 11.35 | 7.78 |
| distance | 16 | 8.36 | 9.24 | 21.26 | 9.91 | 9.09 |
| shared | 16 | 5.94 | 5.94 | 5.93 | 5.10 | 5.83 |
| single | 12 | 3.94 | 2.80 | 3.97 | 3.26 | 3.93 |
| limited | 16 | 5.91 | 5.90 | 4.54 | 4.39 | 3.93 |
| elastic | 36 | 2.76 | 3.42 | 2.34 | 2.97 | 1.28 |
| opens-up | 24 | 4.76 | 5.61 | 5.27 | 7.71 | 3.93 |
| staggered | 20 | 4.14 | 4.42 | 5.16 | 4.84 | 5.02 |
| slow-lane | 24 | 3.59 | 18.44 | 33.79 | 21.43 | 10.58 |
| disconnect | 16 | 9.57 | 20.39 | 39.72 | 14.10 | 7.26 |
| busy | 12 | 10.39 | 11.53 | 2.65 | 7.23 | 6.57 |
| sequential | 12 | 4.92 | 4.94 | 4.95 | 4.52 | 4.88 |
| no-validator | 12 | 4.93 | 4.94 | 35.87 | 18.98 | 17.87 |
| redirect | 16 | 11.58 | 16.13 | 40.09 | 13.99 | 11.31 |
| bt-small | 4 | 47.17 | 56.58 | 0.66 | 1.95 | 0.75 |
| bt-medium | 16 | 4.34 | 4.48 | 1.77 | 3.17 | 2.98 |
| bt-large | 32 | 146.25 | 138.29 | 5.31 | 15.61 | 5.98 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.00 | 6 | 16.570 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 6.50 | 8 / 8.00 | 2 / 17.50 | 7 | 12.775 | True |
| Old Auto | 3 | 4 / 4.00 | 6 / 6.00 | 8 / 8.00 | 2 / 18.00 | 7 | 13.041 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 12 / 11.00 | 2 / 13.00 | 11 | 11.532 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.370 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.526 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.71 | 18 | 15.226 | True |
| aria2-next | 2 | 4 / 4.00 | 6 / 5.00 | 10 / 6.91 | 2 / 20.47 | 19 | 15.415 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.50 | 11 / 6.84 | 2 / 20.98 | 19 | 16.443 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.20 | 59 | 11.611 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.18 | 60 | 12.113 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.29 | 62 | 12.145 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.068 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.076 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.069 | True |
