# Archive Unseen Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| early-wide | maglev | baseline | 31.8413 | 29.8447 | 2.131 | 2.131 | 0.0 |
| early-wide | maglev | old8 | 31.8413 | 34.5967 | -2.982 | -3.158 | 0.125 |
| early-wide | maglev | default | 31.8413 | 35.4082 | -3.385 | -3.574 | 0.027 |
| early-wide | default | old8 | 35.4082 | 34.5967 | 1.091 | 0.838 | 0.12 |
| fast-disk | maglev | baseline | 80.4976 | 93.0972 | -22.117 | -22.01 | 0.031 |
| fast-disk | maglev | old8 | 80.4976 | 91.6885 | -17.034 | -17.1 | 0.188 |
| fast-disk | maglev | default | 80.4976 | 63.5576 | 6.118 | 5.742 | -0.035 |
| fast-disk | default | old8 | 63.5576 | 91.6885 | -23.277 | -23.656 | 0.255 |
| flat-rate | maglev | baseline | 30.6475 | 29.6768 | 1.037 | 1.252 | -0.372 |
| flat-rate | maglev | old8 | 30.6475 | 33.7861 | -2.535 | -2.441 | 0.004 |
| flat-rate | maglev | default | 30.6475 | 34.4688 | -3.512 | -3.33 | -0.399 |
| flat-rate | default | old8 | 34.4688 | 33.7861 | 0.685 | 0.434 | 0.189 |
