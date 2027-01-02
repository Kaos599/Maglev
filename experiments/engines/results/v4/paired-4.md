# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 71.4 | 34.3 |
| short | maglev | 3/3 | 62.4 | 25.7 |
| shared | baseline | 3/3 | 80.9 | 44.7 |
| shared | maglev | 3/3 | 73.2 | 36.4 |
| mobile-rtt | baseline | 3/3 | 72.4 | 35.5 |
| mobile-rtt | maglev | 3/3 | 72.7 | 35.9 |
| mobile-tail | baseline | 3/3 | 111.5 | 74.3 |
| mobile-tail | maglev | 3/3 | 90.0 | 53.2 |
| disconnect | baseline | 3/3 | 81.8 | 44.8 |
| disconnect | maglev | 3/3 | 77.7 | 40.6 |
| recover-limit | baseline | 3/3 | 69.4 | 32.9 |
| recover-limit | maglev | 3/3 | 68.7 | 32.1 |
| large-fast | baseline | 3/3 | 123.6 | 86.8 |
| large-fast | maglev | 3/3 | 102.1 | 65.1 |
