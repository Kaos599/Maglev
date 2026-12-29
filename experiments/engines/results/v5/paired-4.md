# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| short | baseline | 3/3 | 62.7 | 25.5 |
| short | maglev | 3/3 | 62.5 | 25.5 |
| single | baseline | 3/3 | 64.0 | 27.2 |
| single | maglev | 3/3 | 62.9 | 25.7 |
| limited | baseline | 3/3 | 65.3 | 28.6 |
| limited | maglev | 3/3 | 65.0 | 28.1 |
| staggered | baseline | 3/3 | 66.5 | 29.6 |
| staggered | maglev | 3/3 | 66.7 | 30.0 |
| sequential | baseline | 3/3 | 59.4 | 22.6 |
| sequential | maglev | 3/3 | 59.8 | 23.1 |
| no-validator | baseline | 3/3 | 58.5 | 21.9 |
| no-validator | maglev | 3/3 | 60.1 | 23.4 |
| disconnect | baseline | 3/3 | 93.3 | 56.5 |
| disconnect | maglev | 3/3 | 77.7 | 40.4 |
