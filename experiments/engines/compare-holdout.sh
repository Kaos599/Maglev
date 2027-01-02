#!/usr/bin/env bash
# Same adapters and full rotation across both modes on the two Maglev builds.
set -euo pipefail
cd "$(dirname "$0")"
dest=${1:?choose a new output directory}
mkdir "$dest"
export MAGLEV_BENCH_ENGINES=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
(cd "$MAGLEV_BENCH_ENGINES" && sha256sum baseline maglev measure) > "$dest/binaries.sha256"
sha256sum holdout.py origin.py run.py competitors.py memory_suite.py compare-holdout.sh > "$dest/scripts.sha256"
groups=('metro weak-peer no-tag' 'flat-hop radio fast-disk'
    'permit short-quota wide' 'variable distant-hop reopening')
modes=(baseline maglev old8 default)
pids=()
for i in 0 1 2 3; do
    read -ra cases <<< "${groups[i]}"
    taskset -c "$((i+1))" ./benchmark.sh --holdout --engines "${modes[@]}" --rounds 4 --seed 193751 \
        --cases "${cases[@]}" --output "$dest/speed-$i.jsonl" &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
((status == 0)) || exit "$status"
python3 compare_holdout.py "$dest"/speed-*.jsonl > "$dest/speed.md"
# Separate process groups keep PSS samples independent of the timing runs.
taskset -c 0 ./memory-suite.sh --engines "${modes[@]}" --cases metro flat-hop weak-peer fast-disk \
    --rounds 4 --downloads 4 --interval .025 --output "$dest/memory.jsonl"
python3 memory_summary.py "$dest/memory.jsonl" --cpu 0 --rounds 4 --engines "${modes[@]}" --output "$dest/memory.md"
