# Native Unseen Memory Regressions

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| early-wide | default | old8 | 36.2612 | 38.3467 | 0.011 | -0.096 | 0.106 |
| fast-disk | maglev | baseline | 113.2319 | 105.6831 | 7.549 | 8.211 | 0.125 |
| fast-disk | maglev | old8 | 113.2319 | 105.3027 | 7.961 | 7.789 | 0.187 |
| fast-disk | maglev | default | 113.2319 | 104.7056 | 2.071 | 2.07 | 0.031 |
| flat-rate | maglev | baseline | 31.6851 | 28.8433 | 2.084 | 1.93 | 0.107 |
