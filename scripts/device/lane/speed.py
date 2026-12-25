#!/usr/bin/env python3
"""Times Maglev 1.7 against a newer build on one GitHub emulator, the same way for both.

    speed.py run --old-apk 1.7.apk --new-apk new.apk --part ui|pages|downloads --out speed-out
    speed.py report --out speed-report speed-ui/speed.json speed-pages/speed.json speed-downloads/speed.json

Both builds are com.maglev.pr, so they cannot be installed side by side: every round takes the app off, installs one
build, compiles it in full, measures it, and does the same with the other. The order swaps each round, so a runner that
gets slower over time does not count against one build; an even number of rounds puts each build first equally often.
ui is cold start, taps, scrolling and typing; pages is how long a page takes from the tap to its text; downloads is files
and streams from a server in this process, with the SHA-256 of every saved file.

A number from an emulator in the cloud says how the two builds compare there. It is not what a phone does.
"""
import argparse, collections, hashlib, json, os, re, shlex, socket, statistics, sys, threading, time, traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# The job starts Python isolated (-I), which leaves the script's own folder off the path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lane  # noqa: E402
from lane import KB, MB, PKG, MAIN, SAVE_DIR, Failed, Lost  # noqa: E402

OLD, NEW = '1.7', '1.8'
SLOW, VERY_SLOW = 16.7, 50.0  # ms: a frame over these missed one refresh at 60 Hz, or three
# s without a frame that ends the burst a tap started. Longer than half a cursor blink, and shorter than the second or so a
# new page stands still before Android fades its scroll bar out: that fade is not the app at work.
GAP = 0.7
MIN_ROUNDS_FOR_A_VERDICT = 3
TABS = ('Search', 'Browser', 'Feeds', 'Assistant', 'Settings', 'Transfers')
FILES_ON_PAGE = (300, 1000)
PAGES = ('Appearance', 'Notifications', 'Adding and finishing', 'Storage')
FIELD = re.compile('^(Link|Paste a link)$')

# ---- pages, from the tap that opens them to a text on them
PAGE_REPEATS = 2  # times a page is opened in a new process in every round, each followed by a second opening
PAGE_SECONDS = 6  # how long pictures are taken after the tap
PAGE_LINK, PAGE_TORRENT, PAGE_FILE = 'lane-page.bin', 'lane-page-torrent', 'lane-first-file.bin'
# The rows of Settings and the text to wait for. A page that ends below the screen shows a later text of its list, and the
# name of the measurement says which one it was. Updates has no switch for the app's own updates in these builds, because
# they are not signed with the release key, so its text is the switch for the lists.
SETTINGS_TEXTS = (('Stats', ('Stats stay on this phone.', 'Finished')), ('Updates', ('Update lists automatically',)),
                  ('Browser', ('Import bookmarks',)), ('Speed and sharing', ('Download limit',)))
CARD_TEXTS = (('a finished link', PAGE_LINK, ('Saved to',)), ('a torrent', PAGE_TORRENT, (PAGE_FILE,)))


# ---- what Android says about frames and memory

def parse_framestats(text):
    """Frames of `dumpsys gfxinfo <package> framestats` as (vsync it was meant for, completed), in ns of the monotonic
    clock. Columns are found by name because they differ between Android versions. A skipped frame was never drawn."""
    frames, header, inside = {}, None, False
    for line in text.splitlines():
        line = line.strip()
        if line == '---PROFILEDATA---':
            inside, header = not inside, None
            continue
        if not inside or not line:
            continue
        cells = line.rstrip(',').split(',')
        if cells[0] == 'Flags':
            header = cells
            continue
        if not header or len(cells) < len(header):
            continue
        row = dict(zip(header, cells))
        try:
            flags, start, end = int(row['Flags']), int(row['IntendedVsync']), int(row['FrameCompleted'])
        except (KeyError, ValueError):
            continue
        # Android can list a frame before it is done, with whatever its last field held: years, at times. No frame takes a minute.
        if not flags & 8 and 0 < start < end < start + 60 * 10 ** 9:
            frames[start] = end
    return sorted(frames.items())


def first_frames(text):
    """The first frame each window holds in the same text, as {(window name, which one of that name): completed}. A sheet
    is a window of its own, so the first frame of a window that was not there before is the sheet coming on screen."""
    firsts, seen, name, block, inside = {}, {}, '', [], False
    for line in text.splitlines():
        line = line.strip()
        if line.startswith('Window:'):
            name = line[len('Window:'):].strip()
        if line == '---PROFILEDATA---':
            if inside:
                nth = seen[name] = seen.get(name, -1) + 1
                got = parse_framestats('\n'.join(['---PROFILEDATA---'] + block + ['---PROFILEDATA---']))
                if got:
                    firsts[(name, nth)] = min(end for _, end in got)
            inside, block = not inside, []
        elif inside:
            block.append(line)
    return firsts


def frame_numbers(frames):
    ms = [(end - start) / 1e6 for start, end in frames]
    return {'frames': len(ms), 'slow16': sum(m > SLOW for m in ms), 'slow50': sum(m > VERY_SLOW for m in ms),
            'longest_ms': round(max(ms), 1) if ms else 0.0, 'durations_ms': [round(m, 1) for m in ms]}


def burst_end(frames, t0, gap=GAP):
    """When the last frame of the run of frames that began after t0 (ns) was done: the run ends at the first gap. None
    when nothing was drawn after t0."""
    last = None
    for start, end in frames:
        if end <= t0:
            continue
        if last is not None and start - last > gap * 1e9:
            break
        last = max(end, last or 0)
    return last


def parse_meminfo(text):
    """Total PSS of the app's process in KB, and the Java and native heap lines of the summary."""
    total = re.search(r'TOTAL PSS:\s+(\d+)', text) or re.search(r'^\s*TOTAL\s+(\d+)', text, re.M)
    if not total:
        return None
    got = {'pss_kb': int(total[1])}
    for key, label in (('java_kb', 'Java Heap'), ('native_kb', 'Native Heap')):
        m = re.search(r'^\s*%s:\s+(\d+)' % label, text, re.M)
        if m:
            got[key] = int(m[1])
    return got


def parse_clock(text):
    """The monotonic clock in ns, from /proc/timer_list or, where that can't be read, /proc/uptime."""
    m = re.search(r'now at (\d+) nsecs', text)
    if m:
        return int(m[1])
    m = re.match(r'\s*(\d+\.\d+) \d+\.\d+', text)
    return int(float(m[1]) * 1e9) if m else None


CLOCK = 'su 0 head -n 3 /proc/timer_list 2>/dev/null || cat /proc/uptime'


# ---- the server: the lines and servers that make downloads differ

UNEVEN = (20.0, 14.0, 10.0, 7.0, 5.0, 3.0, 2.0, 1.5)  # Mbit/s, one per connection in turn


class Job:
    """One file, or one stream of segments, with the line in front of it. The shapes are the ones the download bench
    used (c2_uneven, h_slow20, f2_lifts, g_small); TCP's own slow start is not imitated here."""

    def __init__(self, name, data, rtt=0, link=0, conn=0, uneven=False, most=0, lifts=0, segment=0, slow_every=0, slow=0):
        self.name, self.data = name, data
        self.rtt, self.link, self.conn, self.uneven = rtt / 1000, link, conn, uneven
        self.most, self.lifts = most, lifts  # at most this many answers at once, until lifts seconds after the first byte
        self.segment, self.slow_every, self.slow = segment, slow_every, slow / 1000
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        self.connections = self.open = self.refused = self.served = 0
        self.first = self.last = None
        self.free_at = 0.0

    def sha256(self):
        return hashlib.sha256(self.data).hexdigest()

    def playlist(self):
        lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:4', '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD']
        for n in range(len(self.data) // self.segment):
            lines += ['#EXTINF:4.0,', 'seg%d.ts' % n]
        return ('\n'.join(lines + ['#EXT-X-ENDLIST']) + '\n').encode()


class Shaped:
    def __init__(self, port, host, bind='127.0.0.1'):
        self.jobs, self.pages = {}, {}
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def setup(self):
                super().setup()
                # A large send buffer would hide the pace: the server would be done long before the app.
                self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 64 * KB)
                self.caps, self.due = {}, 0.0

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

    def add(self, job):
        job.reset()
        self.jobs[job.name] = job
        return job

    def url(self, job):
        return '%s/s/%s/%s' % (self.base, job.name, job.name + ('.m3u8' if job.segment else '.bin'))

    def answer(self, h, head):
        parts = h.path.partition('?')[0].split('/')
        if h.path in self.pages:
            kind, body = self.pages[h.path]
            return self.send(h, 200, [('Content-Type', kind)], body, head)
        job = self.jobs.get(parts[2]) if len(parts) == 4 and parts[1] == 's' else None
        try:
            if not job:
                return self.send(h, 404, [], b'', head)
            if job not in h.caps:
                with job.lock:
                    n, job.connections = job.connections, job.connections + 1
                h.caps[job] = UNEVEN[n % len(UNEVEN)] if job.uneven else job.conn
                time.sleep(2 * job.rtt)  # TCP and TLS handshakes of a new connection
            time.sleep(job.rtt)
            if job.segment and parts[3].endswith('.m3u8'):
                return self.send(h, 200, [('Content-Type', 'application/vnd.apple.mpegurl')], job.playlist(), head)
            m = re.fullmatch(r'seg(\d+)\.ts', parts[3]) if job.segment else None
            number = int(m[1]) if m else None
            body = memoryview(job.data)
            if number is not None:
                body = body[number * job.segment:(number + 1) * job.segment]
            self.send_body(h, job, body, number, head)
        except OSError:
            h.close_connection = True

    def send(self, h, status, headers, body, head):
        h.send_response(status)
        for name, value in headers:
            h.send_header(name, value)
        h.send_header('Content-Length', str(len(body)))
        h.end_headers()
        if not head:
            h.wfile.write(body)

    def send_body(self, h, job, body, number, head):
        size = len(body)
        etag = '"%s-%d"' % (job.name, number or 0)
        start, end, status = 0, size - 1, 200
        m = re.fullmatch(r'bytes=(\d+)-(\d*)', (h.headers.get('Range') or '').strip())
        if m and h.headers.get('If-Range') in (None, etag):
            start, end, status = int(m[1]), min(int(m[2]) if m[2] else size - 1, size - 1), 206
            if start >= size:
                return self.send(h, 416, [('Content-Range', 'bytes */%d' % size)], b'', head)
        small = end - start < KB  # a first look at the file
        counted = not head and not small
        if counted:
            with job.lock:
                lifted = job.lifts and job.first and time.time() - job.first > job.lifts
                if job.most and job.open >= job.most and not lifted:
                    job.refused += 1
                    refuse = True
                else:
                    job.open += 1
                    refuse = False
            if refuse:
                return self.send(h, 503, [('Retry-After', '1')], b'', head)
        try:
            if counted:
                if job.slow_every and number is not None and number % job.slow_every == 0:
                    time.sleep(job.slow)
                with job.lock:
                    job.first = job.first or time.time()
            h.send_response(status)
            h.send_header('Content-Type', 'video/mp2t' if number is not None else 'application/octet-stream')
            h.send_header('Content-Length', str(end - start + 1))
            h.send_header('Accept-Ranges', 'bytes')
            h.send_header('ETag', etag)
            if status == 206:
                h.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            h.end_headers()
            if head:
                return
            pos, cap = start, h.caps[job]
            while pos <= end:
                chunk = body[pos:min(pos + 16 * KB, end + 1)]
                if counted:
                    self.pace(h, job, cap, len(chunk))
                h.wfile.write(chunk)
                pos += len(chunk)
                if counted:
                    with job.lock:
                        job.served += len(chunk)
                        job.last = time.time()
        finally:
            if counted:
                with job.lock:
                    job.open -= 1

    def pace(self, h, job, cap, count):
        """Holds a piece back until both the shared line and this connection have room for it. rates in Mbit/s."""
        now = time.monotonic()
        wait = 0.0
        if job.link:
            with job.lock:
                job.free_at = max(job.free_at, now - 0.004) + count * 8 / (job.link * 1e6)
                wait = job.free_at - now
        if cap:
            h.due = max(h.due, now - 0.02) + count * 8 / (cap * 1e6)
            wait = max(wait, h.due - now)
        if wait > 0:
            time.sleep(wait)


# ---- keeping what was measured

class Results:
    def __init__(self, path, part):
        self.path = path
        self.data = {'part': part, 'api': None, 'image': None, 'clock': None, 'builds': {}, 'order': [], 'samples': [], 'notes': [], 'failures': []}
        self.build, self.round = None, 0

    def save(self):
        with open(self.path, 'w') as f:
            json.dump(self.data, f, indent=1)

    def add(self, metric, value, unit, table=True, **raw):
        self.data['samples'].append(dict(raw, metric=metric, value=value, unit=unit, table=table, build=self.build, round=self.round))
        print('   %s r%d %s = %s %s' % (self.build, self.round, metric, value, unit), flush=True)
        self.save()

    def note(self, text):
        self.data['notes'].append('%s round %d: %s' % (self.build, self.round, text))
        print('   note', text, flush=True)
        self.save()

    def fail(self, text):
        self.data['failures'].append('%s round %d: %s' % (self.build, self.round, text))
        print('   FAIL', text, flush=True)
        self.save()


def attempt(p, res, name, work, *args):
    """One measurement. One that is missing fails the run in either build: without both numbers there is no comparison."""
    try:
        work(p, res, *args)
    except Lost:
        raise
    except Exception as e:
        if p.lost():
            raise Lost('the emulator went away during ' + name)
        if not isinstance(e, Failed):
            traceback.print_exc()
        res.fail('%s could not be measured: %s' % (name, e))
        evidence(p, '%s %s' % (res.build, name))
        p.sh('am force-stop ' + PKG)


# ---- driving the app

def evidence(p, name):
    """A picture, what uiautomator says about the screen and which app is in front, for a failure."""
    p.shot('failed ' + name)
    path = '/data/local/tmp/lane-evidence.xml'
    said = p.sh('rm -f {0}; uiautomator dump {0}; cat {0}; echo; dumpsys activity activities | grep -E "ResumedActivity"; dumpsys window | grep -E "mCurrentFocus|mDreamingLockscreen"'.format(path), timeout=60)
    with open(os.path.join(p.out, 'failed-%s.txt' % re.sub(r'[^A-Za-z0-9]+', '-', name)), 'w') as f:
        f.write(said)


def animations(p, on):
    for name in ('window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'):
        p.sh('settings put global %s %d' % (name, on))


def dismiss_settings_hint(p):
    """The first visit to Settings shows a pill that bobs over the lower rows. Reaching the end of the list once puts it
    away for good, so it is not timed as part of opening Settings."""
    p.action('open', {'route': '/settings'}, must=False)
    time.sleep(3)
    width, height = size_of(p)
    for _ in range(5):
        p.sh('input swipe %d %d %d %d 300' % (width // 2, height * 7 // 10, width // 2, height * 3 // 10))
        time.sleep(1)

def install(p, apk):
    p.adb('uninstall', PKG)
    p.apk = p.code = None
    p.install(apk)
    p.apk = apk
    clear_saved(p)
    left = p.sh("find %s -name 'lane-*' 2>/dev/null" % SAVE_DIR).split()
    if left:
        raise Failed('%d files of an earlier build are still in %s, the first is %s' % (len(left), SAVE_DIR, left[0]))


def clear_saved(p):
    """Removes all files this script had saved, and the folders of torrents with them. Uninstalling Maglev leaves them on the
    phone, and the next build then asks about files that are already there, over the page that is to be timed."""
    p.sh("find %s -depth -path '*/lane-*' -delete 2>/dev/null" % SAVE_DIR)


def compile_in_full(p):
    """Compiles all of the installed app now and gives what Android then says about it. A new install is interpreted at
    first and compiled bit by bit while it runs, and how far that has come depends on the profile inside the APK and on
    the minutes since the install. Both builds in full is the one state that is the same for both."""
    said = p.sh('cmd package compile -m speed -f ' + PKG, timeout=600).strip()
    found = compiled_as(p.sh('dumpsys package dexopt', timeout=120))
    if 'Success' not in said or found not in ([], ['speed']):
        raise Failed('the app is compiled as %s and not in full; cmd package compile said: %s' % (found, said[-300:]))
    return found[0] if found else 'speed asked for, state not named'


def compiled_as(text):
    """How the code of the app is compiled, from `dumpsys package dexopt`: each different state once."""
    part = re.search(r'^( *)\[%s\]\n((?:\1 +.*\n?)+)' % re.escape(PKG), text, re.M)
    return sorted(set(re.findall(r'\[status=([\w-]+)\]', part[2]))) if part else []


def set_up_build(p, res, apk, part):
    """The timing of screens has animations on, as a person has them. Setup never does: its first screen has a train that
    runs for as long as animations are on, and uiautomator can't read a screen that never stands still."""
    animations(p, 0)
    install(p, apk)
    facts = dict(lane.package_facts(p), compiled=compile_in_full(p), sha256=hashlib.sha256(lane.read_file(apk)).hexdigest())
    res.data['builds'][res.build] = facts
    if res.build == OLD and not facts['versionName'].startswith('1.7'):
        raise SystemExit('--old-apk is version %s, not 1.7' % facts['versionName'])
    p.ready()
    for key in ('tabs.feeds', 'tabs.browse', 'tabs.assistant'):
        p.action('set_setting', {'key': key, 'value': True}, must=False)
    if part != 'downloads':
        dismiss_settings_hint(p)
    if part == 'ui':
        # The app reads the animator scale as it starts, so the restart below is what brings its motion back.
        animations(p, 1)
    # The very first start after an install does work that no later one does.
    restart(p)
    time.sleep(10)


def restart(p):
    p.sh('am force-stop ' + PKG)
    p.ready()


def size_of(p):
    return tuple(int(n) for n in re.search(r'(\d+)x(\d+)', p.sh('wm size')).groups())


def read_frames(p, frames, windows=None):
    """Adds what gfxinfo holds now to frames. It keeps only the last 120 frames of a window, so it is read several times."""
    text = p.sh('dumpsys gfxinfo %s framestats' % PKG)
    frames.update(parse_framestats(text))
    if windows is not None:
        for key, end in first_frames(text).items():
            windows[key] = min(end, windows.get(key, end))


def clock_then(p, command):
    """Runs command on the device and gives the device's clock from just before it, and what it printed."""
    said = p.sh('%s; echo LANE-CLOCK; %s' % (CLOCK, command), timeout=120)
    before, _, after = said.partition('LANE-CLOCK')
    return parse_clock(before), after


def measure(p, command, least=2.0, most=15.0, windows=None):
    """Resets the frame counts, runs command (a tap, a swipe) and reads frames until the screen has been still. Gives
    the frames, the clock before the command, and whether the screen was still changing when the time ran out."""
    p.sh('dumpsys gfxinfo %s reset' % PKG)
    t0, _ = clock_then(p, command)
    began, frames = time.monotonic(), {}
    while True:
        time.sleep(1.2)
        had = len(frames)
        read_frames(p, frames, windows)
        waited = time.monotonic() - began
        if waited >= least and len(frames) == had:
            return sorted(frames.items()), t0, False
        if waited >= most:
            return sorted(frames.items()), t0, True


def add_tap(res, what, frames, t0, changing):
    numbers = frame_numbers(frames)
    end = burst_end(frames, t0) if t0 else None
    if not numbers['frames'] or end is None:
        raise Failed('no frame was drawn after the tap on %s' % what)
    durations = numbers.pop('durations_ms')
    if changing:
        # A screen that never stands still has no last changed frame to time.
        res.note('%s: the screen was still changing after 15 s, so there is no time for it' % what)
    else:
        # until_ms counts everything, a scroll bar that fades out as well, so the gap above can be checked.
        res.add(what + ': tap to last changed frame', round((end - t0) / 1e6), 'ms', until_ms=round((max(e for _, e in frames) - t0) / 1e6))
    res.add(what + ': longest frame', numbers['longest_ms'], 'ms', table=False, durations_ms=durations)
    for key, label in (('slow16', 'frames over 16.7 ms'), ('slow50', 'frames over 50 ms')):
        res.add('%s: %s' % (what, label), numbers[key], 'frames', table=False, of=numbers['frames'])
    return dict(numbers, durations_ms=durations)


def add_totals(res, what, taps):
    """All the taps of one kind together: one tap alone has too few frames to say how smooth it was."""
    for which, got in taps.items():
        for key, label in (('slow16', 'frames over 16.7 ms'), ('slow50', 'frames over 50 ms')):
            res.add('%s, %s: %s' % (what, which, label), sum(n[key] for n in got), 'frames', of=sum(n['frames'] for n in got))
        res.add('%s, %s: longest frame' % (what, which), max(n['longest_ms'] for n in got), 'ms')


def labels_now(p):
    nodes = p.nodes()
    return None if nodes is None else {n.text or n.desc for n in nodes if n.package == PKG}


def cold_start(p, res, what, times):
    for _ in range(times):
        p.sh('am force-stop ' + PKG)
        time.sleep(3)
        t0, said = clock_then(p, 'am start -W -n ' + MAIN)
        total = re.search(r'TotalTime: (\d+)', said)
        if not total:
            raise Failed('am start -W said: ' + said.strip()[-200:])
        res.add(what + ': am start -W TotalTime', int(total[1]), 'ms')
        frames = {}
        for wait in (12, 6):
            time.sleep(wait)
            read_frames(p, frames)
        if not frames or not t0:
            raise Failed('no frames after the start')
        # Splash, then a still moment while JavaScript loads, then the list: so the last frame of the whole window.
        res.add(what + ': start to the last changed frame', round((max(frames.values()) - t0) / 1e6), 'ms')
    p.see(lane.ADD_BUTTON, 60)


def tab_places(p):
    nodes = p.wait(p.nodes, 60, 'readable screen')
    places = {}
    for name in TABS:
        hits = [n for n in nodes if n.package == PKG and n.clickable and re.match('%s(, |$)' % name, n.desc)]
        if hits:
            places[name] = max(hits, key=lambda n: n.box[1]).middle
    if 'Settings' not in places or 'Transfers' not in places:
        raise Failed('the tab bar was not found; saw %s' % sorted(places))
    return places


def tap_tabs(p, res):
    restart(p)
    time.sleep(5)
    places = tab_places(p)
    taps = {}
    for turn in range(3):
        which = 'first tap' if turn == 0 else 'later tap'
        for name in TABS:
            if name not in places:
                if res.round == 0 and turn == 0:
                    res.note('no %s tab in the bar' % name)
                continue
            before = labels_now(p)
            frames, t0, changing = measure(p, 'input tap %d %d' % places[name])
            after = labels_now(p)
            if before is not None and before == after:
                raise Failed('the tap on the %s tab changed nothing' % name)
            taps.setdefault(which, []).append(add_tap(res, '%s tab, %s' % (name, which), frames, t0, changing))
            if res.round == 0 and turn == 0:
                p.shot('%s tab %s' % (res.build, name))
    add_totals(res, 'all tab taps', taps)


def row_of_page(p, name):
    """Scrolls the Settings list until the row is clear of the bar at the bottom."""
    width, height = size_of(p)
    want = re.compile('^%s($|, )' % re.escape(name))

    def look():
        # The bar at the bottom has a Browser of its own, which is not the row.
        node = p.find(want, [n for n in p.nodes() or [] if n.middle[1] < height * 0.9])
        if node and node.middle[1] < height * 0.82 and node.middle[1] > height * 0.15:
            return node
        down = not node or node.middle[1] >= height * 0.5
        p.sh('input swipe %d %d %d %d 600' % ((width // 2, height * 6 // 10, width // 2, height * 4 // 10) if down else (width // 2, height * 4 // 10, width // 2, height * 6 // 10)))
        time.sleep(1.5)
        return None
    return p.wait(look, 90, 'Settings row ' + name)


def tap_pages(p, res):
    taps = {}
    for name in PAGES:
        # A new process for each page, so its first tap is a first one.
        restart(p)
        time.sleep(3)
        p.sh('input tap %d %d' % tab_places(p)['Settings'])
        time.sleep(3)
        for turn in range(3):
            which = 'first tap' if turn == 0 else 'later tap'
            node = row_of_page(p, name)
            before = labels_now(p)
            frames, t0, changing = measure(p, 'input tap %d %d' % node.middle)
            if before is not None and before == labels_now(p):
                raise Failed('the tap on %s changed nothing' % name)
            taps.setdefault(which, []).append(add_tap(res, 'Settings > %s, %s' % (name, which), frames, t0, changing))
            if res.round == 0 and turn == 0:
                p.shot('%s settings %s' % (res.build, name))
            p.sh('input keyevent KEYCODE_BACK')
            time.sleep(2)
    add_totals(res, 'all Settings page taps', taps)


def files_page(server, count):
    """A page that links to count files of every kind. Their address is on the emulator's own network, where Maglev asks
    for no size and loads no picture, so this times the list alone."""
    path = '/files-%d.html' % count
    kinds = ('jpg', 'mp4', 'pdf', 'zip', 'mp3')
    links = ''.join('<p><a href="/f/lane-file-%04d.%s">file %d</a></p>' % (n, kinds[n % len(kinds)], n) for n in range(count))
    server.pages[path] = ('text/html; charset=utf-8', ('<!doctype html><title>Lane files</title>' + links).encode())
    return server.base + path


def open_files_list(p, res, server):
    """The Found list on pages with many files: the first time on a page and again, from the tap to its first frame. The
    title and the first rows are drawn together, so that frame has them. One page lists 500 files at most."""
    for count in FILES_ON_PAGE:
        restart(p)
        time.sleep(3)
        p.open_page(files_page(server, count), 100)
        # Later files must not come in while the list opens: that is another cost. The number is the one the button says,
        # because the state dump names 100 files at most.
        last = [0]

        def still():
            last.append(lane.files_in(p.files_button()) or 0)
            return last[-1] >= 100 and last[-1] == last[-2]
        p.wait(still, 60, 'the last file of the page', every=3)
        res.note('page with %d files: %d in the list' % (count, last[-1]))
        for turn in range(4):
            which = 'first opening' if turn == 0 else 'later opening'
            label = p.files_button()
            node = p.find(re.compile('^%s$' % re.escape(label)))
            if not node:
                raise Failed('the button of the Found list can not be read')
            before = first_frames(p.sh('dumpsys gfxinfo %s framestats' % PKG))
            windows = {}
            frames, t0, changing = measure(p, 'input tap %d %d' % node.middle, windows=windows)
            if not p.listed_files():
                raise Failed('the Found list shows no row after the tap')
            what = 'Found list, %d files, %s' % (count, which)
            add_tap(res, what, frames, t0, changing)
            new = [end for key, end in windows.items() if key not in before and t0 and end > t0]
            if new:
                res.add(what + ': tap to first rows', round((min(new) - t0) / 1e6), 'ms')
            else:
                res.note('%s: this Android names no window for the list, so there is no time for its first rows' % what)
            if res.round == 0 and turn == 0:
                p.shot('%s found list %d' % (res.build, count))
            p.sh('input keyevent KEYCODE_BACK')
            time.sleep(2)


def add_each(p, server, jobs):
    """Adds these files one by one. The review of several links takes none on the phone's own network, and this server is
    on it. An add that failed on a slow moment is done once more, but only for a file that is not in Transfers."""
    left = list(jobs)
    for _ in range(3):
        for job in left:
            said = p.action('add_link', {'url': server.url(job)}, must=False)
            if not said.get('ok'):
                p.step('add_link said: %s' % said.get('error'))
        there = {r.get('name') for r in rows(p)}
        left = [j for j in jobs if j.name + '.bin' not in there]
        if not left:
            return
    raise Failed('%d of %d files could not be added, the first is %s' % (len(left), len(jobs), left[0].name))


def add_to_queue(p, server, jobs):
    """Adds these files with Add to queue, so that none of them starts before the last one is in Transfers."""
    had = len(rows(p))
    for n, job in enumerate(jobs, 1):
        p.wait(lambda: p.action('add_link', {'url': server.url(job), 'start': False}, must=False).get('ok'), 90, 'read of ' + job.name)
        p.wait(lambda: p.action('press', {'button': 'Add to queue'}, must=False).get('ok'), 30, 'button Add to queue')

        def added():
            # The next link needs the add screen for itself, so this one has to be closed as well.
            state = p.state() or {}
            return at_rest(state) and len((state.get('transfers') or {}).get('downloads') or []) == had + n
        p.wait(added, 60, 'row %d of %d under Not started' % (n, len(jobs)), every=0.3)


def at_rest(state):
    """True for a state dump with the tabs in front and no sheet over them."""
    ui = state.get('ui') or {}
    return str(ui.get('route') or '').startswith('/(tabs)') and not ui.get('sheets')


def rows(p):
    return ((p.state() or {}).get('transfers') or {}).get('downloads') or []


def two_hundred(p, res, server):
    files = [server.add(Job('lane-e-%03d' % n, lane.file_bytes('e%d' % n, 0, 2 * KB + n))) for n in range(200)]
    restart(p)
    add_each(p, server, files)
    p.wait(lambda: sum(r.get('state') == 'finished' for r in rows(p)) >= 200, 300, '200 finished entries', every=5)


def frames_result(res, what, frames):
    numbers = frame_numbers(sorted(frames.items()))
    if not numbers['frames']:
        raise Failed('no frames while ' + what)
    durations = numbers.pop('durations_ms')
    res.add(what + ': frames over 16.7 ms', round(100 * numbers['slow16'] / numbers['frames'], 1), '% of frames', of=numbers['frames'], count=numbers['slow16'])
    res.add(what + ': frames over 50 ms', round(100 * numbers['slow50'] / numbers['frames'], 1), '% of frames', of=numbers['frames'], count=numbers['slow50'])
    res.add(what + ': longest frame', numbers['longest_ms'], 'ms', durations_ms=durations)


def scroll(p, res, what):
    p.action('open', {'route': '/'}, must=False)
    time.sleep(4)
    width, height = size_of(p)
    p.sh('dumpsys gfxinfo %s reset' % PKG)
    frames = {}
    for up in (True,) * 6 + (False,) * 6:
        ends = (height * 75 // 100, height * 30 // 100) if up else (height * 30 // 100, height * 75 // 100)
        p.sh('input swipe %d %d %d %d 250' % (width // 2, ends[0], width // 2, ends[1]))
        time.sleep(1.0)
        read_frames(p, frames)
    frames_result(res, what, frames)


def field_places(p):
    """Where the link field of each add screen is, found while nothing downloads: with rows changing every second the
    screen often can't be read."""
    places = {}
    for name, route in (('Add torrent', '/add-torrent'), ('Add a link', '/add-download')):
        restart(p)
        p.action('open', {'route': route}, must=False)
        time.sleep(3)
        places[name] = (route, p.wait(lambda: p.find(FIELD, field=True), 60, 'link field of ' + name).middle)
    return places


def typing(p, res, name, route, place):
    p.action('open', {'route': route}, must=False)
    time.sleep(4)
    if 'mInputShown=true' not in p.sh('dumpsys input_method | grep mInputShown'):
        p.sh('input tap %d %d' % place)
        time.sleep(3)
    p.sh('dumpsys gfxinfo %s reset' % PKG)
    frames, text = {}, ''
    for part in ('maglev', 'typing', 'speedx', 'lanexx', 'abcdef', 'ghijkl', 'mnopqr', 'stuvwx'):
        p.sh('input text ' + part)
        text += part
        time.sleep(1.2)
        read_frames(p, frames)
    held = p.held(FIELD)
    if held is None:
        res.note('%s: the field could not be read back; its picture shows what was typed' % name)
    elif held != text:
        raise Failed('%s: typed %d characters, the field holds %r' % (name, len(text), held))
    p.shot('%s typing %s' % (res.build, name))
    frames_result(res, 'typing in %s, 10 downloads running' % name, frames)
    p.action('back', must=False)
    p.action('back', must=False)


def memory(p, res, what):
    got = parse_meminfo(p.sh('dumpsys meminfo ' + PKG))
    if not got:
        raise Failed('dumpsys meminfo gave no total')
    res.add('memory %s: total PSS' % what, round(got['pss_kb'] / 1024, 1), 'MB', **got)


def running_count(p):
    return sum(r.get('state') == 'downloading' for r in rows(p))


def ui_session(p, res, server):
    attempt(p, res, 'cold start', cold_start, 'cold start, empty list', 3)
    attempt(p, res, 'tabs', tap_tabs)
    attempt(p, res, 'Settings pages', tap_pages)
    attempt(p, res, 'opening the Found list', open_files_list, server)
    places = {}
    attempt(p, res, 'finding the link fields', lambda p, res: places.update(field_places(p)))
    try:
        two_hundred(p, res, server)
    except Failed as e:
        res.fail('200 entries could not be made, so nothing with them was measured: %s' % e)
        evidence(p, '%s 200 entries' % res.build)
        return
    attempt(p, res, 'cold start with 200 entries', cold_start, 'cold start, 200 entries', 3)
    attempt(p, res, 'scrolling idle', scroll, 'scrolling 200 entries, idle')

    def downloads_on(p, res):
        p.action('set_setting', {'key': 'bandwidth.maxActiveDownloads', 'value': 10})
        # Slow enough to run through everything below.
        slow = [server.add(Job('lane-run-%02d' % n, lane.file_bytes('run%d' % n, 0, 40 * MB), link=0.4)) for n in range(10)]
        add_each(p, server, slow)
        p.wait(lambda: running_count(p) == 10, 180, '10 downloads running', every=3)
    try:
        downloads_on(p, res)
    except Failed as e:
        res.fail('10 downloads did not run, so nothing beside them was measured: %s' % e)
        evidence(p, '%s 10 downloads' % res.build)
        return
    attempt(p, res, 'scrolling while downloading', scroll, 'scrolling 200 entries, 10 downloads running')
    for name, (route, place) in places.items():
        attempt(p, res, 'typing in ' + name, typing, name, route, place)
    left = running_count(p)
    if left != 10:
        res.fail('only %d of the 10 downloads were still running at the end of the scrolling and typing' % left)
    attempt(p, res, 'memory after scrolling and typing', memory, 'after 200 entries and 10 downloads')


# ---- pages

class Look:
    """What a text looks like at its place on the screen, taken from a raw screencap: the points of its letters and some of
    the ground around them. Reading the screen with uiautomator takes a second or more, so a page is timed by pictures."""

    def __init__(self, raw, box, text):
        self.width, height, head = lane.raw_size(raw)
        if head not in (12, 16):
            raise Failed('the picture for %r is not whole' % text)
        left, top, right, bottom = max(box[0], 0), max(box[1], 0), min(box[2], self.width), min(box[3], height)
        self.text = text
        self.at, self.size = head + top * self.width * 4, (bottom - top) * self.width * 4
        strip = raw[self.at:self.at + self.size]
        greys = {}
        for y in range(bottom - top):
            for at in range((y * self.width + left) * 4, (y * self.width + right) * 4, 4):
                greys[at] = grey(strip, at)
        self.ground = collections.Counter(greys.values()).most_common(1)[0][0] if greys else 0
        self.letters = [(at, v) for at, v in greys.items() if abs(v - self.ground) >= 60]
        self.around = [at for at, v in greys.items() if abs(v - self.ground) <= 8][::7]
        if len(self.letters) < 40 or not self.around:
            raise Failed('%r can not be told from its background at %s' % (text, box))

    def shown_in(self, strip):
        """True once the text stands at its place. A text that still slides or fades in is not there yet: 95 in 100 points
        have to be right, and a letter has to have three quarters of its contrast."""
        right = sum(abs(grey(strip, at) - v) <= max(20, abs(v - self.ground) // 4) for at, v in self.letters)
        clear = sum(abs(grey(strip, at) - self.ground) <= 40 for at in self.around)
        return right >= 0.95 * len(self.letters) and clear >= 0.95 * len(self.around)


def grey(strip, at):
    return (strip[at] + 2 * strip[at + 1] + strip[at + 2]) // 4


def text_places(nodes, texts):
    """The first of texts that is on screen and where, as (text, boxes); a file can have its folder before its name."""
    for text in texts:
        boxes = [n.box for n in nodes or [] if n.package == PKG and (n.text == text or n.text.endswith('/' + text))]
        if boxes:
            return text, boxes
    return None


def look_at_text(p, texts):
    """The Look of the first of texts the open page shows. The place has to be the same twice: a page can still move."""
    last = [None]

    def still():
        before, last[0] = last[0], text_places(p.nodes(), texts)
        return last[0] if last[0] and last[0] == before else None
    text, boxes = p.wait(still, 60, 'text %r at rest' % (texts,))
    raw = p.raw_screen()
    # The dump also lists a copy that a row only measures its text with. That one has no letters on the screen.
    for box in boxes[:-1]:
        try:
            return Look(raw, box, text)
        except Failed:
            pass
    return Look(raw, boxes[-1], text)


CAPS = '/data/local/tmp/lane-caps'
# Taps, and takes pictures one after the other until the seconds are over. Only the rows of the text are kept of each. The
# clock is read right before each picture; it is the same clock for the tap.
OPENING = '''mkdir -p {dir}; rm -f {dir}/*
shot() {{ read u x < /proc/uptime; screencap 2>/dev/null | tail -c +{at} | head -c {size} > {dir}/$1; echo "LANE-SHOT $1 $u"; }}
shot before
read t x < /proc/uptime; echo "LANE-TAP $t"
input tap {x} {y} &
n=0
while [ $n -lt 200 ]; do
  shot $n; n=$((n+1)); read e x < /proc/uptime
  if [ $((${{e%.*}} - ${{t%.*}})) -ge {seconds} ]; then break; fi
done
wait'''


def time_opening(p, res, what, point, look):
    """Taps at point and adds the time until look's text stands on the screen, from the tap to the first picture that has
    it. The picture before that one did not have it, so the true time lies between the two; not_before_ms is that one."""
    said = p.sh(OPENING.format(dir=CAPS, at=look.at + 1, size=look.size, x=point[0], y=point[1], seconds=PAGE_SECONDS), timeout=120)
    tap = re.search(r'LANE-TAP ([\d.]+)', said)
    shots = re.findall(r'LANE-SHOT (\w+) ([\d.]+)', said)
    if not tap or len(shots) < 3:
        raise Failed('no pictures after the tap: ' + said.strip()[-200:])
    data = p.adb('exec-out', 'cat ' + ' '.join('%s/%s' % (CAPS, name) for name, _ in shots), timeout=120)
    if len(data) != look.size * len(shots):
        raise Failed('the pictures came with %d bytes, not %d' % (len(data), look.size * len(shots)))
    seen = [look.shown_in(data[n * look.size:(n + 1) * look.size]) for n in range(len(shots))]
    value, not_before = first_shown(seen, [round((float(at) - float(tap[1])) * 1000) for _, at in shots], look.text)
    res.add('%s: tap to "%s"' % (what, look.text), value, 'ms', not_before_ms=not_before, pictures=len(shots) - 1)


def first_shown(seen, times, text):
    """seen: whether each picture has the text; times: its ms after the tap. The first picture is from before the tap."""
    if seen[0]:
        raise Failed('%r is on the screen before the tap' % text)
    if not seen[-1]:
        raise Failed('%r is not on the screen %d ms after the tap' % (text, times[-1]))
    first = len(seen) - seen[::-1].index(False)
    return times[first], times[first - 1] if first > 1 else 0


def torrent_of_files():
    """A private torrent of three files whose tracker never answers: nothing but the page of its files is wanted."""
    files = [(name, lane.file_bytes(name, 0, 100 * KB)) for name in (PAGE_FILE, 'lane-second-file.bin', 'lane-third-file.bin')]
    body, piece = b''.join(data for _, data in files), 64 * KB
    return {'name': PAGE_TORRENT, 'piece length': piece, 'private': 1, 'files': [{'length': len(data), 'path': [name]} for name, data in files],
            'pieces': b''.join(hashlib.sha1(body[at:at + piece]).digest() for at in range(0, len(body), piece))}


def fill_transfers(p, server):
    """A finished link and a paused torrent. Paused, the page of the torrent stands still and can be read."""
    p.action('add_link', {'url': server.url(server.add(Job(PAGE_LINK[:-len('.bin')], lane.file_bytes('page', 0, MB))))})
    p.wait_row(lambda d: d['state'] == 'finished', 60, 'finished ' + PAGE_LINK, name=PAGE_LINK)
    server.pages['/t/lane-page.torrent'] = ('application/x-bittorrent', lane.bencode({'announce': server.base + '/announce-none', 'info': torrent_of_files()}))
    p.action('add_torrent', {'source': server.base + '/t/lane-page.torrent', 'anyway': True})
    row = p.wait_row(lambda d: True, 60, 'torrent in the list', name=PAGE_TORRENT)
    p.action('transfer', {'id': row['id'], 'op': 'pause'})
    # A torrent's state is in capitals.
    p.wait_row(lambda d: d['state'].lower() == 'paused', 30, 'pause of the torrent', id=row['id'])


def to_settings(p):
    p.sh('input tap %d %d' % tab_places(p)['Settings'])
    time.sleep(3)


def card_of(p, name):
    """The card in Transfers. Its own button also has the name in its label, but not at the start."""
    card = re.compile('^%s, ' % re.escape(name))
    return p.wait(lambda: next((n for n in p.nodes() or [] if n.package == PKG and n.clickable and card.search(n.desc)), None), 60, 'card of ' + name)


def pages_session(p, res, server):
    fill_transfers(p, server)
    pages = [('Settings > ' + name, to_settings, row_of_page, name, texts) for name, texts in SETTINGS_TEXTS]
    pages += [('card of ' + what, lambda p: None, card_of, name, texts) for what, name, texts in CARD_TEXTS]
    looks = {}

    def learn(p, res, what, go, place, name, texts):
        restart(p)
        go(p)
        p.sh('input tap %d %d' % place(p, name).middle)
        looks[what] = look_at_text(p, texts)
        if res.round == 0:
            p.shot('%s %s' % (res.build, what))

    def openings(p, res, what, go, place, name, _texts):
        # A new process, so the first opening is a first one.
        restart(p)
        time.sleep(5)
        go(p)
        for which in ('first opening', 'second opening'):
            time_opening(p, res, '%s, %s' % (what, which), place(p, name).middle, looks[what])
            p.sh('input keyevent KEYCODE_BACK')
            time.sleep(2)
    # Where each text stands is read with animations off: some pages never stand still with them on.
    animations(p, 0)
    for page in pages:
        attempt(p, res, 'finding the text of ' + page[0], learn, *page)
    animations(p, 1)
    for _ in range(PAGE_REPEATS):
        for page in pages:
            if page[0] in looks:
                attempt(p, res, 'opening ' + page[0], openings, *page)
    animations(p, 0)


# ---- downloads

def download_jobs():
    """Name, what the server does, how many files, and how long the whole may take."""
    def data(seed, size):
        return lane.file_bytes(seed, 0, size)

    def stream(name, segments, segment, **how):
        return Job(name, data(name, segments * segment), segment=segment, **how)
    return (
        ('large file, normal line', lambda: [Job('lane-d-big', data('big', 128 * MB), rtt=20, link=100)], 600),
        ('large file, uneven connections (c2_uneven)', lambda: [Job('lane-d-c2', data('c2', 64 * MB), rtt=30, uneven=True)], 600),
        ('large file, limit of 2 that lifts (f2_lifts)', lambda: [Job('lane-d-f2', data('f2', 64 * MB), rtt=30, conn=10, most=2, lifts=2)], 600),
        ('40 small files (g_small)', lambda: [Job('lane-d-g%02d' % n, data('g%d' % n, MB), rtt=100, link=200) for n in range(40)], 600),
        ('stream of 300 small segments', lambda: [stream('lane-d-hs', 300, 256 * KB, rtt=100, link=200)], 600),
        ('stream of 300 small segments, every 20th late (h_slow20)', lambda: [stream('lane-d-h20', 300, 256 * KB, rtt=100, link=200, slow_every=20, slow=1000)], 600),
        ('stream of 1 MiB segments', lambda: [stream('lane-d-hm', 100, MB, rtt=100, link=200)], 600),
    )


def saved_files(p):
    said = p.sh('find %s -type f 2>/dev/null' % SAVE_DIR)
    return {line for line in said.splitlines() if line.startswith('/') and not re.search(r'\.(json|tmp)$', line)}


def hashes(p, paths):
    got = {}
    for path in paths:
        said = p.sh('sha256sum ' + shlex.quote(path), timeout=300).split()
        got[path] = said[0] if said else None
    return got


def add_one(p, server, job):
    if job.segment:
        # The add action does not know the sheet a stream opens, so the link is shared and Start is tapped.
        p.share(server.url(job))
        p.tap('Start', 90)
    else:
        p.action('add_link', {'url': server.url(job)})


def clear_transfers(p):
    for row in rows(p):
        p.action('transfer', {'id': row['id'], 'op': 'remove'}, must=False)
    clear_saved(p)


def check_saved(p, res, what, before, jobs):
    new = saved_files(p) - before
    got = sorted(str(h) for h in hashes(p, new).values())
    want = sorted(j.sha256() for j in jobs)
    if got != want:
        res.fail('%s: WRONG FILES. %d saved, %d expected, %d with a matching SHA-256' % (what, len(got), len(want), len(set(got) & set(want))))
        return False
    return True


def download(p, res, server, what, make, seconds):
    restart(p)
    jobs = [server.add(j) for j in make()]
    before = saved_files(p)
    known = {r['id'] for r in rows(p)}
    if len(jobs) == 1:
        add_one(p, server, jobs[0])
    else:
        # Added one by one while they already run, the time would be that of the adding. Start all starts them together.
        add_to_queue(p, server, jobs)
        for job in jobs:
            job.reset()
        # The dump lists a row as soon as the engine has it, the screen a moment later, and Start all starts what the screen
        # shows. So it is pressed by the label that counts every file, which is there once the last one is.
        label = 'Start all %d downloads that have not started' % len(jobs)
        p.wait(lambda: p.action('press', {'button': label}, must=False).get('ok'), 60, 'button ' + label)
    end = time.monotonic() + seconds
    while True:
        mine = [r for r in rows(p) if r['id'] not in known]
        done = time.time()
        if len(mine) == len(jobs) and all(r.get('state') == 'finished' for r in mine):
            break
        failed = [r for r in mine if r.get('errorCode') or r.get('state') in ('failed', 'error')]
        if failed or time.monotonic() > end:
            open_rows = [r for r in mine if r.get('state') != 'finished']
            res.fail('%s did not finish: %s' % (what, lane.brief(failed[0]) if failed else '%d of %d finished after %d s, the first that did not: %s'
                                                % (len(mine) - len(open_rows), len(jobs), seconds, lane.brief(open_rows[0]) if open_rows else 'not in the list')))
            p.shot('%s %s' % (res.build, what))
            clear_transfers(p)
            return
        time.sleep(0.5)
    first = min(j.first for j in jobs if j.first)
    if check_saved(p, res, what, before, jobs):
        res.add(what, round(done - first, 1), 's', served_s=round(max(j.last for j in jobs) - first, 1),
                connections=sum(j.connections for j in jobs), refused=sum(j.refused for j in jobs),
                bytes_served=sum(j.served for j in jobs), bytes=sum(len(j.data) for j in jobs))
    clear_transfers(p)


def three_streams(p, res, server):
    restart(p)
    jobs = [server.add(Job('lane-d-three%d' % n, lane.file_bytes('three%d' % n, 0, 100 * MB), segment=MB, rtt=100, conn=2)) for n in range(3)]
    before = saved_files(p)
    known = {r['id'] for r in rows(p)}
    for n, job in enumerate(jobs, 1):
        add_one(p, server, job)
        # The screen closes a moment after Start, and closes with a link that is shared to it in that moment.
        p.wait(lambda: at_rest(p.state() or {}) and len([r for r in rows(p) if r['id'] not in known]) == n, 60, 'stream %d in Transfers' % n)
    samples, end = [], time.monotonic() + 600
    while True:
        mine = [r for r in rows(p) if r['id'] not in known]
        if len(mine) == 3 and all(r.get('state') == 'finished' for r in mine):
            break
        if time.monotonic() > end or any(r.get('errorCode') for r in mine):
            res.fail('three streams at once did not finish: %s' % [lane.brief(r) for r in mine])
            clear_transfers(p)
            return
        got = parse_meminfo(p.sh('dumpsys meminfo ' + PKG))
        if got:
            samples.append(dict(got, running=sum(r.get('state') == 'downloading' for r in mine)))
        time.sleep(1)
    check_saved(p, res, 'three streams at once', before, jobs)
    together = [s['pss_kb'] for s in samples if s['running'] == 3]
    if together:
        res.add('memory with three streams at once: highest total PSS', round(max(together) / 1024, 1), 'MB', samples=samples)
    else:
        res.note('the three streams were never read as running at once, so there is no memory figure for that')
    clear_transfers(p)


def downloads_session(p, res, server):
    for what, make, seconds in download_jobs():
        attempt(p, res, what, download, server, what, make, seconds)
    attempt(p, res, 'three streams at once', three_streams, server)


def run(args):
    os.makedirs(args.out, exist_ok=True)
    res = Results(os.path.join(args.out, 'speed.json'), args.part)
    res.save()
    server = Shaped(args.port, '10.0.2.2')
    p = lane.Phone(args.out)
    apks = {OLD: args.old_apk, NEW: args.new_apk}
    session = {'ui': ui_session, 'pages': pages_session, 'downloads': downloads_session}[args.part]
    if lane.read_file(args.old_apk) == lane.read_file(args.new_apk):
        raise SystemExit('--old-apk and --new-apk are the same file')
    try:
        p.set_up(args.new_apk)
        res.data['api'], res.data['image'] = p.api, p.sh('getprop ro.build.fingerprint').strip()
        # Screens are timed with animations on, where a stutter shows. Downloads are driven with them off, as the lane does.
        res.data['animations'] = 'off' if args.part == 'downloads' else 'on'
        res.data['clock'] = 'timer_list' if 'now at' in p.sh(CLOCK) else 'uptime'
        end_by, longest = time.monotonic() + args.minutes * 60, 0
        for n in range(args.rounds):
            if time.monotonic() + longest > end_by:
                res.data['notes'].append('out of time after %d of %d rounds' % (n, args.rounds))
                break
            began = time.monotonic()
            for build in (OLD, NEW) if n % 2 == 0 else (NEW, OLD):
                res.build, res.round = build, n
                res.data['order'].append(build)
                print('== round %d, %s' % (n + 1, build), flush=True)
                log_from = os.path.getsize(p.logcat_path)
                try:
                    set_up_build(p, res, apks[build], args.part)
                except Failed as e:
                    res.fail('the build could not be set up: %s' % e)
                    evidence(p, '%s setup round %d' % (build, n + 1))
                else:
                    try:
                        session(p, res, server)
                    except Failed as e:
                        res.fail('the session stopped: %s' % e)
                        evidence(p, '%s session round %d' % (build, n + 1))
                crashes = p.crashes_since(log_from)
                if crashes:
                    res.fail('crash or hang: ' + ' | '.join(crashes[:3]))
            longest = max(longest, time.monotonic() - began)
    except (Lost, Failed) as e:
        res.fail(str(e))
    finally:
        res.save()
        if p.logcat:
            p.logcat.kill()
    return 1 if res.data['failures'] or not res.data['samples'] else 0


# ---- the report

def compare(samples):
    """One row per metric. Each round gives one value (the median of its samples). A difference smaller than what the
    rounds of either build differ among themselves says nothing on a shared cloud runner."""
    order, by = [], {}
    for s in samples:
        key = (s['part'], s['metric'])
        if key not in by:
            order.append(key)
            by[key] = {'unit': s['unit'], 'table': s['table'], OLD: {}, NEW: {}}
        by[key][s['build']].setdefault(s['round'], []).append(s['value'])
    out = []
    for key in order:
        m = by[key]
        row = {'metric': key[1], 'unit': m['unit'], 'table': m['table']}
        for build in (OLD, NEW):
            rounds = [statistics.median(v) for _, v in sorted(m[build].items())]
            values = [v for _, vs in sorted(m[build].items()) for v in vs]
            row[build] = {'median': statistics.median(rounds), 'lowest': min(values), 'highest': max(values), 'raw': values,
                          'rounds': len(rounds), 'spread': max(rounds) - min(rounds)} if values else None
        old, new = row[OLD], row[NEW]
        if not old or not new:
            row['verdict'] = '%s only' % (OLD if old else NEW)
        elif min(old['rounds'], new['rounds']) < MIN_ROUNDS_FOR_A_VERDICT:
            row['verdict'] = 'too few rounds to say'
        else:
            delta = new['median'] - old['median']
            row['difference'] = round(delta, 1)
            if abs(delta) <= max(old['spread'], new['spread']):
                row['verdict'] = 'no difference (within the spread)'
            else:
                row['verdict'] = '%s %s by %g %s' % (NEW, 'lower' if delta < 0 else 'higher', round(abs(delta), 1), m['unit'])
        out.append(row)
    return out


def table(rows_, data):
    def cell(side):
        return '-' if not side else '%g (%g to %g), n=%d' % (round(side['median'], 1), side['lowest'], side['highest'], len(side['raw']))
    lines = ['### Maglev %s against %s on GitHub emulators' % (OLD, NEW), '',
             'Emulator numbers: they compare the two builds and are not what a phone does. Median of the round medians, then the lowest and highest single value. Lower is better everywhere.', '']
    for d in data:
        lines.append('- %s: API %s, %s' % (d['part'], d['api'], ', '.join('%s is %s (%s), compiled: %s' % (b, v['versionName'], v['versionCode'], v.get('compiled', 'as installed')) for b, v in sorted(d['builds'].items()))))
        if d.get('order'):
            lines.append('- %s, order: %s' % (d['part'], ', '.join(d['order'])))
    lines += ['', '| What | %s | %s | Reading |' % (OLD, NEW), '| --- | --- | --- | --- |']
    lines += ['| %s (%s) | %s | %s | %s |' % (r['metric'], r['unit'], cell(r[OLD]), cell(r[NEW]), r['verdict']) for r in rows_ if r['table']]
    for title, key in (('Failures', 'failures'), ('Notes', 'notes')):
        found = ['%s, %s' % (d['part'], text) for d in data for text in d[key]]
        if found:
            lines += ['', '**%s**' % title, ''] + ['- ' + t.replace('\n', ' ')[:300] for t in found[:30]]
            if len(found) > 30:
                lines.append('- and %d more in the JSON file' % (len(found) - 30))
    return '\n'.join(lines + [''])


def report(args):
    data = []
    for path in args.files:
        try:
            with open(path) as f:
                data.append(json.load(f))
        except (OSError, ValueError) as e:
            data.append({'part': path, 'api': None, 'builds': {}, 'samples': [], 'notes': [], 'failures': ['no results: %s' % e]})
    rows_ = compare([dict(s, part=d['part']) for d in data for s in d['samples']])
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, 'speed.json'), 'w') as f:
        json.dump({'summary': rows_, 'runs': data}, f, indent=1)
    text = table(rows_, data)
    with open(os.path.join(args.out, 'speed.md'), 'w') as f:
        f.write(text)
    print(text)
    return 1 if any(d['failures'] or not d['samples'] for d in data) else 0


def main():
    ap = argparse.ArgumentParser(description='Maglev 1.7 against a newer build, timed on a GitHub emulator')
    sub = ap.add_subparsers(dest='what', required=True)
    r = sub.add_parser('run')
    r.add_argument('--old-apk', required=True)
    r.add_argument('--new-apk', required=True)
    r.add_argument('--part', required=True, choices=('ui', 'pages', 'downloads'))
    r.add_argument('--out', default='speed-out')
    r.add_argument('--port', type=int, default=8798)
    r.add_argument('--rounds', type=int, default=6, help='an even number puts each build first equally often')
    r.add_argument('--minutes', type=int, default=270, help='start no round that would end after this many minutes')
    s = sub.add_parser('report')
    s.add_argument('--out', required=True)
    s.add_argument('files', nargs='+')
    args = ap.parse_args()
    return run(args) if args.what == 'run' else report(args)


if __name__ == '__main__':
    sys.exit(main())
