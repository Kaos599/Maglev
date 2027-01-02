import unittest
from recompute import comparison, summarize_memory, observed_repeats, keyed


def compare(a, b):
    return comparison(
        [dict(wall_ms=x, cpu_ms=20) for x in a], [dict(wall_ms=x, cpu_ms=10) for x in b]
    )


class Checks(unittest.TestCase):
    def test_strict_cutoffs(self):
        self.assertFalse(compare([95] * 5, [100] * 5)["clear"])
        self.assertFalse(compare([46] * 5, [50] * 5)["clear"])
        self.assertTrue(compare([45] * 5, [50] * 5)["clear"])
        self.assertFalse(compare([1, 10, 31, 41], [5, 9, 60, 40])["clear"])

    def test_keep_paired_and_marginal_separate(self):
        c = compare([10, 25, 40], [35, 15, 50])
        self.assertEqual(c["difference_ms"], -10)
        self.assertEqual(c["paired_ms"], -10)
        c = compare([10, 30, 40], [50, 20, 42])
        self.assertEqual(c["difference_ms"], -12)
        self.assertEqual(c["paired_ms"], -2)
        self.assertEqual(c["faster"], 2)
        self.assertEqual(c["d_cpu_ms"], 10)
        self.assertEqual(c["slower"], 1)

    def test_memory_anon_at_pss_peak(self):
        data = [
            dict(
                t=i,
                pss_kib=a,
                pss_anon_kib=b,
                pss_file_kib=a - b,
                pss_shmem_kib=0,
                rss_kib=5000,
                roots_sampled=4,
            )
            for i, (a, b) in enumerate([(2500, 2000), (3000, 1000)])
        ]
        r = summarize_memory(data)
        self.assertEqual(r["pss_kib"], 3000)
        self.assertEqual(r["at_peak_anon_kib"], 1000)
        self.assertEqual(r["max_anon_kib"], 2000)

    def test_repeat_offset_and_other_requests(self):
        data = [
            dict(t=t, offset=o, refused=w > 0, wait_s=w or None)
            for t, o, w in [(0, 1, 1), (0.2, 2, 0), (0.99, 1, 0)]
        ]
        r = observed_repeats(data)
        self.assertEqual(r["early_repeats"], 1)
        self.assertEqual(r["early_requests"], 2)
        self.assertEqual(r["repeats"], 1)

    def test_duplicate_and_missing(self):
        row = dict(case="a", engine="b", iteration=0)
        with self.assertRaises(ValueError):
            keyed([row, row], 1, ["b"], 1)
        with self.assertRaises(ValueError):
            keyed([row], 1, ["b"], 2)
