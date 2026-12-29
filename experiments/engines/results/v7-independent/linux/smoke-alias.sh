#!/bin/bash
set -euxo pipefail
dest=$1; shift
mkdir "$dest"
mkdir "$dest/suite"
image=$(cat peer-image.id)
echo "$image" > "$dest/image.txt"
if [[ $1 == smoke ]]; then
    modes=(aria mister fluxdown)
    workers=(smoke)
    rounds=1; seed=19
    shift
else
    modes=(maglev aria mister fluxdown baseline)
    workers=(0 1 2 3)
    rounds=5; seed=39117
fi
shasum -a 256 peer-harness/* smoke-alias.sh > "$dest/scripts.sha256"
printf 'rounds=%s\nseed=%s\nengines=%s\n' "$rounds" "$seed" "${modes[*]}" > "$dest/suite/settings.txt"
(cd amd64; shasum -a 256 "${modes[@]}" measure Mister*/misterdownloadmanager fluxdown-agent fluxdownd) > "$dest/binaries.sha256"
pids=()
for i in "${workers[@]}"; do
    cpu=$1; shift
    docker run --rm --network none --cpuset-cpus="$cpu" --cpus=1 --memory=1280m \
        --cap-drop ALL --cap-add NET_ADMIN --cap-add SETPCAP --security-opt=no-new-privileges --platform linux/amd64 \
        -v "$PWD/amd64:/engines:ro" -v "$PWD/peer-harness:/h:ro" -v "$PWD/$dest:/d" -w /h \
        -e MAGLEV_BENCH_ENGINES=/tmp/bench -e PYTHONDONTWRITEBYTECODE=1 -e MAGLEV_TORRENT_BIND=198.51.100.1 \
        "$image" bash /h/prepare.sh "$i" "${modes[@]}" > "$dest/worker-$cpu.log" 2>&1 &
    pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
(cd "$dest"; find . -name '*.jsonl' -exec shasum -a 256 {} + > inputs.sha256; shasum -a 256 binaries.sha256 scripts.sha256 >> inputs.sha256)
exit "$status"
