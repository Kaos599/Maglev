"""Measure installed yt-dlp's own URL fixtures offline; never print their addresses."""
import argparse
import json
import time


def measure(classes):
    result = {'extractors': 0, 'http_fixtures': 0, 'suitable': 0, 'errors': 0}
    for extractor in classes:
        result['extractors'] += 1
        try:
            cases = list(extractor.get_testcases())
        except Exception:
            result['errors'] += 1
            continue
        for case in cases:
            url = case.get('url')
            if not isinstance(url, str) or not url.startswith(('https://', 'http://')):
                continue
            result['http_fixtures'] += 1
            try:
                result['suitable'] += bool(extractor.suitable(url))
            except Exception:
                result['errors'] += 1
    return result


def compare(classes):
    result = {'http_fixtures': 0, 'comparisons': 0, 'regex_only': 0, 'suitable_only': 0, 'errors': 0}
    urls = []
    for extractor in classes:
        try:
            urls.extend(case['url'] for case in extractor.get_testcases()
                        if isinstance(case.get('url'), str) and case['url'].startswith(('https://', 'http://')))
        except Exception:
            result['errors'] += 1
    result['http_fixtures'] = len(urls)
    for url in urls:
        for extractor in classes:
            try:
                if not extractor._VALID_URL:
                    continue
                regex = extractor._match_valid_url(url) is not None
                suitable = bool(extractor.suitable(url))
                result['comparisons'] += 1
                result['regex_only'] += regex and not suitable
                result['suitable_only'] += suitable and not regex
            except Exception:
                result['errors'] += 1
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit', type=int, default=300)
    parser.add_argument('--compare', action='store_true', help='compare each URL with every selected extractor')
    args = parser.parse_args()
    if args.limit < 1:
        parser.error('--limit must be positive')
    from yt_dlp.extractor import gen_extractor_classes
    from yt_dlp.version import __version__
    start = time.perf_counter()
    classes = gen_extractor_classes()[:args.limit]
    result = compare(classes) if args.compare else measure(classes)
    result['yt_dlp_version'] = __version__
    result['seconds'] = round(time.perf_counter() - start, 3)
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()
