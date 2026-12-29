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
docker run --rm --platform linux/arm64 --cpus 4 \
    -v "$PWD/../v6/native/maglev-core:/v6:ro" -v "$PWD/../v7/native/maglev-core:/v7:ro" -v "$PWD/../source/native/maglev-core:/head:ro" \
    -v "$PWD/../measure/experiments/engines/measure.c:/measure.c:ro" -v "$PWD/$arch:/out" \
    -v "$HOME/.cargo/registry/cache:/cache:ro" -v "$HOME/.cargo/registry/index:/index:ro" \
    "$image" bash -eux -o pipefail -c '
mkdir -p "$CARGO_HOME/registry"
cp -a /cache /index "$CARGO_HOME/registry/"
rustc -Vv
cargo --version
cc --version
rustup target add x86_64-unknown-linux-gnu
apt-get update
apt-get install -y --no-install-recommends gcc-x86-64-linux-gnu g++-x86-64-linux-gnu libc6-dev-amd64-cross
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=x86_64-linux-gnu-gcc
export CC_x86_64_unknown_linux_gnu=x86_64-linux-gnu-gcc CXX_x86_64_unknown_linux_gnu=x86_64-linux-gnu-g++ AR_x86_64_unknown_linux_gnu=x86_64-linux-gnu-ar
x86_64-linux-gnu-gcc -O2 -Wall /measure.c -o /out/measure
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=3 CARGO_TARGET_DIR=/target
for pair in v6:baseline v7:maglev; do
    cargo build --target x86_64-unknown-linux-gnu --locked --offline --release --no-default-features --example bench_engine --manifest-path "/${pair%:*}/Cargo.toml"
    install -m 755 /target/x86_64-unknown-linux-gnu/release/examples/bench_engine "/out/${pair#*:}"
    sha256sum "/out/${pair#*:}"
done
cd /out
sha256sum measure baseline maglev > binaries.sha256
'
