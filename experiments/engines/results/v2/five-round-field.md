# Field workload results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.444 | **8.325** | 8.634 | 8.587 |
| mobile-tail | 0.913 | **0.814** | 1.634 | 2.990 |
| recover-limit | 7.116 | 6.549 | **4.635** | 8.057 |
| large-fast | 0.260 | 0.960 | 0.632 | **0.248** |
| delayed-limit | 6.530 | **5.570** | 6.131 | 6.430 |
| edge-redirect | 1.010 | **0.702** | 1.116 | 1.744 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 0, aria2-next 4, Mister 1, FluxDown 1.
Maglev beat aria2-next in 1, Mister in 4, FluxDown in 4.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 0 cases (none).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 17.965 | **14.836** | 47.625 | 59.008 |
| mobile-tail | **20.090** | 26.582 | 47.625 | 59.301 |
| recover-limit | 15.676 | **13.906** | 47.625 | 57.508 |
| large-fast | **45.766** | 70.875 | 47.625 | 69.641 |
| delayed-limit | 15.867 | **14.434** | 47.625 | 57.629 |
| edge-redirect | **19.176** | 26.672 | 47.625 | 57.484 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.388 | 0.228 | 0.354 | **0.176** |
| mobile-tail | 0.109 | **0.082** | 0.298 | 0.148 |
| recover-limit | 0.377 | 0.264 | 0.258 | **0.234** |
| large-fast | **0.156** | 0.315 | 0.313 | 0.163 |
| delayed-limit | 0.348 | 0.322 | 0.357 | **0.175** |
| edge-redirect | **0.046** | 0.123 | 0.139 | 0.128 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 2, aria2-next 1, Mister 0, FluxDown 3.
Maglev beat aria2-next in 2, Mister in 4, FluxDown in 3.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.89 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 26.28 | 29.47 | 14.69 | 8.03 |
| recover-limit | 24 | 3.37 | 3.66 | 5.18 | 2.98 |
| large-fast | 128 | 492.69 | 133.38 | 202.56 | 515.09 |
| delayed-limit | 24 | 3.68 | 4.31 | 3.91 | 3.73 |
| edge-redirect | 16 | 15.84 | 22.79 | 14.33 | 9.18 |
