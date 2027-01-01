# Native Regressions Memory Regressions

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| fast-disk | maglev | old8 | 91.6333 | 67.1245 | 10.279 | 9.967 | 0.312 |
| fast-disk | maglev | default | 91.6333 | 89.3823 | 8.049 | 8.041 | 0.013 |
| fast-disk | default | old8 | 89.3823 | 67.1245 | 9.393 | 9.15 | 0.266 |
| flat-hop | default | old8 | 19.4702 | 19.2026 | 0.315 | 0.359 | 0.312 |
| weak-peer | maglev | baseline | 45.4302 | 37.6934 | 8.104 | 7.822 | 0.281 |
| weak-peer | maglev | old8 | 45.4302 | 39.8828 | 4.324 | 4.051 | 0.273 |
| weak-peer | maglev | default | 45.4302 | 39.105 | 8.746 | 8.65 | 0.062 |
| weak-peer | default | old8 | 39.105 | 39.8828 | 0.43 | 0.184 | 0.211 |
