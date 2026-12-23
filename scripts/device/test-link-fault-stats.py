"""Replay a delayed Add sheet and a retry against the device harness's real log reader."""
import json
import runpy
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class TransferStats(unittest.TestCase):
    def stats(self, scenario, events):
        reader = Path(__file__).with_name("link-fault-stats.py")
        rows = [{"scenario": scenario}, *events]
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / "requests.log"
            log.write_text("\n".join(map(json.dumps, rows)))
            result = subprocess.check_output([sys.executable, "-I", str(reader), str(log),
                                              scenario, "/t", "2097152"], text=True)
        return result.split()

    def test_preflight_is_excluded_but_retry_wait_is_charged(self):
        rows = []
        for start, seconds, count in [(0, 0, 1), (30, 2, 1048576), (36, 2, 1048576)]:
            rows.append(dict(path="/t", t=start, sec=seconds, bytes=count, status=206,
                             range="bytes=0-0" if count == 1 else "bytes=0-1048575"))
        rows.append(dict(path="/t", t=0, sec=1, bytes=16384, status=200, range="bytes=0-0"))
        self.assertEqual(self.stats("test", rows)[:6], ["4", "0", "2097152", "8.00", "0.25", "0"])

    def test_full_file_alone_does_not_prove_fault_recovery(self):
        whole = dict(path="/t", t=1, sec=1, bytes=2097152, status=206,
                     range="bytes=0-2097151", outcome="ok")
        busy = dict(path="/t", t=0, status=429, range="bytes=524288-1048575")
        for name in ("refused", "short", "drop", "speed-4part"):
            self.assertEqual(self.stats(name, [whole])[6:], ["unproven"])
        self.assertEqual(self.stats("refused", [busy, whole])[6:], ["unproven"])
        parts = [dict(whole, bytes=524288, range=f"bytes={n}-{n+524287}")
                 for n in range(0, 2097152, 524288)]
        self.assertEqual(self.stats("refused", parts)[6:], ["unproven"])
        self.assertEqual(self.stats("refused", [busy, *parts])[6:], ["proven"])
        self.assertEqual(self.stats("refused", [*parts, dict(busy, t=5)])[6:], ["unproven"])
        overlapping = [dict(whole, range=f"bytes={a}-1048575", bytes=1048576-a) for a in range(4)]
        last = dict(whole, t=4, range="bytes=1048576-2097151", bytes=1048576)
        for name in ("refused", "speed-4part"):
            self.assertEqual(self.stats(name, [busy, *overlapping, last])[6:], ["unproven"])
        wrong_range = dict(busy, range="bytes=50-250")
        self.assertEqual(self.stats("refused", [wrong_range, *parts])[6:], ["unproven"])
        sequential = [dict(row, t=i*2) for i, row in enumerate(parts)]
        for name in ("refused", "speed-4part"):
            self.assertEqual(self.stats(name, [busy, *sequential])[6:], ["unproven"])
            abandoned = [dict(row, bytes=4096, outcome="client-closed") for row in parts]
            self.assertEqual(self.stats(name, [busy, *abandoned, whole])[6:], ["unproven"])
            self.assertEqual(self.stats(name, [busy, *parts, whole])[6:], ["unproven"])
        self.assertEqual(self.stats("speed-4part", parts)[6:], ["proven"])
        for name, outcome in (("short", "short"), ("drop", "dropped")):
            self.assertEqual(self.stats(name, parts)[6:], ["unproven"])
            cut = dict(parts[0], bytes=8192, outcome=outcome)
            retry = dict(parts[0], t=3, bytes=516096, range="bytes=8192-524287")
            self.assertEqual(self.stats(name, [cut, retry, *parts[1:]])[6:], ["proven"])
            delayed = dict(cut, sec=5)
            self.assertEqual(self.stats(name, [delayed, retry, *parts[1:]])[6:], ["unproven"])
            failed = dict(retry, outcome="client-closed", bytes=4096)
            self.assertEqual(self.stats(name, [cut, failed, whole])[6:], ["unproven"])
            again = dict(retry, outcome=outcome, bytes=4096)
            tail = dict(retry, t=5, range="bytes=12288-524287", bytes=512000)
            self.assertEqual(self.stats(name, [cut, again, tail, *parts[1:]])[6:], ["proven"])

    def test_retry_cannot_skip_unsent_bytes(self):
        cut = dict(path="/t", t=1, sec=1, bytes=8192, status=206,
                   range="bytes=0-2097151", outcome="short")
        gap = dict(cut, t=3, range="bytes=1048576-2097151", bytes=1048576, outcome="ok")
        self.assertEqual(self.stats("short", [cut, gap])[6:], ["unproven"])

    def test_speed_comparison_uses_unrounded_rate(self):
        body = dict(path="/t", t=2, sec=2/8.999, status=200, range=None, bytes=2097152, outcome="ok")
        self.assertLess(float(self.stats("speed-1part", [body])[4]), 9.0)

    def test_single_part_scenarios_need_one_complete_body(self):
        body = dict(path="/t", t=2, sec=1, status=200, range=None, bytes=2097152, outcome="ok")
        probe = dict(body, range="bytes=0-0", bytes=4096, outcome="client-closed")
        for scenario in ("plain", "noheadrange", "edge-1MB", "speed-1part"):
            self.assertEqual(self.stats(scenario, [probe])[6:], ["unproven"])
            self.assertEqual(self.stats(scenario, [probe, body])[6:], ["proven"])
            self.assertEqual(self.stats(scenario, [body, body])[6:], ["unproven"])
        self.assertEqual(self.stats("unknown", [body])[6:], ["unproven"])

    def test_server_accepts_run_scoped_fixture_names(self):
        parse = runpy.run_path(str(Path(__file__).with_name("faultserver.py")))["parse"]
        self.assertEqual(parse("/t/none/40MB-1234567890abcdef.bin"), parse("/t/none/40MB.bin"))
        self.assertEqual(parse("/t/none/40MB-12345.bin"), (None, None))

    def test_taps_require_the_right_package_and_fixture(self):
        harness = Path(__file__).with_name("test-link-faults.sh").read_text()
        reader = harness.split("cat > \"$WORK/ui.py\" <<'PY'\n")[1].split("\nPY\n")[0]
        url = "http://10.0.2.2:8766/t/none/40MB-1234567890abcdef.bin"
        target = '<node package="com.maglev.pr" text="Start" bounds="[0,0][40,20]"/>'
        xml = f'<hierarchy><node package="com.maglev.pr" text="{url}"/>{target}</hierarchy>'
        def locate(page):
            return subprocess.run([sys.executable, "-I", "-c", reader, "text", "Start", "com.maglev.pr", url],
                                  input=page, text=True, capture_output=True)
        self.assertEqual(locate(xml).stdout.strip(), "20 10")
        for page in (xml.replace(".pr", ""), xml.replace(url, "different"),
                     xml.replace(target, target.replace(".pr", "")), xml.replace(target, target * 2)):
            self.assertNotEqual(locate(page).returncode, 0)

    def test_failed_launch_and_timeout_stop_the_batch(self):
        harness = Path(__file__).with_name("test-link-faults.sh").read_text()
        functions = harness[harness.index("ROWS=()"):harness.index("# Measure before")]
        setup = """
ADB=(fake_adb)
PKG=com.maglev.pr
HOST_IP=10.0.2.2
LOG=/dev/null
PORT=8766
TIMEOUT=0
ctl() { :; }
list_files() { :; }
dump_ui() { echo sheet; }
tap_node() { echo tapped; }
fake_adb() { if [[ "$*" == *'am start'* ]]; then return "$LAUNCH"; fi; }
python3() { echo 1234567890abcdef; }
"""
        for status in (0, 1):
            code = setup + functions + f"\nLAUNCH={status}\nscenario baseline none 40 4\necho continued"
            result = subprocess.run(["bash", "-c", code], text=True, capture_output=True, timeout=5)
            self.assertNotIn("continued", result.stdout)
            self.assertNotEqual(result.returncode, 0)
            if status:
                self.assertNotIn("tapped", result.stdout)

    def test_harness_defaults_to_the_disposable_app(self):
        script = Path(__file__).with_name("test-link-faults.sh").read_text()
        self.assertIn('PKG="com.maglev.pr"', script)

    def test_only_current_run_files_are_candidates(self):
        script = Path(__file__).with_name("test-link-faults.sh").read_text()
        function = "list_files() {" + script.split("list_files() {")[1].split("\n}")[0] + "\n}"
        mock = """
DIR=/sdcard/Download/Maglev
RUN_ID=1234567890abcdef
ADB=(fake_adb)
fake_adb() {
  case "$*" in
    *Other*) printf '%s\\n' '40MB-1234567890abcdef.bin' '40MB-1234567890abcdef.bin.part' ;;
    *) printf '%s\\n' 'Other' '40MB.bin' '40MB-fedcba0987654321.bin' ;;
  esac
}
list_files 40
"""
        result = subprocess.run(["bash", "-c", function + mock], capture_output=True, text=True)
        self.assertEqual(result.stdout.splitlines(), ["/sdcard/Download/Maglev/Other/40MB-1234567890abcdef.bin"])
        failed = mock.replace("case ", "return 1; case ")
        self.assertNotEqual(subprocess.run(["bash", "-c", function + failed]).returncode, 0)


if __name__ == "__main__":
    unittest.main()
