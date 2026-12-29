"""Linux cold-process runs. One engine and a fresh origin per sample."""
import argparse
import json
import os
from pathlib import Path
import random
import signal
import subprocess
import tempfile
import time

from competitors import build_settings, command
from field import FIELD_CASES
from holdout import PROFILES
from origin import CASES, MIB, origin
from torrent import TORRENTS, torrent

# Separate diagnostics. Changes to these cases never change the 26-case score.
STRESS_CASES = {
    'flat-latency': dict(size=4, flat=True, delay=.25, rate=8),
    'flat-redirect': dict(size=6, flat=True, redirect=True, redirect_delay=.15, delay=.10, rate=6),
    'shared-cap': dict(size=14, shared=4, delay=.07, caps=[(0, 2), (2, 8)]),
    'cap-returns': dict(size=30, rate=2, delay=.04, caps=[(0, 2), (1.6, 8)]),
    'cap-tail': dict(size=18, rate=4, slow=.6, caps=[(0, 3), (2, 5)]),
    'cap-drop': dict(size=12, rate=3, drop=True, caps=[(0, 2)]),
}

ALL = list(CASES) + ['bt-' + k for k in TORRENTS]


def launch(argv, env, folder, timeout):
    with tempfile.TemporaryFile() as log:
        start = time.monotonic()
        wrapper = Path(os.environ.get("MAGLEV_BENCH_ENGINES", "/tmp/engines")) / "measure"
        with subprocess.Popen([str(wrapper.resolve()), *argv], env=env, cwd=folder, stdout=log, stderr=log,
                              stdin=subprocess.DEVNULL, start_new_session=True) as child:
            timeout_hit = False
            try:
                while True:
                    pid, status, usage = os.wait4(child.pid, os.WNOHANG)
                    if pid:
                        child.returncode = os.waitstatus_to_exitcode(status)
                        break
                    if time.monotonic() - start > timeout:
                        timeout_hit = True
                        os.killpg(child.pid, signal.SIGKILL)
                    time.sleep(.002)
            finally:
                if child.returncode is None:
                    os.killpg(child.pid, signal.SIGKILL)
            elapsed = time.monotonic() - start
        log.seek(max(0, log.tell() - 600))
        return dict(seconds=round(elapsed, 4), rss_kib=None if timeout_hit else int((folder / 'rss').read_text()),
                    cpu_s=round(usage.ru_utime + usage.ru_stime, 4), exit=child.returncode,
                    timeout=timeout_hit), log.read().decode(errors='replace')


def run(engine, case, data, timeout, *, config=None):
    stats = {}
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        out = folder / 'out'
        out.mkdir()
        fixture = (torrent(case[3:], folder, data, stats) if case.startswith('bt-')
                   else origin(case, data, stats, config=config))
        with fixture as source:
            if engine in ('aria', 'mister', 'fluxdown'):
                argv, env = command(engine, source, str(out))
            else:
                build, parts = build_settings(engine)
                binary = Path(os.environ.get('MAGLEV_BENCH_ENGINES', '/tmp/engines')) / build
                argv = [str(binary.resolve()), source, str(out)]
                env = {k: v for k, v in os.environ.items() if not k.lower().endswith('_proxy')}
                env.update(HOME=tmp, MAGLEV_PARTS=str(parts))
            result, log = launch(argv, env, folder, timeout)
        dest = out / 'payload.bin'
        ok = not result['timeout'] and result['exit'] == 0 and dest.is_file() and dest.read_bytes() == data
        result.update(ok=ok, size=len(data), **stats)
        if not ok:
            result['log'] = log
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    suite = parser.add_mutually_exclusive_group()
    suite.add_argument('--holdout', action='store_true', help='unscored post-audit workloads')
    suite.add_argument('--stress', action='store_true', help='run unscored origin stress cases')
    suite.add_argument('--field', action='store_true', help='run the separate field workload suite')
    parser.add_argument('--seed', type=int, default=739, help='initial payload seed')
    parser.add_argument('--cases', nargs='+', help='run only selected workloads from the chosen suite')
    parser.add_argument('--engines', nargs='+', choices=['maglev', 'aria', 'mister', 'fluxdown',
                       'baseline', 'old8', 'default', 'trial', 'manual8', 'manual16'], default=['maglev', 'aria', 'mister', 'fluxdown'])
    parser.add_argument('--rounds', type=int, default=3)
    parser.add_argument('--timeout', type=float, default=35)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    extra = PROFILES if args.holdout else FIELD_CASES if args.field else STRESS_CASES if args.stress else None
    cases = list(extra) if extra else ALL
    args.cases = args.cases or cases
    if any(case not in cases for case in args.cases):
        parser.error('cases for the selected suite: ' + ', '.join(cases))
    if args.rounds < 1 or not 0 < args.timeout < float("inf"):
        parser.error("rounds and timeout must be positive and finite")
    if len(set(args.engines)) != len(args.engines) or len(set(args.cases)) != len(args.cases):
        parser.error("each engine and case can appear only once")
    with args.output.open('x') as output:
        for i in range(args.rounds):
            for j, case in enumerate(args.cases):
                config = extra[case] if extra else None
                if case.startswith('bt-'):
                    size = TORRENTS[case[3:]]
                else:
                    size = (CASES[case] if config is None else config)['size']
                data = random.Random(args.seed + i).randbytes(int(size*MIB))
                offset = (i + j) % len(args.engines)
                for engine in args.engines[offset:] + args.engines[:offset]:
                    result = run(engine, case, data, args.timeout, config=config)
                    result.update(engine=engine, case=case, iteration=i)
                    diagnostic = result.pop('log', 'ok')
                    print(json.dumps(result), file=output, flush=True)
                    print(i, case, engine, result['seconds'], result['rss_kib'],
                          result.get('peak'), result.get('refused'), diagnostic, flush=True)


if __name__ == '__main__':
    main()
