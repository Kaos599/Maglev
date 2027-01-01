# Native Regressions Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| fast-disk | maglev | baseline | 91.6333 | 97.4033 | -7.343 | -7.629 | 0.316 |
| fast-disk | maglev | old8 | 91.6333 | 67.1245 | 10.279 | 9.967 | 0.312 |
| fast-disk | maglev | default | 91.6333 | 89.3823 | 8.049 | 8.041 | 0.013 |
| fast-disk | default | old8 | 89.3823 | 67.1245 | 9.393 | 9.15 | 0.266 |
| flat-hop | maglev | baseline | 18.9927 | 19.1436 | -0.09 | -0.395 | 0.312 |
| flat-hop | maglev | old8 | 18.9927 | 19.2026 | -0.34 | 0.086 | 0.312 |
| flat-hop | maglev | default | 18.9927 | 19.4702 | -0.227 | -0.227 | 0.001 |
| flat-hop | default | old8 | 19.4702 | 19.2026 | 0.315 | 0.359 | 0.312 |
| metro | maglev | baseline | 30.4873 | 30.5776 | -0.249 | -0.562 | 0.312 |
| metro | maglev | old8 | 30.4873 | 33.459 | -3.275 | -3.557 | 0.313 |
| metro | maglev | default | 30.4873 | 33.1602 | -2.673 | -2.734 | 0.062 |
| metro | default | old8 | 33.1602 | 33.459 | -0.354 | -0.574 | 0.25 |
| weak-peer | maglev | baseline | 45.4302 | 37.6934 | 8.104 | 7.822 | 0.281 |
| weak-peer | maglev | old8 | 45.4302 | 39.8828 | 4.324 | 4.051 | 0.273 |
| weak-peer | maglev | default | 45.4302 | 39.105 | 8.746 | 8.65 | 0.062 |
| weak-peer | default | old8 | 39.105 | 39.8828 | 0.43 | 0.184 | 0.211 |
