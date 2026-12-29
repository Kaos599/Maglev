"""Run with python3 -m unittest from this directory. No binaries or network needed."""
from contextlib import redirect_stdout
import io
import json
import unittest
from summarize import report


def sample(engine, seconds, ok=True):
    return json.dumps(dict(engine=engine, case='small', iteration=0, seconds=seconds,
                           rss_kib=100, cpu_s=.1, ok=ok, exit=0, timeout=False, size=262144))


class ReportTest(unittest.TestCase):
    controls = [sample('aria', 2), sample('mister', 3), sample('fluxdown', 4)]

    def render(self, rows):
        with redirect_stdout(io.StringIO()) as output:
            report(rows, 1)
        return output.getvalue()

    def test_failed_or_missing_sample_cannot_win(self):
        for extra in ([], [sample('maglev', 1, ok=False)]):
            self.assertIn('Across 0 complete', self.render(self.controls + extra))

    def test_clear_leads_require_margin_and_verified_runs(self):
        for value, count in [(1.99, 0), (1, 1)]:
            self.assertIn(f'against each in {count} cases', self.render(self.controls + [sample('maglev', value)]))
        for change in [dict(exit=1), dict(timeout=True)]:
            row = json.loads(sample('maglev', 1))
            self.assertIn('Across 0 complete', self.render(self.controls + [json.dumps(row | change)]))

    def test_old_auto_is_a_control(self):
        rows = self.controls + [sample('baseline', .5), sample('maglev', 1)]
        self.assertIn('first places were New Auto 1', self.render(rows))
        self.assertIn('first places were New Auto 0, aria2-next 1', self.render(self.controls + [sample('maglev', 5)]))

    def test_field_is_separate(self):
        from field import FIELD_CASES
        from run import ALL
        self.assertEqual((len(ALL), len(FIELD_CASES)), (20, 6))
        self.assertFalse(set(ALL).intersection(FIELD_CASES))
        with self.assertRaises(ValueError), redirect_stdout(io.StringIO()):
            report(self.controls, 1, field_suite=True)

    def test_fast_median_alone_is_not_a_clear_lead(self):
        rows = []
        for i, (current, rival) in enumerate([(1, 0.9), (2, 5), (10, 6)]):
            for engine in ('maglev', 'aria', 'mister', 'fluxdown'):
                row = json.loads(sample(engine, current if engine == 'maglev' else rival))
                rows.append(json.dumps(row | dict(iteration=i)))
        with redirect_stdout(io.StringIO()) as output:
            report(rows, 3)
        self.assertIn('first places were New Auto 1', output.getvalue())
        self.assertIn('against each in 0 cases', output.getvalue())

    def test_duplicate_is_rejected(self):
        with self.assertRaises(ValueError):
            self.render(self.controls * 2)


class ParallelTest(unittest.TestCase):
    def test_partition_and_controls(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from parallel import main
        from run import ALL
        from origin import CASES

        def capture(argv, check):
            self.assertTrue(check)
            self.assertEqual(argv[3], './benchmark.sh')
            cases = argv[argv.index('--cases') + 1:argv.index('--rounds')]
            engines = argv[argv.index('--engines') + 1:argv.index('--cases')]
            with argv[-1].open('x') as output:
                for engine in engines:
                    for case in cases:
                        print(engine, case, file=output)

        with TemporaryDirectory() as folder, patch('parallel.os.sched_getaffinity', return_value=set(range(5))), \
                patch('parallel.subprocess.run', side_effect=capture):
            main(Path(folder))
            contents = (Path(folder) / 'matrix.jsonl').read_text().splitlines()
            engines = ['maglev', 'aria', 'mister', 'fluxdown', 'baseline']
            self.assertCountEqual(contents, [f'{engine} {case}' for engine in engines for case in ALL])
            for mode in ['manual8', 'manual16']:
                rows = (Path(folder) / (mode + '.jsonl')).read_text().splitlines()
                self.assertCountEqual(rows, [f'{mode} {case}' for case in CASES])
