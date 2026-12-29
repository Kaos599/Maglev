# Isolated Maglev Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 31.9917 | 31.6621 | 0.418 | 0.295 | 0.125 |
| ferry | maglev | old8 | 31.9917 | 32.7935 | -0.775 | -0.9 | 0.125 |
| ferry | maglev | default | 31.9917 | 32.8369 | -0.932 | -1.051 | 0.093 |
| ferry | default | old8 | 32.8369 | 32.7935 | -0.018 | -0.018 | 0.031 |
| plateau | maglev | baseline | 31.6357 | 34.9751 | -3.54 | -3.664 | 0.125 |
| plateau | maglev | old8 | 31.6357 | 39.7368 | -8.301 | -8.426 | 0.125 |
| plateau | maglev | default | 31.6357 | 39.2588 | -7.623 | -7.686 | 0.063 |
| plateau | default | old8 | 39.2588 | 39.7368 | -0.486 | -0.549 | 0.062 |
| relay | maglev | baseline | 30.9253 | 32.0312 | -1.251 | -1.377 | 0.125 |
| relay | maglev | old8 | 30.9253 | 42.8188 | -13.637 | -13.732 | 0.124 |
| relay | maglev | default | 30.9253 | 38.0762 | -7.602 | -7.633 | 0.062 |
| relay | default | old8 | 38.0762 | 42.8188 | -3.748 | -3.811 | 0.062 |
