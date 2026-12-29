#!/usr/bin/env bash
set -eu
script_dir=$(cd "$(dirname "$0")" && pwd)
export PYTHONDONTWRITEBYTECODE=1
export MAGLEV_BENCH_ENGINES=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
exec taskset -c "${MAGLEV_PROFILE_CPU:-0}" unshare -Urn -- bash -ec '
    ip link set lo up
    exec python3 "$@"
' maglev-profiler "$script_dir/maglev-http-startup-profile.py" "$@"
