"""Check setup-time sensitivity on paired per-flow and shared origins after code freeze."""
import argparse
import json
import os
from pathlib import Path
import random
import socket
from statistics import median

from run import MIB, run


def profiles(seed):
    rng = random.Random(seed)
    for i in range(8):
        size = rng.randint(9 * MIB, 36 * MIB) / MIB
        delay = rng.uniform(.04, .32)
        rate = rng.uniform(2, 9)
        yield i, dict(size=size, delay=delay, rate=rate), dict(size=size, delay=delay, shared=4 * rate)


def collect(root, shard):
    if {name for _, name in socket.if_nameindex()} != {'lo'} or os.sched_getaffinity(0) != {shard + 1}:
        raise SystemExit('requires loopback isolation and CPU shard + 1')
    seed = int((root / 'seed.txt').read_text())
    with (root / f'speed-{shard}.jsonl').open('x') as output:
        for iteration in range(4):
            for i, flow, shared in profiles(seed):
                if i % 4 != shard:
                    continue
                data = random.Random(seed + 8 * iteration + i).randbytes(int(flow['size'] * MIB))
                for kind, cfg in [('flow', flow), ('shared', shared)]:
                    order = ['baseline', 'maglev']
                    if (iteration + i + (kind == 'shared')) % 2:
                        order.reverse()
                    for mode in order:
                        row = run(mode, kind, data, 40, config=cfg)
                        row.update(case=f'{kind}-{i}', engine=mode, config=cfg, iteration=iteration)
                        row.pop('log', None)
                        print(json.dumps(row), file=output, flush=True)


def report(root):
    from recovery_inputs import check_inputs
    check_inputs([root / f"speed-{i}.jsonl" for i in range(4)], "turnover")
    cells = {}
    for shard in range(4):
        for row in map(json.loads, (root / f'speed-{shard}.jsonl').read_text().splitlines()):
            key = row['case'], row['iteration'], row['engine']
            if key in cells or not row['ok'] or row['exit'] != 0 or row['timeout']:
                raise ValueError(f'duplicate or failed sample {key}')
            cells[key] = row
    if len(cells) != 128:
        raise ValueError('expected 128 observations')
    print('# Response delay sensitivity\n')
    print('Each pair has the same file and delay. Shared bandwidth equals the total of four initial flows. '
          'Times are medians in seconds. Signed changes are median within-round differences, Auto minus reviewed Auto. '
          'Faster counts shorter times across four rotations. All 128 outputs verified.\n')
    print('| Profile | MiB | Delay ms | MiB/s | v6 s | Auto s | Wall ms | Faster | CPU ms | RSS KiB | Peak bodies |')
    print('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for i, flow, shared in profiles(int((root / 'seed.txt').read_text())):
        for kind, cfg in [('flow', flow), ('shared', shared)]:
            case = f'{kind}-{i}'
            pairs = [(cells[case, j, 'baseline'], cells[case, j, 'maglev']) for j in range(4)]
            if any(r['config'] != cfg or r['size'] != int(cfg['size'] * MIB) for p in pairs for r in p):
                raise ValueError(f'unmatched profile {case}')

            def delta(k, scale=1):
                return median((b[k] - a[k]) * scale for a, b in pairs)

            fields = [case, f"{cfg['size']:.3f}", f"{cfg['delay']*1000:.2f}", f"{cfg.get('rate', cfg.get('shared')):.3f}"]
            fields.extend(f"{median(p[j]['seconds'] for p in pairs):.4f}" for j in (0, 1))
            fields.extend([f"{delta('seconds', 1000):+.2f}", str(sum(b['seconds'] < a['seconds'] for a, b in pairs)),
                           f"{delta('cpu_s', 1000):+.2f}", f"{delta('rss_kib'):+.1f}", f"{delta('peak'):+.1f}"])
            print('| ' + ' | '.join(fields) + ' |')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--shard', type=int, choices=range(4))
    args = parser.parse_args()
    if args.shard is None:
        report(args.root)
    else:
        collect(args.root, args.shard)
