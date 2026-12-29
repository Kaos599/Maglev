#!/usr/bin/env bash
# Paired pilots use only previously published cases. The independent profiles stay sealed.
set -euo pipefail
cd "$(dirname "$0")"
dest=${1:?choose a fresh results directory}
parent=$(realpath "$(dirname "$dest")")
(cd "${MAGLEV_BENCH_ENGINES:?provide uninstrumented binaries}"; sha256sum -c "$parent/binaries.sha256")
mkdir "$dest"
git rev-parse HEAD > "$dest/candidate.txt"
git rev-parse "${MAGLEV_BASELINE_REF:?select the reviewed control}" > "$dest/control.txt"
(cd "${MAGLEV_BENCH_ENGINES:?provide uninstrumented binaries}"; sha256sum baseline maglev measure) > "$dest/binaries.sha256"
sha256sum pilot-recovery.sh paired_recovery.py benchmark.sh run.py origin.py field.py memory_suite.py competitors.py > "$dest/scripts.sha256"
modes=(baseline maglev old8 default)
groups=('recover-limit' 'delayed-limit edge-redirect' 'distance shared disconnect slow-lane per-flow' 'elastic')
pids=()
for i in 0 1 2 3; do
    read -ra cases <<< "${groups[i]}"
    flags=()
    if ((i < 2)); then flags+=(--field); fi
    taskset -c "$((i+1))" ./benchmark.sh "${flags[@]}" --engines "${modes[@]}" --rounds 4 --seed 91573 \
        --cases "${cases[@]}" --output "$dest/speed-$i.jsonl" &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
((status == 0)) || exit "$status"
read -ra cases <<< "${groups[*]}"
printf "rounds=4\nseed=91573\n" > "$dest/settings.txt"
(cd "$dest"; sha256sum speed-*.jsonl settings.txt binaries.sha256 > inputs.sha256)
python3 paired_recovery.py pilot "$dest"/speed-*.jsonl --cases "${cases[@]}" > "$dest/paired.md"
