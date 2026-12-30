# Quiet Omit

| case | candidate | against | omit | a_s | b_s | paired_ms | separate_ms | pct | paired_pct | faster | lead |
|---|---|---|---|---|---|---|---|---|---|---|---|
| distant-hop | maglev | baseline | 0 | 1.77 | 2.237 | -474.4 | -467.0 | -20.876 | -21.137 | 2 | True |
| distant-hop | maglev | baseline | 1 | 1.7422 | 2.2438 | -490.7 | -501.6 | -22.355 | -21.976 | 3 | True |
| distant-hop | maglev | baseline | 2 | 1.7422 | 2.237 | -490.7 | -494.8 | -22.119 | -21.976 | 2 | True |
| distant-hop | maglev | baseline | 3 | 1.77 | 2.2438 | -474.4 | -473.8 | -21.116 | -21.137 | 2 | True |
| ferry | maglev | baseline | 0 | 2.0499 | 2.0411 | 15.6 | 8.8 | 0.431 | 0.767 | 1 | False |
| ferry | maglev | baseline | 1 | 2.0499 | 2.063 | 3.8 | -13.1 | -0.635 | 0.184 | 1 | False |
| ferry | maglev | baseline | 2 | 2.0736 | 2.0411 | 15.6 | 32.5 | 1.592 | 0.767 | 0 | False |
| ferry | maglev | baseline | 3 | 2.0736 | 2.063 | 3.8 | 10.6 | 0.514 | 0.184 | 1 | False |
| flow-4 | maglev | baseline | 0 | 1.7605 | 2.0316 | -265.3 | -271.1 | -13.344 | -13.096 | 3 | True |
| flow-4 | maglev | baseline | 1 | 2.0265 | 2.0348 | -13.9 | -8.3 | -0.408 | -0.681 | 3 | False |
| flow-4 | maglev | baseline | 2 | 2.0265 | 2.0348 | -13.9 | -8.3 | -0.408 | -0.681 | 3 | False |
| flow-4 | maglev | baseline | 3 | 1.7605 | 2.0316 | -265.3 | -271.1 | -13.344 | -13.096 | 3 | True |
| flow-5 | maglev | baseline | 0 | 1.3173 | 1.3303 | -4.7 | -13.0 | -0.977 | -0.357 | 2 | False |
| flow-5 | maglev | baseline | 1 | 1.319 | 1.3205 | -1.5 | -1.5 | -0.114 | -0.114 | 2 | False |
| flow-5 | maglev | baseline | 2 | 1.319 | 1.3303 | -1.5 | -11.3 | -0.849 | -0.114 | 2 | False |
| flow-5 | maglev | baseline | 3 | 1.3173 | 1.3205 | -4.7 | -3.2 | -0.242 | -0.357 | 3 | False |
| metro | maglev | baseline | 0 | 1.7291 | 1.7633 | -34.2 | -34.2 | -1.94 | -1.94 | 3 | False |
| metro | maglev | baseline | 1 | 1.7394 | 1.7633 | -34.2 | -23.9 | -1.355 | -1.94 | 3 | False |
| metro | maglev | baseline | 2 | 1.7394 | 1.8217 | -105.1 | -82.3 | -4.518 | -5.769 | 3 | False |
| metro | maglev | baseline | 3 | 1.7291 | 1.8217 | -105.1 | -92.6 | -5.083 | -5.769 | 3 | True |
| recover-limit | maglev | baseline | 0 | 8.0485 | 7.8186 | 13.4 | 229.9 | 2.94 | 0.172 | 1 | False |
| recover-limit | maglev | baseline | 1 | 7.8086 | 7.7952 | 13.4 | 13.4 | 0.172 | 0.172 | 1 | False |
| recover-limit | maglev | baseline | 2 | 7.8086 | 7.7952 | 197.9 | 13.4 | 0.172 | 2.603 | 0 | False |
| recover-limit | maglev | baseline | 3 | 8.0485 | 7.8186 | 197.9 | 229.9 | 2.94 | 2.603 | 1 | False |
| shared-5 | maglev | baseline | 0 | 1.695 | 1.676 | 4.0 | 19.0 | 1.134 | 0.239 | 1 | False |
| shared-5 | maglev | baseline | 1 | 1.68 | 1.676 | 4.0 | 4.0 | 0.239 | 0.239 | 1 | False |
| shared-5 | maglev | baseline | 2 | 1.68 | 1.6776 | -3.3 | 2.4 | 0.143 | -0.194 | 2 | False |
| shared-5 | maglev | baseline | 3 | 1.695 | 1.6776 | -3.3 | 17.4 | 1.037 | -0.194 | 2 | False |
