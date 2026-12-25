#!/usr/bin/env python3
"""Builds the list of one public test link per site from yt-dlp's own extractor tests.

  make-list.py build <sites.json>              a new list from the installed yt-dlp
  make-list.py refresh <sites.json> <out.json> the reviewed list with this yt-dlp's newer test links

Run with yt-dlp on PYTHONPATH (a release zip works) and YTDLP_NO_LAZY_EXTRACTORS=1. The adult marks are yt-dlp's own
(age_limit, is_suitable) plus exclude.json, a second look over names and hosts. refresh never adds a site: an extractor
nobody has looked at is only counted.
"""
import collections
import json
import os
import re
import sys
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
SIGN_IN = re.compile(r'log[ -]?in|sign[ -]?in|cookie|account|password|credential|subscri|premium|member|paywall|authenticat|registr|paid', re.I)
TWO_LEVEL = {'co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'in'}


def site_of(url):
    host = (urlsplit(url).hostname or '').lower().rstrip('.')
    labels = host.split('.')
    if len(labels) > 2 and len(labels[-1]) == 2 and labels[-2] in TWO_LEVEL:
        return '.'.join(labels[-3:])
    return '.'.join(labels[-2:])


def tests_of(ie):
    tests = []
    if ie.__dict__.get('_TEST'):
        tests.append(ie.__dict__['_TEST'])
    tests.extend(ie.__dict__.get('_TESTS') or [])
    return tests


def is_web(url):
    return isinstance(url, str) and urlsplit(url).scheme in ('http', 'https') and '.' in (urlsplit(url).hostname or '')


def needs_sign_in(t):
    params = t.get('params') or {}
    if any(k in params for k in ('username', 'password', 'videopassword', 'cookiefile', 'cookiesfrombrowser', 'ap_username', 'netrc')):
        return True
    return isinstance(t.get('skip'), str) and bool(SIGN_IN.search(t['skip']))


def is_embed(url):
    """A player or embed address: not what a person pastes."""
    parts = urlsplit(url)
    return (parts.hostname or '').startswith(('embed.', 'player.', 'players.')) or bool(re.search(r'embed|iframe|/player', parts.path, re.I))


def is_playlist_test(t):
    return any(k.startswith('playlist') for k in t) or (t.get('info_dict') or {}).get('_type') == 'playlist'


def rank(t):
    """Lower is better: a live test of one video, then a playlist, then matching-only, then a skipped one."""
    if t.get('skip'):
        return 3
    if t.get('only_matching'):
        return 2
    return 1 if is_playlist_test(t) else 0


KIND = ('video', 'playlist', 'only_matching', 'skip')


def extractors():
    from yt_dlp.extractor import gen_extractor_classes
    return list(gen_extractor_classes())


def eligible(ie, deny):
    """(candidates, reason). candidates are (rank, embed, order, url) sorted best first; reason says why there are none."""
    from yt_dlp.extractor.common import SearchInfoExtractor
    from yt_dlp.extractor.generic import GenericIE
    from yt_dlp.extractor.unsupported import UnsupportedInfoExtractor
    name = ie.IE_NAME
    if issubclass(ie, UnsupportedInfoExtractor):
        return [], 'refused by yt-dlp itself (DRM or piracy list)'
    if issubclass(ie, (SearchInfoExtractor, GenericIE)) or re.search(r'(^|:)search(:|$)|search$', name, re.I) or name.startswith('generic'):
        return [], 'search or generic extractor'
    if not ie.working():
        return [], 'marked broken by yt-dlp (_WORKING False)'
    web = [t for t in tests_of(ie) if is_web(t.get('url'))]
    marked = not ie.is_suitable(17) or any((t.get('info_dict') or {}).get('age_limit', 0) >= 18 for t in tests_of(ie))
    if marked and not (web and site_of(web[0]['url']) in deny['mainstream_hosts']):
        return [], 'adult: marked by yt-dlp'
    if deny['adult_name'] and re.search(deny['adult_name'], name, re.I):
        return [], 'adult: second look'
    if deny['piracy_name'] and re.search(deny['piracy_name'], name, re.I):
        return [], 'pirated films or streams'
    if ie.__dict__.get('_LOGIN_REQUIRED'):
        return [], 'needs a sign-in'
    # On a mainstream platform only the age restricted test videos are left out.
    tests = [t for t in web if (t.get('info_dict') or {}).get('age_limit', 0) < 18]
    if not tests:
        return [], 'no test with a web address'
    open_tests = [t for t in tests if not needs_sign_in(t)]
    if not open_tests:
        return [], 'needs a sign-in'
    out = []
    for order, t in enumerate(open_tests):
        url = t['url'].split('#__youtubedl_smuggle')[0]
        site = site_of(url)
        if site in deny['adult_hosts'] or (deny['adult_name'] and re.search(deny['adult_name'], site, re.I)):
            return [], 'adult: second look'
        if site in deny['piracy_hosts']:
            return [], 'pirated films or streams'
        out.append((rank(t), is_embed(url), order, url))
    return sorted(out), None


def load_deny():
    with open(os.path.join(HERE, 'exclude.json'), encoding='utf-8') as f:
        d = json.load(f)
    return {
        'adult_hosts': set(d['adult_hosts']), 'piracy_hosts': set(d['piracy_hosts']),
        'mainstream_hosts': set(d['mainstream_hosts']),
        'adult_name': '|'.join(d['adult_names']), 'piracy_name': '|'.join(d['piracy_names']),
    }


def build(out_path):
    from yt_dlp.version import __version__
    deny = load_deny()
    excluded = collections.Counter()
    by_site = collections.defaultdict(list)
    total = 0
    for ie in extractors():
        total += 1
        cands, reason = eligible(ie, deny)
        if reason:
            excluded[reason] += 1
            continue
        r, embed, order, url = cands[0]
        by_site[site_of(url)].append((r, embed or 'embed' in ie.IE_NAME.lower(), ie.IE_NAME, url))
    sites = []
    for site, list_ in sorted(by_site.items()):
        # A page someone would paste before an embed, then the extractor named after the site, then the first by name.
        brand = re.sub(r'[^a-z0-9]', '', site.split('.')[0])
        list_.sort(key=lambda c: (c[0], c[1], re.sub(r'[^a-z0-9]', '', c[2].lower()) != brand, c[2].count(':'), c[2].lower()))
        r, _, name, url = list_[0]
        sites.append({'site': site, 'extractor': name, 'url': url, 'test': KIND[r]})
        if len(list_) > 1:
            excluded['another extractor of a site already listed'] += len(list_) - 1
    names = sorted(ie.IE_NAME for ie in extractors())
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write('{\n"ytdlp": %s,\n"extractors": %d,\n"excluded": %s,\n"names": %s,\n"sites": [\n' % (
            json.dumps(__version__), total, json.dumps(dict(excluded.most_common())), json.dumps(names)))
        f.write(',\n'.join(json.dumps(s, ensure_ascii=False) for s in sites))
        f.write('\n]\n}\n')
    print(total, 'extractors,', len(sites), 'sites', dict(excluded))


def refresh(list_path, out_path):
    from yt_dlp.version import __version__
    deny = load_deny()
    with open(list_path, encoding='utf-8') as f:
        data = json.load(f)
    classes = {ie.IE_NAME: ie for ie in extractors()}
    kept, dropped, newer = [], collections.Counter(), 0
    for s in data['sites']:
        ie = classes.get(s['extractor'])
        if ie is None:
            dropped['extractor gone in this yt-dlp'] += 1
            continue
        cands, reason = eligible(ie, deny)
        if reason:
            dropped[reason] += 1
            continue
        # Only a link on the site that was looked at.
        here = [c for c in cands if site_of(c[3]) == s['site']]
        if here and here[0][3] != s['url']:
            s = {**s, 'url': here[0][3], 'test': KIND[here[0][0]]}
            newer += 1
        kept.append(s)
    reviewed_names = set(data.get('names') or [])
    unlisted = sorted(set(classes) - reviewed_names) if reviewed_names else []
    data.update(sites=kept, ytdlp_run=__version__, dropped_on_refresh=dict(dropped), links_updated=newer,
                new_extractors_not_tested=unlisted)
    data.pop('names', None)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    print(len(kept), 'sites,', newer, 'newer links,', dict(dropped), len(unlisted), 'new extractors not tested')


if __name__ == '__main__':
    if sys.argv[1] == 'build':
        build(sys.argv[2])
    else:
        refresh(sys.argv[2], sys.argv[3])
