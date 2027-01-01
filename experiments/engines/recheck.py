"""Unranked integrity regression checks against the release adapter, Linux loopback only."""
import argparse
from contextlib import contextmanager
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading


@contextmanager
def revision_origin(size, case, requests):
    lock = threading.Lock()
    stamp = formatdate(usegmt=True)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            match = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
            start, end = (int(match[1]), int(match[2] or size - 1)) if match else (0, size - 1)
            with lock:
                i = len(requests)
                requests.append([start, end, self.headers.get('If-Range')])
            self.send_response(206 if match else 200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Length', str(end - start + 1))
            self.send_header('Accept-Ranges', 'bytes')
            if match:
                self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
            if case == 'same-second':
                version = 'A' if i < 2 else 'B'
                self.send_header('ETag', f'W/"{version}"')
                self.send_header('Last-Modified', stamp)
            elif i == 1:
                version = 'B'
                if case == 'duplicate':
                    self.send_header('ETag', '"b"')
                    self.send_header('ETag', '"c"')
                elif case == 'weak':
                    self.send_header('ETag', 'W/"a"')
                end = size // 2 - 1
            else:
                version = 'A'
                self.send_header('ETag', '"a"')
            self.end_headers()
            try:
                self.wfile.write(version.encode() * (end - start + 1))
            except OSError:
                pass  # A rejected body can close before its first write.

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        worker = threading.Thread(target=server.serve_forever, args=(.02,))
        worker.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/payload.bin'
        finally:
            server.shutdown()
            worker.join()


def check(case, mib, parts):
    size = mib << 20
    requests = []
    with tempfile.TemporaryDirectory() as tmp, revision_origin(size, case, requests) as source:
        out = Path(tmp) / 'out'
        out.mkdir()
        env = {k: v for k, v in os.environ.items() if not k.lower().endswith('_proxy')}
        env.update(HOME=tmp, MAGLEV_PARTS=str(parts))
        binary = Path(env['MAGLEV_BENCH_ENGINES']) / 'maglev'
        result = subprocess.run([binary.resolve(), source, out], env=env, timeout=35, capture_output=True)
        path = out / 'payload.bin'
        data = path.read_bytes() if path.exists() else b''
        if case == 'same-second':
            ok = result.returncode == 0 and data in (b'A' * size, b'B' * size) and len(requests) == 2
        else:
            ok = result.returncode == 1 and not path.exists() and len(requests) == 2 and b'changed' in result.stderr.lower()
        return dict(case=case, mib=mib, parts=parts, exit=result.returncode, requests=requests,
                    a=data.count(b'A'), b=data.count(b'B'), ok=ok)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        parser.error('requires isolated loopback')
    success = True
    with args.output.open('x') as output:
        for parts in (0, 8):
            for case, size in [('same-second', 6), ('same-second', 12), ('duplicate', 1), ('weak', 1), ('missing', 1)]:
                row = check(case, size, parts)
                print(json.dumps(row), file=output, flush=True)
                success &= row['ok']
    raise SystemExit(0 if success else 1)
