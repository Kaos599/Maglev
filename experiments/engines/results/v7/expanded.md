# Expanded engine comparison

Medians of 5 runs. Only complete, byte-verified cells are scored. See [method](../../README.md).

## Completion time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0157 | 0.0133 | **0.0129** | 0.6153 | 0.0597 |
| lan | 0.2404 | **0.1586** | 0.3753 | 0.6127 | 0.2086 |
| short | 2.0233 | 2.0242 | **0.5256** | 0.6142 | 0.5614 |
| per-flow | 1.2970 | 1.2949 | **0.7908** | 2.1137 | 3.0837 |
| distance | 1.7244 | 1.7274 | **0.7540** | 1.6328 | 1.7584 |
| shared | 2.6989 | **2.6897** | 2.6983 | 3.1366 | 2.7476 |
| single | 3.0443 | 3.0481 | **3.0167** | 3.6335 | 3.0554 |
| limited | 2.7456 | 2.7347 | **2.6898** | 3.1650 | 4.0767 |
| elastic | 10.0376 | **9.3477** | 16.5253 | 12.1313 | 24.6228 |
| opens-up | 4.5214 | 4.2781 | 5.7178 | **3.1311** | 6.0965 |
| staggered | 4.4584 | 4.4628 | **3.8711** | 4.1303 | 4.0088 |
| slow-lane | 1.3087 | 1.2997 | **0.7107** | 1.1323 | 2.2645 |
| disconnect | 0.7801 | 0.7872 | **0.3984** | 1.1140 | 2.2135 |
| busy | 1.0329 | **1.0297** | 4.5189 | 1.6533 | 1.8214 |
| sequential | 2.4223 | 2.4248 | **2.4230** | 2.6191 | 2.4539 |
| no-validator | 2.4215 | 2.4181 | **0.3290** | 0.6532 | 0.6809 |
| redirect | 0.8794 | 0.8651 | **0.3960** | 1.1143 | 1.4197 |
| bt-small | 0.0682 | **0.0712** | 6.0317 | 2.0296 | 5.3624 |
| bt-medium | 3.4999 | **3.5303** | 9.0337 | 5.0453 | 5.3314 |
| bt-large | 0.1497 | **0.1552** | 6.0290 | 2.0507 | 5.3719 |
| mobile-rtt | 8.6894 | 8.7019 | **8.3360** | 8.6561 | 8.5924 |
| mobile-tail | 1.8065 | 1.8004 | **0.8096** | 1.6304 | 2.9846 |
| recover-limit | 7.5773 | 7.7800 | 6.5242 | **4.6578** | 8.0634 |
| large-fast | 0.5020 | 0.2675 | 0.6040 | 0.6144 | **0.2493** |
| delayed-limit | 5.6763 | 5.6614 | **4.3796** | 6.1577 | 6.4327 |
| edge-redirect | 1.7066 | 1.6775 | **0.6420** | 1.1341 | 1.7453 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 12.
Outright first places were New Auto 7, aria2-next 16, Mister 2, FluxDown 1.
Maglev beat aria2-next in 9, Mister in 16, FluxDown in 21.
Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster against each in 6 cases (lan, elastic, busy, bt-small, bt-medium, bt-large).
Against old Auto, 5 were more than 5% lower and 0 more than 5% higher out of 26.

## Peak resident memory in MiB

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 14.172 | 14.078 | **12.156** | 47.625 | 57.332 |
| lan | 34.445 | **34.422** | 52.520 | 49.891 | 69.762 |
| short | 14.328 | **14.391** | 15.883 | 47.625 | 55.812 |
| per-flow | 20.531 | **20.328** | 28.262 | 47.625 | 59.754 |
| distance | 18.988 | **18.664** | 29.227 | 47.625 | 57.648 |
| shared | 18.445 | **18.070** | 22.340 | 47.625 | 57.570 |
| single | 15.863 | 15.824 | **13.879** | 47.625 | 57.656 |
| limited | 16.402 | 16.844 | **15.258** | 47.625 | 57.777 |
| elastic | 19.902 | 20.125 | **18.402** | 47.625 | 57.312 |
| opens-up | 17.484 | 17.664 | **15.539** | 47.625 | 57.676 |
| staggered | 17.539 | 17.492 | **16.129** | 47.625 | 59.168 |
| slow-lane | 19.492 | **18.941** | 27.656 | 47.625 | 61.707 |
| disconnect | 19.270 | **19.414** | 27.039 | 47.625 | 57.562 |
| busy | 16.594 | 16.805 | **13.582** | 47.625 | 57.602 |
| sequential | 14.457 | 14.391 | **13.672** | 47.625 | 53.391 |
| no-validator | 14.555 | **14.434** | 20.109 | 47.625 | 57.738 |
| redirect | 19.406 | **19.066** | 29.094 | 47.625 | 57.734 |
| bt-small | 15.836 | **16.367** | 18.281 | 47.625 | 81.551 |
| bt-medium | 15.309 | **15.488** | 15.809 | 47.625 | 40.160 |
| bt-large | 19.699 | **19.602** | 35.520 | 47.625 | 122.543 |
| mobile-rtt | 16.680 | 16.492 | **15.695** | 47.625 | 59.152 |
| mobile-tail | 19.191 | **18.863** | 27.586 | 47.625 | 58.996 |
| recover-limit | 15.844 | 16.027 | **15.000** | 47.625 | 57.703 |
| large-fast | 45.387 | 48.906 | 84.008 | **47.625** | 69.668 |
| delayed-limit | 16.219 | 16.574 | **15.117** | 47.625 | 57.375 |
| edge-redirect | 18.395 | **19.898** | 27.969 | 47.625 | 57.727 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 14, aria2-next 11, Mister 1, FluxDown 0.
Maglev beat aria2-next in 15, Mister in 25, FluxDown in 26.
Against old Auto, 0 were more than 5% lower and 2 more than 5% higher out of 26.

## CPU time in seconds

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.007 | 0.007 | **0.007** | 0.101 | 0.046 |
| lan | 0.161 | **0.074** | 0.193 | 0.262 | 0.152 |
| short | 0.066 | 0.062 | **0.033** | 0.123 | 0.062 |
| per-flow | 0.117 | **0.074** | 0.127 | 0.172 | 0.112 |
| distance | 0.081 | **0.080** | 0.085 | 0.166 | 0.102 |
| shared | 0.111 | **0.110** | 0.115 | 0.199 | 0.124 |
| single | 0.115 | 0.104 | **0.081** | 0.171 | 0.105 |
| limited | 0.105 | 0.103 | **0.089** | 0.199 | 0.115 |
| elastic | 0.304 | 0.290 | **0.218** | 0.272 | 0.279 |
| opens-up | 0.168 | **0.142** | 0.163 | 0.211 | 0.156 |
| staggered | 0.151 | 0.144 | **0.115** | 0.208 | 0.138 |
| slow-lane | 0.113 | **0.072** | 0.101 | 0.157 | 0.135 |
| disconnect | 0.087 | **0.076** | 0.080 | 0.142 | 0.101 |
| busy | 0.049 | **0.042** | 0.080 | 0.154 | 0.089 |
| sequential | 0.086 | 0.095 | **0.088** | 0.172 | 0.099 |
| no-validator | 0.091 | 0.074 | **0.064** | 0.159 | 0.094 |
| redirect | 0.087 | **0.055** | 0.081 | 0.136 | 0.085 |
| bt-small | 0.018 | **0.019** | 0.048 | 0.131 | 0.333 |
| bt-medium | 0.159 | 0.180 | **0.170** | 0.251 | 0.291 |
| bt-large | 0.078 | **0.075** | 0.196 | 0.268 | 0.382 |
| mobile-rtt | 0.228 | 0.265 | **0.105** | 0.242 | 0.156 |
| mobile-tail | 0.157 | **0.112** | 0.112 | 0.167 | 0.152 |
| recover-limit | 0.281 | 0.259 | **0.173** | 0.251 | 0.197 |
| large-fast | 0.316 | **0.159** | 0.316 | 0.283 | 0.179 |
| delayed-limit | 0.203 | 0.187 | 0.156 | 0.236 | **0.153** |
| edge-redirect | 0.106 | **0.061** | 0.074 | 0.162 | 0.122 |

Across 26 complete four-way comparisons, Maglev was within 5% of the lowest value in 15.
Outright first places were New Auto 14, aria2-next 11, Mister 0, FluxDown 1.
Maglev beat aria2-next in 14, Mister in 23, FluxDown in 21.
Against old Auto, 15 were more than 5% lower and 4 more than 5% higher out of 26.

## End-to-end payload rate in MiB/s

| Scenario | MiB | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 0.25 | 15.92 | 18.80 | 19.38 | 0.41 | 4.19 |
| lan | 64 | 266.22 | 403.53 | 170.53 | 104.46 | 306.81 |
| short | 6 | 2.97 | 2.96 | 11.42 | 9.77 | 10.69 |
| per-flow | 24 | 18.50 | 18.53 | 30.35 | 11.35 | 7.78 |
| distance | 16 | 9.28 | 9.26 | 21.22 | 9.80 | 9.10 |
| shared | 16 | 5.93 | 5.95 | 5.93 | 5.10 | 5.82 |
| single | 12 | 3.94 | 3.94 | 3.98 | 3.30 | 3.93 |
| limited | 16 | 5.83 | 5.85 | 5.95 | 5.06 | 3.92 |
| elastic | 36 | 3.59 | 3.85 | 2.18 | 2.97 | 1.46 |
| opens-up | 24 | 5.31 | 5.61 | 4.20 | 7.67 | 3.94 |
| staggered | 20 | 4.49 | 4.48 | 5.17 | 4.84 | 4.99 |
| slow-lane | 24 | 18.34 | 18.47 | 33.77 | 21.20 | 10.60 |
| disconnect | 16 | 20.51 | 20.33 | 40.16 | 14.36 | 7.23 |
| busy | 12 | 11.62 | 11.65 | 2.66 | 7.26 | 6.59 |
| sequential | 12 | 4.95 | 4.95 | 4.95 | 4.58 | 4.89 |
| no-validator | 12 | 4.96 | 4.96 | 36.47 | 18.37 | 17.62 |
| redirect | 16 | 18.19 | 18.49 | 40.40 | 14.36 | 11.27 |
| bt-small | 4 | 58.65 | 56.18 | 0.66 | 1.97 | 0.75 |
| bt-medium | 16 | 4.57 | 4.53 | 1.77 | 3.17 | 3.00 |
| bt-large | 32 | 213.76 | 206.19 | 5.31 | 15.60 | 5.96 |
| mobile-rtt | 16 | 1.84 | 1.84 | 1.92 | 1.85 | 1.86 |
| mobile-tail | 24 | 13.29 | 13.33 | 29.64 | 14.72 | 8.04 |
| recover-limit | 24 | 3.17 | 3.08 | 3.68 | 5.15 | 2.98 |
| large-fast | 128 | 254.98 | 478.50 | 211.92 | 208.33 | 513.44 |
| delayed-limit | 24 | 4.23 | 4.24 | 5.48 | 3.90 | 3.73 |
| edge-redirect | 16 | 9.38 | 9.54 | 24.92 | 14.11 | 9.17 |

## Sensitivity to one omitted round

Unique fastest cold-process median across complete cases. Each column drops the same rotation for everyone. Small gaps can change rank. These are diagnostics, not additional runs.

| Omitted round | Auto leads | Complete cases |
| --- | ---: | ---: |
| 1 | 8 | 26 |
| 2 | 7 | 26 |
| 3 | 8 | 26 |
| 4 | 8 | 26 |
| 5 | 7 | 26 |

## HTTP origin diagnostics

Median seconds to cover all offsets from the first body request, median peak simultaneous bodies and median refusals. Excludes setup before the first body request and client-side completion. A missing observation invalidates the cell.

| Scenario | Old Auto | New Auto | aria2-next | Mister | FluxDown |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.0001 / 1 / 0 | 0.0003 / 1 / 0 | 0.0002 / 1 / 0 | 0.0002 / 1 / 0 | 0.0002 / 1 / 0 |
| lan | 0.1674 / 4 / 0 | 0.0783 / 4 / 0 | 0.2473 / 10 / 0 | 0.1696 / 8 / 0 | 0.1139 / 4 / 0 |
| short | 2.0009 / 1 / 0 | 2.0005 / 1 / 0 | 0.503 / 4 / 0 | 0.2541 / 8 / 0 | 0.5161 / 4 / 0 |
| per-flow | 1.2582 / 16 / 0 | 1.2551 / 16 / 0 | 0.7572 / 16 / 0 | 1.5039 / 8 / 0 | 3.0375 / 5 / 0 |
| distance | 1.5174 / 12 / 0 | 1.5171 / 12 / 0 | 0.7011 / 16 / 0 | 1.0317 / 8 / 0 | 1.7104 / 4 / 0 |
| shared | 2.6708 / 8 / 0 | 2.6701 / 8 / 0 | 2.6741 / 16 / 0 | 2.6698 / 8 / 0 | 2.7021 / 5 / 0 |
| single | 3.0193 / 1 / 4 | 3.0243 / 1 / 4 | 3.0002 / 1 / 7 | 3.0002 / 1 / 21 | 3.0002 / 1 / 3 |
| limited | 2.7222 / 2 / 2 | 2.6958 / 2 / 2 | 2.6738 / 2 / 14 | 2.9322 / 2 / 19 | 4.016 / 2 / 3 |
| elastic | 10.0191 / 16 / 9 | 9.3269 / 16 / 9 | 16.5079 / 9 / 19 | 11.825 / 8 / 60 | 24.572 / 4 / 3 |
| opens-up | 4.5022 / 6 / 2 | 4.2535 / 6 / 2 | 5.7049 / 4 / 14 | 2.4573 / 8 / 8 | 6.0484 / 3 / 2 |
| staggered | 4.3578 / 4 / 1 | 4.3582 / 4 / 1 | 3.8579 / 4 / 14 | 3.5291 / 7 / 17 | 3.9576 / 3 / 1 |
| slow-lane | 1.2688 / 11 / 0 | 1.269 / 12 / 0 | 0.6947 / 16 / 0 | 0.8736 / 9 / 0 | 2.2225 / 5 / 0 |
| disconnect | 0.7533 / 11 / 0 | 0.7539 / 11 / 0 | 0.3833 / 16 / 0 | 0.5037 / 8 / 0 | 2.1625 / 4 / 0 |
| busy | 1.0059 / 3 / 1 | 1.005 / 3 / 1 | 4.5014 / 1 / 1 | 1.3804 / 8 / 1 | 1.7716 / 4 / 1 |
| sequential | 2.4005 / 1 / 0 | 2.4015 / 1 / 0 | 2.403 / 1 / 0 | 2.4003 / 8 / 0 | 2.4013 / 1 / 0 |
| no-validator | 2.4005 / 1 / 0 | 2.4002 / 1 / 0 | 0.3044 / 8 / 0 | 0.3035 / 8 / 0 | 0.6199 / 4 / 0 |
| redirect | 0.8384 / 12 / 0 | 0.8374 / 12 / 0 | 0.3424 / 16 / 0 | 0.6705 / 8 / 0 | 1.3514 / 4 / 0 |
| mobile-rtt | 8.5212 / 8 / 0 | 8.5307 / 8 / 0 | 8.3086 / 16 / 0 | 8.3042 / 8 / 0 | 8.5452 / 5 / 0 |
| mobile-tail | 1.6879 / 8 / 0 | 1.6878 / 8 / 0 | 0.7953 / 23 / 0 | 1.308 / 8 / 0 | 2.9375 / 5 / 0 |
| recover-limit | 7.5522 / 2 / 4 | 7.7513 / 2 / 4 | 6.5066 / 2 / 15 | 4.0208 / 6 / 25 | 8.0002 / 1 / 3 |
| large-fast | 0.3736 / 4 / 0 | 0.1734 / 4 / 0 | 0.317 / 14 / 0 | 0.1789 / 8 / 0 | 0.1922 / 4 / 0 |
| delayed-limit | 5.464 / 2 / 3 | 5.4543 / 2 / 3 | 4.3658 / 2 / 14 | 5.9528 / 2 / 35 | 6.3765 / 2 / 3 |
| edge-redirect | 1.4333 / 8 / 0 | 1.4068 / 8 / 0 | 0.5098 / 16 / 0 | 0.83 / 8 / 0 | 1.5923 / 4 / 0 |

## Elastic origin by round

Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.

| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Old Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.553 | True |
| Old Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.372 | True |
| Old Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 10.525 | True |
| Old Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.320 | True |
| Old Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 11 | 10.038 | True |
| New Auto | 1 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.348 | True |
| New Auto | 2 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 10.585 | True |
| New Auto | 3 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 10 | 10.647 | True |
| New Auto | 4 | 4 / 4.00 | 8 / 8.00 | 16 / 12.97 | 2 / 11.03 | 10 | 9.299 | True |
| New Auto | 5 | 4 / 4.00 | 8 / 8.00 | 16 / 13.00 | 2 / 11.00 | 9 | 9.326 | True |
| aria2-next | 1 | 4 / 4.00 | 5 / 4.50 | 9 / 6.41 | 2 / 21.36 | 19 | 14.947 | True |
| aria2-next | 2 | 4 / 4.00 | 5 / 4.50 | 11 / 7.34 | 2 / 20.43 | 20 | 14.787 | True |
| aria2-next | 3 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.64 | 20 | 16.788 | True |
| aria2-next | 4 | 4 / 4.00 | 5 / 4.50 | 9 / 6.09 | 2 / 21.63 | 19 | 16.800 | True |
| aria2-next | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 16 | 16.525 | True |
| Mister | 1 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.21 | 60 | 12.133 | True |
| Mister | 2 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 59 | 12.131 | True |
| Mister | 3 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.23 | 60 | 12.109 | True |
| Mister | 4 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.13 | 58 | 11.611 | True |
| Mister | 5 | 4 / 4.00 | 8 / 8.00 | 8 / 8.00 | 2 / 16.25 | 60 | 12.132 | True |
| FluxDown | 1 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.12 | 4 | 28.083 | True |
| FluxDown | 2 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.671 | True |
| FluxDown | 3 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.11 | 3 | 24.623 | True |
| FluxDown | 4 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.073 | True |
| FluxDown | 5 | 4 / 4.00 | 4 / 4.00 | 4 / 4.00 | 2 / 24.06 | 3 | 21.098 | True |
