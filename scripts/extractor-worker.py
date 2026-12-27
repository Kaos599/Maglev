"""Experimental offline matcher. It is not connected to the Android app."""
import json
import sys

MAX_URL = 4096
MAX_MESSAGE = 16384


def match(classes, url):
    if not isinstance(url, str) or len(url) > MAX_URL or not url.startswith(('https://', 'http://')):
        return 'unknown'
    for extractor in classes:
        try:
            if extractor.ie_key().lower() != 'generic' and extractor.suitable(url):
                return 'specific'
        except Exception:
            # An unavailable extractor cannot prove either that the URL is or isn't supported.
            continue
    return 'unknown'


def respond(classes, line):
    try:
        value = json.loads(line)
        return {'match': match(classes, value.get('url') if isinstance(value, dict) else None)}
    except (ValueError, UnicodeError, RecursionError):
        return {'match': 'unknown'}


def serve(classes, source, target):
    while True:
        line = source.readline(MAX_MESSAGE + 1)
        if not line:
            return
        oversized = len(line) > MAX_MESSAGE
        if oversized:
            while line and not line.endswith(b'\n'):
                line = source.readline(MAX_MESSAGE + 1)
        answer = {'match': 'unknown'} if oversized else respond(classes, line)
        target.write((json.dumps(answer) + '\n').encode('ascii'))
        target.flush()


def main():
    if len(sys.argv) != 2:
        raise SystemExit(2)
    def offline(event, _args):
        if event.startswith('socket.') or event in {'subprocess.Popen', 'os.system', 'os.exec', 'os.posix_spawn', 'os.spawn', 'ctypes.dlopen'}:
            raise PermissionError('offline matcher')
    sys.addaudithook(offline)
    # Import from the exact installed reader, never from a system package.
    sys.path.insert(0, sys.argv[1])
    from yt_dlp.extractor import gen_extractor_classes
    serve(gen_extractor_classes(), sys.stdin.buffer, sys.stdout.buffer)


if __name__ == '__main__':
    main()
