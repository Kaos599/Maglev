# Synthetic engine results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.015 | 0.018 | **0.015** | 0.630 | 0.057 |
| lan | 0.180 | **0.124** | 0.274 | 0.634 | 0.174 |
| short | 0.367 | **0.415** | 0.538 | 0.637 | 0.570 |
| per-flow | 0.575 | **0.537** | 0.801 | 2.134 | 3.085 |
| distance | 1.090 | 1.102 | **0.753** | 1.679 | 1.773 |
| shared | 2.694 | **2.696** | 2.699 | 3.158 | 2.763 |
| single | 3.140 | 3.157 | **3.018** | 3.658 | 3.076 |
| limited | 2.756 | **2.716** | 2.957 | 4.135 | 4.088 |
| elastic | 9.596 | **9.737** | 17.149 | 12.188 | 24.707 |
| opens-up | 2.953 | **2.997** | 5.778 | 3.115 | 6.095 |
| staggered | 4.096 | **3.697** | 3.873 | 4.155 | 3.999 |
| slow-lane | 0.556 | **0.595** | 0.716 | 1.129 | 2.277 |
| disconnect | 0.283 | **0.279** | 0.397 | 1.160 | 2.218 |
| busy | 1.109 | **1.046** | 4.114 | 1.663 | 1.831 |
| sequential | 2.436 | **2.425** | 2.460 | 2.656 | 2.458 |
| no-validator | 2.419 | 2.418 | **0.326** | 0.636 | 0.668 |
| redirect | 0.370 | **0.368** | 0.395 | 1.121 | 1.418 |
| bt-small | 0.075 | **0.091** | 6.037 | 2.039 | 5.366 |
| bt-medium | 3.931 | **3.695** | 8.538 | 5.064 | 5.409 |
| bt-large | 0.173 | **0.146** | 5.173 | 2.053 | 5.363 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 17.
Outright first places were New Auto 16, aria2-next 4, Mister 0, FluxDown 0.
Maglev beat aria2-next in 16, Mister in 19, FluxDown in 18.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 12 cases (lan, short, per-flow, limited, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large).
Against old Auto, 6 were more than 5% lower and 4 more than 5% higher out of 20.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 13.402 | 14.102 | **11.305** | 47.625 | 57.355 |
| lan | 21.199 | **22.273** | 49.367 | 47.625 | 66.160 |
| short | 14.906 | 16.172 | **15.191** | 47.625 | 57.613 |
| per-flow | 22.586 | **20.453** | 27.371 | 47.625 | 57.945 |
| distance | 17.051 | **17.707** | 28.293 | 47.625 | 57.812 |
| shared | 17.703 | **18.430** | 21.242 | 47.625 | 57.621 |
| single | 14.219 | 15.219 | **12.938** | 47.625 | 57.148 |
| limited | 14.914 | 15.617 | **14.395** | 47.625 | 57.836 |
| elastic | 19.383 | 20.059 | **16.906** | 47.625 | 57.848 |
| opens-up | 17.359 | 18.113 | **15.031** | 47.625 | 57.359 |
| staggered | 16.012 | 15.918 | **15.250** | 47.625 | 59.809 |
| slow-lane | 19.781 | **20.398** | 27.031 | 47.625 | 61.945 |
| disconnect | 17.926 | **18.219** | 27.352 | 47.625 | 57.406 |
| busy | 15.348 | 15.516 | **12.828** | 47.625 | 57.719 |
| sequential | 13.859 | 14.406 | **12.781** | 47.625 | 54.938 |
| no-validator | 13.801 | **14.637** | 19.273 | 47.625 | 57.883 |
| redirect | 17.824 | **18.352** | 28.113 | 47.625 | 57.805 |
| bt-small | 14.992 | **16.227** | 18.188 | 47.625 | 83.375 |
| bt-medium | 14.547 | 15.480 | **15.332** | 47.625 | 39.875 |
| bt-large | 18.828 | **19.570** | 34.688 | 47.625 | 123.250 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 10, aria2-next 10, Mister 0, FluxDown 0.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 20.
Against old Auto, 1 were more than 5% lower and 7 more than 5% higher out of 20.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.007 | **0.007** | 0.008 | 0.100 | 0.049 |
| lan | 0.099 | **0.060** | 0.150 | 0.157 | 0.106 |
| short | 0.025 | 0.098 | **0.050** | 0.136 | 0.062 |
| per-flow | 0.133 | **0.050** | 0.134 | 0.283 | 0.148 |
| distance | 0.060 | 0.091 | **0.077** | 0.199 | 0.145 |
| shared | 0.170 | 0.151 | **0.139** | 0.228 | 0.179 |
| single | 0.195 | 0.159 | 0.128 | 0.236 | **0.121** |
| limited | 0.218 | 0.145 | 0.143 | 0.221 | **0.138** |
| elastic | 0.604 | 0.473 | **0.373** | 0.431 | 0.478 |
| opens-up | 0.296 | **0.214** | 0.249 | 0.253 | 0.216 |
| staggered | 0.207 | 0.171 | 0.153 | 0.243 | **0.142** |
| slow-lane | 0.084 | **0.091** | 0.123 | 0.167 | 0.212 |
| disconnect | 0.075 | **0.032** | 0.089 | 0.192 | 0.120 |
| busy | 0.149 | **0.050** | 0.148 | 0.197 | 0.075 |
| sequential | 0.150 | 0.099 | 0.124 | 0.319 | **0.096** |
| no-validator | 0.126 | 0.133 | **0.045** | 0.134 | 0.074 |
| redirect | 0.053 | **0.041** | 0.074 | 0.199 | 0.098 |
| bt-small | 0.019 | **0.019** | 0.064 | 0.171 | 0.341 |
| bt-medium | 0.316 | 0.248 | **0.154** | 0.395 | 0.353 |
| bt-large | 0.078 | **0.077** | 0.143 | 0.310 | 0.446 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 11.
Outright first places were New Auto 10, aria2-next 6, Mister 0, FluxDown 4.
Maglev beat aria2-next in 11, Mister in 19, FluxDown in 14.
Against old Auto, 13 were more than 5% lower and 4 more than 5% higher out of 20.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 16.13 | 13.74 | 16.78 | 0.40 | 4.41 |
| lan | 64 | 354.96 | 516.96 | 233.32 | 100.93 | 366.97 |
| short | 6 | 16.36 | 14.44 | 11.15 | 9.43 | 10.53 |
| per-flow | 24 | 41.77 | 44.68 | 29.96 | 11.25 | 7.78 |
| distance | 16 | 14.68 | 14.52 | 21.24 | 9.53 | 9.02 |
| shared | 16 | 5.94 | 5.93 | 5.93 | 5.07 | 5.79 |
| single | 12 | 3.82 | 3.80 | 3.98 | 3.28 | 3.90 |
| limited | 16 | 5.80 | 5.89 | 5.41 | 3.87 | 3.91 |
| elastic | 36 | 3.75 | 3.70 | 2.10 | 2.95 | 1.46 |
| opens-up | 24 | 8.13 | 8.01 | 4.15 | 7.70 | 3.94 |
| staggered | 20 | 4.88 | 5.41 | 5.16 | 4.81 | 5.00 |
| slow-lane | 24 | 43.14 | 40.34 | 33.54 | 21.27 | 10.54 |
| disconnect | 16 | 56.48 | 57.39 | 40.32 | 13.80 | 7.21 |
| busy | 12 | 10.82 | 11.48 | 2.92 | 7.22 | 6.55 |
| sequential | 12 | 4.93 | 4.95 | 4.88 | 4.52 | 4.88 |
| no-validator | 12 | 4.96 | 4.96 | 36.80 | 18.87 | 17.96 |
| redirect | 16 | 43.22 | 43.50 | 40.49 | 14.28 | 11.29 |
| bt-small | 4 | 53.55 | 44.10 | 0.66 | 1.96 | 0.75 |
| bt-medium | 16 | 4.07 | 4.33 | 1.87 | 3.16 | 2.96 |
| bt-large | 32 | 185.08 | 219.03 | 6.19 | 15.59 | 5.97 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 7.31 | 12 / 10.94 | 2 / 13.75 | 9 | 10.811 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 12.66 | 2 / 11.34 | 10 | 9.545 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.511 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 7.88 | 16 / 13.00 | 2 / 11.12 | 10 | 9.596 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 12.97 | 2 / 11.03 | 10 | 10.523 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 11 | 10.062 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 7.59 | 16 / 12.66 | 2 / 11.75 | 9 | 9.737 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 12 / 11.00 | 2 / 13.00 | 10 | 10.621 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.351 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.349 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 12 / 7.56 | 2 / 20.21 | 20 | 14.883 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 6 / 5.03 | 2 / 22.64 | 17 | 15.877 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 3.88 | 7 / 5.88 | 2 / 22.96 | 16 | 18.477 | True |
| aria2-next | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 16 | 17.149 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 16 | 18.552 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.14 | 60 | 12.188 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.27 | 68 | 13.155 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.24 | 61 | 12.634 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.22 | 60 | 12.115 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.20 | 60 | 12.153 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.104 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.158 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 3 | 24.707 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.080 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.25 | 3 | 21.269 | True |
