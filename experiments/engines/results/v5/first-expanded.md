# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0214 | 0.0179 | **0.0173** | 0.6296 | 0.0625 |
| lan | 0.2685 | **0.1620** | 0.3323 | 0.6907 | 0.2125 |
| short | 0.3648 | **0.3622** | 0.5261 | 0.6629 | 0.5771 |
| per-flow | 0.5486 | **0.5402** | 0.7941 | 2.1342 | 3.0911 |
| distance | 1.0988 | 1.1173 | **0.7573** | 1.6393 | 1.7746 |
| shared | 2.6970 | **2.6923** | 2.7042 | 3.1381 | 2.7535 |
| single | 3.1311 | 3.1239 | **3.0298** | 3.6573 | 3.1017 |
| limited | 2.7612 | **2.7695** | 3.1500 | 3.6332 | 4.0682 |
| elastic | 9.4219 | **9.3770** | 19.5909 | 12.1619 | 28.0832 |
| opens-up | 2.8972 | 2.8849 | 5.7278 | **2.6624** | 6.1046 |
| staggered | 4.0353 | **3.7175** | 3.8766 | 4.1345 | 4.0449 |
| slow-lane | 0.5894 | **0.5647** | 0.7208 | 1.1407 | 2.2949 |
| disconnect | 0.2874 | **0.2852** | 0.4050 | 1.1475 | 2.2090 |
| busy | 1.0466 | **1.0711** | 4.5236 | 1.6583 | 1.8243 |
| sequential | 2.4728 | 2.4254 | **2.4210** | 2.6647 | 2.4575 |
| no-validator | 2.4186 | 2.4210 | **0.3317** | 0.6327 | 0.6740 |
| redirect | 0.4189 | **0.3674** | 0.4096 | 1.1372 | 1.4364 |
| bt-small | 0.0890 | **0.0709** | 6.0309 | 2.0397 | 5.3611 |
| bt-medium | 3.6141 | **3.6226** | 8.5452 | 5.0482 | 5.3833 |
| bt-large | 0.1827 | **0.1808** | 6.0399 | 2.0469 | 5.3476 |
| mobile-rtt | 8.4537 | 8.5053 | **8.3307** | 8.6561 | 8.6533 |
| mobile-tail | 0.7634 | **0.7474** | 0.9891 | 1.6338 | 3.0677 |
| recover-limit | 4.7351 | **4.4773** | 6.7737 | 4.6548 | 8.1376 |
| large-fast | 0.2919 | **0.2257** | 0.5408 | 0.6394 | 0.2809 |
| delayed-limit | 4.9710 | 4.9454 | **4.4024** | 6.4508 | 6.4206 |
| edge-redirect | 1.0177 | 1.0784 | **0.6454** | 1.1366 | 1.7499 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 21.
Outright first places were New Auto 17, aria2-next 8, Mister 1, FluxDown 0.
Maglev beat aria2-next in 18, Mister in 24, FluxDown in 24.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 14 cases (lan, short, per-flow, limited, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large, mobile-tail, large-fast).
Against old Auto, 7 were more than 5% lower and 1 more than 5% higher out of 26.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 13.180 | 14.199 | **11.242** | 47.625 | 55.375 |
| lan | 21.613 | **22.090** | 49.234 | 47.625 | 67.742 |
| short | 14.742 | 15.578 | **15.199** | 47.625 | 57.707 |
| per-flow | 21.195 | **20.312** | 27.816 | 47.625 | 59.609 |
| distance | 17.047 | **17.730** | 28.309 | 47.625 | 57.625 |
| shared | 17.594 | **18.406** | 21.242 | 47.625 | 57.715 |
| single | 14.473 | 15.344 | **12.816** | 47.625 | 57.574 |
| limited | 14.902 | 15.574 | **14.344** | 47.625 | 57.719 |
| elastic | 19.230 | 19.688 | **16.832** | 47.625 | 57.996 |
| opens-up | 18.062 | 18.129 | **15.016** | 47.625 | 56.207 |
| staggered | 15.543 | 15.848 | **15.121** | 47.625 | 57.863 |
| slow-lane | 20.883 | **20.281** | 26.750 | 47.625 | 61.699 |
| disconnect | 17.715 | **18.344** | 26.949 | 47.625 | 57.137 |
| busy | 15.219 | 15.883 | **12.828** | 47.625 | 57.738 |
| sequential | 13.820 | 14.410 | **12.711** | 47.625 | 53.898 |
| no-validator | 13.781 | **14.523** | 19.258 | 47.625 | 57.805 |
| redirect | 17.789 | **18.469** | 27.570 | 47.625 | 57.855 |
| bt-small | 15.316 | **16.301** | 17.812 | 47.625 | 82.305 |
| bt-medium | 14.430 | 15.359 | **15.273** | 47.625 | 39.570 |
| bt-large | 18.910 | **19.840** | 28.512 | 47.625 | 125.336 |
| mobile-rtt | 17.344 | 18.078 | **14.863** | 47.625 | 57.684 |
| mobile-tail | 21.004 | **19.840** | 26.828 | 47.625 | 61.730 |
| recover-limit | 17.113 | 17.664 | **14.105** | 47.625 | 55.602 |
| large-fast | 22.332 | **23.262** | 70.664 | 47.625 | 69.730 |
| delayed-limit | 15.078 | 15.902 | **14.203** | 47.625 | 57.605 |
| edge-redirect | 17.121 | **18.422** | 26.996 | 47.625 | 57.309 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 16.
Outright first places were New Auto 13, aria2-next 13, Mister 0, FluxDown 0.
Maglev beat aria2-next in 13, Mister in 26, FluxDown in 26.
Against old Auto, 1 were more than 5% lower and 8 more than 5% higher out of 26.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.009 | **0.007** | 0.012 | 0.111 | 0.049 |
| lan | 0.181 | **0.065** | 0.192 | 0.213 | 0.115 |
| short | 0.023 | **0.023** | 0.039 | 0.138 | 0.067 |
| per-flow | 0.149 | **0.055** | 0.105 | 0.251 | 0.143 |
| distance | 0.108 | **0.097** | 0.107 | 0.180 | 0.129 |
| shared | 0.184 | 0.136 | 0.161 | 0.260 | **0.113** |
| single | 0.176 | 0.156 | **0.132** | 0.226 | 0.183 |
| limited | 0.213 | 0.139 | 0.167 | 0.239 | **0.135** |
| elastic | 0.493 | 0.424 | **0.349** | 0.351 | 0.409 |
| opens-up | 0.201 | 0.237 | **0.207** | 0.259 | 0.215 |
| staggered | 0.227 | 0.170 | **0.164** | 0.254 | 0.171 |
| slow-lane | 0.105 | **0.055** | 0.145 | 0.208 | 0.239 |
| disconnect | 0.067 | **0.039** | 0.091 | 0.165 | 0.109 |
| busy | 0.071 | 0.107 | 0.152 | 0.159 | **0.091** |
| sequential | 0.134 | **0.099** | 0.104 | 0.252 | 0.111 |
| no-validator | 0.137 | 0.111 | **0.060** | 0.174 | 0.073 |
| redirect | 0.056 | **0.039** | 0.089 | 0.176 | 0.117 |
| bt-small | 0.021 | **0.018** | 0.059 | 0.141 | 0.286 |
| bt-medium | 0.248 | 0.226 | **0.180** | 0.316 | 0.332 |
| bt-large | 0.099 | **0.096** | 0.210 | 0.368 | 0.400 |
| mobile-rtt | 0.384 | 0.409 | 0.235 | 0.263 | **0.218** |
| mobile-tail | 0.124 | **0.055** | 0.187 | 0.216 | 0.192 |
| recover-limit | 0.371 | **0.262** | 0.287 | 0.350 | 0.304 |
| large-fast | 0.185 | **0.099** | 0.270 | 0.223 | 0.176 |
| delayed-limit | 0.406 | 0.256 | **0.205** | 0.328 | 0.238 |
| edge-redirect | 0.082 | 0.114 | **0.081** | 0.152 | 0.116 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 16.
Outright first places were New Auto 14, aria2-next 8, Mister 0, FluxDown 4.
Maglev beat aria2-next in 17, Mister in 24, FluxDown in 18.
Against old Auto, 20 were more than 5% lower and 4 more than 5% higher out of 26.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 11.68 | 13.97 | 14.45 | 0.40 | 4.00 |
| lan | 64 | 238.36 | 395.06 | 192.60 | 92.66 | 301.18 |
| short | 6 | 16.45 | 16.57 | 11.40 | 9.05 | 10.40 |
| per-flow | 24 | 43.75 | 44.43 | 30.22 | 11.25 | 7.76 |
| distance | 16 | 14.56 | 14.32 | 21.13 | 9.76 | 9.02 |
| shared | 16 | 5.93 | 5.94 | 5.92 | 5.10 | 5.81 |
| single | 12 | 3.83 | 3.84 | 3.96 | 3.28 | 3.87 |
| limited | 16 | 5.79 | 5.78 | 5.08 | 4.40 | 3.93 |
| elastic | 36 | 3.82 | 3.84 | 1.84 | 2.96 | 1.28 |
| opens-up | 24 | 8.28 | 8.32 | 4.19 | 9.01 | 3.93 |
| staggered | 20 | 4.96 | 5.38 | 5.16 | 4.84 | 4.94 |
| slow-lane | 24 | 40.72 | 42.50 | 33.30 | 21.04 | 10.46 |
| disconnect | 16 | 55.67 | 56.10 | 39.51 | 13.94 | 7.24 |
| busy | 12 | 11.47 | 11.20 | 2.65 | 7.24 | 6.58 |
| sequential | 12 | 4.85 | 4.95 | 4.96 | 4.50 | 4.88 |
| no-validator | 12 | 4.96 | 4.96 | 36.18 | 18.97 | 17.80 |
| redirect | 16 | 38.20 | 43.55 | 39.06 | 14.07 | 11.14 |
| bt-small | 4 | 44.94 | 56.42 | 0.66 | 1.96 | 0.75 |
| bt-medium | 16 | 4.43 | 4.42 | 1.87 | 3.17 | 2.97 |
| bt-large | 32 | 175.15 | 176.99 | 5.30 | 15.63 | 5.98 |
| mobile-rtt | 16 | 1.89 | 1.88 | 1.92 | 1.85 | 1.85 |
| mobile-tail | 24 | 31.44 | 32.11 | 24.26 | 14.69 | 7.82 |
| recover-limit | 24 | 5.07 | 5.36 | 3.54 | 5.16 | 2.95 |
| large-fast | 128 | 438.51 | 567.12 | 236.69 | 200.19 | 455.68 |
| delayed-limit | 24 | 4.83 | 4.85 | 5.45 | 3.72 | 3.74 |
| edge-redirect | 16 | 15.72 | 14.84 | 24.79 | 14.08 | 9.14 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.382 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 7.69 | 16 / 13.06 | 2 / 11.25 | 9 | 9.469 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 12.88 | 2 / 11.12 | 11 | 10.789 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.369 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.422 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.314 | True |
| New Auto | 2 | 4 / 4.00 | 7 / 6.19 | 7 / 7.00 | 2 / 18.81 | 7 | 13.379 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 12.00 | 2 / 12.00 | 9 | 9.914 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.294 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.377 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 6 / 4.84 | 2 / 22.85 | 17 | 16.398 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 16 | 19.591 | True |
| aria2-next | 3 | 4 / 4.00 | 4 / 3.88 | 4 / 4.12 | 2 / 24.14 | 17 | 19.700 | True |
| aria2-next | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 16 | 19.601 | True |
| aria2-next | 5 | 4 / 4.00 | 5 / 4.50 | 5 / 4.78 | 2 / 22.89 | 15 | 15.939 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.27 | 60 | 12.133 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.36 | 67 | 13.135 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.23 | 61 | 12.637 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 60 | 12.120 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 60 | 12.162 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.075 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.135 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.142 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.16 | 4 | 28.083 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.114 | True |
