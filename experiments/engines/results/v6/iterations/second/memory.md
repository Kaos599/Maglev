# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 4 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| metro | baseline | 4/4 | 74.9 | 37.9 |
| metro | maglev | 4/4 | 72.2 | 35.4 |
| metro | old8 | 4/4 | 72.1 | 35.2 |
| metro | default | 4/4 | 73.8 | 37.0 |
| flat-hop | baseline | 4/4 | 58.5 | 21.5 |
| flat-hop | maglev | 4/4 | 58.2 | 21.5 |
| flat-hop | old8 | 4/4 | 58.7 | 21.9 |
| flat-hop | default | 4/4 | 58.5 | 21.8 |
| weak-peer | baseline | 4/4 | 96.4 | 59.6 |
| weak-peer | maglev | 4/4 | 78.3 | 41.2 |
| weak-peer | old8 | 4/4 | 83.5 | 46.7 |
| weak-peer | default | 4/4 | 77.9 | 40.9 |
| fast-disk | baseline | 4/4 | 108.9 | 71.7 |
| fast-disk | maglev | 4/4 | 113.2 | 76.7 |
| fast-disk | old8 | 4/4 | 113.4 | 76.4 |
| fast-disk | default | 4/4 | 104.7 | 67.5 |
