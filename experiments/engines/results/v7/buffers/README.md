# Write buffers on fast-disk

This is a diagnostic run on the candidate only. It does not count toward the speed or memory comparisons. Reuse the independent fast-disk origin, four concurrent cold processes on CPU 0, one private copy of the patched binary shared by those processes, 25 ms sampling plus scan time and seeds 87361 through 87364. Each transfer writes 86.375 MiB.

[Per-process observations](report.md) · [Raw batches](batches.jsonl) · [Patch](observe.patch)

All 16 outputs verified. Every process used sixteen split buffers over its lifetime. Thirteen of sixteen processes peaked at eight overlapping buffers (2 MiB). The largest peak was sixteen (4 MiB). Per-process median lifetimes ranged from 432 to 1,470 ms. The first batch had much longer write calls than the others. Sums overlap across workers and can exceed the duration of the download. Nothing here isolates the source of the much larger PSS variation.

The [initial report](unfiltered.txt) incorrectly counted Rust temporaries as buffers. The struct update with `..Default::default()` drops one zero-initialized trace for each real one. It records only its end time. The corrected reporter checks that the counts match, requires all other fields on each placeholder to be zero and includes every positive-capacity record. The ranges in this fixture have positive length. No raw lines were removed. Matching byte totals alone cannot exclude missing zero-write buffers.

A record starts just after split buffer allocation and ends when the trace guard drops, just before the buffer. Each array contains the start and end in nanoseconds from that process’s first trace, initial Vec capacity, write count, bytes accepted, total nanoseconds entering the blocking section after the range claim, total nanoseconds spent in write_all_at and the longest such call. These are per-process clocks. Peak MiB sums initial capacities for overlapping lifetimes within a process. It excludes socket buffers, allocator retention and page cache. An allocation need not touch every reserved page.

The write path is synchronous. Entry measures dispatch overhead. Write time includes scheduling and kernel time until the call returns. Neither measures durability or the device queue. This environment uses an overlay filesystem with task delay accounting disabled. No per-file physical queue measurement was available. Concurrent compilation or checks can affect time. Do not compare times with the uninstrumented binaries.

## Reproduce

Use a separate checkout at `9a6007333` for the patched files. Keep the main checkout for the runner and frozen profiles. From the main repository root on a Linux host with the [benchmark prerequisites](../../../README.md) run the following commands.

```bash
set -euo pipefail
out="$(mktemp -d)"
base="$PWD/experiments/engines"
tools="$base/results/v7/buffers"
git worktree add --detach "$out/build" 9a6007333
git -C "$out/build" apply "$tools/observe.patch"
export MAGLEV_BENCH_ENGINES="$out/bin"
"$out/build/experiments/engines/setup-maglev.sh"
export PYTHONPATH="$out/build/experiments/engines:$base"
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 "$1/profile_buffers.py" "$2/batches.jsonl" --collect' run "$tools" "$out"
```

To check the saved observations run `python3 profile_buffers.py batches.jsonl` from this directory. The report requires every process to verify its output and write the expected number of bytes.
