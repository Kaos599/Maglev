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


class UnseenTest(unittest.TestCase):
    def test_each_worker_owns_whole_cases_and_order_is_balanced(self):
        from unseen import MEMORY, MODES, PROFILES, ROUNDS, SHARDS, order
        from run import ALL, FIELD_CASES, STRESS_CASES
        from holdout import PROFILES as old_profiles
        self.assertCountEqual([c for shard in SHARDS for c in shard], list(PROFILES))
        self.assertFalse(set(PROFILES).intersection([*ALL, *FIELD_CASES, *STRESS_CASES, *old_profiles]))
        for memory, profiles in [(False, PROFILES), (True, MEMORY)]:
            for case in profiles:
                rounds = [order(case, i, memory) for i in range(ROUNDS)]
                for position in zip(*rounds):
                    self.assertCountEqual(position, MODES)

    def test_missing_and_calendar_retry_headers_have_distinct_delays(self):
        from origin import retry_hint
        self.assertEqual(retry_hint(None, 0.25), ({}, None))
        self.assertEqual(retry_hint(1, 0.25), ({'Retry-After': '1'}, 1))
        self.assertEqual(retry_hint('date', 0.25), ({'Retry-After': 'Thu, 01 Jan 1970 00:00:02 GMT'}, 1.75))

    def test_rollup_includes_children_and_does_not_invent_missing_fields(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from memory_suite import memory
        with TemporaryDirectory() as tmp, patch('memory_suite.Path', return_value=Path(tmp)):
            for pid, parent in [(10, 1), (11, 10), (20, 1)]:
                proc = Path(tmp) / str(pid)
                proc.mkdir()
                (proc / 'stat').write_text(f'{pid} (process) R {parent}')
                (proc / 'smaps_rollup').write_text(
                    'Rss: 2048 kB\nPss: 1024 kB\nPss_Anon: 256 kB\n' +
                    ('Pss_File: 768 kB\n' if pid != 11 else ''))
            row = memory([10])
        self.assertEqual(row, dict(processes=2, roots_sampled=1, rss_kib=4096, pss_kib=2048,
                                   pss_anon_kib=512, pss_file_kib=None, pss_shmem_kib=None))

    def test_split_is_taken_at_peak_pss_and_requires_concurrent_roots(self):
        from unseen_report import memory_peak
        base = dict(roots_sampled=4, rss_kib=8000, pss_kib=3100, pss_anon_kib=3000)
        peak = base | dict(rss_kib=7500, pss_kib=4500, pss_anon_kib=2500)
        row = dict(samples=[base, peak, peak | dict(roots_sampled=3, pss_kib=5000)])
        self.assertEqual(memory_peak(row), {})
        row['samples'].append(base)
        self.assertEqual(memory_peak(row), peak | dict(rss_kib=8000))

    def test_missing_or_mixed_evidence_cannot_produce_a_comparison(self):
        from pathlib import Path
        from unseen import FIRST_SEED, MEMORY, MIB, MODES, PROFILES, ROUNDS, sha256
        from unseen_report import checked
        digest = sha256(Path(__file__).with_name('unseen_profiles.py'))
        rows = [dict(case=case, engine=mode, iteration=i, size=int(cfg['size'] * MIB),
                     profiles_sha256=digest, seed=FIRST_SEED+i, cpu=0, cpu_max=None,
                     binaries=dict(baseline='a', maglev='b', measure='c'), timeout=False, ok=True,
                     **(dict(downloads=4, exit=[0]*4) if memory else dict(exit=0)))
                for memory, cases in [(False, PROFILES), (True, MEMORY)] for case, cfg in cases.items()
                for mode in MODES for i in range(ROUNDS)]
        self.assertEqual(len(checked(rows)), 256)
        for broken in [rows[:-1], rows + rows[:1]]:
            with self.assertRaises(ValueError):
                checked(broken)
        for change in [dict(ok=False), dict(exit=1), dict(timeout=True), dict(cpu=1),
                       dict(seed=0), dict(binaries=dict(baseline='a', maglev='z', measure='c'))]:
            with self.assertRaises(ValueError):
                checked([rows[0] | change, *rows[1:]])

    def test_paired_changes_preserve_rounds(self):
        from unseen_report import paired
        # Independent medians would give +1.0 s, while paired differences are -1, -1, +2 and +3.
        self.assertEqual(paired([1, 4, 10, 13], [2, 2, 11, 10]), '+0.5000 | +10.5% | 2/4')


class RecoveryReportTest(unittest.TestCase):
    def test_paired_change_uses_same_rotation_and_preserves_failures(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from paired_recovery import paired
        import json

        rows = [dict(engine=mode, case='fixture', iteration=i, seconds=t, ok=True, exit=0,
                     timeout=False, size=20, sent=21, cpu_s=.1, rss_kib=12, requests=3, refused=0)
                for mode, times in [('baseline', [1, 4, 5]), ('maglev', [2, 3, 10])]
                for i, t in enumerate(times)]
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'measurements.jsonl'

            def compare(data):
                path.write_text(''.join(json.dumps(row) + '\n' for row in data))
                return list(paired([path], ['fixture'], ['baseline', 'maglev'], 3))

            self.assertEqual(compare(rows)[0][4:6], ['+1000.00', '1'])
            self.assertRaises(ValueError, compare, rows[:-1])
            self.assertRaises(ValueError, compare, rows + rows[:1])
            rows[0]['ok'] = False
            self.assertEqual(compare(rows)[0][2], 'incomplete')

    def test_archive_rejects_substituted_shards_seeds_and_binary_manifests(self):
        from hashlib import sha256
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from recovery_inputs import check_inputs

        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / 'pilot'
            folder.mkdir()
            paths = [folder / f'speed-{i}.jsonl' for i in range(4)]
            for i, path in enumerate(paths):
                path.write_text(str(i))
            settings = folder / 'settings.txt'
            settings.write_text('rounds=4\nseed=91573\n')
            binaries = folder / 'binaries.sha256'
            binaries.write_text('a  baseline\nb  maglev\nc  measure\n')
            (root / binaries.name).write_bytes(binaries.read_bytes())
            manifest = folder / 'inputs.sha256'

            def save_hashes():
                manifest.write_text(''.join(f'{sha256(p.read_bytes()).hexdigest()}  {p.name}\n'
                                            for p in [settings, binaries, *paths]))

            save_hashes()
            check_inputs(paths, 'pilot')
            paths[0].write_text('substitute')
            self.assertRaises(ValueError, check_inputs, paths, 'pilot')
            paths[0].write_text('0')
            settings.write_text('rounds=4\nseed=1\n')
            save_hashes()
            self.assertRaises(ValueError, check_inputs, paths, 'pilot')
            settings.write_text('rounds=4\nseed=91573\n')
            binaries.write_text('a  baseline\nz  maglev\nc  measure\n')
            save_hashes()
            self.assertRaises(ValueError, check_inputs, paths, 'pilot')

    def test_refusal_counts_use_the_next_matching_offset_within_each_transfer(self):
        from unseen_report import offset_retries

        def event(t, offset, active, delay=None):
            return dict(t=t, offset=offset, active_before=active, refused=delay is not None, wait_s=delay)

        rows = [dict(decisions=[event(0, 8, 3, 1), event(.1, 9, 2, 1), event(.2, 8, 2),
                                event(.3, 8, 3), event(.4, 9, 2), event(.5, 10, 2, 1)]),
                dict(decisions=[event(0, 10, 2), event(1, 4, 1, 3), event(4, 4, 1)])]
        self.assertEqual(offset_retries(rows), (4, 2, 1))
