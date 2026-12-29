#!/bin/bash
set -euxo pipefail
arch=$1
image=rust:1.100.0-bookworm
mkdir -p "$arch"
for origin in v6 v7 source measure; do
    git -C "../$origin" rev-parse HEAD
    git -C "../$origin" ls-tree HEAD native/maglev-core
    shasum -a 256 "../$origin"/native/maglev-core/{examples/bench_engine.rs,Cargo.lock}
done
docker run --rm --platform linux/"$arch" --network none --cpus 6 \
    -v "$PWD/../v6/native/maglev-core:/v6:ro" -v "$PWD/../v7/native/maglev-core:/v7:ro" -v "$PWD/../source/native/maglev-core:/head:ro" \
    -v "$PWD/../measure/experiments/engines/measure.c:/measure.c:ro" -v "$PWD/$arch:/out" \
    -v "$HOME/.cargo/registry/cache:/cache:ro" -v "$HOME/.cargo/registry/index:/index:ro" \
    "$image" bash -eux -o pipefail -c '
mkdir -p "$CARGO_HOME/registry"
cp -a /cache /index "$CARGO_HOME/registry/"
rustc -Vv
cargo --version
cc --version
cc -O2 -Wall /measure.c -o /out/measure
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=3 CARGO_TARGET_DIR=/target
for pair in v6:baseline v7:maglev head:head; do
    cargo build --locked --offline --release --no-default-features --example bench_engine --manifest-path "/${pair%:*}/Cargo.toml"
    install -m 755 /target/release/examples/bench_engine "/out/${pair#*:}"
    sha256sum "/out/${pair#*:}"
done
cd /out
sha256sum measure baseline maglev head > binaries.sha256
'
