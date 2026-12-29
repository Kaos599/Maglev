"""Repeat a comparison with five CPU-pinned workers and one network namespace per job."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import shutil
import subprocess
import sys

from origin import CASES
from run import ALL

GROUPS = [
    'short per-flow distance disconnect slow-lane redirect'.split(),
    'elastic opens-up staggered busy limited'.split(),
    'small lan shared single sequential no-validator bt-small bt-medium bt-large'.split(),
]


def main(dest):
    cpus = sorted(os.sched_getaffinity(0))
    if len(cpus) < 5:
        raise SystemExit('Parallel comparison needs five schedulable CPUs. Use record.sh for a serial run.')
    if sorted(sum(GROUPS, [])) != sorted(ALL):
        raise ValueError('every profile must occur exactly once')

    def run(cpu, name, engines, cases):
        subprocess.run(['taskset', '-c', str(cpus[cpu]), './benchmark.sh',
                        '--engines', *engines, '--cases', *cases, '--rounds', '3',
                        '--output', dest / (name + '.jsonl')], check=True)

    def controls():
        run(3, 'manual8', ['manual8'], CASES)
        run(3, 'baseline', ['baseline'], ALL)

    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = [pool.submit(run, i, f'group{i}', ['maglev', 'aria', 'mister', 'fluxdown'], cases)
                for i, cases in enumerate(GROUPS)]
        jobs.append(pool.submit(controls))
        jobs.append(pool.submit(run, 4, 'manual16', ['manual16'], CASES))
        for job in jobs:
            job.result()

    with (dest / 'matrix.jsonl').open('xb') as matrix:
        for name in ('group0', 'group1', 'group2', 'baseline'):
            with (dest / (name + '.jsonl')).open('rb') as source:
                shutil.copyfileobj(source, matrix)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
