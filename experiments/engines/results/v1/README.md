# Auto tuning history

The [first comparison](report.md) uses a single interleaved [matrix](matrix.jsonl). The [parallel follow-up](retest.md) reruns all four engines and old Auto in [a second matrix](retest.jsonl). Each cell has three fresh runs with the same fixtures and seeds. Compare within each matrix. Affinity, concurrency, order and host drift can affect results. See [method and constraints](../../README.md).

## Builds

- Old Auto uses Maglev `10d343ae8`. This includes the earlier interrupted-write fixes. The original comparison ledger starts from an earlier commit on dev.
- The interleaved run uses Maglev `df92b142b`. Auto measures speed per slot, waits longer on slow flows, allows up to 16 primary slots without Boost and hands off measured slow tails sooner. Torrent checks can wake the scheduler.
- The follow-up uses `527cbc07e` with 256 KiB write blocks for Auto plans above eight slots, a 4 MiB split threshold and one quick reconnect per split run after a broken body with at least 512 KiB successfully written. The mobile Boost floor stays at 8 MiB.
- Linux 6.18.64 x86-64, AMD EPYC 9V74, a four-CPU quota, 16 GiB memory limit, Python 3.12.14. See [binary fingerprints](binaries.sha256). The compared binaries used identical compiler settings for all Maglev revisions. Upstream release flags are outside our control.

## Exploratory runs

The [pilot files](pilots/) record every available exploratory sample, including failures. These runs used evolving adapters and workloads. They do not enter either score. Console output and diagnostic logs are excluded from all JSON records.

| Files | What changed or went wrong |
| --- | --- |
| screen, base1 | The first adapter left the startup hold engaged, then omitted the direct-output storage signal. These failed runs diagnose the adapter. |
| smoke, base2, reference | CLI smoke tests, old Auto vs manual eight (`default`), and competitor screening. FluxDown timed out on elastic with the pilot's 22-second cutoff. All engines received 35 seconds in the main run. |
| torprobe, bt1 | Old Auto torrent checks and the first four-engine tracker run. Variable one-second delays prompted the scheduler wake test. |
| iter1 | Doubling slots reduced per-flow time from 3.03 to 2.03 seconds. Elastic worsened from 13.03 to 15.81 seconds because early refusals stalled growth. The torrent isolation check stopped this pilot after HTTP. |
| iter2 | Longer observations plus earlier handoff reduced slow-lane time from 6.69 to 1.57 seconds. Elastic still took 15.80 seconds. |
| iter3 | One-at-a-time recovery and a longer sampling threshold produced elastic runs of 9.46 and 9.36 seconds. Distance worsened to 2.29 seconds. The main run switched to a rate-based sampling threshold and added staggered limits as a holdout. |

To regenerate the tables from the suite directory, run

```sh
python3 summarize.py results/v1/matrix.jsonl
python3 summarize.py results/v1/retest.jsonl
```

## Parallel results and checks

The archive contains 1,195 samples including pilots. All 300 transfers in each main matrix and all 162 final mode checks passed full byte comparison. The final Auto rerun reached all four limits three times and took a median 9.33 seconds on elastic against 15.04 seconds at the default eight parts. This is still above the seven-second ideal.

Maglev Auto finished first in 7 of 20 cases, including all three private torrents. It was within 5% of the lowest time in 10. It had the lowest peak RSS in 11 and the lowest CPU time in 7. The nearest competitor on the changing 4 → 8 → 16 → 2 origin was Mister at 12.11 seconds against Maglev's 10.53. Maglev reached 16 active responses twice in three runs. Neither result implies a general speed lead. aria2-next won 11 cases, including high latency, redirects and the file without a validator. Maglev keeps that last transfer on one connection to avoid combining different versions.

The original Auto comparison also shows costs. Peak RSS grew by more than 5% on nine scenarios relative to old Auto, even with smaller write buffers. On the single-response origin, the new build took 4.29 seconds twice. In [five additional paired rounds](recheck-single.jsonl) its median was 3.05 seconds against 3.06 for old Auto. The 4.28-second delay appeared once on old Auto. Those extra measurements stay outside the original score.

[Final settings](settings.md) compares Auto, manual eight and manual sixteen. Do not combine the fastest mode from each row into a score. Picking more connections upfront can help when an origin readily serves them. The same strategy draws more refusals on restrictive origins.

| Additional file | Purpose |
| --- | --- |
| par-intermediate.jsonl | Three rounds of the first tuning on CPU 0, to compare with the smaller write blocks and faster reconnect. |
| manual8.jsonl, manual16.jsonl | Fixed-count controls for the second tuning on CPUs 3 and 4. |
| recheck-engine.jsonl | Three Auto rounds of the second tuning without CPU pinning, while other workers were active. Each reached 4 → 8 → 16 → 2. Median time was 9.34 seconds. |
| latest.jsonl | Final build `d4f59db74`. The only further engine change extends early tail handoff to fixed counts. All Auto and fixed-count cases were repeated. The slow-lane, shared, per-flow, disconnect and short fixed tests alternated on CPU 0. Remaining fixed tests ran on CPUs 3 and 4. Auto ran on CPUs 1 and 2. |

The host exposed five logical CPU IDs under a shared quota of four CPUs. Workers ran concurrently with variable overlap. For the four-way comparison the groups in [parallel.py](../../parallel.py) each used a dedicated logical CPU. The baseline ran separately on CPU 3. Each group used a separate network namespace. The extra verification rounds used available CPUs as workers finished. Raw files keep the original worker iteration numbers.

After these measurements, the native regression suite exposed a separate timing case. A broken tail could receive HTML after its original connection finished. The coordinator now checks that tail once alone with backoff before treating a repeated page as an expired link. The transfer fixtures above do not serve HTML. The raw results belong to the revisions listed here.
