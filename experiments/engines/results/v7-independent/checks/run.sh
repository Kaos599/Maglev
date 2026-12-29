#!/bin/bash
D=$(cd "$(dirname "$0")"/.. && pwd)
cd "$D/source"
source ~/.cargo/env
run() {
 local label="$1"; shift
 printf '%s %s\n' "$label" "$*" >> "$D/checks/commands"
 "$@" >"$D/checks/$label.log" 2>&1
 echo "$label $?" | tee -a "$D/checks/status"
}
case "$1" in
rust) run rust cargo test --locked --manifest-path native/maglev-core/Cargo.toml --no-default-features --lib -j 4 ;;
app) run ts npx --no-install tsc --noEmit
run search node scripts/test-search.js
run parts node scripts/test-download-parts.js
run app npm run check ;;
models) run adaptive npm run models -- specs/adaptive-connections
run wake npm run models -- specs/torrent-admission/CheckWake.cfg ;;
python) cd experiments/engines && run python python3 -m unittest -v ;;
esac
