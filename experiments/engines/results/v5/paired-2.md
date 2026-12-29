# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 30.9 | 18.4 |
| short | maglev | 3/3 | 31.0 | 18.5 |
| single | baseline | 3/3 | 30.5 | 17.9 |
| single | maglev | 3/3 | 30.8 | 18.0 |
| limited | baseline | 3/3 | 31.5 | 18.9 |
| limited | maglev | 3/3 | 32.0 | 19.5 |
| staggered | baseline | 3/3 | 33.9 | 21.0 |
| staggered | maglev | 3/3 | 32.6 | 19.7 |
| sequential | baseline | 3/3 | 29.0 | 16.4 |
| sequential | maglev | 3/3 | 29.9 | 17.1 |
| no-validator | baseline | 3/3 | 29.5 | 16.8 |
| no-validator | maglev | 3/3 | 29.7 | 16.9 |
| disconnect | baseline | 3/3 | 37.1 | 24.3 |
| disconnect | maglev | 3/3 | 37.1 | 24.1 |
