#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir matched/output
docker run --rm --network none --cpuset-cpus=5 --cpus=1 --memory=1280m --cap-drop ALL --platform linux/amd64 \
  -v "$PWD/linux/amd64:/engines:ro" -v "$PWD/linux/instrumented:/h:ro" -v "$PWD/matched:/test:ro" \
  -v "$PWD/matched/output:/out" -e MAGLEV_BENCH_ENGINES=/tmp/bench -e PYTHONDONTWRITEBYTECODE=1 \
  -e PYTHONPATH=/h "$(cat linux/emulated/image.txt)" bash -euc '
    python3 /h/network_gate.py
    mkdir /tmp/bench
    cp /engines/{aria,maglev,measure} /tmp/bench
    sha256sum /tmp/bench/* > /out/binaries.sha256
    python3 /test/diagnostic.py'
