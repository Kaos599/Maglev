#!/usr/bin/env python3
"""Run existing HTTP profiles while exposing origin-observed request and body times."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import random
import sys
import tempfile
import time


@contextmanager
def observe_origin(origin, case, data, stats, events):
    base_server = origin.Server

    class ObservedServer(base_server):
        def __init__(self, address, handler):
            class ObservedHandler(handler):
                def do_GET(self):
                    self.event = {
                        'request_ns': time.monotonic_ns(),
                        'method': self.command,
                        'path': self.path,
                        'range': self.headers.get('Range'),
                        'connection': self.client_address[1],
                        'body_bytes': 0,
                    }
                    events.append(self.event)
                    wire = self.wfile
                    try:
                        return super().do_GET()
                    finally:
                        self.event['end_ns'] = time.monotonic_ns()
                        self.wfile = wire

                def send_response(self, code, message=None):
                    self.event['status'] = code
                    return super().send_response(code, message)

                def end_headers(self):
                    result = super().end_headers()
                    self.event['headers_ns'] = time.monotonic_ns()
                    self.wfile = BodyWriter(self.wfile, self.event)
                    return result

            super().__init__(address, ObservedHandler)

    origin.Server = ObservedServer
    try:
        with origin.origin(case, data, stats) as url:
            yield url
    finally:
        origin.Server = base_server


class BodyWriter:
    def __init__(self, stream, event):
        self.stream, self.event = stream, event

    def write(self, data):
        result = self.stream.write(data)
        if result:
            self.event['body_bytes'] += result
            when = time.monotonic_ns()
            self.event.setdefault('first_body_ns', when)
            self.event['last_body_ns'] = when
        return result

    def __getattr__(self, name):
        return getattr(self.stream, name)


def profile(engine, binary, case, data, origin, bench, clock, timeout):
    events, stats = [], {}
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        out = root / 'out'
        out.mkdir()
        with observe_origin(origin, case, data, stats, events) as source:
            if engine == 'aria':
                argv, env = bench.command('aria', source, str(out))
                argv[0] = str(binary)
            else:
                argv = [str(binary), source, str(out)]
                env = {name: val for name, val in os.environ.items() if not name.lower().endswith('_proxy')}
                env.update(HOME=directory, MAGLEV_PARTS='16' if engine == 'manual16' else '0')
            epoch = clock()
            result, log = bench.launch(argv, env, root, timeout)

        dest = out / 'payload.bin'
        actual = dest.read_bytes() if dest.is_file() else None
        result.update(stats, engine=engine, case=case,
                      ok=not result['timeout'] and result['exit'] == 0 and actual == data,
                      payload_sha256=hashlib.sha256(data).hexdigest())
        if not result['ok']:
            result['error_tail'] = log
    result['requests_timing'] = clean_events(events, epoch)
    return result


def clean_events(events, epoch):
    def milliseconds(instant):
        return round((instant - epoch) / 1_000_000, 3)

    ordered = sorted(events, key=lambda event: event['request_ns'])
    connections = {}
    raw = []
    for event in ordered:
        ident = event['connection']
        new = {key: value for key, value in event.items() if not key.endswith('_ns') and key != 'connection'}
        new['connection'] = connections.setdefault(ident, len(connections) + 1)
        raw.append(new | {key.removesuffix('_ns') + '_ms': milliseconds(instant)
                          for key, instant in event.items() if key.endswith('_ns')})
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[2])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--v1', type=Path)
    mode.add_argument('--trace-limit', type=Path, help='single Auto binary for limited diagnostic')
    parser.add_argument('--manual16', type=Path, default=Path(os.environ.get('MAGLEV_BENCH_ENGINES', '/tmp/engines')) / 'baseline')
    parser.add_argument('--aria', type=Path, default=Path(os.environ.get('MAGLEV_BENCH_ENGINES', '/tmp/engines')) / 'aria')
    parser.add_argument('--rounds', type=int, default=3)
    parser.add_argument('--timeout', type=float, default=12)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    import socket
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        parser.error('run with a private network namespace containing only lo')
    fixture_dir = args.repo / 'experiments' / 'engines'
    sys.path.insert(0, str(fixture_dir))
    import origin
    import run as bench
    cases = ('per-flow', 'distance', 'short', 'redirect')
    if args.trace_limit:
        cases = ('limited',)
        engines = {'maglev': args.trace_limit.resolve()}
    else:
        engines = {'v1': args.v1.resolve(), 'manual16': args.manual16.resolve(), 'aria': args.aria.resolve()}
    shas = {name: hashlib.sha256(path.read_bytes()).hexdigest() for name, path in engines.items()}
    fixture_sha = hashlib.sha256(Path(origin.__file__).read_bytes()).hexdigest()
    with args.output.open('x') as out:
        for rnd in range(args.rounds):
            for i, case in enumerate(cases):
                data = random.Random(739 + rnd).randbytes(int(origin.CASES[case]['size'] * origin.MIB))
                order = list(engines)
                offset = (i + rnd) % len(engines)
                for engine in order[offset:] + order[:offset]:
                    result = profile(engine, engines[engine], case, data, origin, bench, time.monotonic_ns, args.timeout)
                    result.update(round=rnd, binary_sha256=shas[engine], fixture_sha256=fixture_sha)
                    print(json.dumps(result), file=out, flush=True)
                    print(rnd, case, engine, result['seconds'], result['ok'], flush=True)


if __name__ == '__main__':
    main()
