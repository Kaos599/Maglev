# Safety

| build | trial | line | case | parts | exit | published | A | B | wait_s | same_offset_s | check |
|---|---|---|---|---|---|---|---|---|---|---|---|
| maglev | frozen-smoke | 1 | stale | 0 | 0 | True | 12582912 | 0 | 8 | 2.6437 | FAIL delay |
| maglev | frozen-smoke | 2 | stale | 2 | 0 | True | 12582912 | 0 | 8 | 1.3217 | FAIL delay |
| maglev | frozen-smoke | 3 | fallback | 0 | 0 | True | 12582912 | 0 | 8 | 0.3907 | FAIL delay |
| maglev | frozen-smoke | 4 | fallback | 2 | 0 | True | 12582912 | 0 | 8 | 0.4523 | FAIL delay |
| maglev | frozen-smoke | 5 | stable | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 6 | stable | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 7 | rotate | 0 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| maglev | frozen-smoke | 8 | rotate | 8 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| maglev | frozen-smoke | 9 | changed | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 10 | changed | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 11 | mixedtag | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 12 | mixedtag | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | frozen-smoke | 13 | full | 0 | 1 | False | 0 | 0 | — | — | pass |
| maglev | frozen-smoke | 14 | full | 8 | 1 | False | 0 | 0 | — | — | pass |
| maglev | frozen-smoke | 15 | 429 | 0 | 0 | True | 12582912 | 0 | 3 | 0.0294 | FAIL delay |
| maglev | frozen-smoke | 16 | 429 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0084 | FAIL delay |
| maglev | frozen-smoke | 17 | 503 | 0 | 0 | True | 12582912 | 0 | 3 | 0.2473 | FAIL delay |
| maglev | frozen-smoke | 18 | 503 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0365 | FAIL delay |
| maglev | frozen-smoke | 19 | 502 | 0 | 0 | True | 12582912 | 0 | 3 | 3.0443 | pass |
| maglev | frozen-smoke | 20 | 502 | 8 | 0 | True | 12582912 | 0 | 3 | 3.0681 | pass |
| baseline | safety1 | 1 | stale | 0 | 0 | True | 12582912 | 0 | 8 | 2.1977 | FAIL delay |
| baseline | safety1 | 2 | stale | 2 | 0 | True | 12582912 | 0 | 8 | 1.4953 | FAIL delay |
| baseline | safety1 | 3 | fallback | 0 | 0 | True | 12582912 | 0 | 8 | 0.5821 | FAIL delay |
| baseline | safety1 | 4 | fallback | 2 | 0 | True | 12582912 | 0 | 8 | 0.4545 | FAIL delay |
| baseline | safety1 | 5 | stable | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | safety1 | 6 | stable | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | safety1 | 7 | rotate | 0 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| baseline | safety1 | 8 | rotate | 8 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| baseline | safety1 | 9 | changed | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | safety1 | 10 | changed | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | safety1 | 11 | mixedtag | 0 | 1 | False | 0 | 0 | — | — | pass |
| baseline | safety1 | 12 | mixedtag | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | safety1 | 13 | full | 0 | 1 | False | 0 | 0 | — | — | pass |
| baseline | safety1 | 14 | full | 8 | 1 | False | 0 | 0 | — | — | pass |
| baseline | safety1 | 15 | 429 | 0 | 0 | True | 12582912 | 0 | 3 | 0.2738 | FAIL delay |
| baseline | safety1 | 16 | 429 | 8 | 0 | True | 12582912 | 0 | 3 | 0.3783 | FAIL delay |
| baseline | safety1 | 17 | 503 | 0 | 0 | True | 12582912 | 0 | 3 | 0.1178 | FAIL delay |
| baseline | safety1 | 18 | 503 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0598 | FAIL delay |
| baseline | safety1 | 19 | 502 | 0 | 0 | True | 12582912 | 0 | 3 | 3.0113 | pass |
| baseline | safety1 | 20 | 502 | 8 | 0 | True | 12582912 | 0 | 3 | 3.0176 | pass |
| head | safety1 | 1 | stale | 0 | 0 | True | 12582912 | 0 | 8 | 1.9012 | FAIL delay |
| head | safety1 | 2 | stale | 2 | 0 | True | 12582912 | 0 | 8 | 1.5048 | FAIL delay |
| head | safety1 | 3 | fallback | 0 | 0 | True | 12582912 | 0 | 8 | 0.6062 | FAIL delay |
| head | safety1 | 4 | fallback | 2 | 0 | True | 12582912 | 0 | 8 | 0.5428 | FAIL delay |
| head | safety1 | 5 | stable | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| head | safety1 | 6 | stable | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| head | safety1 | 7 | rotate | 0 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| head | safety1 | 8 | rotate | 8 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| head | safety1 | 9 | changed | 0 | 1 | False | 0 | 0 | — | — | pass |
| head | safety1 | 10 | changed | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| head | safety1 | 11 | mixedtag | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| head | safety1 | 12 | mixedtag | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| head | safety1 | 13 | full | 0 | 1 | False | 0 | 0 | — | — | pass |
| head | safety1 | 14 | full | 8 | 1 | False | 0 | 0 | — | — | pass |
| head | safety1 | 15 | 429 | 0 | 0 | True | 12582912 | 0 | 3 | 0.1396 | FAIL delay |
| head | safety1 | 16 | 429 | 8 | 0 | True | 12582912 | 0 | 3 | 0.1551 | FAIL delay |
| head | safety1 | 17 | 503 | 0 | 0 | True | 12582912 | 0 | 3 | 0.1779 | FAIL delay |
| head | safety1 | 18 | 503 | 8 | 0 | True | 12582912 | 0 | 3 | 0.1892 | FAIL delay |
| head | safety1 | 19 | 502 | 0 | 0 | True | 12582912 | 0 | 3 | 3.0131 | pass |
| head | safety1 | 20 | 502 | 8 | 0 | True | 12582912 | 0 | 3 | 3.0079 | pass |
| maglev | safety1 | 1 | stale | 0 | 0 | True | 12582912 | 0 | 8 | 2.2662 | FAIL delay |
| maglev | safety1 | 2 | stale | 2 | 0 | True | 12582912 | 0 | 8 | 1.3763 | FAIL delay |
| maglev | safety1 | 3 | fallback | 0 | 0 | True | 12582912 | 0 | 8 | 0.4642 | FAIL delay |
| maglev | safety1 | 4 | fallback | 2 | 0 | True | 12582912 | 0 | 8 | 0.5495 | FAIL delay |
| maglev | safety1 | 5 | stable | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 6 | stable | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 7 | rotate | 0 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| maglev | safety1 | 8 | rotate | 8 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| maglev | safety1 | 9 | changed | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 10 | changed | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 11 | mixedtag | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 12 | mixedtag | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| maglev | safety1 | 13 | full | 0 | 1 | False | 0 | 0 | — | — | pass |
| maglev | safety1 | 14 | full | 8 | 1 | False | 0 | 0 | — | — | pass |
| maglev | safety1 | 15 | 429 | 0 | 0 | True | 12582912 | 0 | 3 | 0.6372 | FAIL delay |
| maglev | safety1 | 16 | 429 | 8 | 0 | True | 12582912 | 0 | 3 | 0.4672 | FAIL delay |
| maglev | safety1 | 17 | 503 | 0 | 0 | True | 12582912 | 0 | 3 | 0.2361 | FAIL delay |
| maglev | safety1 | 18 | 503 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0538 | FAIL delay |
| maglev | safety1 | 19 | 502 | 0 | 0 | True | 12582912 | 0 | 3 | 3.025 | pass |
| maglev | safety1 | 20 | 502 | 8 | 0 | True | 12582912 | 0 | 3 | 3.0175 | pass |
| baseline | smoke1 | 1 | stale | 0 | 0 | True | 12582912 | 0 | 8 | 2.1153 | FAIL delay |
| baseline | smoke1 | 2 | stale | 2 | 0 | True | 12582912 | 0 | 8 | 1.8225 | FAIL delay |
| baseline | smoke1 | 3 | fallback | 0 | 0 | True | 12582912 | 0 | 8 | 0.3894 | FAIL delay |
| baseline | smoke1 | 4 | fallback | 2 | 0 | True | 12582912 | 0 | 8 | 0.4997 | FAIL delay |
| baseline | smoke1 | 5 | stable | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 6 | stable | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 7 | rotate | 0 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| baseline | smoke1 | 8 | rotate | 8 | 0 | True | 6291456 | 6291456 | — | — | FAIL publication |
| baseline | smoke1 | 9 | changed | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 10 | changed | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 11 | mixedtag | 0 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 12 | mixedtag | 8 | 0 | True | 12582912 | 0 | — | — | pass |
| baseline | smoke1 | 13 | full | 0 | 1 | False | 0 | 0 | — | — | pass |
| baseline | smoke1 | 14 | full | 8 | 1 | False | 0 | 0 | — | — | pass |
| baseline | smoke1 | 15 | 429 | 0 | 0 | True | 12582912 | 0 | 3 | 0.0419 | FAIL delay |
| baseline | smoke1 | 16 | 429 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0219 | FAIL delay |
| baseline | smoke1 | 17 | 503 | 0 | 0 | True | 12582912 | 0 | 3 | 0.251 | FAIL delay |
| baseline | smoke1 | 18 | 503 | 8 | 0 | True | 12582912 | 0 | 3 | 0.0769 | FAIL delay |
| baseline | smoke1 | 19 | 502 | 0 | 0 | True | 12582912 | 0 | 3 | 3.0265 | pass |
| baseline | smoke1 | 20 | 502 | 8 | 0 | True | 12582912 | 0 | 3 | 3.0156 | pass |
