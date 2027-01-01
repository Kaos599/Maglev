# Overview

| group | engine | against | cases | median_paired_ms | paired_slower | median_pct | median_cpu_ms | median_rss_KiB | more5 | less5 | gains | losses | omit_stable_gains | omit_stable_losses |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| archive-main | maglev | baseline | 26 | -2.55 | 10 | -0.212 | -9.65 | 44.0 | 0 | 5 | elastic, lan, large-fast, opens-up, small |  | 12 | 7 |
| archive-main | maglev | aria | 26 | 200.4 | 17 | 3.745 | -8.05 | -1626.0 | 12 | 8 | bt-large, bt-medium, bt-small, busy, elastic, lan, large-fast, opens-up | delayed-limit, disconnect, distance, edge-redirect, mobile-tail, no-validator, per-flow, recover-limit, redirect, short, slow-lane, staggered | 9 | 17 |
| archive-main | maglev | mister | 26 | -351.05 | 10 | -13.922 | -75.05 | -30768.0 | 9 | 16 | bt-large, bt-medium, bt-small, busy, delayed-limit, disconnect, elastic, lan, large-fast, limited, per-flow, redirect, sequential, shared, single, small | distance, edge-redirect, mobile-tail, no-validator, opens-up, recover-limit, short, slow-lane, staggered | 16 | 9 |
| archive-main | maglev | fluxdown | 26 | -429.45 | 5 | -26.898 | -26.5 | -41512.0 | 4 | 15 | bt-large, bt-medium, bt-small, busy, delayed-limit, disconnect, elastic, lan, limited, mobile-tail, opens-up, per-flow, redirect, slow-lane, small | large-fast, no-validator, short, staggered | 19 | 4 |
| archive-regressions | maglev | baseline | 12 | 0.05 | 6 | 0.085 | -1.85 | -329.0 | 0 | 2 | distant-hop, wide |  | 3 | 5 |
| archive-regressions | maglev | old8 | 12 | 112.675 | 10 | 6.465 | 3.825 | -931.0 | 8 | 1 | flat-hop | distant-hop, fast-disk, metro, radio, reopening, variable, weak-peer, wide | 2 | 10 |
| archive-regressions | maglev | default | 12 | 100.175 | 9 | 6.348 | 7.725 | -544.0 | 8 | 1 | flat-hop | distant-hop, fast-disk, metro, radio, reopening, variable, weak-peer, wide | 3 | 9 |
| archive-regressions | default | old8 | 12 | 2.025 | 9 | 0.08 | -1.725 | -104.0 | 0 | 0 |  |  | 3 | 6 |
| archive-turnover | maglev | baseline | 16 | -0.825 | 7 | 0.097 | 9.525 | 463.0 | 1 | 2 | flow-4, shared-4 | flow-1 | 6 | 6 |
| archive-unseen | maglev | baseline | 13 | 14.6 | 7 | 0.703 | -1.95 | -50.0 | 1 | 0 |  | broken-hop | 5 | 7 |
| archive-unseen | maglev | old8 | 13 | -64.25 | 5 | -1.956 | -1.7 | -652.0 | 3 | 2 | empty-queue, slow-survivor | broken-hop, fixed-one, fixed-three | 8 | 4 |
| archive-unseen | maglev | default | 13 | -63.15 | 5 | -1.857 | 12.85 | -548.0 | 3 | 2 | cycling, slow-survivor | broken-hop, fixed-one, fixed-three | 7 | 4 |
| archive-unseen | default | old8 | 13 | -5.75 | 6 | -0.083 | -7.0 | -154.0 | 0 | 1 | empty-queue |  | 4 | 3 |
| fresh-head | maglev | baseline | 10 | -12.9 | 5 | 0.849 | 7.55 | -38.0 | 4 | 2 | flap, sluice | ferry, narrow, orbit, relay | 3 | 3 |
| fresh-head | maglev | old8 | 10 | 166.8 | 8 | 10.744 | 25.1 | -1302.0 | 6 | 0 |  | edge, embargo, ferry, narrow, orbit, relay | 1 | 6 |
| fresh-head | maglev | default | 10 | 147.5 | 8 | 4.306 | -10.65 | -958.0 | 5 | 2 | ferry, flap | edge, embargo, narrow, orbit, relay | 0 | 7 |
| fresh-head | default | old8 | 10 | -46.8 | 4 | -1.266 | 14.95 | -2.0 | 1 | 3 | edge, fracture, orbit | ferry | 5 | 3 |
| fresh-maglev | maglev | baseline | 10 | 17.35 | 7 | 0.607 | 8.0 | 56.0 | 0 | 1 | orbit |  | 3 | 6 |
| fresh-maglev | maglev | old8 | 10 | 175.15 | 8 | 9.939 | 33.4 | -778.0 | 7 | 0 |  | edge, embargo, ferry, flap, fracture, orbit, relay | 1 | 8 |
| fresh-maglev | maglev | default | 10 | 130.55 | 9 | 8.449 | 6.15 | -676.0 | 7 | 0 |  | edge, embargo, flap, fracture, orbit, plateau, relay | 0 | 8 |
| fresh-maglev | default | old8 | 10 | -3.95 | 4 | 0.542 | -4.0 | -80.0 | 0 | 1 | orbit |  | 4 | 4 |
| native-main | maglev | baseline | 26 | 0.75 | 13 | 0.683 | 7.4 | 164.0 | 9 | 7 | bt-large, bt-medium, lan, large-fast, recover-limit, redirect, single | bt-small, delayed-limit, disconnect, edge-redirect, elastic, mobile-tail, per-flow, small, staggered | 8 | 10 |
| native-main | maglev | default | 26 | -21.9 | 11 | 0.176 | 10.95 | -22.0 | 11 | 12 | bt-large, bt-medium, elastic, lan, large-fast, mobile-rtt, no-validator, opens-up, recover-limit, sequential, slow-lane, staggered | bt-small, busy, delayed-limit, disconnect, distance, edge-redirect, per-flow, redirect, shared, single, small | 12 | 9 |
| native-regressions | maglev | baseline | 12 | -30.325 | 5 | -2.086 | 5.8 | 26.0 | 1 | 1 | distant-hop | metro | 6 | 2 |
| native-regressions | maglev | old8 | 12 | 137.75 | 10 | 4.178 | 0.6 | -380.0 | 6 | 1 | flat-hop | distant-hop, fast-disk, radio, reopening, variable, weak-peer | 2 | 7 |
| native-regressions | maglev | default | 12 | 245.5 | 8 | 8.966 | -13.95 | -20.0 | 7 | 1 | flat-hop | distant-hop, metro, radio, reopening, variable, weak-peer, wide | 2 | 8 |
| native-regressions | default | old8 | 12 | 25.95 | 8 | 0.897 | 4.825 | -191.0 | 1 | 2 | metro, wide | variable | 3 | 5 |
| native-turnover | maglev | baseline | 16 | 97.75 | 12 | 4.785 | 21.85 | 346.0 | 8 | 3 | flow-1, flow-6, shared-2 | flow-3, flow-4, flow-5, flow-7, shared-3, shared-5, shared-6, shared-7 | 3 | 7 |
| native-unseen | maglev | baseline | 13 | 33.8 | 7 | -0.435 | -35.2 | -148.0 | 5 | 2 | date-hint, late-small | broken-hop, empty-queue, fixed-one, late-wide, no-hint | 3 | 6 |
| native-unseen | maglev | old8 | 13 | 147.2 | 8 | -1.425 | 48.1 | -500.0 | 5 | 4 | date-hint, early-small, fixed-three, slow-survivor | broken-hop, empty-queue, fixed-one, flat-rate, late-wide | 4 | 5 |
| native-unseen | maglev | default | 13 | 53.45 | 7 | 0.216 | 10.1 | -680.0 | 5 | 3 | fixed-three, no-hint, slow-survivor | broken-hop, empty-queue, fixed-one, flat-rate, late-wide | 4 | 6 |
| native-unseen | default | old8 | 13 | -10.55 | 5 | -1.288 | 13.9 | 174.0 | 2 | 2 | broken-hop, early-small | fixed-three, no-hint | 5 | 3 |
| quiet | maglev | baseline | 7 | -3.1 | 3 | -0.547 | -15.4 | 164.0 | 0 | 2 | distant-hop, flow-4 |  | 4 | 2 |
| translated-main | maglev | baseline | 26 | -24.15 | 7 | 0.02 | 5.1 | 178.0 | 7 | 10 | bt-small, busy, disconnect, elastic, large-fast, opens-up, per-flow, redirect, sequential, small | bt-large, bt-medium, lan, limited, no-validator, shared, single | 12 | 2 |
| translated-main | maglev | aria | 26 | 257.35 | 17 | 21.142 | 134.55 | -3002.0 | 17 | 7 | bt-large, bt-medium, bt-small, busy, elastic, large-fast, opens-up | disconnect, distance, edge-redirect, lan, limited, mobile-rtt, mobile-tail, no-validator, per-flow, recover-limit, redirect, shared, short, single, slow-lane, small, staggered | 8 | 15 |
| translated-main | maglev | fluxdown | 24 | -638.4 | 6 | -28.768 | -414.9 | -46252.0 | 6 | 15 | bt-large, busy, delayed-limit, disconnect, edge-redirect, elastic, large-fast, mobile-tail, opens-up, per-flow, redirect, sequential, shared, slow-lane, small | lan, limited, no-validator, short, single, staggered | 17 | 4 |
| translated-main | maglev | mister | 23 | 51.2 | 13 | 12.458 | 112.8 | -10024.0 | 13 | 7 | busy, delayed-limit, elastic, large-fast, per-flow, redirect, small | distance, edge-redirect, lan, limited, mobile-tail, no-validator, opens-up, recover-limit, shared, short, single, slow-lane, staggered | 5 | 12 |
