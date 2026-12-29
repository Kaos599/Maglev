# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 36.0 | 23.1 |
| short | maglev | 3/3 | 31.7 | 19.0 |
| shared | baseline | 3/3 | 38.1 | 25.5 |
| shared | maglev | 3/3 | 36.8 | 24.2 |
| mobile-rtt | baseline | 3/3 | 36.2 | 23.3 |
| mobile-rtt | maglev | 3/3 | 36.0 | 23.4 |
| mobile-tail | baseline | 3/3 | 39.9 | 27.4 |
| mobile-tail | maglev | 3/3 | 40.0 | 27.2 |
| disconnect | baseline | 3/3 | 40.6 | 28.0 |
| disconnect | maglev | 3/3 | 37.2 | 24.3 |
| recover-limit | baseline | 3/3 | 35.2 | 22.5 |
| recover-limit | maglev | 3/3 | 34.4 | 22.1 |
| large-fast | baseline | 3/3 | 55.2 | 42.5 |
| large-fast | maglev | 3/3 | 43.6 | 30.8 |
