"""Private, deterministic HTTP origin. Rates are MiB/s, latency is per response."""
from copy import deepcopy
import re
import threading
import time
from contextlib import contextmanager
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MIB = 1 << 20
CASES = {
    'small': dict(size=0.25),
    'lan': dict(size=64),
    'short': dict(size=6, rate=3),
    'per-flow': dict(size=24, rate=2),
    'distance': dict(size=16, rate=3, delay=.18),
    'shared': dict(size=16, shared=6),
    'single': dict(size=12, rate=4, caps=[(0, 1)]),
    'limited': dict(size=16, rate=3, caps=[(0, 2)]),
    'elastic': dict(size=36, rate=1, caps=[(0, 4), (1, 8), (2, 16), (3, 2)]),
    'opens-up': dict(size=24, rate=2, caps=[(0, 2), (1, 8)]),
    'staggered': dict(size=20, rate=2, delay=.06, caps=[(0, 3), (1.35, 7), (2.6, 3)]),
    'slow-lane': dict(size=24, rate=4, slow=.45),
    'disconnect': dict(size=16, rate=4, drop=True),
    'busy': dict(size=12, rate=4, busy=True),
    'sequential': dict(size=12, rate=5, flat=True),
    'no-validator': dict(size=12, rate=5, anonymous=True),
    'redirect': dict(size=16, rate=3, redirect=True),
}


class Server(ThreadingHTTPServer):
    request_queue_size = 64
    daemon_threads = True

    def handle_error(self, request, client_address):
        if not isinstance(__import__('sys').exception(), OSError):
            super().handle_error(request, client_address)


def retry_hint(style, now):
    """Return the header and the actual delay requested by this clock."""
    if style is None:
        return {}, None
    if style == 'date':
        deadline = int(now) + 2
        return {'Retry-After': formatdate(deadline, usegmt=True)}, deadline - now
    return {'Retry-After': str(style)}, style


def cover(spans, start, end):
    """Merge a sent half-open interval. Duplicate traffic cannot complete a hole."""
    i = 0
    while i < len(spans) and spans[i][1] < start:
        i += 1
    j = i
    while j < len(spans) and spans[j][0] <= end:
        start = min(start, spans[j][0])
        end = max(end, spans[j][1])
        j += 1
    spans[i:j] = [(start, end)]


@contextmanager
def origin(case, data, metrics, *, config=None):
    # Daemon HTTP handlers can outlive the child. Only expose a frozen snapshot.
    output, metrics = metrics, {}
    spans = []
    cfg = CASES[case] if config is None else config
    lock = threading.Lock()
    active = set()
    start = None
    lane = 0
    metrics.update(requests=0, peak=0, refused=0, sent=0, phases={})
    caps = cfg.get('caps', [(0, 1000)])
    view = memoryview(data)

    def sent(a, end):
        metrics['sent'] += end - a
        if 'coverage_s' not in metrics and start is not None:
            cover(spans, a, end)
            if spans == [(0, len(data))]:
                metrics['coverage_s'] = round(time.monotonic() - start, 4)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *args):
            pass

        def empty(self, status, **headers):
            self.send_response(status)
            self.send_header('Content-Length', '0')
            for key, value in headers.items():
                self.send_header(key, value)
            self.end_headers()

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            nonlocal start, lane
            with lock:
                metrics['requests'] += 1
            if self.path == '/start':
                if cfg.get('redirect_delay'):
                    time.sleep(cfg['redirect_delay'])
                return self.empty(302, Location='/payload.bin')
            if self.path != '/payload.bin':
                return self.empty(404)
            size = len(data)
            match = None if cfg.get('flat') else re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
            a, b = (int(match[1]), min(size - 1, int(match[2] or size - 1))) if match else (0, size - 1)
            if a > b:
                return self.empty(416, **{'Content-Range': f'bytes */{size}'})
            body = self.command == 'GET' and b - a >= 1024
            with lock:
                if body:
                    if start is None:
                        start = time.monotonic()
                    if cfg.get('retry_once') and a == size // 4:
                        now = time.monotonic() - start
                        if 'retry_at' not in metrics:
                            metrics['retry_at'] = now
                            return self.empty(502, **{'Retry-After': str(cfg['retry_once'])})
                        metrics.setdefault('retry_gap', now - metrics['retry_at'])
                    elapsed = time.monotonic() - start
                    cap = max(c for c in caps if c[0] <= elapsed)[1]
                    refused = len(active) >= cap or (cfg.get('busy') and not metrics['refused'])
                    if refused:
                        headers, wait = retry_hint(cfg.get('retry_after', 1), time.time())
                    if cfg.get('decisions'):
                        metrics.setdefault('decisions', []).append(dict(
                            t=round(elapsed, 6), offset=a, active_before=len(active), cap=cap,
                            refused=bool(refused), wait_s=wait if refused else None))
                    if refused:
                        metrics['refused'] += 1
                        return self.empty(503 if cfg.get('busy') else 429, **headers)
                    lane += 1
                    idx = lane
                    active.add(idx)
                    metrics['peak'] = max(metrics['peak'], len(active))
            try:
                if cfg.get('delay'):
                    time.sleep(cfg['delay'])
                self.send_response(206 if match else 200)
                self.send_header('Content-Type', 'application/octet-stream')
                self.send_header('Accept-Ranges', 'none' if cfg.get('flat') else 'bytes')
                self.send_header('Content-Length', str(b - a + 1))
                if not cfg.get('anonymous'):
                    self.send_header('ETag', '"fixture-v1"')
                if match:
                    self.send_header('Content-Range', f'bytes {a}-{b}/{size}')
                self.end_headers()
                if self.command == 'HEAD':
                    return
                if not body:
                    self.wfile.write(view[a:b+1])
                    with lock:
                        sent(a, b + 1)
                    return
                rate = cfg.get('slow', cfg.get('rate')) if idx == 1 else cfg.get('rate')
                cutoff = min(b+1, a+MIB//2) if cfg.get('drop') and idx == 1 else b+1
                deadline = time.monotonic()
                while a < cutoff:
                    end = min(a + 32768, cutoff)
                    with lock:
                        phase, cap = max(c for c in caps if c[0] <= time.monotonic() - start)
                        n = len(active)
                        if n > cap and idx not in sorted(active)[:cap]:
                            self.close_connection = True
                            return
                        limit = cfg['shared'] / n if 'shared' in cfg else rate
                    if limit:
                        deadline += (end-a) / (limit * MIB)
                        time.sleep(max(0, deadline-time.monotonic()))
                    self.wfile.write(view[a:end])
                    with lock:
                        sent(a, end)
                        p = metrics['phases'].setdefault(str(phase), [0, 0])
                        p[0] += end-a
                        p[1] = max(p[1], min(n, cap))
                        metrics['body_s'] = round(time.monotonic()-start, 4)
                    a = end
                if cutoff < b+1:
                    self.close_connection = True
            finally:
                if body:
                    with lock:
                        active.remove(idx)

    with Server(('127.0.0.1', 0), Handler) as server:
        worker = threading.Thread(target=server.serve_forever, args=(.02,), daemon=True)
        worker.start()
        try:
            name = 'start' if cfg.get('redirect') else 'payload.bin'
            yield f'http://127.0.0.1:{server.server_port}/{name}'
        finally:
            with lock:
                if cfg.get('decisions'):
                    metrics['duplicate_bytes'] = metrics['sent'] - sum(b - a for a, b in spans)
                output.update(deepcopy(metrics))
            server.shutdown()
            worker.join()
