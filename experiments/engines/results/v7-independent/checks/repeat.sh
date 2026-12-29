#!/bin/bash
set -eu
cd "$(dirname "$0")"/..
dest=$1
shift
test ! -e "checks/$dest.log"
filters=()
for m in $(sed -nE 's/^test ([^ ]+) \.\.\. FAILED$/\1/p' "$@" | sort -u); do filters+=("$m"); done
test "${#filters[@]}" -gt 0
docker run --rm --network none --user 10001:10001 --cap-drop ALL -e HOME=/tmp --cpuset-cpus 4,5 -v "$PWD/checks/linux-lib-tests:/tmp/libtest:ro" -v "$PWD/source:/repo:ro" -w /repo/native/maglev-core rust:1.100.0-bookworm /tmp/libtest --test-threads=1 --exact "${filters[@]}" > "checks/$dest.log" 2>&1
