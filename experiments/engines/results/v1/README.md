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
