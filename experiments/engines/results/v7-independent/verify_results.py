"""Cross-check frozen definitions, result cardinality, hashes and control pairings."""
import hashlib,json,glob,itertools,collections,csv
from pathlib import Path
def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()
p=json.loads(Path('fresh/protocol.json').read_text())
assert sha('fresh/protocol.json')=='8c0854c7e209e01a4bc1072e104c74377e66a2c139bc5183043a9b510f5ba7d3'
for group in ('head','maglev'):
    bins={n:sha('linux/arm64/'+(group if n=='maglev' else n)) for n in ['measure','maglev','baseline']}
    for k in ['bench1','memory1','memory2']:
        rr=[json.loads(l) for f in Path('fresh',k).glob(group+'-*.jsonl') for l in f.read_text().splitlines()]
        keys=[(r['case'],r['engine'],r['iteration']) for r in rr]
        mem=k.startswith('memory')
        cases=p['memory']['cases'] if mem else p['profiles']
        assert len(keys)==len(set(keys))
        assert set(keys)==set(itertools.product(cases,p['engines'],range(4 if mem else 5)))
        for r in rr:
            assert r['binaries']==bins and r['protocol_sha256']==sha('fresh/protocol.json')
            assert r['seed']==p['seed']+r['iteration'] and r['size']==int(p['profiles'][r['case']]['size']*1048576)
            assert r['cpu']==[0 if mem else 5+list(p['profiles']).index(r['case'])%3]
            assert r['quota']=='100000 100000'
            if mem:assert max(x['roots_sampled'] for x in r['samples'])==4
        print(k,group,len(rr),sum(bool(r['ok']) for r in rr),'verified batches' if mem else 'verified transfers')
for f in sorted(Path('fresh/safety1').glob('*adversarial.jsonl')):
    rows=list(map(json.loads,f.read_text().splitlines()))
    assert len(rows)==20
    assert all(r['sha256']==hashlib.sha256(b'A'*6291456+b'B'*6291456).hexdigest() for r in rows if r['case']=='rotate')
    assert all('storage_full' in r['stderr'] and not r['published'] for r in rows if r['case']=='full')
    print(f,len(rows),'mixed',sum(r['a']>0 and r['b']>0 for r in rows))
for f in sorted(Path('fresh/safety1').glob('*recheck*.jsonl')):
    rows=list(map(json.loads,f.read_text().splitlines()))
    assert len(rows)==(18 if 'limits' in f.name else 10) and all(r['ok'] for r in rows)
    assert all(r['retry_gap']>=r['delay'] for r in rows if 'delay' in r)
    print(f,len(rows),'expected')
q=json.loads(Path('fresh/quiet-protocol.json').read_text())
rr=[json.loads(l) for l in Path('fresh/quiet/quiet.jsonl').read_text().splitlines()]
assert len(rr)==56 and len(set((r['engine'],r['case'],r['iteration']) for r in rr))==56
assert all(r['seed']==q['seed']+r['iteration'] and r['case'] in q['cases'] and r['cpu']==[5] for r in rr)
print('quiet',len(rr),sum(r['ok'] for r in rr),'verified')
