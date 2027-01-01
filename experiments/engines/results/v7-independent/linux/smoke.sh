#!/bin/bash
set -euxo pipefail
mkdir smoke
docker image inspect --platform linux/arm64 --format '{{.Id}}' python:3.12-slim
docker image inspect --platform linux/amd64 --format '{{.Id}}' python:3.12-bookworm
docker run --rm --network none --cpuset-cpus=1 --cpus=1 --memory=1280m \
  --cap-drop ALL --security-opt=no-new-privileges --platform linux/amd64 \
  -v "$PWD/amd64:/engines:ro" -v "$PWD/harness:/h:ro" -v "$PWD/smoke:/d" -w /h \
  -e MAGLEV_BENCH_ENGINES=/tmp/bench -e PYTHONDONTWRITEBYTECODE=1 \
  python:3.12-bookworm bash -eux -o pipefail -c '
    date -u; uname -a; python3 -V
    python3 network_gate.py
    mkdir /tmp/bench
    cp -a /engines/. /tmp/bench/
    cd /tmp/bench
    sha256sum measure aria mister Mister*/misterdownloadmanager fluxdown fluxdown-agent fluxdownd > /d/binaries.sha256
    cd /h
    python3 run.py --engines aria mister fluxdown --rounds 1 --seed 19 --cases small bt-small --timeout 12 --output /d/smoke.jsonl
    date -u
  '
