# Paired differences

Each comparison covers 4 rounds. Times are separate medians. Signed values are medians of within-round differences, candidate Auto minus v6 Auto (baseline) or candidate manual eight (default). Faster counts strictly shorter rounds. Extra bytes compare HTTP payload sent beyond file size, including probes.

| Case | Reference | Reference s | Auto s | Wall ms | Faster | CPU ms | RSS KiB | Requests | Refusals | Extra bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| recover-limit | baseline | 7.7938 | 7.8087 | +108.00 | 2 | -1.25 | -100.0 | +0.0 | +0.0 | +0.0 |
| recover-limit | default | 7.9028 | 7.8087 | -8.00 | 3 | -23.55 | -1226.0 | +4.0 | -4.0 | +0.0 |
| delayed-limit | baseline | 5.7367 | 5.7120 | -20.05 | 2 | -35.20 | -228.0 | +0.0 | +0.0 | +0.0 |
| delayed-limit | default | 4.9750 | 5.7120 | +769.00 | 1 | -59.95 | -1028.0 | +4.0 | -4.0 | +0.0 |
| edge-redirect | baseline | 2.1825 | 1.6794 | -501.30 | 4 | -57.10 | +1338.0 | +0.0 | +0.0 | +0.0 |
| edge-redirect | default | 1.0225 | 1.6794 | +657.35 | 0 | +20.30 | +638.0 | +16.0 | +0.0 | +0.0 |
| distance | baseline | 1.7252 | 1.7403 | +10.45 | 1 | -2.50 | +514.0 | +0.0 | +0.0 | +0.0 |
| distance | default | 1.0665 | 1.7403 | +678.05 | 0 | +15.15 | -344.0 | +8.0 | +0.0 | +0.0 |
| shared | baseline | 2.6980 | 2.6925 | -4.05 | 3 | -0.40 | -30.0 | +0.0 | +0.0 | +0.0 |
| shared | default | 2.6925 | 2.6925 | -0.25 | 2 | -3.75 | +952.0 | +8.0 | +0.0 | +0.0 |
| disconnect | baseline | 0.8004 | 0.7817 | -19.65 | 3 | -22.45 | -818.0 | +0.0 | +0.0 | +0.0 |
| disconnect | default | 0.5363 | 0.7817 | +244.75 | 0 | +9.45 | -628.0 | +8.0 | +0.0 | +0.0 |
| slow-lane | baseline | 1.3012 | 1.3805 | +22.15 | 2 | +18.30 | -724.0 | +0.0 | +0.0 | -104.5 |
| slow-lane | default | 1.7662 | 1.3805 | -308.35 | 4 | +26.40 | +108.0 | +8.0 | +0.0 | +7422.0 |
| per-flow | baseline | 1.2927 | 1.2908 | -6.30 | 3 | +5.65 | +114.0 | +0.0 | +0.0 | +0.0 |
| per-flow | default | 1.5410 | 1.2908 | -249.60 | 4 | +0.45 | +1000.0 | +8.0 | +0.0 | +0.0 |
| elastic | baseline | 10.3485 | 9.9305 | -1027.15 | 3 | -17.45 | +46.0 | +0.5 | +0.5 | +0.0 |
| elastic | default | 17.2755 | 9.9305 | -7703.25 | 4 | -207.10 | +3332.0 | +16.0 | +1.0 | +0.0 |
