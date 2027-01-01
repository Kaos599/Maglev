# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| disconnect | maglev | 3/3 | 40.9 | 27.9 |
| disconnect | baseline | 3/3 | 39.0 | 27.3 |
| disconnect | aria | 3/3 | 52.0 | 39.8 |
| disconnect | mister | 3/3 | 100.6 | 61.3 |
| disconnect | fluxdown | 3/3 | 112.7 | 92.0 |
| large-fast | maglev | 3/3 | 44.0 | 27.5 |
| large-fast | baseline | 3/3 | 84.6 | 72.6 |
| large-fast | aria | 3/3 | 171.9 | 162.5 |
| large-fast | mister | 3/3 | 101.5 | 60.4 |
| large-fast | fluxdown | 3/3 | 135.4 | 120.4 |
