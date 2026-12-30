# Paired differences

Each comparison covers 5 rounds. Times are separate medians. Signed values are medians of within-round differences, candidate Auto minus v6 Auto (baseline) or candidate manual eight (default). Faster counts strictly shorter rounds. Extra bytes compare HTTP payload sent beyond file size, including probes.

| Case | Reference | Reference s | Auto s | Wall ms | Faster | CPU ms | RSS KiB | Requests | Refusals | Extra bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| small | baseline | 0.0157 | 0.0133 | +0.10 | 2 | +0.30 | +36.0 | +0.0 | +0.0 | +0.0 |
| lan | baseline | 0.2404 | 0.1586 | -95.10 | 3 | -73.50 | -988.0 | +0.0 | +0.0 | +0.0 |
| short | baseline | 2.0233 | 2.0242 | +0.90 | 2 | +4.00 | +64.0 | +0.0 | +0.0 | +0.0 |
| per-flow | baseline | 1.2970 | 1.2949 | -2.10 | 3 | -43.60 | -100.0 | +0.0 | +0.0 | +0.0 |
| distance | baseline | 1.7244 | 1.7274 | +2.10 | 2 | -9.80 | -244.0 | +0.0 | +0.0 | +0.0 |
| shared | baseline | 2.6989 | 2.6897 | -9.20 | 3 | +12.30 | -640.0 | +0.0 | +0.0 | +0.0 |
| single | baseline | 3.0443 | 3.0481 | +3.80 | 2 | -3.80 | +52.0 | +0.0 | +0.0 | +0.0 |
| limited | baseline | 2.7456 | 2.7347 | -25.00 | 4 | -9.80 | +100.0 | +0.0 | +0.0 | +0.0 |
| elastic | baseline | 10.0376 | 9.3477 | -20.90 | 3 | -9.50 | +244.0 | +0.0 | +0.0 | +0.0 |
| opens-up | baseline | 4.5214 | 4.2781 | -243.00 | 4 | -15.70 | -36.0 | +0.0 | +0.0 | +0.0 |
| staggered | baseline | 4.4584 | 4.4628 | +23.30 | 1 | -8.20 | -156.0 | +0.0 | +0.0 | -17462.0 |
| slow-lane | baseline | 1.3087 | 1.2997 | -10.40 | 5 | -53.80 | -656.0 | +0.0 | +0.0 | +57.0 |
| disconnect | baseline | 0.7801 | 0.7872 | +8.00 | 2 | -8.00 | +64.0 | +0.0 | +0.0 | +0.0 |
| busy | baseline | 1.0329 | 1.0297 | -5.50 | 4 | -9.00 | +352.0 | +0.0 | +0.0 | +0.0 |
| sequential | baseline | 2.4223 | 2.4248 | +1.30 | 2 | +23.30 | -4.0 | +0.0 | +0.0 | +0.0 |
| no-validator | baseline | 2.4215 | 2.4181 | -2.80 | 5 | -15.30 | -96.0 | +0.0 | +0.0 | +0.0 |
| redirect | baseline | 0.8794 | 0.8651 | -14.40 | 3 | -21.60 | -332.0 | +0.0 | +0.0 | +0.0 |
| bt-small | baseline | 0.0682 | 0.0712 | -0.90 | 3 | +3.20 | +872.0 | — | — | — |
| bt-medium | baseline | 3.4999 | 3.5303 | +25.00 | 1 | +20.80 | +184.0 | — | — | — |
| bt-large | baseline | 0.1497 | 0.1552 | -7.60 | 3 | -2.40 | +164.0 | — | — | — |
| mobile-rtt | baseline | 8.6894 | 8.7019 | +12.50 | 2 | +38.10 | -64.0 | +0.0 | +0.0 | +0.0 |
| mobile-tail | baseline | 1.8065 | 1.8004 | -2.30 | 4 | -34.20 | -312.0 | +0.0 | +0.0 | +32.0 |
| recover-limit | baseline | 7.5773 | 7.7800 | +179.80 | 2 | -36.70 | +256.0 | +0.0 | +0.0 | +0.0 |
| large-fast | baseline | 0.5020 | 0.2675 | -76.60 | 4 | -87.10 | +588.0 | +0.0 | +0.0 | +0.0 |
| delayed-limit | baseline | 5.6763 | 5.6614 | -8.10 | 5 | -23.70 | +552.0 | +0.0 | +0.0 | +0.0 |
| edge-redirect | baseline | 1.7066 | 1.6775 | -33.20 | 4 | -22.00 | +1240.0 | +0.0 | +0.0 | +0.0 |
