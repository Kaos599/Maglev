# Field workload results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.449 | 8.448 | **8.333** | 8.638 | 8.624 |
| mobile-tail | 0.835 | **0.752** | 0.813 | 1.636 | 3.002 |
| recover-limit | 4.712 | **4.614** | 6.561 | 4.636 | 8.067 |
| large-fast | 0.328 | **0.223** | 0.547 | 0.661 | 0.341 |
| delayed-limit | 4.941 | 4.945 | **4.380** | 6.136 | 6.423 |
| edge-redirect | 1.017 | 1.057 | **0.637** | 1.135 | 1.762 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 4.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 2 cases (mobile-tail, large-fast).
Against old Auto, 2 were more than 5% lower and 0 more than 5% higher out of 6.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 17.156 | 17.879 | **15.047** | 47.625 | 58.723 |
| mobile-tail | 19.434 | **19.926** | 26.582 | 47.625 | 60.281 |
| recover-limit | 16.582 | 17.383 | **14.418** | 47.625 | 57.852 |
| large-fast | 22.074 | **23.141** | 75.348 | 47.625 | 69.828 |
| delayed-limit | 14.824 | 15.684 | **14.141** | 47.625 | 57.434 |
| edge-redirect | 17.195 | **18.102** | 27.246 | 47.625 | 57.586 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.
Against old Auto, 0 were more than 5% lower and 2 more than 5% higher out of 6.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.377 | 0.298 | **0.167** | 0.257 | 0.241 |
| mobile-tail | 0.159 | **0.065** | 0.096 | 0.215 | 0.178 |
| recover-limit | 0.299 | 0.246 | 0.296 | 0.261 | **0.219** |
| large-fast | 0.211 | **0.098** | 0.262 | 0.395 | 0.268 |
| delayed-limit | 0.288 | 0.225 | **0.199** | 0.298 | 0.239 |
| edge-redirect | 0.075 | 0.091 | **0.066** | 0.168 | 0.111 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 2.
Outright first places were New Auto 2, aria2-next 3, Mister 0, FluxDown 1.
Maglev beat aria2-next in 3, Mister in 5, FluxDown in 4.
Against old Auto, 5 were more than 5% lower and 1 more than 5% higher out of 6.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.89 | 1.89 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 28.75 | 31.92 | 29.51 | 14.67 | 7.99 |
| recover-limit | 24 | 5.09 | 5.20 | 3.66 | 5.18 | 2.98 |
| large-fast | 128 | 390.48 | 573.99 | 234.05 | 193.53 | 375.81 |
| delayed-limit | 24 | 4.86 | 4.85 | 5.48 | 3.91 | 3.74 |
| edge-redirect | 16 | 15.73 | 15.13 | 25.13 | 14.10 | 9.08 |
