# Two simultaneous downloads

Linux isolated loopback on CPU 0. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where both roots are observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.

| Case | Engine | Verified | RSS MiB | PSS MiB |
| --- | --- | --- | ---: | ---: |
| small | maglev | 3/3 | unknown | unknown |
| mobile-rtt | maglev | 3/3 | 35.8 | 23.1 |
| mobile-tail | maglev | 3/3 | 38.9 | 22.7 |
| disconnect | maglev | 3/3 | 40.3 | 25.0 |
| recover-limit | maglev | 3/3 | 31.8 | 18.4 |
| large-fast | maglev | 3/3 | 116.4 | 103.7 |
