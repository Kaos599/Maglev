"""Summarize server events without imputing invisible client operations."""
import csv,json,sys
from pathlib import Path
from statistics import median
from collections import defaultdict,Counter
from analyse import save
traffic=[];memory=[]
sources={'native-main': 'linux/native/suite/*.jsonl','native-regressions':'linux/native/regressions/speed*.jsonl','native-turnover':'linux/native/turnover/speed*.jsonl','native-unseen':'linux/native/unseen/speed*.jsonl','translated-main':'linux/emulated/suite/*.jsonl','fresh-head':'fresh/bench1/head-*.jsonl','fresh-maglev':'fresh/bench1/maglev-*.jsonl','quiet':'fresh/quiet/quiet.jsonl'}
for group,pattern in sources.items():
    cells=defaultdict(list)
    for p in Path('.').glob(pattern):
        for line in p.read_text().splitlines():
            r=json.loads(line);cells[r['case'],r['engine']].append(r)
    for (c,e),rr in sorted(cells.items()):
        if c.startswith('bt-'):continue
        ds=[r.get('decisions',[]) for r in rr]
        hints=[(d,a[k+1:]) for a in ds for k,d in enumerate(a) if d['refused'] and d['wait_s'] is not None]
        gaps=[(d['wait_s'],next((q['t']-d['t'] for q in tail if q['offset']==d['offset']),None)) for d,tail in hints]
        desc=dict(group=group,case=c,engine=e,n=len(rr),verified=sum(r['ok'] for r in rr))
        both=all('decisions' in r for r in rr)
        traffic.append(dict(desc,requests=sum(r['requests'] for r in rr),bodies=sum(map(len,ds)) if both else None,
            repeated_start=sum(len(a)-len({v['offset'] for v in a}) for a in ds) if both else None,
            refusals=sum(r['refused'] for r in rr),hints=len(hints) if both else None,requested_s=round(sum(h for h,_ in gaps),3) if both else None,
            early_same=sum(gap is not None and gap+.005<h for h,gap in gaps) if both else None,
            missing_repeat=sum(gap is None for h,gap in gaps) if both else None,
            duplicate_B=sum(r['duplicate_bytes'] for r in rr) if all('duplicate_bytes' in r for r in rr) else None,peak=max(r['peak'] for r in rr)))
for pattern in ['linux/native/*/memory.jsonl','fresh/memory1/*.jsonl','fresh/memory2/*.jsonl']:
    for path in Path('.').glob(pattern):
        for line in path.read_text().splitlines():
            r=json.loads(line);s=r['samples'];valid=[v for v in s if v['pss_kib'] is not None]
            best=max(valid,key=lambda v:v['pss_kib'])
            memory.append(dict(group=str(path),case=r['case'],engine=r['engine'],round=r['iteration'],samples=len(s),pss_samples=len(valid),roots=best['roots_sampled'],max_gap_ms=round(max([b['t']-a['t'] for a,b in zip(s,s[1:])]+[0])*1000),pss_MiB=round(best['pss_kib']/1024,3),rss_peak_MiB=round(max(v['rss_kib'] for v in valid)/1024,3),ok=r['ok']))
save(Path('tables/traffic'),traffic);save(Path('tables/memory-samples'),memory)
for g in sources:
    for e in ['maglev','baseline','default']:
        rows=[r for r in traffic if r['group']==g and r['engine']==e]
        if rows:print(g,e,*(sum(r[k] for r in rows) for k in ['n','requests','repeated_start','refusals','hints','early_same','duplicate_B']),max(r['peak'] for r in rows))
print('PSS groups',len(memory),'max gap ms',max(r['max_gap_ms'] for r in memory),'max PSS',max(r['pss_MiB'] for r in memory),'min roots',min(r['roots'] for r in memory))
