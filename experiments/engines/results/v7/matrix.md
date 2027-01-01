# Synthetic engine results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.016 | 0.013 | **0.013** | 0.615 | 0.060 |
| lan | 0.240 | **0.159** | 0.375 | 0.613 | 0.209 |
| short | 2.023 | 2.024 | **0.526** | 0.614 | 0.561 |
| per-flow | 1.297 | 1.295 | **0.791** | 2.114 | 3.084 |
| distance | 1.724 | 1.727 | **0.754** | 1.633 | 1.758 |
| shared | 2.699 | **2.690** | 2.698 | 3.137 | 2.748 |
| single | 3.044 | 3.048 | **3.017** | 3.634 | 3.055 |
| limited | 2.746 | 2.735 | **2.690** | 3.165 | 4.077 |
| elastic | 10.038 | **9.348** | 16.525 | 12.131 | 24.623 |
| opens-up | 4.521 | 4.278 | 5.718 | **3.131** | 6.096 |
| staggered | 4.458 | 4.463 | **3.871** | 4.130 | 4.009 |
| slow-lane | 1.309 | 1.300 | **0.711** | 1.132 | 2.264 |
| disconnect | 0.780 | 0.787 | **0.398** | 1.114 | 2.213 |
| busy | 1.033 | **1.030** | 4.519 | 1.653 | 1.821 |
| sequential | 2.422 | 2.425 | **2.423** | 2.619 | 2.454 |
| no-validator | 2.421 | 2.418 | **0.329** | 0.653 | 0.681 |
| redirect | 0.879 | 0.865 | **0.396** | 1.114 | 1.420 |
| bt-small | 0.068 | **0.071** | 6.032 | 2.030 | 5.362 |
| bt-medium | 3.500 | **3.530** | 9.034 | 5.045 | 5.331 |
| bt-large | 0.150 | **0.155** | 6.029 | 2.051 | 5.372 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 11.
Outright first places were New Auto 7, aria2-next 12, Mister 1, FluxDown 0.
Maglev beat aria2-next in 8, Mister in 14, FluxDown in 17.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 6 cases (lan, elastic, busy, bt-small, bt-medium, bt-large).
Against old Auto, 4 were more than 5% lower and 0 more than 5% higher out of 20.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 14.172 | 14.078 | **12.156** | 47.625 | 57.332 |
| lan | 34.445 | **34.422** | 52.520 | 49.891 | 69.762 |
| short | 14.328 | **14.391** | 15.883 | 47.625 | 55.812 |
| per-flow | 20.531 | **20.328** | 28.262 | 47.625 | 59.754 |
| distance | 18.988 | **18.664** | 29.227 | 47.625 | 57.648 |
| shared | 18.445 | **18.070** | 22.340 | 47.625 | 57.570 |
| single | 15.863 | 15.824 | **13.879** | 47.625 | 57.656 |
| limited | 16.402 | 16.844 | **15.258** | 47.625 | 57.777 |
| elastic | 19.902 | 20.125 | **18.402** | 47.625 | 57.312 |
| opens-up | 17.484 | 17.664 | **15.539** | 47.625 | 57.676 |
| staggered | 17.539 | 17.492 | **16.129** | 47.625 | 59.168 |
| slow-lane | 19.492 | **18.941** | 27.656 | 47.625 | 61.707 |
| disconnect | 19.270 | **19.414** | 27.039 | 47.625 | 57.562 |
| busy | 16.594 | 16.805 | **13.582** | 47.625 | 57.602 |
| sequential | 14.457 | 14.391 | **13.672** | 47.625 | 53.391 |
| no-validator | 14.555 | **14.434** | 20.109 | 47.625 | 57.738 |
| redirect | 19.406 | **19.066** | 29.094 | 47.625 | 57.734 |
| bt-small | 15.836 | **16.367** | 18.281 | 47.625 | 81.551 |
| bt-medium | 15.309 | **15.488** | 15.809 | 47.625 | 40.160 |
| bt-large | 19.699 | **19.602** | 35.520 | 47.625 | 122.543 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 12, aria2-next 8, Mister 0, FluxDown 0.
Maglev beat aria2-next in 12, Mister in 20, FluxDown in 20.
Against old Auto, 0 were more than 5% lower and 0 more than 5% higher out of 20.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.007 | 0.007 | **0.007** | 0.101 | 0.046 |
| lan | 0.161 | **0.074** | 0.193 | 0.262 | 0.152 |
| short | 0.066 | 0.062 | **0.033** | 0.123 | 0.062 |
| per-flow | 0.117 | **0.074** | 0.127 | 0.172 | 0.112 |
| distance | 0.081 | **0.080** | 0.085 | 0.166 | 0.102 |
| shared | 0.111 | **0.110** | 0.115 | 0.199 | 0.124 |
| single | 0.115 | 0.104 | **0.081** | 0.171 | 0.105 |
| limited | 0.105 | 0.103 | **0.089** | 0.199 | 0.115 |
| elastic | 0.304 | 0.290 | **0.218** | 0.272 | 0.279 |
| opens-up | 0.168 | **0.142** | 0.163 | 0.211 | 0.156 |
| staggered | 0.151 | 0.144 | **0.115** | 0.208 | 0.138 |
| slow-lane | 0.113 | **0.072** | 0.101 | 0.157 | 0.135 |
| disconnect | 0.087 | **0.076** | 0.080 | 0.142 | 0.101 |
| busy | 0.049 | **0.042** | 0.080 | 0.154 | 0.089 |
| sequential | 0.086 | 0.095 | **0.088** | 0.172 | 0.099 |
| no-validator | 0.091 | 0.074 | **0.064** | 0.159 | 0.094 |
| redirect | 0.087 | **0.055** | 0.081 | 0.136 | 0.085 |
| bt-small | 0.018 | **0.019** | 0.048 | 0.131 | 0.333 |
| bt-medium | 0.159 | 0.180 | **0.170** | 0.251 | 0.291 |
| bt-large | 0.078 | **0.075** | 0.196 | 0.268 | 0.382 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 11, aria2-next 9, Mister 0, FluxDown 0.
Maglev beat aria2-next in 11, Mister in 19, FluxDown in 18.
Against old Auto, 10 were more than 5% lower and 3 more than 5% higher out of 20.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 15.92 | 18.80 | 19.38 | 0.41 | 4.19 |
| lan | 64 | 266.22 | 403.53 | 170.53 | 104.46 | 306.81 |
| short | 6 | 2.97 | 2.96 | 11.42 | 9.77 | 10.69 |
| per-flow | 24 | 18.50 | 18.53 | 30.35 | 11.35 | 7.78 |
| distance | 16 | 9.28 | 9.26 | 21.22 | 9.80 | 9.10 |
| shared | 16 | 5.93 | 5.95 | 5.93 | 5.10 | 5.82 |
| single | 12 | 3.94 | 3.94 | 3.98 | 3.30 | 3.93 |
| limited | 16 | 5.83 | 5.85 | 5.95 | 5.06 | 3.92 |
| elastic | 36 | 3.59 | 3.85 | 2.18 | 2.97 | 1.46 |
| opens-up | 24 | 5.31 | 5.61 | 4.20 | 7.67 | 3.94 |
| staggered | 20 | 4.49 | 4.48 | 5.17 | 4.84 | 4.99 |
| slow-lane | 24 | 18.34 | 18.47 | 33.77 | 21.20 | 10.60 |
| disconnect | 16 | 20.51 | 20.33 | 40.16 | 14.36 | 7.23 |
| busy | 12 | 11.62 | 11.65 | 2.66 | 7.26 | 6.59 |
| sequential | 12 | 4.95 | 4.95 | 4.95 | 4.58 | 4.89 |
| no-validator | 12 | 4.96 | 4.96 | 36.47 | 18.37 | 17.62 |
| redirect | 16 | 18.19 | 18.49 | 40.40 | 14.36 | 11.27 |
| bt-small | 4 | 58.65 | 56.18 | 0.66 | 1.97 | 0.75 |
| bt-medium | 16 | 4.57 | 4.53 | 1.77 | 3.17 | 3.00 |
| bt-large | 32 | 213.76 | 206.19 | 5.31 | 15.60 | 5.96 |

## HTTP origin diagnostics

Median seconds to cover all offsets from the first body request, median peak simultaneous bodies and median refusals. Excludes setup before the first body request and client-side completion. A missing observation invalidates the cell.

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0001 / 1 / 0 | 0.0003 / 1 / 0 | 0.0002 / 1 / 0 | 0.0002 / 1 / 0 | 0.0002 / 1 / 0 |
| lan | 0.1674 / 4 / 0 | 0.0783 / 4 / 0 | 0.2473 / 10 / 0 | 0.1696 / 8 / 0 | 0.1139 / 4 / 0 |
| short | 2.0009 / 1 / 0 | 2.0005 / 1 / 0 | 0.503 / 4 / 0 | 0.2541 / 8 / 0 | 0.5161 / 4 / 0 |
| per-flow | 1.2582 / 16 / 0 | 1.2551 / 16 / 0 | 0.7572 / 16 / 0 | 1.5039 / 8 / 0 | 3.0375 / 5 / 0 |
| distance | 1.5174 / 12 / 0 | 1.5171 / 12 / 0 | 0.7011 / 16 / 0 | 1.0317 / 8 / 0 | 1.7104 / 4 / 0 |
| shared | 2.6708 / 8 / 0 | 2.6701 / 8 / 0 | 2.6741 / 16 / 0 | 2.6698 / 8 / 0 | 2.7021 / 5 / 0 |
| single | 3.0193 / 1 / 4 | 3.0243 / 1 / 4 | 3.0002 / 1 / 7 | 3.0002 / 1 / 21 | 3.0002 / 1 / 3 |
| limited | 2.7222 / 2 / 2 | 2.6958 / 2 / 2 | 2.6738 / 2 / 14 | 2.9322 / 2 / 19 | 4.016 / 2 / 3 |
| elastic | 10.0191 / 16 / 9 | 9.3269 / 16 / 9 | 16.5079 / 9 / 19 | 11.825 / 8 / 60 | 24.572 / 4 / 3 |
| opens-up | 4.5022 / 6 / 2 | 4.2535 / 6 / 2 | 5.7049 / 4 / 14 | 2.4573 / 8 / 8 | 6.0484 / 3 / 2 |
| staggered | 4.3578 / 4 / 1 | 4.3582 / 4 / 1 | 3.8579 / 4 / 14 | 3.5291 / 7 / 17 | 3.9576 / 3 / 1 |
| slow-lane | 1.2688 / 11 / 0 | 1.269 / 12 / 0 | 0.6947 / 16 / 0 | 0.8736 / 9 / 0 | 2.2225 / 5 / 0 |
| disconnect | 0.7533 / 11 / 0 | 0.7539 / 11 / 0 | 0.3833 / 16 / 0 | 0.5037 / 8 / 0 | 2.1625 / 4 / 0 |
| busy | 1.0059 / 3 / 1 | 1.005 / 3 / 1 | 4.5014 / 1 / 1 | 1.3804 / 8 / 1 | 1.7716 / 4 / 1 |
| sequential | 2.4005 / 1 / 0 | 2.4015 / 1 / 0 | 2.403 / 1 / 0 | 2.4003 / 8 / 0 | 2.4013 / 1 / 0 |
| no-validator | 2.4005 / 1 / 0 | 2.4002 / 1 / 0 | 0.3044 / 8 / 0 | 0.3035 / 8 / 0 | 0.6199 / 4 / 0 |
| redirect | 0.8384 / 12 / 0 | 0.8374 / 12 / 0 | 0.3424 / 16 / 0 | 0.6705 / 8 / 0 | 1.3514 / 4 / 0 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.553 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.372 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 10.525 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.320 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 11 | 10.038 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.348 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 10.585 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.647 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 12.97 | 2 / 11.03 | 10 | 9.299 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.326 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 9 / 6.41 | 2 / 21.36 | 19 | 14.947 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 11 / 7.34 | 2 / 20.43 | 20 | 14.787 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.64 | 20 | 16.788 | True |
| aria2-next | 4 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.63 | 19 | 16.800 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 16 | 16.525 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 60 | 12.133 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 59 | 12.131 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.23 | 60 | 12.109 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.13 | 58 | 11.611 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 60 | 12.132 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.083 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.671 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.623 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.073 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.098 | True |
