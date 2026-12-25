#!/usr/bin/env python3
"""Drives a pull request build of Maglev on a GitHub emulator and checks what really happened.

    lane.py run --apk app-x86_64-release.apk --scenarios a,b,c --out lane-out
    lane.py run --apk app-x86_64-release.apk --old-apk old/app-x86_64-release.apk --scenarios r --out lane-out
    lane.py summary --results lane-out/results.json      (a Markdown table for the job summary)

A file server runs in this process; the emulator reaches it at 10.0.2.2. Every file's bytes depend on its seed and
their position, so a part written at the wrong place, or left over from another file, changes the SHA-256.

Taps go to a control found in a fresh uiautomator dump, after a screenshot. uiautomator gives up while the screen
keeps changing (a running download redraws every second); then the control is pressed through the build's own debug
action, which calls the same handler, and the step is marked "pressed by action".

Only com.maglev.pr, only on an emulator: anything else is refused before the first command that changes something.
Standard library only.
"""
import argparse, base64, contextlib, hashlib, io, json, os, re, shlex, shutil, socket, sqlite3, ssl, struct, subprocess, sys, tarfile, tempfile, threading, time, traceback, urllib.parse, urllib.request, zipfile, zlib
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PKG = 'com.maglev.pr'
MAIN = PKG + '/com.maglev.MainActivity'
DEBUG_DIR = '/sdcard/Android/data/' + PKG + '/files/debug'
# The same folder where Android itself keeps it, below the file system that /sdcard is since Android 11.
DEBUG_BELOW = DEBUG_DIR.replace('/sdcard', '/data/media/0', 1)
SESSION_DIR = '/data/data/' + PKG + '/files/session'
SAVE_DIR = '/sdcard/Download/Maglev'
ASK_DUMP = 'am broadcast -a %s.DEBUG_DUMP -n %s/com.maglev.engine.debug.DebugDumpReceiver' % (PKG, PKG)
KB, MB = 1024, 1024 * 1024
BLOCK = 16 * KB
KEYS_AT_ONCE = 16


class Failed(Exception):
    """A pass rule that did not hold, or a wait that ran out."""


class Skipped(Exception):
    """This Android version can't do what the scenario needs."""


class Lost(Exception):
    """The emulator itself went away: nothing after that says anything about Maglev."""


def most_memory(log):
    """The tag of these lines is the name of the app, cut to its last 15 characters by some Android versions."""
    return max((int(n) for n in re.findall(r' I \S*com\.maglev\.pr\s*: .*GC freed.* free, (\d+)MB/', log)), default=0)


def raw_size(data):
    """Width and height of a raw screencap, and how many bytes come before its points: 12, and 16 since Android 9. Any
    other number means that the picture is not whole."""
    width, height = struct.unpack('<II', data[:8]) if len(data) > 16 else (0, 0)
    return width, height, len(data) - width * height * 4


def crash_lines(log):
    """Lines that say Maglev itself crashed or hung. Android 10 also writes a dump of a process that lives on, when
    something in it closes a file it does not own: that dump has signal 35, which kills nothing (bionic's fdsan, "warn
    once"). A dump with any other signal, or with none to be read, is a crash."""
    name, lines, found = re.escape(PKG), log.split('\n'), []
    for at, line in enumerate(lines):
        if re.search(r'AndroidRuntime.*Process: %s\b|ANR in %s\b' % (name, name), line):
            found.append(line)
        elif re.search(r'>>> %s\b' % name, line):
            writer = re.match(r'\S+ \S+ +(\d+) ', line)
            signal = next((m[1] for m in (re.match(r'\S+ \S+ +%s .*: signal (\d+) \(' % (writer[1] if writer else '-'), later) for later in lines[at + 1:at + 60]) if m), '')
            if signal != '35':
                found.append(line)
    return found


# ---- the file server

def file_bytes(seed, offset, length):
    out = bytearray()
    while length > 0:
        index, start = divmod(offset, BLOCK)
        count = min(length, BLOCK - start)
        out += hashlib.shake_128(('%s:%d' % (seed, index)).encode()).digest(BLOCK)[start:start + count]
        offset += count
        length -= count
    return bytes(out)


def file_sha256(seed, size):
    h = hashlib.sha256()
    for offset in range(0, size, BLOCK):
        h.update(file_bytes(seed, offset, min(BLOCK, size - offset)))
    return h.hexdigest()


class Served:
    """One file and how the server misbehaves for it. A scenario changes the fields while it runs."""

    def __init__(self, name, size, seed=None, ranges=True, rate=0, delay=0, drop=0, status=0, folder='', data=None, kind='application/octet-stream'):
        self.name, self.path = name, folder + name
        self.size, self.seed = size, seed or folder + name
        self.data, self.kind = data, kind   # data: these bytes instead of made-up ones
        self.ranges = ranges          # False: no Accept-Ranges, no ETag, always 200 from the start
        self.rate = rate              # bytes a second over all connections together, 0 for no limit
        self.delay = delay            # seconds before a request for more than one byte is answered
        self.drop = drop              # percent of the first answer at each offset that is sent before a reset
        self.status = status          # answer every request with this status (403)
        self.no_length = False        # 200 from the start with no length and no ETag: nothing proves the file
        self.query = None             # the decoded query a request must carry, like a signed link's; any other gets 403
        self.attachment = ''          # the Content-Disposition header
        self.refused = []             # the queries that got that 403
        self.wait = 0                 # seconds before any request is answered, the first look at a file too
        self.gate = None              # called with each request: None to let it in, or the (status, headers, body) it gets
        self.cuts = 0                 # raised by cut(): every open connection is reset
        self.requests = []
        self.seen = set()
        self.lock = threading.Lock()
        self.free_at = 0.0

    @property
    def etag(self):
        return '"%s"' % hashlib.sha256(('%s:%d' % (self.seed, self.size)).encode()).hexdigest()[:16]

    def change(self, seed, size=None):
        """The file on the server is another one from now on."""
        self.seed, self.size = seed, size or self.size

    def cut(self):
        self.cuts += 1

    def pace(self, count):
        if not self.rate:
            return
        with self.lock:
            now = time.monotonic()
            self.free_at = max(self.free_at, now) + count / self.rate
            wait = self.free_at - now
        if wait > 0:
            time.sleep(wait)

    def sent_since(self, t0):
        """What the connections opened since t0 have carried. An older one that still runs is not in it."""
        return sum(r['sent'] for r in list(self.requests) if r['t'] >= t0)

    def lost_to_cuts(self, t0):
        """Bytes this server had to send again only because it cut a connection: a reset throws away what is still on its
        way, and the server had counted it. For each cut that is from where the next request goes on up to where the cut
        came, and half a MB at most, so an app that throws away what it had received still shows. Gives them and the cuts."""
        seen, lost, cuts = list(self.requests), 0, 0
        for r in seen:
            if r.get('cut_at', 0) < t0:
                continue
            cuts += 1
            end = r['start'] + r['sent']
            after = [q for q in seen if not q['head'] and not q['probe'] and q['t'] >= r['cut_at'] and r['start'] <= q['start'] <= end]
            if after:
                lost += min(end - min(after, key=lambda q: q['t'])['start'], 512 * KB)
        return lost, cuts

    def reached_since(self, t0):
        """How many different bytes of the file were sent since t0. A byte that two connections of one run both carried, because
        one was cut or a free one took over a tail, counts once: it says nothing about the position the app went on from."""
        total = at = 0
        for first, end in sorted((r['start'], r['start'] + r['sent']) for r in list(self.requests) if r['t'] >= t0 and not r['head']):
            total += max(end - max(first, at), 0)
            at = max(at, end)
        return total

    def content(self, seed, offset, length):
        return self.data[offset:offset + length] if self.data is not None else file_bytes(seed, offset, length)

    def sha256(self):
        return hashlib.sha256(self.data).hexdigest() if self.data is not None else file_sha256(self.seed, self.size)


class Server:
    def __init__(self, port, host, log_path, bind='127.0.0.1'):
        self.files, self.pages, self.hits = {}, {}, []
        self.routes = {}  # path to a function that is called with the request and its query and gives (status, headers, body)
        self.log = open(log_path, 'a', buffering=1)
        self.log_lock = threading.Lock()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(self, *_):
                pass

            def do_HEAD(self):
                outer.answer(self, True)

            def do_GET(self):
                outer.answer(self, False)

        ThreadingHTTPServer.daemon_threads = True
        self.httpd = ThreadingHTTPServer((bind, port), Handler)
        self.base = 'http://%s:%d' % (host, self.httpd.server_address[1])
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def add(self, name, size, **how):
        f = Served(name, size, **how)
        self.files[f.path] = f
        return f

    def url(self, served):
        return '%s/f/%s' % (self.base, served.path)

    def note(self, record):
        with self.log_lock:
            self.log.write(json.dumps(record) + '\n')

    def reply(self, h, head, status, headers, body):
        h.send_response(status)
        for name, value in headers:
            h.send_header(name, value)
        h.send_header('Content-Length', str(len(body)))
        h.end_headers()
        if not head:
            h.wfile.write(body)

    def answer(self, h, head):
        path, _, query = h.path.partition('?')
        if path in self.routes:
            self.hits.append((path, query))
            self.reply(h, head, *self.routes[path](h, query))
            return
        if path in self.pages:
            self.hits.append((path, query))
            kind, body = self.pages[path]
            body = body() if callable(body) else body
            h.send_response(200)
            h.send_header('Content-Type', kind)
            h.send_header('Content-Length', str(len(body)))
            h.end_headers()
            if not head:
                h.wfile.write(body)
            return
        f = self.files.get(path[3:]) if path.startswith('/f/') else None
        said = f.gate(h) if f and f.gate else None
        if said:
            self.note({'t': time.time(), 'path': path, 'status': said[0]})
            self.reply(h, head, *said)
            return
        if not f or f.status:
            h.send_response(f.status if f else 404)
            h.send_header('Content-Length', '0')
            h.end_headers()
            self.note({'t': time.time(), 'path': path, 'status': f.status if f else 404})
            return
        if f.query is not None and urllib.parse.unquote_plus(query) != f.query:
            f.refused.append(query)
            h.send_response(403)
            h.send_header('Content-Length', '0')
            h.end_headers()
            self.note({'t': time.time(), 'path': path, 'query': query, 'status': 403})
            return
        # One view of the file for the whole answer, even if a scenario changes it meanwhile.
        seed, size, etag, no_length, cuts = f.seed, f.size, f.etag, f.no_length, f.cuts
        ranged = f.ranges and not no_length
        start, end, status = 0, size - 1, 200
        asked, if_range = h.headers.get('Range'), h.headers.get('If-Range')
        m = re.fullmatch(r'bytes=(\d+)-(\d*)', (asked or '').strip())
        if ranged and m and if_range in (None, etag):
            start, end, status = int(m[1]), min(int(m[2]) if m[2] else size - 1, size - 1), 206
            if start >= size:
                h.send_response(416)
                h.send_header('Content-Range', 'bytes */%d' % size)
                h.send_header('Content-Length', '0')
                h.end_headers()
                return
        record = {'t': time.time(), 'path': path, 'head': head, 'range': asked, 'status': status, 'start': start, 'sent': 0, 'end': 'ok'}
        probe = record['probe'] = end - start < KB
        with f.lock:
            first = start not in f.seen
            if not head and not probe:
                f.seen.add(start)
            f.requests.append(record)
        try:
            time.sleep(f.wait)
            if f.delay and not head and not probe:
                time.sleep(f.delay)
            h.send_response(status)
            h.send_header('Content-Type', f.kind)
            if f.attachment:
                h.send_header('Content-Disposition', f.attachment)
            if no_length:
                h.send_header('Connection', 'close')
                h.close_connection = True
            else:
                h.send_header('Content-Length', str(end - start + 1))
            if ranged:
                h.send_header('Accept-Ranges', 'bytes')
                h.send_header('ETag', etag)
                if status == 206:
                    h.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            h.end_headers()
            if head:
                return
            stop = (end - start + 1) * f.drop // 100 if f.drop and first and not probe else None
            pos = start
            while pos <= end:
                if f.cuts != cuts or (stop is not None and pos - start >= stop):
                    record['end'], record['cut_at'] = 'cut', time.time()
                    h.connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b'\x01\0\0\0\0\0\0\0')
                    h.wfile.flush()
                    os.close(h.connection.detach())
                    h.close_connection = True
                    return
                n = min(BLOCK - pos % BLOCK, end - pos + 1)
                f.pace(n)
                h.wfile.write(f.content(seed, pos, n))
                pos += n
                record['sent'] += n
        except OSError:
            record['end'] = 'client closed'
            h.close_connection = True
        finally:
            self.note(record)


class SearchTrap:
    """A port only Maglev's own search engine setting names, so any connection to it means that Maglev searched. It never
    answers: a search address has to be https, and the connection alone says enough."""

    def __init__(self, host, bind='127.0.0.1'):
        self.times = []
        self.sock = socket.create_server((bind, 0))
        self.address = 'https://%s:%d/search?q=%%s' % (host, self.sock.getsockname()[1])
        threading.Thread(target=self.listen, daemon=True).start()

    def listen(self):
        while True:
            try:
                connection = self.sock.accept()[0]
            except OSError:
                return
            self.times.append(time.time())
            connection.close()

    def since(self, t0):
        return [t for t in list(self.times) if t >= t0]

    def told(self, t0):
        """The connections since t0 with the time of each, to hold against the times of the steps."""
        times = self.since(t0)
        return '%d connections%s' % (len(times), ''.join(time.strftime(', %H:%M:%S', time.localtime(t)) for t in times))


# ---- the emulator

class Node:
    def __init__(self, e):
        self.text, self.desc = e.get('text') or '', e.get('content-desc') or ''
        self.id, self.package = e.get('resource-id') or '', e.get('package') or ''
        self.kind = e.get('class') or ''
        self.enabled, self.clickable = e.get('enabled') != 'false', e.get('clickable') == 'true'
        self.focused, self.checked = e.get('focused') == 'true', e.get('checked') == 'true'
        b = [int(n) for n in re.findall(r'-?\d+', e.get('bounds') or '')]
        self.box = b if len(b) == 4 else [0, 0, 0, 0]

    @property
    def shown(self):
        return self.box[2] > self.box[0] and self.box[3] > self.box[1]

    @property
    def middle(self):
        return (self.box[0] + self.box[2]) // 2, (self.box[1] + self.box[3]) // 2

    def matches(self, want):
        """want: the whole label, or a compiled pattern found in it."""
        for value in (self.desc, self.text):
            if value and (want.search(value) if hasattr(want, 'search') else value == want):
                return True
        return False


# "Files, 3 found" up to Maglev 1.7, "Found, 3 files, 1 downloading" after it.
# Since 1.8 Android 11 and newer ask for all files access, and Maglev does not go on without it.
ALL_FILES = 'Allow access to all files'
ALL_FILES_ID = 'all-files'  # the testID of that page
ALL_FILES_OFF = 'Access is still off. Turn it on for Maglev to go on.'
FILES_BUTTON = re.compile(r'^(?:Files, (\d+) found|Found, (?:no|(\d+)) files?\b)')


def files_in(label):
    """The number of files the button's label says, or None for another label."""
    m = FILES_BUTTON.search(label)
    return m and int(m[1] or m[2] or 0)


class Phone:
    def __init__(self, out, adb='adb'):
        self.out, self.adb_path = out, adb
        self.shots = self.ids = 0
        self.api = 0
        self.steps = []
        self.last_dump = ''
        self.last_time = None
        self.logcat = None
        self.apk, self.code = None, None
        self.old_apk = None  # Maglev 1.7 as com.maglev.pr, for the scenario that updates over it
        self.logcat_path = os.path.join(out, 'logcat.txt')
        os.makedirs(os.path.join(out, 'screens'), exist_ok=True)

    # -- adb
    def adb(self, *args, timeout=60):
        """stdout as bytes; a command that fails or hangs answers with what it printed."""
        try:
            return subprocess.run([self.adb_path, *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout).stdout
        except subprocess.TimeoutExpired as e:
            self.step('adb %s took over %d s' % (' '.join(args)[:80], timeout))
            return e.stdout or b''

    def sh(self, command, timeout=60):
        return self.adb('shell', command, timeout=timeout).decode('utf-8', 'replace').replace('\r', '')

    def lost(self):
        """True once adb has had no working emulator for 30 seconds."""
        for turn in range(6):
            if self.adb('get-state', timeout=10).strip() == b'device' and self.sh('getprop sys.boot_completed', timeout=10).strip() == '1':
                return False
            if turn < 5:
                time.sleep(5)
        return True

    def step(self, text, **more):
        self.steps.append(dict({'at': time.strftime('%H:%M:%S'), 'step': text}, **more))
        print('   ', text, flush=True)

    def refuse_real_phone(self):
        serial = self.adb('get-serialno').decode().strip()
        if not re.fullmatch(r'emulator-\d+', serial):
            raise SystemExit('Not an emulator: %r. This script only runs on emulators.' % serial)
        said = [self.sh('getprop ' + p).strip() for p in ('ro.kernel.qemu', 'ro.boot.qemu', 'ro.hardware')]
        if '1' not in said[:2] and said[2] not in ('ranchu', 'goldfish'):
            raise SystemExit('The device does not say it is an emulator.')

    def set_up(self, apk):
        self.refuse_real_phone()
        self.api = int(self.sh('getprop ro.build.version.sdk').strip())
        self.start_logcat()
        for command in ('settings put global window_animation_scale 0', 'settings put global transition_animation_scale 0',
                        'settings put global animator_duration_scale 0', 'settings put global hide_error_dialogs 1', 'settings put system screen_off_timeout 1800000',
                        'svc power stayon true', 'input keyevent KEYCODE_WAKEUP', 'wm dismiss-keyguard'):
            self.sh(command)
        if apk:
            self.install(apk)
        if 'package:' + PKG not in self.sh('pm list packages ' + PKG).split():
            raise Failed(PKG + ' is not installed')
        self.all_files()
        self.apk = apk

    def install(self, apk, access=True):
        """Installs this APK, over the installed Maglev if there is one: its data stays. access: see all_files."""
        said = self.adb('install', '-r', apk, timeout=300).decode('utf-8', 'replace')
        if 'Success' not in said:
            raise Failed('adb install: ' + said.strip()[-300:])
        self.all_files(access)

    def all_files(self, give=True):
        """Gives or takes all files access, as the switch on Android's own page does. Android 10 and older have no such
        access, and a build that does not declare it takes no notice. Clearing data or installing anew takes it away, so
        it is given after both. Taking it away ends the running app."""
        if self.api < 30:
            return
        # The switch on Android's page sets the mode of the app's user id, which outranks the one of the package.
        for whose in ('', '--uid '):
            self.sh('appops set %s%s MANAGE_EXTERNAL_STORAGE %s' % (whose, PKG, 'allow' if give else 'default'))

    def pass_all_files(self):
        """Gives the access while the page that asks for it is up. Maglev looks again when it comes to the front."""
        self.shot('all files access asked')
        self.all_files()
        self.sh('input keyevent KEYCODE_HOME')
        self.launch()

    def past_all_files(self, then):
        """Waits for the text of the next screen, and answers the page about all files if it is in the way. True when
        it was."""
        first = self.see(re.compile('^(%s|%s)$' % (re.escape(ALL_FILES), re.escape(then))), 120)
        if not first.matches(ALL_FILES):
            return False
        if self.api < 30:
            raise Failed('Android %d asks for all files access, which it has not got' % self.api)
        self.pass_all_files()
        self.see(then, 60)
        return True

    def build_says(self, text):
        """True when the installed build has this text in its code. A control a build should have and does not show is a
        failure; one that came with a later build is not."""
        if self.code is None:
            if not self.apk:
                self.apk = os.path.join(self.out, 'installed.apk')
                self.adb('pull', self.sh('pm path ' + PKG).splitlines()[0].partition(':')[2], self.apk, timeout=180)
            with zipfile.ZipFile(self.apk) as z:
                code = z.read('assets/index.android.bundle')
            if b'Select several files' not in code:
                raise Failed('the texts of this build can not be read from its APK')
            self.code = code
        return text.encode() in self.code

    def start_logcat(self):
        if self.logcat:
            self.logcat.kill()
        with open(self.logcat_path, 'ab') as f:
            self.logcat = subprocess.Popen([self.adb_path, 'logcat', '-v', 'threadtime', '-b', 'main', '-b', 'system', '-b', 'crash'],
                                           stdout=f, stderr=subprocess.DEVNULL)

    def log_since(self, offset, words):
        with open(self.logcat_path, 'rb') as f:
            f.seek(offset)
            return words.encode() in f.read()

    def killed_with_play_services(self, offset):
        """The log line of Android stopping Maglev because Play services went away while Maglev had its fonts open. Play
        services does that when it updates itself soon after a first start, whatever the app does."""
        with open(self.logcat_path, 'rb') as f:
            f.seek(offset)
            said = re.search(rb'Killing \d+:%s/[^\n]*depends on provider com\.google\.android\.gms/[^\n]* in dying proc com\.google\.android\.gms[^\n]*' % re.escape(PKG.encode()), f.read())
        return said and said[0].decode('utf-8', 'replace').strip()

    def most_memory_since(self, offset):
        """The most Java memory Maglev still used after a collection, in MB. Phones allow an app 128 MB and up."""
        with open(self.logcat_path, 'rb') as f:
            f.seek(offset)
            return most_memory(f.read().decode('utf-8', 'replace'))

    def crashes_since(self, offset):
        """Lines that say Maglev itself crashed or hung. A process this script killed logs none of them."""
        with open(self.logcat_path, 'rb') as f:
            f.seek(offset)
            text = f.read().decode('utf-8', 'replace')
        return crash_lines(text)

    def save_hang(self, key):
        """Android's own record of a hang: what every thread was doing. Gives how many files were kept."""
        folder, count = os.path.join(self.out, 'anr-' + key), 0
        os.makedirs(folder, exist_ok=True)
        for name in self.sh('su 0 ls /data/anr').split():
            if re.match('anr|trace', name):
                with open(os.path.join(folder, re.sub(r'[^\w.-]+', '-', name)), 'wb') as f:
                    f.write(self.adb('exec-out', 'su', '0', 'cat', '/data/anr/' + name, timeout=120))
                count += 1
        return count

    # -- the screen
    def shot(self, label, data=None):
        """data: a PNG taken before, to keep instead of the screen now."""
        self.shots += 1
        name = '%03d-%s.png' % (self.shots, re.sub(r'[^A-Za-z0-9]+', '-', label).strip('-')[:50])
        data = data or self.adb('exec-out', 'screencap', '-p')
        with open(os.path.join(self.out, 'screens', name), 'wb') as f:
            f.write(data)
        return name

    def raw_screen(self, *command):
        """A raw screencap, or the one this command prints. Android 7.0 now and then hands over fewer bytes than the
        picture has, so one that is not whole is asked for again."""
        for _ in range(6):
            data = self.adb('exec-out', *(command or ('screencap',)))
            if raw_size(data)[2] in (12, 16):
                break
            self.step('a picture came with %d bytes, so it is read again' % len(data))
            time.sleep(0.5)
        return data

    def pixel(self, x, y, data=None):
        """Red, green and blue of one point of the screen, 0 to 255 each. data: a raw screencap taken before."""
        data = data or self.raw_screen()
        width, height, head = raw_size(data)
        if head not in (12, 16) or not (0 <= x < width and 0 <= y < height):
            raise Failed('no pixel at %d, %d: the picture has %d bytes for %d by %d' % (x, y, len(data), width, height))
        at = head + (y * width + x) * 4
        return tuple(data[at:at + 3])

    def nodes(self, heard=False):
        """What is on screen now, or None when uiautomator could not read it (never an old dump). heard: without what the
        app hides from a screen reader, which a plain dump lists too."""
        path = '/data/local/tmp/lane-ui.xml'
        self.last_dump = ''
        return self.read_dump(self.sh('rm -f %s; uiautomator dump %s %s >/dev/null 2>&1; cat %s' % (path, '--compressed' if heard else '', path, path), timeout=45))

    def tap_and_read(self, node, lead, label):
        """Taps and reads the screen in one go, for a message that is gone after 2.5 seconds. The reading starts first,
        lead seconds before the tap: it ends once nothing changed for a second, so a tap in that second puts the end
        about a second after the message shows. The picture is of the same moment."""
        path = '/data/local/tmp/lane-quick'
        before = self.shot('tap ' + label)
        raw = self.sh('rm -f {0}.xml {0}.png; uiautomator dump {0}.xml >/dev/null 2>&1 & sleep {1}; input tap {2} {3}; screencap -p {0}.png; wait; cat {0}.xml'
                      .format(path, lead, *node.middle), timeout=45)
        self.shot(label, self.adb('exec-out', 'cat', path + '.png'))
        self.step('tap for %s and read at once' % label, screen=before)
        return self.read_dump(raw) or []

    def read_dump(self, raw):
        at, end = raw.find('<hierarchy'), raw.rfind('</hierarchy>')
        if at < 0 or end < 0:
            return None
        self.last_dump = raw[at:end + len('</hierarchy>')]
        try:
            return [n for n in map(Node, ET.fromstring(self.last_dump).iter('node')) if n.shown]
        except ET.ParseError:
            return None

    def find(self, want, nodes=None, package=PKG, field=False):
        """The enabled control with this label: a clickable one first, the topmost (last drawn) of several. package None: any."""
        nodes = self.nodes() if nodes is None else nodes
        hits = [n for n in nodes or [] if n.enabled and package in (None, n.package) and n.matches(want) and (not field or 'EditText' in n.kind)]
        return (([n for n in hits if n.clickable] or hits) or [None])[-1]

    def wait(self, check, seconds, what, every=1.0):
        """The first true answer of check, or Failed once the time is up."""
        end = time.monotonic() + seconds
        while True:
            got = check()
            if got:
                return got
            if time.monotonic() >= end:
                raise Failed('no %s after %d s' % (what, seconds))
            time.sleep(every)

    def see(self, want, seconds=30):
        return self.wait(lambda: self.find(want), seconds, 'control or text %r on screen' % label_of(want))

    def offered(self, want, seconds):
        """The control if it shows up in time, else None."""
        try:
            return self.see(want, seconds)
        except Failed:
            return None

    def tap(self, want, seconds=25, field=False, package=PKG):
        end = time.monotonic() + seconds
        while True:
            node = self.find(want, field=field, package=package)
            if node:
                shot = self.shot('tap ' + label_of(want))
                self.sh('input tap %d %d' % node.middle)
                self.step('tap %r' % label_of(want), screen=shot)
                return node
            if time.monotonic() >= end:
                break
            time.sleep(0.5)
        if isinstance(want, str) and not field and package == PKG:
            shot = self.shot('press ' + want)
            said = self.action('press', {'button': want}, must=False)
            if said.get('ok'):
                self.step('%r pressed by action' % want, screen=shot)
                return None
            raise Failed('no %r to tap after %d s, and the press action said: %s' % (want, seconds, said.get('error')))
        raise Failed('no %r to tap after %d s' % (label_of(want), seconds))

    def allow(self, seconds=20):
        """The Allow button of Android's own permission dialog."""
        def button():
            return next((n for n in self.nodes() or [] if n.package != PKG and n.id.endswith('permission_allow_button')), None)
        node = self.wait(button, seconds, 'permission dialog')
        shot = self.shot('system allow')
        self.sh('input tap %d %d' % node.middle)
        self.step('allow in the system dialog', screen=shot)

    def type_into(self, label, text, clear=0):
        """Types text into a field, a few keys at a time, and reads each part back before the next. clear: characters to
        delete first. Android throws away a key that has waited 10 seconds for the app ("Dropped event because it is
        stale"), and a slow emulator can take over 0.1 s for each, so a whole link in one go lost its end."""
        typed, misses = '', 0
        self.focus(label)
        self.delete(clear)
        while typed != text:
            part = text[len(typed):len(typed) + KEYS_AT_ONCE]
            # `input` turns "%s" into a space, so the two characters go in one after the other.
            for keys in re.split('(?<=%)(?=s)', part):
                self.sh('input text ' + shlex.quote(keys))
            try:
                # Longer than those 10 seconds: after it, no key is still on its way.
                self.wait(lambda: self.held(label) == typed + part, 15, 'typed text')
                typed += part
                misses = 0
            except Failed:
                misses += 1
                held = self.held(label) or ''
                if misses == 3:
                    raise Failed('could not type into %r: it holds %r' % (label_of(label), held))
                self.step('the field holds %r, going on from the part that is right' % held)
                self.focus(label)
                typed = os.path.commonprefix([held, text])
                # An empty field reads as its hint; then this deletes nothing.
                self.delete(len(held) - len(typed))
        self.step('typed ' + text)

    def focus(self, label):
        """Puts the cursor into a field. The keyboard moves a sheet up while it opens, and a tap at the field's old place
        can land beside the sheet and close it. So wait until the field stays put, and don't tap one that already has the
        cursor."""
        last = [None]

        def still():
            node, before = self.find(label, field=True), last[0]
            last[0] = node and node.box
            return node if node and node.box == before else None
        # Two readings that agree; one reading alone can take 45 s on a busy emulator.
        node = self.wait(still, 120, 'field %r at rest' % label_of(label), every=0.3)
        if not node.focused:
            self.tap(label, field=True)

    def delete(self, count):
        """Deletes this many characters at the end of the field with the cursor."""
        if count:
            self.sh('input keyevent KEYCODE_MOVE_END')
        for at in range(0, count, KEYS_AT_ONCE):
            self.sh('input keyevent ' + ' '.join(['KEYCODE_DEL'] * min(KEYS_AT_ONCE, count - at)))
            self.nodes()  # reading the screen waits until the app is done with the keys

    def held(self, label):
        """The text in the field with the cursor, else in the one with this label; None when the screen can't be read."""
        nodes = self.nodes()
        if nodes is None:
            return None
        fields = [n for n in nodes if n.package == PKG and 'EditText' in n.kind]
        node = next((n for n in fields if n.focused), None) or self.find(label, fields, field=True)
        return node.text if node else None

    # -- the app
    def pid(self):
        return (self.sh('pidof ' + PKG).split() or [''])[0]

    def launch(self):
        """Opens Maglev and waits until it is in front. Android drops a start that comes while it still clears up a killed
        process, so it is asked again; a crash at the start is still found in the log."""
        for turn in range(3):
            said = self.sh('am start -W -n ' + MAIN, timeout=120)
            m = re.search(r'TotalTime: (\d+)', said)
            try:
                self.wait(lambda: self.pid() and self.front() == PKG, 20, 'Maglev in front', every=0.5)
            except Failed:
                self.step('Maglev did not come to the front, opening it again', screen=self.shot('not in front'))
                continue
            self.step('open Maglev' + (' (%s ms)' % m[1] if m else ''))
            return int(m[1]) if m else None
        raise Failed('Maglev did not come to the front after three starts')

    def fresh(self):
        """Maglev as after an install, so no scenario depends on what an earlier one left behind."""
        # Files of an earlier run would bring up "Open file, Keep both". Only names this script gives.
        self.sh('rm -f {0}/lane-* {0}/*/lane-*'.format(SAVE_DIR))
        self.clear()

    def clear(self, access=True):
        """Takes Maglev's data away, and gives all files access again unless access is False. Android's media store hears of that later: after a second, or most of a minute when the
        phone has just started. It then takes every file Maglev has made up to that moment from it, also the part of a
        download begun since, and Maglev may not open it any more. So nothing begins before that. From Android 14 on the
        media store writes a line when it is done; before that there is none to wait for."""
        log_from = os.path.getsize(self.logcat_path)
        said = self.sh('pm clear ' + PKG)
        if 'Success' not in said:
            raise Failed('pm clear: ' + said.strip()[-200:])
        self.all_files(access)
        if self.api < 34:
            return

        def done():
            with open(self.logcat_path, 'rb') as f:
                f.seek(log_from)
                return re.search(rb'media_grants for [^\n]*\b%s\b[^\n]*Package orphaned' % re.escape(PKG.encode()), f.read())
        try:
            self.wait(done, 120, 'line of the media store')
        except Failed:
            self.step('the media store said nothing about the data that was cleared')

    def front(self):
        """The package of the screen in front."""
        said = self.sh('dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity|ResumedActivity:"')
        return (re.findall(r'([A-Za-z0-9_.]+)/', said) or [''])[0]

    def reboot(self, just_before):
        """Restarts Android. Gives what just_before answered right before it, and the moment Android had shut down: what the
        server sends after that is a new process's."""
        self.shot('before reboot')
        held = just_before()
        self.adb('reboot', timeout=60)
        self.step('reboot')
        self.wait(lambda: self.sh('getprop sys.boot_completed', timeout=15).strip() != '1', 60, 'shutdown')
        down = time.time()
        self.adb('wait-for-device', timeout=240)
        self.wait(lambda: self.sh('getprop sys.boot_completed', timeout=15).strip() == '1', 300, 'finished start of Android', every=3)
        self.start_logcat()
        self.wait(lambda: 'package:' in self.sh('pm path ' + PKG), 60, 'answer from the package manager')
        self.sh('input keyevent KEYCODE_WAKEUP')
        self.sh('wm dismiss-keyguard')
        self.step('Android is up again')
        return held, down

    def kill(self, pid=None):
        """What Android does when it needs memory: the process ends at once, with nothing saved on the way out.
        With a pid nothing is done first, for a kill that has to land at one moment."""
        if not pid:
            pid = self.pid()
            if not pid:
                raise Failed('Maglev was not running, so it could not be killed')
            self.shot('before kill')
        self.sh('su 0 kill -9 ' + pid)
        self.wait(lambda: self.pid() != pid, 10, 'end of process ' + pid, every=0.3)
        self.step('killed process ' + pid)

    def action_line(self, name, args=None):
        """The id of a new action, and the command that asks Maglev for it."""
        self.ids += 1
        action_id = 'lane%d-%d' % (os.getpid(), self.ids)
        return action_id, ('am broadcast -a %s.DEBUG_ACTION -n %s/com.maglev.engine.debug.DebugActionReceiver --es action %s --es args %s --es id %s'
                           % (PKG, PKG, name, shlex.quote(json.dumps(args or {})), action_id))

    def debug_file(self, name):
        """What a file of the debug hooks holds now, or None. An app on Android 11 writes in its own folder past the file
        system that /sdcard is there. That one goes on giving the shell what it read the first time: an action that was read
        while it ran never became done, and each one took its whole wait. So Android 11 to 13, built the same way, are read
        below it. Android 14 and newer give the new text through /sdcard."""
        below = 30 <= self.api < 34
        return read_json(self.sh('%scat %s/%s 2>/dev/null' % ('su 0 ' if below else '', DEBUG_BELOW if below else DEBUG_DIR, name)))

    def answer(self, action_id):
        """What Maglev has said to an action so far: its status is running, then done. Empty before that."""
        return self.debug_file('action-%s.json' % action_id) or {}

    def action(self, name, args=None, must=True, seconds=110):
        action_id, line = self.action_line(name, args)
        self.sh(line)
        said = {}

        def done():
            nonlocal said
            said = self.answer(action_id)
            return said.get('status') == 'done'
        try:
            self.wait(done, seconds, 'answer to the action ' + name, every=0.3)
        except Failed as e:
            # Told here too: a caller that goes on without the answer would hide where the minutes went.
            self.step('%s; it said last: %s' % (e, said.get('status') or 'nothing'))
            said = {'ok': False, 'error': str(e)}
        if must and not said.get('ok'):
            raise Failed('action %s: %s' % (name, said.get('error')))
        return said

    def state(self):
        """The debug dump, or None when no new one came."""
        self.sh(ASK_DUMP)
        return self.new_dump()

    def new_dump(self):
        """The dump that was asked for just now."""
        end = time.monotonic() + 8
        while time.monotonic() < end:
            got = self.debug_file('state.json')
            if got and got.get('time') != self.last_time:
                self.last_time = got.get('time')
                return got
            time.sleep(0.3)
        return None

    def rows(self):
        t = (self.state() or {}).get('transfers') or {}
        downloads = t.get('downloads') or []
        # The dump of some builds has no byte counts for link downloads. Then they come from what Maglev saved.
        blank = [d for d in downloads if d.get('progressBytes') is None and d.get('state') != 'finished']
        records = self.records() if blank else {}
        for d in blank:
            d['progressBytes'], d['totalBytes'] = self.saved_position(d, records.get(d['id']) or {})
        return downloads + (t.get('torrents') or [])

    def records(self):
        """Maglev's own saved list of link downloads, by id."""
        got = read_json(self.sh('su 0 cat %s/maglev-downloads.json 2>/dev/null' % SESSION_DIR)) or {}
        return {r['id']: r for r in got.get('downloads') or []}

    def saved_position(self, row, record):
        """How many bytes a restart would go on from, and the size; None for a count nothing on disk proves."""
        size = record.get('size')
        if record.get('resumable'):
            side = read_json(self.sh('su 0 cat %s 2>/dev/null' % shlex.quote('%s/%s.maglev-dl.json' % (record.get('folder'), record.get('name')))))
            if side and side.get('segments'):
                return sum(min(s['pos'] - s['start'], s['end'] - s['start'] + 1) for s in side['segments']), size
        # The list is written at every change of state and otherwise every 30 seconds, so a running count in it is old.
        saved_paused = isinstance(record.get('state'), dict) and 'Paused' in record['state']
        return (record.get('held') if row['state'] == 'paused' and saved_paused else None), size

    def row(self, name=None, id=None):
        return next((d for d in self.rows() if (d.get('id') == id if id else d.get('name') == name)), None)

    def wait_row(self, check, seconds, what, **which):
        last = {}

        def look():
            nonlocal last
            last = self.row(**which) or {}
            return last if last and check(last) else None
        try:
            return self.wait(look, seconds, what, every=0.5)
        except Failed as e:
            raise Failed('%s; the download is now %s' % (e, brief(last)))

    def ready(self):
        """Maglev open on Transfers with first-run setup done, whatever ran before."""
        if not self.pid() or 'MainActivity' not in self.sh('dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity"'):
            self.launch()
        at_start = re.compile('^(Get started|Add a link or torrent|Transfers|%s)$' % ALL_FILES)
        first = self.see(at_start, 120)
        if first.matches(ALL_FILES):
            self.pass_all_files()
            first = self.see(at_start, 60)
        if first.matches('Get started'):
            if self.api <= 29:
                for p in ('READ', 'WRITE'):
                    self.sh('pm grant %s android.permission.%s_EXTERNAL_STORAGE' % (PKG, p))
            if self.api >= 33:
                self.sh('pm grant %s android.permission.POST_NOTIFICATIONS' % PKG)
            self.tap('Skip setup')
            self.past_all_files('Transfers')

    def add_link(self, url):
        """Hands the link over as a share does and presses Start on the Add a link screen."""
        self.share(url)
        self.tap('Start', 60)

    def share(self, url):
        self.sh(self.share_line(url))

    def share_line(self, url):
        return 'am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT %s -n %s' % (shlex.quote(url), MAIN)

    def open_page(self, url, files, route='/browse'):
        """Opens a page in Maglev's browser and waits until that page's Files list has found this many. route: /browser is
        the browser on top of the tabs, for when its own tab is hidden."""
        self.ids += 1
        self.action('open', {'route': route, 'params': {'url': url, 'open': 'lane%d' % self.ids}}, must=False)

        def loaded():
            # The button of the page before can still be on screen, so the dump has to name this page.
            b = (self.state() or {}).get('browser') or {}
            return b.get('pageUrl') == url and len(b.get('found') or []) >= files
        self.wait(loaded, 60, 'page with %d files' % files)

    def files_button(self):
        """The label of the button that opens the list of files, which was called Files and is Found since 1.8. A page with
        a playing video can keep uiautomator from reading the screen; then the label comes from the app's own list of
        buttons."""
        label = FILES_BUTTON

        def look():
            node = self.find(label)
            if node:
                return node.desc if label.search(node.desc) else node.text
            buttons = ((self.state() or {}).get('ui') or {}).get('buttons') or []
            return next((b for b in buttons if label.search(b)), None)
        return self.wait(look, 30, 'Files button')

    def listed_files(self):
        """The names of the rows on screen in the Files list."""
        names = [re.fullmatch('Remove (.+) from the list', n.desc) for n in self.nodes() or []]
        return [m[1] for m in names if m]

    def scroll_to(self, want, package, seconds=60):
        """Swipes up through a list until the label shows."""
        width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', self.sh('wm size')).groups())

        def look():
            nodes = self.nodes()
            node = self.find(want, nodes or [], package=package)
            if nodes and not node:
                self.sh('input swipe %d %d %d %d 400' % (width // 2, height * 7 // 10, width // 2, height * 4 // 10))
            return node
        return self.wait(look, seconds, '%r in %s' % (label_of(want), package))

    def webview(self):
        """Package and version of the WebView in use, as the log says it when an app loads one, or None."""
        got = re.findall(r'WebViewFactory[^\n]*?: Loading (\S+) version (\S+)', self.sh('logcat -d -s WebViewFactory'))
        return got[-1] if got else None

    def webview_marks_playing(self):
        """True when this image's WebView has the feature Maglev needs to know what a page plays, False when it has not,
        None when the script could not look."""
        got = self.webview()
        if got and re.match(r'\d+\.', got[1]) and int(got[1].split('.')[0]) <= 133:
            return False  # JS_INJECTION_IN_FRAME_AND_WORLD is not in the sources of WebView 133 yet
        path = re.search(r'path: (\S+)|\((com\S*webview), ', self.sh('dumpsys webviewupdate'))
        apk = path and self.sh('pm path ' + path[2]).splitlines() if path and path[2] else None
        apk = apk and apk[0].partition(':')[2]
        if not apk:
            return None
        said = self.sh('for d in $(unzip -l {0} | grep -oE "classes[0-9]*[.]dex"); do unzip -p {0} $d | grep -c -e JS_INJECTION_IN_FRAME_AND_WORLD; done'.format(shlex.quote(apk)))
        counts = [int(n) for n in said.split() if n.isdigit()]
        return any(counts) if counts else None

    def sizes(self, paths):
        """'size name' of each file, for the detail of a check."""
        return [self.sh('stat -c %s ' + shlex.quote(p)).strip() + ' ' + p.rsplit('/', 1)[1] for p in paths]

    def saved(self, name):
        # find reads [ ] * ? in a name as a pattern; the names here have none, except the * a caller puts there.
        return [p for p in self.sh('find %s -type f -name %s 2>/dev/null' % (SAVE_DIR, shlex.quote(name))).splitlines() if p.startswith('/')]

    def too_young(self, paths):
        """Of these files, the temp files of a position write that a kill cut short and that Maglev had to leave: it looks
        for them once, as it starts, and takes only those older than five minutes."""
        temps = [p for p in paths if re.search(r'\.maglev-dl\.json\.\d+\.\d+\.tmp$', p)]
        if not temps:
            return []
        now, up, stat = self.sh('date +%%s; su 0 cat /proc/uptime /proc/%s/stat' % self.pid()).strip().split('\n', 2)
        # Field 22 of stat, in hundredths of a second after Android's own start; the name in field 2 can hold spaces.
        started = int(now) - float(up.split()[0]) + int(stat.rpartition(')')[2].split()[19]) / 100
        return [p for p in temps if int(self.sh('stat -c %Y ' + shlex.quote(p))) > started - 5 * 60]

    def pull_sha(self, name, seconds=30):
        paths = self.wait(lambda: self.saved(name), seconds, 'file %s in %s' % (name, SAVE_DIR))
        if len(paths) != 1:
            raise Failed('several files named %s: %s' % (name, paths))
        here = os.path.join(self.out, 'pulled.bin')
        said = self.adb('pull', paths[0], here, timeout=180).decode('utf-8', 'replace').strip()
        if not os.path.exists(here):
            raise Failed('adb pull: ' + said[-200:])
        h = hashlib.sha256()
        with open(here, 'rb') as f:
            for part in iter(lambda: f.read(MB), b''):
                h.update(part)
        size = os.path.getsize(here)
        os.remove(here)
        self.step('pulled %s (%d bytes)' % (paths[0], size))
        return h.hexdigest(), size


def label_of(want):
    return want.pattern if hasattr(want, 'pattern') else want


def read_json(text):
    try:
        got = json.loads(text)
        return got if isinstance(got, dict) else None
    except ValueError:
        return None


def brief(row):
    return {k: row.get(k) for k in ('state', 'pausedBy', 'progressBytes', 'totalBytes', 'errorCode')} if row else 'not in the list'


class Run:
    """What one scenario gets: the phone, the server and a place for its checks."""

    def __init__(self, phone, server):
        self.phone, self.server = phone, server
        self.checks, self.notes = [], []
        self.left_out = False  # a part of it can't be done on this Android

    def check(self, ok, rule, detail=''):
        self.checks.append({'rule': rule, 'ok': bool(ok), 'detail': str(detail)})
        print('  ', 'ok  ' if ok else 'FAIL', rule, detail, flush=True)
        return ok

    def note(self, text):
        self.notes.append(text)
        print('   note', text, flush=True)

    def part(self, name, work, *args):
        """One part of a scenario. When it breaks, the failure is kept and the next part starts from a fresh app. A part
        this Android can't do leaves out only itself, and the scenario says so. A part Android itself cut short, with Play
        services, is done once more; what its first try had already found wrong stays."""
        p = self.phone
        for first in (True, False):
            since = os.path.getsize(p.logcat_path)
            try:
                work(self, *args)
            except Skipped as e:
                self.left_out = True
                self.note('%s, not tested: %s' % (name, e))
            except Lost:
                raise
            except Exception as e:
                killed = first and not p.lost() and p.killed_with_play_services(since)
                if killed:
                    self.note('%s, done once more, since Android stopped Maglev along with Play services: %s; the first try ended with: %s' % (name, killed, e))
                    p.sh('am force-stop ' + PKG)
                    continue
                self.broke(name, e)
            return

    def broke(self, name, e):
        p = self.phone
        if p.lost():
            raise Lost('the emulator went away during %s: %s' % (name, e))
        self.check(False, name + ' ran to its end', e if isinstance(e, Failed) else repr(e))
        if not isinstance(e, Failed):
            traceback.print_exc()
        file = os.path.join(p.out, 'failed-' + re.sub(r'[^A-Za-z0-9]+', '-', name))
        p.shot('failed ' + name)
        p.nodes()
        with open(file + '-ui.xml', 'w') as f:
            # Never the screen of an earlier step: that would show a page that is long gone.
            f.write(p.last_dump or '<!-- not read: uiautomator gave nothing for this screen, see the screenshot -->')
        with open(file + '-state.json', 'w') as f:
            json.dump(p.state(), f, indent=1)
        p.sh('am force-stop ' + PKG)

    def no_files(self, name, before):
        """Files that should have come did not. Keeps what tells why, before anything closes the app: Maglev's own rows,
        twice, since a row that waits for good looks like a slow one at first; what lies in the folder; and what the threads
        of the app wait for, with the random numbers Android has ready: encryption can wait for those without an end or an
        error on an old kernel, and then no log says a word."""
        p = self.phone
        p.shot('no files ' + name)

        def rows():
            t = (p.state() or {}).get('transfers')
            if not t:
                return 'no answer to the state dump'
            return 'engine %s, %s' % (t.get('engine') or t, [dict(brief(r), name=r.get('name')) for r in (t.get('downloads') or []) + (t.get('torrents') or [])])
        first, pool = rows(), []
        for _ in range(8):
            pool.append(p.sh('cat /proc/sys/kernel/random/entropy_avail').strip()[-60:])
            time.sleep(1)
        state = p.state() or {}
        self.note('%s: Maglev says %s, and 8 s later %s' % (name, first, rows()))
        self.note('%s: queues %s, network %s' % (name, state.get('queues'), state.get('network')))
        self.note('%s: new in the folder: %s' % (name, p.sizes(sorted(set(p.saved('*')) - before)) or 'nothing'))
        self.note('%s: kernel %s, bits of randomness ready: %s' % (name, p.sh('uname -r').strip()[-60:], ' '.join(pool)))
        pid = p.pid()
        # Per thread its name, the place in the kernel it sleeps at and the system call it is in.
        look = 'for t in /proc/%s/task/*; do echo "$(cat $t/comm) | $(cat $t/wchan) | $(cat $t/syscall)"; done' % pid
        file = os.path.join(p.out, 'no-files-' + re.sub(r'[^A-Za-z0-9]+', '-', name))
        with open(file + '-threads.txt', 'w') as f:
            f.write(p.sh('su 0 sh -c ' + shlex.quote(look)) if pid else 'Maglev is not running\n')
        with open(file + '-state.json', 'w') as f:
            json.dump(state, f, indent=1)

    def sent(self, served, count, seconds):
        """Waits until the server has sent this much of a file and gives its row. Only a moment to act at: the server
        counts every byte itself, whatever the app says about its progress."""
        self.phone.wait(lambda: served.sent_since(0) >= count, seconds, '%d bytes sent of %s' % (count, served.name), every=0.2)
        return self.phone.wait_row(lambda d: True, 20, served.name + ' in the list', name=served.name)

    def check_file(self, served, name=None):
        sha, size = self.phone.pull_sha(name or served.name)
        self.check(sha == served.sha256(), 'the saved %s has the server\'s SHA-256' % served.name, '%d of %d bytes, %s' % (size, served.size, sha[:16]))


# ---- scenarios

def first_run(run):
    """Start-up without a crash and first-run screens"""
    p = run.phone
    p.clear()
    ms = p.launch()
    p.see('Get started', 120)
    run.check(True, 'the first screen shows', 'cold start %s ms' % ms)
    pid = p.pid()
    walk_setup(run, False)
    p.shot('transfers after setup')
    run.check(p.pid() == pid, 'one process from the first screen to Transfers', '%s, then %s' % (pid, p.pid()))
    p.sh('am force-stop ' + PKG)
    p.launch()
    first = p.see(re.compile('^(Get started|Transfers)$'), 90)
    p.shot('second start')
    run.check(first.matches('Transfers'), 'the second start goes straight to Transfers')
    up = p.wait(lambda: ((p.state() or {}).get('transfers') or {}).get('engine') == 'up', 60, 'running engine in the state dump')
    run.check(up, 'the engine runs')
    run.part('reminders left alone', reminders_after_setup, False)
    run.part('reminders turned on', setup_with_reminders)


def walk_setup(run, remind):
    """Every page of first-run setup, from Get started to Transfers. remind: whether reminders are turned on there."""
    p = run.phone
    p.see('Download almost any link')
    p.tap('Get started')
    if p.api >= 33:
        p.past_all_files('Know when it is done')
        p.tap('Allow')
        p.allow()
    p.past_all_files('Download folder')
    setup_from_folder(run, remind)


def setup_from_folder(run, remind):
    """The pages of setup from the folder step on."""
    p = run.phone
    p.see('Download folder')
    p.tap('Use this folder')
    if p.api <= 29:
        p.allow()
    p.see('Keep running')
    p.tap('Skip')
    p.see('Download on mobile data?')
    p.tap('Continue')
    p.see('Want occasional reminders?')
    # Two buttons until 1.8, then a switch that starts off, above Continue.
    how = p.see(re.compile('^(Keep off|Occasional reminders)$'))
    if how.matches('Keep off'):
        p.tap('Turn on reminders' if remind else 'Keep off')
    else:
        switch = p.wait(lambda: switch_now(p, 'Occasional reminders'), 20, 'switch for reminders')
        run.check(not switch.checked, 'setup: the reminders switch is off at first')
        if remind:
            turn(p, 'Occasional reminders', True)
        p.shot('reminders ' + ('on' if remind else 'untouched'))
        p.tap('Continue')
    p.see('Transfers', 40)


def reminders_after_setup(run, on):
    """What setup saved, as Settings says it after a restart."""
    p = run.phone
    p.sh('am force-stop ' + PKG)
    p.ready()
    p.action('open', {'route': '/settings/notifications'}, must=False)
    run.check(the_switch(p, 'Reminders').checked == on, 'after setup %s reminders are %s' % (('with the switch turned on', 'on') if on else ('with Continue alone', 'off')))
    p.shot('reminders in Settings')


def setup_with_reminders(run):
    p = run.phone
    p.clear()
    p.launch()
    p.see('Get started', 120)
    walk_setup(run, True)
    reminders_after_setup(run, True)


def pause_kill_resume(run):
    """Link download, pause, kill the app, resume, hash"""
    for kind, how in (('ranges', {}), ('no-ranges', {'ranges': False}), ('cut-connections', {'drop': 40})):
        run.part(kind, one_pause_kill_resume, kind, how)


def one_pause_kill_resume(run, kind, how):
    p = run.phone
    # Slow enough that the pause lands long before the end, even when reading the screen takes 20 seconds.
    f = run.server.add('lane-b-%s.bin' % kind, 32 * MB, rate=700 * KB, **how)
    p.ready()
    p.add_link(run.server.url(f))
    run.sent(f, 4 * MB, 60)
    p.tap('Pause ' + f.name, 8)
    d = p.wait_row(lambda d: d['state'] == 'paused', 20, 'pause of ' + f.name, name=f.name)
    run.check(d['pausedBy'] == 'user', '%s: paused by you' % kind, brief(d))
    time.sleep(2)  # the last write of the position can come just after the pause
    held = p.row(name=f.name)['progressBytes'] or 0
    run.check(0 < held <= f.sent_since(0), '%s: it kept a position the server really reached' % kind, '%d kept, %d sent' % (held, f.sent_since(0)))
    p.kill()
    p.launch()
    p.see('Transfers', 90)
    d = p.wait_row(lambda d: True, 60, f.name + ' after the restart', name=f.name)
    run.check(d['state'] == 'paused', '%s: still paused after the kill' % kind, brief(d))
    if f.ranges:
        run.check((d['progressBytes'] or 0) >= held - MB, '%s: the kill lost no more than 1 MB' % kind, '%d, then %s' % (held, d['progressBytes']))
    resumed = time.time()
    f.rate = 6 * MB
    p.tap('Resume ' + f.name)
    p.wait_row(lambda d: d['state'] == 'finished', 150, 'finished ' + f.name, name=f.name)
    p.shot('finished ' + kind)
    run.check_file(f)
    if f.ranges:
        reached = f.reached_since(resumed)
        run.check(reached - (f.size - held) <= MB, '%s: went on from the saved position' % kind, '%d bytes asked for again of the %d kept' % (max(reached - (f.size - held), 0), held))
        twice, (lost, cuts) = f.sent_since(resumed) - reached, f.lost_to_cuts(resumed)
        run.check(twice - lost <= f.size // 4, '%s: its connections fetched little twice' % kind, '%d bytes sent twice, %d of them on their way at %d cuts' % (twice, lost, cuts))


def pause_after_start_over(run, f, download_id, started, seconds):
    """Pauses the new download, checks the position it kept, resumes it and checks the file."""
    p = run.phone
    # The download was waiting before Start over, and that wait must not count as the pause made here.
    p.wait(lambda: (p.row(id=download_id) or {}).get('state') not in (None, 'paused', 'needs_link'), 40, 'start of the new download', every=0.1)
    time.sleep(seconds)
    d = {}

    def paused():
        nonlocal d
        d = p.row(id=download_id) or {}
        if d.get('state') in ('paused', 'finished'):
            return True
        p.action('transfer', {'id': download_id, 'op': 'pause'}, must=False)
        return False
    p.wait(paused, 40, 'pause after Start over', every=0.2)
    if run.check(d['state'] == 'paused', 'paused after Start over', brief(d)):
        time.sleep(2)  # the last write of the position can come just after the pause
        sent, kept = f.sent_since(started), (p.row(id=download_id) or {}).get('progressBytes')
        # A position from before Start over is larger than anything the server has sent of the new file.
        run.check(kept is not None and kept <= sent, 'the kept position is the new file\'s', '%s kept, %d sent' % (kept, sent))
        p.shot('paused after start over')
        p.tap('Resume')
    f.rate = 6 * MB


def start_over_ignoring_ranges(run):
    """Start over, pause, resume on a server that ignores ranges"""
    # The new file answers slowly at first, so a pause lands both before its first byte and in the middle of it.
    for turn, seconds in enumerate((0, 1.5, 5), 1):
        run.part('new link, pause after %s s' % seconds, start_over_with_new_link, turn, seconds)
    run.part('same link', start_over_on_same_link)


def start_over_with_new_link(run, turn, seconds):
    """A paused download gets a link to another file."""
    p, s = run.phone, run.server
    old = s.add('lane-c-old-%d.bin' % turn, 30 * MB, ranges=False, rate=700 * KB)
    new = s.add('lane-c-new-%d.bin' % turn, 14 * MB, ranges=False, rate=900 * KB, delay=2)
    p.ready()
    p.add_link(s.url(old))
    d = run.sent(old, 5 * MB, 60)
    download_id = d['id']
    p.tap('Pause ' + old.name, 8)
    p.wait_row(lambda d: d['state'] == 'paused', 20, 'pause of ' + old.name, id=download_id)
    p.tap(re.compile('^%s, ' % re.escape(old.name)))
    p.tap(re.compile(r'^Link, .*Change the link\.$'))
    p.type_into('Paste a new link to the same file', s.url(new))
    p.sh('input keyevent KEYCODE_ENTER')
    over = p.see(re.compile('^Start over( with this link)?$'), 40)  # the short one since 1.8
    started = time.time()
    p.tap(over.text or over.desc)
    pause_after_start_over(run, new, download_id, started, seconds)
    d = p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished ' + new.name, id=download_id)
    run.check_file(new, d['name'])
    only_file_left(run, 'lane-c-*-%d*' % turn, d['name'])
    p.sh('input keyevent KEYCODE_BACK')


def start_over_on_same_link(run):
    """The connection breaks and the server then sends the whole file again with no length and no ETag: nothing proves
    the saved bytes, so the download waits and offers Start over on the link it has."""
    p, s = run.phone, run.server
    f = s.add('lane-c-unproven.bin', 7 * MB, rate=500 * KB)
    p.ready()
    p.add_link(s.url(f))
    d = run.sent(f, MB + MB // 2, 60)
    f.no_length = True
    f.cut()
    p.wait_row(lambda d: d['state'] == 'needs_link', 120, 'wait for a link', id=d['id'])
    p.tap(re.compile('^%s, ' % re.escape(f.name)))
    started = time.time()
    f.delay = 2
    p.tap('Start over')
    pause_after_start_over(run, f, d['id'], started, 1)
    end = p.wait_row(lambda d: d['state'] in ('finished', 'needs_link', 'error'), 90, 'finished ' + f.name, id=d['id'])
    if end['state'] == 'needs_link':
        run.note('after the resume it asked to start over once more')
        p.tap('Start over')
        p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished ' + f.name, id=d['id'])
    run.check_file(f)
    only_file_left(run, 'lane-c-unproven*', f.name)
    p.sh('input keyevent KEYCODE_BACK')


def only_file_left(run, pattern, name):
    left = run.phone.saved(pattern)
    run.check([t.rsplit('/', 1)[1] for t in left] == [name], 'nothing of the old file is left after Start over', '%s in the list, on disk %s' % (name, run.phone.sizes(left)))


def keep_both(run):
    """Same name twice with Keep both, killed during the finish"""
    p = run.phone
    first = run.server.add('lane-d.bin', 3 * MB, folder='first/')
    p.ready()
    p.add_link(run.server.url(first))
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished first file', name=first.name)
    run.check_file(first)
    for turn, seconds in enumerate((0, 0.15, 0.4), 1):
        run.part('kill %s s after the last byte' % seconds, kill_in_the_finish, turn, seconds, first)
    run.part('old temp files', old_temps_go)


def old_temps_go(run):
    """What a kill left behind and the next start found too young is made old: the start after that has to remove it."""
    p = run.phone
    temps = lambda: p.saved('*.maglev-dl.json.*.tmp')
    left = temps()
    if not left:
        run.note('no kill left a temp file behind')
        return
    p.sh('am force-stop ' + PKG)
    for path in left:
        p.sh('su 0 touch -t 202001010000 ' + shlex.quote(path))
    if any(int(p.sh('stat -c %Y ' + shlex.quote(path))) > 1600000000 for path in left):
        run.note('this Android does not let the script make a file old, so nobody saw Maglev remove %s' % left)
        return
    p.launch()
    try:
        p.wait(lambda: not temps(), 60, 'folder without old temp files')
    except Failed:
        pass
    run.check(not temps(), 'a start removes temp files older than five minutes', '%s, then %s' % (left, temps()))


def kill_in_the_finish(run, turn, seconds, first):
    p = run.phone
    f = run.server.add('lane-d.bin', 10 * MB, folder='copy%d/' % turn, rate=MB)
    p.ready()
    before, old = {d['id'] for d in p.rows()}, set(p.saved('*lane-d*'))
    p.share(run.server.url(f))
    added = lambda: next((d for d in p.rows() if d['id'] not in before), None)
    row = None
    for again in range(3):
        p.tap('Keep both', 60)
        try:
            row = p.wait(added, 8, 'second download')
            break
        except Failed:
            if again == 2 or not p.find('Keep both'):
                raise
            run.note('turn %d: a tap on Keep both did nothing, tapping it again' % turn)
    pid = p.pid()
    p.wait(lambda: f.sent_since(0) >= f.size, 60, 'last byte sent', every=0.02)
    time.sleep(seconds)
    p.kill(pid)
    p.launch()
    p.see('Transfers', 90)
    d = p.wait_row(lambda d: True, 60, 'second download after the restart', id=row['id'])
    run.note('turn %d: %s right after the kill' % (turn, d['state']))
    if d['state'] in ('paused', 'error'):
        p.action('transfer', {'id': row['id'], 'op': 'resume' if d['state'] == 'paused' else 'retry'}, must=False)
    d = p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished second file', id=row['id'])
    run.check(d['name'] != first.name, 'the second file got a name of its own', d['name'])
    run.check_file(f, d['name'])
    run.check_file(first)
    new = [t for t in p.saved('*lane-d*') if t not in old]
    young = p.too_young(new)
    if young:
        run.note('turn %d: the kill cut a position write short, its temp file is too young to be removed: %s' % (turn, p.sizes(young)))
        new = [t for t in new if t not in young]
    run.check([t.rsplit('/', 1)[1] for t in new] == [d['name']], 'this turn left one new file, the one in the list', '%s in the list, on disk %s' % (d['name'], p.sizes(new)))
    twice = f.sent_since(0) - f.size
    # Not a fault by itself: a small file can be whole before its position was ever saved. A copy left behind is, above.
    if twice > 4 * MB:
        run.note('turn %d: after the kill the server had to send %d bytes again' % (turn, twice))


def reboot_in_the_middle(run):
    """Reboot in the middle of a download"""
    p = run.phone
    f = run.server.add('lane-e.bin', 60 * MB, rate=800 * KB)
    p.ready()
    p.add_link(run.server.url(f))
    run.sent(f, 8 * MB, 60)
    # Counted before the restart: the server goes on writing for the dead phone until its buffers are full.
    before, down = p.reboot(lambda: f.sent_since(0))
    f.rate = 6 * MB
    try:
        p.wait(p.pid, 60, 'Maglev process')
        run.note('Android started Maglev by itself after the reboot')
    except Failed:
        run.note('Maglev did not run until it was opened')
    p.launch()
    p.see('Transfers', 120)
    d = p.wait_row(lambda d: True, 60, f.name + ' after the reboot', name=f.name)
    run.note('state after the reboot: %s' % d['state'])
    if d['state'] == 'paused':
        p.tap('Resume ' + f.name)
    p.wait_row(lambda d: d['state'] == 'finished', 150, 'finished ' + f.name, name=f.name)
    run.check_file(f)
    reached = f.reached_since(down)
    again, twice = reached - (f.size - before), f.sent_since(down) - reached
    run.check(again <= 4 * MB, 'went on from the saved position', '%d bytes asked for again of the %d sent before' % (max(again, 0), before))
    run.check(twice <= f.size // 4, 'its connections fetched little twice', '%d bytes sent twice after the restart' % twice)


def open_folder(run):
    """Open folder shows the file in another app"""
    p = run.phone
    f = run.server.add('lane-f.bin', MB)
    p.ready()
    p.add_link(run.server.url(f))
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    p.tap(re.compile('^%s, ' % re.escape(f.name)))
    p.tap('Open folder')
    other = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 20, 'other app in front')
    run.check(True, 'another app opened', other)
    if p.api >= 29:
        run.check(p.scroll_to(re.compile(re.escape(f.name)), other), 'it lists the file')
    else:
        # Before Android 10 Maglev opens the Downloads list, which only shows what Android itself downloaded.
        run.note('this Android opens Downloads, not the folder')
    p.shot('open folder')
    p.sh('input keyevent KEYCODE_BACK')
    p.launch()
    run.check(p.offered('Open folder', 30) or p.offered('Transfers', 10), 'Maglev is still there after it')


def card_folder(p):
    """Picks the folder Lane on the card in Android's own picker."""
    p.action('open', {'route': '/settings/storage'})
    p.tap('Change folder')
    picker = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 20, 'folder picker')
    lane = re.compile('^Lane$')
    if not p.find(lane, package=picker):
        p.tap(re.compile('^Show roots$'), package=picker)
        p.tap(re.compile(r'(?i)virtual|sd ?card'), package=picker)
    if p.api >= 30:
        up_and_in(p, lane, picker)
    else:
        p.tap(lane, package=picker)
    use_folder(p, picker, lane)


def up_and_in(p, lane, picker):
    """Opens the folder lane. Android doesn't let an app have the top of a storage, so there the button that takes a folder
    is grey. When the picker of Android 11 opens in the folder that was picked last, it shows no such button at all, until
    one goes up and in again."""
    use, top = re.compile(r'(?i)^use this folder$'), re.compile(r'^(Alarms|Podcasts|Ringtones)$')
    inside = lambda: p.find(use, package=picker)
    if not p.find(top, package=picker) and not inside():
        up = [p.sh('getprop ro.product.model').strip(), p.sh('settings get global device_name').strip(), 'Internal storage', 'Virtual SD card']
        press_until(p, re.compile('^(%s)$' % '|'.join(map(re.escape, filter(None, up)))), picker, lambda: p.find(top, package=picker))
    if not inside():
        press_until(p, lane, picker, inside)


def press_until(p, want, picker, done, tries=4):
    """Presses an item of the picker's list until the picker answers. done tells that it did. Android 11's "input" doesn't
    say that its touch comes from a finger, and the list of the picker ignores such a touch
    (https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/a2df5515961191378792f55b6c8c7e08f28e21f6). There
    the emulator presses its own touchscreen."""
    for n in range(tries):
        node = p.wait(lambda: p.find(want, package=picker), 25, label_of(want) + ' in the picker')
        shot = p.shot('press ' + label_of(want))
        if p.api == 30:
            p.adb('emu', 'event', 'mouse', str(node.middle[0]), str(node.middle[1]), '0', '1')
            time.sleep(0.1)
            p.adb('emu', 'event', 'mouse', str(node.middle[0]), str(node.middle[1]), '0', '0')
        else:
            p.sh('input swipe %d %d %d %d 90' % (node.middle * 2))
        p.step('press %r in the picker, try %d' % (label_of(want), n + 1), screen=shot)
        try:
            return p.wait(done, 8, 'an answer of the picker')
        except Failed:
            pass
    raise Failed('the picker ignored %r %d times' % (label_of(want), tries))


def use_folder(p, picker, lane):
    """The picker is about to show the folder lane: takes it, and allows Maglev to use it."""
    use = re.compile(r'(?i)^(use this folder|select|allow access.*)$')
    try:
        p.wait(lambda: p.find(use, package=picker), 10, 'the button that picks this folder')
    except Failed:
        # The second time the picker opens inside Lane, and before Android 11 a tap on its title opens a list of the
        # folders above it: Lane is in that list too.
        p.tap(lane, package=picker)
    p.tap(use, package=picker)
    if p.api >= 29:
        p.tap(re.compile('(?i)^allow$'), package=None)
    p.wait(lambda: p.front() == PKG, 20, 'return to Maglev')


@contextlib.contextmanager
def a_card(run):
    """Puts a virtual SD card with a folder Lane in the phone; gives its volume and its name under /storage."""
    p = run.phone
    if 'set-virtual-disk' not in p.sh('sm 2>&1'):
        raise Skipped('this Android has no virtual SD card')
    # Android's own virtual card is 512 MB and Maglev keeps 500 MB of a card free, so nothing would fit. Android uses
    # an image that is already there; a sparse one takes no room.
    p.sh('su 0 sh -c %s' % shlex.quote('test -e {0} || truncate -s 2G {0}; chmod 600 {0}; restorecon {0}'.format('/data/misc/vold/virtual_disk')))
    p.sh('sm set-virtual-disk true')
    try:
        disk = p.wait(lambda: p.sh('sm list-disks').split(), 30, 'virtual disk')[0]
        p.sh('sm partition %s public' % disk, timeout=120)
        volume = p.wait(lambda: re.search(r'(public:\S+) mounted (\S+)', p.sh('sm list-volumes public')), 60, 'mounted card')
        name, uuid = volume[1], volume[2]
        p.sh('su 0 mkdir -p /mnt/media_rw/%s/Lane' % uuid)
        room = re.findall(r'\s(\d+)\s+\d+%', p.sh('su 0 df -k /mnt/media_rw/' + uuid))
        p.step('card %s at %s, %s KB free' % (name, uuid, room[-1] if room else '?'))
        if not room or int(room[-1]) < 1000 * KB:
            raise Skipped('the virtual card has %s KB free, too little beside the 500 MB Maglev keeps free' % (room[-1] if room else 'an unknown number of'))
        yield name, uuid
    finally:
        p.sh('sm set-virtual-disk false')


def sd_card(run):
    """Save to an SD card, pull it out, put it back"""
    with a_card(run) as (name, uuid):
        run.part('card', on_the_card, name, uuid)
        run.part('card gone before the link', link_without_the_card, name)


def on_the_card(run, volume, uuid):
    p = run.phone

    def card_sha(f):
        said = p.sh('su 0 sh -c %s' % shlex.quote('sha256sum "$(find /mnt/media_rw/%s/Lane -type f -name %s | head -n 1)"' % (uuid, f.name)))
        return said.split()[0] if said.split() else ''

    def on_card(f):
        run.check(p.wait(lambda: card_sha(f) == f.sha256(), 120, f.name + ' whole on the card', every=3), '%s on the card has the server\'s SHA-256' % f.name)
    p.ready()
    card_folder(p)
    f = run.server.add('lane-g-in.bin', 12 * MB, rate=6 * MB)
    p.add_link(run.server.url(f))
    p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished ' + f.name, name=f.name)
    on_card(f)
    f = run.server.add('lane-g-pulled.bin', 24 * MB, rate=1200 * KB)
    p.ready()
    p.add_link(run.server.url(f))
    run.sent(f, 5 * MB, 60)
    pid = p.pid()
    p.sh('sm unmount ' + volume, timeout=90)
    p.step('card pulled')
    f.rate = 6 * MB
    time.sleep(20)  # long enough for the download to end, or stop, with no card
    p.shot('card gone')
    if p.pid() != pid:
        # Android ends every app that has a file open on a card that goes out. The person opens Maglev again.
        run.note('Android closed Maglev with the card')
        p.ready()
        time.sleep(5)
        p.shot('opened with the card gone')
    d = p.row(name=f.name)
    run.note('with the card out: %s' % brief(d))
    run.check(d and card_sha(f) != f.sha256(), 'the download stays in the list with the card out')
    run.check(not d or d.get('errorCode') != 'ALL_FILES_ACCESS_OFF', 'a missing card is not called a missing access', brief(d))
    p.sh('sm mount ' + volume, timeout=90)
    p.step('card back')
    d = p.row(name=f.name)
    if d and d['state'] in ('paused', 'error'):
        p.action('transfer', {'id': d['id'], 'op': 'resume' if d['state'] == 'paused' else 'retry'}, must=False)
    on_card(f)


def link_without_the_card(run, volume):
    """The default folder is on a card that is not there, and a small link is added. The phone itself has room, so the
    download may wait for the card or go elsewhere, but it must not say that the storage is full."""
    p = run.phone
    p.fresh()
    p.ready()
    if volume not in [v.split()[0] for v in p.sh('sm list-volumes public').splitlines() if ' mounted ' in v]:
        p.sh('sm mount ' + volume, timeout=90)
    card_folder(p)
    p.sh('sm unmount ' + volume, timeout=90)
    p.step('card pulled')
    f = run.server.add('lane-g-no-card.bin', MB)
    p.add_link(run.server.url(f))
    d = p.wait_row(lambda d: d['state'] in ('paused', 'error', 'finished'), 60, 'end or stop of ' + f.name, name=f.name)
    time.sleep(3)
    state = p.state() or {}
    p.shot('link with the card gone')
    said = ['%s: %s' % (n.get('title'), n.get('text')) for n in state.get('notifications') or [] if isinstance(n, dict)]
    run.note('with the card gone: %s, notifications %s' % (brief(d), said))
    run.check(d['pausedBy'] != 'storage_full', 'a missing card is not called full storage', brief(d))
    run.check(not any('almost full' in s for s in said), 'no notification says the phone is almost full', said)


def large_text(run):
    """Dialogs at 320 dp and 200 percent text"""
    p = run.phone
    p.ready()  # first-run setup at the phone's own size, where its buttons need no scrolling
    width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
    p.sh('wm density %d' % (width // 2))
    p.sh('settings put system font_scale 2.0')
    try:
        p.sh('am force-stop ' + PKG)
        for name, work in (('Stop Maglev', stop_dialog), ('torrent folder', torrent_folder_dialog), ('batch', batch_sheet), ('notice', small_notice)):
            p.sh('am force-stop ' + PKG)  # a sheet or page of the part before would be in the way
            run.part(name, work)
        p.sh('am force-stop ' + PKG)
        run.part('Files in landscape', files_in_landscape)
    finally:
        p.sh('wm density reset')
        p.sh('wm size reset')
        p.sh('settings put system font_scale 1.0')
        p.sh('am force-stop ' + PKG)


def fits(run, what, labels):
    """A screenshot, and every label on it whole inside the screen. Cut-off words still need an eye on the picture."""
    p = run.phone
    nodes = []

    def all_there():
        nonlocal nodes
        nodes = p.nodes() or []
        return all(p.find(want, nodes) for want in labels)
    p.wait(all_there, 30, 'screen with %s' % ', '.join(map(label_of, labels)))
    p.shot('320dp ' + what)
    right, low = max(n.box[2] for n in nodes), max(n.box[3] for n in nodes)
    for want in labels:
        n = p.find(want, nodes)
        ok = n and n.box[0] >= 0 and n.box[1] >= 0 and n.box[2] <= right and n.box[3] <= low
        run.check(ok, '%s: %s is on the screen' % (what, label_of(want)), n.box if n else 'not found')


def stop_dialog(run):
    p = run.phone
    p.ready()
    p.action('open', {'route': '/settings'})
    p.action('press', {'button': 'Stop Maglev'})
    fits(run, 'Stop Maglev', ['Stop Maglev?', 'Stop', 'Cancel'])
    p.tap('Cancel')


def torrent_folder_dialog(run):
    """The question a torrent asks when its folder already has a file of its name and size with other bytes in it. Since
    Android 11 Maglev can't open another app's file, so it asks at once; before that it checks the file first."""
    p = run.phone
    body = file_bytes('lane-h', 0, MB)
    here = os.path.join(p.out, 'lane-h.bin')
    with open(here, 'wb') as f:
        f.write(file_bytes('lane-h-other', 0, MB))
    # Maglev sorts by type: a .bin file goes to Other.
    p.sh('mkdir -p %s/Other' % SAVE_DIR)
    p.adb('push', here, SAVE_DIR + '/Other/lane-h.bin')
    os.remove(here)
    run.server.pages['/t/lane-h.torrent'] = ('application/x-bittorrent', torrent('lane-h.bin', body, [run.server.base + '/announce-h']))
    p.ready()
    p.action('add_torrent', {'source': run.server.base + '/t/lane-h.torrent'}, must=False)
    row = p.wait_row(lambda d: True, 40, 'torrent in the list', name='lane-h.bin')
    if not p.offered('New folder', 20):
        p.action('open', {'route': '/torrent/' + row['id']})
    p.see('New folder')
    fits(run, 'torrent folder', ['New folder', 'Skip them', 'Replace'] if p.find('Skip them') else ['New folder', 'Not now'])
    p.sh('input keyevent KEYCODE_BACK')


def batch_sheet(run):
    p, s = run.phone, run.server
    names = ['lane-h-%d.zip' % n for n in range(1, 6)] + ['lane-h-app.apk']
    links = ''.join('<p><a href="%s">%s</a></p>' % (s.url(s.add(n, 2 * MB)), n) for n in names)
    s.pages['/batch.html'] = ('text/html', ('<!doctype html><title>Lane</title>' + links).encode())
    p.ready()
    open_files(run, '/batch.html', 6)
    select_files(p)
    p.tap('Select all')
    p.tap(re.compile(r'^Download \(\d+\)$'))
    fits(run, 'batch', [re.compile(r'^Download \d+ files$'), 'Start', 'Cancel'])
    p.tap('Cancel')


def files_in_landscape(run):
    """The Files list in landscape at 200 percent text: the title and the buttons must leave room for a whole row. Maglev
    is portrait only on phones. Android 16 ignores that on a large screen, so this makes the screen a small tablet."""
    p, s = run.phone, run.server
    if p.api < 36:
        run.note('Maglev is portrait only on this Android, so there is no landscape to look at')
        return
    served = [s.add('lane-h-wide-%d.zip' % n, (n + 1) * MB) for n in range(1, 9)]
    link_page(s, '/wide.html', served)
    p.sh('wm size 1920x1200')
    p.sh('wm density 320')
    plain_start(p)
    open_files(run, '/wide.html', len(served))

    def rows():
        return [n for n in p.nodes() or [] if n.desc.startswith('lane-h-wide-')]
    p.wait(rows, 30, 'rows in Files')
    time.sleep(2)
    p.shot('200 percent landscape Files')
    seen = rows()
    # A row holds two lines of text and its padding: 72 dp or more at this text size. One that is cut off is lower.
    whole = [n for n in seen if n.box[3] - n.box[1] >= 72 * 2]
    run.check(whole, 'landscape at 200 percent text: Files shows a whole row', '%d whole of %d on screen: %s' % (len(whole), len(seen), [n.box for n in seen]))


def small_notice(run):
    p = run.phone
    f = run.server.add('lane-h-notice.bin', MB)
    p.ready()
    p.add_link(run.server.url(f))
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    p.tap(re.compile('^%s, ' % re.escape(f.name)))
    link = re.compile(r'^Link, .*Copies the link\.$')
    p.scroll_to(link, PKG, 90)
    # It shows for about as long as reading the screen takes, so copy again until one reading has it.
    for lead in (0.3, 0.6, 0, 0.9, 0.3, 0.6):
        nodes = p.tap_and_read(p.see(link), lead, '320dp notice')
        n = p.find(re.compile('^Link copied'), nodes)
        if n:
            right, low = max(o.box[2] for o in nodes), max(o.box[3] for o in nodes)
            run.check(n.box[0] >= 0 and n.box[2] <= right and n.box[3] <= low, 'notice: Link copied is on the screen', n.box)
            return
        time.sleep(3)
    run.note('Link copied was never on screen while it was read: look at the pictures "320dp notice"')


def ffprobe(path):
    said = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', path], stdout=subprocess.PIPE).stdout
    got = read_json(said.decode('utf-8', 'replace')) or {}
    return sorted(s['codec_type'] for s in got.get('streams', [])), float((got.get('format') or {}).get('duration') or 0)


def make_media(out):
    """A 12 second clip and the same as HLS, made here so nothing is fetched from a site."""
    folder = os.path.join(out, 'media')
    os.makedirs(folder, exist_ok=True)
    source = ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=12', '-f', 'lavfi', '-i', 'sine=duration=12',
              '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '45', '-c:a', 'aac']
    subprocess.run(source + ['-movflags', '+faststart', os.path.join(folder, 'lane-clip.mp4')], check=True)
    subprocess.run(source + ['-f', 'hls', '-hls_time', '3', '-hls_playlist_type', 'vod', '-hls_segment_filename', os.path.join(folder, 'part%d.ts'), os.path.join(folder, 'lane-film.m3u8')], check=True)
    return folder


def live_list(parts):
    """A live playlist: three segments that move on every three seconds."""
    now = int(time.time() / 3)
    lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:4', '#EXT-X-MEDIA-SEQUENCE:%d' % now, '#EXT-X-DISCONTINUITY-SEQUENCE:%d' % (now // parts)]
    for n in range(now, now + 3):
        if n % parts == 0 and n > now:
            lines.append('#EXT-X-DISCONTINUITY')
        lines += ['#EXTINF:3.0,', '/m/part%d.ts' % (n % parts)]
    return ('\n'.join(lines) + '\n').encode()


def read_file(*path):
    with open(os.path.join(*path), 'rb') as f:
        return f.read()


def serve_media(run):
    """The clip as /f/lane-clip.mp4 and as HLS, and one page for each way to play it. One video a page: an emulator without
    a graphics card can go down under two."""
    p, s = run.phone, run.server
    folder = make_media(p.out)
    data = read_file(folder, 'lane-clip.mp4')
    clip = s.add('lane-clip.mp4', len(data), data=data, kind='video/mp4')
    parts = [n for n in os.listdir(folder) if n.endswith('.ts')]
    for name in parts:
        s.pages['/m/' + name] = ('video/mp2t', read_file(folder, name))
    s.pages['/m/lane-film.m3u8'] = ('application/vnd.apple.mpegurl', read_file(folder, 'lane-film.m3u8'))
    s.pages['/m/live.m3u8'] = ('application/vnd.apple.mpegurl', lambda: live_list(len(parts)))
    for name, src in (('film', s.url(clip)), ('stream', '/m/lane-film.m3u8'), ('live', '/m/live.m3u8')):
        video = '<video src="%s" autoplay muted loop playsinline controls width="300"></video>' % src
        s.pages['/%s.html' % name] = ('text/html', ('<!doctype html><title>Lane %s</title>%s' % (name, video)).encode())
    return clip


def link_page(server, path, served):
    links = ''.join('<p><a href="%s">%s</a></p>' % (server.url(f), f.name) for f in served)
    server.pages[path] = ('text/html', (
        # Dark, also where WebView does not darken pages: against white the smooth edge of the round button has the grey of its number.
        '<!doctype html><title>Lane files</title><style>body{background:#000;color:#eee}a{color:#8cf}</style>' + links).encode())


def plain_start(p):
    """A newly started Maglev, so no open sheet of an earlier part is in the way, that names files as the server does and
    lists small ones too."""
    p.sh('am force-stop ' + PKG)
    p.ready()
    for key in ('nameFilesAfterPage', 'hideSmallFiles'):
        p.action('set_setting', {'key': 'browser.' + key, 'value': False})


def open_files(run, page, count):
    p = run.phone
    p.open_page(run.server.base + page, count)
    p.tap(p.files_button())


def select_files(p):
    """Turns on selecting in the Files list, with every file listed: some builds open the list on the videos alone, and
    offer Select only for a type with two files or more."""
    every = re.compile(r'^All, \d+( files?)?$')

    def look():
        nodes = p.nodes() or []
        return p.find(every, nodes) or p.find('Select several files', nodes)
    if p.wait(look, 40, 'chip All or button Select several files').matches(every):
        p.tap(every)
    p.tap('Select several files')


def browser_media(run):
    """Browser Files list: rename in a batch"""
    run.part('batch', rename_in_a_batch, serve_media(run))


def video_pages(run):
    """Pages that play a video: an HLS video, a live stream, the playing mark"""
    # An emulator can go down on such a page, so run_all puts this last. The plain film page is where it happens most.
    clip = serve_media(run)
    for name, work in (('stream', hls_video), ('live', live_stream), ('playing', playing_mark)):
        run.part(name, on_a_video_page, work, clip)


def on_a_video_page(run, work, clip):
    """Android 8.1's own image has a WebView from 2017 whose page process dies on a playing video. Maglev says so and
    lives on; what the page would have shown can't be tested there. On any newer Android a dead page is a failure."""
    p = run.phone
    log_from = os.path.getsize(p.logcat_path)
    try:
        work(run, clip)
    except Failed:
        with open(p.logcat_path, 'rb') as f:
            f.seek(log_from)
            died = re.search(rb'Renderer process \(\d+\) crash detected', f.read())  # with the process id in the middle
        if p.api > 27 or not died:
            raise
        version = re.findall(r'versionName=(\S+)', p.sh('dumpsys package com.android.webview')) or ['?']
        raise Skipped('the page process of this image\'s WebView %s died on a playing video' % version[0])


def rename_in_a_batch(run, clip):
    p, s = run.phone, run.server
    other = s.add('lane-second.zip', 3 * MB)
    link_page(s, '/batch-i.html', [clip, other])
    plain_start(p)
    known = {d['id'] for d in p.rows()}
    open_files(run, '/batch-i.html', 2)
    select_files(p)
    p.tap('Select all')
    p.tap('Download (2)')
    p.tap('Rename lane-clip.mp4')
    p.type_into('File name for lane-clip.mp4', 'lane-renamed.mp4', clear=len('lane-clip.mp4') + 2)
    p.sh('input keyevent KEYCODE_ENTER')
    p.shot('renamed in the batch')
    p.tap('Start')
    p.wait(lambda: len([d for d in p.rows() if d['id'] not in known and d['state'] == 'finished']) == 2, 90, 'two finished files')
    run.check_file(clip, 'lane-renamed.mp4')
    run.check_file(other)


def playing_mark(run, clip):
    p = run.phone
    plain_start(p)
    open_files(run, '/film.html', 1)
    if p.webview_marks_playing() is False:
        run.note('this image\'s WebView can\'t tell Maglev what a page plays, so no file can be marked')
        run.check(p.wait(p.listed_files, 30, 'row in Files'), 'the playing file is listed')
        return
    p.see(re.compile(r'^lane-clip\.mp4, .*\bPlaying\b'))
    picture(run, 'playing-mark', 'the mark on the file the page is playing')
    run.check(True, 'the playing file is marked')


def hls_video(run, clip):
    """A stream is saved from its own sheet, never in a batch."""
    p = run.phone
    plain_start(p)
    known = {d['id'] for d in p.rows()}
    open_files(run, '/stream.html', 1)
    name = p.wait(p.listed_files, 30, 'row in Files')[0]
    p.tap(re.compile('^%s, ' % re.escape(name)))
    p.tap('Start', 60)
    stream = p.wait(lambda: next((d for d in p.rows() if d['id'] not in known and d['state'] == 'finished'), None), 120, 'finished HLS video')
    where = p.wait(lambda: p.saved(stream['name']), 30, 'saved HLS video')
    here = os.path.join(p.out, 'hls-result')
    p.adb('pull', where[0], here, timeout=120)
    kinds, length = ffprobe(here)
    run.check(kinds == ['audio', 'video'] and abs(length - 12) < 1, 'the HLS video has picture, sound and its 12 seconds', '%s, %.1f s' % (kinds, length))


def live_stream(run, clip):
    p = run.phone
    plain_start(p)
    open_files(run, '/live.html', 1)
    run.check(p.wait(p.listed_files, 30, 'row in Files'), 'the live stream is listed')
    p.shot('live stream in Files')


# ---- pictures of new screens, at the phone's own size

def pictures(run):
    """Pictures of the Files list, the batch sheet and the small notice"""
    s = run.server
    kinds = ['zip', 'pdf', 'docx', 'iso', 'epub', 'rar']
    many = [s.add('lane-k-%02d.%s' % (n, kinds[n % len(kinds)]), (n % 9 + 2) * MB + n * 70 * KB) for n in range(1, 31)]
    for count in (0, 4, 30):
        link_page(s, '/files-%d.html' % count, many[:count])
        run.part('Files with %d' % count, picture_of_files, count)
    run.part('notice', notice_picture, many[0])


def picture(run, name, text, settle=1, data=None):
    """Keeps a picture under its own name, with a line in index.md that says what it shows. settle: seconds for a sheet
    that is still sliding in. data: a PNG taken before, to keep instead of the screen now."""
    p = run.phone
    time.sleep(0 if data else settle)
    folder = os.path.join(p.out, 'pictures')
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, name + '.png'), 'wb') as f:
        f.write(data or p.adb('exec-out', 'screencap', '-p'))
    with open(os.path.join(folder, 'index.md'), 'a') as f:
        f.write('- `%s.png`: %s (Android API %d)\n' % (name, text, p.api))
    p.step('picture ' + name)


def picture_of_files(run, count):
    p = run.phone
    plain_start(p)
    open_files(run, '/files-%d.html' % count, count)
    if not count:
        p.see(re.compile('^Scan again$|scan the page again'))
    else:
        p.wait(p.listed_files, 30, 'rows in Files')
        time.sleep(4)  # the sizes are looked up after the rows show
    picture(run, 'files-%d' % count, 'the Files list with %d files' % count)
    run.check(True, 'picture of the Files list with %d files' % count)
    if count == 30 and not p.build_says('Show files of unknown size'):  # a line only that sheet has
        run.note('no picture of the sort and filter sheet: this build has none for the Files list')
    elif count == 30:
        p.tap(re.compile('^Sort and filter'))
        p.see('Done')
        picture(run, 'sort-and-filter', 'the sort and filter sheet')
        p.tap('Done')
        run.check(True, 'picture of the sort and filter sheet')
    if count == 4:
        select_files(p)
        p.see('Select all')
        for name in p.wait(lambda: [n.desc for n in p.nodes() or [] if n.desc.startswith('lane-k-')], 20, 'rows to tick')[:2]:
            p.tap(name)
        p.see('Download (2)')
        picture(run, 'select-mode', 'select mode with 2 of 4 files ticked')
        p.tap('Download (2)')
        p.see('Start')
        picture(run, 'batch-sheet', 'the batch sheet before a rename')
        p.tap(re.compile('^Rename lane-k-'))
        p.see(re.compile('^File name for lane-k-'))
        picture(run, 'batch-rename', 'the batch sheet while a file is renamed')
        run.check(True, 'pictures of select mode and the batch sheet')


def notice_picture(run, served):
    p = run.phone
    plain_start(p)
    open_files(run, '/files-4.html', 4)
    p.tap(re.compile('^%s, ' % re.escape(served.name)))
    p.tap('Start', 40)
    # The notice stays a few seconds, less than reading the screen can take: many pictures now, the right one by eye.
    folder = os.path.join(p.out, 'pictures', 'notice')
    os.makedirs(folder, exist_ok=True)
    end, count = time.monotonic() + 8, 0
    while time.monotonic() < end:
        count += 1
        with open(os.path.join(folder, '%02d.png' % count), 'wb') as f:
            f.write(p.adb('exec-out', 'screencap', '-p'))
    run.note('%d pictures after Start in pictures/notice: one of them shows the notice' % count)
    p.wait_row(lambda d: True, 20, 'the file in Transfers', name=served.name)
    run.check(count > 3, 'pictures of the moment after Start')


def bencode(v):
    if isinstance(v, int):
        return b'i%de' % v
    if isinstance(v, str):
        v = v.encode()
    if isinstance(v, bytes):
        return b'%d:%s' % (len(v), v)
    if isinstance(v, list):
        return b'l' + b''.join(map(bencode, v)) + b'e'
    return b'd' + b''.join(bencode(k) + bencode(v[k]) for k in sorted(v)) + b'e'


def torrent_info(name, body, private):
    piece = 64 * KB
    info = {'name': name, 'length': len(body), 'piece length': piece,
            'pieces': b''.join(hashlib.sha1(body[i:i + piece]).digest() for i in range(0, len(body), piece))}
    if private:
        info['private'] = 1
    return info


def torrent(name, body, trackers, private=False):
    return bencode({'announce': trackers[0], 'announce-list': [[t] for t in trackers], 'info': torrent_info(name, body, private)})


def private_trackers(run):
    """A private torrent keeps to its own first tracker"""
    # A private torrent uses one tracker, the first usable one of its file (handbook/engine-boundary.md).
    p, s = run.phone, run.server
    body = file_bytes('lane-j', 0, 2 * MB)
    trackers = [s.base + '/announce-one', s.base + '/announce-two']
    for t in trackers:
        s.pages[t[len(s.base):]] = ('text/plain', bencode({'interval': 60, 'peers': b''}))
    s.pages['/t/lane-j.torrent'] = ('application/x-bittorrent', torrent('lane-j.bin', body, trackers, private=True))
    want = hashlib.sha1(bencode(torrent_info('lane-j.bin', body, True))).digest()

    def asked(since):
        return {path for path, query in s.hits[since:] if path.startswith('/announce-') and urllib.parse.parse_qs(query, encoding='latin-1').get('info_hash', [''])[0].encode('latin-1') == want}

    def listed(when):
        # The page of a running torrent has a clock, and Android reads a screen only once it is still: paused, it is.
        # Who was asked has been checked before this.
        p.action('transfer', {'id': row['id'], 'op': 'pause'})
        p.action('open', {'route': '/torrent/' + row['id']})
        p.tap('Trackers')
        p.scroll_to('1 tracker', PKG, 240)
        # A private torrent's row names only the host: its address can hold the user's passkey. Which of the two it is shows
        # in what the server was asked.
        host = urllib.parse.urlsplit(trackers[0]).hostname
        p.scroll_to(host, PKG, 240)
        p.shot('trackers ' + when)
        run.check(True, '%s: one tracker is listed' % when, host)
        run.check('/announce' not in p.last_dump, '%s: its address is not on the screen' % when)
        p.action('transfer', {'id': row['id'], 'op': 'resume'})
    p.ready()
    p.action('add_torrent', {'source': s.base + '/t/lane-j.torrent', 'anyway': True})
    row = p.wait_row(lambda d: True, 40, 'torrent in the list', name='lane-j.bin')
    run.check(p.wait(lambda: asked(0), 60, 'announce with this torrent\'s hash'), 'its own tracker was asked', sorted(asked(0)))
    listed('after adding')
    p.kill()
    since = len(s.hits)
    p.launch()
    p.see(re.compile('^(Transfers|Trackers)$'), 90)
    p.wait_row(lambda d: True, 60, 'torrent after the restart', name='lane-j.bin')
    run.check(p.wait(lambda: asked(since), 90, 'announce after the restart'), 'its own tracker was asked after a restart', sorted(asked(since)))
    listed('after a restart')
    run.check(asked(0) == {'/announce-one'}, 'no other tracker was ever asked', sorted(asked(0)))


# ---- a link with a raw space in it

SPACED_NAME = 'Some-File-1.0'
CARD = PKG + '/com.maglev.engine.share.QuickShareActivity'
OPEN_WITH = PKG + '/com.maglev.OpenWebLink'


def links_with_a_space(run):
    """A download link with a raw space ends on a download card, never at the search engine"""
    p = run.phone
    trap = SearchTrap('10.0.2.2')
    plain_start(p)
    search_at_the_trap(run, trap)
    view, send = ('-a', 'android.intent.action.VIEW'), ('-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT')
    ways = (
        ('view', 'asset', 'Download', lambda link: hand_over(p, CARD, *view, '-d', link)),
        # As Firefox hands a download to another app.
        ('view-with-a-type', 'asset', 'Download', lambda link: hand_over(p, CARD, *view, '-c', 'android.intent.category.BROWSABLE', '-t', 'application/octet-stream', '-d', link)),
        # Open with, from a chat app. Only a file's address gets the card there, so this one ends in .apk.
        ('open-with', 'asset.apk', 'Download', lambda link: hand_over(p, OPEN_WITH, *view, '-d', link)),
        ('share', 'asset', 'Download', lambda link: hand_over(p, CARD, *send, link)),
        ('share-in-a-sentence', 'asset', 'Download', lambda link: hand_over(p, CARD, *send, 'Get it here: ' + link)),
        ('address-bar', 'asset', 'Start', lambda link: type_an_address(p, link)),
        ('add-a-link', 'asset', 'Start', lambda link: type_in_add_a_link(p, link)),
    )
    for way in ways:
        run.part('link with a space, ' + way[0], one_link_with_a_space, trap, *way)


def search_at_the_trap(run, trap):
    """Makes the trap Maglev's search engine and proves with one search that it catches them. Nothing else of the scenario
    runs before that, so no real search engine is ever asked."""
    p = run.phone
    p.action('open', {'route': '/settings/browser-general'})
    p.tap('Add search engine')
    p.see(re.compile('^Search address'))
    p.type_into(re.compile('^Name'), 'Lane')
    p.type_into(re.compile('^Search address'), trap.address)
    picture(run, 'n-search-engine', 'the search engine of this test, before Save')
    p.tap('Save')

    def chosen():
        # The dump names a built-in engine and leaves an added one out.
        prefs = ((p.state() or {}).get('appSettings') or {}).get('browser') or {}
        return 'httpsFirst' in prefs and 'searchEngine' not in prefs
    p.wait(chosen, 30, 'search engine of this test in the settings')
    t0 = time.time()
    type_an_address(p, 'lane words')
    run.check(p.wait(lambda: trap.since(t0), 60, 'search caught by this test'), 'words in the address bar go to the search engine of this test')
    picture(run, 'n-search', 'the address bar after a search for two words')
    # Maglev opens the last page again after a restart. That page is the search above, and opening it would look as if the
    # next thing typed had been searched for. So the tab gets a page of the test server, and one restart shows that opening
    # the browser alone asks nothing of the search engine: what the trap catches later comes from the link.
    s = run.server
    s.pages['/lane-n/rest.html'] = ('text/html', b'<!doctype html><title>Lane rest</title>rest')
    rest = s.base + '/lane-n/rest.html'
    type_an_address(p, rest)
    p.wait(lambda: page_in_browser(p) == rest, 60, 'page of the test server in the tab')
    time.sleep(3)  # the tabs are saved half a second after a change
    plain_start(p)
    t0 = time.time()
    p.action('open', {'route': '/browse'}, must=False)
    p.wait(lambda: page_in_browser(p) == rest, 60, 'page of the test server after a restart')
    time.sleep(5)
    if trap.since(t0):
        raise Failed('the browser asked the search engine before any link was given: ' + trap.told(t0))


def page_in_browser(p):
    return ((p.state() or {}).get('browser') or {}).get('pageUrl')


def hand_over(p, target, *args):
    said = p.sh('am start -n ' + ' '.join(map(shlex.quote, (target, *args))))
    if 'Error' in said:
        raise Failed('am start: ' + said.strip()[-300:])
    p.step('handed over to ' + target.rsplit('.', 1)[1])


def type_an_address(p, text):
    p.action('open', {'route': '/browse'}, must=False)
    p.tap(re.compile('^Address, '))
    p.type_into(re.compile('^Address$'), text)
    p.shot('typed in the address bar')
    p.sh('input keyevent KEYCODE_ENTER')


def type_in_add_a_link(p, link):
    p.action('open', {'route': '/add-download'})
    p.type_into(re.compile('^Link$'), link)
    p.shot('typed in Add a link')
    p.tap('Get info')


def one_link_with_a_space(run, trap, way, last, button, give):
    p, s = run.phone, run.server
    f = s.add(last, MB, folder='lane-n/%s/' % way)
    # The server knows only the whole link, as with a signed one, so a link cut at the space gets no file.
    f.query = 'rscd=attachment; filename=%s.apk' % SPACED_NAME
    f.attachment = 'attachment; filename=%s.apk' % SPACED_NAME
    plain_start(p)
    t0 = time.time()
    give(s.url(f) + '?' + f.query)
    named = re.compile(re.escape(SPACED_NAME))
    nodes, tries = [], 0

    def card():
        nonlocal nodes, tries
        nodes = p.nodes() or []
        # A slow start of the engine can outlast the card's own wait; a link it can't read says the same again.
        again = p.find('Try again', nodes)
        if again and tries < 2:
            tries += 1
            p.sh('input tap %d %d' % again.middle)
            p.step('Try again on the card')
        return p.find(button, nodes) and p.find(named, nodes)
    try:
        p.wait(card, 75, 'download card with %s and %s' % (SPACED_NAME, button))
        run.check(True, '%s: it ends on a download card with the file\'s name' % way)
    except Failed:
        shown = [n.text or n.desc for n in nodes if n.package == PKG and (n.text or n.desc)]
        run.check(False, '%s: it ends on a download card with the file\'s name' % way, 'on screen: %s' % shown[:15])
    picture(run, 'n-' + way, 'a link with a raw space, handed over by: ' + way.replace('-', ' '))
    run.check(f.requests, '%s: the server was asked for the whole link' % way, 'refused with these queries: %s' % f.refused[:3])
    run.check(not trap.since(t0), '%s: nothing went to the search engine' % way, trap.told(t0))
    run.check(not p.saved(SPACED_NAME + '*'), '%s: nothing is saved before a tap' % way)
    p.sh('input keyevent KEYCODE_BACK')


# ---- hand-offs of links: what other apps send, an outside route, an address typed without https://

# Stands in for adb while the hand-off script runs. The script goes Home after each row, so the screen is kept right
# before that: one picture a row, in the order of its PASS and FAIL lines.
ROW_PICTURES = '''#!/bin/sh
case "$*" in
  *KEYCODE_HOME*) n=$(ls "$LANE_ROWS" | wc -l); "$LANE_ADB" exec-out screencap -p > "$LANE_ROWS/$((n + 1)).png" ;;
esac
exec "$LANE_ADB" "$@"
'''


def hand_off_rows(run):
    p = run.phone
    plain_start(p)
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), os.pardir, 'test-share-handoffs.sh')
    tools, shots = (os.path.abspath(os.path.join(p.out, n)) for n in ('handoff-tools', 'handoff-rows'))
    for folder in (tools, shots):
        os.makedirs(folder, exist_ok=True)
    with open(os.path.join(tools, 'adb'), 'w') as f:
        f.write(ROW_PICTURES)
    os.chmod(os.path.join(tools, 'adb'), 0o755)
    env = dict(os.environ, PATH=tools + os.pathsep + os.environ['PATH'], LANE_ADB=shutil.which(p.adb_path), LANE_ROWS=shots)
    command = ['bash', script, '--serial', p.adb('get-serialno').decode().strip(), '--package', PKG]
    try:
        done = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, timeout=720)
        said, code = done.stdout, done.returncode
    except subprocess.TimeoutExpired as e:
        said, code = e.stdout or b'', 'none, it took over 12 minutes'
    said = said.decode('utf-8', 'replace')
    with open(os.path.join(p.out, 'share-handoffs.txt'), 'w') as f:
        f.write(said)
    rows = re.findall(r'^(PASS|FAIL)  (.+)$', said, re.M)
    for n, (result, rest) in enumerate(rows, 1):
        name = rest.rsplit(' (', 1)[0] if result == 'PASS' else rest.split(': expected ')[0]
        run.check(result == 'PASS', 'hand-off: ' + name, rest)
        picture_file = os.path.join(shots, '%d.png' % n)
        if result == 'FAIL' and os.path.exists(picture_file):
            with open(picture_file, 'rb') as f:
                p.shot('hand-off ' + name, f.read())
    with open(script) as f:
        count = len(re.findall(r'^(?:ROW_TARGET=\S+ )?row "', f.read(), re.M))
    run.check(len(rows) == count and code in (0, 1), 'the hand-off script ran every row',
              '%d of %d rows, exit %s; %s' % (len(rows), count, code, said.strip()[-300:] if len(rows) != count else ''))


def requests_at(server):
    """Grows with every request the server gets."""
    return len(server.hits) + sum(len(f.requests) for f in server.files.values()) + os.path.getsize(server.log.name)


def labels(nodes):
    return [n.text or n.desc for n in nodes or [] if n.package == PKG and (n.text or n.desc)]


def port_and_mail(run):
    p = run.phone
    plain_start(p)
    before = requests_at(run.server)
    hand_over(p, CARD, '-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT',
              'https://nas.example.org:8443, login admin@corp.example')
    seen = []

    def named():
        seen.extend(labels(p.nodes()))
        return any('nas.example.org' in text for text in seen)
    try:
        p.wait(named, 75, 'nas.example.org on the card')
    except Failed:
        pass
    # The card can change once its read ends, so it is watched for a while longer.
    end = time.monotonic() + 15
    while time.monotonic() < end:
        named()
        time.sleep(2)
    run.check(any('nas.example.org' in text for text in seen), 'port and mail address: the card names nas.example.org', list(dict.fromkeys(seen))[:15])
    run.check(not any('corp.example' in text for text in seen), 'port and mail address: the card never names corp.example',
              [text for text in seen if 'corp.example' in text][:3])
    picture(run, 'q-port-and-mail', 'the card for a site with a port and a mail address after it')
    run.check(requests_at(run.server) == before, 'port and mail address: nothing was requested from the test server')
    p.sh('input keyevent KEYCODE_BACK')


def outside_route_to_the_router(run):
    """app/+native-intent.tsx: a maglev://browser?url= link, however its slashes are spelled, loads with the link-tap
    refusals. A typed address of a device on your network loads, a linked one is refused with a banner."""
    p = run.phone
    plain_start(p)
    said = p.sh('am start -a android.intent.action.VIEW -d %s -n %s' % (shlex.quote('maglev://browser//?url=http%3A%2F%2F192.168.1.1%2F'), MAIN))
    if 'Error' in said:
        raise Failed('am start: ' + said.strip()[-300:])
    refused = p.offered('Blocked a device on your network', 60)
    run.check(refused, 'maglev://browser//?url=: the address is refused as a link, not opened as if typed', '' if refused else labels(p.nodes())[:15])
    picture(run, 'q-outside-route', 'a maglev link to a device on your network')


# An address set aside for examples (RFC 5737). It belongs to no one and is not one of a home network, so Maglev takes it for
# a site on the internet.
OUTSIDE = '203.0.113.7'


@contextlib.contextmanager
def server_from_outside(run):
    """The test server under an address outside the own network, for what Maglev refuses to read there (a page's video).
    Inside the emulator, Android sends what goes to that address to the test server; no name and no other site is involved."""
    p, (host, port) = run.phone, run.server.base[len('http://'):].split(':')
    rule = 'OUTPUT -p tcp -d %s --dport %s -j DNAT --to-destination %s:%s' % (OUTSIDE, port, host, port)
    said = p.sh('su 0 iptables -w -t nat -A %s && echo turned' % rule)
    if said.strip().split('\n')[-1] != 'turned':
        raise Failed('the test server got no outside address: ' + said.strip()[-300:])
    p.step('the test server also answers at %s:%s' % (OUTSIDE, port))
    try:
        yield 'http://%s:%s' % (OUTSIDE, port)
    finally:
        p.sh('su 0 iptables -w -t nat -D ' + rule)


def two_query_values(run):
    with server_from_outside(run) as base:
        two_query_values_at(run, base)


def two_query_values_at(run, base):
    p, s = run.phone, run.server
    clip = s.add('lane-q.mp4', MB, folder='lane-q/', kind='video/mp4')
    path = '/lane-q/watch.html'
    s.pages[path] = ('text/html', ('<!doctype html><title>Lane q</title><video src="%s/f/%s" controls></video>' % (base, clip.path)).encode())
    plain_start(p)
    p.sh('am force-stop ' + PKG)
    first = len(s.hits)
    hand_over(p, CARD, '-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT', base + path + '?a=1&b=2')
    # A pattern, so that the button is tapped on the card or not at all: the press action needs Maglev's own screens.
    try:
        p.tap(re.compile('^More options$'), 120)
    except Failed as e:
        raise Failed('%s; the server was asked for %s; on screen: %s' % (e, s.hits[first:], labels(p.nodes())[:15]))
    tapped = len(s.hits)
    run.check(p.offered('Download options', 60), 'More options: Download options opens')
    # A link cut at the & would miss the card's read and be read again, so wait for the screen to have its answer. The test
    # server speaks plain http and Maglev saves a video page's files over https only, so the answer it gives here is the
    # one that offers its browser.
    answered = p.offered(re.compile("^(Download|Try again|Open in Maglev's browser)$"), 120)
    run.check(answered, 'More options: the screen got an answer for the page')
    time.sleep(5)
    picture(run, 'q-more-options', 'Download options of a page with two query values')
    asked = [query for hit, query in s.hits[first:] if hit == path]
    run.check(asked and all(query == 'a=1&b=2' for query in asked), 'More options: the server was asked with both query values every time', asked)
    later = [hit for hit, _ in s.hits[tapped:] if hit == path]
    run.note('requests for the page after the tap: %d%s' % (len(later), '' if later else ', the screen took over the read of the card'))


def link_inside_a_typed_address(run):
    p, s = run.phone, run.server
    for name in ('outer', 'inner'):
        s.pages['/lane-q/' + name] = ('text/html', ('<!doctype html><title>Lane %s</title>%s' % (name, name)).encode())
    inner = s.base + '/lane-q/inner'
    plain_start(p)
    first = len(s.hits)
    type_an_address(p, s.base[len('http://'):] + '/lane-q/outer?url=' + inner)
    try:
        p.wait(lambda: s.hits[first:], 60, 'request for the typed address')
    except Failed:
        pass
    time.sleep(5)
    asked = s.hits[first:]
    run.check(any(path == '/lane-q/outer' and urllib.parse.unquote(query) == 'url=' + inner for path, query in asked),
              'typed address with a link inside: the outer path was asked for', asked)
    run.check(not any(path == '/lane-q/inner' for path, _ in asked), 'typed address with a link inside: the inner link was not opened', asked)
    picture(run, 'q-typed-address', 'an address typed without https:// that holds a second link')


def link_hand_offs(run):
    """Link hand-offs: what other apps send ends on the right screen, and only the link in it is used"""
    for name, work in (('hand-off script', hand_off_rows), ('port and mail address', port_and_mail),
                       ('outside route', outside_route_to_the_router), ('two query values', two_query_values),
                       ('link inside a typed address', link_inside_a_typed_address)):
        run.part(name, work)


# ---- the bar without the names under its icons

BAR_TABS = ('Transfers', 'Search', 'Browser', 'Settings', 'Assistant', 'Feeds')
ADD_BUTTON = 'Add a link or torrent'


def tab_names(run):
    """The switch for tab names: the lower bar with icons only at 320 dp"""
    p = run.phone
    # The time a notice with a button stays. Android 10 and newer let the user ask for more, so a slow reading catches it.
    p.sh('settings put secure accessibility_interactive_ui_timeout_ms 30000')
    p.ready()
    p.action('set_setting', {'key': 'tabs.feeds', 'value': True})
    p.action('open', {'route': '/settings/assistant'}, must=False)
    turn(p, 'Assistant', True)
    feed_with_new_items(run)
    width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
    p.sh('wm density %d' % (width // 2))
    try:
        for name, work in (('names on at first', names_on_at_first), ('names off', names_off), ('holding a tab', hold_a_tab), ('notice over the lower bar', notice_over_the_bar),
                           ('restart with names off', names_off_after_a_restart), ('themes', bar_in_two_themes), ('right to left', bar_right_to_left),
                           ('200 percent text', bar_at_large_text), ('names back on', names_back_on)):
            p.sh('am force-stop ' + PKG)
            run.part('tab names, ' + name, work)
    finally:
        p.sh('setprop debug.force_rtl 0')
        p.sh('settings delete secure accessibility_interactive_ui_timeout_ms')
        p.sh('settings put system font_scale 1.0')
        p.sh('wm density reset')
        p.sh('am force-stop ' + PKG)


def turn(p, label, on):
    """Sets the switch with this label on the settings page that is open."""
    node = the_switch(p, label)
    if node.checked != on:
        shot = p.shot('switch ' + label)
        p.sh('input tap %d %d' % node.middle)
        p.step('turn %s %s' % (label, 'on' if on else 'off'), screen=shot)
    p.wait(lambda: (lambda n: n and n.checked == on)(switch_now(p, label)), 30, '%s turned %s' % (label, 'on' if on else 'off'))


def switch_now(p, label):
    return next((n for n in p.nodes() or [] if n.package == PKG and n.desc == label and 'Switch' in n.kind), None)


def the_switch(p, label):
    """The switch with this label on the settings page that is open, scrolled to."""
    p.scroll_to(re.compile('^%s$' % re.escape(label)), PKG, 120)

    def reach():
        node = switch_now(p, label)
        if not node:
            # With large text the label can show while its switch is still below the edge.
            width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
            p.sh('input swipe %d %d %d %d 400' % (width // 2, height * 7 // 10, width // 2, height * 5 // 10))
        return node
    return p.wait(reach, 30, 'switch ' + label)


def feed_with_new_items(run):
    """Follows a feed of this server that then gets three more items: the Feeds tab counts them."""
    p, s = run.phone, run.server
    count = [1]

    def feed():
        items = ''.join('<item><title>Lane item %d</title><guid>lane-l-%d</guid></item>' % (n, n) for n in range(count[0]))
        return ('<?xml version="1.0"?><rss version="2.0"><channel><title>Lane feed</title>%s</channel></rss>' % items).encode()
    s.pages['/lane-l.xml'] = ('application/rss+xml', feed)
    p.action('open', {'route': '/feeds'}, must=False)
    p.tap('New feed')
    p.type_into(re.compile('^Feed address'), s.base + '/lane-l.xml')
    p.tap('Add feed')
    p.see(re.compile('^1 feed · 0 new$'), 60)
    count[0] = 4
    p.sh('am force-stop ' + PKG)
    p.ready()
    p.action('open', {'route': '/feeds'}, must=False)
    p.see(re.compile('^1 feed · 3 new$'), 60)


def set_tab_names(p, on):
    p.ready()
    p.action('open', {'route': '/settings/interface'}, must=False)
    turn(p, 'Show tab names', on)
    p.action('open', {'route': '/'}, must=False)
    p.see(ADD_BUTTON, 60)


def the_bar(p):
    """The bar's tabs by name, everything on screen, and how many pixels a dp has."""
    nodes, tabs = [], {}

    def look():
        nonlocal nodes, tabs
        nodes = p.nodes() or []
        for name in BAR_TABS:
            hits = [n for n in nodes if n.package == PKG and n.clickable and re.match('%s(, |$)' % name, n.desc)]
            tabs[name] = max(hits, key=lambda n: n.box[1], default=None)
        return all(tabs.values())
    try:
        p.wait(look, 60, 'six tabs in the bar')
    except Failed as e:
        raise Failed('%s: no %s' % (e, ', '.join(name for name in BAR_TABS if not tabs.get(name))))
    return tabs, nodes, int(re.findall(r'(\d+)', p.sh('wm density'))[-1]) / 160


def check_bar(run, what, names, rtl=False, shot=None):
    """Transfers with the bar: its height, its six tabs, the names under them or none, and the add button above it."""
    p = run.phone
    tabs, nodes, dp = the_bar(p)
    picture(run, 'l-' + (shot or re.sub('[^a-z0-9]+', '-', what.lower())), 'the bar, ' + what)
    boxes = [tabs[name].box for name in (reversed(BAR_TABS) if rtl else BAR_TABS)]
    top, low = boxes[0][1], boxes[0][3]
    want = 64 if names else 56
    run.check(all((b[1], b[3]) == (top, low) for b in boxes) and abs((low - top) / dp - want) <= 2, '%s: the bar is %d dp high' % (what, want), '%.1f dp, %s' % ((low - top) / dp, boxes))
    run.check(all(b[2] - b[0] >= 48 * dp - 2 for b in boxes), '%s: every tab is 48 dp wide or more' % what, ['%.1f' % ((b[2] - b[0]) / dp) for b in boxes])
    width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
    run.check(boxes[0][0] >= 0 and boxes[-1][2] <= width and all(a[2] <= b[0] + 1 for a, b in zip(boxes, boxes[1:])),
              '%s: six tabs side by side, %s' % (what, 'the first at the right' if rtl else 'the first at the left'), 'from left to right %s, %s' % (', '.join(sorted(BAR_TABS, key=lambda name: tabs[name].box[0])), boxes))
    run.check(tabs['Feeds'].desc == 'Feeds, 3 new', '%s: a screen reader hears every tab\'s name and the Feeds count' % what, [tabs[name].desc for name in BAR_TABS])
    words = [n for n in nodes if n.package == PKG and n.text in BAR_TABS and top <= n.middle[1] <= low]
    if names:
        whole = [n.text for n in words if tabs[n.text].box[0] - 1 <= n.box[0] and n.box[2] <= tabs[n.text].box[2] + 1 and n.box[3] <= low]
        run.check(set(whole) == set(BAR_TABS), '%s: every name is under its icon, inside its own tab' % what, [(n.text, n.box) for n in words])
    else:
        run.check(not words, '%s: no name is written in the bar' % what, [n.text for n in words])
    add = p.find(ADD_BUTTON, nodes)
    run.check(add and 0 <= top - add.box[3] <= 40 * dp, '%s: the add button sits just above the bar' % what, 'button %s, bar from %d' % (add and add.box, top))
    return tabs, nodes, dp


def names_on_at_first(run):
    run.phone.ready()
    check_bar(run, 'names on', True)


def names_off(run):
    p = run.phone
    set_tab_names(p, False)
    tabs = check_bar(run, 'names off', False)[0]
    p.sh('input tap %d %d' % tabs['Search'].middle)
    run.check(p.wait(lambda: 'search' in route_of(p), 30, 'Search after a tap on its icon'), 'names off: a tap on an icon opens its tab')


def route_of(p):
    return str(((p.state() or {}).get('ui') or {}).get('route') or '')


def hold_a_tab(run):
    p = run.phone
    p.ready()
    tabs = the_bar(p)[0]
    x, y = tabs['Search'].middle
    # The name shows for two seconds in Android's own toast, which is not on the app's screen: Android's list of toasts has it.
    said = p.sh('input swipe %d %d %d %d 1000; dumpsys notification | grep -i toastrecord' % (x, y, x, y))
    picture(run, 'l-hold', 'the name Search after holding its icon', settle=0)
    run.check(PKG in said, 'holding a tab shows a toast', said.strip()[-300:])
    if 'text=' in said:
        run.check('text=Search' in said, 'the toast says the tab\'s name', said.strip()[-300:])
    else:
        run.note('this Android does not list a toast\'s words: look at the picture l-hold')
    time.sleep(3)
    run.check('search' not in route_of(p), 'holding a tab does not open it', route_of(p))


def notice_over_the_bar(run):
    p, s = run.phone, run.server
    p.ready()
    for turns in range(5):
        f = s.add('lane-l-notice-%d.bin' % turns, 64 * KB)
        p.action('add_link', {'url': s.url(f)})
        row = p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
        p.action('open', {'route': '/'}, must=False)
        p.see(ADD_BUTTON, 60)
        p.action('transfer', {'id': row['id'], 'op': 'remove_keep_files'})
        p.shot('notice above the bar')
        nodes = p.nodes() or []
        parts = [n for n in (p.find(re.compile('^Removed '), nodes), p.find('Undo', nodes)) if n]
        if len(parts) == 2:
            break
    else:
        # Before Android 10 it stays five seconds, less than one reading can take.
        if p.api >= 29:
            raise Failed('no notice with Undo was on screen in five tries')
        run.note('the notice was never on screen while it was read: look at the pictures "notice above the bar"')
        return
    picture(run, 'l-notice', 'the notice after a removal, above the lower bar', settle=0)
    box = [min(n.box[0] for n in parts), min(n.box[1] for n in parts), max(n.box[2] for n in parts), max(n.box[3] for n in parts)]
    tabs = [n for n in nodes if n.package == PKG and n.clickable and re.match('Transfers(, |$)', n.desc)]
    top = max(n.box[1] for n in tabs) if tabs else 0
    add = p.find(ADD_BUTTON, nodes)
    run.check(top and box[3] <= top, 'the notice is above the lower bar', 'notice %s, bar from %d' % (box, top))
    run.check(add and (box[3] <= add.box[1] or box[1] >= add.box[3] or box[2] <= add.box[0] or box[0] >= add.box[2]), 'the notice does not cover the add button', 'notice %s, button %s' % (box, add and add.box))


def names_off_after_a_restart(run):
    p = run.phone
    p.ready()
    p.kill()
    p.launch()
    p.see(ADD_BUTTON, 90)
    check_bar(run, 'names off after a restart', False)


def bar_in_two_themes(run):
    p = run.phone
    p.ready()
    for mode, rule in (('light', lambda v: v > 180), ('oled', lambda v: v < 60)):
        p.action('set_setting', {'key': 'appearance.mode', 'value': mode})
        time.sleep(2)
        tabs = check_bar(run, 'names off, %s theme' % ('light' if mode == 'light' else 'dark'), False)[0]
        left = min(tabs.values(), key=lambda n: n.box[0]).box
        colour = p.pixel(left[0] + 3, left[3] - 3)
        run.check(rule(sum(colour) / 3), 'the bar takes the colours of the %s theme' % ('light' if mode == 'light' else 'dark'), colour)


def bar_right_to_left(run):
    p = run.phone
    # Android's own developer switch: every language is laid out right to left, for apps started from now on.
    p.sh('setprop debug.force_rtl 1')
    p.ready()
    try:
        _, nodes, _ = check_bar(run, 'names off, right to left', False, rtl=True)
        add = p.find(ADD_BUTTON, nodes)
        width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
        run.check(add and add.middle[0] < width // 2, 'right to left: the add button is on the left', add and add.box)
    finally:
        p.sh('setprop debug.force_rtl 0')


def bar_at_large_text(run):
    p = run.phone
    p.sh('settings put system font_scale 2.0')
    try:
        p.ready()
        check_bar(run, 'names off, 200 percent text', False)
        set_tab_names(p, True)
        check_bar(run, 'names on, 200 percent text', True)
        set_tab_names(p, False)
    finally:
        p.sh('settings put system font_scale 1.0')


def names_back_on(run):
    p = run.phone
    set_tab_names(p, True)
    check_bar(run, 'names back on', True)
    p.kill()
    p.launch()
    p.see(ADD_BUTTON, 90)
    check_bar(run, 'names on after a restart', True)


# ---- the browser's Files list, from no file to a full one

SCAN_AGAIN = 'Scan the page again for more files'


def files_list(run):
    """The browser's Files list with 0, 1 and 30 files, and files that come later"""
    with_long_messages(run, (('no file', no_file_at_first), ('1 file', one_file), ('30 files', thirty_files), ('files that come later', files_that_come_later)))


def five_hundred(run):
    """The browser's Files list with 500 files, and a batch cut off by a closed app"""
    with_long_messages(run, (('500 files and a closed app', five_hundred_files),))


def with_long_messages(run, parts):
    p = run.phone
    # The time a message with a button stays. Android 10 and newer let the user ask for more, so a slow reading catches it.
    p.sh('settings put secure accessibility_interactive_ui_timeout_ms 30000')
    try:
        for name, work in parts:
            run.part('Files list, ' + name, work)
    finally:
        p.sh('settings delete secure accessibility_interactive_ui_timeout_ms')
        p.sh('am force-stop ' + PKG)


def growing_page(server, path, served):
    """A page with these links that asks this server for more every 0.7 seconds. Gives the list to put the HTML in that
    the page then adds to itself."""
    more = []
    link_page(server, path, served)
    script = '<script>setInterval(function(){fetch("%s-more",{cache:"no-store"}).then(function(r){return r.text()}).then(function(t){if(t)document.body.insertAdjacentHTML("beforeend",t)})},700)</script>' % path
    server.pages[path] = ('text/html', server.pages[path][1] + script.encode())
    server.pages[path + '-more'] = ('text/html', lambda: more.pop(0).encode() if more else b'')
    return more


def links_to(server, served):
    return ''.join('<p><a href="%s">%s</a></p>' % (server.url(f), f.name) for f in served)


def open_by_name(run, page, count):
    """Opens the page in a newly started Maglev and its Files list, sorted by name. The state dump names 100 files at
    most, so the number comes from the button."""
    p = run.phone
    plain_start(p)
    p.action('set_setting', {'key': 'browser.filesSort', 'value': 'name'})
    p.open_page(run.server.base + page, min(count, 100))
    label = ['']

    def all_found():
        label[0] = p.files_button()
        return files_in(label[0]) == count
    try:
        p.wait(all_found, 60, 'Files button that says %d' % count)
    except Failed as e:
        raise Failed('%s; it says %r' % (e, label[0]))
    run.check(True, 'the button says %d found' % count, label[0])
    p.tap(label[0])


def no_file_at_first(run):
    p, s = run.phone, run.server
    more = growing_page(s, '/m-0.html', [])
    open_by_name(run, '/m-0.html', 0)
    p.see('Scan again')
    picture(run, 'm-0', 'the Files list with no file')
    p.tap('Scan again')
    picture(run, 'm-0-looking', 'the empty Files list right after Scan again', settle=0)
    run.check(p.see('Scan again', 30), 'no file: Scan again is offered once more after it found nothing')
    late = [s.add('lane-m-0-%d.zip' % n, 4 * KB) for n in (1, 2)]
    p.tap('Scan again')
    more.append(links_to(s, late))
    got = p.wait(lambda: (lambda names: names if len(names) >= 2 else None)(p.listed_files()), 40, 'rows for the two files the page added')
    picture(run, 'm-0-then-2', 'the list that was empty, after the page added two files')
    run.check(sorted(got) == [f.name for f in late], 'no file: files the page adds later are listed', got)


def one_file(run):
    p, s = run.phone, run.server
    f = s.add('lane-m-1.zip', 4 * KB)
    link_page(s, '/m-1.html', [f])
    open_by_name(run, '/m-1.html', 1)
    p.see(re.compile(r'\b1 found on this page'))
    picture(run, 'm-1', 'the Files list with one file')
    run.check(p.listed_files() == [f.name], '1 file: it is listed', p.listed_files())
    run.check(not p.find('Select several files'), '1 file: there is no Select button')
    p.tap('Remove %s from the list' % f.name)
    undo_removal(run, 'Removed %s.' % f.name, 'm-1-removed', 'the list after its only file was removed, with Undo')
    run.check(p.wait(lambda: p.listed_files() == [f.name], 20, 'the row after Undo'), '1 file: Undo brings it back')


def undo_removal(run, said, name, text, left=None):
    """Undo after a Remove. left: what the list says in between. Before Android 10 the message goes after five seconds,
    less than two readings of the screen can take, so there Undo is pressed at once through the debug action."""
    p = run.phone
    if p.api < 29:
        picture(run, name, text, settle=0)
        p.action('undo')
        return
    p.see(said)
    picture(run, name, text, settle=0)
    run.check(True, 'the list says "%s"' % said)
    if left:
        run.check(p.offered(left, 10), 'after that it says "%s"' % left.pattern.replace('\\b', ''))
    p.tap('Undo')


def thirty_files(run):
    p, s = run.phone, run.server
    plain = [s.add('lane-m-a-%02d.%s' % (n, 'pdf' if n % 3 == 0 else 'zip'), 40 * KB + n, kind='application/pdf' if n % 3 == 0 else 'application/zip') for n in range(1, 28)]
    apps = [s.add('lane-m-a-app-%d.apk' % n, 40 * KB) for n in (1, 2)]
    stream = s.add('lane-m-a-stream.m3u8', 0, data=b'#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nlane-m-a-0.ts\n#EXT-X-ENDLIST\n', kind='application/vnd.apple.mpegurl')
    stream.size = len(stream.data)
    link_page(s, '/m-30.html', plain + apps + [stream])
    open_by_name(run, '/m-30.html', 30)
    p.see(re.compile(r'\b30 found on this page'))
    picture(run, 'm-30', 'the Files list with 30 files, sorted by name')

    def tick_all():
        p.tap('Select several files')
        p.tap('Select all')
        return p.see('Download (27)')
    run.check(tick_all(), '30 files: Select all goes past 25 and ticks all 27 plain files')
    p.tap('3 left out. Why?')
    why = ['1 stream. Download it on its own.', '2 apps. Tick them yourself if you trust the site.']
    for reason in why:
        p.see(reason)
    picture(run, 'm-30-left-out', 'Select all with 3 files left out, and why')
    run.check(True, '30 files: the list says which 3 were left out and why', why)

    p.tap('Remove 27 files from the list')
    undo_removal(run, 'Removed 27 files.', 'm-30-removed', 'the list after 27 ticked files were removed, with Undo', re.compile(r'\b3 found on this page'))
    run.check(p.offered(re.compile(r'\b30 found on this page'), 20), '30 files: Undo brings all 27 back')
    top = p.listed_files()
    # The page's stream is a row too, above the files.
    rows = [name for name in top if name.startswith('lane-m-a-')]
    run.check(rows and rows == [f.name for f in plain[:len(rows)]], '30 files: they are back in their old places', top)

    tick_all()
    p.tap('Add to queue')
    p.see('27 files added to the queue.', 120)
    picture(run, 'm-30-queued', 'the list after 27 files went to the queue', settle=0)
    run.check(p.offered(re.compile(r'^lane-m-a-01\.zip, .*In Transfers'), 20), '30 files: a queued file is marked In Transfers')
    start_all_and_check(run, plain, 'm-30', 300)


def files_that_come_later(run):
    p, s = run.phone, run.server

    def pair(*names):
        return [s.add('lane-m-l-' + n, 4 * KB, kind='application/pdf' if n.endswith('pdf') else 'application/zip') for n in names]
    more = growing_page(s, '/m-later.html', pair('1.zip', '2.pdf', '3.zip', '4.pdf'))
    open_by_name(run, '/m-later.html', 4)
    p.wait(lambda: len(p.listed_files()) == 4, 30, 'four rows')
    time.sleep(4)  # files found while the list still settles are not new

    # The page adds two links by itself.
    more.append(links_to(s, pair('5.pdf', '6.zip')))
    p.see('Show 2 new', 40)
    picture(run, 'm-later-show', 'the Files list after the page added two files', settle=0)
    run.check(True, 'later: files the page adds are offered as "Show 2 new"')
    show_and_check(run, 'Show 2 new', re.compile(r'^lane-m-l-5\.pdf, New'), 'm-later-tint', 'later')

    # Two pictures that load long after the page put them in: nothing on the page changes at that moment, so only Scan
    # again can find them. The filter then hides them.
    p.tap(re.compile('^Document, 3 files'))
    p.wait(lambda: sorted(p.listed_files()) == ['lane-m-l-2.pdf', 'lane-m-l-4.pdf', 'lane-m-l-5.pdf'], 30, 'only the three documents')
    late = []
    for n in (1, 2):
        data = noise_png(240, 'late %d' % n)
        late.append(s.add('lane-m-l-late-%d.png' % n, len(data), data=data, kind='image/png', delay=8))
    more.append(''.join('<img src="%s">' % s.url(f) for f in late))
    p.wait(lambda: all(f.sent_since(0) >= f.size for f in late), 60, 'request of the page for its two late pictures', every=0.3)
    time.sleep(3)
    if p.find(re.compile(r'^Show \d+ new$')):
        raise Failed('the page scan found the late pictures by itself, so this can not test Scan again')
    p.tap(SCAN_AGAIN)
    run.check(p.see('2 new files found.', 30), 'later: Scan again finds the two pictures and says so')
    picture(run, 'm-later-filter', 'two new files after Scan again, hidden by the Document filter', settle=0)
    run.check(not [n for n in p.listed_files() if 'late' in n], 'later: the filter hides the new files until Show', p.listed_files())
    # Once the message is gone, the same button says how many are new.
    show_and_check(run, re.compile('^Show( 2 new)?$'), re.compile(r'^lane-m-l-late-\d\.png, New'), 'm-later-filter-tint', 'hidden by a filter')
    if p.api >= 29:
        run.check(p.offered('Filters cleared to show the new files.', 10), 'later: the list says that it cleared the filter')
    run.check(p.offered(re.compile(r'\b8 found on this page'), 10), 'later: the filter is off')

    p.tap(SCAN_AGAIN)
    run.check(p.see('Nothing new found.', 30), 'later: Scan again with nothing new says so')
    picture(run, 'm-later-nothing', 'Scan again found nothing new', settle=0)
    run.check(not p.find(re.compile('^lane-m-l-.*, New')), 'later: after that no row is called New')


def show_and_check(run, button, row, name, what):
    """Taps Show and looks at once: the tint behind the new rows is gone after two or three seconds."""
    p = run.phone
    node, path = p.see(button), '/data/local/tmp/lane-look'
    p.sh('input tap %d %d; sleep 0.7; screencap {0}; screencap -p {0}.png'.format(path) % node.middle)
    p.step('tap %r and look at once' % label_of(button))
    raw = p.raw_screen('cat', path)
    picture(run, name, 'right after a tap on %r: a tint behind the new rows' % (node.desc or node.text), data=p.adb('exec-out', 'cat', path + '.png'))
    new = p.see(row, 20)
    run.check(True, '%s: Show leads to a row that is called New' % what, new.desc)
    time.sleep(4)
    # A row has no text or picture this close to its upper edge.
    x, y = new.middle[0], new.box[1] + 4
    then, now = p.pixel(x, y, raw), p.pixel(x, y)
    run.check(sum(abs(a - b) for a, b in zip(then, now)) >= 12, '%s: the row has a tint at first, and later none' % what, '%s, then %s' % (then, now))


def noise_png(side, seed):
    """A square PNG of made-up colours."""
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = b''.join(b'\0' + file_bytes(seed, y * side * 3, side * 3) for y in range(side))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', side, side, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def five_hundred_files(run):
    p, s = run.phone, run.server
    files = [s.add('lane-m-b-%03d.zip' % n, 2 * KB + n, kind='application/zip') for n in range(1, 501)]
    link_page(s, '/m-500.html', files)
    open_by_name(run, '/m-500.html', 500)
    p.see(re.compile('^500 found'))
    picture(run, 'm-500', 'the Files list with 500 files')
    top = p.listed_files()
    run.check(top and top == [f.name for f in files[:len(top)]], '500 files: the list starts with the first by name', top)
    p.tap('Select several files')
    p.tap('Select all')
    run.check(p.see('Download (500)', 60), '500 files: Select all ticks all 500')
    picture(run, 'm-500-ticked', '500 ticked files')

    # Every answer takes a moment from here on, so that the app can be closed while the batch is still going in.
    for f in files:
        f.wait = 0.4
    asked = lambda: sum(1 for f in files if f.requests)
    pid, before = p.pid(), asked()
    p.tap('Add to queue')
    p.see('Adding 500 files to the queue.', 60)
    picture(run, 'm-500-adding', '500 files on their way to the queue', settle=0)
    p.wait(lambda: asked() - before >= 60, 240, 'batch with 60 of 500 files looked at', every=0.2)
    p.kill(pid)
    reached = asked()
    for f in files:
        f.wait = 0
    # By link: Maglev saves a file as soon as it is added, and its name only once the server has answered.
    links = {r.get('url') for r in p.records().values()}
    kept = [f.name for f in files if s.url(f) in links]
    run.check(0 < len(kept) < 500, 'closed app: it was closed in the middle of the batch', '%d files in Transfers, %d looked at' % (len(kept), reached))

    p.launch()
    left = add_the_missing(run)
    # Maglev looks every noted file up in its own list before it asks, so the two add up exactly.
    run.check(left + len(kept) == 500, 'closed app: the message counts every file that is missing', '%d missing, %d in Transfers' % (left, len(kept)))
    if p.offered(re.compile('added to the queue'), 300):
        picture(run, 'm-500-result', 'the message after the missing files were added', settle=0)
    else:
        run.note('the message after the missing files were added was not seen while the screen was read')
    start_all_and_check(run, files, 'm-500', 900)


def add_the_missing(run):
    """Taps Add them on "440 files were not added before Maglev closed." and gives that number. The message stays 12
    seconds, so it is read and tapped from one look at the screen."""
    p = run.phone
    said = re.compile(r'(\d+) files? (was|were) not added before Maglev closed')

    def look():
        nodes = p.nodes() or []
        text, add = p.find(said, nodes), p.find(re.compile('^Add (it|them)$'), nodes)
        return (text, add) if text and add else None
    text, add = p.wait(look, 90, 'message about the files that were not added', every=0.2)
    picture(run, 'm-500-cut-off', 'the message after Maglev was closed in the middle of a batch', settle=0)
    p.sh('input tap %d %d' % add.middle)
    p.step('tap Add them')
    run.check(True, 'closed app: Maglev says what is missing and offers to add it', text.text or text.desc)
    return int((said.search(text.text) or said.search(text.desc))[1])


def link_rows(p):
    """Name and state of every link download. Without the byte counts, which cost a reading per file in some builds."""
    return [(d.get('name'), d.get('state')) for d in ((p.state() or {}).get('transfers') or {}).get('downloads') or []]


def start_all_and_check(run, files, name, seconds):
    """The files wait in Transfers, each once and none started. Start all then brings all of them to storage, whole."""
    p, names, rows = run.phone, sorted(f.name for f in files), []

    def reached(check):
        def look():
            nonlocal rows
            rows = [r for r in link_rows(p) if r[0] and r[0].startswith(names[0][:9])] or rows
            return check()
        return look

    def differ(have):
        return 'missing %s, not expected %s' % (sorted(set(names) - set(have))[:5], sorted(n for n in set(have) if n not in names or have.count(n) > 1)[:5])
    try:
        p.wait(reached(lambda: len(rows) >= len(names)), 300, '%d files in Transfers' % len(names))
    except Failed as e:
        raise Failed('%s; there are %d, %s' % (e, len(rows), differ([r[0] for r in rows])))
    time.sleep(5)  # a file added twice would come now
    reached(lambda: True)()
    have = [r[0] for r in rows]
    run.check(sorted(have) == names, '%s: every file is in Transfers once' % name, '%d rows; %s' % (len(have), differ(have)))
    run.check({r[1] for r in rows} == {'paused'}, '%s: Add to queue starts none of them' % name, sorted({str(r[1]) for r in rows}))
    p.action('open', {'route': '/'}, must=False)
    p.see(re.compile('^Start all %d downloads' % len(names)), 60)
    picture(run, name + '-not-started', '%d files under Not started' % len(names))
    p.tap(re.compile('^Start all %d downloads' % len(names)))
    try:
        p.wait(reached(lambda: len(rows) == len(names) and all(r[1] == 'finished' for r in rows)), seconds, '%d finished files' % len(names), every=3)
    except Failed as e:
        states = [str(r[1]) for r in rows]
        raise Failed('%s; now %s' % (e, {state: states.count(state) for state in set(states)}))
    picture(run, name + '-finished', '%d finished files' % len(names))
    saved = []
    with tempfile.TemporaryDirectory() as here:  # the whole folder at once: a pull for each of 500 files takes minutes
        p.adb('pull', SAVE_DIR, here, timeout=300)
        for folder, _, inside in os.walk(here):
            for n in inside:
                if n.startswith(names[0][:9]):
                    with open(os.path.join(folder, n), 'rb') as f:
                        saved.append((n, hashlib.sha256(f.read()).hexdigest()))
    p.step('pulled %d files' % len(saved))
    young = {t.rsplit('/', 1)[1] for t in p.too_young(p.saved(names[0][:9] + '*'))}
    if young:
        run.note('%s: temp files of position writes that a kill cut short, too young to be removed: %s' % (name, sorted(young)))
        saved = [(n, sha) for n, sha in saved if n not in young]
    run.check(sorted(n for n, _ in saved) == names, '%s: the folder holds every file once and nothing else' % name, '%d files; %s' % (len(saved), differ([n for n, _ in saved])))
    want = {f.name: f.sha256() for f in files}
    bad = [n for n, sha in saved if want.get(n) != sha]
    run.check(saved and not bad, '%s: every saved file has the server\'s SHA-256' % name, '%d of %d differ %s' % (len(bad), len(saved), bad[:5]))


# ---- an update over Maglev 1.7

KEPT_STORES = {'maglev_settings': 'settings', 'maglev.browser.prefs.v1': 'browser settings', 'maglev.tabs.prefs.v1': 'tabs of the bar',
               'maglev.browser.bookmarks.v1': 'bookmarks', 'maglev.feeds.list.v1': 'feeds', 'maglev.feeds.seen.v1': 'feed items already seen'}
# Not chosen by anyone: what Maglev measures, when a feed was last read, and the number of the format.
MEASURED = {'isCharging', 'batteryPercentage', 'networkType', 'portForwardingStatus', 'mappedPort', 'ipFilterRulesCount', 'version'}
# None of these is what 1.7 starts with, so a setting that fell back to its default shows.
CHOSEN = {'appearance.mode': 'light', 'appearance.accent': 'cyan', 'appearance.fontStyle': 'mono', 'bandwidth.maxActiveDownloads': 1,
          'bandwidth.seedingRatioLimit': 2, 'notifications.downloads': 'each', 'browser.hideSmallFiles': False, 'browser.nameFilesAfterPage': False,
          'tabs.feeds': True, 'tabs.search': False}
# Settings that came after 1.7, with what someone who never saw them must get.
NEW_SETTINGS = {'browser.filesSort': 'largest', 'browser.sayFilesFound': True}


class Seeder:
    """One peer that has the whole file of a torrent, so a torrent downloads with no other machine. It speaks plain
    BitTorrent only: Maglev tries an encrypted connection first and then a plain one."""

    def __init__(self, info, body, rate, bind='127.0.0.1'):
        self.body, self.piece, self.rate = body, info['piece length'], rate
        self.hash, self.count = hashlib.sha1(bencode(info)).digest(), len(info['pieces']) // 20
        self.sent = []
        self.sock = socket.create_server((bind, 0))
        self.port = self.sock.getsockname()[1]
        threading.Thread(target=self.listen, daemon=True).start()

    def peers(self, host):
        """The compact list a tracker answers with."""
        return socket.inet_aton(host) + struct.pack('>H', self.port)

    def sent_since(self, t0):
        return sum(n for t, n in list(self.sent) if t >= t0)

    def listen(self):
        while True:
            try:
                connection = self.sock.accept()[0]
            except OSError:
                return
            threading.Thread(target=self.serve, args=(connection,), daemon=True).start()

    def serve(self, connection):
        def take(count):
            got = b''
            while len(got) < count:
                part = connection.recv(count - len(got))
                if not part:
                    raise ConnectionError('closed')
                got += part
            return got
        hello = b'\x13BitTorrent protocol'
        with connection:
            try:
                connection.settimeout(180)
                if take(1) != hello[:1] or take(19) != hello[1:] or take(28)[8:] != self.hash:
                    return
                take(20)
                connection.sendall(hello + bytes(8) + self.hash + b'-LN0001-lane-r-seed1')
                have = ('1' * self.count).ljust(-(-self.count // 8) * 8, '0')
                field = int(have, 2).to_bytes(len(have) // 8, 'big')
                connection.sendall(struct.pack('>IB', 1 + len(field), 5) + field)
                while True:
                    size = struct.unpack('>I', take(4))[0]
                    message = take(size)
                    if message[:1] == b'\x02':  # interested: unchoke it
                        connection.sendall(struct.pack('>IB', 1, 1))
                    elif message[:1] == b'\x06':
                        index, begin, length = struct.unpack('>III', message[1:13])
                        data = self.body[index * self.piece + begin:][:length]
                        if self.rate:
                            time.sleep(length / self.rate)
                        connection.sendall(struct.pack('>IBII', 9 + len(data), 7, index, begin) + data)
                        self.sent.append((time.time(), len(data)))
            except OSError:
                pass


def database(p, name, *queries):
    """The rows of each query on one of Maglev's own databases, read from a copy."""
    def read():
        with tempfile.TemporaryDirectory() as here:
            path = os.path.join(here, 'copy.db')
            for end in ('', '-wal'):
                there = shlex.quote('/data/data/%s/files/SQLite/%s%s' % (PKG, name, end))
                data = p.adb('exec-out', 'su 0 sh -c ' + shlex.quote('test ! -s {0} || cat {0}'.format(there)))
                if data:
                    with open(path + end, 'wb') as f:
                        f.write(data)
            try:
                with contextlib.closing(sqlite3.connect(path)) as db:
                    return [db.execute(q).fetchall() for q in queries]
            except sqlite3.DatabaseError as e:  # copied while Maglev was writing
                p.step('%s could not be read: %s' % (name, e))
                return None
    return p.wait(read, 40, 'readable copy of ' + name, every=2)


def stored(p):
    """Everything in the store that holds the settings, bookmarks and feeds, by key."""
    def value(text):
        try:
            return json.loads(text)
        except (TypeError, ValueError):
            return text
    return {k: value(v) for k, v in database(p, 'ExpoSQLiteStorage', 'SELECT key, value FROM storage')[0]}


def pages_and_tabs(p):
    pages, tabs, active = database(p, 'maglev-history.db', 'SELECT url, title FROM pages', 'SELECT id, url, title, position, group_id FROM tabs ORDER BY position',
                                   "SELECT value FROM meta WHERE key = 'active_tab'")
    return {'pages': sorted(pages), 'tabs': tabs, 'active': active}


def in_stats(p):
    """The finished transfers the Stats screen counts."""
    return {row[0] for row in database(p, 'maglev-stats.db', 'SELECT id FROM stats')[0]}


def lost_from(before, after, path=''):
    """What of before is not in after any more. A new field, or a new entry in a list, is fine: updates add them."""
    if isinstance(before, dict):
        now = after if isinstance(after, dict) else {}
        return [x for k, v in before.items() if k not in MEASURED for x in lost_from(v, now.get(k), path + '.' + k)]
    if isinstance(before, list):
        now = after if isinstance(after, list) else []
        return ['%s: %s' % (path, json.dumps(v)[:120]) for v in before if not any(not lost_from(v, w) for w in now)]
    return [] if before == after else ['%s: %r, now %r' % (path, before, after)]


def setting(state, key):
    """What the running app has for a setting, as its own dump says."""
    settings = (state or {}).get('appSettings') or {}
    at = settings if key.split('.')[0] in ('browser', 'tabs') else settings.get('app')
    for part in key.split('.'):
        at = at.get(part) if isinstance(at, dict) else None
    return at


def settings_in_use(p):
    return p.wait(lambda: (lambda s: s if s and setting(s, 'appearance.mode') is not None else None)(p.state()), 60, 'settings in the state dump')


def not_started(p):
    """The rows with the mark Not started, which Android keeps apart from the list itself."""
    raw = p.sh('su 0 cat /data/data/%s/shared_prefs/maglev_engine.xml 2>/dev/null' % PKG)
    try:
        return {s.text for s in ET.fromstring(raw).findall("set[@name='not_started']/string")}
    except ET.ParseError:
        return set()


def package_facts(p):
    said = p.sh('dumpsys package ' + PKG)
    return {k: (re.findall(r'\b%s=(.+?)(?: minSdk|$)' % k, said, re.M) or ['?'])[0].strip() for k in ('versionName', 'versionCode', 'firstInstallTime', 'lastUpdateTime')}


def all_rows(p, names, seconds=120):
    """The transfers by name, once every one of these is listed."""
    rows = []

    def look():
        nonlocal rows
        rows = p.rows()
        return set(names) <= {d.get('name') for d in rows}
    try:
        p.wait(look, seconds, 'complete list', every=2)
    except Failed:
        raise Failed('missing after %d s: %s' % (seconds, sorted(set(names) - {d.get('name') for d in rows})))
    return {d['name']: d for d in rows}, sorted(d['name'] for d in rows)


def file_facts(p, name):
    return [(path, p.sh('stat -c "%s bytes, written %Y" ' + shlex.quote(path)).strip()) for path in p.saved(name)]


def at_transfers(p):
    """Maglev on Transfers, from whatever screen the part before left open."""
    if not p.pid():
        p.launch()
    p.action('open', {'route': '/'}, must=False)
    # The dump of 1.7 does not say where it is. There the screen is read, while nothing on it changes yet.
    if route_of(p):
        where_it_opened(p, 60)
    else:
        p.ready()


def where_it_opened(p, seconds):
    """The route Maglev is on, from its own dump: Android 8 can't read a screen on which a running download changes the
    row every second."""
    route = p.wait(lambda: route_of(p), seconds, 'screen of Maglev')
    return p.wait(lambda: route_of(p) if route_of(p).startswith('/(tabs)') else None, 20, 'Transfers') if 'onboarding' not in route else route


def add_by_action(run, f):
    """Adds the link through the Add a link screen, with the action both versions have."""
    run.phone.action('add_link', {'url': run.server.url(f)})


def folder_on_the_phone(p):
    """Picks Download/Maglev/Lane as the download folder in Android's own picker."""
    p.sh('mkdir -p %s/Lane' % SAVE_DIR)
    p.action('open', {'route': '/settings/storage'})
    p.tap('Change folder')
    picker = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 20, 'folder picker')
    whole = lambda name: re.compile('^%s$' % re.escape(name))
    rooted = False
    for _ in range(8):
        time.sleep(2)
        nodes = p.nodes() or []
        # The deepest one on screen: the line on top repeats the folders above this one.
        step = next((name for name in ('Lane', 'Maglev', 'Download') if p.find(whole(name), nodes, package=picker)), None)
        if step:
            p.tap(whole(step), package=picker)
            if step == 'Lane':
                use_folder(p, picker, whole('Lane'))
                return
        elif not rooted:
            rooted = True
            p.tap(whole('Show roots'), package=picker)
            p.tap(whole(p.sh('getprop ro.product.model').strip()), package=picker)
    raise Failed('the picker never showed the folder Lane')


def tour(run, when):
    """The same six screens before and after the update."""
    p = run.phone
    for n, (name, route) in enumerate((('transfers', '/'), ('feeds', '/feeds'), ('browser', '/browse'), ('bookmarks', '/browser-bookmarks'), ('interface', '/settings/interface'), ('storage', '/settings/storage')), 1):
        p.action('open', {'route': route}, must=False)
        picture(run, 'r-%d-%s-%s' % (n, name, when), '%s %s the update' % (name, when), settle=3)
    p.action('open', {'route': '/'}, must=False)


def update_from_old(run):
    """Update from Maglev 1.7: everything a person has stays"""
    p = run.phone
    if not p.old_apk:
        raise Failed('this scenario needs --old-apk, the APK of Maglev 1.7 as ' + PKG)
    new_apk = p.apk
    # The new build is on the phone already, and Android refuses to put a lower version over it.
    p.adb('uninstall', PKG)
    p.apk = p.code = None
    p.install(p.old_apk)
    old = package_facts(p)
    run.note('from %s (%s)' % (old['versionName'], old['versionCode']))
    run.check(old['versionName'].startswith('1.7'), 'the old build is Maglev 1.7', old)
    had = {}
    settings_and_first_file(run, had)
    folder_feed_and_browser(run, had)
    unfinished_transfers(run, had)
    remember(run, had)
    tour(run, 'before')
    for f in had['running'], had['queued']:
        run.check(p.row(name=f.name)['state'] == had['rows'][f.name]['state'], 'before the update: %s is still %s' % (f.name, had['rows'][f.name]['state']))

    # As an update goes: Maglev is behind another app, and Android ends it to put the new one in place.
    p.sh('input keyevent KEYCODE_HOME')
    time.sleep(3)
    had['sent'], had['at'] = had['running'].sent_since(0), time.time()
    p.install(new_apk)
    p.apk = new_apk
    new = package_facts(p)
    p.step('updated to %s' % new)
    run.note('to %s (%s)' % (new['versionName'], new['versionCode']))
    run.check(new['firstInstallTime'] == old['firstInstallTime'] and new['lastUpdateTime'] != old['lastUpdateTime'], 'Android put it over the old one', '%s, then %s' % (old, new))
    try:
        p.wait(p.pid, 20, 'Maglev process')
        run.note('Android started Maglev by itself after the update')
    except Failed:
        run.note('Maglev did not run until it was opened')
    p.launch()
    first = where_it_opened(p, 120)
    picture(run, 'r-0-first-screen-after', 'the first screen after the update')
    if not run.check(first.startswith('/(tabs)'), 'setup is not shown again', first):
        return
    for name, work in (('rows', rows_after), ('settings, bookmark and feed', settings_after), ('browser', browser_after), ('new settings', new_settings_after)):
        run.part(name + ' after the update', work, had)
    tour(run, 'after')
    for name, work in (('running and queued', running_goes_on), ('paused', paused_goes_on), ('paused without ranges', paused_without_ranges_goes_on), ('torrent', torrent_goes_on),
                       ('not started', not_started_goes_on), ('new download', new_download_after), ('second restart', second_restart)):
        run.part(name + ' after the update', work, had)


def settings_and_first_file(run, had):
    p, s = run.phone, run.server
    p.ready()
    for key, value in CHOSEN.items():
        p.action('set_setting', {'key': key, 'value': value})
    state = settings_in_use(p)
    wrong = {k: setting(state, k) for k, v in CHOSEN.items() if setting(state, k) != v}
    run.check(not wrong, 'before the update: the settings were changed', wrong)
    # The version alone does not say it: a later build carries 1.7 too until its own release is named.
    newer = [k for k in NEW_SETTINGS if setting(state, k) is not None]
    run.check(not newer, 'the old build has none of the settings that came after 1.7', newer)
    had['done'] = f = s.add('lane-r-done.bin', 3 * MB)
    add_by_action(run, f)
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    run.check_file(f)


def folder_feed_and_browser(run, had):
    p, s = run.phone, run.server
    had['folder'] = False
    try:
        folder_on_the_phone(p)
        p.wait(lambda: 'Lane' in json.dumps(((stored(p).get('maglev_settings') or {}).get('settings') or {}).get('downloadFolder')), 30, 'saved download folder', every=2)
        had['folder'] = True
    except Failed as e:
        run.left_out = True
        run.note('download folder, not tested: %s' % e)
        p.sh('am force-stop ' + PKG)
        at_transfers(p)
    feed_with_new_items(run)
    for name in ('saved', 'open'):
        s.pages['/lane-r-%s.html' % name] = ('text/html', ('<!doctype html><title>Lane %s page</title><p>Lane %s page' % (name, name)).encode())
    had['saved'], had['open'] = s.base + '/lane-r-saved.html', s.base + '/lane-r-open.html'
    p.open_page(had['saved'], 0)
    p.wait(lambda: any(url == had['saved'] and title for url, title in pages_and_tabs(p)['pages']), 60, 'page with its title in the history', every=2)
    p.tap('More')
    p.tap('Bookmark')
    p.wait(lambda: any(b.get('url') == had['saved'] for b in stored(p).get('maglev.browser.bookmarks.v1') or []), 30, 'saved bookmark', every=2)
    p.open_page(had['open'], 0)
    p.wait(lambda: {had['saved'], had['open']} <= {t[1] for t in pages_and_tabs(p)['tabs']}, 60, 'two saved tabs', every=2)
    p.action('open', {'route': '/'}, must=False)


def unfinished_transfers(run, had):
    p, s = run.phone, run.server
    # The setting lets one download at a time, so each is paused before the next is added.
    for key, name, ranges in (('paused', 'lane-r-paused.bin', True), ('whole', 'lane-r-no-ranges.bin', False)):
        had[key] = f = s.add(name, 32 * MB if ranges else 24 * MB, rate=700 * KB, ranges=ranges)
        at_transfers(p)
        add_by_action(run, f)
        row = run.sent(f, 5 * MB, 60)
        p.action('transfer', {'id': row['id'], 'op': 'pause'})
        p.wait_row(lambda d: d['state'] == 'paused', 20, 'pause of ' + f.name, name=f.name)

    body = file_bytes('lane-r-torrent', 0, 12 * MB)
    had['torrent'] = Served('lane-r-torrent.bin', len(body), data=body)
    had['seeder'] = seeder = Seeder(torrent_info('lane-r-torrent.bin', body, True), body, 400 * KB)
    host = urllib.parse.urlsplit(s.base).hostname
    s.pages['/announce-r'] = ('text/plain', bencode({'interval': 60, 'peers': seeder.peers(host)}))
    s.pages['/t/lane-r.torrent'] = ('application/x-bittorrent', torrent('lane-r-torrent.bin', body, [s.base + '/announce-r'], private=True))
    p.action('add_torrent', {'source': s.base + '/t/lane-r.torrent', 'anyway': True})
    row = p.wait_row(lambda d: True, 40, 'torrent in the list', name='lane-r-torrent.bin')
    try:
        p.wait_row(lambda d: (d['progressBytes'] or 0) >= 3 * MB, 120, 'torrent under way', id=row['id'])
    except Failed as e:
        run.left_out = True
        run.note('the torrent goes into the update without data: %s; the peer sent %d bytes' % (e, seeder.sent_since(0)))
    p.action('transfer', {'id': row['id'], 'op': 'pause'})
    # A torrent's state is in capitals.
    p.wait_row(lambda d: d['state'].lower() == 'paused', 30, 'pause of the torrent', id=row['id'])

    had['later'] = f = s.add('lane-r-later.bin', 2 * MB)
    # The button, not "Add paused" in a list of links: only the button gives a row the mark Not started.
    p.action('add_link', {'url': s.url(f), 'start': False})
    p.tap('Add to queue')
    p.wait_row(lambda d: d['state'] == 'paused', 40, 'row added with Add to queue', name=f.name)
    # Slow enough to be still under way when the new build is in place.
    had['running'] = f = s.add('lane-r-running.bin', 150 * MB, rate=100 * KB)
    at_transfers(p)
    add_by_action(run, f)
    run.sent(f, MB, 60)
    had['queued'] = f = s.add('lane-r-queued.bin', 4 * MB)
    add_by_action(run, f)
    p.wait_row(lambda d: d['state'] == 'queued', 40, 'place in the queue for ' + f.name, name=f.name)


def remember(run, had):
    p = run.phone
    names = [had[k].name for k in ('done', 'paused', 'whole', 'torrent', 'later', 'running', 'queued')]
    time.sleep(3)  # the last write of a position can come just after the pause
    had['rows'], had['names'] = all_rows(p, names)
    run.check(had['names'] == sorted(names), 'before the update: seven transfers are listed', {n: brief(d) for n, d in had['rows'].items()})
    run.check(had['rows']['lane-r-running.bin']['state'] == 'downloading', 'before the update: one of them is running', brief(had['rows']['lane-r-running.bin']))
    run.check(0 < (had['rows']['lane-r-paused.bin']['progressBytes'] or 0) < had['paused'].size, 'before the update: one is paused in the middle', brief(had['rows']['lane-r-paused.bin']))
    had['marks'] = p.wait(lambda: not_started(p), 30, 'mark Not started', every=2)
    had['stored'], had['browser'] = stored(p), pages_and_tabs(p)
    missing = [what for key, what in KEPT_STORES.items() if not had['stored'].get(key)]
    run.check(not missing, 'before the update: 1.7 saved settings, bookmark and feed', missing)
    had['file'] = file_facts(p, had['done'].name)
    had['stats'] = in_stats(p)
    run.check(had['stats'], 'before the update: Stats has the finished download', had['stats'])
    p.step('before the update', stored={k: had['stored'].get(k) for k in KEPT_STORES}, browser=had['browser'], file=had['file'])


def rows_after(run, had):
    p = run.phone
    rows, names = all_rows(p, had['names'])
    run.check(names == had['names'], 'every transfer is there once, and no other', names)
    for key in ('done', 'paused', 'whole', 'torrent', 'later', 'queued'):
        name = had[key].name
        was = had['rows'][name]
        try:
            # A torrent is looked through for a moment first.
            now = p.wait_row(lambda d: d['state'] == was['state'], 60, 'state %s of %s' % (was['state'], name), name=name)
        except Failed:
            now = p.row(name=name) or {}
        same = all(now.get(k) == was.get(k) for k in ('id', 'state', 'pausedBy'))
        # Without ranges nothing of the bytes can be used again, so what the row says about them is no promise. A size
        # nobody had asked for yet may be known by now.
        if key != 'whole':
            same = same and (now.get('progressBytes') or 0) == (was.get('progressBytes') or 0) and was.get('totalBytes') in (None, 0, now.get('totalBytes'))
        run.check(same, '%s: same state and bytes' % name, 'was %s, now %s' % (brief(was), brief(now)))
    run.check(had['marks'] <= not_started(p), 'the row added with Add to queue still waits as Not started', not_started(p))
    f = had['running']
    now = p.wait_row(lambda d: d['state'] == 'downloading', 90, 'running ' + f.name, name=f.name)
    run.check(now['id'] == had['rows'][f.name]['id'], 'the running download goes on by itself', brief(now))
    run.check(file_facts(p, had['done'].name) == had['file'] and not had['done'].sent_since(had['at']), 'the finished file was not touched or fetched again', '%s, then %s' % (had['file'], file_facts(p, had['done'].name)))
    run.check_file(had['done'])


def check_settings(run, had, when):
    p = run.phone
    state = settings_in_use(p)
    wrong = {k: setting(state, k) for k, v in CHOSEN.items() if setting(state, k) != v}
    run.check(not wrong, '%s: Maglev uses the settings that were chosen' % when, wrong)
    engine = (state.get('settings') or {}).get('max_active_downloads')
    run.check(engine == 1, '%s: the engine has the number of simultaneous downloads' % when, engine)
    now = stored(p)
    for key, what in KEPT_STORES.items():
        before = had['stored'].get(key) or []
        if key == 'maglev.feeds.list.v1':
            before = [{k: f[k] for k in ('id', 'url', 'name')} for f in before]
        gone = lost_from(before, now.get(key))
        run.check(not gone, '%s: nothing of the saved %s is lost' % (when, what), '; '.join(gone)[:600])
    return now


def settings_after(run, had):
    p = run.phone
    at_transfers(p)
    now = check_settings(run, had, 'after the update')
    gone = sorted(set(had['stored']) - set(now))
    if gone:
        run.note('keys 1.7 saved that are gone: ' + ', '.join(gone))
    run.check(had['stats'] <= in_stats(p), 'Stats still has what 1.7 counted', in_stats(p))
    p.action('open', {'route': '/browser-bookmarks'}, must=False)
    run.check(p.offered(re.compile('Lane saved page'), 40), 'the bookmark is on the Bookmarks screen')
    p.action('open', {'route': '/feeds'}, must=False)
    run.check(p.offered(re.compile('^1 feed · 3 new$'), 60), 'the feed is there with its three new items')
    height = int(re.search(r'\d+x(\d+)', p.sh('wm size'))[1])
    p.action('open', {'route': '/settings/interface'}, must=False)
    time.sleep(2)
    colour = p.pixel(3, height // 2)
    run.check(sum(colour) / 3 > 180, 'the screen is still light', colour)


def browser_after(run, had):
    p = run.phone
    # Read before the browser opens: what the update itself did to the saved tabs.
    now = pages_and_tabs(p)
    run.check(now['tabs'] == had['browser']['tabs'] and now['active'] == had['browser']['active'], 'the open tabs are saved as they were', '%s, then %s' % (had['browser'], now))
    run.check(set(had['browser']['pages']) <= set(now['pages']), 'the history is kept', now['pages'])
    at_transfers(p)
    p.action('open', {'route': '/browse'}, must=False)
    p.wait(lambda: ((p.state() or {}).get('browser') or {}).get('pageUrl') == had['open'], 90, 'page of the open tab')
    run.check(True, 'the browser opens on the tab that was open')
    now = pages_and_tabs(p)
    run.check([t[1] for t in now['tabs']] == [t[1] for t in had['browser']['tabs']], 'the browser has the same tabs', now['tabs'])


def new_settings_after(run, had):
    p = run.phone
    at_transfers(p)
    state = settings_in_use(p)
    for key, value in NEW_SETTINGS.items():
        run.check(setting(state, key) == value, '%s starts at its default' % key, setting(state, key))
    for route, label, on in (('/settings/interface', 'Show tab names', True), ('/settings/notifications', 'Reminders', False)):
        p.action('open', {'route': route}, must=False)
        run.check(the_switch(p, label).checked == on, '%s is %s' % (label, 'on' if on else 'off'))
        p.shot(label)


def running_goes_on(run, had):
    p, f, queued = run.phone, had['running'], had['queued']
    at_transfers(p)
    f.rate = 12 * MB
    p.wait_row(lambda d: d['state'] == 'finished', 180, 'finished ' + f.name, name=f.name)
    run.check_file(f)
    again = f.reached_since(had['at']) - (f.size - had['sent'])
    run.check(again <= 4 * MB, 'the running download went on from its saved position', '%d bytes asked for again of the %d sent before' % (max(again, 0), had['sent']))
    p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished ' + queued.name, name=queued.name)
    run.check(True, 'the queued one started by itself when its turn came')
    run.check_file(queued)


def resume_and_finish(run, f):
    """Resumes a row the way a person does. Gives the moment before."""
    p = run.phone
    at_transfers(p)
    resumed = time.time()
    f.rate = 6 * MB
    p.tap('Resume ' + f.name)
    p.wait_row(lambda d: d['state'] == 'finished', 150, 'finished ' + f.name, name=f.name)
    run.check_file(f)
    left = [path.rsplit('/', 1)[1] for path in p.saved(f.name.rsplit('.', 1)[0] + '*')]
    run.check(left == [f.name], '%s: one file and nothing beside it' % f.name, left)
    return resumed


def paused_goes_on(run, had):
    f, held = had['paused'], had['rows'][had['paused'].name]['progressBytes']
    resumed = resume_and_finish(run, f)
    again = f.reached_since(resumed) - (f.size - held)
    run.check(again <= MB, 'the paused download went on from the position 1.7 saved', '%d bytes asked for again of the %d kept' % (max(again, 0), held))
    run.check(f.sent_since(had['at']) - f.sent_since(resumed) < KB, 'nothing of it was fetched before it was resumed')


def paused_without_ranges_goes_on(run, had):
    resume_and_finish(run, had['whole'])


def torrent_goes_on(run, had):
    p, f, seeder = run.phone, had['torrent'], had['seeder']
    held, resumed, seeder.rate = had['rows'][f.name]['progressBytes'] or 0, time.time(), 0
    at_transfers(p)
    p.action('transfer', {'id': had['rows'][f.name]['id'], 'op': 'resume'})
    try:
        p.wait_row(lambda d: d['progressBytes'] == f.size and d['state'].lower() != 'paused', 150, 'whole torrent', name=f.name)
    except Failed as e:
        if held:
            raise
        raise Skipped('the lane\'s peer never got through, before the update or after it: %s' % e)
    run.check_file(f)
    again = seeder.sent_since(resumed) - (f.size - held)
    run.check(again <= 2 * MB, 'the torrent went on from the pieces it had', '%d bytes asked for again of the %d kept' % (max(again, 0), held))


def not_started_goes_on(run, had):
    p, f = run.phone, had['later']
    row = p.row(name=f.name) or {}
    run.check(row.get('state') == 'paused' and had['marks'] <= not_started(p), 'the row added with Add to queue did not start by itself', brief(row))
    at_transfers(p)
    p.action('transfer', {'id': row.get('id'), 'op': 'resume'})
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    run.check_file(f)


def new_download_after(run, had):
    p = run.phone
    had['new'] = f = run.server.add('lane-r-new.bin', 2 * MB)
    at_transfers(p)
    add_by_action(run, f)
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    run.check_file(f)
    if had['folder']:
        run.check(all('/Lane/' in path for path in p.saved(f.name)), 'a new download goes to the folder chosen in 1.7', p.saved(f.name))


def second_restart(run, had):
    p = run.phone
    at_transfers(p)
    before, names = all_rows(p, had['names'])
    p.kill()
    p.launch()
    first = p.see(re.compile('^(Get started|Transfers)$'), 90)
    run.check(first.matches('Transfers'), 'the second start goes straight to Transfers')
    _, again = all_rows(p, names)
    run.check(again == names, 'the second start lists the same transfers', again)
    for name, was in before.items():
        try:
            now = p.wait_row(lambda d: d['state'] == was['state'] and d['progressBytes'] == was['progressBytes'], 60, 'same row for ' + name, name=name)
        except Failed:
            now = p.row(name=name)
        run.check(now and now['state'] == was['state'] and now['progressBytes'] == was['progressBytes'], '%s: the same after the second start' % name, 'was %s, now %s' % (brief(was), brief(now)))
    check_settings(run, had, 'after the second start')
    picture(run, 'r-7-second-start', 'Transfers after the second start')



# ---- the Found button, since 1.8

# What the sign of the button is drawn in, on the OLED theme with the lime accent (constants/theme.ts).
SIGN_COLOURS = {'failed': (0xFF, 0x4D, 0x79), 'downloading': (0x00, 0xE5, 0xFF), 'waiting': (0x8B, 0x94, 0x9E), 'finished': (0xCC, 0xFF, 0x00),
                'found': (0xF3, 0xF4, 0xF6), 'none': (0x9C, 0xA3, 0xAF)}


# The number's tag: 16% of the text colour over the raised surface of the dark theme, as in FilesButton.tsx.
TAG_COLOUR = tuple(round(a + 0.16 * (b - a)) for a, b in zip((0x16, 0x1B, 0x22), SIGN_COLOURS['found']))


def dots(data, box, colour, step=1):
    """The points of this colour in a part of a raw screencap, as (x, y)."""
    width, height, head = raw_size(data)
    if head not in (12, 16):
        raise Failed('no picture of the screen: %d bytes for %d by %d' % (len(data), width, height))
    left, top, right, low = max(int(box[0]), 0), max(int(box[1]), 0), min(int(box[2]), width), min(int(box[3]), height)
    got = []
    for y in range(top, low, step):
        row = data[head + (y * width + left) * 4:head + (y * width + right) * 4]
        got += [(left + x, y) for x in range(0, right - left, step) if all(abs(row[x * 4 + i] - colour[i]) <= 5 for i in range(3))]
    return got


def dp_of(p):
    return int(re.findall(r'(\d+)', p.sh('wm density'))[-1]) / 160


def raw_screen(p):
    return p.raw_screen()


def sign_in(data, box, dp):
    """The sign on the button by its colour. The number's tag ends 13 dp down, above every sign, and the line starts 41 dp down."""
    face = (box[0] + 4 * dp, box[1] + 14 * dp, box[2] - 4 * dp, box[1] + 38 * dp)
    count = {name: len(dots(data, face, colour, 2)) for name, colour in SIGN_COLOURS.items()}
    best = max(count, key=count.get)
    return best if count[best] >= 8 else 'no sign: %s' % count


def line_in(data, box, dp):
    """How much of the line at the foot of the button is filled, 0 to 1. The line is 3 dp high and 4 dp above the edge."""
    left, right, y = box[0] + 12 * dp, box[2] - 12 * dp, int(box[3] - 5.5 * dp)
    return len(dots(data, (left, y, right, y + 1), SIGN_COLOURS['downloading'])) / (right - left)


def found_says(run, rule, words, sign, seconds=60, box=None):
    """Waits until the button's spoken label has these words after Found and it shows this sign. Gives its box, or None.
    box: where it was. Android 8 can't read a screen that changes all the time; then the sign alone decides, and a note says so."""
    p, dp, last, read = run.phone, dp_of(run.phone), ['no button', ''], [False]

    def look():
        nodes = p.nodes()
        if nodes is None:
            return None
        read[0] = True
        node = p.find(FILES_BUTTON, nodes)
        if not node:
            return None
        last[:] = node.desc or node.text, sign_in(raw_screen(p), node.box, dp)
        return node.box if re.search('^Found, %s$' % words, last[0]) and last[1] == sign else None
    try:
        got = p.wait(look, seconds, 'that')
    except Failed:
        got = None
        if box and not read[0]:
            last[:] = 'nothing, the screen could not be read', sign_in(raw_screen(p), box, dp)
            got = box if last[1] == sign else None
            run.note('%s: only its sign was checked, the screen could not be read' % rule)
    run.check(got, rule, 'it says %r with the sign %r' % tuple(last))
    return got


def clean_start(p):
    """A newly started Maglev with nothing under way, on the theme the colours are known of. It asks Maglev and not the
    screen where it is, since a download of the part before can still run."""
    p.sh('am force-stop ' + PKG)
    p.launch()
    if 'onboarding' in where_it_opened(p, 120):
        p.ready()
    for row in p.rows():
        if row.get('state') != 'finished':
            p.action('transfer', {'id': row['id'], 'op': 'remove'}, must=False)
    for key, value in {'appearance.mode': 'oled', 'appearance.accent': 'lime', 'bandwidth.maxActiveDownloads': 5, 'browser.filesSort': 'name',
                       'browser.nameFilesAfterPage': False, 'browser.hideSmallFiles': False}.items():
        p.action('set_setting', {'key': key, 'value': value})


def found_page(run, name, served, route='/browse'):
    """A page with links to these files, in a newly started Maglev."""
    link_page(run.server, '/%s.html' % name, served)
    clean_start(run.phone)
    if route == '/browser':
        run.phone.action('set_setting', {'key': 'tabs.browser', 'value': False})
    run.phone.open_page(run.server.base + '/%s.html' % name, min(len(served), 100), route)


def lane_files(run, name, count, size=40 * MB, rate=100 * KB):
    """Slow enough that one percent takes four seconds: Android reads a screen only once it stood still for a second."""
    return [run.server.add('lane-s-%s-%03d.zip' % (name, n), size, rate=rate, kind='application/zip') for n in range(1, count + 1)]


def start_found(run, f):
    """Starts one file of the page in front from its list, and waits for its first bytes."""
    p = run.phone
    p.tap(p.files_button())
    p.tap(re.compile('^%s, ' % re.escape(f.name)))
    p.tap('Start', 60)
    return run.sent(f, 200 * KB, 60)


def stop_it(f):
    """The site refuses the file from now on, also to the connection that is open."""
    f.status = 403
    f.cut()


def found_button(run):
    """The Found button: number, line, pause, check, warning, Remove, all images, both sides, large text, no Browser tab"""
    p = run.phone
    if not p.build_says(' paused or waiting'):
        raise Skipped('this build has no Found button')
    p.sh('settings put secure accessibility_interactive_ui_timeout_ms 30000')
    try:
        for name, work in (('number', found_number), ('line, pause and check mark', found_line), ('warning for one file', found_warning), ('warning in a batch', found_batch),
                           ('Remove and Undo', found_remove), ('download removed and back', found_removed_download), ('all images', found_all_images),
                           ('both sides', found_both_sides), ('largest text', found_large_text), ('light and dark', found_looks), ('Browser tab hidden', found_without_the_tab)):
            run.part('Found button, ' + name, work)
    finally:
        p.sh('settings delete secure accessibility_interactive_ui_timeout_ms')
        p.sh('settings put system font_scale 1.0')
        p.sh('am force-stop ' + PKG)


def check_tag(run, what, box, shown, scale=1):
    """The number's tag over the top right corner: there or not, and whole on the screen. Gives its width."""
    p, dp = run.phone, dp_of(run.phone)
    data = raw_screen(p)
    width = struct.unpack('<I', data[:4])[0]
    tag = dots(data, (box[0] - 9 * dp, box[1] - 22 * dp * scale, width, box[1] + 13 * dp + 1), TAG_COLOUR)
    if not shown:
        run.check(not tag, '%s: there is no number' % what, '%d points in the colour of the tag' % len(tag))
        return None
    if not run.check(len(tag) > 100, '%s: there is a number in the corner' % what, '%d points in the colour of the tag' % len(tag)):
        return None
    left, right = min(x for x, _ in tag), max(x for x, _ in tag)
    run.check(right < width - 1, '%s: the number is whole on the screen' % what, 'from %d to %d of %d' % (left, right, width))
    return right - left


def found_number(run):
    p, wide = run.phone, {}
    for count, words, sign in ((0, 'no files', 'none'), (3, '3 files', 'found'), (120, '120 files', 'found')):
        found_page(run, 'lane-s-number-%d' % count, lane_files(run, 'n%d' % count, count, size=4 * KB, rate=0))
        box = found_says(run, '%s: the button says so and has its sign' % words, words, sign)
        picture(run, 's-number-%d' % count, 'the Found button of a page with %s%s' % (words, ': it has to read 99+' if count > 99 else ''))
        if not box:
            continue
        dp = dp_of(p)
        run.check(all(abs(n / dp - 48) <= 1 for n in (box[2] - box[0], box[3] - box[1])), '%s: the button is 48 dp wide and high' % words, box)
        heard = p.wait(lambda: (lambda nodes: p.find(FILES_BUTTON, nodes) and nodes)(p.nodes(heard=True)), 20, 'Found button for a screen reader')
        loose = [n.text for n in heard if re.fullmatch(r'\d+\+?', n.text) and n.box[0] >= box[0] - 9 * dp and n.box[3] <= box[3] + 2]
        run.check(not loose, '%s: a screen reader hears no loose number' % words, loose)
        wide[count] = check_tag(run, words, box, count > 0)
    if wide.get(3) and wide.get(120):
        run.check(wide[120] > wide[3], 'the number of 120 files is wider than that of 3', wide)


def found_line(run):
    p = run.phone
    files = lane_files(run, 'line', 3)
    f = files[0]
    found_page(run, 'lane-s-line', files)
    at = found_says(run, 'before a download the button only counts', '3 files', 'found')
    row = start_found(run, f)
    box = found_says(run, 'one download: the button says it and turns cyan', '3 files, 1 downloading', 'downloading', 120, at)
    if not box:
        raise Failed('without a running download there is no line to look at')
    dp = dp_of(p)
    first = line_in(raw_screen(p), box, dp)
    f.rate = 3 * MB
    p.wait(lambda: f.sent_since(0) >= 20 * MB, 60, 'half of the file sent', every=0.1)
    f.rate = 100 * KB
    time.sleep(5)
    second, done = line_in(raw_screen(p), box, dp), (p.row(id=row['id'])['progressBytes'] or 0) / f.size
    picture(run, 's-line', 'the line at the foot of the Found button at about half')
    run.check(second > first + 0.2 and abs(second - done) < 0.12, 'the line follows the download', '%.2f, then %.2f with %.2f of the file here' % (first, second, done))
    p.action('transfer', {'id': row['id'], 'op': 'pause'})
    box = found_says(run, 'paused: the button says it and shows the pause sign', '3 files, 1 paused or waiting', 'waiting') or box
    run.check(line_in(raw_screen(p), box, dp) == 0, 'paused: the line is gone')
    picture(run, 's-paused', 'the Found button with a paused download')
    f.rate = 12 * MB
    p.action('transfer', {'id': row['id'], 'op': 'resume'})
    seen, _ = watch_for_check(run, box, 60, 's-check')
    run.check(seen and 2 <= seen[-1] - seen[0] <= 9, 'finished: a check mark shows for about four seconds', 'from %.1f to %.1f s' % (seen[0], seen[-1]) if seen else 'never seen')
    found_says(run, 'after the check mark the button is as before', '3 files', 'found')
    p.wait_row(lambda d: d['state'] == 'finished', 30, 'finished ' + f.name, id=row['id'])
    run.check_file(f)


def watch_for_check(run, box, seconds, name=None):
    """When the check mark was on the button, in seconds, and the last sign seen. Reading the screen is too slow for it, so
    it goes by the colour in picture after picture. It stops once the mark has gone again."""
    p, dp, seen, sign = run.phone, dp_of(run.phone), [], ''
    t0 = time.monotonic()
    while time.monotonic() - t0 < seconds:
        at, sign = time.monotonic() - t0, sign_in(raw_screen(p), box, dp)
        if sign == 'finished':
            seen.append(at)
            if name and len(seen) == 1:
                picture(run, name, 'the check mark on the Found button', settle=0)
        elif seen:
            break
    return seen, sign


def found_warning(run):
    p = run.phone
    files = lane_files(run, 'warn', 3)
    found_page(run, 'lane-s-warn', files)
    start_found(run, files[1])
    stop_it(files[1])
    found_says(run, 'one refused file: the button warns', '3 files, 1 failed', 'failed', 120)
    picture(run, 's-warning', 'the warning on the Found button after the site refused a file')
    p.tap(p.files_button())
    p.wait(p.listed_files, 30, 'rows in Found')
    picture(run, 's-warning-list', 'the list with the refused file')
    p.sh('input keyevent KEYCODE_BACK')
    found_says(run, 'once the list was opened the warning is gone', '3 files', 'found')


def found_batch(run):
    p = run.phone
    files = lane_files(run, 'batch', 4)
    found_page(run, 'lane-s-batch', files)
    at = found_says(run, 'a batch: the button counts its files', '4 files', 'found')
    p.tap(p.files_button())
    select_files(p)
    p.tap('Select all')
    p.tap('Download (4)')
    p.tap('Start')
    for f in files:
        run.sent(f, 100 * KB, 90)
    found_says(run, 'a batch: the button counts its four downloads', '4 files, 4 downloading', 'downloading', 120, at)
    stop_it(files[2])
    found_says(run, 'a batch: one refused file warns while the others go on', '4 files, 1 failed, 3 downloading', 'failed', 120, at)
    picture(run, 's-warning-batch', 'the warning while three files of the batch go on')


def found_remove(run):
    p = run.phone
    files = lane_files(run, 'remove', 3, size=4 * KB, rate=0)
    found_page(run, 'lane-s-remove', files)
    p.tap(p.files_button())
    p.tap('Remove %s from the list' % files[0].name)
    undo_removal(run, 'Removed %s.' % files[0].name, 's-removed', 'the list after Remove, with Undo')
    run.check(p.wait(lambda: len(p.listed_files()) == 3, 20, 'three rows after Undo'), 'Undo brings the row back')
    p.sh('input keyevent KEYCODE_BACK')
    found_says(run, 'after Undo the button counts three files again', '3 files', 'found')
    p.tap(p.files_button())
    p.tap('Remove %s from the list' % files[0].name)
    p.wait(lambda: len(p.listed_files()) == 2, 20, 'two rows after Remove')
    p.sh('input keyevent KEYCODE_BACK')
    found_says(run, 'after Remove the button counts two files', '2 files', 'found')


def found_removed_download(run):
    """A finished download taken off Transfers and brought back is no news: no second check mark."""
    p = run.phone
    files = lane_files(run, 'back', 2, size=2 * MB, rate=0)
    found_page(run, 'lane-s-back', files)
    row = start_found(run, files[0])
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + files[0].name, id=row['id'])
    box = found_says(run, 'finished: the button is quiet again', '2 files', 'found')
    if not box:
        return
    p.action('transfer', {'id': row['id'], 'op': 'remove_keep_files'})
    p.action('undo')
    seen, sign = watch_for_check(run, box, 6)
    run.check(not seen, 'removed from Transfers and brought back: no second check mark', 'seen at %s, last sign %s' % (seen, sign))
    run.check(p.row(id=row['id']), 'Undo brought the download back')
    found_says(run, 'removed and brought back: the button stays quiet', '2 files', 'found')


def found_all_images(run):
    p, s = run.phone, run.server

    def image(name, side):
        data = noise_png(side, name)
        return s.url(s.add('lane-s-%s.png' % name, len(data), data=data, kind='image/png'))
    # Two large ones: a list with one file has no Sort and filter (FoundTray), as there is nothing to sort.
    big, small, back = [image('big-%d' % n, 240) for n in (1, 2)], [image('small-%d' % n, 48) for n in range(1, 6)], image('back', 64)
    page = '<!doctype html><title>Lane images</title>%s<p>%s<div style="width:200px;height:90px;background-image:url(%s)"></div>' % (''.join('<img src="%s"> ' % u for u in big), ''.join('<img src="%s"> ' % u for u in small), back)
    clean_start(p)
    s.pages['/lane-s-images.html'] = ('text/html', page.encode())
    p.open_page(s.base + '/lane-s-images.html', 2)
    found_says(run, 'at first only the large pictures are counted', '2 files', 'found')

    def switch(on):
        word = 'on' if on else 'off'
        p.tap(p.files_button())
        p.tap(re.compile('^Sort and filter'))
        turn(p, 'Show all images', on)
        picture(run, 's-all-images-switch-' + word, 'Sort and filter with All images turned ' + word)
        p.tap('Done')
        picture(run, 's-all-images-' + word, 'the list with All images turned ' + word, settle=3)
        p.sh('input keyevent KEYCODE_BACK')
    switch(True)
    found_says(run, 'All images: five small pictures and one background come too', '8 files', 'found')
    switch(False)
    found_says(run, 'All images off: they go again', '2 files', 'found')


def hold_and_drag(p, start, end):
    """Holds a finger still for a second and then moves it. A plain swipe never lifts the button."""
    usage = p.sh('input 2>&1')
    if 'motionevent' in usage:
        points = [(start[0] + (end[0] - start[0]) * n // 4, start[1] + (end[1] - start[1]) * n // 4) for n in range(1, 5)]
        p.sh('input motionevent DOWN %d %d; sleep 1; ' % start + ''.join('input motionevent MOVE %d %d; ' % at for at in points) + 'input motionevent UP %d %d' % end)
    elif 'draganddrop' in usage:
        p.sh('input draganddrop %d %d %d %d 5000' % (start + end))
    else:
        # Android 7 has neither. A swipe of 8 dp a second stays within what Android still takes for a finger that holds
        # still until the button is lifted, and then goes on to the same end.
        seconds = ((end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2) ** 0.5 / dp_of(p) / 8
        p.sh('input swipe %d %d %d %d %d' % (start + end + (round(seconds * 1000),)), timeout=60 + seconds)
    p.step('hold at %s and drag to %s' % (start, end))
    time.sleep(1)


def found_both_sides(run):
    p = run.phone
    files = lane_files(run, 'side', 3, size=4 * KB, rate=0)
    found_page(run, 'lane-s-side', files)
    width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
    box = found_says(run, 'the button is there', '3 files', 'found')
    if not box:
        return
    dp, right = dp_of(p), width - box[2]
    run.check(box[0] > width // 2, 'it starts on the right', box)
    middle, end = ((box[0] + box[2]) // 2, (box[1] + box[3]) // 2), (width // 4, height // 2)
    p.sh('input swipe %d %d %d %d 200' % (middle + end))
    time.sleep(1)
    after = p.find(FILES_BUTTON)
    run.check(after and after.box == box, 'a quick swipe over it does not move it', after and after.box)
    hold_and_drag(p, middle, end)
    box = found_says(run, 'held and dragged, it is still the same button', '3 files', 'found')
    picture(run, 's-left', 'the Found button on the left side')
    run.check(box and box[2] < width // 2 and abs(box[0] - right) <= dp + 1, 'on the left it is as far from the edge as on the right', '%s; it was %d from the right edge' % (box, right))
    run.check(box and abs((box[1] + box[3]) // 2 - end[1]) < height // 6, 'it stays at the height it was let go', box)
    clean_start(p)
    p.open_page(run.server.base + '/lane-s-side.html', 3)
    again = found_says(run, 'after a restart the button is there', '3 files', 'found')
    run.check(again and box and max(abs(a - b) for a, b in zip(again, box)) <= 3, 'after a restart it is in the same place', '%s, then %s' % (box, again))
    p.tap(p.files_button())
    run.check(p.wait(lambda: len(p.listed_files()) == 3, 30, 'three rows'), 'on the left a tap opens the list')


def stream_with_choices(server):
    """A stream with six qualities and five languages: more rows than fit on its card."""
    small = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nlane-s-0.ts\n#EXTINF:4,\nlane-s-1.ts\n#EXT-X-ENDLIST\n'
    server.pages['/lane-s-part.m3u8'] = ('application/vnd.apple.mpegurl', small.encode())
    lines = ['#EXTM3U', '#EXT-X-VERSION:4']
    for n, (code, name) in enumerate((('en', 'English'), ('es', 'Español'), ('fr', 'Français'), ('hi', 'हिन्दी'), ('ja', '日本語'))):
        lines.append('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="%s",NAME="%s",DEFAULT=%s,AUTOSELECT=YES,URI="/lane-s-part.m3u8"' % (code, name, 'NO' if n else 'YES'))
    for high in (1080, 720, 540, 480, 360, 240):
        lines += ['#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="a"' % (high * 4000, high * 16 // 18 * 2, high), '/lane-s-part.m3u8']
    text = '\n'.join(lines + ['']).encode()
    return server.add('lane-s-choices.m3u8', len(text), data=text, kind='application/vnd.apple.mpegurl')


def found_looks(run):
    """Pictures for a person: the button, its list and the card of a stream, in the light and in the dark theme."""
    p = run.phone
    stream = stream_with_choices(run.server)
    for mode, look in (('light', 'light'), ('oled', 'dark')):
        for count in (3, 120):
            found_page(run, 'lane-s-look-%d' % count, lane_files(run, 'look%d' % count, count, size=4 * KB, rate=0))
            if mode == 'light':
                path = '/lane-s-look-%d.html' % count
                kind, page = run.server.pages[path]
                run.server.pages[path] = (kind, page.replace(b'background:#000;color:#eee', b'background:#fff;color:#111').replace(b'#8cf', b'#15c'))
            p.action('set_setting', {'key': 'appearance.mode', 'value': mode})
            p.open_page(run.server.base + '/lane-s-look-%d.html' % count, min(count, 100))
            run.check(p.wait(lambda: p.find(FILES_BUTTON), 30, 'Found button'), '%s theme, %d files: the button is there' % (look, count))
            picture(run, 's-look-%s-%d' % (look, count), 'the Found button in the %s theme, %d files' % (look, count))
        p.tap(p.files_button())
        p.wait(lambda: len(p.listed_files()) > 3, 60, 'the list')
        picture(run, 's-look-%s-list' % look, 'the list of 120 files in the %s theme' % look)
        found_page(run, 'lane-s-look-stream', [stream])
        p.action('set_setting', {'key': 'appearance.mode', 'value': mode})
        p.tap(p.files_button())
        # The file never gets the name of the playlist, so the row has the title of the page, as the saved file will.
        p.tap(re.compile('^Lane files, .*HLS'))
        p.see('Video stream', 60)
        p.see(re.compile('1080p'), 60)
        time.sleep(3)
        picture(run, 's-look-%s-stream' % look, 'the card of a stream in the %s theme, at rest' % look)
        width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
        p.sh('input swipe %d %d %d %d 900' % (width // 2, height * 3 // 4, width // 2, height // 2), timeout=60)
        picture(run, 's-look-%s-stream-moved' % look, 'the same card right after a scroll')


def found_large_text(run):
    p = run.phone
    p.sh('settings put system font_scale 2.0')
    try:
        for count in (3, 120):
            found_page(run, 'lane-s-large-%d' % count, lane_files(run, 'large%d' % count, count, size=4 * KB, rate=0))
            what = '200 percent text, %d files' % count
            box = found_says(run, what + ': the button has its sign', '%d files' % count, 'found')
            picture(run, 's-large-text-%d' % count, 'the Found button at 200 percent text on a page with %d files' % count)
            if box:
                check_tag(run, what, box, True, 1.6)
                covered = dots(raw_screen(p), (box[0], box[1] + 14 * dp_of(p), box[2], box[3]), TAG_COLOUR)
                # The soft edge of the sign has a few points of the same grey. One row of the number has fifty and more.
                run.check(len(covered) <= 12, what + ': the number stays above the sign', '%d points: %s' % (len(covered), covered[:3]))
    finally:
        p.sh('settings put system font_scale 1.0')


def found_without_the_tab(run):
    p = run.phone
    files = lane_files(run, 'tab', 3)
    try:
        found_page(run, 'lane-s-tab', files, '/browser')
        run.check('/browser' in route_of(p), 'with the Browser tab hidden the browser opens on top of the tabs', route_of(p))
        at = found_says(run, 'no Browser tab: the button is there', '3 files', 'found')
        start_found(run, files[0])
        found_says(run, 'no Browser tab: the button follows the download', '3 files, 1 downloading', 'downloading', 120, at)
        picture(run, 's-tab-hidden', 'the Found button in the browser on top of the tabs')
        p.action('back', must=False)
        p.wait(lambda: '/browser' not in route_of(p), 20, 'end of the browser')
        stop_it(files[0])
        p.wait_row(lambda d: d['state'] not in ('downloading', 'queued', 'resolving'), 120, 'stop of ' + files[0].name, name=files[0].name)
        p.open_page(run.server.base + '/lane-s-tab.html', 3, '/browser')
        found_says(run, 'no Browser tab: a download that failed while the browser was closed still warns', '3 files, 1 failed', 'failed')
    finally:
        p.action('set_setting', {'key': 'tabs.browser', 'value': True}, must=False)



# ---- a download that goes on after what its site asks for, since 1.8

# Paths that ad lists block on any site. Which of them the lists of this build do block is found out first.
AD_PATHS = ('/pagead/js/adsbygoogle.js', '/ads/ads.js', '/adserver/ad.js', '/prebid-ads.js', '/show_ads.js', '/ad-manager/ad.js', '/banner-ads/ad.js', '/advertisement.js')
HTML = ('Content-Type', 'text/html; charset=utf-8')
FRESH = ('Cache-Control', 'no-store')


class CheckSite:
    """A made-up site of this server with one file and a page. Once it is shut it refuses both until a person has tapped
    the page: that is this script, on a page of its own, and no real check is ever involved."""

    ANSWERS = {'check': (503, [('cf-mitigated', 'challenge'), ('Retry-After', '1')]), 'refused': (403, []), 'signin': (401, [])}

    def __init__(self, run, name, ads=False):
        self.server, self.name, self.ads = run.server, name, ads
        self.shut = None        # None, or which of ANSWERS it gives
        self.no_cookie = False  # a tap lets the phone in, and the browser gets no cookie it could show for it
        self.never = False      # it says no whatever the browser shows
        self.least = 0          # sessions up to this number are no good any more
        self.busy = 0           # seconds: the first request with a good session gets 503 with this as Retry-After
        self.hold = 0           # seconds before a request with a good session is answered
        self.passes, self.let_in, self.busy_since = 0, False, None
        self.asked = []         # every request for the file while the site is shut: time, status, whether it had a good session
        self.waiting = self.most_waiting = 0
        self.lock = threading.Lock()
        # Found lists links by their ending (FoundClassifier), and .bin is not one of those.
        self.f = run.server.add('lane-v-%s.zip' % name, 40 * MB, rate=400 * KB, kind='application/zip')
        self.f.gate = self.gate
        self.path = '/lane-v/%s.html' % name
        self.url = run.server.base + self.path
        run.server.routes[self.path] = self.page
        run.server.routes[self.path + '/pass'] = self.passed
        for path in AD_PATHS if ads else ():
            run.server.routes[path] = lambda h, query: (200, [('Content-Type', 'text/javascript'), FRESH], b'window.lane=1')

    def good(self, h):
        m = re.search(r'\blane_v_%s=ok-(\d+)' % re.escape(self.name), h.headers.get('Cookie') or '')
        return not self.never and (self.let_in or bool(m and int(m[1]) > self.least))

    def page(self, h, query):
        ads = ''.join('<script src="%s?%d"></script>' % (path, len(self.server.hits)) for path in AD_PATHS) if self.ads else ''
        if self.shut and not self.good(h):
            word = 'Sign in' if self.shut == 'signin' else 'I am a person'
            body = '<a href="%s/pass" style="position:fixed;left:0;top:0;right:0;bottom:0;background:#dde;font:28px sans-serif;text-align:center;padding-top:20vh">%s<br>(a page of the test)</a>' % (self.path, word)
            status, extra = (200, []) if self.shut == 'signin' else self.ANSWERS[self.shut]
        else:
            body, status, extra = '<h1>Lane %s</h1>%s' % (self.name, links_to(self.server, [self.f])), 200, []
        return status, [HTML, FRESH] + extra, ('<!doctype html><meta name="viewport" content="width=device-width"><title>Lane %s</title>%s%s' % (self.name, body, ads)).encode()

    def passed(self, h, query):
        self.passes += 1
        self.let_in = self.let_in or self.no_cookie
        cookie = [] if self.no_cookie else [('Set-Cookie', 'lane_v_%s=ok-%d; Path=/; HttpOnly' % (self.name, self.passes))]
        return 303, [('Location', self.path), FRESH] + cookie, b''

    def gate(self, h):
        if not self.shut:
            return None
        good, at = self.good(h), time.time()
        if not good:
            status, extra = self.ANSWERS[self.shut]
            self.asked.append((at, status, False))
            return status, [HTML, FRESH] + extra, b'<!doctype html><title>Stop</title>Stop'
        if self.busy:
            with self.lock:
                self.busy_since = self.busy_since or at
            if at < self.busy_since + self.busy:
                self.asked.append((at, 503, True))
                return 503, [('Content-Type', 'text/plain'), ('Retry-After', str(self.busy))], b'busy'
        self.asked.append((at, 200, True))
        if self.hold:
            with self.lock:
                self.waiting += 1
                self.most_waiting = max(self.most_waiting, self.waiting)
            time.sleep(self.hold)
            with self.lock:
                self.waiting -= 1
        return None


def continue_after_a_check(run):
    """A download the site stopped goes on after a check, a sign-in or a tap; waits, the last no, leaving, no network, ads"""
    p = run.phone
    if not p.build_says('Try the download again'):
        raise Skipped('this build does not carry a stopped download on')
    try:
        for name, work, *args in (
                ('a check with 503', stopped_and_on, 'check', 'SITE_CHECK', 'Open page', "This site wants to check that you're a person", 'Do the check on this page'),
                ('a refusal with 403', stopped_and_on, 'refused', 'LINK_REFUSED', 'Open page', 'Site refused', 'Do what the site asks on this page'),
                ('a sign-in with 401', stopped_and_on, 'signin', 'AUTH_REQUIRED', 'Sign in', 'You need to be signed in', 'Sign in on this page'),
                ('Try the download again', try_again_by_hand), ('the wait after Retry-After', wait_as_told), ('the last no', last_no),
                ('leaving during a slow answer', leave_and_come_back), ('airplane mode', no_network_at_the_tap),
                ('ads on the page of a check', ads_at_a_check), ('ads on the page of a refusal', ads_at_a_refusal)):
            run.part('after a stop, ' + name, work, *args)
    finally:
        airplane(p, False)


def stop_half_way(run, site, how='check', code='SITE_CHECK'):
    """Starts the file from the site's page, and shuts the site once a few MB are here. Gives the row and the bytes it kept."""
    p, f = run.phone, site.f
    clean_start(p)
    p.open_page(site.url, 1)
    row = start_found(run, f)
    run.sent(f, 4 * MB, 60)
    site.shut = how
    f.cut()
    row = p.wait_row(lambda d: d['state'] == 'needs_link', 120, 'stop of ' + f.name, id=row['id'])
    time.sleep(2)  # the last write of the position can come just after the stop
    row = p.row(id=row['id'])
    run.check(row.get('errorCode') == code and (row['progressBytes'] or 0) > MB, 'the download waits with what it has and knows why', brief(row))
    site.asked.clear()
    return row


def open_the_page(run, site, row, button='Open page'):
    """From the download's own page to the site's page in the browser."""
    p = run.phone
    p.action('open', {'route': '/download/' + row['id']}, must=False)
    p.see(button, 60)
    before = len(run.server.hits)
    p.tap(button)
    p.wait(lambda: any(path == site.path for path, _ in run.server.hits[before:]), 60, 'request for the page of the site')
    time.sleep(3)


def tap_the_page(run, site):
    """Does what the page asks: the whole page is one link, so its middle does."""
    p, before = run.phone, site.passes
    width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
    for _ in range(6):
        p.sh('input tap %d %d' % (width // 2, height // 2))
        try:
            p.wait(lambda: site.passes > before, 5, 'tap on the page', every=0.3)
            p.step('did what the page of the test asks')
            return time.time()
        except Failed:
            pass
    raise Failed('six taps on the page of the test did nothing')


def reads(run, rule, want, seconds=30):
    """A check that this text is on the screen. Android 8 can't read one that changes every second: then a note and no check."""
    p, read, end = run.phone, False, time.monotonic() + seconds
    while time.monotonic() < end:
        nodes = p.nodes()
        read = read or nodes is not None
        node = p.find(want, nodes or [])
        if node:
            return run.check(True, rule, node.text or node.desc)
        time.sleep(1)
    if not read:
        run.note('%s: not checked, the screen changes too often to be read' % rule)
        return None
    return run.check(False, rule, labels(p.nodes())[:12])


def goes_on(run, site, row, since):
    """The download runs again with the bytes it had, to a whole file."""
    p, f, held = run.phone, site.f, row['progressBytes']
    now = p.wait_row(lambda d: d['state'] in ('downloading', 'finished'), 60, 'download that goes on', id=row['id'])
    run.check(True, 'the download goes on by itself', brief(now))
    f.rate = 8 * MB
    p.wait_row(lambda d: d['state'] == 'finished', 120, 'finished ' + f.name, id=row['id'])
    run.check_file(f)
    again = f.reached_since(since) - (f.size - held)
    run.check(again <= MB, 'it went on from the bytes it had', '%d bytes asked for again of the %d kept' % (max(again, 0), held))


def stopped_and_on(run, how, code, button, title, strip):
    p, site = run.phone, CheckSite(run, how)
    row = stop_half_way(run, site, how, code)
    p.action('open', {'route': '/download/' + row['id']}, must=False)
    reads(run, how + ': the page of the download says what happened', title)
    picture(run, 'v-%s-1-stopped' % how, 'the download the site stopped: ' + title)
    open_the_page(run, site, row, button)
    reads(run, how + ': the strip over the page says what to do', re.compile('^' + strip))
    picture(run, 'v-%s-2-page' % how, 'the page of the site (made for this test) with the strip over it')
    time.sleep(5)
    run.check(not site.asked, how + ': nothing is asked of the site before you did something there', site.asked)
    since = tap_the_page(run, site)
    p.wait_row(lambda d: d['state'] in ('downloading', 'finished'), 60, 'download that goes on', id=row['id'])
    picture(run, 'v-%s-3-on' % how, 'the strip and the tray once the download goes on')
    reads(run, how + ': the strip says that it goes on', re.compile(re.escape(site.f.name) + r' is downloading again\.'), 15)
    p.action('press', {'button': 'Back to download'}, must=False)
    run.check(p.wait(lambda: '/download' in route_of(p), 20, 'page of the download'), how + ': Back to download leads there')
    refused = [a for a in site.asked if not a[2]]
    run.check(not refused, how + ': the first request already had what the site gave you', refused)
    goes_on(run, site, row, since)


def try_again_by_hand(run):
    """The site lets the phone in without a cookie, so Maglev can't see that anything changed."""
    p, site = run.phone, CheckSite(run, 'by-hand')
    site.no_cookie = True
    row = stop_half_way(run, site)
    open_the_page(run, site, row)
    since = tap_the_page(run, site)
    time.sleep(10)
    run.check(not site.asked and p.row(id=row['id'])['state'] == 'needs_link', 'no cookie: nothing starts by itself', '%s, %s' % (site.asked, brief(p.row(id=row['id']))))
    picture(run, 'v-by-hand', 'the strip with Try the download again')
    p.tap('Try the download again')
    goes_on(run, site, row, since)


def wait_as_told(run):
    p, site = run.phone, CheckSite(run, 'busy')
    site.busy = 40
    row = stop_half_way(run, site)
    open_the_page(run, site, row)
    since = tap_the_page(run, site)
    p.wait(lambda: site.asked, 30, 'request with the new session', every=0.2)
    run.check(site.asked[0][1] == 503, 'busy: the site answered 503 with Retry-After %d' % site.busy, site.asked)
    p.tap('Try the download again')
    reads(run, 'busy: a tap says how long to wait', re.compile(r"^The site can't answer yet\. Try again in \d+ seconds?\."), 20)
    picture(run, 'v-busy', 'the strip while the site wants to be left alone', settle=0)
    p.wait(lambda: len(site.asked) > 1, 90, 'request after the wait', every=0.2)
    gap = site.asked[1][0] - site.asked[0][0]
    run.check(gap >= site.busy - 1, 'busy: the site is left alone for as long as it said, also after a tap', '%.1f s between the first two requests' % gap)
    goes_on(run, site, row, since)


def last_no(run):
    p, site = run.phone, CheckSite(run, 'no')
    site.never = True
    row = stop_half_way(run, site)
    open_the_page(run, site, row)
    for n in range(1, 4):
        tap_the_page(run, site)
        p.wait(lambda: len(site.asked) >= n, 30, 'request number %d' % n, every=0.3)
        time.sleep(4)
    tap_the_page(run, site)
    time.sleep(10)
    run.check(len(site.asked) == 3, 'the last no: after three of them Maglev stops asking, whatever the page gives you', site.asked)
    reads(run, 'the last no: the strip says so', re.compile(r'^The site still says no\. Tap the file on this page'))
    picture(run, 'v-last-no-strip', 'the strip after the last no')
    p.tap('Try the download again')
    p.wait(lambda: len(site.asked) == 4, 30, 'request after the tap')
    run.check(True, 'the last no: a tap still asks once')
    p.action('open', {'route': '/download/' + row['id']}, must=False)
    reads(run, 'the last no: the page of the download says so', re.compile(r'^The site still says no\. Paste a new link'))
    picture(run, 'v-last-no', 'the download after the last no')
    # What the browser holds from before stays no good: only a new tap on the page helps.
    site.never, site.least = False, site.passes
    kept = p.row(id=row['id'])
    run.check(kept['progressBytes'] == row['progressBytes'], 'the last no: it still has its bytes', brief(kept))
    open_the_page(run, site, row, 'Find it on the page')
    since = tap_the_page(run, site)
    goes_on(run, site, row, since)


def leave_and_come_back(run):
    p, site = run.phone, CheckSite(run, 'slow')
    site.hold = 25
    row = stop_half_way(run, site)
    open_the_page(run, site, row)
    since = tap_the_page(run, site)
    p.wait(lambda: site.waiting, 30, 'request that waits for its answer', every=0.2)
    p.action('open', {'route': '/'}, must=False)
    time.sleep(2)
    open_the_page(run, site, row)
    picture(run, 'v-slow', 'the page opened again while an earlier try waits for its answer')
    time.sleep(4)
    run.check(site.most_waiting == 1, 'slow answer: coming back does not ask a second time', '%d at once, %s' % (site.most_waiting, site.asked))
    p.wait_row(lambda d: d['state'] in ('downloading', 'finished'), 60, 'download that goes on after the slow answer', id=row['id'])
    site.hold = 0
    goes_on(run, site, row, since)


def airplane(p, on):
    """Airplane mode, as its switch does it."""
    if (p.sh('settings get global airplane_mode_on').strip() == '1') == on:
        return
    if p.api >= 30:
        p.sh('cmd connectivity airplane-mode ' + ('enable' if on else 'disable'))
    else:
        p.sh('settings put global airplane_mode_on %d; su 0 am broadcast -a android.intent.action.AIRPLANE_MODE --ez state %s' % (on, str(on).lower()))
    p.step('airplane mode ' + ('on' if on else 'off'))
    time.sleep(5)


def no_network_at_the_tap(run):
    p, site = run.phone, CheckSite(run, 'airplane')
    site.no_cookie = True
    row = stop_half_way(run, site)
    open_the_page(run, site, row)
    since = tap_the_page(run, site)
    time.sleep(4)
    airplane(p, True)
    try:
        p.tap('Try the download again')
        time.sleep(8)
        picture(run, 'v-airplane', 'after a tap on Try the download again in airplane mode', settle=0)
        nodes = p.nodes() or []
        run.check(not p.find(re.compile('^The site still says no'), nodes), 'airplane mode: no network is not taken for a no of the site', labels(nodes)[:10])
        now = p.row(id=row['id'])
        run.check(now['state'] == 'needs_link' and now['progressBytes'] == row['progressBytes'] and now.get('errorCode') == row.get('errorCode'), 'airplane mode: the download waits as before', brief(now))
        run.check(not site.asked, 'airplane mode: the site was not asked', site.asked)
    finally:
        airplane(p, False)

    def on():
        if (p.row(id=row['id']) or {}).get('state') in ('downloading', 'finished'):
            return True
        # The network needs a moment to come back, so a tap that is too early is made again.
        p.action('press', {'button': 'Try the download again'}, must=False)
        return False
    p.wait(on, 120, 'download that goes on with the network back', every=5)
    goes_on(run, site, row, since)


def ads_asked(run, since):
    """The ad scripts the browser fetched since then: what Maglev blocks never gets here."""
    return {path for path, _ in run.server.hits[since:] if path in AD_PATHS}


def ads_blocked(run, site):
    """The ad scripts Maglev blocks on this page in a tab of your own."""
    p = run.phone
    clean_start(p)
    before = len(run.server.hits)
    p.open_page(site.url, 1)
    time.sleep(6)
    blocked = set(AD_PATHS) - ads_asked(run, before)
    if not blocked:
        raise Skipped('no ad list of this build blocks any of the made-up ad addresses')
    p.step('blocked on the page: %s' % sorted(blocked))
    return blocked


def ads_at_a_check(run):
    p, site = run.phone, CheckSite(run, 'ads', ads=True)
    blocked = ads_blocked(run, site)
    row = stop_half_way(run, site)
    before = len(run.server.hits)
    open_the_page(run, site, row)
    time.sleep(4)
    run.check(blocked <= ads_asked(run, before), 'a check: blocking is off on its page while the download waits', 'blocked before %s, fetched now %s' % (sorted(blocked), sorted(ads_asked(run, before))))
    since = tap_the_page(run, site)
    goes_on(run, site, row, since)
    before = len(run.server.hits)
    p.open_page(site.url, 1)
    time.sleep(6)
    run.check(not blocked & ads_asked(run, before), 'a check: once the download went on, the same page has its ads blocked again', sorted(ads_asked(run, before)))
    picture(run, 'v-ads-after', 'the page of the site in a tab of your own afterwards')


def ads_at_a_refusal(run):
    site = CheckSite(run, 'ads-refused', ads=True)
    blocked = ads_blocked(run, site)
    row = stop_half_way(run, site, 'refused', 'LINK_REFUSED')
    before = len(run.server.hits)
    open_the_page(run, site, row)
    time.sleep(4)
    run.check(not blocked & ads_asked(run, before), 'a plain refusal: blocking stays on', sorted(ads_asked(run, before)))
    since = tap_the_page(run, site)
    goes_on(run, site, row, since)




# ---- the page menu, links to apps and media a page hides, since 1.8

def tap_middle(p, done, what, seconds=5):
    """Taps the middle of the screen until done() is true: a page of the test is one link from edge to edge."""
    width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
    for _ in range(6):
        p.sh('input tap %d %d' % (width // 2, height // 2))
        try:
            return p.wait(done, seconds, what, every=0.3)
        except Failed:
            pass
    raise Failed('no %s after six taps on the page' % what)


def one_link(title, href, word):
    """A page that is one link."""
    style = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#dde;font:28px sans-serif;text-align:center;padding-top:20vh'
    return ('<!doctype html><meta name="viewport" content="width=device-width"><title>%s</title><a href="%s" style="%s">%s</a>' % (title, href, style, word)).encode()


def pages_and_apps(run):
    """Save as PDF, links that lead to an app, a video for another app, media a page hides"""
    for name, work in (('Save as PDF', page_as_pdf), ('Save as PDF, dark style', dark_style_as_pdf), ('Save as PDF, private', private_page_as_pdf),
                       ('light page in a dark app', light_page_in_dark_app),
                       ('link to an app', link_to_an_app),
                       ('app that is not there', link_to_no_app), ('Open in another app', video_for_another_app), ('hidden media', hidden_media)):
        run.part(name, work)


def pdf_facts(data):
    """The pages of a PDF, how many of its streams draw text, and how many of those lie on a dark page."""
    box = re.search(rb'/MediaBox\s*\[\s*\S+\s+\S+\s+([\d.]+)\s+([\d.]+)', data)
    page = float(box[1]) * float(box[2]) if box else 612 * 792
    drawn = dark = 0
    for m in re.finditer(rb'stream\r?\n', data):
        try:
            words = zlib.decompressobj().decompress(data[m.end():])
        except zlib.error:
            continue
        if re.search(rb'\bT[jJ]\b', words):
            drawn += 1
            dark += dark_page(words, page)
    return len(re.findall(rb'/Type\s*/Page\b', data)), drawn, dark


def dark_page(words, page):
    """Whether the last thing that fills more than half of this page is dark. WebView writes a background as a plain
    rectangle in a plain colour (AppendRectangle and emit_pdf_color in https://skia.googlesource.com/skia/+/refs/heads/main/src/pdf/)."""
    size, colour, kept, area, dark, numbers = 1.0, [0.0], [], 0.0, False, []
    for word in words.split():
        try:
            numbers.append(float(word))
            continue
        except ValueError:
            pass
        if word == b'q':
            kept.append((size, colour))
        elif word == b'Q' and kept:
            size, colour = kept.pop()
        elif word == b'cm' and len(numbers) >= 6:
            a, b, c, d = numbers[-6:-2]
            size *= abs(a * d - b * c)
        elif word in (b'rg', b'g'):
            colour = numbers[-3 if word == b'rg' else -1:]
        elif word == b're' and len(numbers) >= 4:
            area = abs(numbers[-2] * numbers[-1]) * size
        elif word in (b'f', b'f*', b'n'):
            if word != b'n' and area > page / 2:
                dark = max(colour) < 0.5
            area = 0.0
        numbers = []
    return dark


def page_tones(data):
    """How much of the middle of the screen is light and how much is dark, 0 to 1 each. data: a raw screencap. The box is
    inside the first page on Android's print screen, and inside the page in Maglev's browser."""
    width, height, head = raw_size(data)
    if head not in (12, 16):
        raise Failed('no tones: the picture has %d bytes for %d by %d' % (len(data), width, height))
    # Green stands for how bright a point is.
    green = b''.join(data[head + (y * width + width * 13 // 100) * 4 + 1:head + (y * width + width * 87 // 100) * 4:4]
                     for y in range(height * 28 // 100, height * 62 // 100))
    return sum(g > 200 for g in green) / len(green), sum(g < 60 for g in green) / len(green)


def on_light_paper(run, what):
    """The preview is Android's own drawing of the PDF, so a page nobody can read is as unreadable in the file. A black
    page has its text too, black on black."""
    p, tones = run.phone, (0, 0)

    def readable():
        nonlocal tones
        tones = page_tones(p.raw_screen())
        return tones[0] > 0.8 and tones[1] > 0.005
    try:
        p.wait(readable, 15, 'readable page')
    except Failed:
        pass
    run.check(tones[0] > 0.8 and tones[1] > 0.005, what + ': dark text on light paper', '%.3f light, %.3f dark' % tones)


def look_of_page(run):
    """The tones of the page in the browser, and whether they are those of Maglev's dark theme (clean_start sets it) where
    WebView can show a page dark at all: from 101 on (ALGORITHMIC_DARKENING)."""
    time.sleep(2)  # the page menu slides away
    look, version = page_tones(run.phone.raw_screen()), webview_in_use(run.phone)
    run.check(min(look) > 0.002, 'the page can be read on screen: it has light and dark parts', '%.3f light, %.3f dark' % look)
    if run.phone.api >= 29 and version and int(version.split('.')[0]) >= 101:
        run.check(look[1] > 0.5, "the page is dark on screen in Maglev's dark theme", '%.3f light, %.3f dark' % look)
    return look


def has_its_look(run, look, when):
    p, now = run.phone, None

    def same():
        nonlocal now
        now = page_tones(p.raw_screen())
        return abs(now[0] - look[0]) < 0.1 and abs(now[1] - look[1]) < 0.1
    try:
        p.wait(same, 15, 'the look of before')
        ok = True
    except Failed:
        ok = False
    run.check(ok, when + ' the page looks as it did before', '%.3f light, %.3f dark, now %.3f and %.3f' % (look + now))


def letter_page(run, title, style=''):
    path = '/lane-t/letter.html'
    lines = ''.join('<p>Line %d of a letter that has to be in the PDF.</p>' % n for n in range(1, 90))
    run.server.pages[path] = ('text/html', ('<!doctype html><title>%s</title>%s<h1>%s</h1>%s' % (title, style, title, lines)).encode())
    return run.server.base + path


def print_screen(run):
    """Taps Save as PDF in the page menu. Gives the package of Android's print screen."""
    p = run.phone
    p.tap('More')
    p.tap(re.compile('^Save as PDF'))
    said = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 30, 'print screen')
    time.sleep(6)  # the preview is drawn page by page
    return said


def save_to_pdf(p, screen):
    """Taps Save to PDF on Android's print screen. A phone that never printed says "Select a printer" there; the button
    shows only once Save as PDF is picked in that list."""
    button = re.compile('(?i)^save to pdf$')
    if not p.find(button, package=screen):
        p.tap(re.compile('^Select a printer$'), package=screen)
        p.tap(re.compile('(?i)^save as pdf$'), package=screen)
    p.tap(button, package=screen)


def save_here(p, files):
    """Taps Save on Android's file screen. A slow phone still has its list of places open then, and a tap beside an open
    list only closes it, so Save is tapped again while that screen stays in front. Its name field can open the keyboard,
    which then lies over Save."""
    save = re.compile('(?i)^save$')
    hide_keyboard(p)
    p.tap(save, package=files)
    for _ in range(3):
        try:
            p.wait(lambda: p.front() not in ('', files), 10, 'end of the file screen')
            return
        except Failed:
            hide_keyboard(p)
            if p.find(save, package=files):
                p.tap(save, package=files)


def page_as_pdf(run):
    p = run.phone
    if not p.build_says("Opens Android's print screen."):
        raise Skipped('this build has no Save as PDF')
    title = 'Lane letter %d' % (time.time() % 100000)
    clean_start(p)
    p.open_page(letter_page(run, title), 0)
    p.tap('More')
    p.see(re.compile('^Save as PDF'))
    picture(run, 't-menu', 'the page menu with Save as PDF')
    p.sh('input keyevent KEYCODE_BACK')
    look = look_of_page(run)
    screen = print_screen(run)
    run.check('print' in screen, "Save as PDF opens Android's print screen", screen)
    on_light_paper(run, 'a page without colours of its own')
    picture(run, 't-print', "Android's print screen with the page")
    p.sh('input keyevent KEYCODE_BACK')
    run.check(p.wait(lambda: p.front() == PKG, 15, 'return to Maglev'), 'one Back leads to Maglev again')
    run.check(p.offered(re.compile('^Address, '), 20), 'the page is still open after it')
    has_its_look(run, look, 'after going back')
    time.sleep(2)
    print_screen(run)
    run.check(True, 'the same page opens the print screen a second time')
    save_to_pdf(p, screen)
    files = p.wait(lambda: p.front() not in ('', PKG, screen) and p.front(), 30, 'screen to choose a place')
    field = p.wait(lambda: next((n for n in p.nodes() or [] if 'EditText' in n.kind and n.text), None), 30, 'field with the file name')
    run.check(field.text == title + '.pdf', 'the file is named after the page', field.text)
    picture(run, 't-place', 'where the PDF goes, with its name')
    if not p.find(re.compile('(?i)^save$'), package=files):
        p.tap(re.compile('^Show roots$'), package=files)
        p.tap(re.compile('^Downloads$'), package=files)
    save_here(p, files)
    where = p.wait(lambda: p.sh('find /sdcard/ -name %s 2>/dev/null' % shlex.quote(title + '.pdf')).split('\n')[0].strip(), 40, 'saved PDF')
    data = p.wait(lambda: (lambda d: d if b'%%EOF' in d[-2000:] else None)(p.adb('exec-out', 'cat ' + shlex.quote(where))), 30, 'whole PDF')
    with open(os.path.join(p.out, 'pictures', 't-print.pdf'), 'wb') as f:
        f.write(data)
    pages, drawn, dark = pdf_facts(data)
    run.check(data.startswith(b'%PDF') and pages > 1 and drawn >= pages, 'the PDF has the whole page and is not blank', '%d bytes, %d pages, %d parts with text' % (len(data), pages, drawn))
    run.check(not dark, 'no page of the PDF is filled with a dark colour', '%d of %d' % (dark, drawn))
    run.check(p.wait(lambda: p.front() == PKG, 30, 'return to Maglev'), 'after saving Maglev is in front again')
    has_its_look(run, look, 'after saving')


def dark_style_as_pdf(run):
    """A page that has a dark style of its own for a dark theme. Paper gets its light one."""
    p = run.phone
    if not p.build_says("Opens Android's print screen."):
        raise Skipped('this build has no Save as PDF')
    clean_start(p)
    p.open_page(letter_page(run, 'Lane night letter', '<style>@media (prefers-color-scheme: dark){body{background:#101418;color:#e8eaed}}</style>'), 0)
    look = look_of_page(run)
    print_screen(run)
    on_light_paper(run, 'a page with a dark style of its own')
    picture(run, 't-print-dark-style', "Android's print screen for a page with a dark style of its own")
    p.sh('input keyevent KEYCODE_BACK')
    p.wait(lambda: p.front() == PKG, 15, 'return to Maglev')
    has_its_look(run, look, 'with a dark style of its own, after going back')


def light_page_in_dark_app(run):
    """With Dark pages off nothing turns a page's text light, so what is behind a page without colours has to be light."""
    p = run.phone
    if not p.build_says("Opens Android's print screen."):
        raise Skipped('this build has no Save as PDF, so it is older than this rule')
    clean_start(p)
    p.action('set_setting', {'key': 'browser.darkPages', 'value': False})
    try:
        p.open_page(letter_page(run, 'Lane plain letter'), 0)
        time.sleep(3)
        tones = page_tones(p.raw_screen())
        picture(run, 't-light-page', "a page without colours in Maglev's dark theme, Dark pages off")
        run.check(tones[0] > 0.7 and tones[1] > 0.002, 'with Dark pages off a page without colours is dark text on white', '%.3f light, %.3f dark' % tones)
    finally:
        p.action('set_setting', {'key': 'browser.darkPages', 'value': True})


def private_page_as_pdf(run):
    """A private page's print job is called Web page, so the queue and the notifications don't show its title. The document
    inside the job keeps the title, since the print screen suggests it as the file name (savePage in
    handbook/engine-boundary.md), and Android 9 and newer list that name in the same dump: only the labels of the jobs
    count here. The same look at a normal tab shows that they can be read."""
    p = run.phone
    if not p.build_says("Opens Android's print screen."):
        raise Skipped('this build has no Save as PDF')

    def queue(private):
        title = 'Lane %s %d' % ('secret' if private else 'plain', time.time() % 100000)
        clean_start(p)
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': private})
        before = len(run.server.hits)
        url = letter_page(run, title)
        p.action('open', {'route': '/browse', 'params': {'url': url, 'open': 'lane-t%d' % time.time()}}, must=False)
        p.wait(lambda: run.server.hits[before:], 60, 'request for the page')
        time.sleep(4)
        print_screen(run)
        on_light_paper(run, 'a page of a %s tab' % ('private' if private else 'normal'))
        jobs = re.findall(r'\blabel(?:: |=)([^,\n]*)', p.sh('dumpsys print'))
        picture(run, 't-print-%s' % ('private' if private else 'normal'), "Android's print screen for a page of a %s tab" % ('private' if private else 'normal'))
        p.sh('input keyevent KEYCODE_BACK')
        return any(title in job for job in jobs), any(job.strip() == 'Web page' for job in jobs)
    try:
        if not queue(False)[0]:
            raise Skipped("this Android's print queue can't be read")
        title, plain = queue(True)
        run.check(not title and plain, "a private page is only called Web page in Android's print queue", 'title there: %s, Web page there: %s' % (title, plain))
    finally:
        p.sh('am force-stop ' + PKG)
        p.ready()
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False})


def app_card(run, name, target):
    """A page with a link to an app. Taps it and gives the card that asks. The link names the app itself: a tap does not
    count for where a server sends it on to, and an app nobody tapped for is stopped without a question
    (PopupRules.decide)."""
    p, s = run.phone, run.server
    page = '/lane-t/%s.html' % name
    s.pages[page] = ('text/html', one_link('Lane ' + name, target, 'Open the app'))
    clean_start(p)
    p.open_page(s.base + page, 0)
    try:
        card = tap_middle(p, lambda: p.find('This link wants to open another app'), 'question about another app', 15)
    except Failed:
        card = None
    run.check(card, name + ': Maglev asks before a link opens another app')
    run.check(p.front() == PKG, name + ': no app opened before the answer', p.front())
    picture(run, 't-' + name, 'the card for a link that leads to another app')
    time.sleep(1)  # its buttons ignore a finger for half a second


def link_to_an_app(run):
    p = run.phone
    app_card(run, 'app-link', 'tel:5550100')
    p.tap(re.compile('^Allow once$'))
    other = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 20, 'other app')
    run.check(True, 'Allow once opens the app', other)
    p.sh('input keyevent KEYCODE_BACK')
    p.launch()
    run.check(p.offered(re.compile('^Address, '), 30), 'Maglev still shows the browser after it')


def link_to_no_app(run):
    p, s = run.phone, run.server
    fallback = '/lane-t/instead.html'
    s.pages[fallback] = ('text/html', b'<!doctype html><title>Lane instead</title><h1>The page for phones without the app</h1>')
    app_card(run, 'missing-app', 'intent://lane#Intent;scheme=lanemissing;package=com.example.lane.missing;S.browser_fallback_url=%s;end' % urllib.parse.quote(s.base + fallback, safe=''))
    p.tap(re.compile('^Allow once$'))
    run.check(p.wait(lambda: any(path == fallback for path, _ in s.hits), 30, 'request for the page in its place'), 'without the app its page opens in Maglev')
    run.check(p.front() == PKG, 'without the app Maglev stays in front', p.front())


def video_for_another_app(run):
    """The site answers 500, so the video can't be read for no reason Maglev knows."""
    p, s = run.phone, run.server
    if not p.build_says('Open in another app'):
        raise Skipped('this build has no Open in another app')
    path = '/lane-t/watch.html'
    s.routes[path] = lambda h, query: (500, [('Content-Type', 'text/html')], b'<!doctype html><title>Broken</title>Broken')
    with server_from_outside(run) as base:
        clean_start(p)
        p.action('open', {'route': '/download-options', 'params': {'url': base + path}}, must=False)
        p.tap('Read this video', 60)  # the page names the site and reads nothing before this
        button = re.compile('^Open in another app$')
        old = re.compile('^Video support needs an update$')
        found = p.offered(re.compile('^(Open in another app|Video support needs an update)$'), 150)
        if found and found.matches(old):
            # A phone that had no Wi-Fi yet still reads with the reader inside the app, and Maglev then blames that one.
            # Its words name a button that gets the new reader and reads the link again.
            picture(run, 't-video-old-reader', 'a read that failed with the reader that came with the app')
            update = re.compile('^Update now$')
            if not run.check(p.offered(update, 5), 'Update now is there where the words name it', labels(p.nodes())[:12]):
                return
            p.tap(update)
            found = p.offered(button, 390)  # 4 minutes for the update, then the read
        picture(run, 't-video-failed', 'a video that could not be read, with Open in another app')
        if not run.check(found, 'a video Maglev could not read can go to another app', labels(p.nodes())[:12]):
            return
        p.tap(button)
        time.sleep(4)
        front, seen = p.front(), labels(p.nodes())
        picture(run, 't-share-sheet', "Android's list of apps for the link")
        if front == PKG:
            run.check(any('No other app on this phone' in t for t in seen), 'with no other app for a link Maglev says so', seen[:12])
            return
        run.check(not any(t.startswith('Maglev') for t in seen), "Android's list of apps opens, without Maglev in it", '%s: %s' % (front, seen[:20]))
        p.sh('input keyevent KEYCODE_BACK')
        run.check(p.offered(button, 30), 'Back leads to the same answer again')


def hidden_media(run):
    p, s = run.phone, run.server
    if not p.build_says('Show all images'):
        raise Skipped('this build does not look for hidden media')
    shadow, coded = (s.add('lane-t-%s.mp4' % name, 2 * MB, kind='video/mp4') for name in ('component', 'coded'))
    paper = s.add('lane-t-paper', 200 * KB, kind='application/pdf')
    player = "<div id=a></div><script>document.getElementById('a').attachShadow({mode:'open'}).innerHTML='<video controls preload=none width=300 src=\"%s\"></video>'</script>" % s.url(shadow)
    text = '<script>var film="%s"</script>' % base64.b64encode(s.url(coded).encode()).decode()
    book = '<embed type="application/pdf" width=300 height=200 src="%s">' % s.url(paper)
    for name, part, want, what in (('component', player, 'lane-t-component', "a video inside the page's own component"),
                                   ('coded', text, 'lane-t-coded', 'a video whose address the page keeps in base64'),
                                   ('paper', book, 'lane-t-paper', 'a PDF shown inside the page, whose address does not end in .pdf')):
        s.pages['/lane-t/%s.html' % name] = ('text/html', ('<!doctype html><title>Lane %s</title><h1>%s</h1>%s' % (name, name, part)).encode())
        clean_start(p)
        try:
            p.open_page(s.base + '/lane-t/%s.html' % name, 1)
            p.tap(p.files_button())
            rows = p.wait(p.listed_files, 30, 'row in Found')
        except Failed as e:
            rows = [str(e)]
        run.check(any(row.startswith(want) for row in rows), 'Found lists ' + what, rows)
        picture(run, 't-hidden-' + name, 'Found with ' + what)
    run.note('not tested: files that a player gets from a script, playlists that a worker fetched and protected videos. Maglev looks into those over https only')




# ---- cookies, private browsing and sites that ask for a sign-in, since 1.8

NEAR = 'http://127.0.0.1:%s'  # the test server through adb: another site than its own address, and one that counts as secure


class Jar:
    """Pages of this server that note which cookies the browser sends."""

    def __init__(self, run):
        self.run, self.port, self.sent, self.given = run, run.server.base.rsplit(':', 1)[1], [], 0
        self.near, self.other = NEAR % self.port, 'http://localhost:%s' % self.port
        run.server.routes['/lane-u/me'] = self.me
        run.server.routes['/lane-u/kept'] = lambda h, query: (204, [FRESH], b'')
        run.server.routes['/lane-u/third.png'] = self.third
        self.third_sent = []

    def me(self, h, query):
        """Gives a new cookie to a browser that shows none."""
        got = re.search(r'\blane_me=(\w+)', h.headers.get('Cookie') or '')
        self.sent.append(got and got[1])
        extra = []
        if not got:
            self.given += 1
            extra = [('Set-Cookie', 'lane_me=n%d; Path=/; Max-Age=86400' % self.given)]
        script = "<script>new Image().src='/lane-u/kept?'+(localStorage.lane||'nothing');localStorage.lane='kept'</script>"
        return 200, [HTML, FRESH] + extra, ('<!doctype html><title>Lane me</title><h1>Lane me</h1>%s' % script).encode()

    def page_with_another_site(self, mark):
        """The path of a page with a picture of another site, which is asked for with this mark. No query in the path: the
        state dump leaves those out."""
        path = '/lane-u/frame-%s.html' % mark
        self.run.server.pages[path] = ('text/html', ('<!doctype html><title>Lane frame</title><h1>Lane frame</h1><img src="%s/lane-u/third.png?%s" width=50 height=50>' % (self.other, mark)).encode())
        return path

    def third(self, h, query):
        """A picture of another site. An old browser drops a cookie with SameSite=None and a new one needs it, so it gives one of each."""
        self.third_sent.append((query, 'lane_third' in (h.headers.get('Cookie') or '')))
        data = noise_png(48, 'third')
        return 200, [('Content-Type', 'image/png'), FRESH, ('Set-Cookie', 'lane_third_new=1; Path=/; SameSite=None; Secure'), ('Set-Cookie', 'lane_third_old=1; Path=/')], data

    def visit(self):
        """Opens the page in the tab in front. Gives the cookie the browser sent, or None."""
        p, before = self.run.phone, len(self.sent)
        p.ids += 1
        for _ in range(2):
            p.action('open', {'route': '/browse', 'params': {'url': self.run.server.base + '/lane-u/me', 'open': 'lane%d' % p.ids}}, must=False)
            try:
                p.wait(lambda: len(self.sent) > before, 40, 'request for the page', every=0.3)
                time.sleep(3)
                return self.sent[before]
            except Failed:
                p.sh('input keyevent KEYCODE_BACK')  # a list of tabs over the page
                p.ids += 1
        raise Failed('the browser did not ask for the page')

    def newest(self):
        return 'n%d' % self.given


def cookies_and_sign_ins(run):
    """Cookies of other sites for one site, private browsing, Clear this site's data, a sign-in before the page"""
    p = run.phone
    port = run.server.base.rsplit(':', 1)[1]
    p.adb('reverse', 'tcp:' + port, 'tcp:' + port)
    try:
        for name, work, *args in (('cookies from other sites', other_sites_cookies), ('private browsing', private_cookies),
                           ('private browsing in the light theme', private_in_the_light), ("Clear this site's data", clear_the_site),
                           ("Clear this site's data below the top", clear_below_the_top),
                           ('sign-in from another site', to_outside, sign_in_from_another_site), ('leaving before the sign-in', to_outside, leave_before_the_sign_in)):
            run.part(name, work, *args)
    finally:
        p.adb('reverse', '--remove', 'tcp:' + port)
        p.sh('am force-stop ' + PKG)


def to_outside(run, work):
    with server_from_outside(run) as there:
        work(run, there)


def other_sites_cookies(run):
    p, jar = run.phone, Jar(run)
    if not p.build_says('Allow cookies from other sites'):
        raise Skipped('this build has no switch for one site')
    row = re.compile('^Allow cookies from other sites')

    def load(base, mark):
        """Loads the page twice, since the first answer only gives the cookie. Tells what the other site got the second time."""
        for n in (1, 2):
            p.open_page(base + jar.page_with_another_site(mark + str(n)), 0)
            p.wait(lambda: any(q == mark + str(n) for q, _ in jar.third_sent), 30, 'request for the picture of the other site')
            time.sleep(1)
        return [had for q, had in jar.third_sent if q == mark + '2'][-1]
    clean_start(p)
    p.action('set_setting', {'key': 'browser.blockThirdPartyCookies', 'value': True})
    run.check(not load(jar.near, 'off'), 'at first another site inside the page gets no cookie', jar.third_sent)
    before = len(jar.third_sent)
    p.tap('More')
    p.see(row)
    picture(run, 'u-cookie-switch-off', 'the page menu with the switch for cookies from other sites')
    p.tap(row)
    p.wait(lambda: len(jar.third_sent) > before, 30, 'reload after the switch')
    run.check(True, 'turning the switch on loads the page again')
    run.check(load(jar.near, 'on'), 'with the switch on the other site gets its cookie', jar.third_sent[before:])
    p.tap('More')
    said = p.offered(re.compile(r'On for .* only\.'), 20)
    run.check(said, 'the menu says for which site it is on', said and (said.text or said.desc))
    picture(run, 'u-cookie-switch-on', 'the page menu with the switch turned on')
    p.sh('input keyevent KEYCODE_BACK')
    run.check(not load(run.server.base, 'elsewhere'), 'on a page of another site the switch counts for nothing', jar.third_sent[-3:])


def private_cookies(run):
    p, jar = run.phone, Jar(run)
    log_from = os.path.getsize(p.logcat_path)
    clean_start(p)
    p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False})
    jar.visit()
    normal = jar.visit()
    if not run.check(normal, 'a normal tab keeps its cookie', jar.sent):
        return
    try:
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': True})
        first = jar.visit()
        # A WebView without profiles has one store of cookies for all tabs; Maglev can only empty it afterwards.
        apart = first != normal
        # Maglev then treats the tab like one of a WebView without stores of its own, which the cookies alone don't show.
        run.check(not p.log_since(log_from, 'setProfile failed'), 'WebView never refused a private tab its own store in the dark theme')
        if not apart:
            run.note("this image's WebView has one store of cookies, so a private tab starts with the normal ones and closing it signs you out everywhere")
        private = jar.visit()
        run.check(private and (not apart or private != normal), 'a private tab keeps a cookie of its own while it is open', jar.sent)
        picture(run, 'u-private', 'a private tab')
        p.tap(re.compile(r'^Tabs, \d+ open$'))
        picture(run, 'u-private-tabs', 'the list of private tabs')
        p.tap('Tab options')
        p.tap('Close all tabs')
        time.sleep(12)  # longer than Undo is offered
        after = jar.visit()
        run.check(after is None, 'after the last private tab closed its cookies are gone', jar.sent)
    finally:
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False}, must=False)
    time.sleep(4)
    back = jar.visit()
    if apart:
        run.check(back == normal, 'the normal cookie is still there', '%s before, %s after' % (normal, back))


def private_in_the_light(run):
    """Only whether a private tab gets its own store: Maglev builds a tab's WebView again for the dark theme and not for the light one."""
    p, jar = run.phone, Jar(run)
    clean_start(p)
    log_from = os.path.getsize(p.logcat_path)
    try:
        p.action('set_setting', {'key': 'appearance.mode', 'value': 'light'})
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': True})
        jar.visit()
        run.check(not p.log_since(log_from, 'setProfile failed'), 'WebView never refused a private tab its own store in the light theme')
    finally:
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False}, must=False)
        p.action('set_setting', {'key': 'appearance.mode', 'value': 'oled'}, must=False)


def tap_clear(run, pictures=None, lead=0.3):
    """Clear data for this site, for the page in front. Gives what was on the screen right after it."""
    p = run.phone
    p.tap('More')
    p.tap(re.compile('^Site settings'))
    p.scroll_to('Clear data for this site', PKG)  # below the edge of a small screen
    if pictures:
        picture(run, pictures + 'site-settings', 'Site settings')
    p.tap('Clear data for this site')
    p.see("Clear this site's data?")
    time.sleep(1)  # its button ignores a finger for half a second
    if pictures:
        picture(run, pictures + 'clear', "the question before a site's data is cleared", settle=0)
    return p.tap_and_read(p.see(re.compile('^Clear$')), lead, 'clear the site')


CLEARED = "Cleared this site's data"


def told_cleared(run, nodes):
    """What Maglev says after a clear. The message is gone after three seconds, less than reading the screen can take, so
    the site is cleared again until one reading has it: the page gets its cookies anew each time."""
    for lead in (0.6, 0, 0.9, None):
        said = next((t for t in labels(nodes) if any(s in t for s in (CLEARED, "Couldn't clear this site's data", 'That private session has ended'))), None)
        if said:
            run.check(CLEARED in said, "after a clear Maglev says that the site's data is cleared", said)
            return
        if lead is not None:
            time.sleep(3)
            nodes = tap_clear(run, lead=lead)
    run.left_out = True
    run.note('the message after a clear, not tested: it was never on the screen while that was read')


def clear_the_site(run):
    p, jar, s = run.phone, Jar(run), run.server
    clean_start(p)
    jar.visit()
    old = jar.visit()
    run.check(old, 'before clearing, the page has its cookie', jar.sent)
    before, hits = len(jar.sent), len(s.hits)
    tap_clear(run, 'u-')
    p.wait(lambda: len(jar.sent) > before, 30, 'reload after clearing', every=0.3)
    time.sleep(3)
    run.check(jar.sent[before] is None, 'after clearing, the page is loaded again without the cookie', jar.sent[before:])
    kept = [query for path, query in s.hits[hits:] if path == '/lane-u/kept']
    run.check(kept and kept[0] == 'nothing', 'what the page itself had stored is gone too', kept)


def partitions(run, site):
    """Whether this WebView really has partitioned cookies. One that has them keeps such a cookie beside an ordinary one of
    the same name and path, and sends both. One that doesn't know the word keeps a single ordinary cookie."""
    look_at(run, site, '/twin')
    look_at(run, site, '/twin')
    if not site.twins[-1]:
        raise Failed('the page does not get its cookies back')
    return site.twins[-1] == 2


def clear_below_the_top(run):
    """Cookies that a page gets for its own folder only, as a router's sign-in does. Over https, which a partitioned one needs."""
    p, site = run.phone, SignInSite()
    try:
        clean_start(p)
        trust(run, site)
        apart = partitions(run, site)
        look_at(run, site, '/admin/page')
        look_at(run, site, '/admin/page')
        run.check(site.sent[-1] == ['folder', 'partitioned'], 'before clearing, a page in /admin has the cookies of that folder', site.sent)
        before = len(site.sent)
        nodes = tap_clear(run, 'u-below-')
        p.wait(lambda: len(site.sent) > before, 30, 'reload after clearing', every=0.3)
        after = site.sent[before]
        ordinary = {'folder'} if apart else {'folder', 'partitioned'}
        run.check(not ordinary & set(after), 'after clearing, the cookie with Path=/admin is gone', after)
        if apart:
            run.check('partitioned' not in after, 'after clearing, the partitioned cookie is gone', after)
        else:
            run.left_out = True
            run.note("clearing a partitioned cookie, not tested: this image's WebView (%s) keeps it as an ordinary one" % (webview_in_use(p) or 'version unknown'))
        told_cleared(run, nodes)
    finally:
        p.sh('rm ' + SWITCHES + ' 2>/dev/null')
        p.sh('am force-stop ' + PKG)
        site.close()


class Library:
    """A site that asks for a sign-in before it shows a page. The name and password are those of http-sign-in-server.js."""
    USER, WORD = 'reader', 'pass'

    def __init__(self, run, there, wait=0):
        """there: the address of the server the link leads to. A page can't send Maglev to an address of the own network or
        of the phone itself (mainFrameRefusal, "local"), so it has to be one from outside."""
        self.asked, self.wait = [], wait
        self.body = b''  # the page the site sends with its question; many send none, and WebView treats the two differently
        run.server.routes['/lane-u/library'] = self.answer
        run.server.pages['/lane-u/links.html'] = ('text/html', one_link('Lane links', there + '/lane-u/library', 'Library'))

    def answer(self, h, query):
        sent = h.headers.get('Authorization')
        good = sent == 'Basic ' + base64.b64encode(('%s:%s' % (self.USER, self.WORD)).encode()).decode()
        self.asked.append('right' if good else 'wrong' if sent else 'none')
        time.sleep(self.wait)
        if good:
            return 200, [HTML, FRESH], b'<!doctype html><title>Books</title><h1>Signed in</h1>'
        return 401, [HTML, FRESH, ('WWW-Authenticate', 'Basic realm="Library"')], self.body


def fill_sign_in(p, password):
    p.type_into('Username', Library.USER, clear=len(Library.USER) + 2)
    p.focus('Password')
    p.delete(12)
    p.sh('input text ' + shlex.quote(password))  # it shows as dots, so it can't be read back
    time.sleep(2)
    p.tap(re.compile('^Sign in$'))


def sign_in_from_another_site(run, there):
    p, area = run.phone, re.compile('^Area: Library')
    if not p.build_says('This connection is not secure. Others may see your password.'):
        raise Skipped('this build does not ask for a sign-in')
    lib = Library(run, there)

    def follow_the_link():
        """Whether the question came, and how often the site was asked for its page: twice is once for the link and once more
        by Maglev, after the site's answer took the place of the page with the link."""
        clean_start(p)  # WebView remembers a sign-in until the app stops
        p.open_page(run.server.base + '/lane-u/links.html', 0)
        before = len(lib.asked)
        tap_middle(p, lambda: len(lib.asked) > before, 'request for the library')
        return bool(p.offered(area, 15)), len(lib.asked) - before
    lib.body = b'<!doctype html><title>Members</title><h1>Members only</h1>'
    came, requests = follow_the_link()
    run.check(came, 'a link from another site to a page with a sign-in asks when the site sends a page of its own with it', '%d requests' % requests)
    lib.body, tries = b'', []
    for _ in range(5):
        if p.find(area):
            p.tap('Cancel')
        tries.append(follow_the_link())
    run.check(all(came for came, _ in tries), 'a link from another site to a page with a sign-in asks each time',
              '%d of 5, requests per try: %s' % (sum(came for came, _ in tries), [n for _, n in tries]))
    if not p.find(area):
        raise Failed('without the question there is nothing to fill in')
    picture(run, 'u-sign-in', 'the question of a site that wants a sign-in first')
    fill_sign_in(p, 'wrong')
    p.wait(lambda: 'wrong' in lib.asked, 30, 'request with the wrong password')
    run.check(p.offered(area, 20), 'a wrong password is asked for again')
    picture(run, 'u-sign-in-again', 'the question after a wrong password')
    fill_sign_in(p, Library.WORD)
    run.check(p.wait(lambda: 'right' in lib.asked, 30, 'request with the right password'), 'the right one opens the page')
    time.sleep(3)
    run.check(not p.find(area), 'then the question is gone')
    picture(run, 'u-signed-in', 'the page behind the sign-in')
    run.note('not tested: saving a sign-in, which Maglev offers over https only')


def leave_before_the_sign_in(run, there):
    p, area = run.phone, re.compile('^Area: Library')
    if not p.build_says('This connection is not secure. Others may see your password.'):
        raise Skipped('this build does not ask for a sign-in')
    lib = Library(run, there, wait=6)
    # Back leaves the browser from the first page of a tab, also while the next one is on its way. So this tab gets one more.
    start, links = '/lane-u/start.html', '/lane-u/links.html'
    run.server.pages[start] = ('text/html', one_link('Lane start', run.server.base + links, 'Links'))
    clean_start(p)
    p.open_page(run.server.base + start, 0)
    before = len(run.server.hits)
    tap_middle(p, lambda: any(path == links for path, _ in run.server.hits[before:]), 'request for the page of links')
    tap_middle(p, lambda: lib.asked, 'request for the library')
    p.sh('input keyevent KEYCODE_BACK')
    time.sleep(15)
    run.check(not p.find(area), 'Back before the site answered: no question comes later', labels(p.nodes())[:10])
    run.check('/browse' in route_of(p), 'Back before the site answered: the browser is still open', route_of(p))




# ---- Add a link: a failed start is seen from the top of the page, since 1.8

def failed_add(run):
    """Add a link: a start that fails shows its message, also from the top, with the keyboard, at 200 percent text and 320 dp"""
    p = run.phone
    p.ready()
    width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
    try:
        for name, narrow, scale, keyboard in (('normal size', False, '1.0', False), ('keyboard open', False, '1.0', True), ('200 percent text', False, '2.0', False),
                                              ('320 dp', True, '1.0', False), ('320 dp and 200 percent text', True, '2.0', False),
                                              ('320 dp, 200 percent text and keyboard', True, '2.0', True)):
            p.sh('wm density %s' % (width // 2 if narrow else 'reset'))
            p.sh('settings put system font_scale ' + scale)
            run.part('failed add, ' + name, start_that_fails, name, keyboard)
    finally:
        p.sh('wm density reset')
        p.sh('settings put system font_scale 1.0')
        p.sh('am force-stop ' + PKG)


def start_that_fails(run, name, keyboard):
    """The download folder turns into a file between the look at the link and the tap on Start. With files sorted by type
    (on by default) Maglev makes the type's folder at the start, can't, and refuses the start."""
    p, key = run.phone, re.sub(r'\W+', '-', name)
    f = run.server.add('lane-w-%s-with-a-name-that-is-long-enough-for-several-lines-on-a-narrow-screen.zip' % key.lower(), MB, kind='application/zip')
    clean_start(p)
    p.action('set_setting', {'key': 'storage.sortByType.enabled', 'value': True})
    known = {d['id'] for d in p.rows()}
    said = re.compile("^Couldn't start this download\\.")
    away = SAVE_DIR + '-lane-away'
    p.sh('mkdir -p ' + SAVE_DIR)
    try:
        p.action('add_link', {'url': run.server.url(f), 'start': False})
        start = re.compile('^Start$')
        p.see(start, 30)
        if keyboard:
            p.focus('File name')
            time.sleep(3)
            run.check('mInputShown=true' in p.sh('dumpsys input_method'), name + ': the keyboard is open')
        p.sh('mv %s %s && echo lane > %s' % (SAVE_DIR, away, SAVE_DIR))
        button = p.wait(lambda: p.find(start), 20, 'button Start')
        picture(run, 'w-%s-1' % key, 'Add a link before Start: ' + name)
        run.check(not p.find(said), name + ': no message before the start')
        p.tap(start)
        node = p.offered(said, 40)
        time.sleep(2)  # the page is still scrolling
        nodes = p.nodes() or []
        node, button = p.find(said, nodes) or node, p.find(start, nodes) or button
        picture(run, 'w-%s-2' % key, 'the same after a start that failed')
        if not run.check(node, name + ': the message is on the screen', labels(nodes)[:15]):
            return
        whole = node.box[3] - node.box[1] >= 16 * dp_of(p)
        covered = node.box[1] < button.box[3] and button.box[1] < node.box[3]
        run.check(whole and not covered, name + ': it can be read and Start does not cover it', 'message %s, Start %s' % (node.box, button.box))
        run.check(p.find(start, nodes), name + ': Start is there for another try', labels(nodes)[:15])
        run.check(not [d for d in p.rows() if d['id'] not in known], name + ': no half download is left in Transfers')
    finally:
        p.sh('[ -d {1} ] && rm {0} && mv {1} {0}'.format(SAVE_DIR, away))



# ---- saved passwords, since 1.8

PIN = '2580'
SHOP, TWIN, ELSEWHERE = 'lane-shop.test', 'www.lane-shop.test', 'lane-other.test'
ADA, BO, CY, DOT, EVE = 'vintry-ada', 'vintry-bo', 'vintry-cy', 'vintry-dot', 'vintry-eve'
# Made up, and nowhere else: whatever holds one of them got it from Maglev. No sign in them that a web address would change.
WORD = {'first': 'Zorvex-4417-mulberry', 'next': 'Quiblo-9026-lantern', 'wrong': 'Wexlit-5583-teapot', 'second': 'Drumlo-3178-saffron',
        'private': 'Yolvin-6640-cobble', 'box': 'Haskle-2951-thimble', 'hand': 'Fenwop-8802-barley', 'edited': 'Jorvat-7139-pumice',
        'chrome': 'Kembly-1206-walnut', 'warden': 'Ulmert-4095-quarry', 'differs': 'Splint-6627-gravel', 'elsewhere': 'Ovarne-5314-bramble'}


def own_certificate(names):
    """An authority made for this run and a certificate of it for these names. The keys are gone from the disk before this
    returns: the server keeps its own in memory, and nothing of them comes near the folder that is uploaded."""
    here = tempfile.mkdtemp(prefix='lane-ca-')

    def ssl_tool(*args):
        done = subprocess.run(['openssl', *args], cwd=here, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        if done.returncode:
            raise Failed('openssl %s: %s' % (args[0], done.stderr.decode('utf-8', 'replace')[-300:]))
        return done.stdout

    def put(name, text):
        with open(os.path.join(here, name), 'w') as f:
            f.write(text)
    try:
        head = '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=v3\n[dn]\nCN=%s\n[v3]\n'
        put('ca.cnf', head % 'Lane throwaway authority' + 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\n')
        put('leaf.cnf', head % names[0])
        put('leaf.ext', 'basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=%s\n' % ','.join('DNS:' + n for n in names))
        ssl_tool('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '60', '-config', 'ca.cnf', '-keyout', 'ca.key', '-out', 'ca.pem')
        ssl_tool('req', '-newkey', 'rsa:2048', '-nodes', '-config', 'leaf.cnf', '-keyout', 'leaf.key', '-out', 'leaf.csr')
        # 30 days: WebView refuses a longer life from an authority of the system store.
        ssl_tool('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-sha256', '-extfile', 'leaf.ext', '-out', 'leaf.pem')
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(os.path.join(here, 'leaf.pem'), os.path.join(here, 'leaf.key'))
        with open(os.path.join(here, 'ca.pem')) as f:
            authority = f.read()
        key = b''.join(ssl_tool('x509', '-in', 'leaf.pem', '-pubkey', '-noout').split(b'\n')[1:-2])
        return {'tls': tls, 'authority': authority, 'file': ssl_tool('x509', '-in', 'ca.pem', '-noout', '-subject_hash_old').decode().split()[0] + '.0',
                'pin': base64.b64encode(hashlib.sha256(base64.b64decode(key)).digest()).decode()}
    finally:
        shutil.rmtree(here, ignore_errors=True)


# The page tells the server where its boxes are and what they hold, so nothing has to be read from a protected screen.
# Not with sendBeacon: Maglev's ad blocker refuses the beacons a frame of another site sends, as its lists tell it to.
SIGN_IN_PAGE = '''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>%(title)s</title>
<style>body{margin:0;font:18px sans-serif}input,button{display:block;box-sizing:border-box;width:90%%;height:46px;margin:6px 5%%;font-size:18px}iframe{display:block;border:0;width:100%%;height:180px;background:#dde}</style>
%(body)s<script>(function(){var last='';function by(i){return document.getElementById(i)}
function say(what){var v=window.visualViewport||{offsetTop:0,offsetLeft:0,scale:1},o={doc:%(doc)d,what:what,wide:innerWidth,framed:top!==self,at:{}};
['user','word','again','go','frame'].forEach(function(i){var e=by(i);if(!e)return;var r=e.getBoundingClientRect();o.at[i]=[(r.left-v.offsetLeft)*v.scale,(r.top-v.offsetTop)*v.scale,r.width*v.scale,r.height*v.scale];if('value' in e&&i!=='go')o[i]=e.value});
o.box=(document.activeElement||{}).id||'';fetch('/say',{method:'POST',body:JSON.stringify(o),keepalive:true}).catch(function(){})}
addEventListener('focusin',function(){setTimeout(function(){say('focus')},50)});addEventListener('load',function(){say('load')});
setInterval(function(){var now=JSON.stringify(['user','word','again'].map(function(i){return(by(i)||{}).value}).concat(innerHeight));if(now!==last){last=now;say('holds')}},300)})()</script>'''
BOXES = '''<form method="post" action="%s"><input id="user" name="user" autocomplete="username" autocapitalize="none" placeholder="User name">
<input id="word" name="word" type="password" autocomplete="current-password" placeholder="Password"><button id="go">Go in</button></form>'''


class SignInSite:
    """Sign-in pages over https under three names. It knows which password is right, and what each page holds."""

    def __init__(self):
        self.right = {ADA: WORD['first'], BO: WORD['second'], CY: WORD['private'], DOT: WORD['box']}
        self.docs, self.signs, self.says, self.asked, self.refused = [], [], [], [], []
        self.sent = []  # which cookies came with each request for /admin/page
        self.twins = []  # how many cookies of one name came with each request for /twin
        self.lock = threading.Lock()
        self.paper = own_certificate([SHOP, TWIN, ELSEWHERE])
        site = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version, timeout = 'HTTP/1.1', 60

            def log_message(self, *_):
                pass

            def do_GET(self):
                site.answer(self, '')

            def do_POST(self):
                site.answer(self, self.rfile.read(min(int(self.headers.get('Content-Length') or 0), 100000)).decode('utf-8', 'replace'))

        class Https(ThreadingHTTPServer):
            daemon_threads = True

            def finish_request(self, request, address):
                # In the connection's own thread, so a phone that hangs in the handshake holds up nobody else.
                request.settimeout(20)
                try:
                    safe = site.paper['tls'].wrap_socket(request, server_side=True)
                except OSError as e:
                    site.refused.append(str(e))
                    return
                try:
                    super().finish_request(safe, address)
                except OSError:
                    pass
                finally:
                    safe.close()

        self.httpd = Https(('127.0.0.1', 0), Handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def base(self, host=SHOP):
        return 'https://%s:%d' % (host, self.port)

    def page(self, host, path, title, body, lane=''):
        with self.lock:
            doc = len(self.docs)
            self.docs.append((host, path, lane))
        return SIGN_IN_PAGE % {'title': title, 'body': body, 'doc': doc}

    def answer(self, h, body):
        host, (path, _, query) = (h.headers.get('Host') or '').partition(':')[0], h.path.partition('?')
        lane = (re.search(r'\blane=(\w+)', query) or ['', ''])[1]
        status, more, page = 200, [], ''
        if path == '/say':
            try:
                self.says.append(json.loads(body))
            except ValueError:
                pass
            status = 204
        elif path == '/in':
            sent = {k: v[0] for k, v in urllib.parse.parse_qs(body, keep_blank_values=True).items()}
            good = bool(sent.get('user')) and self.right.get(sent['user']) == sent.get('word')
            self.signs.append((host, sent.get('user'), sent.get('word'), good))
            if good:
                status, more = 303, [('Location', '/home')]
            else:
                page = self.page(host, path, 'Wrong name or password', BOXES % '/in')
        elif path == '/attic':
            sent = h.headers.get('Authorization') or ''
            good = sent == 'Basic ' + base64.b64encode(('%s:%s' % (DOT, self.right[DOT])).encode()).decode()
            self.asked.append('right' if good else 'wrong' if sent else 'none')
            if not good:
                status, more = 401, [('WWW-Authenticate', 'Basic realm="Lane attic"')]
            page = self.page(host, path, 'Lane attic' if good else 'No entry', '<h1>%s</h1>' % ('Attic' if good else 'No entry'), lane)
        elif path == '/one':
            page = self.page(host, path, 'Lane sign-in', BOXES % '/in', lane)
        elif path == '/admin/page':
            sent = sorted(re.findall(r'\blane_(\w+)=', h.headers.get('Cookie') or ''))
            self.sent.append(sent)
            if not sent:
                more = [('Set-Cookie', 'lane_folder=1; Path=/admin; HttpOnly'), ('Set-Cookie', 'lane_partitioned=1; Path=/admin; Secure; HttpOnly; Partitioned')]
            page = self.page(host, path, 'Lane admin', '<h1>Lane admin</h1>', lane)
        elif path == '/twin':
            # Outside /admin, so the clear that is tested there has nothing to do with these.
            self.twins.append(len(re.findall(r'\btwin=', h.headers.get('Cookie') or '')))
            if not self.twins[-1]:
                more = [('Set-Cookie', 'twin=1; Path=/twin; Secure; HttpOnly'), ('Set-Cookie', 'twin=2; Path=/twin; Secure; HttpOnly; Partitioned')]
            page = self.page(host, path, 'Lane twin', '<h1>Lane twin</h1>', lane)
        elif path in ('/frame', '/both'):
            inner = '<iframe id="frame" src="%s/one?lane=%s"></iframe>' % (self.base(ELSEWHERE if host == SHOP else SHOP), lane)
            page = self.page(host, path, 'Lane frames', (BOXES % '/in' if path == '/both' else '') + inner, lane)
        elif path == '/home':
            page = self.page(host, path, 'Signed in', '<h1>Signed in</h1>', lane)
        else:
            status = 404
        data = page.encode()
        h.send_response(status)
        for name, value in [HTML, FRESH] + more + ([] if status == 204 else [('Content-Length', str(len(data)))]):
            h.send_header(name, value)
        h.end_headers()
        h.wfile.write(data)

    def same(self, one, other):
        """Whether two documents are one page of one tab: Maglev can load a tab again, and then the page has a new number."""
        if one == other:
            return True
        docs = list(self.docs)
        return isinstance(one, int) and 0 <= one < len(docs) and docs[one] == docs[other] and docs[one][2] != ''

    def last(self, doc):
        """What this page said last, or None."""
        said = [s for s in list(self.says) if self.same(s.get('doc'), doc)]
        newest = max((s['doc'] for s in said), default=None)
        return next((s for s in reversed(said) if s['doc'] == newest), None)

    def newest(self, host, path, since=0, lane=None):
        """The number of the newest document of this address, or None. lane: only of the look that has this mark."""
        found = [n for n, at in enumerate(list(self.docs)) if n >= since and at[:2] == (host, path) and lane in (None, at[2])]
        return found[-1] if found else None

    def held(self, doc):
        said = self.last(doc) or {}
        return said.get('user'), said.get('word')


# Android 14 and newer read the authorities from a module of their own, which every app sees through the zygote's mounts.
TRUST = '''#!/bin/sh
D=/data/local/tmp/lane-ca; S=/system/etc/security/cacerts; A=/apex/com.android.conscrypt/cacerts
if [ ! -f $S/%(file)s ]; then
  C=$S; [ -d $A ] && C=$A
  mkdir -p $D/all; cp $C/* $D/all/
  mount -t tmpfs tmpfs $S || exit 1
  cp $D/all/* $S/
fi
cp $D/%(file)s $S/; chown root:root $S $S/*; chmod 755 $S; chmod 644 $S/*; chcon u:object_r:system_file:s0 $S $S/*
if [ -d $A ]; then
  for z in 1 $(pidof zygote zygote64); do nsenter --mount=/proc/$z/ns/mnt -- mount --bind $S $A; done
fi
# A copy: the pushed file has to stay the shell's own, or it can't be pushed again after a restart.
cp $D/hosts $D/hosts-used; chown root:root $D/hosts-used; chmod 644 $D/hosts-used; chcon u:object_r:system_file:s0 $D/hosts-used
grep -q lane-shop /system/etc/hosts || mount --bind $D/hosts-used /system/etc/hosts
ls $S | wc -l; ls $A/%(file)s; grep -c lane- /system/etc/hosts
'''
SWITCHES = '/data/local/tmp/webview-command-line'


def put_file(p, path, text):
    """A text file on the phone. Its content is in no command, so no log of a command can hold it."""
    with tempfile.TemporaryDirectory() as here:
        name = os.path.join(here, 'file')
        with open(name, 'w', encoding='utf-8') as f:
            f.write(text)
        said = p.adb('push', name, path).decode('utf-8', 'replace')
    if 'error' in said.lower():
        raise Failed('adb push: ' + said.strip()[-200:])


def give_authority(p, paper, names):
    """Puts the authority of this run into the system store and these names into the hosts file, until Android restarts."""
    there = '/data/local/tmp/lane-ca'
    p.sh('mkdir -p ' + there)
    put_file(p, there + '/' + paper['file'], paper['authority'])
    put_file(p, there + '/hosts', '127.0.0.1 localhost\n::1 ip6-localhost\n' + ''.join('10.0.2.2 %s\n' % n for n in names))
    put_file(p, there + '/trust.sh', TRUST % paper)
    said = p.sh('su 0 sh %s/trust.sh 2>&1' % there, timeout=120).split('\n')
    p.step('the authority of this run is in the system store: ' + ' | '.join(said[-5:]))
    p.sh('am force-stop ' + PKG)


def no_webview(p):
    """Whether Android itself found no WebView it can load, as on the plain image of Android 8.0. No page opens there."""
    if webview_in_use(p):
        return False
    if 'Current WebView package is null' in p.sh('dumpsys webviewupdate'):
        return True
    with open(p.logcat_path, 'rb') as f:  # said once, while Android starts
        return b'Could not find a loadable WebView package' in f.read()


def trust(run, site, pages=True):
    """Makes this emulator take the site's certificate and find its names. Nothing of it survives a restart of Android.
    pages: False for a scenario that has parts without a web page. It goes on without a WebView, and site.pages says so."""
    p = run.phone
    site.pages = not no_webview(p)
    if not site.pages:
        p.ready()
        p.action('open', {'route': '/browse'}, must=False)
        run.check(p.offered("The browser can't open", 30), 'without a WebView the browser says that it cannot open')
        picture(run, 'no-webview', 'the browser on an Android without a WebView')
        if pages:
            raise Skipped('this image has no WebView that Android can load, so no page opens')
        run.left_out = True
        run.note('this image has no WebView that Android can load, so the sign-ins in web pages were not tested. Copied passwords are read back in a box of Maglev instead')
        return
    give_authority(p, site.paper, (SHOP, TWIN, ELSEWHERE))
    p.ready()
    try:
        look_at(run, site, '/home', seconds=60)
        run.check(True, 'the browser takes a certificate of the throwaway authority')
        return
    except Failed:
        pass
    # The way of scripts/device/check-password-page.md: WebView of a test image takes this one key.
    run.note("this image did not take the authority (%s), so WebView was told to accept the site's key: the page counts as secure either way" % (site.refused[-1:] or 'no connection'))
    put_file(p, SWITCHES, '_ --ignore-certificate-errors-spki-list=%s --host-resolver-rules="%s"\n' % (site.paper['pin'], ','.join('MAP %s 10.0.2.2' % n for n in (SHOP, TWIN, ELSEWHERE))))
    p.sh('chmod 644 ' + SWITCHES)
    p.sh('am force-stop ' + PKG)
    p.ready()
    look_at(run, site, '/home', seconds=60)


def awake(p):
    """Opens Maglev again after a part that broke and closed it."""
    if p.front() != PKG:
        p.ready()


def hide_keyboard(p):
    """Back closes the keyboard only while there is one: without it, it would close the page."""
    if 'mInputShown=true' in p.sh('dumpsys input_method | grep mInputShown'):
        p.sh('input keyevent KEYCODE_BACK')
        time.sleep(1)


def says(run, text, seconds=6):
    """A message that is gone after three seconds, less than reading the screen can take. So a missed one is told, and what
    the list or the site has decides."""
    if run.phone.offered(text, seconds):
        run.check(True, 'Maglev says: ' + text)
    else:
        run.note('the short message %r was not caught, so only its effect was checked' % text)


def look_at(run, site, path, host=SHOP, seconds=45):
    """Opens a page of the site in the tab in front. Gives the number of its document. Its address has a mark of its own:
    older tabs with the same page can load again at the same moment, and the newest document would be one of theirs."""
    p = run.phone
    if not getattr(site, 'pages', True):
        raise Skipped('what came before this passed; the rest needs a web page, and this image has no WebView')
    since = len(site.docs)
    p.ids += 1
    mark = 'look%d' % p.ids
    awake(p)
    p.action('open', {'route': '/browse', 'params': {'url': '%s%s?lane=%s' % (site.base(host), path, mark), 'open': mark}}, must=False)
    mine = lambda: site.newest(host, path, since, mark)
    p.wait(lambda: mine() is not None, seconds, 'request for %s%s' % (host, path), every=0.3)
    if path != '/attic':
        p.wait(lambda: site.last(mine()), 30, 'word from the page %s%s' % (host, path), every=0.3)
    time.sleep(2)
    return mine()


def tap_in_page(run, site, doc, name, frame=None):
    """Taps a box or button of a page, where the page itself says it is. frame: the document that holds this one."""
    p = run.phone

    def tapped():
        nodes = p.nodes() or []
        view = next((n for n in nodes if n.package == PKG and n.kind.endswith('WebView')), None)
        said, outer = site.last(doc), site.last(frame) if frame is not None else None
        if not view or not said or name not in said['at']:
            return False
        x, y, w, h = said['at'][name]
        wide = said['wide']
        if outer:
            x, y, wide = x + outer['at']['frame'][0], y + outer['at']['frame'][1], outer['wide']
        dp = (view.box[2] - view.box[0]) / wide
        if view.box[1] + (y + h / 2) * dp >= view.box[3]:
            hide_keyboard(p)  # it lies over this part of the page
            return False
        shot, before = p.shot('tap %s in the page' % name), len(site.says)
        p.sh('input tap %d %d' % (view.box[0] + (x + w / 2) * dp, view.box[1] + (y + h / 2) * dp))
        p.step('tap %s in the page' % name, screen=shot)
        if name == 'go':
            return True
        try:
            return p.wait(lambda: any(site.same(s.get('doc'), doc) and s.get('box') == name for s in site.says[before:]) or (site.last(doc) or {}).get('box') == name, 6, 'cursor in the box', every=0.3)
        except Failed:
            return False
    try:
        p.wait(tapped, 60, 'cursor in the box %s of the page' % name)
    except Failed as e:
        said = site.last(doc) or {}  # without what its boxes hold: that can be a password
        raise Failed('%s; page %s of %d said last: %s, cursor in %r' % (e, doc, len(site.docs), said.get('what'), said.get('box')))


def keys(p, text):
    """Types into whatever has the cursor. The text comes from a file on the phone and not from the command."""
    put_file(p, '/data/local/tmp/lane-keys', text)
    p.sh('input text "$(cat /data/local/tmp/lane-keys)"; rm /data/local/tmp/lane-keys')


def type_in_page(run, site, doc, name, text):
    p = run.phone
    for turn in range(3):
        tap_in_page(run, site, doc, name)
        p.delete(len((site.last(doc) or {}).get(name) or ''))
        keys(p, text)
        try:
            return p.wait(lambda: (site.last(doc) or {}).get(name) == text, 15, 'typed text in the page', every=0.3)
        except Failed:
            p.step('the page does not hold what was typed, once more')
    raise Failed('could not type into %s of the page' % name)


def send_form(run, site, doc):
    p, before = run.phone, len(site.signs)
    tap_in_page(run, site, doc, 'go')
    try:
        p.wait(lambda: len(site.signs) > before, 12, 'sent form', every=0.3)
    except Failed:
        p.sh('input keyevent KEYCODE_ENTER')
        p.wait(lambda: len(site.signs) > before, 15, 'sent form', every=0.3)
    return site.signs[-1]


def sign_in_by_hand(run, site, name, word, host=SHOP):
    doc = look_at(run, site, '/one', host)
    type_in_page(run, site, doc, 'user', name)
    type_in_page(run, site, doc, 'word', word)
    sent = send_form(run, site, doc)
    if sent[1:3] != (name, word):
        raise Failed('the page sent something else than was typed')
    return sent[3]


QUESTIONS = {'save': 'Save this password?', 'update': 'Update the saved password?', 'new': 'Save new password?'}


def quiet(run, rule, seconds=12):
    """No question to save for this long."""
    p, seen, read, end = run.phone, None, 0, time.monotonic() + seconds
    while time.monotonic() < end or not read:
        nodes = p.nodes()
        read += nodes is not None
        seen = seen or next((q for q in QUESTIONS.values() if p.find(q, nodes or [])), None)
        if time.monotonic() > end + 60:
            raise Failed('the screen could not be read')
    run.check(not seen, rule, seen or 'looked %d times' % read)


def names_offered(p):
    return sorted(n.desc[len('Fill in '):] for n in p.nodes() or [] if n.package == PKG and n.desc.startswith('Fill in vintry-'))


def offers(run, rule, want, seconds=20):
    p, last = run.phone, []

    def look():
        last[:] = names_offered(p)
        return last == sorted(want)
    if want:
        try:
            p.wait(look, seconds, 'names')
        except Failed:
            pass
    else:
        time.sleep(4)
        nodes = p.wait(p.nodes, 60, 'readable screen')
        last[:] = [n.desc for n in nodes if n.package == PKG and re.match('Fill in |All saved passwords$', n.desc)]
    run.check(last == sorted(want), rule, last)


# -- the screen lock

def set_lock(p, on):
    if on and p.api < 29:
        # As a person who answers no to "Require PIN to start device?". The emulator encrypts its whole disk, and with a yes
        # Android stops at that question after a restart, with an empty /data and no app to test.
        p.sh('settings put global require_password_to_decrypt 0')
    said = p.sh('locksettings set-pin ' + PIN if on else 'locksettings clear --old ' + PIN).strip()
    p.step('screen lock %s: %s' % ('on' if on else 'off', said[-80:]))
    p.locked = on
    if on and not re.search(r'(?i)\bset\b', said):
        raise Failed('no screen lock: ' + said[-200:])


def prompt_open(p):
    """Android's own question: a window of the system from Android 11 on, a screen of the phone's settings before."""
    return re.search(r'BiometricPrompt|ConfirmDeviceCredential|ConfirmLock', p.sh("dumpsys window | grep -E 'mCurrentFocus|Window #.*BiometricPrompt'"))


def prompt(run, why=None, seconds=30):
    """Waits for the question, and holds its words against what was tapped where they can be read."""
    p = run.phone
    p.wait(lambda: prompt_open(p), seconds, 'question for the screen lock', every=0.5)
    time.sleep(1.5)
    if why:
        said = [n.text for n in p.nodes() or [] if n.text]
        words = next((t for t in said if t.startswith('Maglev needs this to')), None)
        if words:
            run.check(words == 'Maglev needs this to %s.' % why, 'the unlock says what it is for: ' + why, words)
        else:
            run.note('the words of the unlock (%s) could not be read here' % why)


def unlock(run, why=None):
    p = run.phone
    prompt(run, why)
    for turn in range(2):  # Android locks the question after five wrong tries
        p.sh('input keyevent ' + ' '.join(['KEYCODE_DEL'] * 6))
        p.sh('input text ' + PIN)
        time.sleep(0.7)
        p.sh('input keyevent KEYCODE_ENTER')
        try:
            p.wait(lambda: not prompt_open(p), 12, 'end of the question', every=0.5)
            p.step('unlocked with the PIN')
            time.sleep(1.5)
            return
        except Failed:
            p.step('the PIN was not taken, once more', screen=p.shot('unlock'))
    raise Failed('the screen lock question did not take the PIN')


def cancel_unlock(run):
    p = run.phone
    prompt(run)
    for _ in range(4):  # the first Back can close only the keyboard
        p.sh('input keyevent KEYCODE_BACK')
        time.sleep(1.5)
        if not prompt_open(p):
            return p.step('closed the question without a PIN')
    raise Failed('Back did not close the screen lock question')


def no_prompt(run, rule, seconds=5):
    p, end = run.phone, time.monotonic() + seconds
    asked = False
    while time.monotonic() < end and not asked:
        asked = bool(prompt_open(p))
        time.sleep(0.4)
    run.check(not asked, rule)
    if asked:
        unlock(run)


# -- Maglev's own pages

def passwords_page(p, page='passwords'):
    awake(p)
    p.action('open', {'route': '/settings/' + page}, must=False)
    time.sleep(1.5)


def saved_rows(p):
    """The rows of Saved passwords, as host and name."""
    passwords_page(p, 'passwords-saved')
    p.see(re.compile('^(No saved passwords|Search passwords|Add password)$'), 40)
    time.sleep(1)
    return sorted(n.desc for n in p.nodes() or [] if n.package == PKG and re.match(r'^[\w.-]+\.test(:\d+)?, ', n.desc))


def row_of(site, name, host=SHOP):
    return '%s:%d, %s' % (host, site.port, name)


def open_entry(p, row):
    passwords_page(p, 'passwords-saved')
    p.tap(re.compile('^' + re.escape(row)), 40)
    p.see('Copy password', 30)


def type_secret(p, label, word):
    """Types into a password box of Maglev. It shows dots, so their number is what can be read back."""
    for turn in range(3):
        p.focus(label)
        p.delete(len(p.held(label) or ''))
        keys(p, word)
        try:
            return p.wait(lambda: len(p.held(label) or '') == len(word), 12, 'dots for each letter')
        except Failed:
            p.step('the box does not hold %d letters, once more' % len(word))
    raise Failed('could not type into ' + label_of(label))


def add_by_hand(run, address, name, word):
    p = run.phone
    passwords_page(p, 'passwords-add')
    missing, seen = [], []

    def all_boxes():
        seen[:] = p.nodes() or []
        missing[:] = [label for label in ('Address', 'Username', 'Password') if not p.find(re.compile('^%s$' % label), seen, field=True)]
        return not missing
    try:
        # Before the first key, so that no keyboard covers one: all three fit on every screen used here.
        p.wait(all_boxes, 40, 'three boxes on Add password')
    except Failed:
        run.check(False, 'Add password shows a box for the address, the name and the password', 'missing: %s; on screen: %s' % (missing, labels(seen)[:12]))
        raise
    p.type_into(re.compile('^Address$'), address)
    p.type_into(re.compile('^Username$'), name)
    type_secret(p, re.compile('^Password$'), word)
    hide_keyboard(p)
    p.tap('Save')


def shown_word(p):
    """The password on screen, or None where Android keeps a protected screen from being read."""
    texts = {n.text for n in p.nodes() or [] if n.package == PKG}
    return next((w for w in WORD.values() if w in texts), None)


def is_shown(p):
    if p.offered('Hide password', 15):
        return True
    return 'Hide password' in (((p.state() or {}).get('ui') or {}).get('buttons') or [])


# The first WebView that runs a script apart from the page (JS_INJECTION_IN_FRAME_AND_WORLD is in the list of what it can do
# from 146.0.7680 on, and not in that of 145.0.7632).
SCRIPT_APART = 146


def webview_in_use(p):
    """The version of this image's WebView as Android tells it, such as 145.0.7632.218, or None."""
    got = re.search(r'Current WebView package[^\n]*\(\S+, (\d+\.[\d.]+)\)', p.sh('dumpsys webviewupdate'))
    return got and got[1]


def works_in_pages(run):
    """Whether this WebView can run Maglev's script apart from the page. Without that Maglev neither saves nor fills in
    pages, and its page says so. Its word is held against the version, so a Maglev that calls a new WebView too old fails."""
    p = run.phone
    version = webview_in_use(p)
    old = version and int(version.split('.')[0]) < SCRIPT_APART
    passwords_page(p)
    p.see('Who saves and fills', 40)
    said = bool(p.offered('Update Android System WebView', 20 if old else 4))
    if version:
        if said != old:
            picture(run, 'y-webview-word', 'the Passwords page when its word about the WebView was wrong', 0)
            time.sleep(20)
            run.note('20 s later it %s' % ('asks' if p.offered('Update Android System WebView', 5) else 'still does not ask'))
        run.check(said == old, 'the Passwords page asks for a newer WebView only where it is too old', 'WebView %s, Maglev %s' % (version, 'asks' if said else 'does not ask'))
    else:
        run.note("the version of this image's WebView could not be read, so Maglev's word for it was taken")
    return not said


@contextlib.contextmanager
def passwords_ready(run, pages=True):
    """A phone with a PIN and no password app, Maglev past its first-run setup, and the site. Puts everything back.
    pages: see trust."""
    p = run.phone
    if not p.build_says('Ask to save passwords'):
        raise Skipped('this build saves no passwords')
    if p.api < 26 and p.sh('command -v locksettings || echo none').strip() == 'none':
        raise Skipped('this Android has no locksettings command, so the script can set no screen lock, and Maglev saves no password without one')
    p.locked, p.copied = False, {}
    app = p.sh('settings get secure autofill_service').strip()
    p.sh('settings delete secure autofill_service')
    site = None
    try:
        set_lock(p, True)
        site = SignInSite()
        trust(run, site, pages)
        yield site
    finally:
        if p.locked:
            set_lock(p, False)
        if app not in ('', 'null'):
            p.sh('settings put secure autofill_service ' + shlex.quote(app))
        p.sh('rm ' + SWITCHES + ' 2>/dev/null')
        p.sh('am force-stop ' + PKG)
        if site:
            site.close()


def saving_and_filling(run):
    """Saved passwords in the browser: the question after a sign-in, filling in after the unlock, five minutes, accounts, addresses, frames"""
    p = run.phone
    with passwords_ready(run) as site:
        if not works_in_pages(run):
            run.part('a WebView that is too old', too_old_for_passwords, site)
            raise Skipped("nothing of saving and filling in was tested: this image's WebView is %s and Maglev needs %d or newer" % (webview_in_use(p) or 'too old', SCRIPT_APART))
        p.unlocked_at = None
        for name, work in (('wrong sign-in', wrong_sign_in), ('Not now', not_now), ('Save', save_it), ('fill in', fill_it_in), ('two accounts', two_accounts),
                           ('another address', other_addresses), ('frames', frames_get_nothing), ('five minutes', five_minutes), ('private tab', private_tab),
                           ('Never', never_here), ('Update', update_it), ('small box', small_box)):
            run.part('passwords, ' + name, work, site)


def too_old_for_passwords(run, site):
    p = run.phone
    picture(run, 'x-old-webview', 'the Passwords page on a phone whose WebView is too old')
    run.check(sign_in_by_hand(run, site, ADA, WORD['first']), 'signing in by hand works')
    quiet(run, 'with an old WebView there is no question to save')


def wrong_sign_in(run, site):
    run.check(not sign_in_by_hand(run, site, ADA, WORD['wrong']), 'the site refuses the wrong password')
    quiet(run, 'after a wrong sign-in there is no question to save')
    picture(run, 'x-wrong', 'after a wrong password: no question')


def not_now(run, site):
    p = run.phone
    sign_in_by_hand(run, site, ADA, WORD['first'])
    run.check(p.offered(QUESTIONS['save'], 25), 'after a sign-in that worked Maglev asks to save')
    run.check(p.find(re.compile('^%s on %s' % (ADA, SHOP))), 'the question names the account and the site', labels(p.nodes())[:12])
    picture(run, 'x-question', 'the question to save, below the page')
    p.tap('Not now')
    time.sleep(2)
    run.check(not p.find(QUESTIONS['save']), 'Not now closes the question')
    run.check(saved_rows(p) == [], 'after Not now nothing is saved')


def save_it(run, site):
    p = run.phone
    sign_in_by_hand(run, site, ADA, WORD['first'])
    p.see(QUESTIONS['save'], 25)
    p.tap('Details')
    p.see('Never for this site')
    picture(run, 'x-details', 'the details of the question: the name, the hidden password and Never')
    p.tap('Save')
    says(run, 'Password saved.')
    run.check(saved_rows(p) == [row_of(site, ADA)], 'the list has the account', saved_rows(p))
    sign_in_by_hand(run, site, ADA, WORD['first'])
    quiet(run, 'the same sign-in again brings no question')


def fill(run, site, name, host=SHOP, path='/one'):
    """A new page with the cursor in its password box, and the name tapped. Gives the document."""
    doc = look_at(run, site, path, host)
    tap_in_page(run, site, doc, 'word')
    run.phone.tap('Fill in ' + name, 30)
    return doc


def holds(run, site, doc, rule, want, seconds=15):
    try:
        run.phone.wait(lambda: site.held(doc) == want, seconds if any(want) else 0, 'filled boxes', every=0.3)
    except Failed:
        pass
    got = site.held(doc)
    run.check(got == want, rule, 'name %s, password %s' % ('right' if got[0] == want[0] else 'differs', 'right' if got[1] == want[1] else 'differs'))


def fill_it_in(run, site):
    p = run.phone
    p.sh('am force-stop ' + PKG)
    p.ready()
    doc = look_at(run, site, '/one')
    tap_in_page(run, site, doc, 'word')
    offers(run, 'a tapped box brings the saved name', [ADA])
    picture(run, 'x-names', 'the saved name above the keyboard')
    holds(run, site, doc, 'before a name is tapped the page has nothing', ('', ''))
    p.tap('Fill in ' + ADA)
    cancel_unlock(run)
    time.sleep(2)
    holds(run, site, doc, 'without the unlock the page gets nothing', ('', ''))
    if not p.offered('Fill in ' + ADA, 5):
        tap_in_page(run, site, doc, 'word')
    p.tap('Fill in ' + ADA)
    unlock(run, 'fill in a saved password')
    p.unlocked_at = time.monotonic()
    before = len(site.signs)
    holds(run, site, doc, 'after the unlock the page has the name and the password', (ADA, WORD['first']))
    picture(run, 'x-filled', 'the page after the unlock, filled in')
    time.sleep(3)
    run.check(len(site.signs) == before, 'Maglev does not send the form')
    run.check(send_form(run, site, doc)[3], 'the site takes what was filled in')


def two_accounts(run, site):
    p = run.phone
    run.check(sign_in_by_hand(run, site, BO, WORD['second']), 'the second account signs in')
    p.see(QUESTIONS['save'], 25)
    p.tap('Save')
    says(run, 'Password saved.')
    doc = look_at(run, site, '/one')
    tap_in_page(run, site, doc, 'word')
    offers(run, 'both accounts of the site are offered', [ADA, BO])
    picture(run, 'x-two-names', 'two saved names for one site')
    p.tap('Fill in ' + BO)
    if p.unlocked_at and time.monotonic() - p.unlocked_at < 270:
        no_prompt(run, 'a second fill within the five minutes asks for nothing')
    else:
        unlock(run)
        p.unlocked_at = time.monotonic()
    holds(run, site, doc, 'the tapped account is filled in, not the other', (BO, WORD['second']))


def other_addresses(run, site):
    p = run.phone
    doc = look_at(run, site, '/one', TWIN)
    tap_in_page(run, site, doc, 'word')
    offers(run, 'the address with www counts as the same site', [ADA, BO])
    doc = look_at(run, site, '/one', ELSEWHERE)
    tap_in_page(run, site, doc, 'word')
    offers(run, 'another address gets no names', [])
    picture(run, 'x-elsewhere', 'a sign-in box of another address: no names')
    holds(run, site, doc, 'and nothing is filled in there', ('', ''))


def frames_get_nothing(run, site):
    p = run.phone
    for host, inside, what in ((ELSEWHERE, SHOP, "the saved site in a frame of another site"), (SHOP, ELSEWHERE, 'another site in a frame of the saved site')):
        since = len(site.docs)
        outer = look_at(run, site, '/frame', host)
        inner = p.wait(lambda: site.newest(inside, '/one', since, site.docs[outer][2]), 30, 'page in the frame')
        p.wait(lambda: site.last(inner), 20, 'word from the frame')
        tap_in_page(run, site, inner, 'word', frame=outer)
        offers(run, what + ': no names', [])
        holds(run, site, inner, what + ': nothing in its boxes', ('', ''))
    picture(run, 'x-frame', "a sign-in box in a frame of another site: no names")
    since = len(site.docs)
    doc = fill(run, site, ADA, path='/both')
    if prompt_opens(p, 5):
        unlock(run)
        p.unlocked_at = time.monotonic()
    holds(run, site, doc, 'a page with a frame is filled in itself', (ADA, WORD['first']))
    inner = site.newest(ELSEWHERE, '/one', since, site.docs[doc][2])
    time.sleep(2)
    run.check(inner is not None and site.held(inner) == ('', ''), 'the frame of the other site in it stays empty')


def prompt_opens(p, seconds):
    try:
        return p.wait(lambda: prompt_open(p), seconds, 'question', every=0.4)
    except Failed:
        return None


def five_minutes(run, site):
    p = run.phone
    p.sh('am force-stop ' + PKG)
    p.ready()
    doc = fill(run, site, ADA)
    run.check(prompt_opens(p, 20), 'after Maglev was closed the next fill asks again, whatever is left of the five minutes')
    unlock(run)
    t0 = time.monotonic()
    holds(run, site, doc, 'and fills in after it', (ADA, WORD['first']))
    time.sleep(max(0, 200 - (time.monotonic() - t0)))
    doc = fill(run, site, ADA)
    if time.monotonic() - t0 < 295:
        no_prompt(run, 'more than three minutes later a fill asks for nothing')
        holds(run, site, doc, 'and fills in', (ADA, WORD['first']))
    else:
        run.note('this emulator was too slow to fill in once more before the five minutes were over')
        if prompt_open(p):
            cancel_unlock(run)
    time.sleep(max(0, 315 - (time.monotonic() - t0)))
    doc = fill(run, site, ADA)
    run.check(prompt_opens(p, 20), 'after the five minutes a fill asks again: a fill in between did not make them longer')
    cancel_unlock(run)
    holds(run, site, doc, 'and without the unlock nothing is filled in', ('', ''))


def private_tab(run, site):
    p = run.phone
    awake(p)
    p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': True})
    try:
        run.check(sign_in_by_hand(run, site, CY, WORD['private']), 'signing in works in a private tab')
        quiet(run, 'a private tab brings no question to save')
        picture(run, 'x-private', 'after a sign-in in a private tab: no question')
        doc = look_at(run, site, '/one')
        tap_in_page(run, site, doc, 'word')
        offers(run, 'saved names are offered in a private tab too', [ADA, BO])
    finally:
        p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False}, must=False)
    time.sleep(3)
    run.check(saved_rows(p) == [row_of(site, ADA), row_of(site, BO)], 'nothing of the private tab is saved', saved_rows(p))


def never_here(run, site):
    p = run.phone
    site.right[EVE] = WORD['elsewhere']
    sign_in_by_hand(run, site, EVE, WORD['elsewhere'], ELSEWHERE)
    p.see(QUESTIONS['save'], 25)
    p.tap('Details')
    p.tap('Never for this site')
    says(run, 'Never asks on this site.')
    sign_in_by_hand(run, site, EVE, WORD['elsewhere'], ELSEWHERE)
    quiet(run, 'after Never the site brings no question')
    passwords_page(p, 'passwords-never')
    remove = re.compile('^Remove ' + re.escape(ELSEWHERE))
    run.check(p.offered(remove, 20), 'the site is in the list of sites that never ask')
    picture(run, 'x-never', 'the sites that never ask')
    p.tap(remove)
    time.sleep(2)
    sign_in_by_hand(run, site, EVE, WORD['elsewhere'], ELSEWHERE)
    run.check(p.offered(QUESTIONS['save'], 25), 'taken off the list, the site is asked about again')
    p.tap('Not now')


def update_it(run, site):
    p = run.phone
    site.right[ADA] = WORD['next']
    run.check(sign_in_by_hand(run, site, ADA, WORD['next']), 'the site takes the new password')
    run.check(p.offered(QUESTIONS['update'], 25), 'a new password for a saved name brings the question to update')
    picture(run, 'x-update', 'the question to update a saved password')
    p.tap('Update')
    unlock(run, 'change a saved password')
    says(run, 'Password updated.')
    run.check(saved_rows(p) == [row_of(site, ADA), row_of(site, BO)], 'the list has no second entry for that name', saved_rows(p))
    doc = fill(run, site, ADA)
    if prompt_opens(p, 6):
        unlock(run)
    holds(run, site, doc, 'the new password is filled in', (ADA, WORD['next']))


def small_box(run, site):
    p, ask = run.phone, re.compile('^Sign in to ' + re.escape(SHOP))
    p.sh('am force-stop ' + PKG)
    p.ready()
    look_at(run, site, '/attic')
    p.see(ask, 30)
    p.see('Save password')
    p.type_into(re.compile('^Username$'), DOT)
    type_secret(p, re.compile('^Password$'), WORD['box'])
    hide_keyboard(p)
    if not switch_now(p, 'Save password'):
        raise Failed('no switch to save the password in the small box')
    turn(p, 'Save password', True)
    picture(run, 'x-small-box', 'the small box of a site that asks for a sign-in first, with the switch to save')
    p.tap(re.compile('^Sign in$'))
    run.check(p.wait(lambda: 'right' in site.asked, 40, 'request with the right password'), 'the box signs in')
    says(run, 'Password saved.')
    # WebView remembers such a sign-in until the app stops.
    p.sh('am force-stop ' + PKG)
    p.ready()
    site.asked.clear()
    look_at(run, site, '/attic')
    p.see(ask, 30)
    picture(run, 'x-small-box-saved', 'the small box with the saved sign-in')
    p.tap(re.compile('^%s.*Saved for this site' % DOT))
    unlock(run, 'sign in with a saved password')
    run.check(p.wait(lambda: 'right' in site.asked, 40, 'request with the saved password'), 'a tap on the saved name and the unlock sign in')
    run.check('wrong' not in site.asked, 'no wrong password went out', site.asked)
    run.note("not tested: a saved sign-in for a download. Its requests come from Maglev's own downloader, which has a fixed list of authorities built in, so no test authority can reach it")



# -- the pages under Settings, Browser, Passwords

def paste_in_maglev(run):
    """What Paste puts into a box of Maglev itself: the name on Add password, the one box there that shows what it holds and
    takes any text. Cancel leaves the page, so nothing is saved."""
    p, box = run.phone, re.compile('^Username$')
    passwords_page(p, 'passwords-add')
    p.focus(box)
    p.delete(len(p.held(box) or ''))
    # An empty box can read as its hint, so what it reads as now is what a pasted text has to differ from.
    empty = p.wait(lambda: [text for text in [p.held(box)] if text is not None], 45, 'empty box to paste into')[0]
    p.sh('input keyevent 279')  # Paste
    got = p.wait(lambda: next((text for text in [p.held(box)] if text not in (None, empty)), None), 20, 'pasted text in a box of Maglev')
    hide_keyboard(p)
    p.tap('Cancel')
    return got


def saved_word(run, site, row, why='copy this password'):
    """The password Maglev has for a row, by the way a person would take it: Copy, the unlock, and Paste into the
    password box of a page, which tells the server. Without a WebView it is pasted into a box of Maglev."""
    p = run.phone
    open_entry(p, row)
    p.tap('Copy password')
    unlock(run, why)
    time.sleep(1)
    if not site.pages:
        return paste_in_maglev(run)
    doc = look_at(run, site, '/one')
    tap_in_page(run, site, doc, 'word')
    p.sh('input keyevent 279')  # Paste
    p.wait(lambda: site.held(doc)[1], 20, 'pasted text in the page', every=0.3)
    return site.held(doc)[1]


def has_word(run, site, row, key, rule):
    # From here on the phone's keyboard may know this word: it reads the clipboard by itself.
    run.phone.copied.setdefault(key, os.path.getsize(run.phone.logcat_path))
    got = saved_word(run, site, row)
    run.check(got == WORD[key], rule, next(('it is the one called ' + k for k, w in WORD.items() if w == got), 'it is none of the test'))


def saved_passwords_page(run):
    """The Saved passwords page: list, search, show, copy, edit, add, delete, previous, import with undo, export, who is in charge, no screen lock"""
    p = run.phone
    with passwords_ready(run, pages=False) as site:
        works = site.pages and works_in_pages(run)
        if site.pages and not works:
            run.note("this image's WebView is too old for Maglev to save or fill in pages, so here only its own pages count")
        for name, work, *args in (('add by hand', add_and_refuse), ('search', search_rows), ('show', show_and_hide), ('copy', copy_it), ('edit', edit_it),
                                  ('previous password', previous_one), ('delete', delete_one), ('import from Chrome', import_chrome),
                                  ('import from Bitwarden', import_bitwarden), ('export', export_them), ('who is in charge', who_is_in_charge, works),
                                  ('no screen lock', no_screen_lock, works)):
            run.part('passwords page, ' + name, work, site, *args)


def add_and_refuse(run, site):
    p = run.phone
    run.check(saved_rows(p) == [], 'at first nothing is saved')
    picture(run, 'y-empty', 'Saved passwords with nothing in it')
    add_by_hand(run, site.base(), ADA, WORD['hand'])
    says(run, 'Password saved.')
    add_by_hand(run, site.base(), BO, WORD['second'])
    want = [row_of(site, ADA), row_of(site, BO)]
    run.check(p.wait(lambda: saved_rows(p) == want, 30, 'two rows'), 'two passwords added by hand are in the list')
    picture(run, 'y-list', 'Saved passwords with two rows')
    add_by_hand(run, site.base(), ADA, WORD['elsewhere'])
    run.check(p.offered('That name is already saved for this site.', 15), 'the same name for the same site is refused')
    picture(run, 'y-add-twice', 'Add password with a name that is saved already')
    add_by_hand(run, 'http://' + ELSEWHERE, EVE, WORD['elsewhere'])
    run.check(p.offered(re.compile("^This address isn't secure"), 15), 'an http address is refused')
    run.check(saved_rows(p) == want, 'and neither of them is saved')


def search_rows(run, site):
    p = run.phone
    passwords_page(p, 'passwords-saved')
    p.type_into(re.compile('^Search passwords$'), 'ntry-bo')
    p.wait(lambda: not p.find(re.compile('^' + re.escape(row_of(site, ADA)))), 20, 'shorter list')
    run.check(p.find(re.compile('^' + re.escape(row_of(site, BO)))), 'the search keeps the row that fits and drops the other')
    picture(run, 'y-search', 'the search in Saved passwords')
    p.type_into(re.compile('^Search passwords$|ntry-bo'), 'qq', clear=len('ntry-bo'))
    run.check(p.offered('No matches', 15), 'a search without a hit says so')
    # The list keeps its search while Maglev runs, as it should, and the next parts look for their rows in it.
    p.type_into(re.compile('^Search passwords$|^qq$'), '', clear=len('qq'))
    hide_keyboard(p)
    run.check(all(p.offered(re.compile('^' + re.escape(row_of(site, name))), 15) for name in (ADA, BO)), 'with the search empty again every row is back')


def show_and_hide(run, site):
    p = run.phone
    open_entry(p, row_of(site, ADA))
    picture(run, 'y-entry', 'one saved password, still hidden')
    run.check(p.find('Password, hidden'), 'the page of a password opens with dots')
    p.tap('Show password')
    unlock(run, 'show this password')
    run.check(is_shown(p), 'after the unlock the password shows')
    word = shown_word(p)
    if word:
        run.check(word == WORD['hand'], 'and it is the saved one')
    else:
        run.note('the protected screen can not be read here: the copy below proves which password it is')
    seen_from_outside(run, 'y-shown', 'what the person sees while the password shows, taken outside the phone')
    p.tap('Hide password')
    run.check(p.offered('Password, hidden', 15), 'Hide brings the dots back')
    p.tap('Show password')
    run.check(prompt_opens(p, 20), 'showing it again asks again, right after the last unlock')
    cancel_unlock(run)
    run.check(p.offered('Password, hidden', 15), 'without the unlock it stays hidden')


def copy_it(run, site):
    p = run.phone
    has_word(run, site, row_of(site, ADA), 'hand', 'Copy gives the saved password')
    open_entry(p, row_of(site, ADA))
    if p.api >= 33:
        # A name is no secret and has no mark: this shows that the check below can fail, and that it looks at a new copy.
        p.tap('Copy username')
        run.check(p.wait(lambda: sensitive_mark(p) is False, 20, 'copied name without a mark in the clipboard', every=0.5), 'a copied name is in the clipboard without the mark for secrets')
    p.tap('Copy password')
    unlock(run)
    picture(run, 'y-copied', 'right after Copy: Android 13 and newer must not show the password in its preview', settle=0)
    if p.api >= 33:
        run.check(p.wait(lambda: sensitive_mark(p), 20, 'mark for secrets on the copied password', every=0.5), 'a copied password carries the mark that keeps it out of previews and the clipboard history')


def edit_it(run, site):
    p = run.phone
    open_entry(p, row_of(site, ADA))
    p.tap('Edit')
    unlock(run, 'edit this password')
    p.see('Edit password', 20)
    type_secret(p, re.compile('^Password$'), WORD['edited'])
    hide_keyboard(p)
    picture(run, 'y-edit', 'Edit password, with a new one typed')
    p.tap('Save')
    says(run, 'Saved.')
    run.check(p.offered(re.compile('^Use the previous password'), 15), 'after an edit the previous password is offered')
    picture(run, 'y-previous', 'a password with a previous one')
    has_word(run, site, row_of(site, ADA), 'edited', 'the edited password is saved')


def previous_one(run, site):
    p = run.phone
    open_entry(p, row_of(site, ADA))
    p.tap(re.compile('^Use the previous password'))
    unlock(run, 'bring back the previous password')
    says(run, 'The previous password is back.')
    has_word(run, site, row_of(site, ADA), 'hand', 'the previous password is back')


def delete_one(run, site):
    p = run.phone
    open_entry(p, row_of(site, BO))
    p.tap('Delete')
    p.see('Delete this password?')
    time.sleep(1)  # its button ignores a finger for half a second
    picture(run, 'y-delete', 'the question before a password is deleted', settle=0)
    p.tap('Cancel')
    time.sleep(1)
    run.check(row_of(site, BO) in saved_rows(p), 'Cancel deletes nothing')
    open_entry(p, row_of(site, BO))
    p.tap('Delete')
    p.see('Delete this password?')
    time.sleep(1)
    p.tap('Delete')
    unlock(run, 'delete this password')
    run.check(p.wait(lambda: saved_rows(p) == [row_of(site, ADA)], 30, 'shorter list'), 'the deleted one is gone and the other stays')


def pick_file(p, name):
    """Picks a file of Download in Android's own picker."""
    picker = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 25, 'file picker')
    file = re.compile('^' + re.escape(name))
    try:
        p.wait(lambda: p.find(file, package=picker), 8, 'the file')
    except Failed:
        p.tap(re.compile('^Show roots$'), package=picker)
        p.tap(re.compile('^Downloads?$'), package=picker)
        p.wait(lambda: p.find(file, package=picker), 30, 'the file in Downloads')
    if p.api >= 30:
        press_until(p, file, picker, lambda: p.front() == PKG)
        return
    p.tap(file, package=picker)
    p.wait(lambda: p.front() == PKG, 25, 'return to Maglev')


def import_file(run, source, name, text):
    """Puts the file on the phone and picks it, up to the look at what is in it."""
    p, path = run.phone, '/sdcard/Download/' + name
    put_file(p, path, text)
    p.sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///storage/emulated/0/Download/' + name)
    passwords_page(p, 'passwords-import')
    p.tap(re.compile('^' + source))
    pick_file(p, name)
    p.see(re.compile(r'^\d+ passwords? in this file$'), 40)
    return path


def there(p, path):
    return p.sh('ls %s 2>/dev/null' % path).strip() == path


def undo_import(run, body):
    p = run.phone
    p.see('Undo the last import?')
    run.check(p.offered(body, 10), 'the question before the undo says what goes', labels(p.nodes())[:6])
    time.sleep(1)
    picture(run, 'y-undo', 'the question before an import is undone', settle=0)
    p.tap('Undo import')
    unlock(run, 'undo the last import')
    says(run, 'Import undone.')


def import_chrome(run, site):
    p = run.phone
    before = saved_rows(p)
    run.check(before == [row_of(site, ADA)], 'one password is saved before the import', before)
    rows = [('Shop', site.base() + '/one', ADA, WORD['differs']), ('Other', site.base(ELSEWHERE) + '/one', EVE, WORD['chrome']),
            ('Plain', 'http://lane-plain.test/', DOT, WORD['box']), ('App', 'android://c2lnbg==@com.example.lane/', DOT, WORD['box'])]
    text = 'name,url,username,password,note\n' + ''.join('%s,%s,%s,%s,\n' % r for r in rows)
    import_file(run, 'Chrome, Edge', 'lane-chrome.csv', text)
    said = labels(p.nodes())
    run.check('4 passwords in this file' in said, 'the look at the file counts every row', said[:14])
    for row, number in (('New', '1'), ('Already in Maglev', '0')):
        run.check(row in said and said[said.index(row) + 1:said.index(row) + 2] == [number], '%s: %s' % (row, number), said[:14])
    run.check(saved_rows(p) == before, 'looking at a file saves nothing')
    path = import_file(run, 'Chrome, Edge', 'lane-chrome.csv', text)
    picture(run, 'y-import-look', 'what is in a file of Chrome, before anything is added')
    p.scroll_to(re.compile("^Use the file's$"), PKG)
    p.tap("Use the file's")
    p.tap('Import 2 passwords')
    unlock(run, "replace saved passwords with the file's")
    run.check(p.offered(re.compile('^2 passwords imported'), 25), 'the import says how many it took')
    run.check(p.find(re.compile('^Not everything in lane-chrome.csv is in Maglev')), 'and that the file still has something Maglev left out')
    picture(run, 'y-import-done', 'after an import that left something out: keeping the file comes first')
    p.tap('Undo import')
    undo_import(run, re.compile('^1 imported password goes, and 1 replaced one goes back'))
    run.check(p.wait(lambda: saved_rows(p) == before, 30, 'the list as before'), 'after the undo the list is as before')
    has_word(run, site, row_of(site, ADA), 'hand', 'and the replaced password is the old one again')
    run.check(there(p, path), 'the file is left alone')
    p.sh('rm ' + path)


def import_bitwarden(run, site):
    p = run.phone
    before = saved_rows(p)
    text = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' \
           ',,login,Lane shop,,,0,%s,%s,%s,\n,,note,Lane note,Only words,,0,,,,\n' % (site.base(), CY, WORD['warden'])
    path = import_file(run, 'Bitwarden', 'lane-warden.csv', text)
    p.tap('Import 1 password')
    no_prompt(run, 'an import that replaces nothing needs no unlock')
    run.check(p.offered(re.compile('^1 password imported'), 25), 'the login of Bitwarden is taken')
    p.tap('Delete file')
    said = p.see(re.compile("^(File deleted|Couldn't delete the file)"), 25)
    gone = not there(p, path)
    run.check((said.text or said.desc).startswith('File deleted') == gone, 'what Maglev says about the file is true', '%s, and it is %s' % (said.text or said.desc, 'gone' if gone else 'still there'))
    picture(run, 'y-file', 'after Delete file')
    if not gone:
        run.note('the file app of this Android did not let Maglev delete the file')
        p.sh('rm ' + path)
    p.tap('Done')
    row = row_of(site, CY)
    run.check(row in saved_rows(p), 'the imported account is in the list')
    has_word(run, site, row, 'warden', 'with the password of the file')
    p.sh('am force-stop ' + PKG)
    passwords_page(p)
    p.scroll_to(re.compile('^Undo the last import'), PKG)
    p.tap(re.compile('^Undo the last import'))
    undo_import(run, re.compile('^1 imported password goes'))
    run.check(p.wait(lambda: saved_rows(p) == before, 30, 'the list as before'), 'the undo works from the Passwords page too, after a restart')


def pick_own_folder(p, name):
    """Picks a folder at the top of the phone's own storage in Android's picker."""
    picker = p.wait(lambda: p.front() not in ('', PKG) and p.front(), 25, 'folder picker')
    lane = re.compile('^%s$' % name)
    try:
        p.wait(lambda: p.find(lane, package=picker), 8, 'the folder')
    except Failed:
        if p.api < 30:
            # Before Android 11 the picker leaves the phone's own storage out of its list until its menu is told to show it.
            p.tap(re.compile('^More options$'), package=picker)
            time.sleep(1)
            show = re.compile('^Show internal storage$')
            if p.find(show, package=picker):
                p.tap(show, package=picker)
            else:
                p.sh('input keyevent KEYCODE_BACK')
            time.sleep(1)
        p.tap(re.compile('^Show roots$'), package=picker)
        own = [p.sh('getprop ro.product.model').strip(), p.sh('settings get global device_name').strip(), 'Internal storage']
        p.tap(re.compile('^(%s)$' % '|'.join(map(re.escape, filter(None, own)))), package=picker)
        p.wait(lambda: p.find(lane, package=picker), 30, 'the folder ' + name)
    if p.api >= 30:
        up_and_in(p, lane, picker)
    else:
        p.tap(lane, package=picker)
    use_folder(p, picker, lane)


def export_them(run, site):
    p, folder = run.phone, 'LaneExport'
    p.sh('mkdir -p /sdcard/' + folder)
    kept = len(saved_rows(p))
    run.check(kept == 1, 'the one password left by the parts before is in the list', kept)
    passwords_page(p)
    p.scroll_to(re.compile('^Export passwords'), PKG)
    p.tap(re.compile('^Export passwords'))
    p.see('Export passwords?')
    run.check(p.find(re.compile('^Anyone who opens the file can read every password in it')), 'before an export Maglev warns that anyone can read the file')
    time.sleep(1)
    picture(run, 'y-export', 'the warning before an export', settle=0)
    p.tap('Export')
    pick_own_folder(p, folder)
    unlock(run, 'export your passwords')
    files = p.wait(lambda: p.sh('ls /sdcard/%s/*.csv 2>/dev/null' % folder).split(), 30, 'exported file')
    time.sleep(2)
    text = p.adb('exec-out', 'cat', files[0]).decode('utf-8-sig', 'replace')
    lines = text.splitlines()
    run.check(len(files) == 1 and len(lines) == 1 + kept and 'url' in lines[0], 'the export is one file with a head and one line for each password', '%d files, %d lines, %d saved' % (len(files), len(lines), kept))
    run.check(site.base() in text and ADA in text and WORD['hand'] in text, 'it has the address, the name and the password')
    for path in files:
        p.sh('rm ' + shlex.quote(path))


CHARGE = re.compile(r"^(.+ asks to save, not Maglev|Maglev asks to save)\.")


def who_is_in_charge(run, site, works):
    p = run.phone
    passwords_page(p)
    run.check(p.see(CHARGE, 40).text.startswith('Maglev asks'), 'without a password app on the phone Maglev is in charge')
    picture(run, 'y-charge-maglev', 'who saves and fills: Maglev, on a phone without a password app')
    found = re.findall(r'(?m)^\s*([\w.]+/[\w.$]+)\s*$', p.sh('cmd package query-services --brief -a android.service.autofill.AutofillService'))
    if not found:
        raise Skipped("this image has no password app to put in charge. The workflow Password apps brings one and checks the phone's side")
    p.sh('settings put secure autofill_service ' + shlex.quote(found[0]))
    try:
        p.sh('am force-stop ' + PKG)
        passwords_page(p)
        said = p.see(CHARGE, 40).text
        if said.startswith('Maglev asks'):
            raise Skipped('Android did not take %s as the password app' % found[0])
        run.check(True, "a phone's password app stays in charge until somebody picks Maglev", said)
        picture(run, 'y-charge-phone', "who saves and fills: the phone's password app")
        if site.pages:
            sign_in_by_hand(run, site, BO, WORD['second'])
            quiet(run, "with the phone's app in charge Maglev asks nothing")
            doc = look_at(run, site, '/one')
            tap_in_page(run, site, doc, 'word')
            offers(run, 'and offers no names', [])
        passwords_page(p)
        p.tap(re.compile(r'^Maglev\. '))
        p.wait(lambda: p.see(CHARGE).text.startswith('Maglev asks'), 20, 'Maglev in charge')
        run.check(True, 'a tap puts Maglev in charge')
        if works:
            doc = look_at(run, site, '/one')
            tap_in_page(run, site, doc, 'word')
            offers(run, 'and then it offers its names again', [ADA])
    finally:
        p.sh('settings delete secure autofill_service')


def no_screen_lock(run, site, works):
    p = run.phone
    rows = saved_rows(p)
    set_lock(p, False)
    p.sh('am force-stop ' + PKG)
    passwords_page(p)
    run.check(p.offered('No screen lock', 30), 'without a screen lock the page says so')
    run.check(p.find(re.compile(r'^(1 password was|\d+ passwords were) erased$')), 'and that the passwords are erased', labels(p.nodes())[:10])
    picture(run, 'y-no-lock', 'the Passwords page after the screen lock was turned off')
    now = saved_rows(p)
    run.check(rows and len(now) == len(rows) and all('Password erased' in r for r in now), 'names and addresses stay, marked as erased', now)
    picture(run, 'y-erased', 'the list after the screen lock was turned off')
    add_by_hand(run, site.base(ELSEWHERE), EVE, WORD['elsewhere'])
    run.check(p.offered(re.compile("^Your phone has no screen lock, so Maglev can't keep passwords safe"), 10), 'adding a password is refused with the reason')
    run.check(saved_rows(p) == now, 'and nothing is saved')
    site.right[EVE] = WORD['elsewhere']
    if site.pages:
        sign_in_by_hand(run, site, EVE, WORD['elsewhere'], ELSEWHERE)
        quiet(run, 'without a screen lock a sign-in brings no question')
    set_lock(p, True)
    p.sh('am force-stop ' + PKG)
    passwords_page(p)
    p.see('Who saves and fills', 40)
    run.check(not p.find('No screen lock'), 'with a new screen lock that line is gone')
    run.check(saved_rows(p) == now, 'and what was erased stays marked as erased')
    add_by_hand(run, site.base(ELSEWHERE), EVE, WORD['elsewhere'])
    row = row_of(site, EVE, ELSEWHERE)
    run.check(p.wait(lambda: row in saved_rows(p), 30, 'new row'), 'and a password can be saved again')
    has_word(run, site, row, 'elsewhere', 'which opens with the new screen lock')


def seen_from_outside(run, name, text):
    """A picture of the emulator's own window, which has what a protected screen shows. For the eye only, no check."""
    with tempfile.TemporaryDirectory() as here:
        run.phone.adb('emu', 'screenrecord', 'screenshot', here)
        end = time.monotonic() + 8
        while time.monotonic() < end and not os.listdir(here):
            time.sleep(0.5)
        time.sleep(1)
        files = os.listdir(here)
        if not files:
            return run.note('no picture %s: this emulator takes none from outside' % name)
        with open(os.path.join(here, files[0]), 'rb') as f:
            picture(run, name, text, data=f.read())



# -- what must never happen to a password

CONTROL = 'Gumble-3390-lattice'  # never typed into Maglev: planted, to see that the search finds what is there


def disguises(word):
    """A word as it can lie in a file or a log: as it is, in two bytes a letter as WebView keeps the state of a page, and
    in base64, whichever of the three places in a group of three bytes it starts at."""
    found = {'plain': word.encode(), 'two bytes a letter': word.encode('utf-16-le')}
    for kind, raw in list(found.items()):
        for shift in range(3):
            text = base64.b64encode(b'\0' * shift + raw)
            # The first and last letters also hold bits of the neighbours.
            middle = text[4 if shift else 0:(len(shift * b'0' + raw) // 3) * 4]
            found['%s in base64, %d' % (kind, shift)] = middle
            found['%s in base64 for addresses, %d' % (kind, shift)] = middle.replace(b'+', b'-').replace(b'/', b'_')
    return found


def find_words(data, words):
    """Which words are in these bytes and how, by the names they have here: a report never repeats one."""
    return ['%s, %s' % (key, kind) for key, word in words.items() for kind, raw in disguises(word).items() if raw in data]


def packed(p, folder):
    """Every file under a folder of the phone, as (name, bytes)."""
    data = p.adb('exec-out', 'su 0 tar -cf - %s 2>/dev/null' % folder, timeout=300)
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as tar:
            return [(m.name, tar.extractfile(m).read()) for m in tar if m.isfile()]
    except tarfile.TarError as e:
        raise Failed('%s could not be read: %s, %d bytes' % (folder, e, len(data)))


def sensitive_mark(p):
    """Whether what is in the clipboard carries Android's mark for something no preview, history or log may show. None when
    Android gives no answer. Asks for the description of the clip, which has no word of the text in it, as the shell, which
    may read the clipboard in the background (ClipboardService.clipboardAccessAllowed). Call 5 of IClipboard, from Android
    13 on, takes the package and the user; from 14 on also a tag, here none, and the device."""
    plain, tagged = 'i32 0', 'i32 -1 i32 0 i32 0'
    for rest in ((plain, tagged) if p.api < 34 else (tagged, plain)):
        said = p.sh('service call clipboard 5 s16 com.android.shell ' + rest)
        # Rows of numbers as they lie in memory, each row followed by its letters in quotes.
        numbers = [int(n, 16) for row in said.splitlines() for n in re.findall(r'\b[0-9a-f]{8}\b', row.partition("'")[0])]
        if numbers[:2] == [0, 1]:  # no error, and there is a description
            data = struct.pack('<%dI' % len(numbers), *numbers)
            name = 'android.content.extra.IS_SENSITIVE'
            # The name, its end, then "a truth value" and "true".
            return any(re.search(re.escape(name.encode(kind)) + rb'\0{1,8}\x09\0\0\0\x01\0\0\0', data) for kind in ('utf-16-le', 'utf-8'))
    return None


KEYBOARD_TAG, KEYBOARD_API = 'AutoPasteSuggestionHelper', 34


def from_the_keyboard(p, log, words):
    """The lines the phone's own keyboard wrote about the clipboard with a word that was copied before, and the log without
    them. Gboard on Android 14 logs the items of the clipboard when it can't suggest them, and a copy that
    no keyboard can read could not be pasted. Seen there under one tag only, so any other line with a password
    counts, the keyboard's too: it may have learned the word from a box. Whose line it is comes from the number of the
    process, which Android tells at each start."""
    if p.api != KEYBOARD_API:
        return [], log
    keyboard = p.sh('settings get secure default_input_method').partition('/')[0].strip().encode()
    raws = {key: set(disguises(word).values()) for key, word in words.items()}
    owners, theirs, rest, at = {}, [], [], 0
    for line in log.splitlines(keepends=True):
        start = re.search(rb'ActivityManager: Start proc (\d+):([\w.]+)', line)
        if start:
            owners[start[1]] = start[2]
        elif b'Entered the Android system server' in line:
            owners.clear()  # after a restart of Android the old numbers belong to others
        held = [key for key, forms in raws.items() if any(raw in line for raw in forms)]
        if held:
            writer = re.match(rb'\S+ \S+\s+(\d+)\s+\d+ [A-Z] %s\s*: .*\bClip items are \[ClipItem\{' % KEYBOARD_TAG.encode(), line)
            known = bool(keyboard and writer) and owners.get(writer[1]) == keyboard and all(p.copied.get(key, len(log)) <= at for key in held)
        else:
            known = False
        (theirs if known else rest).append(line)
        at += len(line)
    return theirs, b''.join(rest)


def traces(run, when, keys):
    """Looks for these passwords in the whole log and in every file of Maglev."""
    p, words = run.phone, dict({k: WORD[k] for k in keys}, control=CONTROL)
    p.state()  # writes a new debug dump, which is one of the files
    plant = '/data/data/%s/cache/lane-control' % PKG
    put_file(p, '/data/local/tmp/lane-control', CONTROL + '\n' + base64.b64encode(b'x' + CONTROL.encode()).decode())
    p.sh('su 0 cp /data/local/tmp/lane-control %s; log -t lane-control "$(head -n 1 /data/local/tmp/lane-control)"; rm /data/local/tmp/lane-control' % plant)
    time.sleep(3)
    with open(p.logcat_path, 'rb') as f:
        log = f.read()
    said = find_words(log, words)
    run.check([s for s in said if s.startswith('control')], when + ': the search finds what was planted in the log', len(log))
    asked = {k: WORD[k] for k in keys}
    bad = find_words(log, asked)
    known, rest = from_the_keyboard(p, log, asked) if bad else ([], log)
    if known:
        run.note("%s: the phone's own keyboard wrote a copied password into Android's log, %d times, under the tag %s. It reads the clipboard by itself, and Maglev can't keep it from that" % (when, len(known), KEYBOARD_TAG))
        bad = find_words(rest, asked)
    lines = [line[:60].decode('utf-8', 'replace') for line in rest.splitlines() if find_words(line, asked)] if bad else []
    run.check(not bad, when + ': no password in the whole log', '%s %s' % (bad, lines[:5]))
    hits, count, planted = [], 0, False
    for folder in ('/data/data/' + PKG, '/data/user_de/0/' + PKG, '/sdcard/Android/data/' + PKG, SAVE_DIR):
        if p.sh('su 0 ls -d %s 2>/dev/null' % folder).strip() != folder:
            continue
        for name, data in packed(p, folder):
            count += 1
            found = find_words(data, words)
            planted = planted or (name.endswith('lane-control') and any('plain' == s.rpartition(', ')[2] for s in found) and any('base64' in s for s in found))
            hits += ['%s: %s' % (name, s) for s in found if not name.endswith('lane-control')]
    p.sh('su 0 rm ' + plant)
    run.check(planted, when + ': the search finds what was planted among the files, plain and in base64', '%d files' % count)
    run.check(not hits, when + ': no password in any file of Maglev', hits[:8] or '%d files' % count)


def colours(data, top=0.1, low=0.85, step=8):
    """How many different colours a part of the screen has, sampled."""
    width, height = struct.unpack('<II', data[:8]) if len(data) > 16 else (0, 0)
    head = len(data) - width * height * 4
    if head not in (12, 16):
        return 0  # older Android gives no picture at all of a protected screen
    return len({data[head + (y * width + x) * 4:head + (y * width + x) * 4 + 3] for y in range(int(height * top), int(height * low), step) for x in range(0, width, step)})


def kept_secret(p):
    """Whether Maglev's own window has Android's mark for a screen nobody may take a picture of."""
    said = p.sh('dumpsys window windows')
    block = re.search(r'Window #\d+ Window\{[^\n]*%s\}.*?(?=\n\s*Window #|\Z)' % re.escape(MAIN), said, re.S)
    if not block:
        raise Failed("Maglev's window is not in Android's list")
    flags = re.search(r'\bfl=([^\n]*)', block[0])
    number = re.match(r'#?([0-9a-fA-F]{6,8})\b', flags[1]) if flags else None
    return bool(int(number[1], 16) & 0x2000) if number else bool(flags and re.search(r'\bSECURE\b', flags[1]))


def guarded(run, what, name):
    p = run.phone
    run.check(is_shown(p), what + ': the password shows')  # the tap needs a moment, and before it there is nothing to protect
    run.check(kept_secret(p), what + ': the screen is marked as protected')
    count = colours(raw_screen(p))
    picture(run, name, 'a screenshot while a password shows: it has to be blank (%s)' % what, settle=0)
    run.check(count <= 2, what + ': a screenshot of it is blank', '%d colours' % count)


def recent_card(data):
    """The card of Maglev's page among the recent apps: its box, and for each of its lines the first and the last point, as
    its corners are round. None when no card as wide and as high as a small screen is found. The card is as far as the
    page's own colour goes in the middle of the picture. A line without that colour goes from edge to edge."""
    width, height, head = raw_size(data)
    point = lambda x, y: data[head + (y * width + x) * 4:head + (y * width + x) * 4 + 3]
    page = point(width // 2, height // 2)
    across = [x for x in range(width) if point(x, height // 2) == page]
    down = [y for y in range(height) if point(width // 2, y) == page]
    left, right, top, low = across[0], across[-1], down[0], down[-1]
    wide, high = (right - left + 1) / width, (low - top + 1) / height
    if not 0.4 < wide < 0.95 or abs(wide - high) > 0.01:
        return None
    lines = {}
    for y in range(top, low + 1):
        first = next((x for x in range(left, right + 1) if point(x, y) == page), left)
        last = next((x for x in range(right, left - 1, -1) if point(x, y) == page), right)
        lines[y] = (first, last)
    return (left, top, right, low), lines


def on_recent_card(data, card, box, margin):
    """Where a box of Maglev's page is on its card among the recent apps."""
    (left, top, right, low), _ = card
    width, height, _ = raw_size(data)
    wide, high = (right - left + 1) / width, (low - top + 1) / height
    return (left + (box[0] - margin) * wide, top + (box[1] - margin) * high, left + (box[2] + margin) * wide, top + (box[3] + margin) * high)


def stains(before, after, but=(), card=None):
    """The points in which two pictures differ, and how much of them has one colour in the second one. A blank card is one
    colour; letters that were not there before are not. but: boxes of the picture that are not looked at. card: only what
    is on this card counts, as the launcher can draw a frame around it and fade its own buttons."""
    width, height = struct.unpack('<II', before[:8])
    if before[:8] != after[:8] or len(before) != len(after):
        raise Failed('two pictures of different size')
    head, tally = len(before) - width * height * 4, {}
    for y in range(int(height * 0.06), height, 3):
        first, last = card[1].get(y, (width, 0)) if card else (0, width)
        a, b = before[head + y * width * 4:head + (y + 1) * width * 4], after[head + y * width * 4:head + (y + 1) * width * 4]
        if a == b:
            continue
        for x in range(0, width * 4, 12):
            if not first <= x // 4 <= last or any(left <= x // 4 <= right and top <= y <= low for left, top, right, low in but):
                continue
            if any(abs(a[x + i] - b[x + i]) > 24 for i in range(3)):
                tone = tuple(v // 16 for v in b[x:x + 3])
                tally[tone] = tally.get(tone, 0) + 1
    count = sum(tally.values())
    return count, max(tally.values()) / count if count else 1.0


def recent_apps(run, name, text):
    p = run.phone
    p.sh('input keyevent KEYCODE_APP_SWITCH')
    time.sleep(4)
    picture(run, name, text, settle=0)
    return raw_screen(p)


def nothing_leaks(run):
    """Where a password must never be: the log, Maglev's files, the debug dump, a screenshot, the recent apps; and what must be gone after the unlock ran out, a clear and a restart"""
    p = run.phone
    with passwords_ready(run) as site:
        works = works_in_pages(run)
        for name, work, *args in (('everything once', use_them_all, works), ('screenshots', no_screenshots), ('recent apps', not_in_recent_apps),
                                  ('after the unlock ran out', after_the_unlock, works), ('after a restart', after_a_restart), ('after a clear', after_a_clear, works)):
            run.part('no leak, ' + name, work, site, *args)
        run.note('looked for as it is, in two bytes a letter and in base64. Not seen: a password inside something packed or encrypted, in the memory of the app, or in what a keyboard or another app keeps')


USED = ('first', 'wrong', 'private', 'edited')


def use_them_all(run, site, works):
    """Every way a password goes through Maglev, and then the search."""
    p, row = run.phone, row_of(site, ADA)
    sign_in_by_hand(run, site, ADA, WORD['wrong'])
    sign_in_by_hand(run, site, ADA, WORD['first'])
    if works:
        p.see(QUESTIONS['save'], 25)
        p.tap('Details')
        p.tap('Show password')
        guarded(run, 'the question to save', 'z-question')
        p.tap('Hide password')
        p.tap('Save')
        time.sleep(3)
        doc = fill(run, site, ADA)
        unlock(run)
        holds(run, site, doc, 'the password is filled in', (ADA, WORD['first']))
    else:
        add_by_hand(run, site.base(), ADA, WORD['first'])
    p.wait(lambda: row in saved_rows(p), 30, 'saved row')
    p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': True})
    sign_in_by_hand(run, site, CY, WORD['private'])
    p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': False}, must=False)
    time.sleep(3)
    has_word(run, site, row, 'first', 'the saved password is copied and pasted')
    open_entry(p, row)
    p.tap('Show password')
    unlock(run)
    run.check(is_shown(p), 'the password shows')
    traces(run, 'while a password shows', USED)
    awake(p)
    open_entry(p, row)
    p.tap('Edit')
    unlock(run)
    p.see('Edit password', 20)
    type_secret(p, re.compile('^Password$'), WORD['edited'])
    p.sh('input keyevent KEYCODE_HOME')
    time.sleep(3)
    p.launch()
    said = p.offered(re.compile('^Cleared when you left Maglev'), 20)
    run.check(said, 'a password typed on the Edit page is gone after Maglev was left, and a line says so')
    picture(run, 'z-edit-left', 'Edit password after Maglev was left halfway')
    p.sh('am force-stop ' + PKG)
    traces(run, 'after Maglev was closed', USED)


def no_screenshots(run, site):
    p, row = run.phone, row_of(site, ADA)
    open_entry(p, row)
    time.sleep(1)
    dots = colours(raw_screen(p))
    run.check(dots > 2, 'with dots a screenshot has a picture, so the look at it works', '%d colours' % dots)
    p.tap('Show password')
    unlock(run)
    run.check(is_shown(p), 'the password shows')
    guarded(run, 'the page of a password', 'z-shown')
    seen_from_outside(run, 'z-shown-outside', 'the same moment as the person sees it, taken outside the phone')
    p.tap('Hide password')
    p.wait(lambda: not kept_secret(p), 15, 'end of the protection')
    run.check(True, 'with the dots back a screenshot is allowed again')
    passwords_page(p, 'passwords-add')
    type_secret(p, re.compile('^Password$'), WORD['edited'])
    hide_keyboard(p)
    p.tap('Show password')
    time.sleep(1)
    guarded(run, 'Add password with the eye open', 'z-add')
    p.tap('Hide password')
    p.tap('Cancel')


def not_in_recent_apps(run, site):
    p, row = run.phone, row_of(site, ADA)
    # The first look can carry a hint of Android's own, which would count as a difference to the next one.
    for name, text in (('first', 'the first look at the recent apps'), ('dots', 'the recent apps with the page of a password, never shown')):
        open_entry(p, row)
        time.sleep(3)
        buttons_at, hidden = [p.see(label).box for label in ('Go back', 'Edit')], p.see('Password, hidden').box
        before = recent_apps(run, 'z-recent-' + name, text)
        p.launch()
    for name, home in (('straight to the recent apps', False), ('home first', True)):
        open_entry(p, row)
        p.tap('Show password')
        unlock(run)
        if not is_shown(p):
            raise Failed('the password does not show')
        if home:
            p.sh('input keyevent KEYCODE_HOME')
            time.sleep(3)
        after = recent_apps(run, 'z-recent-' + ('home' if home else 'straight'), 'the recent apps right after a password was on screen, %s: blank or dots' % name)
        # Straight from the app, Android 14 and newer keep it running as its card there, and the person sees the page itself
        # while a picture of it may be black. So Maglev is asked what is on it. Elsewhere it stands still behind a blank card.
        live = p.api >= 34 and not home
        buttons = ((p.state() or {}).get('ui') or {}).get('buttons') if live else None
        if live and buttons is None:
            run.note('what Maglev had on its page behind the recent apps could not be read, %s: only the picture was checked' % name)
        elif live:
            run.check('Hide password' not in buttons, 'behind the recent apps the page has its dots back, ' + name, buttons[:12])
        if raw_size(after)[2] in (12, 16):
            # On the live card the keys of the PIN leave the ring of the keyboard's focus round the back arrow, and the lower
            # edge of Edit can be drawn a line or two higher. Only the places of these two buttons are left out, with 6 dp for
            # the ring, and never one that reaches the height of the password.
            more = 6 * dp_of(p)
            clear = [b for b in buttons_at if b[3] + more < hidden[1] or b[1] - more > hidden[3]] if live else []
            # A password can only be on the card. Without a card that is found the whole picture is compared.
            card = recent_card(before)
            skip = [on_recent_card(before, card, b, more) for b in clear] if card else []
            count, one = stains(before, after, skip, card)
            if home and count >= 60 and one <= 0.95:
                # A slow emulator can still be without the card. The first look stays among the pictures for a person.
                run.note('the first look at the recent apps, home first, differs in %d points: see the picture z-recent-home' % count)
                time.sleep(8)
                picture(run, 'z-recent-home-later', 'the same recent apps a little later', settle=0)
                count, one = stains(before, raw_screen(p), skip, card)
            run.check(count < 60 or one > 0.95, 'the recent apps show no password, ' + name, '%d points differ from the picture with dots, %d percent of them in one colour' % (count, one * 100))
        else:
            seen_from_outside(run, 'z-recent-outside-' + ('home' if home else 'straight'), 'the recent apps as the person sees them, taken outside the phone')
            run.check(False, 'the recent apps show no password, ' + name, 'Android gives no picture of them: a protected window is still among them')
        p.launch()
        run.check(p.offered('Password, hidden', 20), 'back in Maglev the password is hidden again, ' + name)


def after_the_unlock(run, site, works):
    p = run.phone
    if not works:
        raise Skipped('only a fill in a page keeps an unlock')
    p.sh('am force-stop ' + PKG)
    p.ready()
    doc = fill(run, site, ADA)
    unlock(run)
    t0 = time.monotonic()
    holds(run, site, doc, 'the unlock fills in', (ADA, WORD['first']))
    open_entry(p, row_of(site, ADA))
    p.tap('Show password')
    run.check(prompt_opens(p, 20), 'the five minutes are for filling only: showing asks at once')
    cancel_unlock(run)
    time.sleep(max(0, 315 - (time.monotonic() - t0)))
    doc = fill(run, site, ADA)
    run.check(prompt_opens(p, 20), 'after the five minutes a fill asks')
    cancel_unlock(run)
    time.sleep(3)
    holds(run, site, doc, 'and gives the page nothing without an answer', ('', ''))


def enter_android(p):
    """The phone's own lock after a restart. Until it is opened no app can read its files."""
    def inside():
        return 'RUNNING_UNLOCKED' in p.sh('dumpsys user | grep State')
    for n in range(8):
        # An older image, whose whole disk is encrypted, has its files open before anybody has typed the PIN.
        if inside() and not re.search(r'\bshowing=true', p.sh('dumpsys window policy')):
            break
        p.sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard')
        # A phone that has only just started can lose a digit, and then the next PIN is typed behind what is left of this
        # one. After five wrong ones Android waits for half a minute.
        time.sleep(3 + 2 * n if n != 5 else 35)
        p.sh('input keyevent' + ' KEYCODE_DEL' * 8)
        for digit in PIN:
            p.sh('input keyevent KEYCODE_' + digit)
            time.sleep(0.3)
        p.sh('input keyevent KEYCODE_ENTER')
        time.sleep(5 + 2 * n)
    p.wait(inside, 60, 'unlocked phone after its restart')
    time.sleep(5)


def after_a_restart(run, site):
    p, row = run.phone, row_of(site, ADA)
    p.sh('am force-stop ' + PKG)
    open_entry(p, row)
    run.check(p.find('Password, hidden'), 'after a restart of Maglev the password is hidden')
    p.reboot(lambda: None)
    enter_android(p)
    p.ready()
    trust(run, site)
    run.check(row in saved_rows(p), 'after a restart of Android the password is still saved')
    if works_in_pages(run):
        doc = fill(run, site, ADA)
        run.check(prompt_opens(p, 20), "a fill asks again: the phone's own unlock does not count")
        cancel_unlock(run)
        holds(run, site, doc, 'and nothing is filled in without an answer', ('', ''))
    has_word(run, site, row, 'first', 'it still opens with the screen lock')
    p.sh('am force-stop ' + PKG)
    traces(run, 'after a restart of Android', USED)


def clear_browsing_data(p, passwords):
    awake(p)
    p.action('open', {'route': '/settings/browser-privacy'}, must=False)
    row = re.compile('^Clear browsing data')
    p.scroll_to(row, PKG)
    p.tap(row)
    p.see('Cookies and site data')
    if passwords:
        p.tap(re.compile(r'^Passwords\. '))
        time.sleep(1)


def after_a_clear(run, site, works):
    p, row = run.phone, row_of(site, ADA)
    if row not in saved_rows(p):
        # An empty list would pass every check for a deleted password.
        raise Failed('no password is saved, so a clear can show nothing')
    clear_browsing_data(p, False)
    picture(run, 'z-clear', 'Clear browsing data: Passwords is not ticked at first')
    p.tap('Clear')
    time.sleep(5)
    run.check(row in saved_rows(p), 'clearing browsing data without a tick at Passwords keeps them')
    clear_browsing_data(p, True)
    picture(run, 'z-clear-passwords', 'Clear browsing data with Passwords ticked')
    p.tap('Clear')
    cancel_unlock(run)
    run.check(row in saved_rows(p), 'without the unlock nothing is deleted')
    clear_browsing_data(p, True)
    p.tap('Clear')
    unlock(run, 'delete all your passwords')
    run.check(p.wait(lambda: saved_rows(p) == [], 40, 'empty list'), 'with the unlock every password is gone')
    p.sh('am force-stop ' + PKG)
    run.check(saved_rows(p) == [], 'and they do not come back with a restart')
    picture(run, 'z-cleared', 'Saved passwords after the clear and a restart')
    if works:
        doc = look_at(run, site, '/one')
        tap_in_page(run, site, doc, 'word')
        offers(run, 'the page is offered no name any more', [])
    p.sh('am force-stop ' + PKG)
    traces(run, 'after the clear', USED)


# ---- the pictures of a post on the share card

# A post can't come from this server: the card reads only the sites it knows, over https, and never an address of the
# local network. So this is one public post of ESA Science with four pictures: a square, two wide ones and a tall one.
POST = 'https://bsky.app/profile/science.esa.int/post/3n4n7naajck2i'
POST_SITE = 'https://public.api.bsky.app/xrpc/'
PREVIEWS_FROM = 'cdn.bsky.app'
POST_ERROR = re.compile("^(Couldn't read this post|The site took too long|You're offline|This site is taking too long|This site is blocking Maglev|This video isn't available)$")


class SiteSilent(Failed):
    """The public site gave no post. It says nothing about Maglev, and it is no pass."""


def ask_site(address):
    try:
        with urllib.request.urlopen(urllib.request.Request(address, headers={'User-Agent': 'lane-check'}), timeout=30) as answer:
            return answer.read()
    except OSError as e:  # HTTPError and URLError too
        raise SiteSilent('the site did not answer: %s for %s' % (e, address.partition('?')[0]))


def hash_in(cid):
    """The SHA-256 a Bluesky file's name (its CID) holds: base32 after the first letter, four bytes of kind, the hash."""
    letters = cid[1:].upper()
    raw = base64.b32decode(letters + '=' * (-len(letters) % 8))
    if cid[:1] != 'b' or raw[:4] != b'\x01\x55\x12\x20' or len(raw) != 36:
        raise SiteSilent('the post has a file name of a new kind: ' + cid)
    return raw[4:].hex()


def files_of_the_post():
    """For each picture the hashes its file may have: the upload, or the site's own full-size copy when the upload can't be reached."""
    who, _, key = POST.partition('/profile/')[2].partition('/post/')
    did = json.loads(ask_site(POST_SITE + 'com.atproto.identity.resolveHandle?handle=' + who))['did']
    at = urllib.parse.quote('at://%s/app.bsky.feed.post/%s' % (did, key), safe='')
    posts = json.loads(ask_site(POST_SITE + 'app.bsky.feed.getPosts?uris=' + at))['posts']
    if not posts:
        raise SiteSilent('the site did not answer with the post: it may be gone')
    uploads, shown = posts[0]['record']['embed']['images'], posts[0]['embed']['images']
    if len(uploads) != 4:
        raise SiteSilent('the post has %d pictures now, not 4' % len(uploads))
    return [{hash_in(u['image']['ref']['$link']), hashlib.sha256(ask_site(s['fullsize'])).hexdigest()} for u, s in zip(uploads, shown)]


def exactly(text):
    """As a pattern, so a control of the card that is missing is a failure and not a button pressed inside the app."""
    return re.compile('^' + re.escape(text) + '$')


def picked_line(p, count):
    return p.see(exactly('%d of 4 picked' % count), 20)


def post_card(run, sign='4 of 4 picked'):
    """The share card with the four pictures of the post, all picked. sign: what tells on this screen that they are there."""
    p = run.phone
    p.sh('am force-stop ' + PKG)
    hand_over(p, CARD, '-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT', POST)

    def answer():
        nodes = p.nodes() or []
        error = p.find(POST_ERROR, nodes)
        if error:
            raise SiteSilent('the site did not answer the card: ' + (error.text or error.desc))
        return p.find(exactly(sign), nodes)
    try:
        return p.wait(answer, 100, 'pictures of the post')
    except SiteSilent:
        p.shot('the site did not answer')
        raise


def post_picture(p, n, seconds=20):
    """The n-th picture on the card, whether it is picked or not."""
    return p.see(re.compile(r'^Photo %d of 4, (not )?picked$' % n), seconds)


def many_colours(p, box, data=None):
    """How many colours a grid of points in the middle of this box has. An empty tile has one."""
    data = data or p.raw_screen()
    x0, y0, x1, y1 = box
    return len({p.pixel(x0 + (x1 - x0) * i // 12, y0 + (y1 - y0) * k // 12, data) for i in range(3, 10) for k in range(3, 10)})


def wait_for_picture(run, n):
    p = run.phone
    got = 0

    def there():
        nonlocal got
        got = many_colours(p, post_picture(p, n).box)
        return got >= 8
    try:
        p.wait(there, 40, 'picture %d drawn' % n)
    except Failed:
        pass
    run.check(got >= 8, 'picture %d is drawn' % n, '%d colours' % got)


def screen_of(p):
    """Width and height of the screen as it stands now, and one dp in pixels."""
    width, height, _ = raw_size(p.raw_screen())
    return width, height, dp_of(p)


def in_the_middle(p, n):
    width, _, dp = screen_of(p)
    box = post_picture(p, n).box
    # The first and the last picture line up with the card's margin, 20 dp off the middle.
    return abs((box[0] + box[2]) // 2 - width // 2) <= 24 * dp


def download_in_reach(run, what):
    p = run.phone
    _, height, dp = screen_of(p)
    node = p.see(exactly('Download'))
    run.check(node.box[3] <= height and node.box[3] - node.box[1] >= 47 * dp, '%s: Download is whole and on the screen' % what, (node.box, height))


def two_of_four(run, files):
    """Carousel, album, whole screen, the phone turned, then a download of two."""
    p = run.phone
    post_card(run)
    width, _, dp = screen_of(p)
    wait_for_picture(run, 1)
    first, second = post_picture(p, 1).box, post_picture(p, 2).box
    run.check(first[2] - first[0] > width * 0.7 and 0 < second[2] - second[0] < (first[2] - first[0]) / 2, 'carousel: one picture, the next one peeks in', (first, second))
    data = p.raw_screen()
    # The first picture is a square and its page is not: uncropped, it leaves the page's own colour above it or beside it.
    tall, side = first[3] - first[1], first[2] - first[0]
    if abs(tall - side) < 12 * dp:
        run.note('the page is a square on this screen, so nothing is left free around a square picture')
    else:
        edge = {p.pixel(first[0] + side * i // 10, first[1] + int(4 * dp), data) if tall > side else p.pixel(first[0] + int(4 * dp), first[1] + tall * i // 10, data) for i in range(2, 7)}
        run.check(len(edge) == 1, 'carousel: the picture is whole, with space left around it', edge)
    picture(run, 'c2-1-carousel', 'the share card opens four pictures on the carousel, all picked')
    middle = (first[1] + first[3]) // 2
    # Android sends the next step of this finger only once the app has drawn the last one, and lets go wherever the finger is
    # then. On a slow emulator the last step can be 80 ms old: the finger has then stopped, and only how far it came counts.
    # So it is slow enough and goes far enough to be past half a picture even with a few steps missing at the end.
    p.sh('input swipe %d %d %d %d 800' % (width * 8 // 10, middle, width // 10, middle))
    time.sleep(1.5)
    run.check(in_the_middle(p, 2), 'a swipe ends on the second picture', post_picture(p, 2).box)
    p.tap(exactly('Photo 2 of 4'))
    picked_line(p, 3)
    run.check(p.find(exactly('Photo 2 of 4, not picked')), 'the second picture says it is not picked')
    picture(run, 'c2-2-one-unticked', 'the second picture is left out: faint, its tick empty, 3 of 4 picked')

    p.tap(exactly('Show as an album'))
    p.see(exactly('Show one at a time'))
    squares = [post_picture(p, n).box for n in (1, 2, 3, 4)]
    run.check(len({b[1] for b in squares[:3]}) == 1 and squares[3][1] > squares[0][1], 'album: three in a row', squares)
    run.check(all(abs((b[2] - b[0]) - (b[3] - b[1])) <= 2 for b in squares[:3]), 'album: they are squares', squares[:3])
    run.check(p.find(exactly('Photo 2 of 4, not picked')), 'album: the second picture is still left out')
    wait_for_picture(run, 4)
    picture(run, 'c2-3-album', 'the same post as an album')

    p.tap(exactly('Photo 4 of 4, picked'))
    p.see(exactly("Don't save this one"))
    run.check(p.find(exactly('Photo 4 of 4')) and not p.find(exactly('Download')), 'the picture has the whole screen')
    picture(run, 'c2-4-whole-screen', 'the fourth picture on the whole screen', settle=4)
    p.tap(exactly("Don't save this one"))
    p.see(exactly('Pick this one'))
    p.sh('input keyevent 4')
    picked_line(p, 2)
    run.check(p.find(exactly('Show one at a time')), 'Back closes the picture and leaves the card on the album')
    p.tap(exactly('Show one at a time'))
    p.see(exactly('Show as an album'))
    time.sleep(1.5)
    run.check(in_the_middle(p, 4), 'the carousel is at the picture the album was at', post_picture(p, 4).box)

    p.sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1')
    try:
        time.sleep(3)
        wide, high, _ = screen_of(p)
        if wide > high:
            picture(run, 'c2-5-turned', 'the phone turned on its side')
            download_in_reach(run, 'turned')
        else:
            run.note('the card did not turn with the phone')
    finally:
        p.sh('settings put system user_rotation 0')
        time.sleep(3)
    picked_line(p, 2)
    run.check(in_the_middle(p, 4), 'turned back: still at the fourth picture', post_picture(p, 4).box)

    before = set(p.saved('*'))

    def new():
        """The files that came since, each with its hash. Android 7 has no command for that, so they are fetched."""
        got = {}
        for path in set(p.saved('*')) - before:
            here = os.path.join(p.out, 'pulled.bin')
            p.adb('pull', path, here, timeout=180)
            if os.path.exists(here):
                got[path] = hashlib.sha256(read_file(here)).hexdigest()
                os.remove(here)
        return got

    def both(got):
        return all(hashes & set(got.values()) for hashes in (files[0], files[2]))
    p.tap(exactly('Download'))
    try:
        p.wait(lambda: both(new()), 180, 'the two files', every=5)
    except Failed:
        run.no_files('two of four', before)
    time.sleep(15)  # a third one would come after them
    got = new()
    run.check(len(got) == 2, 'exactly two files were saved', got)
    run.check(both(got), 'they are the first and the third picture, byte for byte', got)
    run.check(not any(sha in files[1] | files[3] for sha in got.values()), 'neither picture that was left out was saved', got)


def pictures_in_the_light(run):
    p = run.phone
    p.ready()
    p.action('set_setting', {'key': 'appearance.mode', 'value': 'light'})
    time.sleep(2)
    line = post_card(run)
    colour = p.pixel(line.box[2] - 2, line.box[1] - 2)
    run.check(sum(colour) / 3 > 180, 'the card takes the colours of the light theme', colour)
    wait_for_picture(run, 1)
    picture(run, 'c2-6-light', 'the carousel in the light theme')
    p.sh('input keyevent 4')
    time.sleep(2)
    run.check(not p.find(exactly('4 of 4 picked')), 'Back closes the card when no picture is open')
    p.ready()
    p.action('set_setting', {'key': 'appearance.mode', 'value': 'oled'})


def pictures_on_a_small_screen(run):
    """320 by 480 dp, then the same with text at 200 percent."""
    p = run.phone
    width = int(re.search(r'(\d+)x\d+', p.sh('wm size'))[1])
    p.sh('wm size %dx%d' % (width, width * 3 // 2))
    p.sh('wm density %d' % (width // 2))
    try:
        for what, scale, name in (('small screen', '1.0', 'c2-7-small'), ('200 percent text', '2.0', 'c2-8-large-text')):
            p.sh('settings put system font_scale ' + scale)
            time.sleep(2)
            # With large text the line that counts them is below the edge, and the dump has only what is on the screen.
            post_card(run, '4 of 4 picked' if scale == '1.0' else 'Photo 1 of 4, picked')
            download_in_reach(run, what)
            box = post_picture(p, 1).box
            _, _, dp = screen_of(p)
            run.check(box[3] - box[1] >= 48 * dp, what + ': the picture is still to be seen', box)
            picture(run, name, '320 by 480 dp, text at %s' % scale, settle=5)
            for _ in range(5):  # below the picture, where the card scrolls
                if p.find(exactly('Show as an album')):
                    break
                p.sh('input swipe %d %d %d %d 400' % (width // 2, width * 3 // 4, width // 2, width // 3))
                time.sleep(1)
            run.check(p.offered(exactly('4 of 4 picked'), 10), what + ': the line that counts the pictures can be reached')
            p.tap(exactly('Show as an album'))
            p.see(exactly('Show one at a time'))
            download_in_reach(run, what + ', album')
            picture(run, name + '-album', '320 by 480 dp, text at %s, the album' % scale, settle=3)
    finally:
        p.sh('settings put system font_scale 1.0')
        p.sh('wm density reset')
        p.sh('wm size reset')
        p.sh('am force-stop ' + PKG)


def site_in_hello(hello):
    """The site a TLS client names in its first message, or None as long as that message is not whole."""
    named, context, came = [], ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER), ssl.MemoryBIO()
    context.sni_callback = lambda end, name, _: named.append(name)
    came.write(hello)
    try:
        context.wrap_bio(came, ssl.MemoryBIO(), server_side=True).do_handshake()
    except ssl.SSLError:  # always: there is no certificate, and the name comes first
        pass
    return named[0] if named else None


@contextlib.contextmanager
def https_through(p, port):
    """Every https connection of the phone comes to this port of this machine. A proxy in Android's settings would not do:
    when it refuses a site, Android asks that site itself, and yt-dlp never looks at the setting. Over IPv6 nothing gets
    out meanwhile, so apps take IPv4."""
    rules = [('iptables', 'nat', 'OUTPUT -p tcp --dport 443 -j DNAT --to-destination 10.0.2.2:%d' % port),
             ('ip6tables', 'filter', 'OUTPUT -p tcp --dport 443 -j REJECT')]
    on = []
    try:
        for tool, table, rule in rules:
            said = p.sh('su 0 %s -w -t %s -I %s && echo turned' % (tool, table, rule))
            if said.strip().split('\n')[-1] != 'turned':
                raise Failed('%s did not take the rule for https: %s' % (tool, said.strip()[-300:]))
            on.append((tool, table, rule))
        yield
    finally:
        for tool, table, rule in on:
            p.sh('su 0 %s -w -t %s -D %s' % (tool, table, rule))


class NoPreviews:
    """Stands between the phone and every https site, and lets everything through but the previews of the post."""

    def __init__(self):
        self.refused = 0
        self.listener = socket.create_server(('127.0.0.1', 0))
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        while True:
            try:
                phone, _ = self.listener.accept()
            except OSError:
                return
            threading.Thread(target=self.one, args=(phone,), daemon=True).start()

    def one(self, phone):
        site = None
        try:
            phone.settimeout(60)
            hello, to = b'', None
            while not to and len(hello) < 16 * KB:
                part = phone.recv(4 * KB)
                if not part:
                    return
                hello += part
                to = site_in_hello(hello)
            if not to or to.endswith(PREVIEWS_FROM):
                self.refused += bool(to)
                return
            site = socket.create_connection((to, 443), 30)
            site.sendall(hello)
            back = threading.Thread(target=self.copy, args=(site, phone), daemon=True)
            back.start()
            self.copy(phone, site)
            back.join(60)
        except OSError:
            pass
        finally:
            for end in (phone, site):
                if end:
                    end.close()

    @staticmethod
    def copy(source, target):
        try:
            for part in iter(lambda: source.recv(64 * KB), b''):
                target.sendall(part)
            target.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def pictures_without_a_preview(run):
    p, between = run.phone, NoPreviews()
    try:
        with https_through(p, between.port):
            post_card(run)
            said = p.offered(exactly('No preview'), 30)
            run.check(between.refused, 'the previews were asked for and refused', between.refused)
            run.check(said, 'a picture without a preview says so')
            picture(run, 'c2-9-no-preview', 'the site gives no preview: the picture can still be picked')
            p.tap(exactly('Photo 1 of 4'))
            run.check(picked_line(p, 3), 'it can still be left out')
    finally:
        between.listener.close()


def post_pictures(run):
    """Pictures of a post on the share card: carousel, album, whole screen, and only the picked ones are saved"""
    p = run.phone
    try:
        files = files_of_the_post()
        p.ready()
        post_card(run)
    except SiteSilent as e:
        # Not Skipped: that would count as fine on this Android, and nothing was looked at.
        run.check(False, 'the site did not answer, so nothing about the pictures was tested', e)
        return
    for name, work, more in (('two of four', two_of_four, (files,)), ('light theme', pictures_in_the_light, ()),
                             ('small screen', pictures_on_a_small_screen, ()), ('no preview', pictures_without_a_preview, ())):
        run.part('post pictures, ' + name, work, *more)


BOOST_RUNS = ('waiting', 'boosting', 'unavailable', 'mobileFailing')
BOOST_ASKS = 'boost asks Android for mobile data'


def warmth(p, tenths, status):
    """The temperature of the battery in tenths of a degree, and Android's own thermal status, which came with Android 10."""
    if p.api >= 29:
        p.sh('cmd thermalservice override-status %d' % status)
        if not re.search(r'Thermal Status: %d\b' % status, p.sh('dumpsys thermalservice')):
            raise Failed('Android did not take the thermal status %d' % status)
        # Maglev hears of the status first, so a battery that cools under CRITICAL leaves no moment for Boost mode to run in.
        time.sleep(2)
    p.sh('dumpsys battery set temp %d' % tenths)
    if not re.search(r'temperature: %d\b' % tenths, p.sh('dumpsys battery')):
        raise Skipped('this Android has no way to set the temperature of the battery')
    p.step('battery at %.1f degrees, thermal status %d' % (tenths / 10, status))


def boost_now(p):
    return (p.state() or {}).get('boost') or {}


def boost_line(p):
    """What the notification of the running downloads says about Boost mode."""
    m = re.search(r'android\.subText=\w*String \((Boost mode.*)\)\s*$', p.sh('dumpsys notification --noredact'), re.M)
    return m[1] if m else None


def paused_for_heat(run, what, degrees):
    """Boost mode is paused for heat, and says so with the battery's degrees, or with no number when they are not the reason."""
    p, last = run.phone, None

    def look():
        nonlocal last
        last = boost_now(p)
        return last.get('state') == 'hot' and last.get('downloading') and last.get('hotTempC') == degrees
    try:
        p.wait(look, 40, 'pause for heat')
    except Failed:
        pass
    run.check(last.get('state') == 'hot', what + ': Boost mode is paused', last)
    run.check(last.get('hotTempC') == degrees, what + ': the app has %s' % ('%d degrees to show' % degrees if degrees else 'no number to show'), last)
    want = 'Boost mode paused \xb7 phone is hot' + (' (%d\xb0C)' % degrees if degrees else '')
    try:
        p.wait(lambda: boost_line(p) == want, 20, 'line in the notification')
    except Failed:
        pass
    said = boost_line(p)
    run.check(said == want, what + ': the notification says so', said)


def runs_on(run, f, what):
    """The download goes on, by the server's count and by Maglev's own. Its connections can be older than this check, and
    sent_since counts a connection from the moment it was opened: so all that was sent is read twice."""
    p = run.phone

    def counts():
        return f.sent_since(0), (p.row(name=f.name) or {}).get('progressBytes') or 0
    before = counts()
    try:
        p.wait(lambda: all(b - a >= 256 * KB for a, b in zip(before, counts())), 30, 'download that goes on')
    except Failed:
        pass
    now = counts()
    run.check(all(b - a >= 256 * KB for a, b in zip(before, now)), what + ': the download itself goes on over Wi-Fi', '%d bytes sent and %d counted by the app meanwhile' % tuple(b - a for a, b in zip(before, now)))


def boost_and_heat(run):
    """Boost mode on a warm and on a hot phone: pauses above 42 degrees, runs again at 40, and SEVERE alone never pauses it"""
    p = run.phone
    if not p.build_says('Your phone is hot'):
        raise Skipped('this build still pauses Boost mode on a warm phone')
    if 'inet ' not in p.sh('ip -4 addr show wlan0'):
        raise Skipped('this emulator has no Wi-Fi, and Boost mode only runs beside one')
    try:
        # Hot from the start: a server on the local network can't be reached over mobile data, so once Boost mode has run,
        # Maglev may keep this download on Wi-Fi for good, and then there is nothing left to say about it.
        warmth(p, 430, 0)
        clean_start(p)
        p.action('set_setting', {'key': 'network.boost.enabled', 'value': True})
        log_from = os.path.getsize(p.logcat_path)
        f = run.server.add('lane-heat.zip', 200 * MB, rate=300 * KB, kind='application/zip')
        add_by_action(run, f)
        run.sent(f, 200 * KB, 90)
        paused_for_heat(run, 'battery at 43', 43)
        at_transfers(p)
        picture(run, 'aa-hot', 'Transfers with Boost mode paused on a hot phone', settle=6)
        runs_on(run, f, 'battery at 43')

        p.kill()
        p.launch()
        paused_for_heat(run, 'after a restart at 43', 43)
        runs_on(run, f, 'after a restart at 43')
        run.check(not p.log_since(log_from, BOOST_ASKS), 'at 43 Boost mode never asked for mobile data, also not at the start')

        warmth(p, 410, 0)
        paused_for_heat(run, 'cooled to 41', 41)
        if p.api >= 29:
            warmth(p, 300, 4)
            paused_for_heat(run, 'battery at 30 and thermal status CRITICAL', None)
            # Hot again before Android calms down, so that the next step cools from a pause and not from 30 degrees.
            warmth(p, 430, 4)
            warmth(p, 410, 3)
            paused_for_heat(run, 'cooled to 41 with thermal status SEVERE', 41)
        run.check(not p.log_since(log_from, BOOST_ASKS), 'Boost mode asked for no mobile data in any of these pauses')

        log_from = os.path.getsize(p.logcat_path)
        warmth(p, 400, 3)
        seen = []

        def runs():
            seen.append(boost_now(p).get('state'))
            return seen[-1] in BOOST_RUNS or p.log_since(log_from, BOOST_ASKS)
        try:
            p.wait(runs, 40, 'Boost mode that runs')
        except Failed:
            pass
        beside = ' with thermal status SEVERE' if p.api >= 29 else ''
        run.check(seen[-1] in BOOST_RUNS or p.log_since(log_from, BOOST_ASKS), 'at 40' + beside + ' Boost mode runs again', seen[-5:])
        for tenths in (410, 420):
            warmth(p, tenths, 3)
            time.sleep(4)
            states = [boost_now(p).get('state') for _ in range(3)]
            run.check(None not in states and 'hot' not in states, 'at %d%s it is not paused for heat' % (tenths // 10, beside), states)
        warmth(p, 430, 3)
        try:
            p.wait(lambda: boost_now(p).get('state') == 'hot', 40, 'pause for heat')
        except Failed:
            pass
        run.check(boost_now(p).get('state') == 'hot', 'heat that comes while Boost mode runs pauses it', boost_now(p))
    finally:
        # Every later scenario runs on this emulator too.
        p.sh('dumpsys battery reset')
        if p.api >= 29:
            p.sh('cmd thermalservice reset')
        p.action('set_setting', {'key': 'network.boost.enabled', 'value': False})
        p.step('battery and thermal status are the emulator\'s own again')


# ---- ad blocking on made-up pages, and the filter lists, since 1.8

FIXTURE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'anti-adblock-fixture.js')
AD_SITE, AD_HOST, AD_FRIEND, AD_PORT = 'shop.test', 'ads.test', 'friend.test', 18893
FILTERS = '/data/data/' + PKG + '/files/browser/filters'
# What this lane adds to a copy of the fixture: each page also tells the server what it found, so no page has to be read
# from the screen, every request is printed, and one page of the other site is a single link to a page with ads.
FIXTURE_CHANGES = (
    ("document.getElementById('word').textContent = word;",
     "document.getElementById('word').textContent = word;\n  new Image().src = '/said?' + encodeURIComponent(JSON.stringify([location.pathname, word, got]));"),
    ("const note = (req) => {", "const note = (req) => {\n  console.log('LANE ' + JSON.stringify([hostOf(req), req.method, req.url]));"),
    ("  if (path === '/tag') return", "  if (path === '/start') return [HTML, LANE_START];\n  if (path === '/tag') return"),
    ("const hostOf = (req)", "const LANE_START = %s;\nconst hostOf = (req)"),
)
# Pages whose result needs a script of Maglev that runs apart from the page's, and those that need only its start script.
APART_PAGES, START_PAGES = ('/frames', '/many', '/strict'), ('/storage', '/sockets', '/requests')
# A blank frame has no page start of its own, so its sockets are not judged there, as in Maglev 1.7.
BLANK_SOCKETS = {'GET /from-blank', 'GET /from-written', 'GET /from-query'}
ASKS_ADS = ('/frames', '/sockets', '/requests')  # with blocking off these reach the ad server
# From this WebView on a missing start script is Maglev's fault. The first one that has it is older.
START_SCRIPT = 100
VISIT_OFF = 'Blocking is off for this visit'


def lane_fixture(text):
    """The fixture with FIXTURE_CHANGES. A place that is gone fails here, not later as a page that never answers."""
    for old, new in FIXTURE_CHANGES:
        if text.count(old) != 1:
            raise Failed('the fixture changed: %d times %r' % (text.count(old), old))
        if '%s' in new:
            new = new.replace('%s', json.dumps(one_link('Lane start', 'http://%s:%d/requests' % (AD_SITE, AD_PORT), 'Go on').decode()))
        text = text.replace(old, new)
    return text


class AdSite:
    """The pages of anti-adblock-fixture.js, in a node process of their own."""

    def __init__(self, out):
        self.asks, self.said = [], []  # (time, host, method, address) and (time, page, word, what it found)
        self.bridge = self.apart = False
        with open(FIXTURE, encoding='utf-8') as f:
            text = lane_fixture(f.read())
        path = os.path.join(out, 'ad-pages.js')
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        self.rules = subprocess.run(['node', path, '--rules'], stdout=subprocess.PIPE, check=True, timeout=30).stdout.decode()
        self.node = subprocess.Popen(['node', path, str(AD_PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        first = self.node.stdout.readline()
        if not first.startswith('Open '):
            self.node.kill()
            raise Failed('the pages did not start: ' + first.strip())
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.node.stdout:
            if not line.startswith('LANE '):
                continue
            host, method, address = json.loads(line[5:])
            self.asks.append((time.time(), host, method, address))
            if host == AD_SITE and address.startswith('/said?'):
                self.said.append((time.time(), *json.loads(urllib.parse.unquote(address[6:]))))

    def ads(self, since):
        """What got through to the ad server."""
        return ['%s %s' % a[2:] for a in list(self.asks) if a[0] >= since and a[1] == AD_HOST]

    def results(self, since, path):
        return [s for s in list(self.said) if s[0] >= since and s[1] == path]

    def close(self):
        self.node.kill()
        self.node.wait(10)


def filter_state(p):
    """The lists switched on and those in the engine, from Maglev's own files. None before the first engine is stored."""
    saved = p.sh('su 0 cat /data/data/%s/shared_prefs/maglev_filters.xml 2>/dev/null' % PKG)
    try:
        on = next(s.text for s in ET.fromstring(saved).findall('string') if s.get('name') == 'enabled')
        on = set(json.loads(on))
    except (ET.ParseError, StopIteration, ValueError):
        on = None  # nothing saved yet: Maglev uses its defaults
    gen = p.sh('su 0 cat %s/current 2>/dev/null' % FILTERS).strip()
    stored_as = read_json(p.sh('su 0 cat %s/%s/manifest.json 2>/dev/null' % (FILTERS, gen))) if re.fullmatch(r'gen-\d+', gen) else None
    if not stored_as:
        return None
    return {'on': on, 'engine': set(stored_as['engine']), 'gen': gen, 'texts': set(stored_as['lists'])}


def engine_with(p, wanted, seconds, without=()):
    """Waits until the stored engine holds these lists and none of the others."""
    def look():
        s = filter_state(p)
        return s if s and set(wanted) <= s['engine'] and not set(without) & s['engine'] else None
    return p.wait(look, seconds, 'engine with %s and without %s' % (sorted(wanted), sorted(without)), every=2)


def own_lists(ids):
    """Without the lists of uBlock Origin's catalog: Maglev can switch the one for the phone's region on by itself."""
    return {i for i in ids or () if not i.startswith('ubo:')}


def visit(run, url):
    """Opens the address in a new tab. Gives the moment before."""
    p = run.phone
    p.ids += 1
    since = time.time()
    p.action('open', {'route': '/browse', 'params': {'url': url, 'open': 'ad%d' % p.ids}}, must=False)
    return since


def quiet_start(run):
    """A new start whose open tab holds a page of no interest, so nothing but the pages of the next part reports."""
    visit(run, ad_page('/frame', AD_FRIEND))
    time.sleep(3)
    clean_start(run.phone)


def ad_page(path, host=AD_SITE):
    return 'http://%s:%d%s' % (host, AD_PORT, path)


def finds(run, site, path, since, word, when, seconds=60):
    """What a page found, held against blocking on or off, and what got to the ad server meanwhile."""
    p = run.phone
    p.wait(lambda: site.results(since, path), seconds, 'result of %s, %s' % (path, when), every=0.3)
    time.sleep(2)  # a page that loads once more at once says so again, and the last one counts
    _, _, said, got = site.results(since, path)[-1]
    run.check(said == word, '%s: %s says %s' % (when, path, word), '%s %s' % (said, json.dumps(got)))
    reached = site.ads(since)
    if word == 'BLOCKING ON':
        more = [r for r in reached if not (path == '/frames' and r in BLANK_SOCKETS)]
        run.check(not more, '%s: nothing of %s got to the ad server%s' % (when, path, ' but the sockets of its blank frames' if path == '/frames' else ''), more[:5])
    elif path in ASKS_ADS:
        run.check(reached, '%s: %s reaches the ad server' % (when, path), reached[:5])
    return got


def menu(p, item):
    p.tap('More')
    p.tap(item)


def block_here(run, on):
    """The switch in Site settings of the page in front. Gives the moment before it was tapped: the page then loads again."""
    p, label = run.phone, 'Blocking on this site'
    menu(p, 'Site settings')
    node = p.wait(lambda: switch_now(p, label), 30, 'switch ' + label)
    run.check(node.checked != on, 'Site settings: blocking is %s before the tap' % ('off' if on else 'on'))
    since = time.time()
    p.sh('input tap %d %d' % node.middle)
    p.wait(lambda: (lambda n: n and n.checked == on)(switch_now(p, label)), 20, '%s turned %s' % (label, 'on' if on else 'off'))
    picture(run, 'ab-site-' + ('on' if on else 'off'), 'Site settings with blocking turned %s for the site' % ('on' if on else 'off'))
    p.sh('input keyevent KEYCODE_BACK')
    p.wait(lambda: not switch_now(p, label), 20, 'end of Site settings')
    return since


@contextlib.contextmanager
def ad_site(run):
    """The fixture's site for this emulator: its names lead to this machine, and its rules are in Maglev's own list, which is
    never downloaded. The engine is then built from the stored texts, as after any change of a list."""
    p, site = run.phone, None
    try:
        site, first = AdSite(p.out), AdPage(run, '/lane-ab-first.html', 'Lane first page')
        p.ready()
        visit(run, first.url)
        state = p.wait(lambda: filter_state(p), 120, 'first engine', every=2)
        p.sh('am force-stop ' + PKG)
        put_file(p, SWITCHES, '_ --host-resolver-rules="MAP *.test 10.0.2.2"\n')
        p.sh('chmod 644 ' + SWITCHES)
        put_file(p, '/data/local/tmp/lane-ad-rules', site.rules)
        folder = FILTERS + '/' + state['gen']
        p.sh('su 0 sh -c ' + shlex.quote('cat /data/local/tmp/lane-ad-rules >> %s/lists/maglev-fixes.txt; rm %s/engine.bin' % (folder, folder)))
        p.ready()
        visit(run, first.url)
        after = p.wait(lambda: (lambda s: s if s and s['gen'] != state['gen'] else None)(filter_state(p)), 120, 'engine with the rules of the pages', every=2)
        kept = p.sh('su 0 grep -c -F %s %s/%s/lists/maglev-fixes.txt' % (shlex.quote('||%s^' % AD_HOST), FILTERS, after['gen'])).strip()
        if not kept.isdigit() or int(kept) < 1:
            # A build at the start that runs over its ten seconds is given up for the lists of the APK.
            raise Failed('Maglev went back to the lists of its APK, so the rules of the pages are gone: this emulator was too slow, or the build failed')
        yield site
    finally:
        p.sh('rm ' + SWITCHES + ' 2>/dev/null')
        p.sh('am force-stop ' + PKG)
        if site:
            site.close()


def what_it_can(run, site):
    """Which pages this WebView can be held to."""
    p, version = run.phone, webview_in_use(run.phone)
    major = int(version.split('.')[0]) if version else None
    since = visit(run, ad_page('/requests'))
    p.wait(lambda: site.results(since, '/requests'), 90, 'result of /requests', every=0.3)
    # An older WebView gets the script from the page's start on, too late to be held to, though it can win the race here.
    in_page = site.results(since, '/requests')[-1][3].get('friendOn') != 'no bridge'
    site.bridge = in_page and (major is None or major >= START_SCRIPT)
    run.check(site.bridge or major is not None and major < START_SCRIPT, "Maglev's start script is in the page unless WebView is too old for one", 'WebView %s' % version)
    site.apart = site.bridge and (major is None or major >= SCRIPT_APART)
    if not site.apart:
        run.left_out = True
        run.note('WebView %s: %s not tested, they need %d or newer' % (version, ', '.join(APART_PAGES + (() if site.bridge else START_PAGES[:2])), SCRIPT_APART))
    return (APART_PAGES if site.apart else ()) + (START_PAGES if site.bridge else ())


def held_to(run, site, path, since, word, when):
    """finds(), and without a start script only what the ad server saw."""
    if site.bridge:
        return finds(run, site, path, since, word, when)
    run.phone.wait(lambda: site.results(since, path), 60, 'result of %s, %s' % (path, when), every=0.3)
    time.sleep(2)
    reached = site.ads(since)
    run.check(bool(reached) == (word == 'BLOCKING OFF'), '%s: the ad server is %s' % (when, 'reached' if word == 'BLOCKING OFF' else 'not reached'), reached[:5])


def ad_blocking(run):
    """Ad blocking on made-up pages: on, off for the site, on again, a new tab, a page that crashed, private tabs"""
    if not run.phone.build_says(VISIT_OFF):
        raise Skipped('this build has no Reload without blocking')
    with ad_site(run) as site:
        pages = what_it_can(run, site)
        run.part('ads, on, off and on', on_off_on, site, pages)
        run.part('ads, a new tab', straight_onto_ads, site)
        run.part('ads, a page that crashed', crash_keeps_the_visit, site)
        run.part('ads, private tabs', private_ads, site)


def on_off_on(run, site, pages):
    pages = pages or ('/requests',)  # always the last one: its tab holds the page the switch is tapped on
    # Done again after Maglev was killed, the part would find its own last page open: two tabs of one site share its storage.
    quiet_start(run)
    for path in pages:
        held_to(run, site, path, visit(run, ad_page(path)), 'BLOCKING ON', 'blocking on')
        if path == '/frames':
            picture(run, 'ab-frames', 'the page of frames with blocking on')
    # The switch loads the page again by itself; the other pages open after it.
    for on, word, when in ((False, 'BLOCKING OFF', 'off for the site'), (True, 'BLOCKING ON', 'on again')):
        held_to(run, site, pages[-1], block_here(run, on), word, when + ', loaded again by the switch')
        for path in pages[:-1] + pages[-1:]:
            held_to(run, site, path, visit(run, ad_page(path)), word, when)


def straight_onto_ads(run, site):
    quiet_start(run)
    since = visit(run, ad_page('/requests'))
    held_to(run, site, '/requests', since, 'BLOCKING ON', 'the first page of a new process, in a new tab')
    asked = next(a[0] for a in list(site.asks) if a[0] >= since and a[1] == AD_SITE and a[3] == '/requests')
    run.note('the first page after a start was asked for after %.1f s' % (asked - since))


def without_blocking(run, site, path, when):
    since = time.time()
    menu(run.phone, 'Reload without blocking')
    held_to(run, site, path, since, 'BLOCKING OFF', when)


def page_processes(p):
    """The processes WebView runs pages in."""
    found = [line.split() for line in (p.sh('ps -A') + '\n' + p.sh('ps')).splitlines() if 'sandboxed_process' in line and 'webview' in line]
    return sorted({f[1] for f in found if len(f) > 2 and f[1].isdigit()})


def crash_keeps_the_visit(run, site):
    p = run.phone
    quiet_start(run)
    since = visit(run, ad_page('/start', AD_FRIEND))
    p.wait(lambda: any(a[0] >= since and a[3] == '/start' for a in list(site.asks)), 60, 'request for the page of the other site')
    since = time.time()
    tap_middle(p, lambda: any(a[0] >= since and a[1] == AD_SITE and a[3] == '/requests' for a in list(site.asks)), 'page after the link')
    held_to(run, site, '/requests', since, 'BLOCKING ON', 'gone on to the site in the same tab')
    without_blocking(run, site, '/requests', 'Reload without blocking')
    running = page_processes(p)
    if not running:
        raise Skipped("this image's WebView runs pages inside Maglev's own process, so none can be ended alone")
    app, killed = p.pid(), time.time()
    p.sh('su 0 kill -9 ' + ' '.join(running))
    p.see('This page stopped working', 60)
    picture(run, 'ab-crashed', 'a page whose process was ended')
    run.check(p.pid() == app, "Maglev itself goes on when a page's process ends", '%s, then %s' % (app, p.pid()))
    since = time.time()
    p.tap('Reload')
    held_to(run, site, '/requests', since, 'BLOCKING OFF', 'Reload after the crash keeps the visit')
    again = [a for a in list(site.asks) if a[0] >= killed and a[3] == '/start']
    run.check(not again, 'and opens the page that crashed, not the one the tab began with', again)
    held_to(run, site, '/requests', visit(run, ad_page('/requests')), 'BLOCKING ON', 'a new tab after that')


def private_ads(run, site):
    p = run.phone
    private = lambda on: p.action('set_setting', {'key': 'browser.privateBrowsing', 'value': on})
    quiet_start(run)
    try:
        private(True)
        log_from = os.path.getsize(p.logcat_path)
        for path in ('/requests', '/storage') if site.bridge else ('/requests',):
            held_to(run, site, path, visit(run, ad_page(path)), 'BLOCKING ON', 'a private tab')
        mine = ' %s ' % p.pid()
        with open(p.logcat_path, 'rb') as f:
            f.seek(log_from)
            told = [line for line in f.read().decode('utf-8', 'replace').splitlines() if mine in line and (AD_HOST in line or 'fixture-' in line)]
        run.check(not told, 'a private tab: the log of Maglev names nothing it blocked', told[:3])
        held_to(run, site, '/requests', visit(run, ad_page('/requests')), 'BLOCKING ON', 'a second private tab')
        without_blocking(run, site, '/requests', 'a private tab, Reload without blocking')
    finally:
        private(False)
    held_to(run, site, '/requests', visit(run, ad_page('/requests')), 'BLOCKING ON', 'a normal tab after that')


class AdPage:
    """A page of the test server with scripts at addresses ad lists block, and the times of what the phone asked for."""

    def __init__(self, run, path, title, scripts=AD_PATHS):
        self.path, self.url, self.asks = path, run.server.base + path, []
        self.title, self.scripts = title, scripts
        run.server.routes[path] = self.page
        run.server.routes[path + '/done'] = self.answer(path + '/done', 'image/gif')
        for script in scripts:
            if script.startswith('/'):
                run.server.routes[script] = self.answer(script, 'text/javascript')

    def page(self, h, query):
        self.asks.append((time.time(), self.path))
        n = len(self.asks)
        scripts = ''.join('<script src="%s?%d"></script>' % (s, n) for s in self.scripts)
        return 200, [HTML, FRESH], ('<!doctype html><meta name="viewport" content="width=device-width"><title>%s</title><p>%s</p>%s<img src="%s/done?%d">' % (self.title, self.title, scripts, self.path, n)).encode()

    def answer(self, path, kind):
        def give(h, query):
            self.asks.append((time.time(), path))
            return 200, [('Content-Type', kind), FRESH], b'window.lane=1' if 'script' in kind else b'GIF89a\x01\0\x01\0\0\0\0;'
        return give

    def when(self, path, since):
        return next((t for t, asked in list(self.asks) if t >= since and asked == path), None)

    def loaded(self, run, since, seconds=90):
        """Waits for the last picture of the page. Gives the seconds to the page's request and to that picture, and the ad
        scripts that got through."""
        run.phone.wait(lambda: self.when(self.path + '/done', since), seconds, 'whole page ' + self.path, every=0.2)
        time.sleep(3)
        return self.when(self.path, since) - since, self.when(self.path + '/done', since) - since, {s for s in AD_PATHS if self.when(s, since)}


LISTS_PAGE, LISTS_ON = '/settings/browser-blocklists', re.compile(r'^\d+ lists? on\.')
HAGEZI, HAGEZI_NAME = 'hagezi-pro', 'HaGeZi Pro: trackers and telemetry'
APK_LISTS = {'easylist', 'ubo-filters', 'easyprivacy', 'ubo-privacy', 'ubo-badware', 'ubo-unbreak', 'ubo-quick-fixes', 'anti-adblock', 'maglev-fixes'}
# Every list that is on by default and is downloaded, by its name on the page. Maglev fixes only comes with the APK.
DOWNLOADED = ('EasyList', 'uBlock Origin filters', 'EasyPrivacy', 'uBlock Origin privacy', 'uBlock Origin badware', 'uBlock Origin unbreak', 'uBlock Origin quick fixes', 'Adblock Warning Removal List')
# No name or path here looks like an ad to the lists of the APK: only the list of this server may block them.
LIST_HOST, GONE_HOST, AD_ONE, AD_TWO = 'lists.' + SHOP, 'gone.' + SHOP, 'first.' + SHOP, 'second.' + SHOP


def swipes(p, count, down):
    """down: towards the end of the page."""
    width, height = (int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())
    a, b = (75, 30) if down else (35, 80)
    p.sh('; '.join(['input swipe %d %d %d %d 200' % (width // 2, height * a // 100, width // 2, height * b // 100)] * count), timeout=90)
    time.sleep(1)


def lists_page(p):
    """Filter lists, opened anew at its top."""
    p.action('open', {'route': '/'}, must=False)
    p.action('open', {'route': LISTS_PAGE}, must=False)
    if not p.offered(LISTS_ON, 20):
        swipes(p, 12, down=False)
        p.see(LISTS_ON, 60)


def filter_lists(run):
    """The filter lists: a fresh install, no network at the first start, one visit without blocking, a list that waits, Update now, failed downloads"""
    p = run.phone
    if not p.build_says('Not on your phone yet. Tap Update now to get it.'):
        raise Skipped('this build has no lists that wait')
    # The first one needs the fresh install that every scenario starts with.
    for name, work in (('first page', first_page_after_install), ('no network at first', offline_at_first), ('one visit', one_visit), ('a list that waits', list_waits), ('a list of this server', own_list)):
        run.part('lists, ' + name, work)


def first_page_after_install(run):
    p = run.phone
    p.ready()
    page = AdPage(run, '/lane-ac-first.html', 'Lane first page')
    asked, whole, through = page.loaded(run, visit(run, page.url))
    run.check(asked < 60, 'a fresh install: the first page is asked for within a minute', '%.1f s, whole after %.1f s' % (asked, whole))
    run.note('the first page after the install was asked for after %.1f s and whole after %.1f s' % (asked, whole))
    _, _, later = page.loaded(run, visit(run, page.url))
    run.check(len(later) < len(AD_PATHS), 'the lists of the APK block some of the made-up ad addresses', 'through: %s' % sorted(later))
    run.check(through == later, 'the first page is blocked like every later one', 'through at first %s, later %s' % (sorted(through), sorted(later)))
    state = filter_state(p)
    run.check(state and own_lists(state['on']) == APK_LISTS and own_lists(state['engine']) == APK_LISTS, 'a fresh install has the nine lists of the APK on and in use, and HaGeZi Pro off', state)
    lists_page(p)
    picture(run, 'ac-lists', 'Filter lists on a fresh install')
    run.check(not the_switch(p, HAGEZI_NAME).checked, 'the switch of HaGeZi Pro is off')
    run.check(p.offered('Not on your phone until you turn it on.', 10), 'and its row says it is not on the phone')
    picture(run, 'ac-hagezi-off', 'HaGeZi Pro on a fresh install')


def offline_at_first(run):
    p = run.phone
    p.sh('am force-stop ' + PKG)
    airplane(p, True)
    try:
        p.clear()
        p.ready()
        # A phone with little memory builds the engine only when the browser opens.
        p.action('open', {'route': '/browse'}, must=False)
        state = engine_with(p, APK_LISTS, 120)
        run.check(APK_LISTS <= state['engine'], 'without a network the first start still builds the engine from the lists of the APK', state)
        lists_page(p)
        run.check(not p.find(re.compile("^Couldn't")), 'Filter lists shows no failure without a network')
        picture(run, 'ac-offline', 'Filter lists after a first start with no network')
    finally:
        airplane(p, False)
    page = AdPage(run, '/lane-ac-online.html', 'Lane page with the network back')

    def opens():
        since = visit(run, page.url)
        try:
            return page.loaded(run, since, 15)
        except Failed:
            return None  # the network needs a moment to come back
    _, _, through = p.wait(opens, 120, 'page with the network back', every=3)
    run.check(len(through) < len(AD_PATHS), 'the first page with the network back is blocked', 'through: %s' % sorted(through))


def one_visit(run):
    p, page = run.phone, AdPage(run, '/lane-ac-visit.html', 'Lane visit')
    clean_start(p)
    _, _, through = page.loaded(run, visit(run, page.url))
    since = time.time()
    menu(p, 'Reload without blocking')
    _, _, now = page.loaded(run, since)
    run.check(now == set(AD_PATHS) and through < now, 'Reload without blocking lets every ad script through', '%d before, %d now' % (len(through), len(now)))
    run.check(p.offered(VISIT_OFF, 20), 'the strip on the page says so')
    picture(run, 'ac-visit-strip', 'the strip on a page that was loaded again without blocking')
    menu(p, 'Site settings')
    node = p.wait(lambda: switch_now(p, 'Blocking on this site'), 30, 'switch in Site settings')
    run.check(not node.checked and p.find(VISIT_OFF), 'Site settings: the switch is off and says it is for this visit')
    picture(run, 'ac-visit-settings', 'Site settings with "%s"' % VISIT_OFF)
    since = time.time()
    p.sh('input tap %d %d' % node.middle)
    _, _, back = page.loaded(run, since)
    run.check(back == through, 'the switch ends the visit: the page loads again with blocking', 'through: %s' % sorted(back))


def flip(run, name, on):
    """A list's switch on the page of lists, through the control itself: a list can be far below the edge."""
    p = run.phone
    said = p.action('press', {'button': name}).get('result') or {}
    if said.get('was') != ('off' if on else 'on'):
        raise Failed('the switch of %s was not %s: %s' % (name, 'off' if on else 'on', said))


def list_waits(run):
    p = run.phone
    clean_start(p)
    try:
        # With VPN only on and no VPN, Maglev downloads nothing, so the list waits and its host is never asked.
        p.action('set_setting', {'key': 'network.vpnOnly', 'value': True})
        time.sleep(3)
        lists_page(p)
        flip(run, HAGEZI_NAME, True)
        the_switch(p, HAGEZI_NAME)
        run.check(p.offered('Not on your phone yet. Tap Update now to get it.', 30), 'a list that may not be downloaded now says it waits')
        run.check(the_switch(p, HAGEZI_NAME).checked, 'and it stays on')
        picture(run, 'ac-waiting', 'Filter lists with a list that waits')
        state = filter_state(p)
        run.check(HAGEZI in state['on'] and own_lists(state['engine']) == APK_LISTS, 'the other lists stay in use meanwhile', state)
    finally:
        p.action('open', {'route': LISTS_PAGE}, must=False)
        if HAGEZI in ((filter_state(p) or {}).get('on') or ()):
            flip(run, HAGEZI_NAME, False)
            time.sleep(2)
        p.action('set_setting', {'key': 'network.vpnOnly', 'value': False}, must=False)


class ListServer:
    """A filter list on an https address of this run."""

    def __init__(self):
        self.hosts, self.status = [AD_ONE] + ['nothing%d.%s' % (n, SHOP) for n in range(200)], 200
        self.asked, self.refused = [], []  # (path, status), and connections that ended before a request
        self.paper = own_certificate([LIST_HOST, GONE_HOST])
        outer = self

        class Handler(BaseHTTPRequestHandler):
            timeout = 60

            def log_message(self, *_):
                pass

            def do_GET(self):
                body = ('# Lane list\n' + ''.join('0.0.0.0 %s\n' % h for h in outer.hosts)).encode()
                etag = '"%s"' % hashlib.sha256(body).hexdigest()[:16]
                status = 404 if self.path != '/lane.txt' else outer.status
                if status == 200 and self.headers.get('If-None-Match') == etag:
                    status = 304
                outer.asked.append((self.path, status))
                self.send_response(status)
                self.send_header('Content-Type', 'text/plain')
                self.send_header('ETag', etag)
                self.send_header('Content-Length', str(len(body) if status == 200 else 0))
                self.end_headers()
                if status == 200:
                    self.wfile.write(body)

        class Https(ThreadingHTTPServer):
            daemon_threads = True

            def finish_request(self, request, address):
                request.settimeout(20)
                try:
                    super().finish_request(outer.paper['tls'].wrap_socket(request, server_side=True), address)
                except OSError as e:
                    outer.refused.append(str(e))

        self.httpd = Https(('127.0.0.1', 0), Handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def url(self, host=LIST_HOST, name='lane.txt'):
        return 'https://%s:%d/%s' % (host, self.port, name)

    def shown(self, host):
        """What Filter lists calls an added list: the host of its address, with the port."""
        return '%s:%d' % (host, self.port)


def custom_id(url):
    """The id Maglev gives an added address (customListId in utils/filters/catalog.ts)."""
    n = 0x811c9dc5
    for c in url:
        n = (n ^ ord(c)) * 0x01000193 & 0xFFFFFFFF
    return 'custom-%08x' % n


def add_list(run, url):
    p = run.phone
    p.scroll_to(re.compile('^Add list address$'), PKG)
    p.tap('Add list address')
    p.type_into(re.compile('^(Add list address|https://.*)$'), url, clear=len('https://'))
    p.tap('Add')


def update_now(run):
    """Taps Update now, at the end of the page, and goes on once the button can be tapped again. A list that fails puts a
    message at the top of the page, which pushes the button below the edge, so it is scrolled to and not only waited for."""
    p, button = run.phone, re.compile('^Update now$')
    lists_page(p)
    swipes(p, 10, down=True)
    p.scroll_to(button, PKG, 120)
    p.tap(button)
    time.sleep(1)
    p.scroll_to(button, PKG, 120)


def own_list(run):
    p, lists = run.phone, ListServer()
    try:
        give_authority(p, lists.paper, (LIST_HOST, GONE_HOST, AD_ONE, AD_TWO))
        clean_start(p)
        port = run.server.httpd.server_address[1]
        scripts = {h: 'http://%s:%d/lane-ac-%s.js' % (h, port, h.split('.')[0]) for h in (AD_ONE, AD_TWO)}
        page = AdPage(run, '/lane-ac-list.html', 'Lane list', tuple(scripts.values()))
        asked = []
        for host in scripts:
            run.server.routes['/lane-ac-%s.js' % host.split('.')[0]] = lambda h, query, host=host: asked.append((time.time(), host, h.path.partition('?')[2])) or (200, [('Content-Type', 'text/javascript'), FRESH], b'window.lane=1')

        def through():
            since = visit(run, page.url)
            page.loaded(run, since)
            got = [a for a in list(asked) if a[0] >= since]
            # Maglev loads the tabs that are open again too, so a script that gets through can be another tab's. The number
            # in its address says which load of the page asked for it.
            loads = ['load %d of the page after %.2f s' % (n, t - since) for n, (t, path) in enumerate(list(page.asks), 1) if path == page.path and t >= since]
            through.told = '; '.join(loads + ['%s for load %s after %.2f s' % (host, n, t - since) for t, host, n in got])
            return {host for _, host, _ in got}
        if through() != {AD_ONE, AD_TWO}:
            raise Skipped('this image does not find the made-up names, so nothing served here can be told apart')
        lists_page(p)
        # Update now asks for every list that is on, so only the one of this server stays: nobody else's is fetched here.
        for name in DOWNLOADED:
            flip(run, name, False)
        engine_with(p, {'maglev-fixes'}, 120, APK_LISTS - {'maglev-fixes'})
        add_list(run, lists.url())
        mine = custom_id(lists.url())
        try:
            engine_with(p, {mine}, 90)
        except Failed:
            if lists.refused and not lists.asked:
                raise Skipped('this image did not take the authority of the test: %s' % lists.refused[-1])
            raise
        run.check(True, 'an added list is downloaded and in use')
        p.scroll_to(re.compile('^%s$' % re.escape(lists.shown(LIST_HOST))), PKG)
        picture(run, 'ac-list-on', 'Filter lists with an added list that is on')
        run.check(through() == {AD_TWO}, 'its rule blocks at the next page, and nothing else is blocked', through.told)
        updates(run, lists, through)
        missing_list(run, lists)
    finally:
        lists.httpd.shutdown()
        lists.httpd.server_close()


def updates(run, lists, through):
    p = run.phone
    before = len(lists.asked)
    update_now(run)
    run.check(p.offered('Up to date', 20), 'Update now with nothing new says Up to date')
    run.check(('/lane.txt', 304) in lists.asked[before:], 'and asked the list whether it changed', lists.asked[before:])
    old = filter_state(p)['gen']
    lists.hosts.append(AD_TWO)
    update_now(run)
    p.wait(lambda: (filter_state(p) or {}).get('gen') not in (None, old), 60, 'engine with the new version', every=2)
    run.check(through() == set(), 'Update now takes a new version into use', through.told)
    lists.status = 503
    update_now(run)
    swipes(p, 12, down=False)  # what failed is told at the top
    run.check(p.offered("Couldn't update 1 list", 30), 'a list that fails is named by Update now')
    picture(run, 'ac-update-failed', 'Filter lists after an update that failed')
    run.check(through() == set(), 'and blocking goes on with the copy on the phone', through.told)
    lists.status = 200


def missing_list(run, lists):
    p, url = run.phone, lists.url(GONE_HOST, 'nothing.txt')
    lists_page(p)
    add_list(run, url)
    p.wait(lambda: ('/nothing.txt', 404) in lists.asked, 60, 'request for the list that is not there')
    p.scroll_to(re.compile("^Couldn't download this list"), PKG)
    picture(run, 'ac-list-failed', "Filter lists with a list that couldn't be downloaded")
    run.check(not the_switch(p, lists.shown(GONE_HOST)).checked, 'a new list that is not there goes back off and says why')
    state = filter_state(p)
    run.check(custom_id(url) not in state['on'] and custom_id(lists.url()) in state['engine'], 'the lists in use stay as they were', state)


def lists_after_update(run):
    """The filter lists after an update from Maglev 1.7: HaGeZi Pro stays on, and the first page is blocked"""
    p = run.phone
    if not p.old_apk:
        raise Failed('this scenario needs --old-apk, the APK of Maglev 1.7 as ' + PKG)
    new_apk = p.apk
    # 1.7 stores the lists that are on only once something in the browser's settings was changed.
    for name, changed in (('browser settings changed in 1.7', True), ('browser settings never touched', False)):
        run.part(name, update_the_lists, name, new_apk, changed)


def update_the_lists(run, name, new_apk, changed):
    p = run.phone
    p.adb('uninstall', PKG)
    p.apk = p.code = None
    p.install(p.old_apk)
    old = package_facts(p)
    run.check(old['versionName'].startswith('1.7'), name + ': the old build is Maglev 1.7', old)
    p.ready()
    if changed:
        p.action('set_setting', {'key': 'browser.hideSmallFiles', 'value': False})
    page = AdPage(run, '/lane-ad-%s.html' % ('changed' if changed else 'untouched'), 'Lane update')
    _, _, before = page.loaded(run, visit(run, page.url))
    run.check(len(before) < len(AD_PATHS), name + ': 1.7 blocks some of the made-up ad addresses', 'through: %s' % sorted(before))
    engine_with(p, {HAGEZI}, 120)
    run.check(True, name + ': HaGeZi Pro is in use in 1.7')
    p.action('open', {'route': '/'}, must=False)
    p.sh('input keyevent KEYCODE_HOME')
    time.sleep(3)
    p.install(new_apk)
    p.apk = new_apk
    updated = time.time()
    p.launch()
    asked, whole, first = page.loaded(run, visit(run, page.url), 150)
    run.check(asked < 60, name + ': the first page after the update is asked for within a minute', '%.1f s, whole after %.1f s' % (asked, whole))
    run.note('%s: the first page after the update was asked for after %.1f s and whole after %.1f s' % (name, asked, whole))
    _, _, later = page.loaded(run, visit(run, page.url))
    run.check(first == later and len(first) < len(AD_PATHS), name + ': the first page is blocked like every later one', 'through at first %s, later %s' % (sorted(first), sorted(later)))
    try:
        engine_with(p, APK_LISTS | {HAGEZI}, 300)
        run.note('%s: HaGeZi Pro was seen in use %d s after the update' % (name, time.time() - updated))
    except Failed:
        pass
    state = filter_state(p)
    run.check(HAGEZI in (state['on'] or ()), name + ': HaGeZi Pro is still on after the update', state)
    run.check(HAGEZI in state['engine'], name + ': and in use', state)
    lists_page(p)
    the_switch(p, HAGEZI_NAME)
    picture(run, 'ad-' + ('changed' if changed else 'untouched'), 'HaGeZi Pro after the update, ' + name)


# ---- a link that arrives while another one is being added, since 1.8

START = re.compile('^Start$')


def links_while_adding(run):
    """A link shared while the one before is being added stays on screen, and a failed add is never silent"""
    p = run.phone
    # The train of the first page never stands still with animations on, and Android can't read a screen that moves.
    p.ready()
    try:
        # With Android's animations off the button of Add a link does not turn into a bar, and the screen closes sooner than
        # on a phone. The next link has to meet that moment.
        for scale in ('transition_animation_scale', 'animator_duration_scale'):
            p.sh('settings put global %s 1' % scale)
        for gap in ('0.2', '0.6', '1.5'):
            for kind in ('file', 'torrent'):
                run.part('a %s shared %s s after Start' % (kind, gap), link_while_adding, gap, kind)
        run.part('two taps on Start', two_taps_on_start)
        run.part('two taps on Back', two_taps_on_back)
        for kind in ('file', 'torrent'):
            run.part('a failed add, then a ' + kind, failed_add_then_a_link, kind)
    finally:
        for scale in ('transition_animation_scale', 'animator_duration_scale'):
            p.sh('settings put global %s 0' % scale)
    run.part('nothing else going on', plain_add_closes)


def at_rest(p, want):
    """The control once two readings give it the same place: the screen may still slide in, or a line above it may come."""
    last = [None]

    def still():
        node, before = p.find(want), last[0]
        last[0] = node and node.box
        return node if node and node.box == before else None
    return p.wait(still, 90, '%r at rest' % label_of(want), every=0.3)


def open_first(run, name, size=2 * MB):
    """Shares a file of the lane into Maglev. Gives the file and the Start button of its Add a link screen."""
    p = run.phone
    f = run.server.add('lane-ae-%s-first.zip' % name, size, kind='application/zip')
    p.share(run.server.url(f))
    return f, at_rest(p, START)


def next_link(run, name, kind):
    """The link of the second share, what its screen shows once it is there, and that screen's route. A .torrent link opens
    another screen than a file, and its files show with no peer at all."""
    s, stem = run.server, 'lane-ae-%s-next' % name
    if kind == 'file':
        f = s.add(stem + '.zip', 2 * MB, kind='application/zip')
        return f, s.url(f), re.compile(re.escape(stem)), '/add-download'
    s.pages['/announce-ae'] = ('text/plain', bencode({'interval': 60, 'peers': b''}))
    s.pages['/t/%s.torrent' % stem] = ('application/x-bittorrent', torrent(stem + '.bin', file_bytes(stem, 0, MB), [s.base + '/announce-ae']))
    return None, '%s/t/%s.torrent' % (s.base, stem), re.compile(re.escape(stem)), '/add-torrent'


def rows_like(p, stem):
    return [brief(d) for d in p.rows() if str(d.get('name')).startswith(stem)]


def link_while_adding(run, gap, kind):
    p, name = run.phone, '%s-%s' % (gap.replace('.', '-'), kind)
    what = 'a %s %s s after Start' % (kind, gap)
    clean_start(p)
    first, start = open_first(run, name)
    then, link, shows, route = next_link(run, name, kind)
    # In one command on the phone, so adb adds nothing to the wait. Starting `am` still takes a moment of its own.
    before = p.shot('tap Start ' + what)
    p.sh('input tap %d %d; sleep %s; %s' % (*start.middle, gap, p.share_line(link)))
    p.step('tap Start and share the next link', screen=before)
    try:
        p.see(shows, 60)
        arrived = True
    except Failed:
        arrived = False
    time.sleep(6)  # the longest a screen that is done waits before it closes, so a late close has come by now
    now = route_of(p)
    picture(run, 'ae-' + name, 'the screen after ' + what)
    run.check(arrived and now == route and p.offered(shows, 20), what + ': the new link is on screen and stays', 'on %s, seen before: %s' % (now, arrived))
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + first.name, name=first.name)
    run.check_file(first)
    if now != route:
        return
    if then:
        asked = [[r['t'] for r in f.requests] for f in (first, then)]
        run.note('%s: the server was asked for the next link %.1f s after the first request for the download' % (what, min(asked[1]) - min(t for t, r in zip(asked[0], first.requests) if not r['head'] and not r['probe'])))
        p.tap(START)
        p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + then.name, name=then.name)
        run.check_file(then)
        run.check(closed(p), what + ': the screen of the new link closes after its own Start', route_of(p))
    else:
        p.tap('Go back')
        run.check(closed(p), what + ': Back leads to Transfers, the finished screen is not left under it', route_of(p))


def closed(p, seconds=15):
    try:
        return p.wait(lambda: route_of(p).startswith('/(tabs)'), seconds, 'closed screen')
    except Failed:
        return False


def two_taps(run, node):
    """Two taps a few milliseconds apart, so the second one comes before the screen has changed. Two `input` commands can't
    do that: each takes most of a second to start. Android's monkey plays both from one script."""
    p, path = run.phone, '/data/local/tmp/lane-taps'
    script = 'type= raw events\ncount= 2\nspeed= 1.0\nstart data >>\n' + 'Tap(%d,%d)\n' % node.middle * 2
    before = p.shot('two taps')
    said = p.sh('printf %%s %s > %s; monkey -f %s 1' % (shlex.quote(script), path, path))
    if 'Events injected' in said:
        p.step('two taps at once', screen=before)
        return
    run.note('monkey did not play the two taps, so they came as two commands: ' + said.strip()[-200:])
    p.sh('input tap %d %d; input tap %d %d' % (node.middle * 2))


def two_taps_on_start(run):
    p = run.phone
    clean_start(p)
    f, start = open_first(run, 'twice')
    two_taps(run, start)
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
    time.sleep(3)  # a second download would be in the list by now
    rows, files = rows_like(p, 'lane-ae-twice'), p.saved('lane-ae-twice*')
    run.check(len(rows) == 1 and len(files) == 1, 'two taps on Start download the file once', '%s; %s' % (rows, files))
    run.check(closed(p), 'two taps on Start: the screen closes', route_of(p))
    run.check_file(f)


def two_taps_on_back(run):
    p = run.phone
    clean_start(p)
    p.action('open', {'route': '/settings'})
    under = route_of(p)
    if not under.endswith('/settings'):
        raise Failed('Settings did not open: ' + under)
    f, _ = open_first(run, 'back')
    run.check(route_of(p) == '/add-download', 'the link opens Add a link over Settings', route_of(p))
    two_taps(run, at_rest(p, 'Go back'))
    closed(p)
    time.sleep(2)
    # A second close would take the Settings tab too, and Transfers would be there.
    run.check(route_of(p) == under, 'two taps on Back close Add a link and nothing behind it', '%s, before %s' % (route_of(p), under))
    picture(run, 'ae-back', 'Settings after two taps on Back in Add a link')
    run.check(not rows_like(p, f.name), 'Back adds nothing')


def failed_add_then_a_link(run, kind):
    """The start fails while another app is in front, and the next link comes with the person. The download folder is a file
    for that moment, so Maglev can't make the folder for the type and refuses the start."""
    p = run.phone
    said = re.compile("^Couldn't start this download\\.")
    away = SAVE_DIR + '-lane-away'
    heard, behind = False, []
    # Maglev only owes the notice when the start failed after it was left, and on a fast phone it fails within 50 ms of a tap.
    # So Start is pressed by Maglev itself once Home is in front (None). An older Android takes no press then: there a tap and
    # Home come together, and it is luck which is first. The notice stays for four seconds, and a slow emulator can take
    # longer to read its screen. So several tries of both.
    for turn, gap in enumerate((None, 0, None, 0, None, 0.05), 1):
        name = 'fail-%s-%d' % (kind, turn)
        clean_start(p)
        p.action('set_setting', {'key': 'storage.sortByType.enabled', 'value': True})
        p.sh('mkdir -p ' + SAVE_DIR)
        first, start = open_first(run, name)
        then, link, shows, route = next_link(run, name, kind)
        press = None
        try:
            if gap is None:
                press, line = p.action_line('press', {'button': 'Start'})
                # In one command: Android calls Maglev gone a moment after Home, and then it takes no press.
                leave = 'input keyevent KEYCODE_HOME; sleep 0.2; ' + line
            else:
                leave = '(input tap %d %d &); sleep %s; input keyevent KEYCODE_HOME' % (*start.middle, gap)
            p.sh('mv %s %s && echo lane > %s; %s' % (SAVE_DIR, away, SAVE_DIR, leave))
            p.wait(lambda: p.front() != PKG, 20, 'home screen')
            # A refusal comes after 2.5 s. A press that was taken says so at once, and is done when Maglev is back in front.
            refused = press and p.wait(lambda: p.answer(press), 10, 'answer to the press behind the home screen', every=0.3).get('ok') is False
            time.sleep(2)
        finally:
            p.sh('[ -d {1} ] && rm {0} && mv {1} {0}'.format(SAVE_DIR, away))
        if refused:
            p.step('try %d: Maglev took no press behind the home screen: %s' % (turn, p.answer(press).get('error')))
            continue
        if p.front() == PKG:
            raise Failed('Maglev came to the front before the next link')
        p.share(link)
        nodes = []

        def told():
            nonlocal nodes
            nodes = p.nodes() or nodes
            # The words also stand on the screen of the failed one, until the next link has taken it.
            return p.find(said, nodes) and not p.find(re.compile(re.escape(first.name[:-4])), nodes)
        try:
            heard = bool(p.wait(told, 10, 'notice of the failed start', every=0.2))
        except Failed:
            pass
        picture(run, 'ae-' + name, 'a %s shared after a start that failed in the back' % kind, settle=0)
        if rows_like(p, first.name):
            raise Failed('the start did not fail: %s' % rows_like(p, first.name))
        if press and p.answer(press).get('ok'):
            behind.append(turn)
        if heard:
            break
        p.step('no notice was read in try %d: %s' % (turn, labels(nodes)[:12]))
    run.check(heard, 'after a failed start in the back, a %s that comes next does not hide the failure' % kind,
              'tries in which the start is known to have failed in the back: %s; last read: %s' % (behind or 'none', labels(nodes)[:12]))
    time.sleep(6)
    run.check(route_of(p) == route and p.offered(shows, 30), 'the new link is on screen', route_of(p))
    run.check(not p.find(said), 'and its screen keeps no word of the failure', labels(p.nodes() or [])[:12])
    if then:
        p.tap(START)
        p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + then.name, name=then.name)
        run.check_file(then)


def plain_add_closes(run):
    """With no other link a finished screen waits for nothing. A screen that waits for a link does so for a second at least, so
    one try in which it is gone sooner settles it. On a slow emulator every answer can come too late for that; then it counts
    only against Maglev when most tries saw the screen still open."""
    p, tries = run.phone, []
    clean_start(p)
    for turn in range(1, 6):
        f, start = open_first(run, 'plain-%d' % turn, 100 * KB)
        raw = p.sh('input tap %d %d; echo at $EPOCHREALTIME; sleep 0.1; %s' % (*start.middle, ASK_DUMP))
        tapped = re.search(r'^at (\d+\.\d+)', raw, re.M)
        if not tapped:
            raise Failed('the phone does not say what time it is: ' + raw[:200])
        # Every dump says when it was made, by the clock of the phone, so how long adb takes does not count.
        open_at, end, dump = [], time.monotonic() + 15, p.new_dump()
        while True:
            ui = (dump or {}).get('ui') or {}
            after = round((ui.get('at') or 0) / 1000 - float(tapped[1]), 2)
            if after > 0 and str(ui.get('route')).startswith('/(tabs)'):
                break
            if after > 0:
                open_at.append(after)
            if time.monotonic() > end:
                raise Failed('Add a link is still open 15 s after Start: %s' % ui.get('route'))
            dump = p.state()
        tries.append((open_at, after))
        p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + f.name, name=f.name)
        if after < 1:
            break
    quick = tries[-1][1] < 1
    detail = 'seconds after the tap at which it was seen open, and gone: %s' % tries
    if quick or sum(bool(open_at) for open_at, _ in tries) > 2:
        run.check(quick, 'a plain add closes its screen in under a second', detail)
    else:
        run.check(True, 'a plain add closes its screen')
        run.note('this emulator answers too slowly to tell whether a plain add closes in under a second; ' + detail)


class HalfPeers:
    """Two people in a torrent, each with one half of it. Together they give the phone everything; once it is whole, each
    still needs the other half, so the phone has to share. What it sends is checked against the torrent."""
    PIECE = 64 * KB

    def __init__(self, server, name, body, rate):
        self.name, self.body, self.rate, self.sent, self.got, self.bad = name, body, rate, 0, 0, 0
        self.pieces = (len(body) + self.PIECE - 1) // self.PIECE
        self.hash = hashlib.sha1(bencode(torrent_info(name, body, True))).digest()
        self.ports = [self.listen(half) for half in (0, 1)]
        peers = [{'ip': '10.0.2.2', 'port': port, 'peer id': b'-LN0001-%012d' % port} for port in self.ports]
        tracker = '/announce-' + name
        server.pages[tracker] = ('text/plain', bencode({'interval': 30, 'peers': peers}))
        server.pages['/t/%s.torrent' % name] = ('application/x-bittorrent', torrent(name, body, [server.base + tracker], private=True))
        self.link = '%s/t/%s.torrent' % (server.base, name)

    def has(self, half, piece):
        return (piece < self.pieces // 2) == (half == 0)

    def listen(self, half):
        s = socket.socket()
        s.bind(('127.0.0.1', 0))
        s.listen(8)

        def accept():
            while True:
                threading.Thread(target=self.talk, args=(s.accept()[0], half), daemon=True).start()
        threading.Thread(target=accept, daemon=True).start()
        return s.getsockname()[1]

    def talk(self, c, half):
        def read(n):
            out = b''
            while len(out) < n:
                more = c.recv(n - len(out))
                if not more:
                    raise ConnectionError
                out += more
            return out

        def send(kind, data=b''):
            c.sendall(struct.pack('>IB', 1 + len(data), kind) + data)
        try:
            if read(20) != b'\x13BitTorrent protocol':
                return  # An encrypted hello: the phone tries again in the clear.
            read(8)
            if read(20) != self.hash:
                return
            read(20)
            c.sendall(b'\x13BitTorrent protocol' + bytes(8) + self.hash + b'-LN0001-%012d' % (half + 1))
            bits = bytearray((self.pieces + 7) // 8)
            for i in range(self.pieces):
                if self.has(half, i):
                    bits[i // 8] |= 128 >> i % 8
            send(5, bytes(bits))
            send(1)
            send(2)
            wanted = [i for i in range(self.pieces) if not self.has(half, i)][:: max(1, self.pieces // 40)]
            open_to_us, have, asked = False, set(), False
            while True:
                size = struct.unpack('>I', read(4))[0]
                if not size:
                    continue
                message = read(size)
                kind, data = message[0], message[1:]
                if kind == 1:
                    open_to_us = True
                elif kind == 4:
                    have.add(struct.unpack('>I', data)[0])
                elif kind == 5:
                    have |= {i for i in range(self.pieces) if data[i // 8] & 128 >> i % 8}
                elif kind == 6:
                    index, begin, length = struct.unpack('>III', data)
                    at = index * self.PIECE + begin
                    self.sent += length
                    send(7, data[:8] + self.body[at:at + length])
                    if self.rate:
                        time.sleep(length / self.rate)
                elif kind == 7:
                    index, begin = struct.unpack('>II', data[:8])
                    at = index * self.PIECE + begin
                    self.got += len(data) - 8
                    self.bad += self.body[at:at + len(data) - 8] != data[8:]
                # The phone only tells of pieces this peer lacks, so the ones it already has are never heard of.
                if open_to_us and not asked and have.issuperset(wanted):
                    asked = True
                    for i in wanted:
                        send(6, struct.pack('>III', i, 0, min(16 * KB, len(self.body) - i * self.PIECE)))
        except (OSError, ConnectionError, struct.error):
            pass
        finally:
            c.close()


@contextlib.contextmanager
def watched_space(p, size, where='/data'):
    """Measures once a second what Maglev's own folders and everything a person can see on the phone take. The answer's
    'peak' is the most that was used at once, in parts of size. 'disk' is the same for the whole disk: Android's own
    updates count there, so it is for the notes."""
    places = '/data/media/0 /data/user/0/{0} /data/user_de/0/{0}'.format(PKG)

    def look():
        said = p.sh("su 0 sh -c 'du -skc %s 2>/dev/null | tail -1'; stat -f -c \"%%a %%S\" %s" % (places, where)).split()
        numbers = [int(x) for x in said if x.isdigit()]
        return (numbers[0] * 1024, numbers[-2] * numbers[-1]) if len(numbers) >= 3 else None
    first = p.wait(look, 20, 'the size of the folders')
    out, done = {'used': first[0], 'free': first[1], 'looks': 0}, threading.Event()

    def watch():
        while not done.wait(1):
            now = look()
            if now:
                out.update(used=max(out['used'], now[0]), free=min(out['free'], now[1]), looks=out['looks'] + 1)
    t = threading.Thread(target=watch, daemon=True)
    t.start()
    try:
        yield out
    finally:
        done.set()
        t.join(20)
        out['peak'], out['disk'] = (out['used'] - first[0]) / size, (first[1] - out['free']) / size


def space_said(space):
    return 'peak %.2f copies in %d looks, %.2f on the whole disk with Android\'s own work' % (space['peak'], space['looks'], space['disk'])


def one_copy(run):
    """One copy in a picked folder: with all files access, without it, and when it is taken away"""
    p = run.phone
    if p.api < 30:
        raise Skipped('Android 10 and older has no all files access')
    p.all_files(False)
    p.sh('mkdir -p /sdcard/Torrents')
    p.ready()
    p.action('open', {'route': '/settings/storage'})
    p.tap(re.compile('^Change folder$'))
    pick_own_folder(p, 'Torrents')
    p.wait(lambda: p.front() == PKG, 20, 'return to Maglev')
    if p.find(re.compile('^Not now$')):
        p.tap(re.compile('^Not now$'))
    try:
        run.part('no access', one_copy_refused)
        # The same folder, not picked again: what people who come from 1.7 have. Maglev still stands on the storage page.
        p.all_files()
        p.sh('am force-stop ' + PKG)
        run.part('torrent', one_copy_torrent)
        run.part('link', one_copy_link)
        run.part('access taken away', without_a_crash, 'access taken away', access_taken)
        run.part('card', one_copy_card)
        # Last: it takes the new build off the phone and puts it back.
        run.part('moving on', without_a_crash, 'moving on', moving_on)
    finally:
        p.all_files()


def staged_kb(p):
    said = p.sh('su 0 du -sk /data/media/0/Android/data/%s/files/Download/Staging' % PKG).split()
    return int(said[0]) if said and said[0].isdigit() else 0


def found_in(p, folder, name):
    """The files of this name in a folder or below it: Maglev sorts what it saves into folders like Other."""
    return [line for line in p.sh('su 0 find %s -type f -name %s 2>/dev/null' % (folder, shlex.quote(name))).splitlines() if line.startswith('/')]


def sha_in(p, folder, name):
    """The SHA-256 of the one file of this name; what is wrong instead when there is none or several."""
    files = found_in(p, folder, name)
    if len(files) != 1:
        return '%d files: %s' % (len(files), files)
    return (p.sh('su 0 sha256sum ' + shlex.quote(files[0]), timeout=120).split() or ['not readable'])[0]


def whole_in(run, folder, name, want, rule):
    got = sha_in(run.phone, folder, name)
    run.check(got == want, rule, '%s, wanted %s' % (got[:200], want[:16]))


def torrent_whole(d):
    return d['progressBytes'] == d['totalBytes'] and (d['totalBytes'] or 0) > 0


OWN = '/data/media/0/Torrents'


def one_copy_refused(run):
    p = run.phone
    if p.build_says(ALL_FILES):
        raise Skipped('this build does not go on without the access, so nothing starts without it')
    f = run.server.add('one-refused.bin', 60 * MB, rate=8 * MB)
    with watched_space(p, f.size) as space:
        p.add_link(run.server.url(f))
        p.wait_row(lambda d: d['state'] == 'finished', 120, 'finished ' + f.name, name=f.name)
        whole = p.wait(lambda: sha_in(p, OWN, f.name) == f.sha256(), 90, 'the copy', every=3)
    run.check(whole, 'without the access the download still ends whole in the picked folder')
    run.note('without the access the peak was %.2f copies' % space['peak'])


def one_copy_torrent(run):
    p, body = run.phone, file_bytes('one-copy', 0, 300 * MB)
    peers = HalfPeers(run.server, 'one-copy.bin', body, 6 * MB)
    want = hashlib.sha256(body).hexdigest()
    p.ready()
    before = staged_kb(p)
    with watched_space(p, len(body)) as space:
        p.action('add_torrent', {'source': peers.link}, must=False)
        p.wait(lambda: peers.sent > 100 * MB, 120, 'a third of the torrent')
        p.sh('am force-stop ' + PKG)
        p.step('killed after %d MB' % (peers.sent // MB))
        p.ready()
        p.wait_row(torrent_whole, 240, 'whole torrent', name='one-copy.bin')
        time.sleep(10)
    run.check(space['looks'] > 5 and 0.9 < space['peak'] < 1.15, 'a torrent takes one copy of space', space_said(space))
    run.check(staged_kb(p) <= before + 1024, 'nothing is left in Maglev\'s own folder', '%s KB, before %s KB' % (staged_kb(p), before))
    whole_in(run, OWN, 'one-copy.bin', want, 'the torrent in the picked folder is whole')
    run.check(peers.sent < 1.25 * len(body), 'a kill does not start it over', '%d MB sent for 300 MB' % (peers.sent // MB))
    shared = p.wait(lambda: peers.got > 0, 150, 'a piece from the phone', every=3)
    run.check(shared and not peers.bad, 'it shares from the saved file', '%d KB, %d wrong' % (peers.got // KB, peers.bad))


def one_copy_link(run):
    p = run.phone
    f = run.server.add('one-link.bin', 200 * MB, rate=8 * MB)
    p.ready()
    before = staged_kb(p)
    with watched_space(p, f.size) as space:
        p.add_link(run.server.url(f))
        p.wait_row(lambda d: d['state'] == 'finished', 180, 'finished ' + f.name, name=f.name)
        time.sleep(8)
    run.check(space['looks'] > 5 and 0.9 < space['peak'] < 1.15, 'a link takes one copy of space', space_said(space))
    whole_in(run, OWN, f.name, f.sha256(), 'the link in the picked folder is whole')
    run.check(staged_kb(p) <= before + 1024, 'the link left nothing in Maglev\'s own folder')


def access_taken(run):
    p, body = run.phone, file_bytes('one-taken', 0, 120 * MB)
    peers = HalfPeers(run.server, 'one-taken.bin', body, 1500 * KB)
    f = run.server.add('one-taken-link.bin', 60 * MB, rate=1 * MB)
    # The part file carries the name too; the notes beside it may change, the bytes may not.
    sums = lambda name: sorted(p.sh('su 0 sha256sum ' + shlex.quote(path), timeout=120).strip() for path in found_in(p, OWN, name + '*') if '.json' not in path)
    p.ready()
    p.action('add_torrent', {'source': peers.link}, must=False)
    p.add_link(run.server.url(f))
    run.sent(f, 10 * MB, 60)
    p.wait(lambda: peers.sent > 30 * MB, 90, 'a quarter of the torrent')
    take_all_files(p)
    time.sleep(5)
    held = {name: sums(name) for name in ('one-taken.bin', 'one-taken-link.bin')}
    run.check(all(held.values()) and all(re.match('[0-9a-f]{64} ', s) for got in held.values() for s in got), 'both files are in the picked folder when the access goes', str(held))
    p.launch()
    given = peers.sent
    time.sleep(25)
    p.shot('access taken away')
    rows = {name: p.row(name=name) for name in held}
    run.note('without the access: %s' % {name: brief(d) if d else None for name, d in rows.items()})
    run.check(all(rows.values()), 'both downloads stay in the list')
    for name, d in rows.items():
        code = (d or {}).get('errorCode') or ((d or {}).get('error') or {}).get('code')
        run.check(code == 'ALL_FILES_ACCESS_OFF', '%s says that it needs the access' % name, brief(d) if d else None)
        run.check((d or {}).get('state') not in ('ERROR', 'error'), '%s waits and has not failed' % name)
    run.check(peers.sent - given < 2 * MB, 'nothing is fetched again meanwhile', '%d KB' % ((peers.sent - given) // KB))
    now = {name: sums(name) for name in held}
    run.check(now == held, 'every byte of both files is as it was', '%s, before %s' % (now, held))
    p.all_files()
    p.launch()
    p.wait(lambda: sha_in(p, OWN, 'one-taken.bin') == hashlib.sha256(body).hexdigest(), 180, 'whole torrent after the access came back', every=4)
    run.check(peers.sent < 1.3 * len(body), 'the torrent went on where it was', '%d MB sent for 120 MB' % (peers.sent // MB))
    run.check(p.wait(lambda: sha_in(p, OWN, f.name) == f.sha256(), 120, 'whole link', every=4), 'the link goes on by itself and ends whole')


def one_copy_card(run):
    p = run.phone
    with a_card(run) as (_, uuid):
        p.ready()
        card_folder(p)
        f, before = run.server.add('one-card.bin', 60 * MB, rate=6 * MB), staged_kb(p)
        with watched_space(p, f.size) as phone_space:
            p.add_link(run.server.url(f))
            p.wait_row(lambda d: d['state'] == 'finished', 120, 'finished ' + f.name, name=f.name)
        run.check(phone_space['looks'] > 3 and phone_space['peak'] < 0.3, 'a download to a card takes no room on the phone', space_said(phone_space))
        run.check(staged_kb(p) <= before + 1024, 'nothing of it is in Maglev\'s own folder')
        whole_in(run, '/mnt/media_rw/%s/Lane' % uuid, f.name, f.sha256(), 'the file on the card is whole')


STAGED = '/data/media/0/Android/data/%s/files/Download/Staging' % PKG


def free_bytes(p):
    said = p.sh('stat -f -c "%a %S" /data').split()
    return int(said[0]) * int(said[1])


def kill_at_the_note(p, said):
    """Ends Maglev the moment its note about a torrent that moves on is on disk, which is before the first copy goes. The
    phone looks by itself, since a question from here takes longer than the whole step."""
    look = ('i=0; while [ $i -lt 30000 ]; do for n in %s/move-on/*.json; do if [ -e "$n" ]; then kill -9 $(pidof %s); echo killed "$n"; exit; fi; done; '
            'i=$((i+1)); usleep 10000; done' % (SESSION_DIR, PKG))
    said.append(p.sh('su 0 sh -c ' + shlex.quote(look), timeout=420).strip())


def moving_on(run):
    """Torrents an older build saved twice, then the update and the access: each goes on from its saved copy, and the first
    one goes. The first to move is killed in the middle. One has a changed saved copy, and keeps both."""
    p = run.phone
    if not p.old_apk:
        raise Skipped('no old_run_id, so there is no older Maglev that saves a torrent twice')
    new_apk = p.apk
    size = {'on-one.bin': 120 * MB, 'on-two.bin': 120 * MB, 'on-changed.bin': 40 * MB}
    try:
        p.adb('uninstall', PKG)
        # Android can leave Maglev's folder on the shared storage behind, and it still belongs to the Maglev that is gone:
        # the new one, another user to Android, can't write there.
        p.sh('su 0 find /data/media/0/Android/data/%s -delete' % PKG)
        p.apk = p.code = None
        p.install(p.old_apk, access=False)
        run.note('from %s' % package_facts(p)['versionName'])
        p.sh('su 0 find %s -type f -name "on-*" -delete' % OWN)
        p.ready()
        p.action('open', {'route': '/settings/storage'})
        p.tap(re.compile('^Change folder$'))
        pick_own_folder(p, 'Torrents')
        p.wait(lambda: p.front() == PKG, 20, 'return to Maglev')
        peers, want = {}, {}
        for name, count in size.items():
            body = file_bytes(name, 0, count)
            peers[name], want[name] = HalfPeers(run.server, name, body, 20 * MB), hashlib.sha256(body).hexdigest()
            p.action('add_torrent', {'source': peers[name].link}, must=False)
            p.wait_row(torrent_whole, 180, 'whole torrent', name=name)
            p.wait(lambda: sha_in(p, OWN, name) == want[name], 120, 'saved copy of ' + name, every=3)
        run.check(all(sha_in(p, STAGED, name) == want[name] for name in size), 'the old build keeps a second copy of each')
        p.sh('input keyevent KEYCODE_HOME')
        time.sleep(3)
        p.install(new_apk, access=False)
        p.apk = new_apk
        # The same size and other bytes, as an editor of tags leaves a file.
        changed = found_in(p, OWN, 'on-changed.bin')[0]
        p.sh('su 0 sh -c ' + shlex.quote('printf LANE | dd of=%s bs=1 seek=70000 conv=notrunc' % shlex.quote(changed)))
        theirs = sha_in(p, OWN, 'on-changed.bin')
        run.check(re.fullmatch('[0-9a-f]{64}', theirs) and theirs != want['on-changed.bin'], 'one saved copy is changed', theirs[:80])
        before = free_bytes(p)
        p.launch()
        p.see(ALL_FILES, 120)
        said = []
        killer = threading.Thread(target=kill_at_the_note, args=(p, said), daemon=True)
        killer.start()
        p.pass_all_files()
        killer.join(420)
        run.check(said and said[0].startswith('killed'), 'Maglev is killed between its note and the delete', said)
        for name in size:
            run.check(want[name] in (sha_in(p, OWN, name), sha_in(p, STAGED, name)), 'after the kill a whole copy is there: ' + name)
        p.launch()
        moving = ('on-one.bin', 'on-two.bin')
        try:
            p.wait(lambda: not any(found_in(p, STAGED, name) for name in moving), 420, 'the first copies to go', every=5)
        except Failed as e:
            run.note(str(e))
        for name in moving:
            left = found_in(p, STAGED, name)
            run.check(not left, 'the first copy is gone: ' + name, left)
            whole_in(run, OWN, name, want[name], 'the saved copy is whole: ' + name)
        left = staged_kb(p)
        run.check(40 * 1024 <= left <= 42 * 1024, 'only the copy of the changed one takes room in Maglev\'s own folder', '%d KB' % left)
        # Android gives the room back a little after a delete, and not while a process has the file open.
        give_back = lambda: p.sh('sync') is not None and free_bytes(p) - before > 0.9 * 240 * MB
        try:
            p.wait(give_back, 60, 'the space of the first copies', every=5)
        except Failed as e:
            run.note(str(e))
        grown = free_bytes(p) - before
        run.check(grown > 0.9 * 240 * MB, 'the space is free again', '%d MB of 240 MB' % (grown // MB))
        # A new process has only the saved copy to share from, and each peer asks again when it connects anew.
        p.sh('am force-stop ' + PKG)
        got = {name: peers[name].got for name in moving}
        # Not by what is on it: uiautomator reads nothing of a screen on which a running transfer counts.
        p.launch()
        p.wait(lambda: p.front() == PKG, 60, 'Maglev in front')
        for name in moving:
            try:
                p.wait(lambda: peers[name].got > got[name], 150, 'a piece of %s from the phone' % name, every=3)
            except Failed as e:
                run.note(str(e))
            run.check(peers[name].got > got[name] and not peers[name].bad, 'it shares from the saved copy: ' + name,
                      '%d KB, %d wrong' % ((peers[name].got - got[name]) // KB, peers[name].bad))
            whole_in(run, OWN, name, want[name], 'and is still whole after it: ' + name)
        run.check(sha_in(p, OWN, 'on-changed.bin') == theirs, 'the changed copy is left as it is')
        run.check(sha_in(p, STAGED, 'on-changed.bin') == want['on-changed.bin'], 'the first copy of the changed one stays')
        rows = {name: p.row(name=name) for name in size}
        run.check(all(d and torrent_whole(d) for d in rows.values()), 'all three are still whole in the list', {name: brief(d) for name, d in rows.items()})
    finally:
        if p.apk != new_apk:  # what follows tests the new build
            p.adb('uninstall', PKG)
            p.install(new_apk)
            p.apk, p.code = new_apk, None


# ---- the check of a search source

STILL_REFUSES = ' still refuses Maglev after the check. You can search it in the browser.'
FIX = 'Fix sources that need a quick check'
SEARCH_PREFS = 'maglev.search.prefs.v2'
# On after an install. They are real websites, so they are off before the first search.
FIRST_SOURCES = {'archive': 'Internet Archive', 'gutenberg': 'Project Gutenberg', 'knaben': 'Knaben', 'librivox': 'LibriVox', 'nyaa': 'Nyaa', 'yts': 'YTS'}
SITE_TEST = 'ubuntu'  # what Settings asks a source to see whether it answers


class CheckedSource:
    """A made-up search site behind a check, at the address typed for one of Maglev's own sources: only those can have a
    check that Fix opens. It asks everyone for the check. A web page passes it by itself after a few seconds; Maglev's own
    request is refused with or without the pass, unless takes_pass is set. No real check and no real site is involved."""

    def __init__(self, run, id, source, host):
        self.id, self.source = id, source
        self.server = Server(0, host, os.path.join(run.phone.out, 'site-checks.jsonl'))
        self.base = self.server.base
        self.takes_pass = False
        self.passes = self.least = 0  # passes up to least are no good any more
        self.asks = []                # every request: when, whether a web page made it, whether it had a good pass, status, address
        self.server.routes['/'] = self.answer
        self.server.routes['/pass'] = self.passed

    def page_of(self, words):
        words = urllib.parse.quote(words)
        return '/browse/?q=' + words if self.id == 'ext' else '/search/%s/1/' % words

    def know(self, words):
        """The search page for these words. An address the site does not know gets 404."""
        self.server.routes[self.page_of(words).partition('?')[0]] = self.answer

    def answer(self, h, query):
        # A web page says which languages it wants and Maglev's search does not. The User-Agent tells nothing: after a check
        # the search sends the one of the web page, since a real pass is only good with it.
        page = 'Accept-Language' in h.headers
        m = re.search(r'\bcf_clearance=lane-(\d+)', h.headers.get('Cookie') or '')
        good = bool(m and int(m[1]) > self.least)
        let_in = good and (page or self.takes_pass)
        ask = {'t': time.time(), 'page': page, 'pass': good, 'status': 200 if let_in else 403, 'path': h.path, 'agent': h.headers.get('User-Agent')}
        self.asks.append(ask)
        self.server.note(dict(ask, source=self.id))
        if let_in:
            return 200, [HTML, FRESH], self.results(h.path).encode()
        there = json.dumps('/pass?to=' + urllib.parse.quote(h.path, safe=''))
        return 403, [HTML, FRESH, ('cf-mitigated', 'challenge')], (
            '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Just a moment...</title></head><body style="font:20px sans-serif">'
            '<p>A check of the test. It passes by itself.</p><script>setTimeout(function () { location.replace(%s) }, 4000)</script></body></html>' % there).encode()

    def passed(self, h, query):
        self.passes += 1
        to = urllib.parse.parse_qs(query).get('to', ['/'])[0]
        return 303, [('Location', to), FRESH, ('Set-Cookie', 'cf_clearance=lane-%d; Path=/; HttpOnly' % self.passes)], b''

    def results(self, path):
        """One result named after the words, in the shape each source's own page has."""
        words = urllib.parse.unquote(path.partition('?q=')[2] or (path.split('/') + ['', ''])[2])
        name = '%s sample' % words.capitalize()
        if self.id == 'ext':
            table = ('<table class="table search-table"><tr><td><a href="/lane-1/" class="torrent-title-link"><b>%s</b></a><a class="search-magnet-btn" data-id="1"></a>'
                     '<span class="add-block">Size</span> <span>1.5 GB</span><span class="add-block">Seeds</span> <span>12</span>'
                     '<span class="add-block">Leechs</span> <span>3</span></td></tr></table>' % name)
        else:
            table = ('<table><tr><td class="coll-1 name"><a href="/torrent/2/lane/">%s</a></td><td class="coll-2 seeds">11</td><td class="coll-3 leeches">2</td>'
                     '<td class="coll-4 size">1.5 GB</td></tr></table>' % name)
        return '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Lane results</title></head><body>%s</body></html>' % table

    def opened(self, since):
        """How often a web page opened the check since then. A pass loads the page once more, which is no new opening."""
        return sum(a['page'] and not a['pass'] for a in list(self.asks) if a['t'] >= since)

    def loaded(self, since):
        """The addresses web pages asked since then, whatever they got."""
        return [a['path'] for a in list(self.asks) if a['page'] and a['t'] >= since]

    def asked(self, since, with_pass=None):
        """Maglev's own requests since then: all, or only those with a good pass, or without one."""
        return [a for a in list(self.asks) if a['t'] >= since and not a['page'] and with_pass in (None, a['pass'])]

    def told(self, since):
        return ', '.join('%s %s %s%s' % (time.strftime('%H:%M:%S', time.localtime(a['t'])), 'page' if a['page'] else 'search', a['status'], ' with the pass' if a['pass'] else '')
                         for a in list(self.asks) if a['t'] >= since) or 'no request'

    def close(self):
        self.server.httpd.shutdown()
        self.server.httpd.server_close()


def search_prefs(p):
    return stored(p).get(SEARCH_PREFS) or {}


def use_sources(run, sites, on):
    """Maglev newly started, so it remembers no refusal, with these sources on at the addresses of this run and no other
    source on. It reads that back before anything is searched: no real site may ever be asked."""
    p = run.phone
    p.sh('am force-stop ' + PKG)
    p.ready()
    p.action('open', {'route': '/settings/search-providers'})
    prefs = p.wait(lambda: search_prefs(p) if 'enabled' in search_prefs(p) else None, 60, 'saved list of sources')
    for site in sites:
        if prefs['mirrorOverride'].get(site.id) == site.base:
            continue
        field = re.compile('^%s address$' % re.escape(site.source))
        p.action('press', {'button': site.source + ','})
        p.type_into(field, site.base, clear=40)
        p.shot('address of ' + site.source)
        p.tap('Done')
        p.wait(lambda: not p.find(field, field=True), 30, 'end of the page of ' + site.source)
    names = dict(FIRST_SOURCES, **{s.id: s.source for s in sites})
    want = {s.id for s in on}
    for id in sorted(want ^ set(prefs['enabled'])):
        if id not in names:
            raise Failed('the source %s is on, and this script does not know its name to turn it off' % id)
        p.action('press', {'button': 'Use %s for search' % names[id]})
    time.sleep(1)
    prefs = search_prefs(p)
    here = {s.id: prefs['mirrorOverride'].get(s.id) for s in sites}
    if set(prefs['enabled']) != want or here != {s.id: s.base for s in sites}:
        raise Failed('nothing was searched, since the sources are not those of this run: on %s, addresses %s' % (prefs['enabled'], here))


def search_words(run, sites, words):
    """Searches for the words, and gives the moment before."""
    for site in sites:
        site.know(words)
    since = time.time()
    run.phone.action('open', {'route': '/search', 'params': {'q': words}})
    for site in sites:
        run.phone.wait(lambda: site.asked(since), 60, 'search at ' + site.source)
    return since


def tap_fix(run, sites):
    """Taps Fix once and waits until every check it opens has been passed and its source asked again. Gives the moment before."""
    p = run.phone
    p.see(FIX, 60)
    since = time.time()
    p.tap(FIX)
    for site in sites:
        p.wait(lambda: site.opened(since), 60, 'check of ' + site.source, every=0.3)
        picture(run, 'af-check-' + site.id, 'the check of %s in Maglev, a page of the test' % site.source, settle=1)
        p.wait(lambda: site.asked(since, True), 60, 'search with the pass at ' + site.source, every=0.3)
    return since


def refusal_shows(run, sites, when):
    """The line and the button of each source that still refuses, and no Fix beside them."""
    p = run.phone
    for site in sites:
        p.see(re.compile(re.escape(site.source + STILL_REFUSES)), 60)
        run.check(p.offered('Open ' + site.source, 20), '%s: the line about %s has the button Open %s' % (when, site.source, site.source))
    nodes = p.wait(p.nodes, 60, 'readable screen')
    run.check(not p.find(FIX, nodes), when + ': Fix is not offered')


def nothing_for_a_minute(run, sites, since, when):
    """After the refusal nothing goes on by itself: no check opens again and no source is asked again."""
    before = {s.id: len(s.asks) for s in sites}
    time.sleep(60)
    for site in sites:
        run.check(site.opened(since) == 1, '%s: one tap on Fix opened the check of %s once' % (when, site.source), site.told(since))
        run.check(len(site.asked(since)) == 1, '%s: %s was asked once more after its check' % (when, site.source), site.told(since))
        run.check(len(site.asks) == before[site.id], '%s: nothing asks %s in the minute after' % (when, site.source), site.told(since))


def both_themes(run, name, text):
    p = run.phone
    for mode, word in (('light', 'light'), ('oled', 'dark')):
        p.action('set_setting', {'key': 'appearance.mode', 'value': mode})
        picture(run, '%s-%s' % (name, word), '%s, %s theme' % (text, word), settle=2)


def front_tab(p):
    """The address of the browser's tab in front, as Maglev saved it, or None."""
    saved = pages_and_tabs(p)
    active = str(saved['active'][0][0]) if saved['active'] else None
    return next((tab[1] for tab in saved['tabs'] if str(tab[0]) == active), None)


def opens_in_browser(run, site, path):
    """Taps the button under the line. The browser may already hold the pass of the check: then the page comes at once."""
    p, since = run.phone, time.time()
    p.tap('Open ' + site.source)
    p.wait(lambda: site.loaded(since), 60, 'page of %s in the browser' % site.source)
    p.wait(lambda: 'brows' in route_of(p), 30, 'browser in front')
    time.sleep(6)
    # A browser that was open before loads the page of its old tab again, at the same moment: the tab in front tells.
    front = front_tab(p)
    run.check(path in site.loaded(since) and front == site.base + path, 'Open %s opens %s in the browser' % (site.source, path),
              'in front: %s; %s' % (front, site.told(since)))
    run.check(len(site.loaded(since)) <= 2 and not site.asked(since), 'the browser stays on the page of %s' % site.source, site.told(since))
    picture(run, 'af-browser' + ('' if '?' in path else '-settings'), '%s in the browser, a page of the test' % site.source)


def one_source_refuses(run, sites):
    p, site = run.phone, sites[0]
    site.takes_pass = False
    use_sources(run, sites, [site])
    first = search_words(run, [site], 'lane alpha')
    p.see(FIX, 60)
    run.check(not site.opened(first), 'no check opens before Fix is tapped', site.told(first))
    since = tap_fix(run, [site])
    refusal_shows(run, [site], 'after the refusal')
    both_themes(run, 'af-refused', 'the line after a source refused Maglev right after its check')
    nothing_for_a_minute(run, [site], since, 'one source')
    again = search_words(run, [site], 'lane beta')
    refusal_shows(run, [site], 'with other words')
    run.check(not site.opened(again), 'other words open no check', site.told(again))
    opens_in_browser(run, site, site.page_of('lane beta'))


def two_sources_refuse(run, sites):
    for site in sites:
        site.takes_pass = False
    use_sources(run, sites, sites)
    search_words(run, sites, 'lane gamma')
    run.phone.see('2 sources need a quick check', 60)
    since = tap_fix(run, sites)
    refusal_shows(run, sites, 'two sources')
    both_themes(run, 'af-two-refused', 'the lines after two sources refused Maglev right after their checks')
    nothing_for_a_minute(run, sites, since, 'two sources')


def check_in_settings(run, sites):
    """The mark in Settings goes when the source answers, not when its check was passed."""
    p, site = run.phone, sites[0]
    ask = 'Open %s once to pass its check' % site.source
    marked = lambda: site.id in search_prefs(p)['needsCheck']
    site.know(SITE_TEST)
    site.takes_pass, site.least = False, site.passes
    use_sources(run, sites, [site])
    if not marked():
        search_words(run, [site], 'lane delta')
        p.wait(marked, 60, 'mark of ' + site.source)
    for takes in (False, True):
        site.takes_pass = takes
        p.sh('am force-stop ' + PKG)
        p.ready()
        p.action('open', {'route': '/settings/search-providers'})
        since = time.time()
        p.tap(ask)
        p.wait(lambda: site.asked(since, True), 60, 'question to %s after its check' % site.source, every=0.3)
        if takes:
            p.wait(lambda: not marked(), 30, 'end of the mark of ' + site.source)
            try:  # On comes after the settings of search, below the edge of the screen
                row = p.scroll_to(re.compile('^%s, priority ' % re.escape(site.source)), PKG)
            except Failed:
                row = None
            run.check(row, 'in Settings: the source is under On once it answered')
        else:
            p.see(re.compile(re.escape(site.source + STILL_REFUSES)), 60)
            run.check(marked(), 'in Settings: the mark stays while the source refuses')
            run.check(not p.find(ask, p.wait(p.nodes, 60, 'readable screen')), 'in Settings: the check is not offered again after the refusal')
            both_themes(run, 'af-settings-refused', 'a source in Settings that refused Maglev right after its check')
        run.check(site.opened(since) == 1 and len(site.asked(since)) == 1, 'in Settings: one tap opens the check once and asks the source once', site.told(since))
        if not takes:
            opens_in_browser(run, site, '/')


def source_takes_the_pass(run, sites):
    p, site = run.phone, sites[0]
    site.takes_pass, site.least = True, site.passes  # whatever pass Maglev still has is no good any more
    use_sources(run, sites, [site])
    search_words(run, [site], 'lane epsilon')
    since = tap_fix(run, [site])
    run.check(p.offered(re.compile('^Lane epsilon sample'), 60), 'a source that takes the pass shows its results')
    picture(run, 'af-results', 'the results after a check that helped')
    nodes = p.wait(p.nodes, 60, 'readable screen')
    run.check(not p.find(FIX, nodes) and not p.find(re.compile(re.escape(STILL_REFUSES)), nodes), 'after the results neither Fix nor the line about a refusal shows')
    run.check(site.opened(since) == 1, 'a check that helps opens once too', site.told(since))


def source_checks(run):
    """Search sources behind a check: one tap opens each once, a source that still refuses says so and opens in the browser"""
    p = run.phone
    if not p.build_says(STILL_REFUSES):
        raise Skipped('this build does not stop at a source that refuses after its check')
    if no_webview(p):
        raise Skipped('this Android has no WebView, so no check can be opened')
    # Two hosts, since cookies and passes belong to a host and not to its port. adb carries the second one.
    sites = [CheckedSource(run, 'ext', 'Ext', '10.0.2.2'), CheckedSource(run, 'x1337', '1337x', '127.0.0.1')]
    port = 'tcp:' + sites[1].base.rsplit(':', 1)[1]
    p.adb('reverse', port, port)
    try:
        for name, work in (('one source refuses', one_source_refuses), ('two sources refuse', two_sources_refuse), ('the check in Settings', check_in_settings),
                           ('a source that takes the pass', source_takes_the_pass)):
            run.part(name, work, sites)
    finally:
        p.adb('reverse', '--remove', port)
        p.sh('am force-stop ' + PKG)
        for site in sites:
            site.close()


# ---- all files access, since 1.8

ALL_FILES_NOTICE = 'Maglev needs access to all files'
ALL_FILES_SETTINGS = 'com.android.settings'
OPEN_SETTINGS = 'Open settings'


def asked_for_all_files(run, rule):
    """The page is up, and nothing on it passes it."""
    p = run.phone
    p.see(ALL_FILES, 90)
    nodes = p.nodes() or []
    run.check(any(n.id == ALL_FILES_ID for n in nodes) and not any(p.find(skip, nodes) for skip in ('Skip', 'Skip setup')), rule,
              [n.text or n.desc for n in nodes if n.package == PKG and (n.text or n.desc)])


def open_android_page(p):
    p.tap(OPEN_SETTINGS)
    p.wait(lambda: p.front() == ALL_FILES_SETTINGS, 30, "Android's page for all files access")


def back_to_maglev(p):
    p.sh('input keyevent 4')
    p.wait(lambda: p.front() == PKG, 20, 'Maglev in front again')


def give_and_return(run):
    """What a person does: Android's page, the switch, Back."""
    p = run.phone
    pid = p.pid()
    open_android_page(p)
    p.all_files()
    back_to_maglev(p)
    run.check(pid and p.pid() == pid, 'giving the access does not end Maglev', '%s, then %s' % (pid, p.pid()))


def take_all_files(p):
    """Takes the access away. Android ends a running Maglev for that; gives the process it ended, or ''."""
    pid = p.pid()
    p.all_files(False)
    p.step('all files access taken away')
    if pid:
        try:
            p.wait(lambda: p.pid() != pid, 20, 'end of Maglev', every=0.5)
        except Failed as e:
            p.step('%s: process %s lives on' % (e, pid))
    return pid


def bad_exits(said, since):
    """Of "dumpsys activity exit-info", the ends since then that were a crash (4), a native crash (5) or a hang (6).
    Android ending the process for the access that was taken away is none of these."""
    found = []
    for block in re.split(r'ApplicationExitInfo #\d+:', said)[1:]:
        at, reason = re.search(r'timestamp=(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)', block), re.search(r'\breason=(\d+)[^\n]*?(?= subreason|$)', block, re.M)
        if at and reason and at[1] >= since and reason[1] in ('4', '5', '6'):
            found.append('%s %s' % (at[1], reason[0]))
    return found


def without_a_crash(run, what, work, *args):
    """Runs one case, and fails it on any crash or hang of Maglev meanwhile, as the log and Android's own record say."""
    p = run.phone
    log_from, since = os.path.getsize(p.logcat_path), p.sh("date '+%Y-%m-%d %H:%M:%S'").strip()
    try:
        work(run, *args)
    finally:
        crashes = p.crashes_since(log_from)
        run.check(not crashes, what + ': no crash, hang or tombstone in the log', ' | '.join(crashes[:3]))
        if p.api >= 30:
            ends = bad_exits(p.sh('dumpsys activity exit-info ' + PKG), since)
            run.check(not ends, what + ': Android records no crash and no hang', ' | '.join(ends[:3]))


def maglev_notices(p):
    """(title, text) of each notification of Maglev that is up."""
    found = []
    for record in p.sh('dumpsys notification --noredact').split('NotificationRecord(')[1:]:
        if 'pkg=%s ' % PKG in record.split('\n', 1)[0]:
            title, text = (re.search(r'android\.%s=\w*String \((.*)\)\s*$' % key, record, re.M) for key in ('title', 'text'))
            found.append((title[1] if title else '', text[1] if text else ''))
    return found


def after_android_ended_it(run, name):
    """What is left after Android ended Maglev while a download ran. Written down, never judged."""
    p = run.phone
    start, back = time.monotonic(), None
    while time.monotonic() < start + 90 and back is None:
        if p.pid():
            back = int(time.monotonic() - start)
        else:
            time.sleep(3)
    if back is not None:
        time.sleep(5)  # a service that came back needs a moment for its notification
    services = [line.strip() for line in p.sh('dumpsys activity services ' + PKG).split('\n') if 'ServiceRecord{' in line or 'isForeground=' in line]
    notices = maglev_notices(p)
    said = '%s: %s; services %s; notifications %s' % (name, 'the process is back after %d s' % back if back is not None else 'no process for 90 s',
                                                     services or 'none', notices or 'none')
    run.note(said)
    with open(os.path.join(p.out, 'aq-after-the-end.txt'), 'a') as f:
        f.write(said + '\n')
    p.sh('cmd statusbar expand-notifications')
    picture(run, 'aq-shade-' + name, 'notifications after Android ended Maglev, ' + name, settle=2)
    p.sh('cmd statusbar collapse')


def tap_maglev_notice(run):
    """Taps Maglev's notification in the shade, the one about the access if there is one. False when there is none."""
    p = run.phone
    notices = maglev_notices(p)
    if not notices:
        return False
    said = [n for n in notices if ALL_FILES_NOTICE in n]
    run.check(said, 'the notification says that Maglev needs access to all files', notices)
    title = (said or notices)[0][0]
    p.sh('cmd statusbar expand-notifications')
    try:
        node = p.wait(lambda: p.find(exactly(title), package=None), 15, 'notification %r in the shade' % title)
        p.sh('input tap %d %d' % node.middle)
        p.step('tapped the notification %r' % title)
    except Failed as e:
        run.note(str(e))
        p.sh('cmd statusbar collapse')
        return False
    return True


def start_link_download(run, name):
    p = run.phone
    # Slow enough to be far from done after the 90 seconds of looking and the steps around them.
    f = run.server.add('lane-aq-%s.bin' % name, 40 * MB, rate=100 * KB)
    p.add_link(run.server.url(f))
    run.sent(f, 2 * MB, 90)

    def finish():
        f.rate = 6 * MB
        p.wait_row(lambda d: d['state'] == 'finished', 180, 'finished ' + f.name, name=f.name)
        run.check_file(f)
    return finish


def start_torrent_download(run, name):
    p, s = run.phone, run.server
    body = file_bytes('lane-aq-torrent', 0, 24 * MB)
    f = Served('lane-aq-torrent.bin', len(body), data=body)
    seeder = Seeder(torrent_info(f.name, body, True), body, 100 * KB)
    s.pages['/announce-aq'] = ('text/plain', bencode({'interval': 60, 'peers': seeder.peers(urllib.parse.urlsplit(s.base).hostname)}))
    s.pages['/t/lane-aq.torrent'] = ('application/x-bittorrent', torrent(f.name, body, [s.base + '/announce-aq'], private=True))
    p.action('add_torrent', {'source': s.base + '/t/lane-aq.torrent', 'anyway': True})
    row = p.wait_row(lambda d: True, 40, 'torrent in the list', name=f.name)
    try:
        p.wait_row(lambda d: (d['progressBytes'] or 0) >= 2 * MB, 120, 'torrent under way', id=row['id'])
    except Failed as e:
        raise Skipped('the lane\'s peer never got through: %s' % e)

    def finish():
        seeder.rate = 0
        # By its id: a torrent that could not be loaded has no name, and would look as if it had left the list.
        done = p.wait_row(lambda d: d['progressBytes'] == f.size, 240, 'whole torrent', id=row['id'])
        run.check(done.get('name') == f.name, name + ': the torrent has its name in the list', done.get('name'))
        run.check_file(f)
    return finish


def hold_still(p):
    """Pauses what runs, and gives the ids: uiautomator reads nothing of a screen on which a running download counts, and a
    page that is long gone would then look as if it had stayed."""
    def in_state(*states):
        return [d['id'] for d in p.rows() if str(d.get('state')).lower() in states]
    try:
        # What waited for the access starts by itself within about ten seconds. Pausing it before that would find nothing.
        running = p.wait(lambda: in_state('downloading', 'seeding'), 60, 'download that goes on by itself')
    except Failed as e:
        p.step(str(e))
        return []
    for row in running:
        p.action('transfer', {'id': row, 'op': 'pause'}, must=False)
    try:
        p.wait(lambda: not set(running) - set(in_state('paused', 'finished')), 20, 'pause of what ran')
    except Failed as e:
        p.step(str(e))
    return running


def read_screen(p):
    """What is on the screen now. A screen that can't be read is never taken for one without what is looked for."""
    return p.wait(p.nodes, 60, 'screen that uiautomator can read')


def taken_while_downloading(run, name, start, state, way):
    """state: where Maglev is when the access goes: 'behind' another app, in 'front', or with Android's page 'over' it.
    way: how it is opened again: 'icon', 'share' or 'notification'."""
    p = run.phone
    p.clear()
    p.ready()
    finish = start(run, name)
    if state == 'behind':
        p.sh('input keyevent KEYCODE_HOME')
    elif state == 'over':
        p.sh('am start -a android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION -d package:' + PKG)
        p.wait(lambda: p.front() == ALL_FILES_SETTINGS, 30, "Android's page over Maglev")
    else:
        # Not by what is on it: uiautomator reads nothing of a screen while a running download counts on it.
        p.wait(lambda: p.front() == PKG, 20, 'Maglev in front')
    time.sleep(2)
    run.check(take_all_files(p), name + ': Maglev was running when the access was taken away')
    after_android_ended_it(run, name)
    shared = None
    if way == 'notification' and not tap_maglev_notice(run):
        run.note('%s: no notification to tap, so the icon was used' % name)
        way = 'icon'
    if way == 'share':
        shared = run.server.add('lane-aq-%s-shared.bin' % name, MB)
        p.share(run.server.url(shared))
    elif way == 'icon':
        p.launch()
    asked_for_all_files(run, '%s: opened by %s, it asks again' % (name, way))
    give_and_return(run)
    held = hold_still(p)
    if shared:
        opened = p.offered(re.compile(re.escape(shared.name)), 40)
        p.shot(name + ' shared link')
        run.check(opened, name + ': what was shared opens after the access is given')
    p.action('open', {'route': '/'}, must=False)
    p.see('Transfers', 60)
    run.check(not p.find(ALL_FILES, read_screen(p)), name + ': the question is gone once the access is given')
    p.shot(name + ' after the access is given')
    for row in held:
        p.action('transfer', {'id': row, 'op': 'resume'}, must=False)
    finish()


def copy_to_a_picked_folder(run):
    raise Skipped('no helper of this script makes Maglev copy a download into a picked folder')


def all_files_on_a_fresh_install(run):
    p = run.phone
    p.clear(access=False)
    p.launch()
    p.see('Get started', 120)
    p.tap('Get started')
    if p.api >= 33:
        p.see('Know when it is done')
        p.tap('Allow')
        p.allow()
    asked_for_all_files(run, 'setup asks before the folder step')
    open_android_page(p)
    back_to_maglev(p)
    run.check(p.offered(ALL_FILES_OFF, 20), 'back without the access, it says so')
    asked_for_all_files(run, 'back without the access, setup does not go on')
    # Back in the setup goes to the step before, and from there the question comes again.
    p.sh('input keyevent 4')
    p.see('Know when it is done' if p.api >= 33 else 'Get started', 20)
    p.tap('Allow' if p.api >= 33 else 'Get started')
    asked_for_all_files(run, 'on from the step before, it asks again')
    p.sh('input keyevent KEYCODE_HOME')
    p.wait(lambda: p.front() != PKG, 15, 'Home to leave Maglev')
    p.launch()
    asked_for_all_files(run, 'opened again after Home, it asks again')
    give_and_return(run)
    p.see('Download folder', 40)
    run.check(True, 'with the access the folder step comes without a tap')
    setup_from_folder(run, False)


def share_while_it_is_off(run, how):
    p = run.phone
    p.clear()
    p.ready()
    f = run.server.add('lane-aq-share-%s.bin' % how, MB)
    take_all_files(p)
    if how == 'card':
        hand_over(p, CARD, '-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT', run.server.url(f))
    else:
        p.share(run.server.url(f))
    asked_for_all_files(run, 'a shared link (%s) brings up the question' % how)
    if how == 'killed':
        p.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        p.kill()
        p.all_files()
        p.launch()
    else:
        give_and_return(run)
    run.check(p.offered(re.compile(re.escape(f.name)), 60), 'the shared link (%s) opens after the access is given' % how)
    if how != 'card':
        run.check(p.offered(START, 20), 'on the Add a link screen (%s)' % how)


def all_files_after_update(run):
    p = run.phone
    if not p.old_apk:
        raise Skipped('no old_run_id, so there is no Maglev 1.7 to update from')
    new_apk = p.apk
    try:
        p.adb('uninstall', PKG)
        p.apk = p.code = None
        p.install(p.old_apk, access=False)
        old = package_facts(p)
        run.check(old['versionName'].startswith('1.7'), 'the old build is Maglev 1.7', old)
        p.sh('rm -f %s/lane-aq-old*' % SAVE_DIR)
        p.ready()
        f = run.server.add('lane-aq-old.bin', MB)
        add_by_action(run, f)
        before = p.wait_row(lambda d: d['state'] == 'finished', 90, 'finished ' + f.name, name=f.name)
        p.sh('input keyevent KEYCODE_HOME')
        time.sleep(3)
        p.install(new_apk, access=False)
        p.apk = new_apk
        p.launch()
        if p.api >= 30:
            asked_for_all_files(run, 'the first start after the update asks')
            give_and_return(run)
        p.see('Transfers', 90)
        run.check(not p.find(ALL_FILES), 'then the app is there, without the question')
        now = p.wait_row(lambda d: True, 60, f.name + ' after the update', name=f.name)
        run.check((now['id'], now['state']) == (before['id'], before['state']), 'the old list is there', '%s, then %s' % (brief(before), brief(now)))
    finally:
        if p.apk != new_apk:  # the parts and scenarios that follow test the new build
            p.adb('uninstall', PKG)
            p.install(new_apk)
            p.apk, p.code = new_apk, None


def button_in_reach(run, name, text):
    """A picture of the page as it comes, and Open settings whole on the screen, scrolled to if it has to be, and working."""
    p = run.phone
    asked_for_all_files(run, text + ': the page')
    picture(run, name, 'the page about all files, ' + text, settle=2)
    wide, high, dp = screen_of(p)
    for turns in range(6):
        node = p.find(OPEN_SETTINGS)
        whole = node and node.box[3] <= high and node.box[3] - node.box[1] >= 43 * dp
        if whole:
            break
        p.sh('input swipe %d %d %d %d 400' % (wide // 2, high * 7 // 10, wide // 2, high * 3 // 10))
        time.sleep(1)
    run.check(whole, text + ': Open settings can be reached', node and node.box)
    if whole and turns:
        picture(run, name + '-scrolled', 'the same page, scrolled to the button, ' + text)
    open_android_page(p)
    back_to_maglev(p)


def all_files_pictures(run):
    p = run.phone

    def locked_in(mode):
        p.clear()
        p.ready()
        p.action('set_setting', {'key': 'appearance.mode', 'value': mode})
        time.sleep(2)
        take_all_files(p)
        p.launch()
    try:
        locked_in('oled')
        button_in_reach(run, 'aq-1-dark', 'dark')
        p.sh('settings put system font_scale 2.0')
        p.sh('am force-stop ' + PKG)
        p.launch()
        button_in_reach(run, 'aq-3-large-text', 'text at 200 percent')
        p.sh('settings put system font_scale 1.0')
        if p.api >= 36:  # before that a phone screen keeps Maglev portrait
            p.sh('wm size 1920x1200')
            p.sh('wm density 320')
            p.sh('am force-stop ' + PKG)
            p.launch()
            button_in_reach(run, 'aq-4-landscape', 'landscape')
        else:
            run.note('Maglev is portrait only on this Android, so there is no landscape to look at')
        p.sh('wm density reset')
        p.sh('wm size reset')
        locked_in('light')
        button_in_reach(run, 'aq-2-light', 'light')
    finally:
        p.sh('settings put system font_scale 1.0')
        p.sh('wm density reset')
        p.sh('wm size reset')
        p.sh('am force-stop ' + PKG)


def never_asked(run):
    p = run.phone
    p.clear()
    p.launch()
    p.see('Get started', 120)
    walk_setup(run, False)  # fails if the page comes up
    f = run.server.add('lane-aq-never.bin', MB)
    p.share(run.server.url(f))
    p.see(START, 60)
    run.check(not p.find(ALL_FILES), 'Android %d is never asked for all files access, in setup or for a shared link' % p.api)


def all_files_access(run):
    """All files access: asked in setup, after it is taken away and after the update from 1.7, and nothing crashes"""
    p = run.phone
    if not p.build_says(ALL_FILES):
        raise Skipped('this build does not ask for all files access')
    if 'android.permission.MANAGE_EXTERNAL_STORAGE' not in p.sh('dumpsys package ' + PKG):
        raise Skipped('this build does not declare all files access')
    if p.api < 30:
        run.part('never asked', without_a_crash, 'never asked', never_asked)
        run.part('update from 1.7', without_a_crash, 'update from 1.7', all_files_after_update)
        return
    run.part('fresh install', without_a_crash, 'fresh install', all_files_on_a_fresh_install)
    for how in ('plain', 'killed', 'card'):
        run.part('share, ' + how, without_a_crash, 'share, ' + how, share_while_it_is_off, how)
    # Each state Maglev can be in when the access goes, and each way back, at least once.
    for name, start, state, way in (('torrent', start_torrent_download, 'behind', 'notification'), ('link', start_link_download, 'behind', 'share'),
                                    ('in-front', start_link_download, 'front', 'icon'), ('settings-over', start_link_download, 'over', 'notification')):
        run.part('taken away, ' + name, without_a_crash, name, taken_while_downloading, name, start, state, way)
    run.part('copy into a picked folder', copy_to_a_picked_folder)
    run.part('update from 1.7', without_a_crash, 'update from 1.7', all_files_after_update)
    run.part('pictures', without_a_crash, 'pictures', all_files_pictures)


SCENARIOS = {'1c': one_copy, 'a': first_run, 'b': pause_kill_resume, 'c': start_over_ignoring_ranges, 'd': keep_both, 'e': reboot_in_the_middle,
             'f': open_folder, 'g': sd_card, 'h': large_text, 'i': browser_media, 'j': private_trackers, 'k': pictures,
             'l': tab_names, 'm': files_list, 'n': links_with_a_space, 'o': five_hundred, 'p': video_pages,
             'q': link_hand_offs, 'r': update_from_old, 's': found_button,
             't': pages_and_apps, 'u': cookies_and_sign_ins, 'v': continue_after_a_check, 'w': failed_add, 'x': saving_and_filling, 'y': saved_passwords_page, 'z': nothing_leaks, 'c2': post_pictures,
             'aa': boost_and_heat, 'ab': ad_blocking, 'ac': filter_lists, 'ad': lists_after_update, 'ae': links_while_adding, 'af': source_checks,
             'aq': all_files_access}
# They take the new build off the phone first, so each runs alone, and only with an old APK.
ALONE = ('r', 'ad')
# Minutes a scenario can take beyond the 14 that are left after --minutes. It has to start that much sooner, or first.
LONGER = {'1c': 16, 'ab': 14, 'ac': 12, 'ad': 12, 'ae': 10, 'af': 8, 'aq': 24, 'o': 24, 's': 16, 't': 8, 'u': 12, 'v': 12, 'x': 20, 'y': 20, 'z': 18}


def in_order(ids):
    """Each scenario once. The pages that play a video belong to i and k too, and they always come last: an emulator can
    go down on them, and then everything else has its result."""
    ids = list(dict.fromkeys(ids))
    return [i for i in ids if i != 'p'] + (['p'] if {'i', 'k', 'p'} & set(ids) else [])


# ---- running them

def run_all(phone, server, ids, out, end_by, apk):
    results = {'api': None, 'image': None, 'scenarios': []}
    path = os.path.join(out, 'results.json')

    def save():
        # After every scenario, so a job that runs out of time still says what passed.
        with open(path, 'w') as f:
            json.dump(results, f, indent=1)
    save()
    try:
        phone.set_up(apk)
    except Failed as e:
        results['setup'] = str(e)
        save()
        return False
    results['api'], results['image'] = phone.api, phone.sh('getprop ro.build.fingerprint').strip()
    gone = None
    # All of them from the start: a run that is stopped from outside must not look like one that had nothing left to do.
    results['scenarios'] = [{'id': key, 'title': SCENARIOS[key].__doc__, 'status': 'not run', 'seconds': 0, 'checks': [], 'notes': ['the run ended before it']} for key in ids]
    save()
    for n, entry in enumerate(results['scenarios']):
        key = entry['id']
        work = SCENARIOS[key]
        if gone:
            entry.update(status='not run', notes=[gone])
            save()
            continue
        if time.monotonic() > end_by - (LONGER.get(key, 0) * 60 if n else 0):
            entry.update(status='skipped', notes=['out of time, not run'])
            save()
            continue
        entry.update(status='cut off', notes=['the run ended in the middle of it'])
        save()
        print('==', key, work.__doc__, flush=True)
        run, phone.steps, t0 = Run(phone, server), [], time.monotonic()
        log_from = os.path.getsize(phone.logcat_path)
        skipped = False
        try:
            try:
                phone.fresh()
                work(run)
            except (Skipped, Lost):
                raise
            except Exception as e:  # one broken scenario must not lose the others
                run.broke('scenario ' + key, e)
        except Skipped as e:
            skipped = True
            run.note(str(e))
        except Lost as e:
            gone = str(e)
            run.note(gone)
        crashes = phone.crashes_since(log_from)
        if phone.log_since(log_from, 'growth limit 16777216'):
            # Now and then Android 10 starts its apps' parent process before the emulator hands over the memory setting.
            # Every app then gets 16 MB, less than on any phone, and crashes for that alone: run it on a fresh emulator.
            gone = 'this emulator started without its memory setting, so every app got 16 MB only'
            run.note('%s; it says nothing about Maglev. Failed on it: %s; crashes: %d' % (gone, [c for c in run.checks if not c['ok']], len(crashes)))
            run.checks, crashes = [], []
        if phone.log_since(log_from, 'signal 35 (<debuggerd signal>)'):
            run.note('Android wrote a dump of a process that lives on (signal 35: a file closed by code that does not own it); logcat.txt has it')
        used = phone.most_memory_since(log_from)
        if used:
            run.note('at most %d MB of Java memory in use' % used)
        run.check(not crashes, 'no crash and no hang', ' | '.join(crashes[:3]))
        if not gone and any('ANR in' in line for line in crashes):
            run.note('%d files of Android\'s record of the hang are in anr-%s' % (phone.save_hang(key), key))
        entry['lost'] = bool(gone)
        entry.update(status='fail' if not all(c['ok'] for c in run.checks) else 'emulator lost' if gone else 'skipped' if skipped else 'part skipped' if run.left_out else 'pass', seconds=round(time.monotonic() - t0),
                     checks=run.checks, notes=run.notes, steps=phone.steps)
        print('==', key, entry['status'], '%d s' % entry['seconds'], flush=True)
        save()
    # A scenario that ran out of time, or whose emulator went away, is no pass; one this Android can't do is.
    return all(map(good, results['scenarios']))


def good(entry):
    """It passed, or what is missing can't be done on this Android. One that was never started has no checks."""
    return entry['status'] in ('pass', 'part skipped') or (entry['status'] == 'skipped' and bool(entry['checks']))


def lost_ids(path):
    """The scenarios to run once more on a fresh emulator: the one the emulator went away in, and those never started."""
    try:
        with open(path) as f:
            return [e['id'] for e in json.load(f)['scenarios'] if e.get('lost') or e['status'] == 'not run']
    except (OSError, ValueError, KeyError):
        return []


def verdict(paths):
    """True when every scenario passed, or can't be done on this Android. A second run counts for a scenario the emulator
    went away in, but never undoes a check that failed before that."""
    last, failed = {}, False
    for path in paths:
        try:
            with open(path) as f:
                r = json.load(f)
        except (OSError, ValueError):
            continue
        failed = failed or any(e['status'] == 'fail' for e in r['scenarios'])
        last.update({e['id']: e for e in r['scenarios']})
    return bool(last) and not failed and all(map(good, last.values()))


def summary(path):
    try:
        with open(path) as f:
            r = json.load(f)
    except (OSError, ValueError):
        return 'No results: the emulator did not start or the script did not run.\n'
    cell = lambda s: str(s).replace('|', '\\|').replace('\n', ' ')[:300]
    lines = ['### Android API %s' % r.get('api'), '']
    if r.get('setup'):
        return '\n'.join(lines + ['Set-up failed: ' + cell(r['setup']), ''])
    lines += ['| Scenario | Result | Time | What failed, and notes |', '| --- | --- | --- | --- |']
    for e in r['scenarios']:
        bad = ['%s (%s)' % (c['rule'], c['detail']) for c in e['checks'] if not c['ok']] + e['notes']
        lines.append('| %s. %s | %s | %d s | %s |' % (e['id'], cell(e['title']), e['status'], e['seconds'], cell('; '.join(bad))))
    return '\n'.join(lines + [''])


def main():
    ap = argparse.ArgumentParser(description='Maglev on a GitHub emulator')
    sub = ap.add_subparsers(dest='what', required=True)
    r = sub.add_parser('run')
    r.add_argument('--apk')
    r.add_argument('--old-apk', help='Maglev 1.7 as %s, for the scenarios %s' % (PKG, ' and '.join(ALONE)))
    r.add_argument('--scenarios', default=','.join(k for k in SCENARIOS if k not in ALONE))
    r.add_argument('--out', default='lane-out')
    r.add_argument('--port', type=int, default=8799)
    r.add_argument('--minutes', type=int, default=36, help='start no scenario after this many minutes')
    s = sub.add_parser('summary')
    s.add_argument('--results', required=True)
    for name, about in (('lost', 'print the scenarios an emulator went away in'), ('verdict', 'exit 0 when all of them passed')):
        sub.add_parser(name, help=about).add_argument('--results', required=True, nargs='+')
    args = ap.parse_args()
    if args.what == 'lost':
        print(','.join(lost_ids(args.results[0])))
        return 0
    if args.what == 'verdict':
        return 0 if verdict(args.results) else 1
    if args.what == 'summary':
        print(summary(args.results))
        return 0
    ids = in_order(i for i in re.split(r'[\s,]+', args.scenarios.lower()) if i)
    unknown = [i for i in ids if i not in SCENARIOS]
    if unknown or not ids:
        raise SystemExit('Unknown scenarios %s; there are %s' % (unknown, ', '.join(SCENARIOS)))
    if set(ALONE) & set(ids) and (len(ids) > 1 or not args.old_apk or not args.apk):
        raise SystemExit('Scenarios %s run alone, with --apk and --old-apk' % ' and '.join(ALONE))
    os.makedirs(args.out, exist_ok=True)
    server = Server(args.port, '10.0.2.2', os.path.join(args.out, 'server.jsonl'))
    phone = Phone(args.out)
    phone.old_apk = args.old_apk
    try:
        return 0 if run_all(phone, server, ids, args.out, time.monotonic() + args.minutes * 60, args.apk) else 1
    finally:
        if phone.logcat:
            phone.logcat.kill()


if __name__ == '__main__':
    sys.exit(main())
