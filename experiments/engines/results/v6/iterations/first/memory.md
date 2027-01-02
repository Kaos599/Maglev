# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 4 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| metro | baseline | 4/4 | 70.4 | 33.3 |
| metro | maglev | 4/4 | 73.0 | 36.1 |
| metro | old8 | 4/4 | 77.1 | 40.1 |
| metro | default | 4/4 | 73.1 | 36.5 |
| flat-hop | baseline | 4/4 | 58.5 | 21.7 |
| flat-hop | maglev | 4/4 | 58.8 | 22.1 |
| flat-hop | old8 | 4/4 | 58.4 | 21.9 |
| flat-hop | default | 4/4 | 58.1 | 21.7 |
| weak-peer | baseline | 4/4 | 95.6 | 58.4 |
| weak-peer | maglev | 4/4 | 76.8 | 40.2 |
| weak-peer | old8 | 4/4 | 82.0 | 44.9 |
| weak-peer | default | 4/4 | 79.7 | 43.1 |
| fast-disk | baseline | 4/4 | 108.3 | 71.6 |
| fast-disk | maglev | 4/4 | 122.3 | 85.5 |
| fast-disk | old8 | 4/4 | 124.7 | 88.0 |
| fast-disk | default | 4/4 | 134.9 | 98.1 |
