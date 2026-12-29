"""Run with python3 -m unittest from this directory. No binaries or network needed."""
from contextlib import redirect_stdout
import io
import json
import unittest
from summarize import report


def sample(engine, seconds, ok=True):
    return json.dumps(dict(engine=engine, case='small', iteration=0, seconds=seconds,
                           rss_kib=100, cpu_s=.1, ok=ok, size=262144))


class ReportTest(unittest.TestCase):
    controls = [sample('aria', 2), sample('mister', 3), sample('fluxdown', 4)]

    def render(self, rows):
        with redirect_stdout(io.StringIO()) as output:
            report(rows, 1)
        return output.getvalue()

    def test_failed_or_missing_sample_cannot_win(self):
        for extra in ([], [sample('maglev', 1, ok=False)]):
            self.assertIn('Across 0 complete', self.render(self.controls + extra))

    def test_old_auto_is_a_control(self):
        rows = self.controls + [sample('baseline', .5), sample('maglev', 1)]
        self.assertIn('first places were New Auto 1', self.render(rows))
        self.assertIn('first places were New Auto 0, aria2-next 1', self.render(self.controls + [sample('maglev', 5)]))

    def test_duplicate_is_rejected(self):
        with self.assertRaises(ValueError):
            self.render(self.controls * 2)
