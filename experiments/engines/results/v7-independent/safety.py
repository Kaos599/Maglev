"""Check success and refusal deadlines independently. A valid file alone cannot pass this gate."""
import json,csv,hashlib,sys
from pathlib import Path
from analyse import save
# Published results omit executables. Match each row to the recorded build.
binaries = {}
for line in Path("linux/head-build.sha256").read_text().splitlines():
    digest, name = line.split()
    binary = Path("linux/arm64") / name
    if binary.exists():
        assert hashlib.sha256(binary.read_bytes()).hexdigest() == digest
    binaries[name] = digest
rows=[]
for p in sorted(Path('fresh').glob('*/*-adversarial.jsonl')):
    build=p.name.split('-')[0]
    for i,line in enumerate(p.read_text().splitlines(),1):
        r=json.loads(line)
        assert r['binary']==binaries[build]
        events=r['events']; hints=[v for v in events if v.get('wait')]
        wait=hints[0]['wait'] if hints else None
        gap=r['same_offset_retry_s']
        if r['published']:
            assert r['a']+r['b']==r['expected']
        state='pass' if r['ok'] else 'FAIL publication'
        if r['case'] in ('429','503','502','fallback','stale'):
            if gap is None or wait is None:state='unresolved'
            elif gap+.005<wait:state='FAIL delay'
        free=next((v.get('free') for v in events if 'free' in v),None)
        if r['case']=='full' and not free:state='unresolved'
        rows.append(dict(build=build,trial=p.parent.name,line=i,case=r['case'],parts=r['parts'],exit=r['exit'],published=r['published'],A=r['a'],B=r['b'],wait_s=wait,same_offset_s=gap,check=state))
save(Path('tables/safety'),rows)
for r in rows:
    if r['check']!='pass' and r['trial']=='safety1':print(r['build'],r['case'],r['parts'],r['check'],r['same_offset_s'])
