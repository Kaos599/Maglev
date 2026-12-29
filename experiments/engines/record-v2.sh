#!/usr/bin/env bash
# Each CPU proceeds to the next suite as soon as its own queue drains.
set -euo pipefail
cd "$(dirname "$0")"
dest=${1:?choose a new output directory}
mkdir "$dest"
export MAGLEV_BENCH_ENGINES=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
git rev-parse HEAD > "$dest/revision"
(cd "$MAGLEV_BENCH_ENGINES" && sha256sum maglev baseline aria mister fluxdown fluxdown-agent fluxdownd measure) > "$dest/binaries.sha256"
sha256sum *.py *.sh > "$dest/scripts.sha256"
matrix=('elastic busy short lan' 'bt-medium bt-small single redirect disconnect'
    'bt-large staggered limited shared small' 'opens-up sequential no-validator slow-lane distance per-flow')
field=('mobile-rtt' 'recover-limit' 'delayed-limit' 'mobile-tail large-fast edge-redirect')
repeat=('elastic' 'bt-medium staggered shared redirect short slow-lane'
    'bt-large opens-up limited busy distance lan' 'bt-small single sequential no-validator disconnect per-flow small')
worker() {
    local cpu=$1
    local -a cases engines=(maglev baseline aria mister fluxdown)
    read -ra cases <<< "${matrix[cpu]}"
    taskset -c "$cpu" ./benchmark.sh --engines "${engines[@]}" --rounds 3 --cases "${cases[@]}" --output "$dest/matrix-$cpu.jsonl"
    read -ra cases <<< "${field[cpu]}"
    taskset -c "$cpu" ./benchmark.sh --field --engines "${engines[@]}" --rounds 3 --cases "${cases[@]}" --output "$dest/field-$cpu.jsonl"
    read -ra cases <<< "${repeat[cpu]}"
    taskset -c "$cpu" ./benchmark.sh --seed 1793 --engines fluxdown mister aria maglev --rounds 3 --cases "${cases[@]}" --output "$dest/repeat-$cpu.jsonl"
}
pids=()
for cpu in 0 1 2 3; do
    worker "$cpu" &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
((status == 0)) || exit "$status"
for suite in matrix field repeat; do
    flags=()
    if [[ $suite == field ]]; then flags+=(--field); fi
    cat "$dest/$suite"-[0-3].jsonl > "$dest/$suite.jsonl"
    python3 summarize.py "${flags[@]}" "$dest/$suite.jsonl" > "$dest/$suite.md"
done
