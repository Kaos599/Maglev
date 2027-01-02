# Field workload results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 8.850 | 8.457 | **8.371** | 8.670 | 8.571 |
| mobile-tail | 1.875 | 3.050 | **0.816** | 1.734 | 3.025 |
| recover-limit | 7.563 | 7.693 | 6.532 | **4.641** | 8.109 |
| large-fast | 0.244 | 0.367 | 0.581 | 0.631 | **0.235** |
| delayed-limit | 7.085 | 7.990 | **5.199** | 6.658 | 6.431 |
| edge-redirect | 1.936 | 1.349 | **0.616** | 1.131 | 1.752 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 1.
Outright first places were New Auto 0, aria2-next 4, Mister 1, FluxDown 1.
Maglev beat aria2-next in 1, Mister in 2, FluxDown in 3.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 0 cases (none).
Against old Auto, 1 were more than 5% lower and 3 more than 5% higher out of 6.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16.359 | 18.160 | **14.934** | 47.625 | 58.312 |
| mobile-tail | 19.199 | **19.152** | 26.168 | 47.625 | 61.652 |
| recover-limit | 15.766 | 15.242 | **14.082** | 47.625 | 57.363 |
| large-fast | 44.117 | **45.984** | 65.652 | 48.945 | 67.953 |
| delayed-limit | 16.570 | 15.785 | **14.586** | 47.625 | 57.109 |
| edge-redirect | 18.742 | **18.930** | 27.090 | 47.625 | 57.812 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 3.
Outright first places were New Auto 3, aria2-next 3, Mister 0, FluxDown 0.
Maglev beat aria2-next in 3, Mister in 6, FluxDown in 6.
Against old Auto, 0 were more than 5% lower and 1 more than 5% higher out of 6.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 0.402 | 0.308 | 0.223 | 0.325 | **0.181** |
| mobile-tail | 0.169 | 0.213 | **0.112** | 0.201 | 0.164 |
| recover-limit | 0.262 | 0.404 | 0.347 | 0.416 | **0.255** |
| large-fast | 0.132 | 0.196 | 0.280 | 0.347 | **0.172** |
| delayed-limit | 0.324 | 0.299 | 0.348 | 0.340 | **0.238** |
| edge-redirect | 0.141 | 0.115 | **0.050** | 0.162 | 0.100 |

Across 6 complete four-way comparisons, Maglev was within 5% of the lowest value in 0.
Outright first places were New Auto 0, aria2-next 2, Mister 0, FluxDown 4.
Maglev beat aria2-next in 2, Mister in 5, FluxDown in 0.
Against old Auto, 3 were more than 5% lower and 3 more than 5% higher out of 6.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mobile-rtt | 16 | 1.81 | 1.89 | 1.91 | 1.85 | 1.87 |
| mobile-tail | 24 | 12.80 | 7.87 | 29.41 | 13.84 | 7.93 |
| recover-limit | 24 | 3.17 | 3.12 | 3.67 | 5.17 | 2.96 |
| large-fast | 128 | 523.95 | 349.06 | 220.31 | 202.85 | 545.61 |
| delayed-limit | 24 | 3.39 | 3.00 | 4.62 | 3.60 | 3.73 |
| edge-redirect | 16 | 8.26 | 11.86 | 25.96 | 14.15 | 9.13 |
