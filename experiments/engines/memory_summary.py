"""Summarize verified, instrumented two-download samples from memory-suite JSONL."""
import argparse
import json
from pathlib import Path
import statistics


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('inputs', nargs='+', type=Path)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--cpu', type=int, help='logical CPU used for this run')
    p.add_argument('--engines', nargs='+', default=['maglev', 'baseline', 'aria', 'mister', 'fluxdown'])
    args = p.parse_args()
    label = f' on CPU {args.cpu}' if args.cpu is not None else ''
    rows = [json.loads(line) for path in args.inputs for line in path.read_text().splitlines() if line]
    lines = ['# Two simultaneous downloads', '',
             f'Linux isolated loopback{label}. Values are medians of three per-round sampled peak sums in MiB. A round is usable only with at least three samples where both roots are observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.', '',
             '| Case | Engine | Verified | RSS MiB | PSS MiB |', '| --- | --- | --- | ---: | ---: |']
    for case in ('small', 'mobile-rtt', 'mobile-tail', 'disconnect', 'recover-limit', 'large-fast'):
        for engine in args.engines:
            group = [r for r in rows if r['case'] == case and r['engine'] == engine]
            peaks = []
            for r in group:
                valid = [s for s in r['samples'] if s.get('roots_sampled') == 2 and s['rss_kib'] is not None and s['pss_kib'] is not None]
                if r['ok'] and r['exit'] == [0, 0] and not r['timeout'] and len(valid) >= 3:
                    peaks.append((max(s['rss_kib'] for s in valid), max(s['pss_kib'] for s in valid)))
            complete = len(group) == 3 and {r['iteration'] for r in group} == {0, 1, 2} and len(peaks) == 3
            values = [f'{statistics.median(x[i] for x in peaks) / 1024:.1f}' for i in (0, 1)] if complete else ['unknown', 'unknown']
            lines.append(f'| {case} | {engine} | {sum(r["ok"] for r in group)}/{len(group)} | {values[0]} | {values[1]} |')
    args.output.write_text('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
