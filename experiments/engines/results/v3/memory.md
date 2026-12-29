# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | maglev | 3/3 | unknown | unknown |
| small | baseline | 3/3 | unknown | unknown |
| small | aria | 3/3 | unknown | unknown |
| small | mister | 3/3 | 39.8 | 19.3 |
| small | fluxdown | 3/3 | unknown | unknown |
| mobile-rtt | maglev | 3/3 | 36.0 | 23.1 |
| mobile-rtt | baseline | 3/3 | 34.3 | 22.8 |
| mobile-rtt | aria | 3/3 | 29.9 | 19.7 |
| mobile-rtt | mister | 3/3 | 47.6 | 32.8 |
| mobile-rtt | fluxdown | 3/3 | 114.9 | 94.3 |
| mobile-tail | maglev | 3/3 | 40.2 | 23.7 |
| mobile-tail | baseline | 3/3 | 48.0 | 36.3 |
| mobile-tail | aria | 3/3 | 51.7 | 39.6 |
| mobile-tail | mister | 3/3 | 51.5 | 32.8 |
| mobile-tail | fluxdown | 3/3 | 116.5 | 101.5 |
| disconnect | maglev | 3/3 | 40.7 | 28.0 |
| disconnect | baseline | 3/3 | 40.1 | 28.7 |
| disconnect | aria | 3/3 | 46.7 | 34.3 |
| disconnect | mister | 3/3 | 48.7 | 28.1 |
| disconnect | fluxdown | 3/3 | 112.7 | 94.2 |
| recover-limit | maglev | 3/3 | 32.3 | 18.6 |
| recover-limit | baseline | 3/3 | 30.2 | 18.8 |
| recover-limit | aria | 3/3 | 25.9 | 16.2 |
| recover-limit | mister | 3/3 | 49.0 | 32.5 |
| recover-limit | fluxdown | 3/3 | 110.7 | 90.3 |
| large-fast | maglev | 3/3 | 48.2 | 31.8 |
| large-fast | baseline | 3/3 | 102.3 | 90.5 |
| large-fast | aria | 3/3 | 133.0 | 119.6 |
| large-fast | mister | 3/3 | 79.2 | 63.4 |
| large-fast | fluxdown | 3/3 | 134.5 | 117.8 |
