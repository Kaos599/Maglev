#!/bin/bash
set -euxo pipefail
docker run --rm --network none --cpus 2 -v "$PWD/source/native/maglev-core:/core:ro" -v "$HOME/.cargo/registry/cache:/cache:ro" -v "$HOME/.cargo/registry/index:/index:ro" rust:1.100.0-bookworm bash -euxc '
mkdir -p "$CARGO_HOME/registry"
cp -a /cache /index "$CARGO_HOME/registry/"
mkdir /build
cp -r /core/{Cargo.toml,Cargo.lock,src,examples,vendor} /build/
rustc -Vv
cargo test --locked --offline --manifest-path /build/Cargo.toml --no-default-features --lib -j2 -- --test-threads=4'
