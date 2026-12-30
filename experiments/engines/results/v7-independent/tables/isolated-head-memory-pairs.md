# Isolated Head Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 32.0996 | 32.6816 | -0.76 | -0.758 | -0.002 |
| ferry | maglev | old8 | 32.0996 | 32.9297 | -0.8 | -0.799 | 0.0 |
| ferry | maglev | default | 32.0996 | 33.2993 | -1.659 | -1.656 | -0.0 |
| ferry | default | old8 | 33.2993 | 32.9297 | 0.543 | 0.543 | 0.0 |
| plateau | maglev | baseline | 32.3428 | 35.0688 | -1.729 | -1.73 | 0.0 |
| plateau | maglev | old8 | 32.3428 | 39.9155 | -8.272 | -8.273 | 0.001 |
| plateau | maglev | default | 32.3428 | 40.2212 | -6.688 | -6.689 | 0.001 |
| plateau | default | old8 | 40.2212 | 39.9155 | 0.659 | 0.658 | 0.0 |
| relay | maglev | baseline | 33.8457 | 31.6592 | 2.206 | 2.207 | -0.0 |
| relay | maglev | old8 | 33.8457 | 40.5854 | -6.37 | -6.369 | -0.0 |
| relay | maglev | default | 33.8457 | 38.8296 | -5.018 | -5.018 | 0.0 |
| relay | default | old8 | 38.8296 | 40.5854 | -1.864 | -1.863 | -0.0 |
