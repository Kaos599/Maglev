#!/bin/bash
set -euo pipefail
source_dir=../measure/experiments/engines
for name in run.py origin.py torrent.py holdout.py field.py competitors.py memory_suite.py unseen.py unseen_profiles.py turnover.py; do
    sed 's/{name for _, name in socket.if_nameindex()}/__import__("network_gate").active_interfaces()/g' "$source_dir/$name" > "harness/$name"
    diff -u "$source_dir/$name" "harness/$name" || [[ $? == 1 ]]
done
