# Engine comparison

[Auto sampling at range completion](results/v7/README.md) covers the current scheduler and compares it with [reviewed v6](results/v6/README.md). Earlier reports describe different implementations.

[Constrained origins and whole responses](results/v5/README.md)

[Paired Auto comparison and compact memory](results/v4/README.md)

[Expanded 26-case comparison and memory trials](results/v3/README.md)

[Five-round results](results/v2/five-round.md) · [Second pass and memory comparison](results/v2/README.md)

[First pass settings](results/v1/settings.md) · [Parallel comparison](results/v1/retest.md) · [Initial comparison](results/v1/report.md) · [Tuning history](results/v1/README.md)

This Linux experiment exercises the real transfer engines with synthetic HTTP responses and private torrents. It runs outside the app. The repository contains the adapters, fixtures and measurements. The installer fetches upstream releases separately and verifies SHA-256 before extracting.

## Reproduce

Use Linux x86-64 with user and network namespaces, Bash, iproute2, util-linux, Python 3.11+, curl, GNU coreutils, tar, a C compiler and a Rust toolchain with the native build dependencies. The reference run used Rust 1.100.0. Keep commit `10d343ae8` available locally for the old Auto comparison.

```sh
cd experiments/engines
export MAGLEV_BENCH_ENGINES="$(mktemp -d)"
./setup-competitors.sh
./setup-maglev.sh --baseline
./record.sh
```

Run from a clean checkout on an otherwise idle machine. The installer needs Internet access. The benchmark creates a network namespace with only loopback and no external route. It puts 198.51.100.1/32 on loopback for clients that filter 127.0.0.1 tracker responses. Keep that isolation in place. Each transfer has fresh state, output and origin. No public peers or files are involved.

Use `./record.sh --parallel` with at least five available CPU IDs for the follow-up protocol. Three workers each rotate four engines over a disjoint set of cases. The last two run manual eight and sixteen independently across all HTTP cases. The old Auto control follows manual eight on its CPU. Each worker gets one logical CPU and a separate isolated network. All workers share memory, CPU quota and storage. Allow for contention and compare within one protocol.

Each `record.sh` run creates a new directory in `results/` with revision, binary checksums, script checksums, a JSON line per sample and a Markdown report. The runner flushes each row as it completes, refuses to overwrite an output file and keeps diagnostics on the console. For a shorter check or to regenerate a report, run

```sh
./benchmark.sh --cases elastic bt-small --rounds 1 --output smoke.jsonl
python3 summarize.py results/v1/matrix.jsonl
python3 -m unittest
```

## What runs

| Engine | Path and settings |
| --- | --- |
| Maglev | Production Rust engine through [bench_engine.rs](../../native/maglev-core/examples/bench_engine.rs). Explicit experimental Auto (segments 0). The app defaults to manual 8. Direct file output, no Android staging, DHT, PEX, LSD or UPnP. Both Maglev revisions use the same adapter, locked dependencies, no default features and an optimized release build with opt-level 3, 16 codegen units and LTO off. |
| [aria2-next 3.1.5](https://github.com/AnInsomniacy/aria2-next/releases/tag/v3.1.5) | Release CLI without local configuration. Torrent discovery disabled and seed time zero. |
| [Mister Download Manager 0.6.1](https://github.com/anefzaoui/misterdownloadmanager/releases/tag/v0.6.1) | Release CLI get and torrent-get with an empty data directory. |
| [FluxDown 0.6.14](https://github.com/zerx-lab/FluxDown/releases/tag/v0.6.14) | Local CLI for HTTP. Packaged server API for torrents, with its own startup, polling and teardown. |

Competitors use their shipped concurrency settings. These paths differ in startup and exit work. Maglev polls its snapshot every 5 ms and exits after publication or verified completion, without requesting the explicit grace period for seeding. The FluxDown adapter polls every 25 ms. This measures cold-process completion on Linux. It cannot establish Android performance, steady-state engine throughput, power consumption or public swarm behavior.

## Workloads and metrics

[origin.py](origin.py) defines 17 HTTP cases. They cover a tiny file, unrestricted LAN, a 6 MiB file below the split threshold, per-flow and shared bandwidth, added response latency, one or two allowed requests, changing limits, one slow response, a disconnect, a 503, ignored ranges, absent validators and a redirect. Limits apply to concurrent GET bodies over 1 KiB. A lower limit drops excess bodies at chunk boundaries. New requests above the limit get 429 with Retry-After of one second. Delays and pacing use a local clock in user space.

In **elastic**, the first body starts the clock. Each flow can send 1 MiB/s. Capacity changes from 4 to 8 to 16 to 2 at one-second intervals. A perfect scheduler with no overhead could fetch the first 28 MiB in three seconds and the last 8 MiB in four more. A peak of 16 alone does not demonstrate sustained occupancy. **Staggered** uses different timings and caps and was added after the first three tuning passes.

[torrent.py](torrent.py) generates three single-file private torrents with one tracker and one seed. The 4 MiB and 16 MiB cases use 256 KiB pieces. The latter paces each peer connection at approximately 5 MiB/s. The 32 MiB case uses 512 pieces of 64 KiB. All results require successful exit and exact equality of the entire saved file with the seeded bytes.

- Three rounds rotate the first engine by case and round. Engines within each group run sequentially. Each round seeds Python Random with 739 plus the zero-based round number. Generation and final byte comparison are outside the timer.
- Wall time spans process launch through exit. Goodput divides verified payload bytes by wall time. CPU includes user and system time from wait4. Peak RSS is the largest individual process peak in the waited tree. It does not sum concurrent processes. A small C launcher excludes the fixture's resident memory. Timed-out CPU readings are unusable.
- HTTP rows contain requests, refusals, server payload bytes sent (including probes and retries), peak active bodies, last send time relative to first body and per-phase [bytes, peak] by start second. Phase attribution uses the start of each paced chunk. Torrent rows count peer connections.
- Score medians only when every round verifies. Exclude incomplete comparisons from four-way wins. Old Auto is a separate control. The default alias runs the current binary with eight parts, and old8 runs the control with eight parts. A 5% band highlights close results. Three rounds do not support p95 or significance claims. Keep failures in the archive and avoid pooling different builds or scenarios.

## Post-review checks

Use the setup and pinned control revision in [the reviewed comparison](results/v6/README.md). The twelve additional HTTP workloads in [holdout.py](holdout.py) are excluded from the 26-case score. Run `./compare-holdout.sh results/new-run` to rotate both builds in both modes through all four starting positions. The timing workers share a host. Run memory sampling without other jobs using those same executables, since shared code pages affect proportional memory.

For HTTP, the server records the first time its completed writes cover all file offsets. This diagnostic excludes client startup, redirects before the first body request, final publication and shutdown. A cancelled connection can account for bytes the client never reads. Use wall time and byte verification for end-to-end results. The server snapshots counters before shutdown, so late handler writes cannot change saved measurements. The expanded report also recomputes wall-time ranks after omitting each round in turn.

## Second pass

After installing the competitors as above, use four available logical CPUs numbered 0 to 3. The historical control for this run is the v1 manual-tail revision. Both builds run with Auto selected.

```sh
MAGLEV_BASELINE_REF=d4f59db742926cbfa662c9eb8939384ee0886684 ./setup-maglev.sh --baseline
./record-v2.sh results/second-pass
```

The optional `./benchmark.sh --field` suite uses six separate synthetic workloads. They model a shared mobile link, a mobile straggler, recovery from a single-slot limit, a large local copy, a two-slot server with high latency and a delayed redirect. See [field.py](field.py) and [memory_suite.py](memory_suite.py) for sizes, caps and delays. Use `python3 summarize.py --field results/second-pass/field.jsonl` for a separate score.

For the startup diagnostic build Auto at `527cbc07e` with the same adapter and settings, preserve that binary as `$MAGLEV_BENCH_ENGINES/v1`, and keep the d4f59db74 control as baseline. Then run

```sh
./reproduce-maglev-http-startup.sh --v1 "$MAGLEV_BENCH_ENGINES/v1" --output startup.jsonl
python3 summarize-maglev-http-startup.py startup.jsonl > startup.csv
```

The timing wrapper records requests at the origin relative to the parent process clock. The first payload byte includes client startup and network pacing. The last byte recorded there precedes final verification and exit. These diagnostic runs are separate from scoring.

The first scored second-pass candidate is `0d2cb1e54`. The confirmatory run uses the later delayed-response adjustment. To reproduce the initial series with the current harness, build `0d2cb1e54` as the baseline with `setup-maglev.sh`, copy that binary aside, then build the historical control at `d4f59db74` and replace only the maglev binary with the saved candidate before running `record-v2.sh`. For the final confirmation rebuild Maglev from this branch and run `./confirm.sh results/confirmation` on logical CPUs 1–4. It changes the initial payload seed to 2927 and rotates the four engines again. See [memory measurement commands](results/v2/memory/method.txt) for the separate two-process experiment.

For the five-round recovery evaluation, after setting up the final binaries, run

```sh
BENCH_SEED=4111 BENCH_ROUNDS=5 ./confirm.sh results/five-round
```

The script saves worker files as they finish, combines them and produces separate reports. Use `--rounds 5` with `summarize.py` when regenerating these reports.
