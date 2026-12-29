# Synthetic engine results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.021 | 0.029 | **0.019** | 0.613 | 0.118 |
| lan | 0.122 | 0.201 | **0.104** | 0.612 | 0.145 |
| short | 2.062 | 2.068 | **0.528** | 0.615 | 0.625 |
| per-flow | 3.031 | 2.035 | **0.779** | 2.120 | 2.633 |
| distance | 1.930 | 1.734 | **0.764** | 1.627 | 1.831 |
| shared | 2.695 | **2.692** | 2.716 | 3.136 | 2.744 |
| single | 3.079 | 3.048 | **3.023** | 3.632 | 3.103 |
| limited | 2.751 | **2.773** | 3.121 | 3.635 | 4.101 |
| elastic | 15.031 | **9.433** | 16.059 | 12.121 | 27.215 |
| opens-up | 5.030 | 4.808 | 4.568 | **3.116** | 6.114 |
| staggered | 4.841 | 4.476 | **3.883** | 4.135 | 3.997 |
| slow-lane | 6.695 | 1.567 | **0.714** | 1.116 | 2.221 |
| disconnect | 1.707 | 1.490 | **0.402** | 1.133 | 2.277 |
| busy | 1.169 | **1.050** | 4.525 | 1.637 | 1.878 |
| sequential | 2.434 | 2.426 | **2.422** | 2.676 | 2.479 |
| no-validator | 2.422 | 2.422 | **0.330** | 0.616 | 0.678 |
| redirect | 1.369 | 0.981 | **0.395** | 1.116 | 1.417 |
| bt-small | 0.078 | **0.076** | 6.040 | 2.046 | 5.395 |
| bt-medium | 3.491 | **3.574** | 9.131 | 5.050 | 5.335 |
| bt-large | 0.231 | **0.245** | 6.041 | 2.061 | 5.419 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 9.
Outright first places were New Auto 7, aria2-next 12, Mister 1, FluxDown 0.
Maglev beat aria2-next in 7, Mister in 13, FluxDown in 16.
Against old Auto, 8 were more than 5% lower and 3 more than 5% higher out of 20.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 13.738 | 13.938 | **11.176** | 47.625 | 65.051 |
| lan | 23.660 | **30.457** | 42.781 | 59.996 | 103.633 |
| short | 14.324 | **14.344** | 15.078 | 47.625 | 67.559 |
| per-flow | 17.398 | **20.371** | 27.125 | 47.625 | 73.656 |
| distance | 16.852 | **20.188** | 28.609 | 47.625 | 67.480 |
| shared | 16.551 | **18.199** | 21.000 | 47.625 | 77.219 |
| single | 16.305 | 18.133 | **12.953** | 47.625 | 61.082 |
| limited | 17.949 | 18.895 | **14.176** | 47.625 | 67.828 |
| elastic | 15.680 | 20.211 | **16.926** | 47.625 | 81.477 |
| opens-up | 17.012 | 19.852 | **15.090** | 47.625 | 71.508 |
| staggered | 17.527 | 18.988 | **15.039** | 47.625 | 73.395 |
| slow-lane | 17.121 | **22.652** | 26.637 | 47.625 | 82.898 |
| disconnect | 17.273 | **18.941** | 26.980 | 47.625 | 77.332 |
| busy | 16.852 | 18.500 | **12.750** | 47.625 | 69.320 |
| sequential | 13.762 | 14.148 | **12.809** | 47.625 | 63.316 |
| no-validator | 14.387 | **14.301** | 19.016 | 47.625 | 73.246 |
| redirect | 17.258 | **19.477** | 28.199 | 47.625 | 68.758 |
| bt-small | 14.562 | **15.082** | 15.359 | 47.625 | 79.227 |
| bt-medium | 14.688 | **15.055** | 15.066 | 47.625 | 79.211 |
| bt-large | 15.152 | **15.438** | 22.684 | 47.625 | 86.426 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 12, aria2-next 8, Mister 0, FluxDown 0.
Maglev beat aria2-next in 12, Mister in 20, FluxDown in 20.
Against old Auto, 0 were more than 5% lower and 13 more than 5% higher out of 20.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.011 | 0.023 | **0.012** | 0.116 | 0.081 |
| lan | 0.079 | 0.336 | **0.092** | 0.460 | 0.192 |
| short | 0.084 | 0.098 | **0.042** | 0.156 | 0.169 |
| per-flow | 0.267 | 0.236 | **0.091** | 0.286 | 0.261 |
| distance | 0.183 | **0.144** | 0.161 | 0.240 | 0.191 |
| shared | 0.127 | **0.128** | 0.163 | 0.240 | 0.144 |
| single | 0.138 | **0.104** | 0.106 | 0.204 | 0.127 |
| limited | 0.170 | **0.143** | 0.246 | 0.231 | 0.194 |
| elastic | 0.408 | **0.368** | 0.398 | 0.495 | 0.459 |
| opens-up | 0.225 | 0.234 | **0.207** | 0.292 | 0.230 |
| staggered | 0.237 | 0.191 | 0.240 | 0.306 | **0.164** |
| slow-lane | 0.233 | 0.184 | **0.093** | 0.386 | 0.253 |
| disconnect | 0.171 | 0.115 | **0.102** | 0.255 | 0.233 |
| busy | 0.073 | **0.087** | 0.233 | 0.260 | 0.198 |
| sequential | 0.076 | **0.082** | 0.115 | 0.251 | 0.149 |
| no-validator | 0.102 | 0.092 | **0.080** | 0.179 | 0.110 |
| redirect | 0.128 | 0.168 | **0.113** | 0.225 | 0.140 |
| bt-small | 0.031 | **0.029** | 0.068 | 0.197 | 0.389 |
| bt-medium | 0.276 | 0.293 | **0.158** | 0.399 | 0.672 |
| bt-large | 0.147 | **0.200** | 0.217 | 0.380 | 0.546 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 9.
Outright first places were New Auto 9, aria2-next 10, Mister 0, FluxDown 1.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 16.
Against old Auto, 9 were more than 5% lower and 8 more than 5% higher out of 20.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 11.68 | 8.68 | 12.95 | 0.41 | 2.12 |
| lan | 64 | 522.45 | 319.04 | 616.57 | 104.52 | 440.77 |
| short | 6 | 2.91 | 2.90 | 11.35 | 9.76 | 9.61 |
| per-flow | 24 | 7.92 | 11.79 | 30.82 | 11.32 | 9.12 |
| distance | 16 | 8.29 | 9.23 | 20.93 | 9.84 | 8.74 |
| shared | 16 | 5.94 | 5.94 | 5.89 | 5.10 | 5.83 |
| single | 12 | 3.90 | 3.94 | 3.97 | 3.30 | 3.87 |
| limited | 16 | 5.82 | 5.77 | 5.13 | 4.40 | 3.90 |
| elastic | 36 | 2.40 | 3.82 | 2.24 | 2.97 | 1.32 |
| opens-up | 24 | 4.77 | 4.99 | 5.25 | 7.70 | 3.93 |
| staggered | 20 | 4.13 | 4.47 | 5.15 | 4.84 | 5.00 |
| slow-lane | 24 | 3.58 | 15.31 | 33.63 | 21.50 | 10.81 |
| disconnect | 16 | 9.37 | 10.74 | 39.76 | 14.12 | 7.03 |
| busy | 12 | 10.27 | 11.43 | 2.65 | 7.33 | 6.39 |
| sequential | 12 | 4.93 | 4.95 | 4.95 | 4.48 | 4.84 |
| no-validator | 12 | 4.95 | 4.95 | 36.41 | 19.47 | 17.70 |
| redirect | 16 | 11.69 | 16.31 | 40.48 | 14.33 | 11.29 |
| bt-small | 4 | 51.09 | 52.29 | 0.66 | 1.95 | 0.74 |
| bt-medium | 16 | 4.58 | 4.48 | 1.75 | 3.17 | 3.00 |
| bt-large | 32 | 138.41 | 130.56 | 5.30 | 15.52 | 5.90 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 6 / 6.00 | 8 / 8.00 | 2 / 18.00 | 7 | 12.030 | True |
| Old Auto | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.00 | 5 | 15.031 | True |
| Old Auto | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.00 | 6 | 16.528 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 12.75 | 2 / 11.25 | 9 | 9.433 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.369 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.617 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 11 / 6.78 | 2 / 20.94 | 18 | 16.059 | True |
| aria2-next | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.534 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.50 | 5 / 4.81 | 2 / 22.85 | 17 | 15.905 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.27 | 61 | 12.664 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.20 | 60 | 12.121 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 60 | 12.114 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 8 / 8.00 | 2 / 20.12 | 15 | 27.172 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 8 / 7.88 | 2 / 20.25 | 15 | 27.345 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 8 / 8.00 | 2 / 20.12 | 15 | 27.215 | True |
