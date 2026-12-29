"""Matched medians for frozen, unranked holdouts. Never drop failed rounds."""
import json
import sys
from pathlib import Path
from statistics import median
from holdout import PROFILES

MODES = {'baseline': 'Previous Auto', 'maglev': 'New Auto', 'old8': 'Previous 8', 'default': 'New 8'}


def compare(rows):
    cells = {}
    for r in rows:
        key = r['case'], r['engine'], r['iteration']
        if key in cells:
            raise ValueError(f'duplicate {key}')
        cells[key] = r
    expected = {(case, mode, i) for case in PROFILES for mode in MODES for i in range(4)}
    if cells.keys() != expected:
        raise ValueError('unexpected or missing cells')
    print('# Fresh HTTP profiles\n')
    print('Medians of four rotated Linux runs. Wall spans launch through exit. Coverage measures first body request to the first server writes covering all offsets. Peak counts simultaneous response bodies. RSS is the process high water mark. A failed output invalidates its cell.\n')
    print('| Case | Mode | Verified | Wall s | Coverage s | CPU s | RSS MiB | Requests | Peak | Refused | Extra KiB |')
    print('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for case in PROFILES:
        for mode, label in MODES.items():
            group = [cells[case, mode, i] for i in range(4)]
            verified = sum(r['ok'] and r['exit'] == 0 and not r['timeout'] for r in group)

            def metric(key, scale=1, digits=4):
                if verified != 4 or any(r.get(key) is None for r in group):
                    return '—'
                values = [r[key] - r['size'] if key == 'sent' else r[key] for r in group]
                return f'{median(values) / scale:.{digits}f}'

            fields = [case, label, f'{verified}/4', metric('seconds'), metric('coverage_s'), metric('cpu_s'),
                      metric('rss_kib', 1024, 2), metric('requests', 1, 1), metric('peak', 1, 1),
                      metric('refused', 1, 1), metric('sent', 1024, 2)]
            print('| ' + ' | '.join(fields) + ' |')


if __name__ == '__main__':
    compare(json.loads(line) for name in sys.argv[1:] for line in Path(name).read_text().splitlines())
