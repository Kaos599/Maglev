# Prints: requests n429 bytes wall_seconds MBps open_ended(0/1) evidence for one scenario's lines in the server log.
import json, re, sys
log, scen, path, size = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
rows, cur = [], False
for line in open(log):
    try:
        r = json.loads(line)
    except ValueError:
        continue
    if 'scenario' in r:
        cur = r['scenario'] == scen
        if cur:
            rows = []
        continue
    if cur and r.get('path') == path:
        rows.append(r)
ok = [r for r in rows if r.get('status') in (200, 206) and 'bytes' in r]
# A one-byte capability probe precedes the user's decision. Count it as a request,
# but keep time spent on the sheet out of throughput. Include retry gaps during transfer.
ok = [r for r in ok if r.get("range") != "bytes=0-0"]
got = sum(r['bytes'] for r in ok)
span = (max(r['t'] + r['sec'] for r in ok) - min(r['t'] for r in ok)) if ok else 0
# A one-connection fallback asks for an open range (bytes=N-) or for no range at all.
openended = any(re.fullmatch(r'bytes=\d+-', (r.get('range') or '').strip()) or (r.get('range') is None and r.get('bytes', 0) > 1024)
                for r in ok)
# A correct hash alone cannot tell whether the server actually injected the fault.
ranges = [(r, re.fullmatch(r"bytes=(\d+)-(\d+)", r.get("range") or "")) for r in ok]
parts = [(r, int(m[1]), int(m[2])) for r, m in ranges if m and r["status"] == 206 and r["bytes"] > 0]

def tiles(intervals):
    """Half-open intervals must partition the file without overlaps or gaps."""
    cursor = 0
    for start, stop in sorted(intervals):
        if start != cursor or stop <= start:
            return False
        cursor = stop
    return cursor == size


def finished(row, start, end):
    return row.get("outcome") == "ok" and row["bytes"] == end - start + 1


def recovered(fault):
    """Follow each requested end through repeated cuts until its last bytes arrive."""
    chains = {}
    for row, start, end in parts:
        chains.setdefault(end, []).append((row, start))
    intervals = []
    resumed = False
    for end, chain in chains.items():
        chain.sort(key=lambda pair: pair[0]["t"])
        intervals.append((chain[0][1], end + 1))
        for (row, start), (later, retry) in zip(chain, chain[1:]):
            # A reset may discard buffered bytes. Both start and duration
            # are rounded to microseconds by the server.
            if not (row.get("outcome") == fault and start < retry <= start + row["bytes"] <= end
                    and later["t"] + 0.000002 >= row["t"] + row["sec"]):
                return False
            resumed = True
        last, start = chain[-1]
        if not finished(last, start, end):
            return False
    return resumed and len(chains) >= 2 and tiles(intervals)


# Count concurrency only for successful, disjoint subranges. Adjacent time
# intervals do not overlap when one finishes exactly as another starts.
complete = [(r, a, b) for r, a, b in parts if finished(r, a, b) and r["bytes"] < size]
peak = max((sum(r["t"] <= row["t"] < r["t"] + r["sec"] for r, _, _ in complete)
            for row, _, _ in complete), default=0)
split = (not openended and all(r["bytes"] < size for r in ok)
         and tiles((a, b + 1) for _, a, b in complete))
proven = False
if scen == "refused":
    refusals = [r for r in rows if r.get("status") == 429]
    proven = split and peak >= 2 and bool(refusals) and all(
        any(busy.get("range") == row["range"] and busy["t"] < row["t"] for row, _, _ in complete)
        for busy in refusals)
elif scen in ("drop", "short"):
    proven = not openended and recovered("dropped" if scen == "drop" else "short")
elif scen in ("speed-4part", "baseline", "edge-9MB"):
    proven = split and peak >= (4 if scen == "speed-4part" else 2) and len(complete) >= 4
elif scen in ("speed-1part", "plain", "noheadrange", "edge-1MB"):
    proven = len(ok) == 1 and ok[0]["bytes"] == size and ok[0].get("outcome") == "ok"
print(len(rows), sum(1 for r in rows if r.get('status') == 429), got, '%.2f' % span,
      size / 1048576 / span if span > 0 else 0, int(openended), "proven" if proven else "unproven")
