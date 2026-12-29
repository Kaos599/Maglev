# Two simultaneous downloads

Linux isolated loopback on CPU 4. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where both roots are observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | maglev | 3/3 | unknown | unknown |
| small | baseline | 3/3 | unknown | unknown |
| small | aria | 3/3 | unknown | unknown |
| small | mister | 3/3 | 92.5 | 54.4 |
| small | fluxdown | 3/3 | unknown | unknown |
| mobile-rtt | maglev | 3/3 | 36.3 | 23.8 |
| mobile-rtt | baseline | 3/3 | 33.3 | 20.5 |
| mobile-rtt | aria | 3/3 | 31.5 | 20.8 |
| mobile-rtt | mister | 3/3 | 90.1 | 53.6 |
| mobile-rtt | fluxdown | 3/3 | 118.7 | 101.3 |
| mobile-tail | maglev | 3/3 | 37.5 | 24.7 |
| mobile-tail | baseline | 3/3 | 38.5 | 25.8 |
| mobile-tail | aria | 3/3 | 52.7 | 42.1 |
| mobile-tail | mister | 3/3 | 51.2 | 33.7 |
| mobile-tail | fluxdown | 3/3 | 117.9 | 100.6 |
| disconnect | maglev | 3/3 | 40.6 | 27.9 |
| disconnect | baseline | 3/3 | 38.1 | 25.3 |
| disconnect | aria | 3/3 | 46.0 | 35.6 |
| disconnect | mister | 3/3 | 77.9 | 50.7 |
| disconnect | fluxdown | 3/3 | 114.2 | 97.2 |
| recover-limit | maglev | 3/3 | 30.5 | 18.1 |
| recover-limit | baseline | 3/3 | 32.8 | 20.0 |
| recover-limit | aria | 3/3 | 29.4 | 18.8 |
| recover-limit | mister | 3/3 | 46.3 | 30.6 |
| recover-limit | fluxdown | 3/3 | 114.3 | 97.3 |
| large-fast | maglev | 3/3 | 100.5 | 88.1 |
| large-fast | baseline | 3/3 | 84.8 | 72.3 |
| large-fast | aria | 3/3 | 152.6 | 141.7 |
| large-fast | mister | 3/3 | 76.1 | 58.0 |
| large-fast | fluxdown | 3/3 | 138.4 | 122.3 |
