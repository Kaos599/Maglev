#!/bin/bash
set -euxo pipefail
arch=$1
dest=$2
mkdir "$dest"
mkdir "$dest"/{suite,unseen,turnover,regressions}
cp ../source/experiments/engines/results/v7/turnover/seed.txt "$dest/turnover/"
if [[ "$arch" == arm64 ]]; then
    image=python:3.12-slim
    modes=(maglev default baseline)
    workers=(0 1 2 3 4)
else
    image=python:3.12-bookworm
    modes=(maglev aria mister fluxdown baseline)
    workers=(1 2 3 4)
fi
docker image inspect --platform linux/"$arch" --format '{{.Id}}' "$image" > "$dest/image.txt"
shasum -a 256 instrumented/*.py run-batch.sh > "$dest/scripts.sha256"
printf 'rounds=5\nseed=39117\nengines=%s\n' "${modes[*]}" > "$dest/suite/settings.txt"
printf 'rounds=4\nseed=193751\n' > "$dest/regressions/settings.txt"
(cd "$arch"; shasum -a 256 baseline maglev measure; if [[ $arch == amd64 ]]; then shasum -a 256 aria mister Mister*/misterdownloadmanager fluxdown fluxdown-agent fluxdownd; fi) > "$dest/binaries.sha256"
worker() {
    local cpu=$1
    docker run --rm --network none --cpuset-cpus="$cpu" --cpus=1 --memory=1280m \
      --cap-drop ALL --security-opt=no-new-privileges --platform "linux/$arch" \
      -v "$PWD/$arch:/engines:ro" -v "$PWD/instrumented:/h:ro" -v "$PWD/$dest:/d" -w /h \
      -e MAGLEV_BENCH_ENGINES=/tmp/bench -e PYTHONDONTWRITEBYTECODE=1 \
      "$image" bash -eux -o pipefail -c '
        date -u; uname -a; python3 -V
        cat /proc/net/dev /proc/net/route /proc/net/ipv6_route /proc/self/status
        python3 network_gate.py
        arch=$1; cpu=$2; shift 2
        mkdir /tmp/bench
        cp -a /engines/. /tmp/bench/
        (cd /tmp/bench && sha256sum -c /d/binaries.sha256)
        if [[ $cpu == 0 ]]; then
            python3 unseen.py /d/unseen/memory.jsonl --memory
            python3 memory_suite.py --engines baseline maglev old8 default --cases metro flat-hop weak-peer fast-disk --rounds 4 --downloads 4 --interval .025 --output /d/regressions/memory.jsonl
            date -u
            exit
        fi
        i=$((cpu-1))
        if [[ $arch == arm64 ]]; then
            groups=("metro weak-peer no-tag" "flat-hop radio fast-disk" "permit short-quota wide" "variable distant-hop reopening")
            python3 run.py --holdout --engines baseline maglev old8 default --rounds 4 --seed 193751 --cases ${groups[i]} --output /d/regressions/speed-$i.jsonl
            date -u
            python3 turnover.py /d/turnover --shard "$i"
            date -u
            python3 unseen.py /d/unseen/speed-$i.jsonl --shard "$i"
            date -u
        fi
        matrix=("elastic" "bt-medium staggered shared redirect short slow-lane" "bt-large opens-up limited busy distance lan" "bt-small single sequential no-validator disconnect per-flow small")
        field=("mobile-tail large-fast edge-redirect" "recover-limit" "delayed-limit" "mobile-rtt")
        python3 run.py --engines "$@" --rounds 5 --seed 39117 --cases ${matrix[i]} --output /d/suite/matrix-$i.jsonl
        python3 run.py --field --engines "$@" --rounds 5 --seed 39117 --cases ${field[i]} --output /d/suite/field-$i.jsonl
        date -u
      ' worker "$arch" "$cpu" "${modes[@]}"
}
pids=()
for cpu in "${workers[@]}"; do
    worker "$cpu" > "$dest/worker-$cpu.log" 2>&1 &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
(cd "$dest"; shasum -a 256 */*.jsonl binaries.sha256 scripts.sha256 > inputs.sha256)
exit "$status"
