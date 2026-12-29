#!/bin/bash
set -euxo pipefail
dest=$1
mkdir "$dest"
mkdir "$dest/suite" "$dest/mister-alias"
image=$(cat peer-image.id)
echo "$image" > "$dest/image.txt"
modes=(maglev aria mister fluxdown baseline)
shasum -a 256 five-harness/* five-way.sh > "$dest/scripts.sha256"
printf 'rounds=5\nseed=39117\nengines=%s\n' "${modes[*]}" > "$dest/suite/settings.txt"
(cd amd64; shasum -a 256 "${modes[@]}" measure Mister*/misterdownloadmanager fluxdown-agent fluxdownd) > "$dest/binaries.sha256"
pids=()
used=' '
for i in 1 2 3 0; do
    until [[ -s "slots/cpu-$i" ]]; do sleep 2; done
    cpu=$(cat "slots/cpu-$i")
    [[ "$cpu" =~ ^[0-7]$ && "$used" != *" $cpu "* ]]
    used="$used$cpu "
    printf 'shard=%s cpu=%s\n' "$i" "$cpu" >> "$dest/affinity.txt"
    date -u
    docker run --rm --network none --cpuset-cpus="$cpu" --cpus=1 --memory=1280m \
        --cap-drop ALL --cap-add NET_ADMIN --cap-add SETPCAP --security-opt=no-new-privileges --platform linux/amd64 \
        -v "$PWD/amd64:/engines:ro" -v "$PWD/five-harness:/h:ro" -v "$PWD/$dest:/d" -w /h \
        -e MAGLEV_BENCH_ENGINES=/tmp/bench -e PYTHONDONTWRITEBYTECODE=1 \
        "$image" bash /h/prepare.sh "$i" "${modes[@]}" > "$dest/worker-$cpu.log" 2>&1 &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
(cd "$dest"; shasum -a 256 suite/*.jsonl mister-alias/*.jsonl binaries.sha256 scripts.sha256 > inputs.sha256)
exit "$status"
