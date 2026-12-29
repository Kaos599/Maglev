# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.014** | 0.014 | 0.638 | 0.060 |
| lan | 0.225 | 0.219 | 0.632 | **0.218** |
| short | **0.366** | 0.516 | 0.634 | 0.570 |
| per-flow | **0.544** | 0.791 | 2.134 | 3.091 |
| distance | 1.089 | **0.762** | 1.633 | 1.766 |
| shared | **2.690** | 2.693 | 3.135 | 2.749 |
| single | 3.120 | **3.016** | 3.653 | 3.062 |
| limited | 2.789 | **2.693** | 3.638 | 3.108 |
| elastic | **9.378** | 16.079 | 12.135 | 24.611 |
| opens-up | **2.982** | 5.770 | 3.135 | 6.101 |
| staggered | 4.032 | **3.667** | 4.137 | 4.025 |
| slow-lane | **0.562** | 0.712 | 1.112 | 2.271 |
| disconnect | **0.285** | 0.396 | 1.133 | 2.208 |
| busy | **1.042** | 4.022 | 1.632 | 1.823 |
| sequential | 2.422 | **2.421** | 2.674 | 2.452 |
| no-validator | 2.417 | **0.328** | 0.636 | 0.666 |
| redirect | **0.375** | 0.404 | 1.136 | 1.415 |
| bt-small | **0.068** | 6.043 | 2.044 | 5.364 |
| bt-medium | **3.551** | 8.032 | 5.042 | 5.318 |
| bt-large | **0.142** | 6.032 | 2.052 | 5.332 |
| mobile-rtt | 8.486 | **8.325** | 8.633 | 8.603 |
| mobile-tail | **0.763** | 0.815 | 1.633 | 2.998 |
| recover-limit | 4.703 | 6.693 | **4.656** | 8.057 |
| large-fast | **0.222** | 0.528 | 0.644 | 0.388 |
| delayed-limit | 5.012 | 5.239 | 6.688 | **4.928** |
| edge-redirect | 1.017 | **0.650** | 1.133 | 1.741 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 22.
Outright first places were New Auto 15, aria2-next 8, Mister 1, FluxDown 2.
Maglev beat aria2-next in 17, Mister in 24, FluxDown in 21.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 12 cases (short, per-flow, elastic, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large, mobile-tail, large-fast).

## Peak resident memory in MiB

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | 14.176 | **11.254** | 47.625 | 59.055 |
| lan | **22.660** | 38.059 | 47.625 | 65.824 |
| short | 17.680 | **15.027** | 47.625 | 57.586 |
| per-flow | **20.391** | 27.566 | 47.625 | 57.707 |
| distance | **19.078** | 28.605 | 47.625 | 57.516 |
| shared | **18.805** | 20.977 | 47.625 | 57.656 |
| single | 15.410 | **12.938** | 47.625 | 56.094 |
| limited | 16.172 | **14.656** | 47.625 | 57.461 |
| elastic | 19.922 | **16.965** | 47.625 | 57.336 |
| opens-up | 17.984 | **14.859** | 47.625 | 57.297 |
| staggered | 16.020 | **15.336** | 47.625 | 59.656 |
| slow-lane | **20.434** | 26.566 | 47.625 | 63.516 |
| disconnect | **20.301** | 27.180 | 47.625 | 57.348 |
| busy | 16.762 | **12.875** | 47.625 | 57.566 |
| sequential | 14.668 | **12.777** | 47.625 | 55.230 |
| no-validator | **14.371** | 19.148 | 47.625 | 57.883 |
| redirect | **20.496** | 28.176 | 47.625 | 57.641 |
| bt-small | **16.098** | 18.441 | 47.625 | 81.922 |
| bt-medium | 15.262 | **15.207** | 47.625 | 41.109 |
| bt-large | **19.664** | 32.719 | 47.625 | 123.520 |
| mobile-rtt | 17.855 | **15.082** | 47.625 | 57.844 |
| mobile-tail | **20.270** | 26.340 | 47.625 | 59.402 |
| recover-limit | 16.891 | **13.871** | 47.625 | 57.680 |
| large-fast | **22.527** | 36.684 | 47.625 | 69.898 |
| delayed-limit | 15.727 | **14.262** | 47.625 | 57.086 |
| edge-redirect | **19.191** | 27.367 | 47.625 | 57.891 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 13, aria2-next 13, Mister 0, FluxDown 0.
Maglev beat aria2-next in 13, Mister in 26, FluxDown in 26.

## CPU time in seconds

| Scenario | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: |
| small | **0.007** | 0.008 | 0.106 | 0.049 |
| lan | **0.137** | 0.155 | 0.261 | 0.166 |
| short | 0.030 | **0.024** | 0.127 | 0.067 |
| per-flow | **0.100** | 0.133 | 0.194 | 0.124 |
| distance | **0.071** | 0.107 | 0.147 | 0.091 |
| shared | 0.176 | 0.133 | 0.233 | **0.112** |
| single | 0.124 | 0.146 | 0.203 | **0.106** |
| limited | 0.201 | 0.153 | 0.217 | **0.136** |
| elastic | 0.352 | 0.345 | 0.464 | **0.280** |
| opens-up | 0.175 | **0.148** | 0.261 | 0.149 |
| staggered | 0.177 | **0.131** | 0.238 | 0.132 |
| slow-lane | 0.111 | **0.097** | 0.186 | 0.123 |
| disconnect | **0.050** | 0.069 | 0.168 | 0.104 |
| busy | **0.064** | 0.095 | 0.124 | 0.085 |
| sequential | **0.092** | 0.113 | 0.213 | 0.106 |
| no-validator | 0.087 | **0.057** | 0.150 | 0.078 |
| redirect | **0.054** | 0.073 | 0.137 | 0.087 |
| bt-small | **0.018** | 0.056 | 0.157 | 0.320 |
| bt-medium | 0.173 | **0.131** | 0.305 | 0.520 |
| bt-large | **0.077** | 0.182 | 0.284 | 0.339 |
| mobile-rtt | 0.511 | 0.255 | 0.309 | **0.229** |
| mobile-tail | 0.158 | **0.074** | 0.243 | 0.184 |
| recover-limit | 0.394 | 0.321 | 0.309 | **0.192** |
| large-fast | **0.105** | 0.222 | 0.221 | 0.235 |
| delayed-limit | 0.440 | 0.275 | 0.313 | **0.141** |
| edge-redirect | **0.054** | 0.106 | 0.124 | 0.106 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 12, aria2-next 7, Mister 0, FluxDown 7.
Maglev beat aria2-next in 13, Mister in 23, FluxDown in 16.

## End-to-end payload rate in MiB/s

| Scenario | MiB | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 18.12 | 17.48 | 0.39 | 4.16 |
| lan | 64 | 284.70 | 291.97 | 101.27 | 293.85 |
| short | 6 | 16.39 | 11.63 | 9.46 | 10.54 |
| per-flow | 24 | 44.13 | 30.34 | 11.25 | 7.76 |
| distance | 16 | 14.69 | 21.00 | 9.80 | 9.06 |
| shared | 16 | 5.95 | 5.94 | 5.10 | 5.82 |
| single | 12 | 3.85 | 3.98 | 3.28 | 3.92 |
| limited | 16 | 5.74 | 5.94 | 4.40 | 5.15 |
| elastic | 36 | 3.84 | 2.24 | 2.97 | 1.46 |
| opens-up | 24 | 8.05 | 4.16 | 7.66 | 3.93 |
| staggered | 20 | 4.96 | 5.45 | 4.83 | 4.97 |
| slow-lane | 24 | 42.67 | 33.70 | 21.58 | 10.57 |
| disconnect | 16 | 56.18 | 40.42 | 14.12 | 7.25 |
| busy | 12 | 11.51 | 2.98 | 7.35 | 6.58 |
| sequential | 12 | 4.95 | 4.96 | 4.49 | 4.89 |
| no-validator | 12 | 4.96 | 36.54 | 18.86 | 18.02 |
| redirect | 16 | 42.66 | 39.65 | 14.09 | 11.31 |
| bt-small | 4 | 59.00 | 0.66 | 1.96 | 0.75 |
| bt-medium | 16 | 4.51 | 1.99 | 3.17 | 3.01 |
| bt-large | 32 | 225.19 | 5.31 | 15.59 | 6.00 |
| mobile-rtt | 16 | 1.89 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 31.46 | 29.47 | 14.69 | 8.00 |
| recover-limit | 24 | 5.10 | 3.59 | 5.15 | 2.98 |
| large-fast | 128 | 577.10 | 242.19 | 198.88 | 329.64 |
| delayed-limit | 24 | 4.79 | 4.58 | 3.59 | 4.87 |
| edge-redirect | 16 | 15.74 | 24.62 | 14.13 | 9.19 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.378 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.363 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.319 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.452 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.381 | True |
| aria2-next | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.17 | 17 | 18.575 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 11 / 6.84 | 2 / 20.97 | 19 | 16.079 | True |
| aria2-next | 3 | 4 / 4.00 | 6 / 5.50 | 9 / 6.09 | 2 / 20.70 | 18 | 14.735 | True |
| aria2-next | 4 | 4 / 4.00 | 5 / 4.50 | 8 / 5.84 | 2 / 21.99 | 18 | 15.779 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.568 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.36 | 59 | 12.194 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.23 | 61 | 12.148 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.24 | 60 | 12.132 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.15 | 59 | 12.135 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 7.91 | 2 / 16.27 | 60 | 12.126 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.131 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.611 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.081 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.066 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.066 | True |
