#!/usr/bin/env python3
"""Drives the probe apps on one running emulator and writes one table of answers.

A refusal, a crash or a step that never ends is an answer too: it goes into the table and the next step runs.
Usage: run.py --apks <folder> --out <folder>
"""
import argparse
import json
import re
import shlex
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PLAIN = "com.maglev.probe"
ALL = "com.maglev.probe.all"
PHONE = "/storage/emulated/0"
GB = 1024 ** 3
SPEED_BYTES = 500 * 1024 ** 2

parser = argparse.ArgumentParser()
parser.add_argument("--apks", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--minutes", type=int, default=100, help="stop starting new steps after this long")
args = parser.parse_args()
OUT = Path(args.out)
OUT.mkdir(parents=True, exist_ok=True)
DEADLINE = time.time() + args.minutes * 60

facts = []
answers = []  # (pass, folder, check, value)
section = "Without all files access"
counter = 0


def adb(*words, timeout=60):
    try:
        done = subprocess.run(["adb", *words], capture_output=True, timeout=timeout)
        return (done.stdout + done.stderr).decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        return ""


def sh(command, timeout=60):
    return adb("shell", command, timeout=timeout)


def root(command, timeout=60):
    return sh("su 0 sh -c " + shlex.quote(command), timeout=timeout)


class Folder:
    def __init__(self, label, path, doc=""):
        self.label, self.path, self.doc = label, path, doc
        self.key = re.sub(r"[^A-Za-z0-9]", "_", label)
        self.granted = False


def fact(name, value):
    value = " ".join(str(value).split())
    facts.append((name, value))
    print(f"  {name}: {value}", flush=True)


def answer(folder, check, value):
    answers.append((section, folder, check, value))
    print(f"[{folder}] {check}: {value}", flush=True)
    write_table()


def write_table():
    lines = [f"## {dict(facts).get('Android', 'Android ?')}", ""]
    lines += [f"- {k}: {v}" for k, v in facts]
    for part in dict.fromkeys(a[0] for a in answers):
        rows = {}
        for where, folder, check, value in answers:
            if where == part:
                rows.setdefault(check, {}).setdefault(folder, []).append(value)
        columns = list(dict.fromkeys(a[1] for a in answers if a[0] == part))

        def cell(text):
            return text.replace("|", "/").replace("\n", " ")

        lines += ["", f"### {part}", "", "| Check | " + " | ".join(columns) + " |", "|---" * (len(columns) + 1) + "|"]
        for check, by_folder in rows.items():
            lines.append("| " + cell(check) + " | " + " | ".join(cell(" // ".join(by_folder.get(c, []))) for c in columns) + " |")
    (OUT / "table.md").write_text("\n".join(lines) + "\n")
    (OUT / "answers.json").write_text(json.dumps({"facts": facts, "answers": answers}, indent=1))


def pid(package):
    return sh(f"pidof {package}").strip()


def read_out(package, number):
    text = sh(f"run-as {package} cat files/out/{number}.jsonl")
    if '{"' not in text:
        text = root(f"cat /data/data/{package}/files/out/{number}.jsonl")
    found = []
    for line in text.splitlines():
        try:
            found.append(json.loads(line))
        except ValueError:
            pass  # a line still being written, or a message of the shell's
    return found


def last_exit(package):
    text = sh(f"dumpsys activity exit-info {package}")
    reasons = [" ".join(l.split()) for l in text.splitlines() if "reason=" in l]
    return reasons[0][:170] if reasons else "Android gives no reason"


def start(package, number, name, folder, extra):
    words = ["am", "start", "-n", f"{package}/com.maglev.probe.ProbeActivity", "--es", "id", str(number), "--es", "step", name]
    if folder:
        extra = {"key": folder.key, "path": folder.path, "doc": folder.doc, **extra}
    for k, v in extra.items():
        if str(v):
            words += ["--es", k, str(v)]
    return sh(" ".join(shlex.quote(w) for w in words))


def step(package, name, folder=None, timeout=300, dies=False, column=None, extra=None):
    """Runs one step in the app. Returns its facts, and whether it reached its end. The timeout is for one check."""
    global counter
    label = column or (folder.label if folder else "phone")
    extra = extra or {}
    if time.time() > DEADLINE:
        answer(label, f"step {name}", "not measured: out of time")
        return {}, False
    counter += 1
    number = counter
    told = start(package, number, name, folder, extra)
    began = heard = time.time()
    shown, gone, again, running, lines = 0, 0, False, None, []
    seen = {}
    while True:
        lines = read_out(package, number)
        for line in lines[shown:]:
            if "start" in line:
                running = line["start"]
            elif "check" in line:
                running = None
                answer(label, line["check"], line["value"])
            elif "fact" in line:
                seen[line["fact"]] = line["value"]
        if len(lines) > shown:
            heard = time.time()
        shown = len(lines)
        if lines and lines[-1].get("done"):
            return seen, True
        if lines and not pid(package):
            gone += 1
            if gone >= 3:
                if not dies:
                    answer(label, running or f"step {name}", "the app was ended here: " + last_exit(package))
                return seen, False
        else:
            gone = 0
        spent = time.time() - began
        if not lines and spent > 30 and not again:
            again = True
            told = start(package, number, name, folder, extra)
        quiet = time.time() - heard
        if quiet > timeout or (not lines and spent > 75):
            what = f"no end after {int(quiet)} s" if lines else "the app did not start: " + " ".join(told.split())[:120]
            answer(label, running or f"step {name}", what)
            picture(f"step-{number}-{name}")
            sh(f"am force-stop {package}")
            return seen, False
        time.sleep(0.5)


# The screen

screens = 0


def picture(name):
    try:
        shot = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=30).stdout
        (OUT / f"{name}.png").write_bytes(shot)
    except subprocess.TimeoutExpired:
        pass


def screen():
    """What is on the screen now. Each dump has a file of its own, so an old one is never read by mistake."""
    global screens
    for _ in range(4):
        screens += 1
        path = f"/data/local/tmp/probe-ui-{screens}.xml"
        sh(f"uiautomator dump {path}", timeout=40)
        text = sh(f"cat {path}")
        if "<hierarchy" in text:
            try:
                return list(ET.fromstring(text[text.index("<?xml"):] if "<?xml" in text else text).iter("node"))
            except ET.ParseError:
                pass
        time.sleep(1)
    return []


def find(nodes, pattern):
    for node in nodes:
        for name in ("text", "content-desc"):
            if re.search(pattern, node.get(name, "").strip(), re.I) and node.get("enabled") != "false":
                return node
    return None


def tap(node):
    box = [int(n) for n in re.findall(r"\d+", node.get("bounds", ""))]
    if len(box) == 4:
        sh(f"input tap {(box[0] + box[2]) // 2} {(box[1] + box[3]) // 2}")


def grant(package, folder):
    """Picks the folder in Android's own picker, as a person would."""
    global counter
    check = "the picker gives the folder"
    if time.time() > DEADLINE:
        answer(folder.label, check, "not measured: out of time")
        return False
    why = "the picker did not open"
    for attempt in range(3):
        counter += 1
        number = counter
        start(package, number, "pick", folder, {})
        end = time.time() + 75
        while time.time() < end:
            lines = read_out(package, number)
            if lines and lines[-1].get("done"):
                picked = next((l["value"] for l in lines if l.get("fact") == "picked"), "")
                # Android may name the same folder in another way (home: for Documents), and later steps need its name.
                if picked and picked.split("/")[-1].split(":")[-1] == folder.doc.split("/")[-1].split(":")[-1]:
                    folder.doc, folder.granted = picked, True
                    answer(folder.label, check, "yes")
                    return True
                why = "it gave " + (picked or "nothing") + " ".join(l.get("value", "") for l in lines if "check" in l)
                break
            nodes = screen()
            refused = find(nodes, r"can.t use this folder")
            if refused is not None:
                why = "Android says: " + refused.get("text", "")
                break
            button = find(nodes, r"^(allow|wait)$")
            if button is None:
                button = find(nodes, r"^(use this folder|select|allow access to .*)$")
            if button is not None:
                tap(button)
            time.sleep(1)
        else:
            why = "no usable button in the picker"
        picture(f"picker-{folder.key}-{attempt}")
        for app in (package, "com.android.documentsui", "com.google.android.documentsui"):
            sh(f"am force-stop {app}")
    answer(folder.label, check, "no: " + why)
    return False


def clear_access(package):
    """Settings, the app's storage page, Clear access: how a person takes picked folders back."""
    sh("am force-stop com.android.settings")
    sh(f"am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:{package}")
    time.sleep(3)
    for wanted in (r"^storage( (&|and) cache)?$", r"^clear access$"):
        for _ in range(7):
            node = find(screen(), wanted)
            if node is not None:
                tap(node)
                time.sleep(3)
                break
            sh("input swipe 500 1500 500 700 300")
            time.sleep(1)
        else:
            picture("clear-access")
            return False
    # Some versions ask once more.
    sure = find(screen(), r"^(ok|clear)$")
    if sure is not None:
        tap(sure)
        time.sleep(2)
    return True


# The card

def card():
    """The id of a mounted portable card: the emulator's own, else Android's virtual disk."""
    def mounted():
        for line in sh("sm list-volumes public").splitlines():
            parts = line.split()
            if len(parts) >= 3 and parts[1] == "mounted" and parts[2] != "null":
                return parts[2]
        return None

    for how in ("the emulator's card", "the emulator's card, partitioned as portable", "sm set-virtual-disk"):
        if how.endswith("portable"):
            for disk in sh("sm list-disks").split():
                sh(f"sm partition {disk} public", timeout=120)
        elif how.startswith("sm"):
            sh("sm set-virtual-disk true")
            time.sleep(8)
            for disk in sh("sm list-disks").split():
                sh(f"sm partition {disk} public", timeout=120)
        for _ in range(10):
            found = mounted()
            if found:
                fact("SD card", f"{found} ({how}), " + sh(f"df -h /storage/{found} | tail -n 1"))
                return found
            time.sleep(2)
    fact("SD card", "none: " + sh("sm list-disks; sm list-volumes all"))
    return None


def make(path):
    sh(f"mkdir -p {shlex.quote(path)}")
    if "yes" not in sh(f"[ -d {shlex.quote(path)} ] && echo yes"):
        root(f"mkdir -p {shlex.quote(path.replace('/storage/', '/mnt/media_rw/'))}")
        time.sleep(1)


def big_bytes():
    free = re.findall(r"\d+", sh(f"stat -f -c '%a %S' {PHONE}"))
    room = int(free[0]) * int(free[1]) if len(free) >= 2 else 0
    # A copy needs a second gigabyte, and Android starts to clean up by itself when little is left.
    return GB if room == 0 or room > 3 * GB else 256 * 1024 ** 2


def whole(package, name, folder, extra, timeout=300):
    """A step of several independent checks: when one ends the app or never returns, the ones after it still run."""
    after = ""
    for _ in range(6):
        before = len(answers)
        _, done = step(package, name, folder, timeout=timeout, extra={**extra, "after": after})
        stuck = answers[-1][2] if len(answers) > before else ""
        if done or not stuck or stuck.startswith("step ") or stuck == after:
            return
        after = stuck


def descriptors(package, folder, way):
    whole(package, "fd", folder, {"way": way})


def speeds(package, rounds, targets):
    """In turns, so a slow minute of the machine doesn't land on one folder only."""
    for _ in range(rounds):
        for folder, way in targets:
            step(package, "speed", folder, extra={"way": way, "bytes": SPEED_BYTES})


def renames(package, source, targets):
    for target in targets:
        whole(package, "rename", target,
              {"way": "path", "from": source.path, "label": "from " + source.label, "bytes": big_bytes()})
    step(package, "clean", source, extra={"way": "path"})


def move(source, target):
    if source.granted and target.granted:
        step(PLAIN, "move", target, extra={
            "fromKey": source.key, "from": source.path, "fromDoc": source.doc, "label": "from " + source.label,
            "bytes": big_bytes()})


def first_pass(download, torrents, movies, others, camera, data, card_folder, card_download):
    """What Maglev can do with the access it has today: its own files, and the folders the person picks."""
    seen, _ = step(PLAIN, "env")
    for name, value in seen.items():
        fact(name, value)
    cards = [f for f in (card_folder, card_download) if f]
    folders = [download, others[0], torrents, movies, *others[1:], *cards]

    for folder in folders:
        step(PLAIN, "files", folder, extra={"way": "path"})
    for folder in [*folders, camera]:
        grant(PLAIN, folder)
    for folder in folders:
        if folder.granted:
            descriptors(PLAIN, folder, "doc")
    for folder in (download, data):
        descriptors(PLAIN, folder, "path")

    targets = [(download, "path"), (data, "path")] + [(f, "doc") for f in (download, torrents) if f.granted]
    speeds(PLAIN, 3, targets)
    speeds(PLAIN, 1, [(f, "doc") for f in (movies, *cards) if f.granted])

    for folder in [torrents, *cards[:1]]:
        if folder.granted:
            step(PLAIN, "many", folder, timeout=600, extra={"way": "doc"})
            step(PLAIN, "die", folder, dies=True, extra={"way": "doc"})
            time.sleep(2)
            step(PLAIN, "reopen", folder, extra={"way": "doc"})
    step(PLAIN, "many", download, timeout=600, extra={"way": "path"})

    videos(folders=[download, torrents, movies, camera])
    renames(PLAIN, download, [f for f in folders if f is not download])
    move(download, torrents)
    move(torrents, movies)
    move(torrents, others[0])
    if card_folder:
        move(download, card_folder)
        move(card_folder, torrents)
    if card_folder and card_download:
        move(card_download, card_folder)

    if torrents.granted:
        step(PLAIN, "hold", torrents, extra={"way": "doc"})
        by_settings = clear_access(PLAIN)
        if not by_settings:
            step(PLAIN, "release", torrents, extra={"way": "doc"})
        answer(torrents.label, "access taken away: how", "Clear access in Settings" if by_settings else "released by the app, not by the person")
        seen, _ = step(PLAIN, "held", torrents, extra={"way": "doc"})
        answer(torrents.label, "access taken away: folders still allowed", seen.get("persisted folders", "unknown"))


def videos(folders):
    folders = [f for f in folders if f.granted]
    for folder in folders:
        for asset in ("h264.mp4", "hevc.mp4"):
            step(PLAIN, "video", folder, extra={"way": "doc", "asset": asset})
    if api < 31:
        return
    # The phone's makers and Google decide by remote setting who gets converted video, so force it on as well.
    for name, value in (("user_control", "true"), ("enabled", "true"), ("default", "true")):
        root(f"setprop persist.sys.fuse.transcode_{name} {value}")
    fact("conversion forced", sh("getprop | grep fuse.transcode").replace("\n", " "))
    fact("app marked as not playing HEVC", sh(f"am compat enable 174227820 {PLAIN}"))
    for folder in folders:
        step(PLAIN, "video", folder, extra={"way": "doc", "asset": "hevc.mp4", "label": " (conversion forced)"})
    sh(f"am compat reset 174227820 {PLAIN}")
    root("setprop persist.sys.fuse.transcode_user_control false")


def second_pass(download, torrents, folders, data, card_folder, card_download, card_root):
    """The same questions with all files access, by plain path everywhere, the top level included."""
    if api >= 30:
        # On the uid, as the switch in Settings does it.
        fact("giving all files access", sh(f"appops set --uid {ALL} MANAGE_EXTERNAL_STORAGE allow") or "ok")
    seen, _ = step(ALL, "env")
    fact("all files access in the second pass", seen.get("all files access", "unknown")
         + ("" if api >= 30 else ", so this pass shows the old storage permission"))
    top = Folder("phone top level", PHONE)
    everywhere = [top, *folders]
    if card_root:
        everywhere.append(card_root)

    for folder in everywhere:
        step(ALL, "files", folder, extra={"way": "path"})
    for folder in everywhere:
        descriptors(ALL, folder, "path")
    speeds(ALL, 3, [(download, "path"), (torrents, "path"), (top, "path"), (data, "path")])
    speeds(ALL, 1, [(f, "path") for f in (card_folder, card_root) if f])
    for folder in (torrents, top, card_folder):
        if folder:
            step(ALL, "many", folder, timeout=600, extra={"way": "path"})
    renames(ALL, download, [f for f in everywhere if f is not download])
    renames(ALL, data, [torrents, top, download])
    if card_folder and card_download:
        renames(ALL, card_download, [card_folder, card_root])
    for folder in everywhere:
        whole(ALL, "scan", folder, {"way": "path"})
    if api >= 30:
        take_back(torrents)


def take_back(folder):
    """Takes all files access away while a file is being written."""
    def written():
        digits = re.findall(r"^\d{10}", sh(f"run-as {ALL} cat files/count"))
        return int(digits[0]) if digits else -1

    step(ALL, "writer", folder, extra={"way": "path"})
    before, wrote = pid(ALL), written()
    told = sh(f"appops set --uid {ALL} MANAGE_EXTERNAL_STORAGE deny")
    time.sleep(8)
    after, stopped = pid(ALL), written()
    time.sleep(3)
    ended = not before or before != after
    answer(folder.label, "all files access taken away: Android ends the app",
           (f"yes: {last_exit(ALL)}" if ended else "no, the same process runs on") + (f" ({told.strip()[:80]})" if told.strip() else ""))
    answer(folder.label, "all files access taken away: writing goes on",
           f"{'yes' if written() > stopped else 'no'}, {wrote} MB when it was taken, {stopped} MB 8 s later")
    step(ALL, "afterwriter", folder, extra={"way": "path"})


api = int(re.findall(r"\d+", sh("getprop ro.build.version.sdk") or "0")[0])


def main():
    global section
    if not api:
        sys.exit("No emulator answers.")
    sh("settings put global hide_error_dialogs 1")
    sh("settings put system screen_off_timeout 2147483647")
    sh("input keyevent KEYCODE_HOME")
    for name in ("probe", "probe-all"):
        told = adb("install", "-r", "-g", str(Path(args.apks) / f"{name}.apk"), timeout=300)
        print(name, told, flush=True)
        if "Success" not in told:
            fact(f"{name} not installed", told[-300:])
    media = sh("dumpsys package com.google.android.providers.media.module | grep -m 1 versionName")
    fact("media provider module", media or "part of the system")
    fact("file systems", "; ".join(l[:110] for l in sh("mount").splitlines() if re.search(r" on (/data|/storage/emulated|/mnt/user/0/emulated) ", l)))
    fact("FUSE passthrough", sh("getprop ro.fuse.bpf.is_running") or "not set")

    where = card()
    download = Folder("Download/Probe", f"{PHONE}/Download/Probe", "primary:Download/Probe")
    documents = Folder("Documents/Probe", f"{PHONE}/Documents/Probe", "primary:Documents/Probe")
    torrents = Folder("/Torrents", f"{PHONE}/Torrents", "primary:Torrents")
    movies = Folder("Movies/Probe", f"{PHONE}/Movies/Probe", "primary:Movies/Probe")
    music = Folder("Music/Probe", f"{PHONE}/Music/Probe", "primary:Music/Probe")
    pictures = Folder("Pictures/Probe", f"{PHONE}/Pictures/Probe", "primary:Pictures/Probe")
    camera = Folder("DCIM/Camera", f"{PHONE}/DCIM/Camera", "primary:DCIM/Camera")
    data = Folder("Android/data", "@data")
    card_folder = Folder("card /Torrents", f"/storage/{where}/Torrents", f"{where}:Torrents") if where else None
    card_download = Folder("card Download/Probe", f"/storage/{where}/Download/Probe", f"{where}:Download/Probe") if where else None
    card_root = Folder("card top level", f"/storage/{where}") if where else None
    folders = [f for f in (download, documents, torrents, movies, music, pictures, card_folder, card_download) if f]
    for folder in [*folders, camera]:
        make(folder.path)

    first_pass(download, torrents, movies, [documents, music, pictures], camera, data, card_folder, card_download)
    sh(f"am force-stop {PLAIN}")
    section = "With all files access, plain java.io.File" if api >= 30 else "Old storage permission, plain java.io.File"
    second_pass(download, torrents, folders, data, card_folder, card_download, card_root)


try:
    main()
finally:
    write_table()
    (OUT / "logcat.txt").write_text(adb("logcat", "-d", "-t", "20000", timeout=120))

# Refusals are answers, so they don't fail the run. No measured answer at all does.
if not any(check.startswith(("java.io.File:", "handle:")) for _, _, check, _ in answers):
    sys.exit("The probe measured nothing.")
