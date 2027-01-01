#!/usr/bin/env bash
# Use the identical adapter, target and compiler settings for both revisions.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
dest=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
mkdir -p "$dest"
dest=$(realpath "$dest")
cc -O2 -Wall experiments/engines/measure.c -o "$dest/measure"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=3
export CARGO_TARGET_DIR="$root/native/maglev-core/target"
build_engine() {
    cargo build --locked --release --no-default-features --example bench_engine --manifest-path "$1/native/maglev-core/Cargo.toml"
    install -m 755 "$CARGO_TARGET_DIR/release/examples/bench_engine" "$dest/$2"
}
if [[ ${1:-} == --baseline ]]; then
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    git archive "${MAGLEV_BASELINE_REF:-10d343ae8}" native/maglev-core | tar -x -C "$tmp"
    cp -r native/maglev-core/examples "$tmp/native/maglev-core/"
    build_engine "$tmp" baseline
fi
build_engine "$root" maglev
