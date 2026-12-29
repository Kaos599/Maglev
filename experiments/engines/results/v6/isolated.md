# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 4 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| metro | baseline | 4/4 | 72.9 | 36.2 |
| metro | maglev | 4/4 | 70.6 | 33.6 |
| metro | old8 | 4/4 | 79.2 | 42.2 |
| metro | default | 4/4 | 72.4 | 35.7 |
| flat-hop | baseline | 4/4 | 58.2 | 21.5 |
| flat-hop | maglev | 4/4 | 58.4 | 21.5 |
| flat-hop | old8 | 4/4 | 58.3 | 21.6 |
| flat-hop | default | 4/4 | 59.2 | 22.3 |
| weak-peer | baseline | 4/4 | 94.2 | 57.4 |
| weak-peer | maglev | 4/4 | 76.7 | 39.9 |
| weak-peer | old8 | 4/4 | 82.1 | 45.3 |
| weak-peer | default | 4/4 | 78.0 | 41.4 |
| fast-disk | baseline | 4/4 | 112.4 | 75.6 |
| fast-disk | maglev | 4/4 | 121.8 | 84.5 |
| fast-disk | old8 | 4/4 | 142.8 | 105.9 |
| fast-disk | default | 4/4 | 129.7 | 92.8 |
