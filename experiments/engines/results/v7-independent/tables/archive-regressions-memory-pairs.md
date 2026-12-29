# Archive Regressions Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| fast-disk | maglev | baseline | 55.8213 | 97.0898 | -39.407 | -39.244 | -0.187 |
| fast-disk | maglev | old8 | 55.8213 | 97.7349 | -33.742 | -33.836 | 0.094 |
| fast-disk | maglev | default | 55.8213 | 96.2969 | -29.858 | -29.949 | 0.079 |
| fast-disk | default | old8 | 96.2969 | 97.7349 | -3.883 | -3.887 | 0.003 |
| flat-hop | maglev | baseline | 21.8628 | 21.8467 | -0.251 | -0.09 | -0.162 |
| flat-hop | maglev | old8 | 21.8628 | 22.0601 | -0.314 | -0.189 | -0.063 |
| flat-hop | maglev | default | 21.8628 | 22.2944 | -0.549 | -0.328 | -0.219 |
| flat-hop | default | old8 | 22.2944 | 22.0601 | 0.234 | 0.131 | 0.03 |
| metro | maglev | baseline | 33.3472 | 33.5674 | -0.22 | 0.059 | -0.215 |
| metro | maglev | old8 | 33.3472 | 36.6992 | -3.482 | -3.449 | -0.093 |
| metro | maglev | default | 33.3472 | 37.0464 | -3.824 | -3.697 | -0.099 |
| metro | default | old8 | 37.0464 | 36.6992 | -0.554 | -0.473 | 0.028 |
| weak-peer | maglev | baseline | 40.4561 | 40.001 | 0.445 | 0.213 | 0.171 |
| weak-peer | maglev | old8 | 40.4561 | 50.4419 | -8.262 | -8.445 | 0.217 |
| weak-peer | maglev | default | 40.4561 | 47.0962 | -5.937 | -5.996 | 0.188 |
| weak-peer | default | old8 | 47.0962 | 50.4419 | -5.458 | -5.52 | 0.062 |
