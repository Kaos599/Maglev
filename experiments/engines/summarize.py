"""Compare fully verified runs only. Missing or failed samples cannot win."""
import argparse
from collections import defaultdict
import json
from statistics import median

from field import FIELD_CASES
from run import ALL


def report(lines, rounds, *, field_suite=False, expanded=False):
    if expanded and field_suite:
        raise ValueError('choose one suite')
    cases = ALL + list(FIELD_CASES) if expanded else (list(FIELD_CASES) if field_suite else ALL)
    if rounds < 1:
        raise ValueError("expected positive rounds")
    samples = defaultdict(dict)
    for line in lines:
        row = json.loads(line)
        if (expanded or field_suite) and row['case'] not in cases:
            raise ValueError('unexpected case: ' + row['case'])
        cell = samples[row['case'], row['engine']]
        key = row['iteration']
        if key in cell or not 0 <= key < rounds:
            raise ValueError('duplicate or unexpected iteration')
        cell[key] = row

    engines = ['baseline', 'maglev', 'aria', 'mister', 'fluxdown']
    names = ['Old Auto', 'New Auto', 'aria2-next', 'Mister', 'FluxDown']
    if not any(engine == 'baseline' for _, engine in samples):
        engines.pop(0)
        names.pop(0)
    if expanded:
        for case in cases:
            for engine in engines:
                if len(samples[case, engine]) != rounds:
                    raise ValueError(f'missing round for {case} / {engine}')
    print('# Expanded engine comparison\n' if expanded else '# Field workload results\n' if field_suite else '# Synthetic engine results\n')
    print(f'Medians of {rounds} runs. Only complete, byte-verified cells are scored. See [method](../../README.md).\n')
    def verified(row):
        return row['ok'] and row.get('exit') == 0 and row.get('timeout') is False

    for field, title, divisor in [('seconds', 'Completion time in seconds', 1),
                                  ('rss_kib', 'Peak resident memory in MiB', 1024),
                                  ('cpu_s', 'CPU time in seconds', 1)]:
        print('## ' + title + '\n')
        print('| Scenario | ' + ' | '.join(names) + ' |')
        print('| --- |' + ' ---: |' * len(names))
        wins = defaultdict(int)
        clear = []
        ahead = defaultdict(int)
        clustered = 0
        common = 0
        improved = 0
        regressed = 0
        pairs = 0
        for case in cases:
            values = {}
            for engine in engines:
                rows = samples[case, engine].values()
                if len(rows) == rounds and all(verified(r) and r[field] is not None for r in rows):
                    values[engine] = median(r[field] for r in rows) / divisor
            scored = {k: v for k, v in values.items() if k != 'baseline'}
            if len(scored) == 4:
                common += 1
                for other in ('aria', 'mister', 'fluxdown'):
                    ahead[other] += scored['maglev'] < scored[other]
                best = min(scored.values())
                if field == 'seconds' and all(
                    value - scored['maglev'] > max(.004, value * .05)
                    and sum(samples[case, 'maglev'][i][field] < samples[case, other][i][field]
                            for i in range(rounds)) > rounds // 2
                    for other, value in scored.items() if other != 'maglev'
                ):
                    clear.append(case)
                if scored['maglev'] <= best * 1.05:
                    clustered += 1
                if list(scored.values()).count(best) == 1:
                    wins[min(scored, key=scored.get)] += 1
            if 'baseline' in values and 'maglev' in values:
                pairs += 1
                improved += values['maglev'] < values['baseline'] * .95
                regressed += values['maglev'] > values['baseline'] * 1.05
            def display(engine):
                if engine not in values:
                    return 'incomplete'
                value = f'{values[engine]:.4f}' if expanded and field == 'seconds' else f'{values[engine]:.3f}'
                if engine != 'baseline' and len(scored) == 4 and values[engine] == min(scored.values()):
                    return '**' + value + '**'
                return value
            print('| ' + case + ' | ' + ' | '.join(map(display, engines)) + ' |')
        print(f'\nAcross {common} complete four-way comparisons, Maglev was within 5% of the lowest value in {clustered}.')
        print('Outright first places were ' + ', '.join(f'{name} {wins[key]}' for key, name in zip(engines, names) if key != 'baseline') + '.')
        if common:
            print('Maglev beat ' + ', '.join(f'{name} in {ahead[key]}' for key, name in zip(engines, names) if key in ahead) + '.')
        if field == 'seconds':
            print(f'Maglev led by over 5% and over 4 ms against each rival with a majority of paired rounds faster '
                  f'against each in {len(clear)} cases (' + (', '.join(clear) or 'none') + ').')
        if pairs:
            print(f'Against old Auto, {improved} were more than 5% lower and {regressed} more than 5% higher out of {pairs}.')
        print()

    print('## End-to-end payload rate in MiB/s\n')
    print('| Scenario | MiB | ' + ' | '.join(names) + ' |')
    print('| --- | ---: |' + ' ---: |' * len(names))
    for case in cases:
        rates = []
        sizes = set()
        for engine in engines:
            rows = samples[case, engine].values()
            sizes.update(r['size'] for r in rows)
            if len(rows) == rounds and all(verified(r) for r in rows):
                rate = median(r['size'] / 2**20 / r['seconds'] for r in rows)
                rates.append(f'{rate:.2f}')
            else:
                rates.append('incomplete')
        if len(sizes) > 1:
            raise ValueError('payload size changed within ' + case)
        if sizes:
            print(f'| {case} | {sizes.pop()/2**20:g} | ' + ' | '.join(rates) + ' |')

    if expanded and rounds >= 3:
        ranked = ('maglev', 'aria', 'mister', 'fluxdown')
        complete = [c for c in cases if all(verified(r) for e in ranked for r in samples[c, e].values())]
        print('\n## Sensitivity to one omitted round\n')
        print('Unique fastest cold-process median across complete cases. Each column drops the same rotation for everyone. Small gaps can change rank. These are diagnostics, not additional runs.\n')
        print('| Omitted round | Auto leads | Complete cases |')
        print('| --- | ---: | ---: |')
        for skip in range(rounds):
            leads = 0
            for case in complete:
                times = [median(r['seconds'] for i, r in samples[case, e].items() if i != skip) for e in ranked]
                leads += times[0] < min(times[1:])
            print(f'| {skip + 1} | {leads} | {len(complete)} |')

    if any('coverage_s' in r for group in samples.values() for r in group.values()):
        print('\n## HTTP origin diagnostics\n')
        print('Median seconds to cover all offsets from the first body request, median peak simultaneous bodies and median refusals. Excludes setup before the first body request and client-side completion. A missing observation invalidates the cell.\n')
        print('| Scenario | ' + ' | '.join(names) + ' |')
        print('| --- |' + ' ---: |' * len(names))
        for case in cases:
            if case.startswith('bt-'):
                continue
            cells = []
            for engine in engines:
                rows = samples[case, engine].values()
                if len(rows) == rounds and all(verified(r) and 'coverage_s' in r for r in rows):
                    cells.append(' / '.join(f'{median(r[k] for r in rows):g}' for k in ('coverage_s', 'peak', 'refused')))
                else:
                    cells.append('incomplete')
            print('| ' + case + ' | ' + ' | '.join(cells) + ' |')

    if field_suite:
        return

    print('\n## Elastic origin by round\n')
    print('Each phase shows peak simultaneous bodies and MiB sent. Counts include retries.\n')
    print('| Engine | Round | 4 | 8 | 16 | 2 | Refused | Seconds | Verified |')
    print('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
    for key, name in zip(engines, names):
        for n, row in sorted(samples['elastic', key].items()):
            phases = []
            for phase in range(4):
                sent, peak = row['phases'].get(str(phase), (0, 0))
                phases.append(f'{peak} / {sent/2**20:.2f}')
            print(f"| {name} | {n+1} | " + " | ".join(phases) +
                  f" | {row['refused']} | {row['seconds']:.3f} | {row['ok']} |")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=argparse.FileType())
    parser.add_argument('--rounds', type=int, default=3)
    suite = parser.add_mutually_exclusive_group()
    suite.add_argument('--expanded', action='store_true', help='require all original and additional workloads in a combined input')
    suite.add_argument('--field', action='store_true', help='score only the separate field workload suite')
    args = parser.parse_args()
    report(args.input, args.rounds, field_suite=args.field, expanded=args.expanded)
