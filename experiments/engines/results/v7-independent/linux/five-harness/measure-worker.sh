#!/bin/bash
set -euxo pipefail
date -u; uname -a; python3 -V
ip -o addr show; ip route show table all
cat /proc/self/status
grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
grep -Eq '^CapBnd:[[:space:]]+0+$' /proc/self/status
python3 network_gate.py
mkdir /tmp/bench
cp -a /engines/. /tmp/bench/
(cd /tmp/bench && sha256sum -c /d/binaries.sha256)
i=$1; shift
if [[ $i == smoke ]]; then
    python3 run.py --engines "$@" --rounds 1 --seed 19 --cases small bt-small --timeout 35 --output /d/smoke.jsonl
    exit
fi
matrix=("elastic" "bt-medium staggered shared redirect short slow-lane" "bt-large opens-up limited busy distance lan" "bt-small single sequential no-validator disconnect per-flow small")
field=("mobile-tail large-fast edge-redirect" "recover-limit" "delayed-limit" "mobile-rtt")
python3 run.py --engines "$@" --rounds 5 --seed 39117 --cases ${matrix[i]} --output /d/suite/matrix-$i.jsonl
python3 run.py --field --engines "$@" --rounds 5 --seed 39117 --cases ${field[i]} --output /d/suite/field-$i.jsonl
date -u
if [[ $i != 0 ]]; then
    torrent=(unused bt-medium bt-large bt-small)
    MAGLEV_TORRENT_BIND=198.51.100.1 python3 run.py --engines mister --rounds 5 --seed 39117 --cases "${torrent[i]}" --output /d/mister-alias/diagnostic-$i.jsonl
    date -u
fi
