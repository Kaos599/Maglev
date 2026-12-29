#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -sm)" != "Linux x86_64" ]]; then
    echo "The pinned competitors are Linux x86_64 binaries." >&2
    exit 1
fi

install_dir=${MAGLEV_BENCH_ENGINES:-/tmp/engines}
mkdir -p "$install_dir"
install_dir=$(cd "$install_dir" && pwd)
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
cd "$staging"

fetch() {
    local url=$1 checksum=$2 file=$3
    curl --fail --silent --show-error --location --retry 2 "$url" --output "$file"
    echo "$checksum  $file" | sha256sum --check
}

fluxdown=https://github.com/zerx-lab/FluxDown/releases/download/v0.6.14
fetch "$fluxdown/FluxDown-CLI-0.6.14-linux-x64.tar.gz" \
    5b0a4efc2d007a551d95c89f9cdccb0da11a6b419328049ecf06febe16769082 fluxdown-cli.tar.gz
fetch "$fluxdown/FluxDown-Server-0.6.14-linux-x64.tar.gz" \
    3babeaa9e637880fcfdfbbe3c3413514431599149e47094e8532099bfd6e286e fluxdown-server.tar.gz
fetch "https://github.com/anefzaoui/misterdownloadmanager/releases/download/v0.6.1/MisterDownloadManager-0.6.1-linux-x86_64.tar.gz" \
    b2b35b757d575698e91cba8f940cd8004ef84616f9d55d6b4896d8fc8c49d5e0 mister.tar.gz
fetch "https://github.com/AnInsomniacy/aria2-next/releases/download/v3.1.5/aria2-next-3.1.5-linux-x86_64" \
    628dc97a0b467e108050e8a454b88ec9e94014605bbc1145a458a9a2de64f119 aria

for archive in fluxdown-cli.tar.gz fluxdown-server.tar.gz mister.tar.gz; do
    tar --extract --gzip --file "$archive" --directory "$install_dir" --no-same-owner
done
install -m 755 aria "$install_dir/aria"
ln -sfn fluxdown-cli-0.6.14-linux-x64/fluxdown "$install_dir/fluxdown"
ln -sfn fluxdown-server-0.6.14-linux-x64/fluxdown-agent "$install_dir/fluxdown-agent"
ln -sfn fluxdown-server-0.6.14-linux-x64/fluxdownd "$install_dir/fluxdownd"
ln -sfn MisterDownloadManager-0.6.1-linux-x86_64/misterdownloadmanager-cli "$install_dir/mister"
echo "Benchmark engines installed in $install_dir"
