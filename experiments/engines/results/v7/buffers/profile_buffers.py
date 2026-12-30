"""Run in an isolated loopback namespace with observe.patch applied, or summarize saved rows."""
import argparse
import json
from pathlib import Path
import socket
from statistics import median


def collect(path):
    import memory_suite
    from unseen_profiles import FIRST_SEED, INTERVAL, MEMORY
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        raise ValueError('use a loopback-only namespace')
    with path.open('x') as output:
        config = MEMORY['fast-disk']
        for i in range(4):
            row = memory_suite.run('maglev', 'fast-disk', 4, 90, INTERVAL, config=config, seed=FIRST_SEED + i)
            row.update(seed=FIRST_SEED + i, size=int(config['size'] * 2**20), iteration=i)
            row.pop('diagnostics')
            print(json.dumps(row, separators=(',', ':')), file=output, flush=True)


def summarize(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    if [r['iteration'] for r in rows] != list(range(4)):
        raise ValueError('expected four rounds')
    print('| Round | Process | Buffers | Peak live | Peak MiB | Median lifetime ms | Writes | Entry ms | Write ms | Longest ms |')
    print('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for row in rows:
        if not row['ok'] or row['timeout'] or row['exit'] != [0] * 4 or len(row['buffers']) != 4:
            raise ValueError('incomplete batch')
        for j, group in enumerate(row['buffers']):
            # Struct update drops a zero-valued Default temporary once per real trace.
            # Every range here has positive capacity. Keep the raw events for audit.
            placeholders = [b for b in group if b[2] == 0]
            group = [b for b in group if b[2] > 0]
            if len(placeholders) != len(group) or any(b[0] or any(b[2:]) for b in placeholders):
                raise ValueError('unexpected default trace')
            if sum(b[4] for b in group) != row['size']:
                raise ValueError('split writes do not account for entire payload')
            events = []
            for start, end, size, *_ in group:
                events.extend([(start, 1, size), (end, -1, -size)])
            live = capacity = peak = maximum = 0
            for _, count, size in sorted(events):
                live += count
                capacity += size
                peak = max(peak, live)
                maximum = max(maximum, capacity)
            lifetime = median(b[1] - b[0] for b in group)
            calls, entry, service = (sum(b[k] for b in group) for k in (3, 5, 6))
            slowest = max(b[7] for b in group)
            print(f"| {row['iteration'] + 1} | {j + 1} | {len(group)} | {peak} | {maximum/2**20:.2f} | "
                  f"{lifetime/1e6:.2f} | {calls} | {entry/1e6:.3f} | {service/1e6:.2f} | {slowest/1e6:.2f} |")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('--collect', action='store_true')
    args = parser.parse_args()
    if args.collect:
        collect(args.path)
    summarize(args.path)
