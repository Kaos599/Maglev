# Archive Unseen Memory Regressions

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| early-wide | maglev | baseline | 31.8413 | 29.8447 | 2.131 | 2.131 | 0.0 |
| early-wide | default | old8 | 35.4082 | 34.5967 | 1.091 | 0.838 | 0.12 |
| fast-disk | maglev | default | 80.4976 | 63.5576 | 6.118 | 5.742 | -0.035 |
| flat-rate | maglev | baseline | 30.6475 | 29.6768 | 1.037 | 1.252 | -0.372 |
| flat-rate | default | old8 | 34.4688 | 33.7861 | 0.685 | 0.434 | 0.189 |
