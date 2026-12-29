"""Summarize verified, instrumented concurrent downloads from memory-suite JSONL."""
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
    p.add_argument('--rounds', type=int, default=3)
    args = p.parse_args()
    if args.rounds < 3:
        p.error('expected at least three rounds')
    label = f' on CPU {args.cpu}' if args.cpu is not None else ''
    rows = [json.loads(line) for path in args.inputs for line in path.read_text().splitlines() if line]
    counts = {r['downloads'] for r in rows}
    if len(counts) != 1 or not counts <= {1, 2, 4}:
        p.error('expected one download count per report')
    count = counts.pop()
    title = {1: 'One download', 2: 'Two simultaneous downloads', 4: 'Four simultaneous downloads'}[count]
    lines = ['# ' + title, '',
             f'Linux isolated loopback{label}. Values are medians of {args.rounds} per-round sampled peak sums in MiB. A round is usable only with at least three samples where each root process is observed and RSS and PSS are available. Unknown means insufficient evidence, not zero. Timings start after process launches and include polling overhead. Process-tree scans can miss short-lived descendants; RSS counts shared pages per process and PSS apportions them. These are separate cold processes, not an Android shared session.', '',
             '| Case | Engine | Verified | RSS MiB | PSS MiB |', '| --- | --- | --- | ---: | ---: |']
    for case in ('small', 'short', 'shared', 'single', 'limited', 'staggered', 'sequential', 'no-validator', 'mobile-rtt', 'mobile-tail', 'disconnect', 'recover-limit', 'large-fast'):
        if not any(r['case'] == case for r in rows):
            continue
        for engine in args.engines:
            group = [r for r in rows if r['case'] == case and r['engine'] == engine]
            peaks = []
            for r in group:
                valid = [s for s in r['samples'] if s.get('roots_sampled') == count and s['rss_kib'] is not None and s['pss_kib'] is not None]
                if r['ok'] and r['exit'] == [0] * count and not r['timeout'] and len(valid) >= 3:
                    peaks.append((max(s['rss_kib'] for s in valid), max(s['pss_kib'] for s in valid)))
            complete = len(group) == len(peaks) == args.rounds and {r['iteration'] for r in group} == set(range(args.rounds))
            values = [f'{statistics.median(x[i] for x in peaks) / 1024:.1f}' for i in (0, 1)] if complete else ['unknown', 'unknown']
            lines.append(f'| {case} | {engine} | {sum(r["ok"] for r in group)}/{len(group)} | {values[0]} | {values[1]} |')
    args.output.write_text('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
