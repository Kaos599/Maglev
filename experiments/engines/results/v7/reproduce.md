# Reproduction

Read the [benchmark guide](../../README.md) for prerequisites and differences between clients. The [revision list](revisions.txt) gives the frozen checkout, Rust change, reviewed v6 control, comparison base on dev and starting PR head, in that order. The diagnostic work used the control with a [separate patch](diagnostics/README.md). The scored executables do not include it.

The machine ran Linux x86-64, Python 3.12.14, Rust 1.100.0 and Java 21. CPU affinity permitted IDs 0–4 with a shared quota of four CPUs. Workers use independent loopback network namespaces. The HTTP origin and client share a CPU within each worker. Only the private torrent suite adds a test address to loopback. No public swarms are involved. Both Maglev executables use the same adapter and release settings from setup-maglev.sh, with optimization level 3, 16 code generation units and LTO disabled. Inspect [binary hashes](binaries.sha256) and [source hashes at 7db0be58d](scripts.sha256) separately. Rebuilding can change the binary hash.

Use the current checkout for the commands below. The measurement source is frozen at `7db0be58d`. The current reporters also check saved input hashes and separate calendar-date diagnostics. Run in `experiments/engines`. Relative paths in the checksum files are from this directory except for binary hashes, which are relative to the corresponding installation. Pick a new output directory and an empty installation.

```bash
set -euo pipefail
export MAGLEV_BASELINE_REF=ae5eb60e0878f5a58938e7441961bdcd0d306c5d
export MAGLEV_BENCH_ENGINES="$(mktemp -d)"
d="$(mktemp -d)"
./setup-competitors.sh
./setup-maglev.sh --baseline
(cd "$MAGLEV_BENCH_ENGINES"; sha256sum baseline maglev measure) > "$d/binaries.sha256"
python3 -m unittest
./pilot-recovery.sh "$d/pilot"
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 recheck.py "$1/integrity.jsonl"; taskset -c 0 python3 recheck_limits.py "$1/limits.jsonl"' checks "$d"
```

The pilot and safety commands above ran in parallel. See [pilot conditions](pilot/README.md). For the independent workloads use one worker per CPU and a fifth for memory. The runners copy executables to separate inodes before measuring.

```bash
mkdir "$d/unseen"
pids=()
for i in 0 1 2 3; do
    unshare -Urn -- bash -ec 'ip link set lo up; taskset -c "$1" python3 unseen.py "$2" --shard "$3"' run "$((i+1))" "$d/unseen/speed-$i.jsonl" "$i" &
    pids+=("$!")
done
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 unseen.py "$1" --memory' run "$d/unseen/memory.jsonl" &
pids+=("$!")
for pid in "${pids[@]}"; do wait "$pid"; done
python3 unseen_report.py "$d"/unseen/*.jsonl > "$d/unseen/report.md"
```

The response delay sweep uses the archived seed. The 12 previously published profiles are separate regression tests. They do not enter the 26-case comparison. Use dedicated binary copies for memory, and keep the upstream Mister CLI beside its original companion.

```bash
mkdir "$d/turnover"
cp results/v7/turnover/seed.txt "$d/turnover/"
pids=()
for i in 0 1 2 3; do
    unshare -Urn -- bash -ec 'ip link set lo up; taskset -c "$1" python3 turnover.py "$2" --shard "$3"' run "$((i+1))" "$d/turnover" "$i" &
    pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
(cd "$MAGLEV_BENCH_ENGINES"; sha256sum baseline maglev measure) > "$d/turnover/binaries.sha256"
(cd "$d/turnover"; sha256sum speed-*.jsonl seed.txt binaries.sha256 > inputs.sha256)
python3 turnover.py "$d/turnover" > "$d/turnover/report.md"
reg="$(mktemp -d)"
cp -L "$MAGLEV_BENCH_ENGINES"/{baseline,maglev,measure} "$reg/"
MAGLEV_BENCH_ENGINES="$reg" ./compare-holdout.sh "$d/regressions"
printf 'rounds=4\nseed=193751\n' > "$d/regressions/settings.txt"
(cd "$d/regressions"; sha256sum speed-*.jsonl settings.txt binaries.sha256 > inputs.sha256)
python3 paired_recovery.py regressions "$d"/regressions/speed-*.jsonl > "$d/regressions/paired.md"
BENCH_CONTROL=1 BENCH_ROUNDS=5 BENCH_SEED=39117 ./confirm.sh "$d/suite"
(cd "$d/suite"; sha256sum matrix.jsonl field.jsonl settings.txt binaries.sha256 > inputs.sha256)
python3 paired_recovery.py expanded "$d"/suite/{matrix,field}.jsonl > "$d/suite/paired.md"
```

Use either merged matrix and field files or the individual shards. Counting both would duplicate rounds. Wall time includes process startup and shutdown. Verification compares the complete output with the source outside the timer. Server writes can exceed what the client consumes. RSS and PSS have different accounting, and polling misses short peaks. The memory tests use four processes on independent origins. They do not measure four tasks sharing a single Android runtime.


## Evidence checks

The independent runner records binary hashes, CPU, quota and payload seed per row. The older collectors record build identity per invocation. For the latter, verify the release binaries against the installation before each run. Keep every run in a new directory. The report checks the archive’s input hashes, the campaign binary manifest, seed and round settings. These input manifests were created after collection. They detect later substitutions but cannot authenticate individual rows before archiving. Use the raw outputs in their original directories. The paired tables were reproduced after adding these checks. The independent report was regenerated to separate calendar delays and show early requests.

The coordinator started the response sweep, regression group and five-round comparison in sequence. The separate memory portion of the regression group ran after its timing workers exited. The independent memory group ran beside the independent timing workers on a separate CPU with dedicated binaries. Other processes, system scheduling and storage can still affect results.

For this archive the generated matrix.md, field.md and expanded.md are one level above the raw suite directory so their links resolve. The paired reports stay beside their inputs. The separate buffer diagnostic uses its own [build instructions](buffers/README.md). The independent runner started at `11dce57f4`, which only added pilot evidence after the frozen measurement checkout. To verify the current reporting code, run `sha256sum -c results/v7/reporters.sha256` from experiments/engines. Use the frozen measurement checkout for scripts.sha256.
