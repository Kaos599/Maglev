# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0134 | **0.0131** | 0.0133 | 0.6168 | 0.0537 |
| lan | 0.1278 | **0.1327** | 0.2040 | 0.6346 | 0.1684 |
| short | 0.3628 | **0.3586** | 0.5219 | 0.6313 | 0.5900 |
| per-flow | 0.5452 | **0.5708** | 0.7984 | 2.1323 | 3.0908 |
| distance | 1.0920 | 1.0934 | **0.7579** | 1.6334 | 1.7608 |
| shared | 2.6904 | **2.6888** | 2.6959 | 3.1374 | 2.7599 |
| single | 3.0988 | 3.0854 | **3.0193** | 3.6343 | 3.0568 |
| limited | 2.7985 | 2.7458 | **2.6882** | 3.6459 | 4.0726 |
| elastic | 9.3238 | **9.3697** | 18.0685 | 12.1346 | 28.0650 |
| opens-up | 2.9477 | **2.8666** | 5.7337 | 3.1353 | 6.1042 |
| staggered | 4.0396 | 4.0298 | **3.8751** | 4.1345 | 3.9874 |
| slow-lane | 0.5627 | **0.5614** | 0.7155 | 1.1331 | 2.2096 |
| disconnect | 0.2882 | **0.2872** | 0.4007 | 1.1375 | 2.2109 |
| busy | 1.0419 | **1.0898** | 4.5284 | 1.6319 | 1.8432 |
| sequential | 2.4249 | 2.4249 | **2.4186** | 2.6353 | 2.4479 |
| no-validator | 2.4217 | 2.4214 | **0.3248** | 0.6335 | 0.6850 |
| redirect | 0.3815 | **0.3762** | 0.4028 | 1.1356 | 1.4945 |
| bt-small | 0.0698 | **0.1108** | 5.3071 | 2.0394 | 5.3370 |
| bt-medium | 3.5996 | **3.6521** | 9.5321 | 5.0502 | 5.3382 |
| bt-large | 0.1548 | **0.1665** | 6.0436 | 2.0567 | 5.3326 |
| mobile-rtt | 8.4491 | 8.4424 | **8.3362** | 8.6445 | 8.6224 |
| mobile-tail | 0.7664 | **0.7487** | 0.8401 | 1.6381 | 3.0001 |
| recover-limit | 4.6196 | **4.4369** | 6.5302 | 4.6316 | 8.0595 |
| large-fast | 0.4256 | **0.2375** | 0.5699 | 0.6339 | 0.2657 |
| delayed-limit | 4.9567 | **4.9469** | 6.1975 | 6.1353 | 6.4305 |
| edge-redirect | 1.0221 | 1.0302 | **0.6513** | 1.1350 | 1.7667 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 23.
Outright first places were New Auto 18, aria2-next 8, Mister 0, FluxDown 0.
Maglev beat aria2-next in 18, Mister in 25, FluxDown in 23.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 15 cases (lan, short, per-flow, elastic, opens-up, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large, mobile-tail, large-fast, delayed-limit).
Against old Auto, 1 were more than 5% lower and 2 more than 5% higher out of 26.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 13.473 | 14.340 | **11.289** | 47.625 | 57.402 |
| lan | 22.227 | **22.008** | 39.926 | 47.625 | 67.953 |
| short | 17.301 | 15.539 | **15.320** | 47.625 | 57.836 |
| per-flow | 19.879 | **20.695** | 27.242 | 47.625 | 57.949 |
| distance | 18.363 | **17.508** | 28.352 | 47.625 | 57.879 |
| shared | 18.281 | **18.301** | 21.320 | 47.625 | 57.789 |
| single | 14.891 | 15.125 | **12.879** | 47.625 | 57.859 |
| limited | 15.551 | 15.605 | **14.355** | 47.625 | 57.770 |
| elastic | 18.973 | 19.863 | **16.812** | 47.625 | 57.430 |
| opens-up | 17.641 | 17.852 | **15.109** | 47.625 | 57.809 |
| staggered | 15.492 | 15.910 | **15.348** | 47.625 | 59.852 |
| slow-lane | 19.914 | **20.352** | 26.516 | 47.625 | 61.891 |
| disconnect | 19.410 | **18.285** | 27.395 | 47.625 | 57.504 |
| busy | 15.352 | 15.586 | **12.707** | 47.625 | 57.684 |
| sequential | 13.766 | 14.281 | **12.840** | 47.625 | 55.148 |
| no-validator | 13.797 | **14.559** | 18.988 | 47.625 | 57.832 |
| redirect | 19.863 | **18.461** | 28.441 | 47.625 | 57.918 |
| bt-small | 14.637 | **16.242** | 18.582 | 47.625 | 84.832 |
| bt-medium | 14.293 | 15.426 | **15.383** | 47.625 | 39.203 |
| bt-large | 18.773 | **19.664** | 25.000 | 47.625 | 125.020 |
| mobile-rtt | 17.438 | 17.797 | **14.738** | 47.625 | 57.898 |
| mobile-tail | 19.309 | **19.922** | 26.660 | 47.625 | 59.438 |
| recover-limit | 16.496 | 16.832 | **14.215** | 47.625 | 55.984 |
| large-fast | 23.109 | **23.707** | 79.215 | 52.449 | 69.793 |
| delayed-limit | 14.914 | 15.703 | **14.336** | 47.625 | 57.801 |
| edge-redirect | 18.641 | **17.930** | 26.898 | 47.625 | 57.871 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 16.
Outright first places were New Auto 13, aria2-next 13, Mister 0, FluxDown 0.
Maglev beat aria2-next in 13, Mister in 26, FluxDown in 26.
Against old Auto, 3 were more than 5% lower and 5 more than 5% higher out of 26.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.007 | **0.007** | 0.009 | 0.108 | 0.046 |
| lan | 0.060 | **0.069** | 0.123 | 0.192 | 0.130 |
| short | 0.031 | **0.021** | 0.031 | 0.136 | 0.091 |
| per-flow | 0.127 | 0.171 | **0.100** | 0.226 | 0.152 |
| distance | 0.085 | **0.064** | 0.088 | 0.189 | 0.093 |
| shared | 0.204 | 0.190 | **0.134** | 0.296 | 0.157 |
| single | 0.133 | 0.151 | **0.110** | 0.209 | 0.118 |
| limited | 0.201 | **0.149** | 0.159 | 0.209 | 0.158 |
| elastic | 0.419 | **0.364** | 0.390 | 0.445 | 0.438 |
| opens-up | 0.236 | **0.188** | 0.200 | 0.261 | 0.199 |
| staggered | 0.206 | 0.235 | 0.216 | 0.245 | **0.156** |
| slow-lane | 0.107 | **0.063** | 0.122 | 0.176 | 0.153 |
| disconnect | 0.038 | **0.061** | 0.079 | 0.164 | 0.122 |
| busy | 0.054 | 0.150 | 0.133 | 0.169 | **0.111** |
| sequential | 0.115 | **0.091** | 0.101 | 0.187 | 0.114 |
| no-validator | 0.104 | 0.111 | **0.045** | 0.134 | 0.119 |
| redirect | 0.068 | **0.082** | 0.083 | 0.181 | 0.118 |
| bt-small | 0.018 | **0.036** | 0.078 | 0.164 | 0.292 |
| bt-medium | 0.239 | 0.196 | **0.184** | 0.317 | 0.301 |
| bt-large | 0.081 | **0.086** | 0.152 | 0.213 | 0.333 |
| mobile-rtt | 0.413 | 0.300 | **0.189** | 0.277 | 0.226 |
| mobile-tail | 0.131 | **0.074** | 0.139 | 0.259 | 0.201 |
| recover-limit | 0.281 | 0.251 | 0.226 | 0.231 | **0.220** |
| large-fast | 0.308 | **0.122** | 0.339 | 0.257 | 0.188 |
| delayed-limit | 0.311 | 0.309 | 0.242 | 0.285 | **0.217** |
| edge-redirect | 0.059 | 0.101 | **0.091** | 0.145 | 0.134 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 15, aria2-next 7, Mister 0, FluxDown 4.
Maglev beat aria2-next in 15, Mister in 23, FluxDown in 18.
Against old Auto, 13 were more than 5% lower and 11 more than 5% higher out of 26.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 18.66 | 19.08 | 18.80 | 0.41 | 4.66 |
| lan | 64 | 500.78 | 482.29 | 313.73 | 100.85 | 380.05 |
| short | 6 | 16.54 | 16.73 | 11.50 | 9.50 | 10.17 |
| per-flow | 24 | 44.02 | 42.05 | 30.06 | 11.26 | 7.76 |
| distance | 16 | 14.65 | 14.63 | 21.11 | 9.80 | 9.09 |
| shared | 16 | 5.95 | 5.95 | 5.93 | 5.10 | 5.80 |
| single | 12 | 3.87 | 3.89 | 3.97 | 3.30 | 3.93 |
| limited | 16 | 5.72 | 5.83 | 5.95 | 4.39 | 3.93 |
| elastic | 36 | 3.86 | 3.84 | 1.99 | 2.97 | 1.28 |
| opens-up | 24 | 8.14 | 8.37 | 4.19 | 7.65 | 3.93 |
| staggered | 20 | 4.95 | 4.96 | 5.16 | 4.84 | 5.02 |
| slow-lane | 24 | 42.65 | 42.75 | 33.54 | 21.18 | 10.86 |
| disconnect | 16 | 55.52 | 55.71 | 39.93 | 14.07 | 7.24 |
| busy | 12 | 11.52 | 11.01 | 2.65 | 7.35 | 6.51 |
| sequential | 12 | 4.95 | 4.95 | 4.96 | 4.55 | 4.90 |
| no-validator | 12 | 4.96 | 4.96 | 36.95 | 18.94 | 17.52 |
| redirect | 16 | 41.94 | 42.53 | 39.72 | 14.09 | 10.71 |
| bt-small | 4 | 57.31 | 36.10 | 0.75 | 1.96 | 0.75 |
| bt-medium | 16 | 4.44 | 4.38 | 1.68 | 3.17 | 3.00 |
| bt-large | 32 | 206.72 | 192.19 | 5.29 | 15.56 | 6.00 |
| mobile-rtt | 16 | 1.89 | 1.90 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 31.32 | 32.06 | 28.57 | 14.65 | 8.00 |
| recover-limit | 24 | 5.20 | 5.41 | 3.68 | 5.18 | 2.98 |
| large-fast | 128 | 300.75 | 538.95 | 224.60 | 201.92 | 481.75 |
| delayed-limit | 24 | 4.84 | 4.85 | 3.87 | 3.91 | 3.73 |
| edge-redirect | 16 | 15.65 | 15.53 | 24.57 | 14.10 | 9.06 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 7.75 | 16 / 13.00 | 2 / 11.25 | 10 | 9.616 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.385 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.311 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.324 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.079 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.770 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.310 | True |
| New Auto | 3 | 4 / 3.78 | 8 / 7.72 | 16 / 13.00 | 2 / 11.50 | 10 | 9.434 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.322 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.370 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 10 / 6.59 | 2 / 21.20 | 19 | 15.036 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 15 | 18.069 | True |
| aria2-next | 3 | 4 / 4.00 | 7 / 6.50 | 11 / 7.12 | 2 / 18.73 | 19 | 14.494 | True |
| aria2-next | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.16 | 15 | 18.560 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 16 | 18.119 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.15 | 60 | 12.135 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.17 | 60 | 12.154 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.26 | 60 | 12.132 | True |
| Mister | 4 | 4 / 3.72 | 8 / 7.62 | 8 / 8.00 | 2 / 16.80 | 59 | 12.135 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.20 | 60 | 12.134 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.072 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.065 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.610 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.067 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.082 | True |
