"""Run one pinned loopback worker. Use --shard 0 through 3 and --memory separately.

unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 1 python3 unseen.py speed-0.jsonl --shard 0'
unshare -Urn -- bash -ec 'ip link set lo up; taskset -c 0 python3 unseen.py memory.jsonl --memory'
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import shutil
import socket
import tempfile

import memory_suite
import run
from origin import MIB
from unseen_profiles import DOWNLOADS, FIRST_SEED, INTERVAL, MEMORY, MODES, PROFILES, ROUNDS

SHARDS = (
    ('early-small', 'fixed-one', 'broken-hop'),
    ('early-wide', 'fixed-three', 'late-wide', 'empty-queue'),
    ('late-small', 'flat-rate', 'no-hint'),
    ('date-hint', 'cycling', 'slow-survivor'),
)


def order(case, iteration, memory):
    names = list(MEMORY if memory else PROFILES)
    offset = (names.index(case) + iteration) % len(MODES)
    return MODES[offset:] + MODES[:offset]


def sha256(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def collect(output, cases, memory, metadata):
    for i in range(ROUNDS):
        seed = FIRST_SEED + i
        for case in cases:
            config = dict((MEMORY if memory else PROFILES)[case], decisions=True)
            size = int(config['size'] * MIB)
            if not memory:
                data = random.Random(seed).randbytes(size)
            for mode in order(case, i, memory):
                if memory:
                    row = memory_suite.run(mode, case, DOWNLOADS, 90, INTERVAL, config=config, seed=seed)
                else:
                    row = run.run(mode, case, data, 45, config=config)
                row.update(metadata, size=size, engine=mode, case=case, iteration=i, seed=seed)
                for key in ('log', 'diagnostics'):
                    row.pop(key, None)  # Adapter errors may contain addresses and temporary paths.
                print(json.dumps(row, separators=(',', ':')), file=output, flush=True)
                print(i, case, mode, row['seconds'], row['ok'], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--shard', type=int, choices=range(len(SHARDS)))
    group.add_argument('--memory', action='store_true')
    args = parser.parse_args()
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        parser.error('requires an isolated network namespace containing only loopback')
    cpus = os.sched_getaffinity(0)
    if len(cpus) != 1:
        parser.error('pin each worker to one CPU')
    source = Path(os.environ['MAGLEV_BENCH_ENGINES'])
    cases = MEMORY if args.memory else SHARDS[args.shard]
    quota = Path('/sys/fs/cgroup/cpu.max')
    metadata = dict(cpu=next(iter(cpus)), cpu_max=quota.read_text().strip() if quota.exists() else None,
                    profiles_sha256=sha256(Path(__file__).with_name('unseen_profiles.py')))
    # A private inode prevents any other worker from sharing executable pages with the PSS pass.
    with tempfile.TemporaryDirectory() as tmp:
        binaries = {}
        for name in ('baseline', 'maglev', 'measure'):
            path = Path(tmp) / name
            shutil.copy(source / name, path)
            binaries[name] = sha256(path)
        metadata['binaries'] = binaries
        os.environ['MAGLEV_BENCH_ENGINES'] = tmp
        with args.output.open('x') as output:
            collect(output, cases, args.memory, metadata)


if __name__ == '__main__':
    main()
