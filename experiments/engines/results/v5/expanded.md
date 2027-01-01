# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0155 | 0.0182 | **0.0149** | 0.6301 | 0.0567 |
| lan | 0.1803 | **0.1238** | 0.2743 | 0.6341 | 0.1744 |
| short | 0.3668 | **0.4154** | 0.5383 | 0.6366 | 0.5696 |
| per-flow | 0.5746 | **0.5372** | 0.8011 | 2.1336 | 3.0853 |
| distance | 1.0902 | 1.1022 | **0.7532** | 1.6786 | 1.7731 |
| shared | 2.6936 | **2.6960** | 2.6987 | 3.1575 | 2.7632 |
| single | 3.1397 | 3.1570 | **3.0178** | 3.6582 | 3.0764 |
| limited | 2.7564 | **2.7155** | 2.9571 | 4.1353 | 4.0883 |
| elastic | 9.5961 | **9.7367** | 17.1488 | 12.1880 | 24.7069 |
| opens-up | 2.9527 | **2.9974** | 5.7779 | 3.1150 | 6.0954 |
| staggered | 4.0956 | **3.6971** | 3.8729 | 4.1548 | 3.9988 |
| slow-lane | 0.5563 | **0.5949** | 0.7156 | 1.1286 | 2.2769 |
| disconnect | 0.2833 | **0.2788** | 0.3968 | 1.1596 | 2.2183 |
| busy | 1.1094 | **1.0456** | 4.1145 | 1.6631 | 1.8307 |
| sequential | 2.4359 | **2.4250** | 2.4599 | 2.6563 | 2.4578 |
| no-validator | 2.4193 | 2.4184 | **0.3261** | 0.6358 | 0.6682 |
| redirect | 0.3702 | **0.3678** | 0.3952 | 1.1208 | 1.4177 |
| bt-small | 0.0747 | **0.0907** | 6.0365 | 2.0395 | 5.3660 |
| bt-medium | 3.9311 | **3.6952** | 8.5377 | 5.0638 | 5.4089 |
| bt-large | 0.1729 | **0.1461** | 5.1729 | 2.0531 | 5.3628 |
| mobile-rtt | 8.4491 | 8.4479 | **8.3328** | 8.6377 | 8.6244 |
| mobile-tail | 0.8349 | **0.7518** | 0.8134 | 1.6361 | 3.0019 |
| recover-limit | 4.7115 | **4.6138** | 6.5608 | 4.6359 | 8.0670 |
| large-fast | 0.3278 | **0.2230** | 0.5469 | 0.6614 | 0.3406 |
| delayed-limit | 4.9413 | 4.9451 | **4.3803** | 6.1364 | 6.4233 |
| edge-redirect | 1.0174 | 1.0573 | **0.6367** | 1.1347 | 1.7616 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 21.
Outright first places were New Auto 19, aria2-next 7, Mister 0, FluxDown 0.
Maglev beat aria2-next in 19, Mister in 25, FluxDown in 24.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 14 cases (lan, short, per-flow, limited, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large, mobile-tail, large-fast).
Against old Auto, 8 were more than 5% lower and 4 more than 5% higher out of 26.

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
| mobile-rtt | 17.156 | 17.879 | **15.047** | 47.625 | 58.723 |
| mobile-tail | 19.434 | **19.926** | 26.582 | 47.625 | 60.281 |
| recover-limit | 16.582 | 17.383 | **14.418** | 47.625 | 57.852 |
| large-fast | 22.074 | **23.141** | 75.348 | 47.625 | 69.828 |
| delayed-limit | 14.824 | 15.684 | **14.141** | 47.625 | 57.434 |
| edge-redirect | 17.195 | **18.102** | 27.246 | 47.625 | 57.586 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 13, aria2-next 13, Mister 0, FluxDown 0.
Maglev beat aria2-next in 13, Mister in 26, FluxDown in 26.
Against old Auto, 1 were more than 5% lower and 9 more than 5% higher out of 26.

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
| mobile-rtt | 0.377 | 0.298 | **0.167** | 0.257 | 0.241 |
| mobile-tail | 0.159 | **0.065** | 0.096 | 0.215 | 0.178 |
| recover-limit | 0.299 | 0.246 | 0.296 | 0.261 | **0.219** |
| large-fast | 0.211 | **0.098** | 0.262 | 0.395 | 0.268 |
| delayed-limit | 0.288 | 0.225 | **0.199** | 0.298 | 0.239 |
| edge-redirect | 0.075 | 0.091 | **0.066** | 0.168 | 0.111 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 13.
Outright first places were New Auto 12, aria2-next 9, Mister 0, FluxDown 5.
Maglev beat aria2-next in 14, Mister in 24, FluxDown in 18.
Against old Auto, 18 were more than 5% lower and 5 more than 5% higher out of 26.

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
| mobile-rtt | 16 | 1.89 | 1.89 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 28.75 | 31.92 | 29.51 | 14.67 | 7.99 |
| recover-limit | 24 | 5.09 | 5.20 | 3.66 | 5.18 | 2.98 |
| large-fast | 128 | 390.48 | 573.99 | 234.05 | 193.53 | 375.81 |
| delayed-limit | 24 | 4.86 | 4.85 | 5.48 | 3.91 | 3.74 |
| edge-redirect | 16 | 15.73 | 15.13 | 25.13 | 14.10 | 9.08 |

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
