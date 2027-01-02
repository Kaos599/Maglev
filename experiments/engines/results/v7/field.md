# Field workload results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.689 | 8.702 | **8.336** | 8.656 | 8.592 |
| mobile-tail | 1.806 | 1.800 | **0.810** | 1.630 | 2.985 |
| recover-limit | 7.577 | 7.780 | 6.524 | **4.658** | 8.063 |
| large-fast | 0.502 | 0.268 | 0.604 | 0.614 | **0.249** |
| delayed-limit | 5.676 | 5.661 | **4.380** | 6.158 | 6.433 |
| edge-redirect | 1.707 | 1.677 | **0.642** | 1.134 | 1.745 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 1.
Outright first places were New Auto 0, aria2-next 4, Mister 1, FluxDown 1.
Maglev beat aria2-next in 1, Mister in 2, FluxDown in 4.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 0 cases (none).
Against old Auto, 1 were more than 5% lower and 0 more than 5% higher out of 6.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16.680 | 16.492 | **15.695** | 47.625 | 59.152 |
| mobile-tail | 19.191 | **18.863** | 27.586 | 47.625 | 58.996 |
| recover-limit | 15.844 | 16.027 | **15.000** | 47.625 | 57.703 |
| large-fast | 45.387 | 48.906 | 84.008 | **47.625** | 69.668 |
| delayed-limit | 16.219 | 16.574 | **15.117** | 47.625 | 57.375 |
| edge-redirect | 18.395 | **19.898** | 27.969 | 47.625 | 57.727 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 2, aria2-next 3, Mister 1, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 5, FluxDown in 6.
Against old Auto, 0 were more than 5% lower and 2 more than 5% higher out of 6.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.228 | 0.265 | **0.105** | 0.242 | 0.156 |
| mobile-tail | 0.157 | **0.112** | 0.112 | 0.167 | 0.152 |
| recover-limit | 0.281 | 0.259 | **0.173** | 0.251 | 0.197 |
| large-fast | 0.316 | **0.159** | 0.316 | 0.283 | 0.179 |
| delayed-limit | 0.203 | 0.187 | 0.156 | 0.236 | **0.153** |
| edge-redirect | 0.106 | **0.061** | 0.074 | 0.162 | 0.122 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 2, Mister 0, FluxDown 1.
Maglev beat aria2-next in 3, Mister in 4, FluxDown in 3.
Against old Auto, 5 were more than 5% lower and 1 more than 5% higher out of 6.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.84 | 1.84 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 13.29 | 13.33 | 29.64 | 14.72 | 8.04 |
| recover-limit | 24 | 3.17 | 3.08 | 3.68 | 5.15 | 2.98 |
| large-fast | 128 | 254.98 | 478.50 | 211.92 | 208.33 | 513.44 |
| delayed-limit | 24 | 4.23 | 4.24 | 5.48 | 3.90 | 3.73 |
| edge-redirect | 16 | 9.38 | 9.54 | 24.92 | 14.11 | 9.17 |

## HTTP origin diagnostics

Median seconds to cover all offsets from the first body request, median peak simultaneous bodies and median refusals. Excludes setup before the first body request and client-side completion. A missing observation invalidates the cell.

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.5212 / 8 / 0 | 8.5307 / 8 / 0 | 8.3086 / 16 / 0 | 8.3042 / 8 / 0 | 8.5452 / 5 / 0 |
| mobile-tail | 1.6879 / 8 / 0 | 1.6878 / 8 / 0 | 0.7953 / 23 / 0 | 1.308 / 8 / 0 | 2.9375 / 5 / 0 |
| recover-limit | 7.5522 / 2 / 4 | 7.7513 / 2 / 4 | 6.5066 / 2 / 15 | 4.0208 / 6 / 25 | 8.0002 / 1 / 3 |
| large-fast | 0.3736 / 4 / 0 | 0.1734 / 4 / 0 | 0.317 / 14 / 0 | 0.1789 / 8 / 0 | 0.1922 / 4 / 0 |
| delayed-limit | 5.464 / 2 / 3 | 5.4543 / 2 / 3 | 4.3658 / 2 / 14 | 5.9528 / 2 / 35 | 6.3765 / 2 / 3 |
| edge-redirect | 1.4333 / 8 / 0 | 1.4068 / 8 / 0 | 0.5098 / 16 / 0 | 0.83 / 8 / 0 | 1.5923 / 4 / 0 |
