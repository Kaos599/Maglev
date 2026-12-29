# Synthetic engine results

Medians of 3 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.028 | 0.029 | **0.016** | 0.638 | 0.079 |
| lan | 0.113 | **0.152** | 0.231 | 0.613 | 0.210 |
| short | 0.527 | **0.366** | 0.518 | 0.654 | 0.565 |
| per-flow | 1.296 | **0.553** | 0.805 | 2.116 | 3.084 |
| distance | 1.725 | 1.224 | **0.768** | 1.637 | 1.762 |
| shared | 2.695 | **2.691** | 2.697 | 3.182 | 2.756 |
| single | 3.036 | 3.048 | **3.020** | 3.643 | 3.057 |
| limited | 3.409 | 3.727 | **2.830** | 3.670 | 3.108 |
| elastic | 9.347 | **9.591** | 16.541 | 12.135 | 26.145 |
| opens-up | 4.283 | 4.204 | 5.716 | **2.707** | 6.121 |
| staggered | 4.487 | 4.483 | **3.878** | 4.138 | 4.021 |
| slow-lane | 1.316 | **0.557** | 0.725 | 1.227 | 2.280 |
| disconnect | 0.782 | **0.319** | 0.397 | 1.137 | 2.205 |
| busy | 1.034 | **1.034** | 4.519 | 1.657 | 1.856 |
| sequential | 2.427 | 2.428 | **2.424** | 2.615 | 2.479 |
| no-validator | 2.421 | 2.420 | **0.371** | 0.647 | 0.691 |
| redirect | 0.871 | **0.382** | 0.395 | 1.136 | 1.415 |
| bt-small | 0.075 | **0.068** | 5.036 | 2.055 | 5.342 |
| bt-medium | 3.602 | **3.516** | 9.035 | 5.043 | 5.337 |
| bt-large | 0.159 | **0.164** | 6.037 | 2.071 | 5.588 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 14.
Outright first places were New Auto 12, aria2-next 7, Mister 1, FluxDown 0.
Maglev beat aria2-next in 13, Mister in 16, FluxDown in 17.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 10 cases (lan, short, per-flow, elastic, slow-lane, disconnect, busy, bt-small, bt-medium, bt-large).
Against old Auto, 7 were more than 5% lower and 2 more than 5% higher out of 20.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 14.227 | 13.984 | **11.242** | 47.625 | 57.113 |
| lan | 33.516 | **32.605** | 49.234 | 47.625 | 69.680 |
| short | 16.383 | 17.438 | **15.098** | 47.625 | 57.527 |
| per-flow | 20.238 | **20.395** | 27.617 | 47.625 | 57.836 |
| distance | 19.000 | **17.840** | 28.328 | 47.625 | 57.578 |
| shared | 18.715 | **18.941** | 21.383 | 47.625 | 57.855 |
| single | 15.719 | 15.648 | **12.840** | 47.625 | 57.289 |
| limited | 16.434 | 16.246 | **14.281** | 47.625 | 57.398 |
| elastic | 19.844 | 20.066 | **16.969** | 47.625 | 57.305 |
| opens-up | 17.523 | 16.680 | **15.031** | 47.625 | 57.465 |
| staggered | 16.770 | 16.438 | **15.766** | 47.625 | 57.770 |
| slow-lane | 21.637 | **20.395** | 26.426 | 47.625 | 61.715 |
| disconnect | 19.508 | **21.949** | 26.523 | 47.625 | 57.574 |
| busy | 16.363 | 15.965 | **12.914** | 47.625 | 57.441 |
| sequential | 14.414 | 14.461 | **12.762** | 47.625 | 53.672 |
| no-validator | 14.535 | **14.449** | 19.273 | 47.625 | 57.676 |
| redirect | 19.125 | **20.258** | 28.113 | 47.625 | 57.539 |
| bt-small | 15.660 | **15.770** | 17.945 | 47.625 | 80.492 |
| bt-medium | 15.234 | 15.434 | **15.402** | 47.625 | 39.211 |
| bt-large | 19.699 | **19.570** | 27.820 | 47.625 | 123.020 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 10, aria2-next 10, Mister 0, FluxDown 0.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 20.
Against old Auto, 2 were more than 5% lower and 3 more than 5% higher out of 20.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.007 | **0.007** | 0.008 | 0.102 | 0.041 |
| lan | 0.053 | **0.091** | 0.140 | 0.149 | 0.157 |
| short | 0.025 | 0.029 | **0.026** | 0.139 | 0.078 |
| per-flow | 0.090 | **0.121** | 0.127 | 0.181 | 0.145 |
| distance | 0.104 | **0.050** | 0.101 | 0.137 | 0.116 |
| shared | 0.112 | 0.164 | 0.117 | 0.260 | **0.107** |
| single | 0.096 | 0.136 | 0.133 | 0.185 | **0.124** |
| limited | 0.111 | 0.213 | **0.118** | 0.194 | 0.125 |
| elastic | 0.355 | 0.575 | **0.300** | 0.362 | 0.380 |
| opens-up | 0.167 | 0.188 | **0.177** | 0.198 | 0.201 |
| staggered | 0.183 | 0.174 | 0.175 | 0.210 | **0.158** |
| slow-lane | 0.195 | **0.111** | 0.116 | 0.294 | 0.208 |
| disconnect | 0.048 | 0.094 | **0.080** | 0.152 | 0.116 |
| busy | 0.049 | **0.049** | 0.124 | 0.232 | 0.099 |
| sequential | 0.139 | 0.090 | **0.080** | 0.141 | 0.110 |
| no-validator | 0.100 | **0.078** | 0.093 | 0.139 | 0.112 |
| redirect | 0.056 | **0.057** | 0.070 | 0.163 | 0.081 |
| bt-small | 0.019 | **0.017** | 0.053 | 0.151 | 0.310 |
| bt-medium | 0.229 | 0.171 | **0.150** | 0.257 | 0.312 |
| bt-large | 0.084 | **0.086** | 0.237 | 0.194 | 0.397 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 10.
Outright first places were New Auto 10, aria2-next 7, Mister 0, FluxDown 3.
Maglev beat aria2-next in 11, Mister in 18, FluxDown in 15.
Against old Auto, 6 were more than 5% lower and 9 more than 5% higher out of 20.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 9.06 | 8.77 | 15.43 | 0.39 | 3.15 |
| lan | 64 | 567.38 | 419.67 | 277.30 | 104.37 | 304.33 |
| short | 6 | 11.39 | 16.41 | 11.58 | 9.18 | 10.63 |
| per-flow | 24 | 18.51 | 43.42 | 29.81 | 11.34 | 7.78 |
| distance | 16 | 9.28 | 13.08 | 20.82 | 9.78 | 9.08 |
| shared | 16 | 5.94 | 5.95 | 5.93 | 5.03 | 5.81 |
| single | 12 | 3.95 | 3.94 | 3.97 | 3.29 | 3.93 |
| limited | 16 | 4.69 | 4.29 | 5.65 | 4.36 | 5.15 |
| elastic | 36 | 3.85 | 3.75 | 2.18 | 2.97 | 1.38 |
| opens-up | 24 | 5.60 | 5.71 | 4.20 | 8.86 | 3.92 |
| staggered | 20 | 4.46 | 4.46 | 5.16 | 4.83 | 4.97 |
| slow-lane | 24 | 18.24 | 43.11 | 33.10 | 19.56 | 10.53 |
| disconnect | 16 | 20.47 | 50.20 | 40.28 | 14.07 | 7.26 |
| busy | 12 | 11.60 | 11.61 | 2.66 | 7.24 | 6.46 |
| sequential | 12 | 4.94 | 4.94 | 4.95 | 4.59 | 4.84 |
| no-validator | 12 | 4.96 | 4.96 | 32.34 | 18.54 | 17.36 |
| redirect | 16 | 18.37 | 41.91 | 40.52 | 14.08 | 11.31 |
| bt-small | 4 | 53.62 | 59.00 | 0.79 | 1.95 | 0.75 |
| bt-medium | 16 | 4.44 | 4.55 | 1.77 | 3.17 | 3.00 |
| bt-large | 32 | 201.01 | 195.48 | 5.30 | 15.45 | 5.73 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.347 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.313 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.310 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.351 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.591 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 9.361 | True |
| aria2-next | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 16 | 16.541 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.63 | 19 | 17.581 | True |
| aria2-next | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 16 | 16.041 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.28 | 60 | 12.135 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.33 | 60 | 12.135 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 60 | 12.142 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.153 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 26.145 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.108 | True |
