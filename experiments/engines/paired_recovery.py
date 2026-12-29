"""Report candidate Auto deltas on matched, byte-verified timing rounds."""
import argparse
import json
from pathlib import Path
from statistics import median

from field import FIELD_CASES
from holdout import PROFILES
from run import ALL


def paired(paths, cases, modes, rounds):
    rows = {}
    for path in paths:
        for line in path.read_text().splitlines():
            row = json.loads(line)
            key = row['case'], row['engine'], row['iteration']
            if key in rows:
                raise ValueError(f'duplicate observation {key}')
            rows[key] = row
    expected = {(c, m, i) for c in cases for m in modes for i in range(rounds)}
    if rows.keys() != expected:
        raise ValueError(f'mismatched observations {expected.symmetric_difference(rows)}')
    for case in cases:
        for mode in modes:
            if mode not in ('baseline', 'default'):
                continue
            pairs = [(rows[case, mode, i], rows[case, 'maglev', i]) for i in range(rounds)]
            if any(a['size'] != b['size'] for a, b in pairs):
                raise ValueError(f'payload size mismatch in {case}')
            if not all(r['ok'] and r['exit'] == 0 and not r['timeout'] for p in pairs for r in p):
                yield [case, mode, 'incomplete'] + ['—'] * 8
                continue

            def delta(value, scale=1):
                return median((value(b) - value(a)) * scale for a, b in pairs)

            times = [f"{median(p[i]['seconds'] for p in pairs):.4f}" for i in (0, 1)]
            changes = [f"{delta(lambda r: r['seconds'], 1000):+.2f}",
                       str(sum(b['seconds'] < a['seconds'] for a, b in pairs)),
                       f"{delta(lambda r: r['cpu_s'], 1000):+.2f}",
                       f"{delta(lambda r: r['rss_kib']):+.1f}"]
            traffic = ['—'] * 3
            if not case.startswith('bt-'):
                traffic = [f'{delta(lambda r: r[k]):+.1f}' for k in ('requests', 'refused', 'sent')]
            yield [case, mode, *times, *changes, *traffic]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('suite', choices=('expanded', 'regressions', 'pilot'))
    parser.add_argument('paths', nargs='+', type=Path)
    parser.add_argument('--cases', nargs='+')
    args = parser.parse_args()
    from recovery_inputs import check_inputs
    check_inputs(args.paths, args.suite)
    modes = ['baseline', 'maglev', 'old8', 'default']
    rounds = 4
    if args.suite == 'expanded':
        cases = ALL + list(FIELD_CASES)
        modes = ['maglev', 'aria', 'mister', 'fluxdown', 'baseline']
        rounds = 5
    elif args.suite == 'regressions':
        cases = list(PROFILES)
    elif args.cases:
        cases = args.cases
    else:
        parser.error('pilot needs --cases')
    table = list(paired(args.paths, cases, modes, rounds))
    print('# Paired differences\n')
    print(f'Each comparison covers {rounds} rounds. Times are separate medians. '
          'Signed values are medians of within-round differences, candidate Auto minus '
          'v6 Auto (baseline) or candidate manual eight (default). Faster counts strictly shorter rounds. '
          'Extra bytes compare HTTP payload sent beyond file size, including probes.\n')
    print('| Case | Reference | Reference s | Auto s | Wall ms | Faster | CPU ms | RSS KiB | Requests | Refusals | Extra bytes |')
    print('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for fields in table:
        print('| ' + ' | '.join(fields) + ' |')
