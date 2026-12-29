"""Do not mix campaigns or pool measurements from separate binaries."""
from pathlib import Path
from collections import defaultdict,Counter
from statistics import median
import csv
from analyse import save
out=[]
for p in sorted(Path('tables').glob('*-pairs.csv')):
    if 'memory' in p.name:continue
    name=p.name[:-10]
    pairs=defaultdict(list)
    for r in csv.DictReader(p.open()):pairs[(r['candidate'],r['against'])].append(r)
    for (e,b),rr in pairs.items():
        get=lambda k:[float(r[k]) for r in rr if r[k]!='']
        out.append(dict(group=name,engine=e,against=b,cases=len(rr),median_paired_ms=round(median(get('paired_ms')),3),
           paired_slower=sum(x>0 for x in get('paired_ms')),median_pct=round(median(get('pct')),3),median_cpu_ms=round(median(get('cpu_ms')),3),
           median_rss_KiB=round(median(get('rss_KiB')),2),more5=sum(x>5 for x in get('pct')),less5=sum(x<-5 for x in get('pct')),
           gains=', '.join(r['case'] for r in rr if float(r['pct'])<-5),losses=', '.join(r['case'] for r in rr if float(r['pct'])>5),
           omit_stable_gains=sum(float(r['omit_max_ms'])<0 for r in rr),omit_stable_losses=sum(float(r['omit_min_ms'])>0 for r in rr)))
save(Path('tables/overview'),out)
for p in sorted(Path('tables').glob('*-leads.csv')):
    rr=list(csv.DictReader(p.open()))
    for j in range(-1,5):
        cases=[r for r in rr if int(r['omit'])==j]
        print(p.name,j,len(cases),sum(r['fastest']=='True' for r in cases),[r['case'] for r in cases if r['lead']=='True'])
