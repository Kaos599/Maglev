# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 30.7 | 18.3 |
| short | maglev | 3/3 | 31.2 | 18.5 |
| single | baseline | 3/3 | 31.0 | 18.3 |
| single | maglev | 3/3 | 31.1 | 18.2 |
| limited | baseline | 3/3 | 31.8 | 19.1 |
| limited | maglev | 3/3 | 31.4 | 19.0 |
| staggered | baseline | 3/3 | 32.6 | 19.9 |
| staggered | maglev | 3/3 | 33.0 | 20.2 |
| sequential | baseline | 3/3 | 29.5 | 16.8 |
| sequential | maglev | 3/3 | 29.3 | 16.4 |
| no-validator | baseline | 3/3 | 29.6 | 17.1 |
| no-validator | maglev | 3/3 | 29.9 | 17.2 |
| disconnect | baseline | 3/3 | 40.6 | 27.8 |
| disconnect | maglev | 3/3 | 36.9 | 24.1 |
