#!/bin/bash
set -eux
docker run --rm --network none --user 10001:10001 --cap-drop ALL -e HOME=/tmp --cpuset-cpus 4,5 -v "$PWD/checks/linux-lib-tests:/tmp/libtest:ro" -v "$PWD/source:/repo:ro" -w /repo/native/maglev-core rust:1.100.0-bookworm /tmp/libtest --test-threads=2 "$@"
