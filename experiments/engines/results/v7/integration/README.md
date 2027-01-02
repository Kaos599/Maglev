# Integration checks

The timed comparisons used the [frozen binaries](../binaries.sha256). After collection, dev advanced to `0b04eeb37`, including changes to tracker defaults and removable storage detection. Integrating it required regenerating the settings reference and public indexes. The reviewed HTTP scheduler, validator checks and benchmark adapter are unchanged. These integration observations use a separate release build at `573d1d655`. Never pool them with the earlier rotations or use them to rank engines.

From experiments/engines at the integration revision, set MAGLEV_BENCH_ENGINES to an empty directory. Use an empty output directory and run the following commands.

```bash
set -euo pipefail
d="$(mktemp -d)"
./setup-maglev.sh
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 recheck.py "$1/integrity.jsonl"' run "$d"
taskset -c 1 ./benchmark.sh --engines maglev --rounds 1 --seed 39117 --cases bt-small bt-medium bt-large --output "$d/private.jsonl"
taskset -c 1 ./benchmark.sh --engines maglev default --rounds 1 --seed 91573 --field --cases edge-redirect recover-limit --output "$d/http.jsonl"
```

All ten [integrity outcomes](integrity.jsonl) matched, including six rejections without publication. The three [private torrent sizes](private.jsonl) and four [HTTP transfers](http.jsonl) verified. These one-round checks ran alongside local tests. The integrated Rust library passed 2,170 tests with two ignored. The search suite passed 221 checks and the download-parts checks passed.
