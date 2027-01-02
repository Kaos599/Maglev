"""Sample total concurrent engine process memory during verified local downloads."""
import argparse
from contextlib import ExitStack
import json
import math
import os
from pathlib import Path
import random
import signal
import socket
import subprocess
import tempfile
import time

from competitors import build_settings, command
from holdout import PROFILES
from origin import CASES, MIB, origin

NEW_CASES = {
    'mobile-rtt': dict(size=16, shared=2, delay=.15),
    'mobile-tail': dict(size=24, rate=4, delay=.08, slow=.35),
    'recover-limit': dict(size=24, rate=3, caps=[(0, 1), (3, 6)]),
    'large-fast': dict(size=128),
}
CASES_RUN = ('small', 'mobile-rtt', 'mobile-tail', 'disconnect', 'recover-limit', 'large-fast')
ENGINES = ('default', 'old8', 'maglev', 'baseline', 'aria', 'mister', 'fluxdown')


def memory(roots):
    """Sum currently live descendants; PSS may be unavailable on restricted systems."""
    parents = {}
    for path in Path('/proc').iterdir():
        if path.name.isdigit():
            try:
                stat = (path / 'stat').read_text().rsplit(')', 1)[1].split()
                parents[int(path.name)] = int(stat[1])
            except (OSError, ValueError, IndexError):
                pass
    tree = set(roots)
    while True:
        expanded = tree | {pid for pid, parent in parents.items() if parent in tree}
        if expanded == tree:
            break
        tree = expanded
    # A missing rollup field on any sampled process makes that sum unknown.
    keys = ('Rss', 'Pss', 'Pss_Anon', 'Pss_File', 'Pss_Shmem')
    seen = {}
    for pid in tree:
        try:
            fields = (Path('/proc') / str(pid) / 'smaps_rollup').read_text().splitlines()
            values = {line.split(':', 1)[0]: int(line.split()[1]) for line in fields
                      if line.split(':', 1)[0] in keys}
            if 'Rss' in values:
                seen[pid] = values
        except (OSError, KeyError, ValueError, IndexError):
            pass
    result = dict(processes=len(seen), roots_sampled=len(set(roots) & seen.keys()))
    for key in keys:
        complete = seen and all(key in values for values in seen.values())
        result[key.lower() + '_kib'] = sum(v[key] for v in seen.values()) if complete else None
    return result


def run(engine, case, count, timeout, interval, *, config=None, seed=739):
    cfg = CASES[case] if config is None else config
    data = random.Random(seed).randbytes(int(cfg['size'] * MIB))
    with tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
        children, outputs, metrics, logs = [], [], [], []
        for i in range(count):
            out = Path(tmp) / str(i); out.mkdir()
            stats = {}
            metrics.append(stats)
            source = stack.enter_context(origin(case, data, stats, config=cfg))
            if engine in ('maglev', 'baseline', 'default', 'old8'):
                build, parts = build_settings(engine)
                binary = Path(os.environ.get('MAGLEV_BENCH_ENGINES', '/tmp/engines')) / build
                argv = [str(binary.resolve()), source, str(out)]
                env = {k: v for k, v in os.environ.items() if not k.lower().endswith('_proxy')}
                env.update(HOME=str(out), MAGLEV_PARTS=str(parts))
            else:
                argv, env = command(engine, source, str(out))
            log = stack.enter_context(tempfile.TemporaryFile())
            logs.append(log)
            children.append(subprocess.Popen(argv, env=env, cwd=out, stdout=log, stderr=log,
                                             stdin=subprocess.DEVNULL, start_new_session=True))
            outputs.append(out / 'payload.bin')
        start = time.monotonic(); samples = []; timed_out = False
        try:
            while any(p.poll() is None for p in children):
                elapsed = time.monotonic() - start
                if elapsed >= timeout:
                    timed_out = True
                    break
                samples.append({'t': round(elapsed, 3), **memory([p.pid for p in children if p.poll() is None])})
                time.sleep(interval)
        finally:
            for p in children:
                if p.poll() is None:
                    os.killpg(p.pid, signal.SIGKILL)
                p.wait()
        elapsed = time.monotonic() - start
        ok = not timed_out and all(p.returncode == 0 for p in children) and all(p.is_file() and p.read_bytes() == data for p in outputs)
        diagnostics = []
        if not ok:
            for log in logs:
                log.seek(0, os.SEEK_END)
                log.seek(max(0, log.tell() - 2000))
                diagnostics.append(log.read().decode(errors='replace'))
        return {'engine': engine, 'case': case, 'downloads': count, 'seconds': round(elapsed, 4),
                'ok': ok, 'exit': [p.returncode for p in children], 'timeout': timed_out, 'samples': samples, 'origins': metrics, 'diagnostics': diagnostics}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--engines', nargs='+', choices=ENGINES, default=('maglev', 'aria', 'mister', 'fluxdown'))
    parser.add_argument('--cases', nargs='+', choices=CASES_RUN + tuple(PROFILES) + ('short', 'shared', 'single', 'limited', 'staggered', 'sequential', 'no-validator'), default=CASES_RUN)
    parser.add_argument('--downloads', type=int, choices=(1, 2, 4), default=2)
    parser.add_argument('--rounds', type=int, default=1)
    parser.add_argument('--start-iteration', type=int, default=0)
    parser.add_argument('--timeout', type=float, default=90)
    parser.add_argument('--interval', type=float, default=.1)
    args = parser.parse_args()
    CASES.update(NEW_CASES)
    CASES.update(PROFILES)
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        parser.error('requires an isolated network namespace containing only loopback')
    if args.start_iteration < 0 or args.rounds < 1 or not math.isfinite(args.timeout) or args.timeout <= 0 or not math.isfinite(args.interval) or args.interval <= 0:
        parser.error('rounds, timeout and interval must be positive')
    with args.output.open('x') as output:
        for i in range(args.start_iteration, args.start_iteration + args.rounds):
            for j, case in enumerate(args.cases):
                offset = (i + j) % len(args.engines)
                for engine in args.engines[offset:] + args.engines[:offset]:
                    row = run(engine, case, args.downloads, args.timeout, args.interval)
                    row['iteration'] = i
                    print(json.dumps(row), file=output, flush=True)
                    print(i, case, engine, row['ok'], len(row['samples']), flush=True)


if __name__ == '__main__':
    main()
