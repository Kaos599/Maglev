# Field workload results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.463 | **8.334** | 8.634 | 8.705 |
| mobile-tail | 1.009 | **0.816** | 1.631 | 3.035 |
| recover-limit | 7.446 | 6.555 | **4.615** | 8.054 |
| large-fast | **0.305** | 0.541 | 0.622 | 0.361 |
| delayed-limit | 7.984 | **4.388** | 6.655 | 6.462 |
| edge-redirect | 1.015 | **0.638** | 1.160 | 1.738 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 1, aria2-next 4, Mister 1, FluxDown 0.
Maglev beat aria2-next in 1, Mister in 4, FluxDown in 5.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 0 cases (none).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 17.645 | **14.754** | 47.625 | 57.465 |
| mobile-tail | **20.000** | 26.527 | 47.625 | 59.438 |
| recover-limit | 15.383 | **14.414** | 47.625 | 57.590 |
| large-fast | **46.766** | 71.301 | 47.625 | 71.770 |
| delayed-limit | 15.941 | **14.027** | 47.625 | 57.688 |
| edge-redirect | **19.340** | 27.461 | 47.625 | 57.688 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.349 | **0.116** | 0.285 | 0.265 |
| mobile-tail | 0.189 | **0.154** | 0.239 | 0.212 |
| recover-limit | 0.424 | 0.296 | 0.299 | **0.203** |
| large-fast | **0.177** | 0.243 | 0.340 | 0.234 |
| delayed-limit | 0.346 | 0.207 | 0.350 | **0.192** |
| edge-redirect | **0.051** | 0.075 | 0.147 | 0.127 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 2, aria2-next 2, Mister 0, FluxDown 2.
Maglev beat aria2-next in 2, Mister in 4, FluxDown in 3.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.89 | 1.92 | 1.85 | 1.84 |
| mobile-tail | 24 | 23.78 | 29.42 | 14.72 | 7.91 |
| recover-limit | 24 | 3.22 | 3.66 | 5.20 | 2.98 |
| large-fast | 128 | 419.81 | 236.60 | 205.85 | 354.57 |
| delayed-limit | 24 | 3.01 | 5.47 | 3.61 | 3.71 |
| edge-redirect | 16 | 15.77 | 25.09 | 13.80 | 9.21 |
