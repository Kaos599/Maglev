# Field workload results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.486 | **8.325** | 8.633 | 8.603 |
| mobile-tail | **0.763** | 0.815 | 1.633 | 2.998 |
| recover-limit | 4.703 | 6.693 | **4.656** | 8.057 |
| large-fast | **0.222** | 0.528 | 0.644 | 0.388 |
| delayed-limit | 5.012 | 5.239 | 6.688 | **4.928** |
| edge-redirect | 1.017 | **0.650** | 1.133 | 1.741 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 5.
Outright first places were New Auto 2, aria2-next 2, Mister 1, FluxDown 1.
Maglev beat aria2-next in 4, Mister in 5, FluxDown in 5.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 2 cases (mobile-tail, large-fast).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 17.855 | **15.082** | 47.625 | 57.844 |
| mobile-tail | **20.270** | 26.340 | 47.625 | 59.402 |
| recover-limit | 16.891 | **13.871** | 47.625 | 57.680 |
| large-fast | **22.527** | 36.684 | 47.625 | 69.898 |
| delayed-limit | 15.727 | **14.262** | 47.625 | 57.086 |
| edge-redirect | **19.191** | 27.367 | 47.625 | 57.891 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.511 | 0.255 | 0.309 | **0.229** |
| mobile-tail | 0.158 | **0.074** | 0.243 | 0.184 |
| recover-limit | 0.394 | 0.321 | 0.309 | **0.192** |
| large-fast | **0.105** | 0.222 | 0.221 | 0.235 |
| delayed-limit | 0.440 | 0.275 | 0.313 | **0.141** |
| edge-redirect | **0.054** | 0.106 | 0.124 | 0.106 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 2, aria2-next 1, Mister 0, FluxDown 3.
Maglev beat aria2-next in 2, Mister in 3, FluxDown in 3.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.89 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 31.46 | 29.47 | 14.69 | 8.00 |
| recover-limit | 24 | 5.10 | 3.59 | 5.15 | 2.98 |
| large-fast | 128 | 577.10 | 242.19 | 198.88 | 329.64 |
| delayed-limit | 24 | 4.79 | 4.58 | 3.59 | 4.87 |
| edge-redirect | 16 | 15.74 | 24.62 | 14.13 | 9.19 |
