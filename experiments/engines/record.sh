#!/usr/bin/env bash
# Keep completed samples even on interruption. Never overwrite a previous run.
set -euo pipefail
cd "$(dirname "$0")"
dest=$(mktemp -d "results/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
echo "Recording in $dest"
bin=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
{
    git rev-parse HEAD
    git status --short -- . ../../native/maglev-core ":!$dest"
    uname -smr
    python3 --version
    rustc --version
    (cd "$bin" && sha256sum baseline maglev measure aria mister fluxdown fluxdown-agent fluxdownd)
    sha256sum *.py *.sh measure.c ../../native/maglev-core/examples/bench_engine.rs
} > "$dest/manifest.txt"
if [[ ${1:-} == --parallel ]]; then
    python3 parallel.py "$dest"
else
    ./benchmark.sh --engines maglev baseline aria mister fluxdown --rounds 3 --output "$dest/matrix.jsonl"
fi
python3 summarize.py "$dest/matrix.jsonl" > "$dest/report.md"
