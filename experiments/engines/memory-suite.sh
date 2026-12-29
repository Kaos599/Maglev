#!/usr/bin/env bash
set -eu
exec unshare -Urn -- bash -ec '
    ip link set lo up
    exec python3 "$@"
' engines "$(dirname "$0")/memory_suite.py" "$@"
