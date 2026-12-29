# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 62.3 | 25.6 |
| short | maglev | 3/3 | 62.7 | 25.9 |
| single | baseline | 3/3 | 62.9 | 26.1 |
| single | maglev | 3/3 | 63.1 | 26.6 |
| limited | baseline | 3/3 | 66.4 | 29.6 |
| limited | maglev | 3/3 | 65.4 | 29.1 |
| staggered | baseline | 3/3 | 66.5 | 29.3 |
| staggered | maglev | 3/3 | 66.2 | 29.2 |
| sequential | baseline | 3/3 | 59.6 | 22.8 |
| sequential | maglev | 3/3 | 59.0 | 22.0 |
| no-validator | baseline | 3/3 | 58.5 | 21.7 |
| no-validator | maglev | 3/3 | 59.5 | 22.8 |
| disconnect | baseline | 3/3 | 74.0 | 37.5 |
| disconnect | maglev | 3/3 | 82.2 | 45.7 |
