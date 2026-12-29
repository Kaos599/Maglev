# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where both roots are observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | maglev | 3/3 | unknown | unknown |
| small | baseline | 3/3 | unknown | unknown |
| small | aria | 3/3 | unknown | unknown |
| small | mister | 3/3 | 39.8 | 23.1 |
| small | fluxdown | 3/3 | unknown | unknown |
| mobile-rtt | maglev | 3/3 | 35.7 | 22.9 |
| mobile-rtt | baseline | 3/3 | 33.4 | 20.6 |
| mobile-rtt | aria | 3/3 | 29.8 | 19.3 |
| mobile-rtt | mister | 3/3 | 65.9 | 51.2 |
| mobile-rtt | fluxdown | 3/3 | 112.4 | 97.6 |
| mobile-tail | maglev | 3/3 | 40.3 | 25.9 |
| mobile-tail | baseline | 3/3 | 37.9 | 25.3 |
| mobile-tail | aria | 3/3 | 52.4 | 42.7 |
| mobile-tail | mister | 3/3 | 60.5 | 39.3 |
| mobile-tail | fluxdown | 3/3 | 116.8 | 93.6 |
| disconnect | maglev | 3/3 | 40.4 | 24.3 |
| disconnect | baseline | 3/3 | 38.9 | 26.3 |
| disconnect | aria | 3/3 | 46.6 | 36.7 |
| disconnect | mister | 3/3 | 48.7 | 28.2 |
| disconnect | fluxdown | 3/3 | 112.9 | 94.4 |
| recover-limit | maglev | 3/3 | 31.7 | 18.8 |
| recover-limit | baseline | 3/3 | 32.4 | 19.7 |
| recover-limit | aria | 3/3 | 28.5 | 16.0 |
| recover-limit | mister | 3/3 | 48.1 | 30.2 |
| recover-limit | fluxdown | 3/3 | 113.0 | 98.8 |
| large-fast | maglev | 3/3 | 91.4 | 78.5 |
| large-fast | baseline | 3/3 | 86.8 | 74.0 |
| large-fast | aria | 3/3 | 97.3 | 85.0 |
| large-fast | mister | 3/3 | 91.1 | 76.4 |
| large-fast | fluxdown | 3/3 | 136.6 | 118.4 |
