#!/usr/bin/env bash
# Confirmation on a selected Rust revision. Re-run every engine, including all six extra cases.
set -euo pipefail
cd "$(dirname "$0")"
dest=${1:?choose a new output directory}
mkdir "$dest"
rounds=${BENCH_ROUNDS:-3}
seed=${BENCH_SEED:-2927}
export MAGLEV_BENCH_ENGINES=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
mister_app=$(dirname "$(realpath "$MAGLEV_BENCH_ENGINES/mister")")/misterdownloadmanager
if [[ ! -x "$mister_app" ]]; then
    echo "Mister needs its companion executable. Use setup-competitors.sh and keep its symlinks." >&2
    exit 1
fi
engines=(maglev aria mister fluxdown)
if [[ ${BENCH_CONTROL:-0} == 1 ]]; then engines+=(baseline); fi
printf 'rounds=%s\nseed=%s\nengines=%s\n' "$rounds" "$seed" "${engines[*]}" > "$dest/settings.txt"
(cd "$MAGLEV_BENCH_ENGINES" && sha256sum "${engines[@]}" fluxdown-agent fluxdownd measure) > "$dest/binaries.sha256"
(cd "$(dirname "$mister_app")" && sha256sum misterdownloadmanager) > "$dest/mister-app.sha256"
matrix=('elastic' 'bt-medium staggered shared redirect short slow-lane'
    'bt-large opens-up limited busy distance lan' 'bt-small single sequential no-validator disconnect per-flow small')
field=('mobile-tail large-fast edge-redirect' 'recover-limit' 'delayed-limit' 'mobile-rtt')
worker() {
    local i=$1 cpu=$(( $1 + 1 ))
    local -a cases
    read -ra cases <<< "${matrix[i]}"
    taskset -c "$cpu" ./benchmark.sh --engines "${engines[@]}" --rounds "$rounds" --seed "$seed" --cases "${cases[@]}" --output "$dest/matrix-$i.jsonl"
    read -ra cases <<< "${field[i]}"
    taskset -c "$cpu" ./benchmark.sh --field --engines "${engines[@]}" --rounds "$rounds" --seed "$seed" --cases "${cases[@]}" --output "$dest/field-$i.jsonl"
}
pids=()
for index in 0 1 2 3; do
    worker "$index" &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
((status == 0)) || exit "$status"
for suite in matrix field; do
    flags=()
    if [[ $suite == field ]]; then flags+=(--field); fi
    cat "$dest/$suite"-[0-3].jsonl > "$dest/$suite.jsonl"
    python3 summarize.py --rounds "$rounds" "${flags[@]}" "$dest/$suite.jsonl" > "$dest/$suite.md"
done
cat "$dest/matrix.jsonl" "$dest/field.jsonl" | python3 summarize.py --expanded --rounds "$rounds" - > "$dest/expanded.md"
