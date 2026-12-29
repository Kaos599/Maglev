"""Recompute the unscored comparison from all four timing shards and one memory run."""
import json
from pathlib import Path
from statistics import median
import sys

from origin import MIB
from unseen import sha256
from unseen_profiles import DOWNLOADS, FIRST_SEED, MEMORY, MODES, PROFILES, ROUNDS


def checked(rows):
    cells = {}
    hashes = set()
    cpus = {}
    definitions = sha256(Path(__file__).with_name('unseen_profiles.py'))
    for row in rows:
        memory = 'downloads' in row
        case, mode, i = row['case'], row['engine'], row['iteration']
        key = memory, case, mode, i
        if key in cells:
            raise ValueError(f'duplicate {key}')
        config = (MEMORY if memory else PROFILES)[case]
        if (row['profiles_sha256'] != definitions or row['size'] != int(config['size'] * MIB)
                or row['seed'] != FIRST_SEED + i or (memory and row['downloads'] != DOWNLOADS)):
            raise ValueError(f'wrong workload {key}')
        if cpus.setdefault((memory, case), row['cpu']) != row['cpu']:
            raise ValueError(f'changed CPU {key}')
        hashes.add((row['cpu_max'],) + tuple(row['binaries'][name] for name in ('baseline', 'maglev', 'measure')))
        cells[key] = row
    expected = {(memory, case, mode, i) for memory, cases in [(False, PROFILES), (True, MEMORY)]
                for case in cases for mode in MODES for i in range(ROUNDS)}
    if cells.keys() != expected or len(hashes) != 1:
        raise ValueError('incomplete comparison, mixed binaries or different quotas')
    if not all(r['ok'] and not r['timeout'] and r['exit'] == ([0] * DOWNLOADS if mem else 0)
               for (mem, *_), r in cells.items()):
        raise ValueError('verification failed, no comparison')
    return cells


def paired(a, b):
    deltas = [x - y for x, y in zip(a, b, strict=True)]
    relative = median(d / y for d, y in zip(deltas, b))
    return f'{median(deltas):+.4f} | {relative:+.1%} | {sum(d < 0 for d in deltas)}/{ROUNDS}'


def memory_peak(row):
    valid = [s for s in row['samples'] if s['roots_sampled'] == DOWNLOADS
             and s['rss_kib'] is not None and s['pss_kib'] is not None]
    if len(valid) < 3:
        return {}
    peak = max(valid, key=lambda s: s['pss_kib'])
    return peak | {'rss_kib': max(s['rss_kib'] for s in valid)}


def offset_retries(rows):
    hints = early = occupied = 0
    for row in rows:
        deadlines = {}
        for d in row['decisions']:
            previous = deadlines.pop(d['offset'], None)
            if previous and d['t'] < previous[0]:
                early += 1
                occupied += d['active_before'] >= previous[1]
            if d['refused'] and d['wait_s'] is not None:
                deadlines[d['offset']] = d['t'] + d['wait_s'], d['active_before']
                hints += 1
    return hints, early, occupied


def report(rows):
    cells = checked(rows)
    print('# Independent HTTP checks\n')
    n = len(MODES) * ROUNDS
    print(f'All {len(PROFILES)*n} timed and {len(MEMORY)*n*DOWNLOADS} concurrently sampled outputs '
          'verified byte for byte. '
          'Four rotations use the same payload in each paired round. Auto is experimental. '
          'Manual eight remains the app default. These cases do not enter the 26-case score.\n')
    print('## Paired wall time\n')
    print('Each delta is the median of four candidate Auto minus reference times from launch '
          'through exit. Percentages use the median of the four relative changes. Negative means '
          'faster. Counts show rounds with shorter Auto times. Four rounds cannot establish tail latency.\n')
    print('| Case | vs reviewed Auto s | Change | Faster | vs candidate eight s | Change | Faster |')
    print('|---|---:|---:|---:|---:|---:|---:|')
    print('| date-hint | — | — | — | — | — | — |')
    for case in PROFILES:
        if case == 'date-hint':
            continue
        times = {mode: [cells[False, case, mode, i]['seconds'] for i in range(ROUNDS)] for mode in MODES}
        print(f"| {case} | {paired(times['maglev'], times['baseline'])} | {paired(times['maglev'], times['default'])} |")
    print('\n## Calendar delay diagnostic\n')
    print('Date headers have one-second precision. The actual requested waits depend on the clock '
          'at refusal, so date-hint is excluded from speed comparisons. Times below are the '
          'requested delays in seconds at the origin, in refusal order.\n')
    print('| Round | Mode | Requested waits |')
    print('|---:|---|---|')
    for i in range(ROUNDS):
        for mode in MODES:
            decisions = cells[False, 'date-hint', mode, i]['decisions']
            waits = [f"{d['wait_s']:.4f}" for d in decisions if d['refused']]
            print(f"| {i + 1} | {mode} | {', '.join(waits) or '—'} |")
    print('\n## Retrying a refused range\n')
    print('Count the next request at the same starting offset after a 429 with a delay. '
          'Early means before the requested time at the origin. The final column counts early requests '
          'where at least as many bodies were still active as at refusal. A smaller count is consistent '
          'with slot reuse. The fixture measures server occupancy, not client decisions.\n')
    print('| Mode | Hinted refusals | Early | Early with no occupancy drop |')
    print('|---|---:|---:|---:|')
    for mode in MODES:
        counts = offset_retries(cells[False, case, mode, i] for case in PROFILES for i in range(ROUNDS))
        print(f'| {mode} | {counts[0]} | {counts[1]} | {counts[2]} |')
    print('\n## Timing medians\n')
    print('baseline and old8 are reviewed Auto and manual eight. maglev and default are candidate Auto '
          'and manual eight. CPU is user plus system time. RSS is the process high water mark. Duplicate '
          'bytes are repeated offsets in completed server writes, including probes. A client can discard bytes.\n')
    print('| Case | Mode | Wall s | CPU s | RSS MiB | Requests | Refusals | Peak bodies | Duplicate bytes |')
    print('|---|---|---:|---:|---:|---:|---:|---:|---:|')
    for case in PROFILES:
        for mode in MODES:
            group = [cells[False, case, mode, i] for i in range(ROUNDS)]
            fields = [f'{median(r[key] for r in group)/scale:.{digits}f}' for key, scale, digits in (
                ('seconds', 1, 4), ('cpu_s', 1, 4), ('rss_kib', 1024, 2), ('requests', 1, 1),
                ('refused', 1, 1), ('peak', 1, 1), ('duplicate_bytes', 1, 1))]
            if case == 'date-hint':
                fields[0] = '—'
            print('| ' + ' | '.join([case, mode, *fields]) + ' |')
    print('\n## Four concurrent processes\n')
    print('The memory pass uses its own executable copies. Four cold processes use '
          'independent loopback origins. These Linux measurements cannot establish Android memory use. '
          'Values in MiB are medians of sampled process-tree peaks. Components come from each round’s '
          'peak PSS sample. RSS can double count shared pages. File PSS excludes unmapped page cache. '
          'Polling every 25 ms plus scan time can miss peaks. A round needs three observations with all '
          'four roots. A descendant that exits or has an unreadable rollup can be missed. '
          'Missing fields or insufficient samples give unknown.\n')
    print('| Case | Mode | RSS | PSS | Anonymous PSS | File PSS | Shared memory PSS |')
    print('|---|---|---:|---:|---:|---:|---:|')
    for case in MEMORY:
        for mode in MODES:
            peaks = [memory_peak(cells[True, case, mode, i]) for i in range(ROUNDS)]
            fields = []
            for key in ('rss_kib', 'pss_kib', 'pss_anon_kib', 'pss_file_kib', 'pss_shmem_kib'):
                values = [p.get(key) for p in peaks]
                fields.append('unknown' if None in values else f'{median(values) / 1024:.2f}')
            print('| ' + ' | '.join([case, mode, *fields]) + ' |')


if __name__ == '__main__':
    report(json.loads(line) for path in sys.argv[1:] for line in Path(path).read_text().splitlines())
