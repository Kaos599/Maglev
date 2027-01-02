# Paired differences

Each comparison covers 4 rounds. Times are separate medians. Signed values are medians of within-round differences, candidate Auto minus v6 Auto (baseline) or candidate manual eight (default). Faster counts strictly shorter rounds. Extra bytes compare HTTP payload sent beyond file size, including probes.

| Case | Reference | Reference s | Auto s | Wall ms | Faster | CPU ms | RSS KiB | Requests | Refusals | Extra bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| metro | baseline | 1.7290 | 1.7310 | -14.40 | 2 | -3.75 | -380.0 | +0.0 | +0.0 | +0.0 |
| metro | default | 1.6208 | 1.7310 | +113.40 | 0 | +5.75 | -1022.0 | +5.0 | +0.0 | +0.0 |
| flat-hop | baseline | 0.8500 | 0.8667 | +15.80 | 0 | +16.55 | -182.0 | +0.0 | +0.0 | +0.0 |
| flat-hop | default | 1.0747 | 0.8667 | -203.70 | 4 | -3.60 | -162.0 | -2.0 | +0.0 | -32768.0 |
| permit | baseline | 2.0591 | 2.0752 | +10.60 | 1 | +19.00 | -570.0 | +0.0 | +0.0 | +0.0 |
| permit | default | 2.0112 | 2.0752 | +61.65 | 0 | +4.40 | -1278.0 | -3.0 | -4.0 | +0.0 |
| variable | baseline | 3.9172 | 3.9171 | +31.50 | 1 | -0.85 | -746.0 | +0.0 | +0.0 | +0.0 |
| variable | default | 3.5289 | 3.9171 | +397.30 | 0 | +16.15 | -1048.0 | +4.0 | -4.0 | +0.0 |
| weak-peer | baseline | 1.8185 | 1.8167 | -2.75 | 2 | -10.45 | -436.0 | +0.0 | +0.0 | +0.0 |
| weak-peer | default | 1.4876 | 1.8167 | +326.65 | 0 | +19.75 | -534.0 | +7.0 | +0.0 | -1024.5 |
| radio | baseline | 2.9789 | 2.9859 | +7.05 | 1 | -2.85 | +184.0 | +0.0 | +0.0 | +0.0 |
| radio | default | 2.6265 | 2.9859 | +357.80 | 0 | +3.70 | -554.0 | +4.0 | +0.0 | +0.0 |
| short-quota | baseline | 1.7216 | 1.7231 | -0.10 | 2 | +3.45 | -278.0 | +0.0 | +0.0 | +0.0 |
| short-quota | default | 1.7231 | 1.7231 | -1.55 | 3 | -4.60 | -122.0 | +0.0 | +0.0 | +0.0 |
| wide | baseline | 1.3462 | 1.0886 | -258.05 | 4 | -79.80 | -1446.0 | +0.0 | +0.0 | +0.0 |
| wide | default | 1.0307 | 1.0886 | +56.20 | 0 | +12.20 | -178.0 | +8.0 | +0.0 | +0.0 |
| no-tag | baseline | 1.4089 | 1.4101 | +0.20 | 2 | +10.45 | -122.0 | +0.0 | +0.0 | +0.0 |
| no-tag | default | 1.4112 | 1.4101 | -2.90 | 3 | +1.60 | +84.0 | +0.0 | +0.0 | +0.0 |
| distant-hop | baseline | 2.2048 | 1.7188 | -490.20 | 3 | -10.65 | +1314.0 | +0.0 | +0.0 | +0.0 |
| distant-hop | default | 0.9096 | 1.7188 | +806.95 | 0 | +17.10 | -1516.0 | +12.0 | +0.0 | +0.0 |
| fast-disk | baseline | 1.4766 | 1.4916 | +29.05 | 1 | -45.15 | -1794.0 | +0.0 | +0.0 | +0.0 |
| fast-disk | default | 1.3953 | 1.4916 | +86.95 | 0 | +9.70 | -1584.0 | +8.0 | +0.0 | +0.0 |
| reopening | baseline | 3.3153 | 3.1802 | -172.85 | 3 | +26.60 | +150.0 | +0.0 | +0.0 | +0.0 |
| reopening | default | 3.0032 | 3.1802 | +193.20 | 0 | +21.50 | -354.0 | +4.0 | -4.0 | +0.0 |
