# Quiet Regressions

| case | candidate | against | a_s | b_s | paired_ms | separate_ms | pct | paired_pct | faster | lead | cpu_ms | rss_KiB | requests | refusals | excess_B | peak | omit_min_ms | omit_max_ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ferry | maglev | baseline | 2.0617 | 2.0521 | 9.7 | 9.7 | 0.473 | 0.475 | 1 | False | -8.8 | 164.0 | 0.0 | 0.0 | 0.0 | 0.0 | 3.8 | 15.6 |
| recover-limit | maglev | baseline | 7.9286 | 7.8069 | 105.65 | 121.65 | 1.558 | 1.388 | 1 | False | -21.1 | 834.0 | 0.0 | 0.0 | 0.0 | 0.0 | 13.4 | 197.9 |
| shared-5 | maglev | baseline | 1.6875 | 1.6768 | 0.35 | 10.7 | 0.638 | 0.022 | 2 | False | 55.2 | 30.0 | 0.0 | 0.0 | 0.0 | 0.0 | -3.3 | 4.0 |
