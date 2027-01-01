# Native Unseen Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| early-wide | maglev | baseline | 32.8525 | 33.8179 | -1.397 | -1.525 | 0.094 |
| early-wide | maglev | old8 | 32.8525 | 38.3467 | -4.459 | -4.514 | 0.06 |
| early-wide | maglev | default | 32.8525 | 36.2612 | -1.242 | -1.256 | -0.032 |
| early-wide | default | old8 | 36.2612 | 38.3467 | 0.011 | -0.096 | 0.106 |
| fast-disk | maglev | baseline | 113.2319 | 105.6831 | 7.549 | 8.211 | 0.125 |
| fast-disk | maglev | old8 | 113.2319 | 105.3027 | 7.961 | 7.789 | 0.187 |
| fast-disk | maglev | default | 113.2319 | 104.7056 | 2.071 | 2.07 | 0.031 |
| fast-disk | default | old8 | 104.7056 | 105.3027 | -3.718 | -3.803 | 0.084 |
| flat-rate | maglev | baseline | 31.6851 | 28.8433 | 2.084 | 1.93 | 0.107 |
| flat-rate | maglev | old8 | 31.6851 | 34.584 | -2.451 | -2.5 | 0.07 |
| flat-rate | maglev | default | 31.6851 | 34.2036 | -2.831 | -2.844 | -0.005 |
| flat-rate | default | old8 | 34.2036 | 34.584 | -1.698 | -1.812 | 0.107 |
