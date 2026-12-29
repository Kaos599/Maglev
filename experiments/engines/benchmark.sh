#!/usr/bin/env bash
# Empty network namespace, no external IP route. The tracker address is local to lo.
set -eu
exec unshare -Urn -- bash -ec '
    ip link set lo up
    ip addr add 198.51.100.1/32 dev lo
    export MAGLEV_TORRENT_BIND=198.51.100.1
    exec python3 "$@"
' engines "$(dirname "$0")/run.py" "$@"
