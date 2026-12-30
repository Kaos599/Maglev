"""Verify campaign coverage and output-byte assertions without ranking builds."""
from collections import Counter
import itertools
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent / 'instrumented'))
import holdout
import run
import turnover
import unseen_profiles as unseen

def audit(folder, pattern, names, engines, rounds, count=1):
    """Track incomplete, duplicate or failed observations even after partial runs."""
    expected = set(itertools.product(names, engines, range(rounds)))
    rows = [json.loads(line) for path in sorted(folder.glob(pattern)) for line in path.read_text().splitlines()]
    seen = Counter((r['case'], r['engine'], r['iteration']) for r in rows)
    failed = []
    publication = Counter()
    for row in rows:
        files = row['publications'] if count > 1 else [row['publication']]
        assert len(files) == count
        publication.update(files)
        exits = row['exit'] if count > 1 else [row['exit']]
        assert row['ok'] == (not row['timeout'] and all(x == 'exact' for x in files) and all(code == 0 for code in exits))
        if not row['ok']:
            failed.append((row['case'],row['engine'],row['iteration'],row['exit'],row['timeout'],files))
    result = dict(group=str(folder / pattern), expected=len(expected), rows=len(rows), duplicates=[list(k) for k,n in seen.items() if n > 1], missing=sorted(expected - set(seen)), unexpected=sorted(set(seen) - expected), files=dict(publication), failures=failed)
    print(json.dumps(result,sort_keys=True))
    return result

def campaign(root, native):
    """Verify each timing and memory group from its raw shards exactly once."""
    modes = ['maglev','default','baseline'] if native else ['maglev','aria','mister','fluxdown','baseline']
    groups = [audit(root/'suite', 'matrix-*.jsonl',run.ALL,modes,5),
              audit(root/'suite','field-*.jsonl',run.FIELD_CASES,modes,5)]
    if native:
        groups += [audit(root/'unseen','speed-*.jsonl',unseen.PROFILES,unseen.MODES,unseen.ROUNDS),
                   audit(root/'unseen','memory.jsonl',unseen.MEMORY,unseen.MODES,unseen.ROUNDS,4),
                   audit(root/'regressions','speed-*.jsonl',holdout.PROFILES,unseen.MODES,4),
                   audit(root/'regressions','memory.jsonl',['metro','flat-hop','weak-peer','fast-disk'],unseen.MODES,4,4),
                   audit(root/'turnover','speed-*.jsonl',[f'{kind}-{i}' for i in range(8) for kind in ('flow','shared')],['maglev','baseline'],4)]
    bad = [g for g in groups if g['missing'] or g['duplicates'] or g['unexpected'] or g['failures']]
    raise SystemExit(1 if bad else 0)

if __name__ == '__main__':
    campaign(Path(sys.argv[1]), sys.argv[2] == 'native')
