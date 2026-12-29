#!/usr/bin/env bash
# Many engine and download tests wait on local servers or hold a process-wide
# test lock. Overlap these waits, but limit CPU contention between the four
# groups so timing-sensitive network fixtures can still make progress.
# Cargo shares one build directory and releases its lock before running tests.
set -euo pipefail
export RUST_TEST_THREADS=2

logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
suite=(cargo test --manifest-path native/maglev-core/Cargo.toml --no-default-features)
# Compile once up front so a compiler error fails immediately with a live log.
"${suite[@]}" --no-run
groups=(engine:: http_dl::driver::segments:: http_dl::driver::stream_run::)
skip=()
pids=()
for group in "${groups[@]}"; do
  # A test matching two filters belongs to the first one. Apply the same
  # partition to every Cargo target, including integration and doc tests.
  "${suite[@]}" -- "$group" "${skip[@]}" > "$logs/$group" 2>&1 &
  pids+=("$!")
  skip+=(--skip "$group")
done
"${suite[@]}" -- "${skip[@]}" > "$logs/remaining" 2>&1 &
pids+=("$!")
groups+=(remaining)

failed=0
for i in "${!pids[@]}"; do
  group=${groups[i]}
  echo "::group::Rust tests ($group)"
  wait "${pids[i]}" || failed=1
  cat "$logs/$group"
  echo "::endgroup::"
done
exit "$failed"
