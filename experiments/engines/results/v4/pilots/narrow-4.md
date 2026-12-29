# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 69.1 | 32.4 |
| short | maglev | 3/3 | 62.4 | 23.1 |
| shared | baseline | 3/3 | 73.9 | 38.5 |
| shared | maglev | 3/3 | 74.0 | 34.7 |
| disconnect | baseline | 3/3 | 95.5 | 55.8 |
| disconnect | maglev | 3/3 | 77.3 | 38.7 |
