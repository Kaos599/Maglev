# Synthetic engine results

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.013 | **0.013** | 0.013 | 0.617 | 0.054 |
| lan | 0.128 | **0.133** | 0.204 | 0.635 | 0.168 |
| short | 0.363 | **0.359** | 0.522 | 0.631 | 0.590 |
| per-flow | 0.545 | **0.571** | 0.798 | 2.132 | 3.091 |
| distance | 1.092 | 1.093 | **0.758** | 1.633 | 1.761 |
| shared | 2.690 | **2.689** | 2.696 | 3.137 | 2.760 |
| single | 3.099 | 3.085 | **3.019** | 3.634 | 3.057 |
| limited | 2.799 | 2.746 | **2.688** | 3.646 | 4.073 |
| elastic | 9.324 | **9.370** | 18.069 | 12.135 | 28.065 |
| opens-up | 2.948 | **2.867** | 5.734 | 3.135 | 6.104 |
| staggered | 4.040 | 4.030 | **3.875** | 4.135 | 3.987 |
| slow-lane | 0.563 | **0.561** | 0.716 | 1.133 | 2.210 |
| disconnect | 0.288 | **0.287** | 0.401 | 1.137 | 2.211 |
| busy | 1.042 | **1.090** | 4.528 | 1.632 | 1.843 |
| sequential | 2.425 | 2.425 | **2.419** | 2.635 | 2.448 |
| no-validator | 2.422 | 2.421 | **0.325** | 0.633 | 0.685 |
| redirect | 0.382 | **0.376** | 0.403 | 1.136 | 1.494 |
| bt-small | 0.070 | **0.111** | 5.307 | 2.039 | 5.337 |
| bt-medium | 3.600 | **3.652** | 9.532 | 5.050 | 5.338 |
| bt-large | 0.155 | **0.167** | 6.044 | 2.057 | 5.333 |

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 18.
Outright first places were New Auto 14, aria2-next 6, Mister 0, FluxDown 0.
Maglev beat aria2-next in 14, Mister in 19, FluxDown in 17.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 12 cases (lan, short, per-flow, elastic, opens-up, slow-lane, disconnect, busy, redirect, bt-small, bt-medium, bt-large).
Against old Auto, 0 were more than 5% lower and 2 more than 5% higher out of 20.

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

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 13.
Outright first places were New Auto 10, aria2-next 10, Mister 0, FluxDown 0.
Maglev beat aria2-next in 10, Mister in 20, FluxDown in 20.
Against old Auto, 3 were more than 5% lower and 4 more than 5% higher out of 20.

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

Across 20 complete four-way comparisons, Maglev was within 5% of the lowest value in 13.
Outright first places were New Auto 13, aria2-next 5, Mister 0, FluxDown 2.
Maglev beat aria2-next in 13, Mister in 20, FluxDown in 15.
Against old Auto, 9 were more than 5% lower and 10 more than 5% higher out of 20.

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
