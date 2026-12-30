#!/bin/bash
set -euxo pipefail
docker run --rm --network none --cpus 3 -v "$PWD/source:/repo:ro" -v "$PWD/checks:/results" -v "$HOME/.cargo/registry/cache:/cache:ro" -v "$HOME/.cargo/registry/index:/index:ro" rust:1.100.0-bookworm bash -euxc '
mkdir -p "$CARGO_HOME/registry"
cp -a /cache /index "$CARGO_HOME/registry/"
export CARGO_TARGET_DIR=/target CARGO_PROFILE_TEST_DEBUG=0
rustc -Vv
cargo test --locked --offline --manifest-path /repo/native/maglev-core/Cargo.toml --no-default-features --lib -j3 --no-run --message-format=json > /results/linux-test-build.jsonl
binary=$(python3 -c "import json;print(next(e[\"executable\"] for e in map(json.loads,open(\"/results/linux-test-build.jsonl\")) if e.get(\"executable\")))")
cp "$binary" /results/linux-lib-tests
sha256sum /results/linux-lib-tests
cargo test --locked --offline --manifest-path /repo/native/maglev-core/Cargo.toml --no-default-features --lib -j3 -- --test-threads=4'
