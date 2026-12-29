#!/bin/bash
set -euo pipefail
ip addr add 198.51.100.1/32 dev lo
exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs bash /h/measure-worker.sh "$@"
