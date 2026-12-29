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

    def test_diagnostic_workloads_do_not_enter_rankings(self):
        from field import FIELD_CASES
        from run import ALL, STRESS_CASES
        self.assertFalse(set(STRESS_CASES).intersection([*ALL, *FIELD_CASES]))
        extra = json.loads(sample('maglev', 1)) | dict(case='cap-drop')
        with self.assertRaises(ValueError):
            report([json.dumps(extra)], 1, expanded=True)

    def test_field_is_separate(self):
        from field import FIELD_CASES
        from run import ALL
        self.assertEqual((len(ALL), len(FIELD_CASES)), (20, 6))
        self.assertFalse(set(ALL).intersection(FIELD_CASES))
        with self.assertRaises(ValueError), redirect_stdout(io.StringIO()):
            report(self.controls, 1, field_suite=True)

    def test_expanded_requires_every_cell_and_keeps_the_denominator(self):
        from field import FIELD_CASES
        from run import ALL
        rows = [json.dumps(json.loads(sample(engine, time)) | dict(case=case, phases={}, refused=0))
                for case in ALL + list(FIELD_CASES)
                for engine, time in [('aria', 2), ('maglev', 1 if case in ALL else 3),
                                     ('mister', 4), ('fluxdown', 5)]]
        with self.assertRaises(ValueError):
            report(rows[:-1], 1, expanded=True)
        with redirect_stdout(io.StringIO()) as output:
            report(rows, 1, expanded=True)
        self.assertIn('Across 26 complete', output.getvalue())
        self.assertIn('**1.0000**', output.getvalue())
        self.assertIn('first places were New Auto 20, aria2-next 6', output.getvalue())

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


class MemoryTest(unittest.TestCase):
    def render(self, rows, *args):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from memory_summary import main

        with TemporaryDirectory() as tmp:
            source, dest = Path(tmp) / 'input', Path(tmp) / 'report'
            source.write_text(''.join(json.dumps(r) + '\n' for r in rows))
            with patch('sys.argv', ['memory_summary.py', str(source), '--output', str(dest), '--engines', 'maglev', *args]):
                main()
            return dest.read_text()

    def test_four_downloads_require_every_root_in_three_samples_per_round(self):
        seen = dict(roots_sampled=4, rss_kib=4096, pss_kib=3072)
        missed = dict(roots_sampled=3, rss_kib=8192, pss_kib=8192)
        rows = [dict(engine='maglev', case='large-fast', downloads=4, iteration=i, ok=True,
                     exit=[0] * 4, timeout=False, samples=[seen] * 3 + [missed]) for i in range(3)]
        self.assertIn('| 3/3 | 4.0 | 3.0 |', self.render(rows))
        rows[2]['samples'].pop(0)
        self.assertIn('| unknown | unknown |', self.render(rows))

    def test_extended_rounds_still_require_unique_iterations(self):
        seen = dict(roots_sampled=2, rss_kib=4096, pss_kib=3072)
        rows = [dict(engine='maglev', case='single', downloads=2, iteration=i, ok=True,
                     exit=[0, 0], timeout=False, samples=[seen] * 3) for i in range(10)]
        self.assertIn('| 10/10 | 4.0 | 3.0 |', self.render(rows, '--rounds', '10'))
        rows[-1]['iteration'] = 0
        self.assertIn('| unknown | unknown |', self.render(rows, '--rounds', '10'))

    def test_mixed_concurrency_cannot_be_pooled(self):
        from contextlib import redirect_stderr
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.render([dict(downloads=2), dict(downloads=4)])


class AuditTest(unittest.TestCase):
    def test_current_default_and_prior_default_use_different_binaries(self):
        from competitors import build_settings
        self.assertEqual(build_settings('default'), ('maglev', 8))
        self.assertEqual(build_settings('manual8'), build_settings('default'))
        self.assertEqual(build_settings('old8'), ('baseline', 8))
        self.assertEqual(build_settings('maglev'), ('maglev', 0))

    def test_coverage_requires_no_gaps_even_after_duplicates(self):
        from origin import cover
        spans = []
        for a, b in [(8, 10), (0, 4), (7, 9), (0, 4), (1, 2)]:
            cover(spans, a, b)
        self.assertEqual(spans, [(0, 4), (7, 10)])
        cover(spans, 4, 7)
        self.assertEqual(spans, [(0, 10)])

    def test_holdout_names_are_disjoint(self):
        from holdout import PROFILES
        from run import ALL, FIELD_CASES, STRESS_CASES
        self.assertFalse(set(PROFILES).intersection([*ALL, *FIELD_CASES, *STRESS_CASES]))


class DiagnosticsTest(unittest.TestCase):
    def test_missing_coverage_does_not_hide_wall_or_invent_coverage(self):
        from field import FIELD_CASES
        from run import ALL
        controls = {'maglev': 1, 'aria': 2, 'mister': 3, 'fluxdown': 4}
        rows = []
        for case in ALL + list(FIELD_CASES):
            for engine, t in controls.items():
                for i in range(3):
                    row = json.loads(sample(engine, t)) | dict(case=case, iteration=i, phases={}, refused=0, peak=2)
                    if case == 'small' and (engine != 'maglev' or i != 1):
                        row['coverage_s'] = 0.8
                    rows.append(json.dumps(row))
        with redirect_stdout(io.StringIO()) as output:
            report(rows, 3, expanded=True)
        text = output.getvalue()
        self.assertIn('| small | incomplete | 0.8 / 2 / 0 |', text)
        self.assertIn('| 3 | 26 | 26 |', text)

    def test_holdout_rejects_incomplete_and_duplicate_runs(self):
        from compare_holdout import compare
        row = dict(engine='default', case='wide', iteration=0)
        with self.assertRaises(ValueError):
            compare([row])
        with self.assertRaises(ValueError):
            compare([row, row])
