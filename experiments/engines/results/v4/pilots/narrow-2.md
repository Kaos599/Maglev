# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 34.4 | 19.1 |
| short | maglev | 3/3 | 31.3 | 12.2 |
| shared | baseline | 3/3 | 36.4 | 21.0 |
| shared | maglev | 3/3 | 36.4 | 19.8 |
| disconnect | baseline | 3/3 | 44.7 | 31.7 |
| disconnect | maglev | 3/3 | 38.3 | 21.8 |
