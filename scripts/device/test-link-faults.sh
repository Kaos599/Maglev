#!/usr/bin/env bash
# On-device fault test for Maglev's link-download engine (multi-part HTTP downloads).
#
# Usage:
#   scripts/device/test-link-faults.sh [--timeout 120] [--port 8766] [--package com.maglev.pr]
#   (Defaults to the PR build. Use --package com.maglev only for an intentional release test.)
#   MAGLEV_HOST_IP=192.168.1.20 ANDROID_SERIAL=XXXX scripts/device/test-link-faults.sh
#
# Needs: one phone on adb (or ANDROID_SERIAL set), screen on and unlocked, Maglev installed, and the Mac and phone on
# the same Wi-Fi. The Mac LAN IP comes from `ipconfig getifaddr en0` unless MAGLEV_HOST_IP is set.
# It starts scripts/device/faultserver.py on the Mac, drives the "Add a link" sheet through uiautomator, waits for
# each file, checks its SHA-256 against the server and prints a PASS/FAIL table. Exit 0 all pass, 1 any FAIL, 2 setup.
#
# SAFETY (the phone is a personal device). This script NEVER runs: pm clear, uninstall, install, settings, reboot,
# force-stop, or anything that touches other apps or other transfers. It only
#   - opens Maglev with a SEND intent and taps the Parts chip and Start in the sheet,
#   - reads /sdcard/Download/Maglev (ls, stat, sha256sum),
#   - deletes ONLY the file a scenario created (not present before it, random per-scenario suffix), and only after its
#     size and SHA-256 match the fixture. A wrong-sized or timed-out file is left in place and reported.
# The test server is stopped on exit by a trap. With no device, or more than one and no ANDROID_SERIAL, it refuses.
set -uo pipefail

PKG="com.maglev.pr"
DIR="/sdcard/Download/Maglev"
PORT="${MAGLEV_FAULT_PORT:-8766}"
TIMEOUT=120

while [ $# -gt 0 ]; do
  case "$1" in
    --timeout) TIMEOUT="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --package) PKG="$2"; shift 2 ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

HERE="$(cd "$(dirname "$0")" && pwd)"
command -v adb >/dev/null 2>&1 || { echo "adb not found on PATH" >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { echo "python3 not found on PATH" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "curl not found on PATH" >&2; exit 2; }
ADB=(adb)

# ---- device guard
if [ -n "${ANDROID_SERIAL:-}" ]; then
  [ "$(adb get-state 2>/dev/null | tr -d '\r')" = "device" ] || { echo "ANDROID_SERIAL=$ANDROID_SERIAL is not on adb" >&2; exit 2; }
else
  ndev=$(adb devices | tr -d '\r' | awk 'NR>1 && $2=="device"' | wc -l | tr -d ' ')
  [ "$ndev" -eq 1 ] || { echo "Need exactly one adb device, found $ndev. Set ANDROID_SERIAL to pick one." >&2; exit 2; }
fi

HOST_IP="${MAGLEV_HOST_IP:-$(ipconfig getifaddr en0 2>/dev/null || true)}"
[ -n "$HOST_IP" ] || { echo "Cannot find the Mac LAN IP. Set MAGLEV_HOST_IP." >&2; exit 2; }

if curl -s --max-time 2 "http://127.0.0.1:$PORT/ctl/state" >/dev/null 2>&1; then
  echo "Something already answers on port $PORT. Stop it or pass --port." >&2; exit 2
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/maglev-link-faults.XXXXXX")"
LOG="$WORK/server.log"
: > "$LOG"
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" >/dev/null 2>&1; true; }
trap cleanup EXIT
trap 'exit 130' INT TERM

# ---- helpers (python3 stdlib only)
cat > "$WORK/ui.py" <<'PY'
import re, sys, xml.etree.ElementTree as ET
xml = sys.stdin.read()
kind, val, package, url = sys.argv[1:]
try:
    page = ET.fromstring(xml[:xml.index('</hierarchy>') + len('</hierarchy>')])
except (ValueError, ET.ParseError):
    sys.exit(1)
nodes = [n for n in page.iter('node') if n.get('package') == package]
if not any(n.get('text') == url for n in nodes):
    sys.exit(1)
matches = [n for n in nodes if n.get(kind) == val and n.get('enabled') != 'false']
if len(matches) != 1:
    sys.exit(1)
bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', matches[0].get('bounds', ''))
if not bounds:
    sys.exit(1)
x1, y1, x2, y2 = map(int, bounds.groups())
if x1 >= x2 or y1 >= y2:
    sys.exit(1)
print((x1 + x2) // 2, (y1 + y2) // 2)
PY
BIND=0.0.0.0
case "$HOST_IP" in 127.0.0.1|10.0.2.2) BIND=127.0.0.1 ;; esac
python3 -I "$HERE/faultserver.py" --bind "$BIND" --port "$PORT" --log "$LOG" >"$WORK/server.out" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 20); do
  curl -s --max-time 1 "http://127.0.0.1:$PORT/ctl/state" >/dev/null 2>&1 && break
  sleep 0.5
done
curl -s --max-time 2 "http://127.0.0.1:$PORT/ctl/state" >/dev/null 2>&1 || { echo "Fault server did not start: $(cat "$WORK/server.out")" >&2; exit 2; }

ctl() { curl -fsS --max-time 120 "http://127.0.0.1:$PORT/ctl/$1"; }
dump_ui() { "${ADB[@]}" exec-out uiautomator dump /dev/tty 2>/dev/null | tr -d '\r'; }

# Match one enabled control on this fixture, then recheck the foreground package.
tap_node() {
  local xml="${3:-$(dump_ui)}" xy
  xy=$(printf '%s' "$xml" | python3 -I "$WORK/ui.py" "$1" "$2" "$PKG" "$url") || return 1
  "${ADB[@]}" shell dumpsys window | awk -v owner="$PKG/" '
    /mCurrentFocus=/ && index($0, " " owner) { found = 1 }
    END { exit !found }' || return 1
  # shellcheck disable=SC2086
  "${ADB[@]}" shell input tap $xy
}

list_files() { # A failed snapshot must never be treated as an empty folder.
  local folder names file
  for folder in "$DIR" "$DIR/Other"; do
    names=$("${ADB[@]}" shell ls -1 "$folder" 2>/dev/null) || return 1
    names=$(printf '%s' "$names" | tr -d '\r')
    while IFS= read -r file; do
      if [ "$file" = "${1}MB-$RUN_ID.bin" ]; then
        printf '%s/%s\n' "$folder" "$file"
      fi
    done <<< "$names"
    if [ "$folder" = "$DIR" ] && ! grep -qxF Other <<< "$names"; then break; fi
  done
  return 0
}

ROWS=()
FAILS=0
R_PARTS=""; R_NOTE=""; R_VERDICT=""; R_MBPS="0"; R_REQ=0; R_429=0; R_WALL=0; R_SHA="-"; R_OPEN=0

# run_scenario <name> <mods> <MB> <parts>: sets the R_* globals.
stop_batch() {
  echo "FAIL $name: $1. Check $url and cancel any unfinished transfer before retrying. Server log: $LOG" >&2
  exit 1
}

run_scenario() {
  local name=$1 mods=$2 n=$3 parts=$4
  local RUN_ID path url evidence
  local want=$((n * 1048576)) before newfile="" xml i st
  R_PARTS="$parts"; R_NOTE=""; R_VERDICT="FAIL"; R_MBPS="0"; R_REQ=0; R_429=0; R_WALL=0; R_SHA="-"; R_OPEN=0
  RUN_ID=$(python3 -I -c 'import secrets; print(secrets.token_hex(8))') || { R_NOTE="No fixture ID"; return; }
  path="/t/$mods/${n}MB-$RUN_ID.bin"
  url="http://$HOST_IP:$PORT$path"
  echo "== $name ($mods, ${n}MB, $parts part(s))"
  ctl reset >/dev/null || { echo "Cannot reset the test server" >&2; exit 1; }
  printf '{"scenario":"%s"}\n' "$name" >> "$LOG"
  before=$(list_files "$n") || { R_NOTE="Cannot read download folder"; return; }
  [ -z "$before" ] || { R_NOTE="Fixture name already exists"; return; }

  "${ADB[@]}" shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1
  "${ADB[@]}" shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "$url" \
    -n "$PKG/com.maglev.MainActivity" >/dev/null 2>&1 || {
      echo "Could not launch $PKG, stopping before any taps" >&2
      exit 2
    }
  xml=""
  for i in $(seq 1 20); do
    xml=$(dump_ui)
    printf '%s' "$xml" | python3 -I "$WORK/ui.py" text Start "$PKG" "$url" >/dev/null && break
    xml=""; sleep 1.5
  done
  [ -n "$xml" ] || { R_NOTE="Add a link sheet (Start) not found in 30s"; return; }
  if tap_node content-desc Change "$xml"; then
    sleep 1
    xml=$(dump_ui)
  fi
  if tap_node content-desc "$parts" "$xml"; then
    sleep 1
  elif [[ "$name" =~ ^(plain|noheadrange|edge-1MB)$ ]] &&
    printf '%s' "$xml" | grep -E 'content-desc="Parts, 1, (small file|this server can.t be split safely|size unknown)"' >/dev/null; then
    R_PARTS=1
    R_NOTE="One part required by file or server"
  else
    R_NOTE="Parts chip $parts not found"
    return
  fi
  tap_node text Start || { R_NOTE="Start vanished after choosing parts"; return; }
  st=$SECONDS

  local size="" deadline=$((SECONDS + TIMEOUT)) got=0 stats
  while [ "$SECONDS" -lt "$deadline" ]; do
    stats=$(python3 -I "$HERE/link-fault-stats.py" "$LOG" "$name" "$path" "$want") || stop_batch "Cannot inspect the transfer log"
    got=$(echo "$stats" | awk '{print $3}')
    if [ "${got:-0}" -ge "$want" ]; then
      newfile=$(list_files "$n") || stop_batch "Cannot inspect download folder"
      [[ "$newfile" != *$'\n'* ]] || stop_batch "Ambiguous fixture paths"
      if [ -n "$newfile" ]; then
        size=$("${ADB[@]}" shell "stat -c %s '$newfile'" 2>/dev/null | tr -d '\r') || stop_batch "Cannot read file size"
        [ "$size" = "$want" ] && break
        newfile=""
      fi
    fi
    sleep 1
  done
  R_WALL=$((SECONDS - st))
  stats=$(python3 -I "$HERE/link-fault-stats.py" "$LOG" "$name" "$path" "$want") || stop_batch "Cannot inspect the transfer log"
  read -r R_REQ R_429 _ _ R_MBPS R_OPEN evidence <<<"$stats"
  if [ -z "$newfile" ]; then
    stop_batch "timed out after ${TIMEOUT}s (server sent ${got:-0}/$want bytes)"
  fi

  local f="$newfile" sha="" exp
  for i in 1 2 3; do
    size=$("${ADB[@]}" shell "stat -c %s '$f'" 2>/dev/null | tr -d '\r') || stop_batch "Cannot read file size"
    [ "$size" = "$want" ] && break
    sleep 2
  done
  if [ "$size" != "$want" ]; then stop_batch "size ${size:-?} != $want; file left in place: $newfile"; fi
  sha=$("${ADB[@]}" shell "sha256sum '$f'" 2>/dev/null | tr -d '\r' | awk '{print $1}') || stop_batch "Cannot read file checksum"
  exp=$(ctl "sha/$n") || stop_batch "Cannot read expected checksum"
  if ! [[ "$sha" =~ ^[0-9a-f]{64}$ ]] || [ "$sha" != "$exp" ]; then stop_batch "sha256 mismatch ($newfile kept)"; fi
  R_SHA="ok"; R_VERDICT="PASS"
  if [ "$evidence" != proven ]; then
    R_VERDICT="FAIL"; R_NOTE="Server log did not prove $name"; return
  fi
  # The generated name was absent before this transfer and the bytes match.
  [ "$R_SHA" = "ok" ] && "${ADB[@]}" shell "rm -f '$f'" >/dev/null 2>&1
}

add_row() { # <name> <parts>  (uses R_*)
  [ "$R_VERDICT" = "FAIL" ] && FAILS=$((FAILS + 1))
  ROWS+=("$(LC_ALL=C printf '%-22s %-5s %-4s %-4s %-5s %-6.2f %-4s %-5s %s' "$1" "$2" "$R_REQ" "$R_429" "$R_WALL" "$R_MBPS" "$R_SHA" "$R_VERDICT" "$R_NOTE")")
  echo "   -> $R_VERDICT ${R_NOTE}"
}

scenario() { # <name> <mods> <MB> <parts> [check]
  run_scenario "$1" "$2" "$3" "$4"
  if [ "${5:-}" = "refused" ] && [ "$R_VERDICT" = "PASS" ] && [ "$R_OPEN" -eq 1 ]; then
    R_VERDICT="FAIL"; R_NOTE="fell back to one connection (open-ended Range seen)"
  fi
  add_row "$1" "$R_PARTS"
}

# Measure before injecting faults. A timed-out transfer may still be retrying.
# speed: 4 parts must be at least 3x faster than 1 part under a per-connection cap
run_scenario speed-1part cap3 24 1; add_row speed-1part 1; S1=$R_MBPS
run_scenario speed-4part cap3 24 4
if [ "$R_VERDICT" = "PASS" ] && ! LC_ALL=C awk -v a="$R_MBPS" -v b="$S1" 'BEGIN{exit !(b > 0 && a >= 3*b)}'; then
  R_VERDICT="FAIL"; R_NOTE="4 parts $R_MBPS MB/s is under 3x the 1-part $S1 MB/s"
fi
add_row speed-4part 4

scenario baseline    none         40 4
scenario short       short        42 4
scenario refused     cap3-limit2  43 4 refused
scenario plain       plain        44 4
scenario noheadrange noheadrange  45 4
scenario edge-1MB    none          1 4
scenario edge-9MB    none          9 4
scenario drop        drop30       41 4

echo
printf '%-22s %-5s %-4s %-4s %-5s %-6s %-4s %-5s %s\n' scenario parts reqs 429s wall_s MB/s sha verdict note
for r in "${ROWS[@]}"; do echo "$r"; done
echo
echo "Server log: $LOG"
if [ "$FAILS" -gt 0 ]; then echo "$FAILS scenario(s) FAILED"; exit 1; fi
echo "All scenarios passed"
