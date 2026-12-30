# Fresh Maglev Memory Pairs

| case | candidate | against | a_MiB | b_MiB | paired_MiB | anon_MiB | file_MiB |
|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 32.3579 | 31.4839 | 0.262 | 0.137 | 0.109 |
| ferry | maglev | old8 | 32.3579 | 31.9258 | -0.012 | -0.133 | 0.121 |
| ferry | maglev | default | 32.3579 | 32.4067 | 0.139 | 0.068 | 0.063 |
| ferry | default | old8 | 32.4067 | 31.9258 | 0.077 | 0.008 | 0.053 |
| plateau | maglev | baseline | 38.0996 | 44.8848 | -0.667 | -0.748 | 0.124 |
| plateau | maglev | old8 | 38.0996 | 48.5723 | -6.826 | -6.896 | 0.106 |
| plateau | maglev | default | 38.0996 | 48.0312 | -9.529 | -9.582 | 0.059 |
| plateau | default | old8 | 48.0312 | 48.5723 | -1.713 | -1.768 | 0.021 |
| relay | maglev | baseline | 30.9697 | 35.4526 | -4.483 | -4.6 | 0.124 |
| relay | maglev | old8 | 30.9697 | 41.2744 | -12.384 | -12.502 | 0.124 |
| relay | maglev | default | 30.9697 | 39.9414 | -7.819 | -7.91 | 0.052 |
| relay | default | old8 | 39.9414 | 41.2744 | 0.237 | 0.164 | 0.073 |
