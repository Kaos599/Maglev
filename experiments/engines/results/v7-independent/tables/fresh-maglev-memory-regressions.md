# Fresh Maglev Memory Regressions

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 32.3579 | 31.4839 | 0.262 | 0.137 | 0.109 |
| ferry | maglev | default | 32.3579 | 32.4067 | 0.139 | 0.068 | 0.063 |
| ferry | default | old8 | 32.4067 | 31.9258 | 0.077 | 0.008 | 0.053 |
| relay | default | old8 | 39.9414 | 41.2744 | 0.237 | 0.164 | 0.073 |
