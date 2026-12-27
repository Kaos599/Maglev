import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('worker', Path(__file__).with_name('extractor-worker.py'))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class Generic:
    @classmethod
    def ie_key(cls): return 'Generic'

    @classmethod
    def suitable(cls, url): return True


class Specific:
    @classmethod
    def ie_key(cls): return 'Specific'

    @classmethod
    def suitable(cls, url): return url.endswith('/video')


class Broken:
    @classmethod
    def ie_key(cls): return 'Broken'

    @classmethod
    def suitable(cls, url): raise ValueError('do not reveal this')


class Matcher(unittest.TestCase):
    def test_android_asset_is_the_tested_worker(self):
        root = Path(__file__).resolve().parent.parent
        asset = root / 'modules/maglev-engine/android/src/main/assets/extractor-worker.py'
        self.assertEqual(asset.read_bytes(), Path(__file__).with_name('extractor-worker.py').read_bytes())

    def test_specific_generic_and_error_are_distinct(self):
        self.assertEqual(worker.match([Generic, Specific], 'https://example.test/video'), 'specific')
        self.assertEqual(worker.match([Generic, Specific], 'https://example.test/page'), 'unknown')
        self.assertEqual(worker.match([Broken, Generic], 'https://example.test/page'), 'unknown')

    def test_bad_schemes_and_oversized_inputs_are_not_matched(self):
        for url in ['file:///video', 'https://example.test/' + 'a' * 8192, None]:
            self.assertEqual(worker.match([Generic, Specific], url), 'unknown')

    def test_multiple_requests_do_not_return_the_url(self):
        requests = ['{"url":"https://example.test/video"}', '{"url":"https://example.test/page"}', 'bad json']
        answers = [worker.respond([Generic, Specific], request) for request in requests]
        self.assertEqual(answers, [{'match': 'specific'}, {'match': 'unknown'}, {'match': 'unknown'}])
        self.assertNotIn('example.test', str(answers))

    def test_deep_non_object_request_does_not_crash(self):
        self.assertEqual(worker.respond([Specific], '[' * 5000 + ']' * 5000), {'match': 'unknown'})

    def test_json_recursion_failure_does_not_crash(self):
        with patch.object(worker.json, 'loads', side_effect=RecursionError()):
            self.assertEqual(worker.respond([Specific], '[]'), {'match': 'unknown'})

    def test_oversized_message_does_not_contaminate_next_request(self):
        source = io.BytesIO(b'x' * 20000 + b'\n' + b'{"url":"https://example.test/video"}\n')
        target = io.BytesIO()
        worker.serve([Generic, Specific], source, target)
        self.assertEqual([json.loads(line) for line in target.getvalue().splitlines()],
                         [{'match': 'unknown'}, {'match': 'specific'}])

    def test_process_uses_the_supplied_reader_for_multiple_requests(self):
        with tempfile.TemporaryDirectory() as directory:
            package = Path(directory) / 'yt_dlp'
            package.mkdir()
            (package / '__init__.py').write_text('')
            (package / 'extractor.py').write_text('''\
import sys
class Specific:
    @classmethod
    def ie_key(cls): return "Fixture"
    @classmethod
    def suitable(cls, url):
        if url.endswith("/offline"):
            try: sys.audit("socket.connect")
            except PermissionError: return False
            return True
        return url.endswith("/video")
def gen_extractor_classes(): return [Specific]
''')
            env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1', PYTHONPATH='')
            process = subprocess.run([sys.executable, str(Path(__file__).with_name('extractor-worker.py')), directory],
                                     input='{"url":"https://example.test/video"}\n{"url":"https://example.test/page"}\n{"url":"https://example.test/offline"}\n',
                                     capture_output=True, text=True, env=env, timeout=5, check=True)
            self.assertEqual([json.loads(line) for line in process.stdout.splitlines()],
                             [{'match': 'specific'}, {'match': 'unknown'}, {'match': 'unknown'}])
