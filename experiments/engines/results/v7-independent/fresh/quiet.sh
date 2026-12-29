#!/bin/bash
set -eux
D=$(cd "$(dirname "$0")"/.. && pwd)
cd "$D"
mkdir fresh/quiet
docker run --rm --network none --cpuset-cpus 5 --cpus 1 --memory 950m -v "$D/linux/arm64:/engines:ro" -v "$D/source/experiments/engines:/h:ro" -v "$D/fresh:/work:ro" -v "$D/fresh/quiet:/out" -e PYTHONPATH=/h -e MAGLEV_BENCH_ENGINES=/engines python:3.12-slim python3 -B /work/quiet.py
python3 analyse.py quiet 4 baseline,maglev fresh/quiet/quiet.jsonl
