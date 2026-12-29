# Fresh Head Memory Regressions

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 41.9585 | 43.2134 | 1.729 | 1.715 | 0.008 |
| plateau | maglev | old8 | 71.6348 | 69.6562 | 1.006 | 1.016 | -0.018 |
| plateau | maglev | default | 71.6348 | 64.1338 | 6.903 | 6.484 | 0.0 |
| relay | maglev | old8 | 39.0767 | 39.9321 | 0.702 | 0.693 | 0.0 |
| relay | default | old8 | 45.5913 | 39.9321 | 5.555 | 5.504 | 0.025 |
