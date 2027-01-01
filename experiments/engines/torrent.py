"""Loopback-only private torrent fixtures for engine benchmarks."""
from contextlib import contextmanager
from hashlib import sha1
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import os
import socketserver
import struct
import threading
import time

TORRENTS = {"small": 4, "medium": 16, "large": 32}
PIECE = 256 * 1024


def _encode(value):
    if isinstance(value, int):
        return b'i%de' % value
    if isinstance(value, str):
        value = value.encode()
    if isinstance(value, bytes):
        return str(len(value)).encode() + b':' + value
    if isinstance(value, list):
        return b'l' + b''.join(map(_encode, value)) + b'e'
    return b'd' + b''.join(_encode(k) + _encode(v) for k, v in sorted(value.items())) + b'e'


def _read(sock, size):
    data = bytearray()
    while len(data) < size:
        part = sock.recv(size - len(data))
        if not part:
            raise EOFError
        data.extend(part)
    return bytes(data)


@contextmanager
def torrent(profile, directory, data, stats=None):
    """Serve data from a private torrent and tracker on loopback until exit."""
    if profile not in TORRENTS:
        raise ValueError(f'unknown torrent profile: {profile}')
    bind = os.environ.get("MAGLEV_TORRENT_BIND", "127.0.0.1")
    if bind != "127.0.0.1":
        if bind != "198.51.100.1" or {name for _, name in socket.if_nameindex()} != {"lo"}:
            raise ValueError("documentation address requires an isolated loopback-only network namespace")
    directory = Path(directory).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    piece = 64 * 1024 if profile == "large" else PIECE
    pieces = b''.join(sha1(data[i:i + piece]).digest() for i in range(0, len(data), piece))
    info = {b'length': len(data), b'name': b'payload.bin', b'piece length': piece,
            b'pieces': pieces, b'private': 1}
    info_hash = sha1(_encode(info)).digest()
    count = (len(data) + piece - 1) // piece

    stats_lock = threading.Lock()

    class Peer(socketserver.BaseRequestHandler):
        def handle(self):
            sock = self.request
            if stats is not None:
                with stats_lock:
                    stats['connections'] = stats.get('connections', 0) + 1
            sock.settimeout(5)
            try:
                hello = _read(sock, 68)
                if hello[:20] != b'\x13BitTorrent protocol' or hello[28:48] != info_hash:
                    return
                sock.sendall(b'\x13BitTorrent protocol' + bytes(8) + info_hash + b'-MG0001-012345678901')
                bits = bytes([255] * (count // 8) + ([256 - (1 << (8 - count % 8))] if count % 8 else []))
                sock.sendall(struct.pack('>I', len(bits) + 1) + b'\x05' + bits + b'\x00\x00\x00\x01\x01')
                while True:
                    length = struct.unpack('>I', _read(sock, 4))[0]
                    if length > 1024 * 1024:
                        return
                    msg = _read(sock, length)
                    if len(msg) == 13 and msg[0] == 6:
                        index, begin, size = struct.unpack('>III', msg[1:])
                        if index >= count or size > 128 * 1024 or begin + size > min(piece, len(data) - index * piece):
                            return
                        block = data[index * piece + begin:index * piece + begin + size]
                        if profile == 'medium':
                            time.sleep(len(block) / (5 * 1024 * 1024))
                        sock.sendall(struct.pack('>IBII', len(block) + 9, 7, index, begin) + block)
            except (OSError, EOFError):
                pass

    class Server(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True

    peer = Server((bind, 0), Peer)
    class Tracker(BaseHTTPRequestHandler):
        def do_GET(self):
            body = _encode({b'interval': 60, b'peers': socket.inet_aton(bind) + struct.pack('>H', peer.server_address[1])})
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass
        def log_message(self, *args):
            pass
    tracker = ThreadingHTTPServer((bind, 0), Tracker)
    tracker.daemon_threads = True
    threads = [threading.Thread(target=s.serve_forever, args=(.02,), daemon=True) for s in (peer, tracker)]
    for thread in threads:
        thread.start()
    try:
        path = directory / 'fixture.torrent'
        path.write_bytes(_encode({b'announce': f'http://{bind}:{tracker.server_port}/announce', b'info': info}))
        yield str(path)
    finally:
        for server in (peer, tracker):
            server.shutdown()
            server.server_close()
        for thread in threads:
            thread.join()
