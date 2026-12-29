# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | maglev | 3/3 | unknown | unknown |
| small | baseline | 3/3 | unknown | unknown |
| small | aria | 3/3 | unknown | unknown |
| small | mister | 3/3 | 40.1 | 24.9 |
| small | fluxdown | 3/3 | unknown | unknown |
| mobile-rtt | maglev | 3/3 | 36.4 | 23.3 |
| mobile-rtt | baseline | 3/3 | 34.8 | 23.4 |
| mobile-rtt | aria | 3/3 | 29.6 | 19.5 |
| mobile-rtt | mister | 3/3 | 47.8 | 32.8 |
| mobile-rtt | fluxdown | 3/3 | 114.5 | 98.6 |
| mobile-tail | maglev | 3/3 | 41.0 | 28.0 |
| mobile-tail | baseline | 3/3 | 37.9 | 25.9 |
| mobile-tail | aria | 3/3 | 50.5 | 38.3 |
| mobile-tail | mister | 3/3 | 48.9 | 33.7 |
| mobile-tail | fluxdown | 3/3 | 117.7 | 99.9 |
| disconnect | maglev | 3/3 | 40.9 | 28.1 |
| disconnect | baseline | 3/3 | 39.5 | 27.9 |
| disconnect | aria | 3/3 | 47.4 | 33.6 |
| disconnect | mister | 3/3 | 49.0 | 31.7 |
| disconnect | fluxdown | 3/3 | 110.9 | 95.0 |
| recover-limit | maglev | 3/3 | 34.6 | 18.7 |
| recover-limit | baseline | 3/3 | 30.1 | 18.7 |
| recover-limit | aria | 3/3 | 27.2 | 17.7 |
| recover-limit | mister | 3/3 | 46.1 | 29.8 |
| recover-limit | fluxdown | 3/3 | 112.8 | 92.1 |
| large-fast | maglev | 3/3 | 54.6 | 38.8 |
| large-fast | baseline | 3/3 | 94.2 | 82.2 |
| large-fast | aria | 3/3 | 160.1 | 148.8 |
| large-fast | mister | 3/3 | 73.7 | 51.1 |
| large-fast | fluxdown | 3/3 | 138.6 | 117.3 |
