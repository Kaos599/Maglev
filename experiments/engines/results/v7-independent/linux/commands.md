# Linux benchmark log

Commands below were executed in this directory, with a new output directory per batch. All source mounts are read-only. The native Rust engine uses the same locked Cargo graph and example adapter at each checkout, verified in the local build log. The archived measurement checkout supplies the fixture scripts. For speed and memory the client is the unmodified release example with explicit optimization 3, 16 codegen units and Cargo LTO false. Release builds have strip enabled by the project. Cargo’s `lto=false` setting permits within-crate thin LTO, as described in the [Cargo profile reference](https://doc.rust-lang.org/cargo/reference/profiles.html#lto). These flags are the setup script's experimental flags, different from the small Android build.

## Setup

```bash
docker run --rm --network none python:3.12-slim sh -c 'uname -a; cat /sys/fs/cgroup/cpu.max; cat /proc/self/status | grep -i allowed; unshare -Urn true; python3 --version'
docker pull rust:1.100.0-bookworm
docker pull --platform linux/amd64 python:3.12-bookworm
docker run --rm --platform linux/amd64 -v "$PWD/../measure/experiments/engines:/h:ro" -v "$PWD:/d" -e MAGLEV_BENCH_ENGINES=/d/amd64 python:3.12-bookworm bash /h/setup-competitors.sh
bash build.sh arm64
bash build-cross.sh amd64
```

Each new Docker container uses a distinct network namespace via --network none. The default container rejected nested unshare with “Operation not permitted”. Its LinuxKit kernel also instantiates inactive GRE and tunnel fallback interfaces in every namespace. The Python guard in network_gate.py checks interface names against a fixed list, verifies only lo is up and rejects external routes. The unmodified Rust adapter accepts only 127.0.0.1 as tracker on this kernel. There is a single private seed per torrent, no public network route, DHT or public sources. All process images are copied into the container before measurements. VM scheduling, shared caches, page cache and other tasks still affect timing.

## Fixtures and timing

```bash
mkdir -p harness
bash adapt.sh > harness.diff
# network_gate.py is provided under harness/
cp -R harness instrumented
python3 instrument.py
bash smoke.sh
bash run-batch.sh arm64 native
```

The smoke run used the original guard-adapted Python harness without extra counters and the three competitor engines while builds were active. It is a setup check with a short 12 s timeout. Recorded engine failures remain in the JSONL and log. The full native batch uses the same Rust source with additional instrumentation only in the Python fixture. instrument.diff records the extra server decision entries with requested start and inclusive end offsets, and the equality checks on every output, including process failures. Repeated starts provide a retry proxy. Server writes beyond covered offsets include probes and abandoned bodies. A request can arrive while another response is in flight. Arrival time alone cannot prove that a request ignored a concurrent refusal. Totals from this synthetic origin do not measure actual network wire bytes. The memory sampler reads /proc, so brief peaks can be missed. Engine startup, publication, polling and process exit are timed. Payload creation and content checks are outside the timer.

Native workers have affinity 1–4, memory worker 0. Each gets a one-CPU cap, 1280 MiB and only loopback. The v7 independent profiles and the holdout timings each rotate baseline, maglev, old8 and default across four starting positions. The 26-case native matrix rotates maglev, default, baseline through five rounds. The separate x86_64 matrix uses the five specified engines and five positions. Each worker has its own CPU quota. The archived run had a shared four-CPU quota. Dedicated Docker copies isolate executable pages in each worker. Each worker runs its cases in sequence and advances independently. Concurrent build activity and unrelated local tests may influence measurements. Avoid comparing absolute times between architectures or drawing Android conclusions.

## Separate translated five-way run

```bash
docker build --platform linux/amd64 --iidfile peer-image.id peer-image
cp -R instrumented/. peer-harness/
patch -p1 -d peer-harness < peer.diff
# prepare.sh and measure-worker.sh are provided under peer-harness/
```

Apple Silicon runs all x86_64 engines including Maglev, the C measurement helper and the fixture Python via Docker Desktop translation. The Maglev binaries are cross-compiled using the pinned Rust compiler on Linux arm64 and Debian's GNU x86_64 toolchain. Any effects of translation are included in observed wall and CPU time. These are distinct builds. The fixed x86_64 fixture has the same 127.0.0.1 tracker as native, and advertises the peer on a separate 198.51.100.1/32 address on lo. The address avoids clients that reject 127.0.0.1 peer addresses. The namespace setup step assigns the address with NET_ADMIN then drops capabilities before running any client. Gate and routing records are in each worker log.

```bash
bash emulated.sh smoke-peer smoke 1
bash smoke-alias.sh smoke-alias smoke 1
cp peer-harness/*.py five-harness/
# slots/cpu-N contains a distinct number per shard. Replay the recorded mapping
# only after other workers have released these CPUs.
mkdir slots
echo 6 > slots/cpu-1
echo 3 > slots/cpu-2
echo 1 > slots/cpu-3
echo 7 > slots/cpu-0
bash five-way.sh emulated
python3 -B audit.py native native > native/audit.jsonl
python3 -B audit.py emulated translated > emulated/audit.jsonl
```

Smoke checks are preliminary only, include compilation load, and use seed 19. The initial smoke uses 127.0.0.1 for both addresses, 12 seconds. smoke-peer and smoke-alias use 35 seconds. The former uses a 127.0.0.1 tracker, the latter 198.51.100.1, with peers at 198.51.100.1 in both checks. smoke-native is the v6 control and measure helper on Linux arm64, four simultaneous processes for a sampler sanity check. None are pooled with the five-round suite.

There is no fallback or replacement for failed trials. The x86_64 suite holds the tracker address at 127.0.0.1 for every engine on all private fixtures. In independent files under emulated/mister-alias/, each torrent shard additionally exercises the original documentation address for Mister after its timed suite. Each diagnostic uses the same seed, round count, engine, CPU, peer address and timeout, changing the tracker address only. These single-client checks are excluded from rankings. The raw terminal run.py logs retain failed transfer diagnostics, while the standard JSONL row may omit CLI text. audit.py checks coverage, file assertions and exits, returning 1 if a transfer failed or a round is missing or duplicated. Input manifests and executable checksums are kept per campaign.

The actual starts were staggered. assign.py watched for completed native workers, and release.py marked other CPUs available four seconds after the parallel campaign reached its expected count. See emulated/affinity.txt. Each workload kept the same CPU across all its rounds. Native workers started at 11:34 UTC while the integrated arm64 build and the x86_64 cross build were still running. The first translated worker started at 11:45 UTC after both builds completed. Policies and settings stayed fixed.
