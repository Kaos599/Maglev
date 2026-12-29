# Four simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of 4 per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| metro | baseline | 4/4 | 70.6 | 33.6 |
| metro | maglev | 4/4 | 70.0 | 33.3 |
| metro | old8 | 4/4 | 73.5 | 36.7 |
| metro | default | 4/4 | 73.5 | 37.0 |
| flat-hop | baseline | 4/4 | 58.6 | 21.8 |
| flat-hop | maglev | 4/4 | 58.2 | 21.9 |
| flat-hop | old8 | 4/4 | 58.8 | 22.1 |
| flat-hop | default | 4/4 | 58.5 | 22.3 |
| weak-peer | baseline | 4/4 | 76.6 | 40.0 |
| weak-peer | maglev | 4/4 | 76.9 | 40.5 |
| weak-peer | old8 | 4/4 | 87.4 | 50.4 |
| weak-peer | default | 4/4 | 83.4 | 47.1 |
| fast-disk | baseline | 4/4 | 133.6 | 97.1 |
| fast-disk | maglev | 4/4 | 91.9 | 55.8 |
| fast-disk | old8 | 4/4 | 134.4 | 97.7 |
| fast-disk | default | 4/4 | 133.3 | 96.3 |
