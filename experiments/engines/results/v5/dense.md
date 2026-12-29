# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 10 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | baseline | 10/10 | unknown | unknown |
| small | maglev | 10/10 | unknown | unknown |
| disconnect | baseline | 10/10 | 73.7 | 37.2 |
| disconnect | maglev | 10/10 | 75.0 | 38.0 |
