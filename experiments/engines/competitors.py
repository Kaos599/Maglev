#!/usr/bin/env python3
"""Run the pinned competitor engines against the benchmark's local fixtures."""

import argparse
import base64
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ENGINES = ("fluxdown", "mister", "aria")


def build_settings(engine):
    return {'default': ('maglev', 8), 'manual8': ('maglev', 8),
            'old8': ('baseline', 8), 'manual16': ('maglev', 16)}.get(engine, (engine, 0))


def command(engine: str, source: str, out: str) -> tuple[list[str], dict[str, str]]:
    """Prepare the command and isolated state for a fresh output directory."""
    output = Path(out)
    if not output.is_absolute():
        raise ValueError("output directory must be absolute")
    output.mkdir(parents=True, exist_ok=True)
    torrent = Path(source).is_absolute() and source.endswith(".torrent")
    if torrent:
        interfaces = {name for _, name in socket.if_nameindex()}
        if interfaces != {"lo"}:
            raise ValueError("run torrent fixtures and engines in a network namespace with only loopback")
    else:
        url = urlsplit(source)
        if url.scheme != "http" or url.hostname != "127.0.0.1" or url.username is not None:
            raise ValueError("expected a loopback HTTP URL or absolute .torrent path")

    binaries = Path(os.environ.get("MAGLEV_BENCH_ENGINES", "/tmp/engines"))
    executable = str(binaries.resolve() / engine)
    state = output / ".engine"
    env = {
        key: value for key, value in os.environ.items()
        if not key.lower().endswith("_proxy") and not key.startswith(("FLUXDOWN_", "MDM_"))
    }
    env.update(
        HOME=str(state),
        XDG_CONFIG_HOME=str(state / "config"),
        XDG_DATA_HOME=str(state / "data"),
        XDG_CACHE_HOME=str(state / "cache"),
        XDG_STATE_HOME=str(state / "state"),
        TMPDIR=str(state),
        NO_PROXY="127.0.0.1,localhost",
    )
    state.mkdir()

    if engine == "aria":
        argv = [executable, "--no-conf", "--dir=" + out, "--summary-interval=0"]
        if torrent:
            argv += [
                "--enable-dht=false", "--enable-peer-exchange=false",
                "--bt-enable-lpd=false", "--seed-time=0", "--bt-interface=lo",
            ]
        else:
            argv += ["--out=payload.bin"]
    elif engine == "mister":
        env["MDM_DATA_DIR"] = str(state / "mister")
        if torrent:
            argv = [executable, "torrent-get", "--output", out]
        else:
            argv = [executable, "get", "--proxy", "none", "--output", str(output / "payload.bin")]
    elif engine == "fluxdown":
        env["FLUXDOWN_DATA_DIR"] = str(state / "fluxdown")
        if torrent:
            agent = str(binaries.resolve() / "fluxdown-agent")
            env["FLUXDOWN_DAEMON_BIN"] = str(binaries.resolve() / "fluxdownd")
            argv = [sys.executable, str(Path(__file__).resolve()), "_fluxdown_torrent", agent, out]
        else:
            argv = [executable, "add", "--local", "--dir", out, "--out", "payload.bin"]
    else:
        raise ValueError(f"unknown engine {engine}")
    return argv + [source], env


def fluxdown_torrent(agent: str, out: str, source: str) -> None:
    """Submit the fixture through FluxDown's packaged server API."""
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        host, port = listener.getsockname()
    token = secrets.token_hex(24)
    env = dict(os.environ, FLUXDOWN_BIND=f"{host}:{port}", FLUXDOWN_TOKEN=token)

    def request(path, body=None):
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        data = json.dumps(body).encode() if body is not None else None
        try:
            with urlopen(Request(f"http://{host}:{port}{path}", data, headers), timeout=2) as response:
                return json.load(response)
        except HTTPError as error:
            raise RuntimeError(f"FluxDown HTTP {error.code}: {error.read().decode()}") from error

    with subprocess.Popen([agent, "--server"], env=env) as server:
        try:
            until = time.monotonic() + 10
            while True:
                if server.poll() is not None:
                    raise RuntimeError(f"FluxDown server exited with {server.returncode}")
                try:
                    request("/api/v1/info")
                    break
                except (URLError, TimeoutError, RuntimeError):
                    if time.monotonic() >= until:
                        raise
                    time.sleep(0.025)

            metainfo = base64.b64encode(Path(source).read_bytes()).decode()
            task = request("/api/v1/tasks", {"url": "", "saveDir": out, "torrentB64": metainfo})
            status_path = f"/api/v1/tasks/{task['taskId']}"
            while server.poll() is None:
                status = request(status_path)
                if status["status"] == 3:
                    return
                if status["status"] == 4:
                    raise RuntimeError(status.get("errorMessage", "FluxDown task failed"))
                time.sleep(0.025)
            raise RuntimeError(f"FluxDown server exited with {server.returncode}")
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    server.kill()


if __name__ == "__main__":
    if len(sys.argv) == 5 and sys.argv[1] == "_fluxdown_torrent":
        fluxdown_torrent(*sys.argv[2:])
        sys.exit(0)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=ENGINES)
    parser.add_argument("source")
    parser.add_argument("output_dir")
    args = parser.parse_args()
    argv, env = command(args.engine, args.source, args.output_dir)
    os.execve(argv[0], argv, env)
