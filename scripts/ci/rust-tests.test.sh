#!/usr/bin/env bash
# The first group can finish only after the second group's failure is visible.
set -euo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
export log
cargo() {
  case " $* " in
    *" --no-run "*) return 0 ;;
    *" -- engine:: "*)
      for ((i=0; i<100; i++)); do
        if grep -Fq '[http_dl::driver::segments::] failed early' "$log"; then
          echo 'saw failure before finishing'
          return 0
        fi
        sleep 0.05
      done
      return 2 ;;
    *" -- http_dl::driver::segments:: "*) echo 'failed early' >&2; return 1 ;;
    *) return 0 ;;
  esac
}
export -f cargo
status=0
bash scripts/ci/rust-tests.sh > "$log" 2>&1 || status=$?
if [[ $status != 1 ]] || ! grep -Fq '[engine::] saw failure before finishing' "$log"; then
  cat "$log"
  echo "Expected live Rust diagnostics and exit 1, got $status" >&2
  exit 1
fi
