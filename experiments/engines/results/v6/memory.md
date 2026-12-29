# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 4 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| metro | baseline | 4/4 | 79.3 | 41.6 |
| metro | maglev | 4/4 | 71.5 | 32.2 |
| metro | old8 | 4/4 | 72.7 | 35.4 |
| metro | default | 4/4 | 74.9 | 35.0 |
| flat-hop | baseline | 4/4 | 58.3 | 21.7 |
| flat-hop | maglev | 4/4 | 59.2 | 21.4 |
| flat-hop | old8 | 4/4 | 58.4 | 21.7 |
| flat-hop | default | 4/4 | 58.6 | 18.6 |
| weak-peer | baseline | 4/4 | 95.0 | 56.6 |
| weak-peer | maglev | 4/4 | 76.2 | 39.2 |
| weak-peer | old8 | 4/4 | 79.5 | 39.9 |
| weak-peer | default | 4/4 | 76.0 | 37.8 |
| fast-disk | baseline | 4/4 | 113.3 | 75.6 |
| fast-disk | maglev | 4/4 | 126.9 | 88.8 |
| fast-disk | old8 | 4/4 | 121.2 | 83.4 |
| fast-disk | default | 4/4 | 92.3 | 49.3 |
