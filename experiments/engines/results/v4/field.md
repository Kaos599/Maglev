# Field workload results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.449 | 8.442 | **8.336** | 8.645 | 8.622 |
| mobile-tail | 0.766 | **0.749** | 0.840 | 1.638 | 3.000 |
| recover-limit | 4.620 | **4.437** | 6.530 | 4.632 | 8.059 |
| large-fast | 0.426 | **0.237** | 0.570 | 0.634 | 0.266 |
| delayed-limit | 4.957 | **4.947** | 6.197 | 6.135 | 6.431 |
| edge-redirect | 1.022 | 1.030 | **0.651** | 1.135 | 1.767 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 5.
Outright first places were New Auto 4, aria2-next 2, Mister 0, FluxDown 0.
Maglev beat aria2-next in 4, Mister in 6, FluxDown in 6.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 3 cases (mobile-tail, large-fast, delayed-limit).
Against old Auto, 1 were more than 5% lower and 0 more than 5% higher out of 6.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 17.438 | 17.797 | **14.738** | 47.625 | 57.898 |
| mobile-tail | 19.309 | **19.922** | 26.660 | 47.625 | 59.438 |
| recover-limit | 16.496 | 16.832 | **14.215** | 47.625 | 55.984 |
| large-fast | 23.109 | **23.707** | 79.215 | 52.449 | 69.793 |
| delayed-limit | 14.914 | 15.703 | **14.336** | 47.625 | 57.801 |
| edge-redirect | 18.641 | **17.930** | 26.898 | 47.625 | 57.871 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.
Against old Auto, 0 were more than 5% lower and 1 more than 5% higher out of 6.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.413 | 0.300 | **0.189** | 0.277 | 0.226 |
| mobile-tail | 0.131 | **0.074** | 0.139 | 0.259 | 0.201 |
| recover-limit | 0.281 | 0.251 | 0.226 | 0.231 | **0.220** |
| large-fast | 0.308 | **0.122** | 0.339 | 0.257 | 0.188 |
| delayed-limit | 0.311 | 0.309 | 0.242 | 0.285 | **0.217** |
| edge-redirect | 0.059 | 0.101 | **0.091** | 0.145 | 0.134 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 2, aria2-next 2, Mister 0, FluxDown 2.
Maglev beat aria2-next in 2, Mister in 3, FluxDown in 3.
Against old Auto, 4 were more than 5% lower and 1 more than 5% higher out of 6.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.89 | 1.90 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 31.32 | 32.06 | 28.57 | 14.65 | 8.00 |
| recover-limit | 24 | 5.20 | 5.41 | 3.68 | 5.18 | 2.98 |
| large-fast | 128 | 300.75 | 538.95 | 224.60 | 201.92 | 481.75 |
| delayed-limit | 24 | 4.84 | 4.85 | 3.87 | 3.91 | 3.73 |
| edge-redirect | 16 | 15.65 | 15.53 | 24.57 | 14.10 | 9.06 |
