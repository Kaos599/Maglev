import csv, statistics as s, json, hashlib
from pathlib import Path
for g,c in [('archive-unseen','date-hint'),('native-unseen','date-hint'),('fresh-maglev','fracture'),('fresh-head','fracture')]:
    a=[r for r in csv.DictReader(open('tables/'+g+'-pairs.csv')) if r['against']=='baseline' and r['candidate']=='maglev']
    b=[float(r['paired_ms']) for r in a if r['case']!=c]
    print(g, 'excluding',c,'remaining',len(b),'slower',sum(d>0 for d in b),'median ms',s.median(b))
data={(r['case'],r['iteration'],r['engine']):r for r in csv.DictReader(open('raw/observations.csv')) if r['suite']=='suite'}
pairs=[(r,data[c,i,'baseline']) for (c,i,e),r in data.items() if e=='maglev']
print(len(pairs),'archive pairs')
for k in ('wall_ms','cpu_ms','rss_kib'):
    d=[float(r[k])-float(b[k]) for r,b in pairs]
    print(k,'lower',sum(v<0 for v in d),'median',round(s.median(d),3),'totals',*[round(sum(float(p[j][k]) for p in pairs),3) for j in (0,1)])
for f,n in [('private',3),('http',4)]:
    rows=list(map(json.loads,Path('fresh/integration/'+f+'.jsonl').read_text().splitlines()))
    assert len(rows)==n and all(r['ok'] and not r['timeout'] and r['exit']==0 and r['publication']=='exact' for r in rows)
    print(f,len(rows),'exact')
for line in Path('fresh/integration/binaries.sha256').read_text().splitlines():
    h,f=line.split()
    b=Path('linux/arm64',{'measure':'measure','maglev':'head'}[Path(f).name])
    assert hashlib.sha256(b.read_bytes()).hexdigest()==h
    print(b,h)
