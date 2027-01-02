#!/bin/bash
set -eux
mkdir fresh/integration
docker run --rm --network none --cpuset-cpus 5 --cpus 1 --memory 950m --cap-drop ALL -v "$PWD/linux/arm64:/engines:ro" -v "$PWD/linux/instrumented:/h:ro" -v "$PWD/fresh/integration:/out" -w /h -e PYTHONDONTWRITEBYTECODE=1 -e MAGLEV_BENCH_ENGINES=/tmp/bins python:3.12-slim bash -euxc '
python3 network_gate.py
mkdir /tmp/bins
cp /engines/measure /tmp/bins/
cp /engines/head /tmp/bins/maglev
sha256sum /tmp/bins/* >/out/binaries.sha256
python3 run.py --engines maglev --rounds 1 --seed 39117 --cases bt-small bt-medium bt-large --output /out/private.jsonl
python3 run.py --engines maglev default --rounds 1 --seed 91573 --field --cases edge-redirect recover-limit --output /out/http.jsonl'
