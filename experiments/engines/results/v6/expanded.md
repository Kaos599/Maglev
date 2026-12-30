# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0199 | **0.0179** | **0.0179** | 0.6352 | 0.0543 |
| lan | 0.3119 | **0.1674** | 0.2191 | 0.6329 | 0.2066 |
| short | 0.3656 | 2.0267 | **0.5454** | 0.6570 | 0.5738 |
| per-flow | 0.5580 | 1.2900 | **0.8002** | 2.1300 | 3.1085 |
| distance | 1.0904 | 1.7330 | **0.8323** | 1.6398 | 1.7671 |
| shared | 2.6965 | **2.6997** | 2.6999 | 3.1385 | 2.7738 |
| single | 3.1011 | 3.1419 | **3.0225** | 3.6576 | 3.0664 |
| limited | 2.7697 | **2.7139** | 3.1512 | 3.6401 | 3.1308 |
| elastic | 9.4407 | **9.3280** | 16.5314 | 12.5226 | 21.6897 |
| opens-up | 2.8518 | 4.5234 | 5.7226 | **2.6348** | 6.1051 |
| staggered | 3.8199 | 4.4876 | **3.8751** | 4.1361 | 3.9838 |
| slow-lane | 0.5573 | 1.4035 | **0.7115** | 1.1339 | 2.2265 |
| disconnect | 0.2822 | 0.8083 | **0.4001** | 1.1137 | 2.2202 |
| busy | 1.0443 | **1.0383** | 4.0455 | 1.6523 | 1.8245 |
| sequential | 2.4252 | **2.4291** | 2.4306 | 2.6372 | 2.4570 |
| no-validator | 2.4188 | 2.4218 | **0.3289** | 0.6362 | 0.6983 |
| redirect | 0.3694 | 0.8681 | **0.4013** | 1.1404 | 1.4287 |
| bt-small | 0.0800 | **0.0868** | 5.2436 | 2.0604 | 5.3762 |
| bt-medium | 3.5987 | **3.6119** | 8.5375 | 5.0553 | 5.3381 |
| bt-large | 0.2788 | **0.1967** | 5.0639 | 2.0532 | 5.4888 |
| mobile-rtt | 8.4556 | 8.7207 | **8.3363** | 8.6378 | 8.6036 |
| mobile-tail | 0.7439 | 1.8119 | **0.8131** | 1.6374 | 2.9926 |
| recover-limit | 4.6147 | 7.6141 | 6.5594 | **4.6361** | 8.0644 |
| large-fast | 0.3715 | **0.2678** | 0.5910 | 0.6371 | 0.3396 |
| delayed-limit | 4.9405 | 5.7307 | **4.4096** | 6.1440 | 6.4494 |
| edge-redirect | 1.0245 | 2.1690 | **0.6341** | 1.1366 | 1.7475 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 13.
Outright first places were New Auto 10, aria2-next 13, Mister 2, FluxDown 0.
Maglev beat aria2-next in 11, Mister in 16, FluxDown in 20.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 8 cases (lan, limited, elastic, busy, bt-small, bt-medium, bt-large, large-fast).
Against old Auto, 4 were more than 5% lower and 13 more than 5% higher out of 26.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 14.094 | 14.184 | **11.242** | 47.625 | 57.250 |
| lan | 22.801 | **33.918** | 47.016 | 47.625 | 67.504 |
| short | 15.906 | **14.637** | 15.117 | 47.625 | 57.504 |
| per-flow | 24.582 | **20.453** | 27.316 | 47.625 | 59.656 |
| distance | 17.613 | **18.414** | 27.430 | 47.625 | 57.637 |
| shared | 18.281 | **18.113** | 20.945 | 47.625 | 57.645 |
| single | 15.258 | 16.316 | **12.879** | 47.625 | 57.516 |
| limited | 15.406 | 16.738 | **14.422** | 47.625 | 57.723 |
| elastic | 19.844 | 20.266 | **17.527** | 47.625 | 57.258 |
| opens-up | 18.461 | 17.676 | **15.047** | 47.625 | 57.633 |
| staggered | 16.352 | 17.449 | **15.234** | 47.625 | 56.105 |
| slow-lane | 20.410 | **19.848** | 27.129 | 47.625 | 60.074 |
| disconnect | 18.180 | **19.523** | 26.836 | 47.625 | 57.406 |
| busy | 15.957 | 16.691 | **12.719** | 47.625 | 57.484 |
| sequential | 14.410 | 14.516 | **12.844** | 47.625 | 53.445 |
| no-validator | 14.781 | **14.637** | 19.383 | 47.625 | 57.707 |
| redirect | 18.613 | **19.410** | 28.395 | 47.625 | 57.527 |
| bt-small | 16.531 | **15.809** | 17.688 | 47.625 | 81.406 |
| bt-medium | 15.492 | 15.441 | **15.281** | 47.625 | 39.438 |
| bt-large | 19.723 | **19.832** | 35.105 | 47.625 | 125.398 |
| mobile-rtt | 18.211 | 16.934 | **14.973** | 47.625 | 59.250 |
| mobile-tail | 20.234 | **19.348** | 26.332 | 47.625 | 60.289 |
| recover-limit | 17.422 | 15.934 | **14.121** | 47.625 | 57.512 |
| large-fast | 23.402 | **44.949** | 81.996 | 47.625 | 69.656 |
| delayed-limit | 15.703 | 16.160 | **14.008** | 47.625 | 56.375 |
| edge-redirect | 18.164 | **18.531** | 27.199 | 47.625 | 57.621 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 14, aria2-next 12, Mister 0, FluxDown 0.
Maglev beat aria2-next in 14, Mister in 26, FluxDown in 26.
Against old Auto, 4 were more than 5% lower and 6 more than 5% higher out of 26.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.008 | **0.008** | 0.012 | 0.113 | 0.045 |
| lan | 0.205 | **0.083** | 0.154 | 0.161 | 0.131 |
| short | 0.053 | 0.078 | 0.073 | 0.135 | **0.065** |
| per-flow | 0.163 | 0.129 | **0.125** | 0.261 | 0.172 |
| distance | 0.081 | **0.100** | 0.148 | 0.163 | 0.118 |
| shared | 0.245 | **0.123** | 0.157 | 0.220 | 0.198 |
| single | 0.173 | 0.170 | **0.104** | 0.181 | 0.141 |
| limited | 0.189 | 0.165 | 0.181 | 0.274 | **0.152** |
| elastic | 0.470 | 0.380 | **0.339** | 0.387 | 0.400 |
| opens-up | 0.237 | 0.226 | **0.191** | 0.219 | 0.191 |
| staggered | 0.237 | 0.205 | 0.208 | 0.229 | **0.133** |
| slow-lane | 0.100 | 0.110 | **0.102** | 0.190 | 0.177 |
| disconnect | 0.061 | 0.120 | **0.077** | 0.142 | 0.126 |
| busy | 0.062 | **0.093** | 0.120 | 0.207 | 0.106 |
| sequential | 0.124 | 0.131 | 0.119 | 0.203 | **0.106** |
| no-validator | 0.121 | 0.116 | **0.057** | 0.133 | 0.130 |
| redirect | 0.060 | **0.051** | 0.085 | 0.160 | 0.096 |
| bt-small | 0.026 | **0.019** | 0.083 | 0.160 | 0.342 |
| bt-medium | 0.215 | 0.237 | **0.209** | 0.285 | 0.417 |
| bt-large | 0.201 | **0.082** | 0.164 | 0.342 | 0.499 |
| mobile-rtt | 0.325 | 0.295 | 0.173 | 0.269 | **0.173** |
| mobile-tail | 0.108 | 0.172 | 0.169 | 0.208 | **0.152** |
| recover-limit | 0.263 | 0.316 | 0.253 | 0.249 | **0.214** |
| large-fast | 0.236 | **0.131** | 0.334 | 0.207 | 0.240 |
| delayed-limit | 0.233 | 0.259 | 0.213 | 0.304 | **0.167** |
| edge-redirect | 0.083 | 0.122 | **0.071** | 0.215 | 0.110 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 10.
Outright first places were New Auto 9, aria2-next 9, Mister 0, FluxDown 8.
Maglev beat aria2-next in 11, Mister in 23, FluxDown in 15.
Against old Auto, 11 were more than 5% lower and 11 more than 5% higher out of 26.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 12.56 | 13.97 | 13.97 | 0.39 | 4.60 |
| lan | 64 | 205.19 | 382.32 | 292.10 | 101.12 | 309.78 |
| short | 6 | 16.41 | 2.96 | 11.00 | 9.13 | 10.46 |
| per-flow | 24 | 43.01 | 18.60 | 29.99 | 11.27 | 7.72 |
| distance | 16 | 14.67 | 9.23 | 19.22 | 9.76 | 9.05 |
| shared | 16 | 5.93 | 5.93 | 5.93 | 5.10 | 5.77 |
| single | 12 | 3.87 | 3.82 | 3.97 | 3.28 | 3.91 |
| limited | 16 | 5.78 | 5.90 | 5.08 | 4.40 | 5.11 |
| elastic | 36 | 3.81 | 3.86 | 2.18 | 2.87 | 1.66 |
| opens-up | 24 | 8.42 | 5.31 | 4.19 | 9.11 | 3.93 |
| staggered | 20 | 5.24 | 4.46 | 5.16 | 4.84 | 5.02 |
| slow-lane | 24 | 43.06 | 17.10 | 33.73 | 21.17 | 10.78 |
| disconnect | 16 | 56.70 | 19.79 | 39.99 | 14.37 | 7.21 |
| busy | 12 | 11.49 | 11.56 | 2.97 | 7.26 | 6.58 |
| sequential | 12 | 4.95 | 4.94 | 4.94 | 4.55 | 4.88 |
| no-validator | 12 | 4.96 | 4.95 | 36.49 | 18.86 | 17.18 |
| redirect | 16 | 43.31 | 18.43 | 39.87 | 14.03 | 11.20 |
| bt-small | 4 | 50.00 | 46.08 | 0.76 | 1.94 | 0.74 |
| bt-medium | 16 | 4.45 | 4.43 | 1.87 | 3.16 | 3.00 |
| bt-large | 32 | 114.78 | 162.68 | 6.32 | 15.59 | 5.83 |
| mobile-rtt | 16 | 1.89 | 1.83 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 32.26 | 13.25 | 29.52 | 14.66 | 8.02 |
| recover-limit | 24 | 5.20 | 3.15 | 3.66 | 5.18 | 2.98 |
| large-fast | 128 | 344.55 | 477.97 | 216.58 | 200.91 | 376.91 |
| delayed-limit | 24 | 4.86 | 4.19 | 5.44 | 3.91 | 3.72 |
| edge-redirect | 16 | 15.62 | 7.38 | 25.23 | 14.08 | 9.16 |

## Sensitivity to one omitted round

Unique fastest cold-process median across complete cases. Each column drops the same rotation for everyone. Small gaps can change rank. These are diagnostics, not additional runs.

| Omitted round | Auto leads | Complete cases |
| --- | ---: | ---: |
| 1 | 9 | 26 |
| 2 | 9 | 26 |
| 3 | 9 | 26 |
| 4 | 10 | 26 |
| 5 | 9 | 26 |

## HTTP origin diagnostics

Median seconds to cover all offsets from the first body request, median peak simultaneous bodies and median refusals. Excludes setup before the first body request and client-side completion. A missing observation invalidates the cell.

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0002 / 1 / 0 | 0.0006 / 1 / 0 | 0.0004 / 1 / 0 | 0.0002 / 1 / 0 | 0.0002 / 1 / 0 |
| lan | 0.237 / 4 / 0 | 0.084 / 4 / 0 | 0.1138 / 8 / 0 | 0.0969 / 8 / 0 | 0.1125 / 4 / 0 |
| short | 0.3379 / 6 / 0 | 2.001 / 1 / 0 | 0.5051 / 4 / 0 | 0.254 / 8 / 0 | 0.5164 / 4 / 0 |
| per-flow | 0.5141 / 24 / 0 | 1.2577 / 16 / 0 | 0.7567 / 16 / 0 | 1.5046 / 8 / 0 | 3.0501 / 5 / 0 |
| distance | 0.8788 / 16 / 0 | 1.5172 / 12 / 0 | 0.7479 / 16 / 0 | 1.0302 / 8 / 0 | 1.7093 / 4 / 0 |
| shared | 2.6722 / 16 / 0 | 2.6754 / 8 / 0 | 2.6784 / 16 / 0 | 2.6703 / 8 / 0 | 2.7058 / 5 / 0 |
| single | 3.0496 / 1 / 4 | 3.122 / 1 / 4 | 3.0002 / 1 / 7 | 3.0005 / 1 / 21 | 3.0003 / 1 / 3 |
| limited | 2.7183 / 2 / 3 | 2.6949 / 2 / 3 | 3.0896 / 2 / 14 | 3.2286 / 2 / 23 | 3.0612 / 2 / 3 |
| elastic | 9.3647 / 16 / 9 | 9.3109 / 16 / 10 | 16.5063 / 6 / 17 | 11.9296 / 8 / 60 | 21.5686 / 4 / 3 |
| opens-up | 2.8249 / 8 / 4 | 4.5012 / 6 / 2 | 5.7046 / 4 / 14 | 2.4178 / 8 / 8 | 6.0457 / 3 / 2 |
| staggered | 3.7104 / 3 / 2 | 4.41 / 4 / 1 | 3.8572 / 4 / 14 | 3.5162 / 7 / 17 | 3.9386 / 3 / 1 |
| slow-lane | 0.5269 / 24 / 0 | 1.3749 / 10 / 0 | 0.6947 / 16 / 0 | 0.876 / 9 / 0 | 2.1538 / 5 / 0 |
| disconnect | 0.2569 / 16 / 0 | 0.7732 / 10 / 0 | 0.3848 / 16 / 0 | 0.5035 / 8 / 0 | 2.1672 / 4 / 0 |
| busy | 1.0145 / 3 / 1 | 1.0139 / 3 / 1 | 4.0151 / 1 / 1 | 1.3825 / 8 / 1 | 1.7711 / 4 / 1 |
| sequential | 2.4014 / 1 / 0 | 2.4006 / 1 / 0 | 2.4003 / 1 / 0 | 2.4009 / 8 / 0 | 2.4003 / 1 / 0 |
| no-validator | 2.4009 / 1 / 0 | 2.4004 / 1 / 0 | 0.3048 / 8 / 0 | 0.3042 / 8 / 0 | 0.6179 / 4 / 0 |
| redirect | 0.3398 / 16 / 0 | 0.8359 / 12 / 0 | 0.3402 / 16 / 0 | 0.6695 / 8 / 0 | 1.3541 / 4 / 0 |
| mobile-rtt | 8.2692 / 16 / 0 | 8.5363 / 8 / 0 | 8.3061 / 16 / 0 | 8.3045 / 8 / 0 | 8.5481 / 5 / 0 |
| mobile-tail | 0.6319 / 24 / 0 | 1.6928 / 8 / 0 | 0.7952 / 23 / 0 | 1.3073 / 8 / 0 | 2.9376 / 5 / 0 |
| recover-limit | 4.5934 / 6 / 6 | 7.5841 / 2 / 4 | 6.528 / 2 / 15 | 4.141 / 6 / 26 | 8.0003 / 1 / 3 |
| large-fast | 0.2629 / 4 / 0 | 0.1658 / 4 / 0 | 0.2962 / 10 / 0 | 0.1277 / 8 / 0 | 0.2766 / 4 / 0 |
| delayed-limit | 4.7381 / 2 / 3 | 5.5258 / 2 / 3 | 4.3668 / 2 / 14 | 5.8942 / 2 / 32 | 6.3808 / 2 / 3 |
| edge-redirect | 0.7491 / 16 / 0 | 1.9029 / 4 / 0 | 0.5028 / 16 / 0 | 0.8313 / 8 / 0 | 1.5897 / 4 / 0 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.306 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.441 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 12 / 10.50 | 2 / 13.50 | 9 | 10.608 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.081 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.556 | True |
| New Auto | 1 | 4 / 4.00 | 4 / 3.88 | 4 / 4.12 | 2 / 24.00 | 10 | 19.587 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.585 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.328 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.317 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.311 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.64 | 19 | 17.590 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 6 / 4.88 | 2 / 22.81 | 17 | 15.677 | True |
| aria2-next | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.531 | True |
| aria2-next | 4 | 4 / 4.00 | 6 / 5.00 | 10 / 7.06 | 2 / 20.20 | 19 | 16.076 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 15 | 18.551 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.16 | 60 | 12.135 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.16 | 58 | 12.523 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.47 | 63 | 12.616 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.17 | 60 | 12.635 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.19 | 60 | 12.130 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.122 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.28 | 3 | 21.279 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 2.97 | 2 / 25.09 | 3 | 21.690 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.075 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.089 | True |
