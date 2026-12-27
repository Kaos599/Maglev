import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('measure', Path(__file__).with_name('measure-extractor-fixtures.py'))
measure = importlib.util.module_from_spec(spec)
spec.loader.exec_module(measure)


class FakeExtractor:
    _VALID_URL = 'fixture'

    @classmethod
    def get_testcases(cls):
        return [{'url': 'https://example.test/a'}, {'url': 'file:///secret'}, {'url': 'https://example.test/b'}]

    @classmethod
    def suitable(cls, url):
        return url.endswith('/a')

    @classmethod
    def _match_valid_url(cls, url):
        return object()


class Measure(unittest.TestCase):
    def test_only_http_fixtures_are_matched_and_no_addresses_are_returned(self):
        result = measure.measure([FakeExtractor])
        self.assertEqual(result, {'extractors': 1, 'http_fixtures': 2, 'suitable': 1, 'errors': 0})
        self.assertNotIn('example.test', str(result))

    def test_compares_regex_to_actual_suitability(self):
        result = measure.compare([FakeExtractor])
        self.assertEqual(result, {'http_fixtures': 2, 'comparisons': 2, 'regex_only': 1,
                                  'suitable_only': 0, 'errors': 0})
