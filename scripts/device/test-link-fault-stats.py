"""Replay a delayed Add sheet and a retry against the device harness's real log reader."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class TransferStats(unittest.TestCase):
    def test_preflight_is_excluded_but_retry_wait_is_charged(self):
        script = Path(__file__).with_name("test-link-faults.sh").read_text()
        source = script.split('cat > "$WORK/stats.py" <<\'PY\'\n')[1].split('\nPY\n')[0]
        rows = [{"scenario": "test"}]
        for start, seconds, count in [(0, 0, 1), (30, 2, 1048576), (36, 2, 1048576)]:
            rows.append(dict(path="/t", t=start, sec=seconds, bytes=count, status=206,
                             range="bytes=0-0" if count == 1 else "bytes=0-1048575"))
        rows.append(dict(path="/t", t=0, sec=1, bytes=16384, status=200, range="bytes=0-0"))
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / "requests.log"
            log.write_text("\n".join(map(json.dumps, rows)))
            result = subprocess.check_output([sys.executable, "-I", "-c", source, str(log),
                                              "test", "/t", "2097152"], text=True)
        self.assertEqual(result.split(), ["4", "0", "2097152", "8.00", "0.25", "0"])


if __name__ == "__main__":
    unittest.main()
