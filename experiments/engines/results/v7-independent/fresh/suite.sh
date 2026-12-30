#!/bin/bash
set -eu
cd "$(dirname "$0")"
D=$(cd .. && pwd)
job() {
    local cpu=$1 g=$2 task=$3
    docker run --rm --network none --cpuset-cpus "$cpu" --cpus 1 --memory 950m --tmpfs /disk:size=240m \
    -v "$D/linux/arm64:/engines:ro" -v "$D/source/experiments/engines:/h:ro" -v "$D/fresh:/work:ro" -v "$D/fresh/$dest:/out" -e PYTHONPATH=/h \
    python:3.12-slim python3 -B "/work/$task.py" "$g" "$4" > "$dest/$g-$task-$(basename "$4").log" 2>&1
}
dest=$1
mkdir "$dest"
case "$dest" in
smoke*) job 5 baseline verify /out/baseline-adversarial.jsonl ;;
safety*) for spec in 5:baseline 6:maglev 7:head; do
   ( g=${spec#*:}; c=${spec%:*}; job "$c" "$g" verify "/out/$g-adversarial.jsonl"; job "$c" "$g" collect recheck; job "$c" "$g" collect recheck_limits ) &
done; wait ;;
memory*) for g in maglev head; do job 0 "$g" collect memory; done ;;
bench*) for spec in 5:0 6:1 7:2; do
   ( for g in maglev head; do job "${spec%:*}" "$g" collect "${spec#*:}"; done ) &
done; wait ;;
esac
