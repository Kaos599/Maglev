# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| disconnect | maglev | 3/3 | 82.0 | 42.4 |
| disconnect | baseline | 3/3 | 78.4 | 44.7 |
| disconnect | aria | 3/3 | 104.6 | 77.1 |
| disconnect | mister | 3/3 | 216.5 | 99.5 |
| disconnect | fluxdown | 3/3 | 223.6 | 170.9 |
| large-fast | maglev | 3/3 | 103.7 | 67.0 |
| large-fast | baseline | 3/3 | 176.8 | 143.3 |
| large-fast | aria | 3/3 | 203.9 | 176.4 |
| large-fast | mister | 3/3 | 226.4 | 110.1 |
| large-fast | fluxdown | 3/3 | 269.2 | 222.3 |
