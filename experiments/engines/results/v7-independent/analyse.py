"""Blind, same-case same-round analysis. No project reporter imports."""
import sys,json,csv,collections,itertools
from statistics import median as med
from pathlib import Path
def clear(a,b):
    """Both thresholds use rival medians. A strict majority must also be faster."""
    return (med(b)-med(a)>.00400000001 and med(a)<med(b)*.95-1e-12 and sum(x<y for x,y in zip(a,b))>len(a)/2)
def compare(a,b):
    """Differences of medians can disagree with medians of paired differences."""
    return dict(a_s=med(a),b_s=med(b),paired_ms=round(med(x-y for x,y in zip(a,b))*1000,3),
      separate_ms=round((med(a)-med(b))*1000,3),pct=round((med(a)/med(b)-1)*100,3),
      paired_pct=round(med((x/y-1)*100 for x,y in zip(a,b)),3),
      faster=sum(x<y for x,y in zip(a,b)),lead=clear(a,b))
def save(path,rows):
    if not rows:return
    with path.with_suffix('.csv').open('w') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    with path.with_suffix('.md').open('w') as f:
        print('# '+path.stem.replace('-',' ').title()+'\n',file=f)
        print('| '+' | '.join(rows[0])+' |',file=f)
        print('|'+'---|'*len(rows[0]),file=f)
        for r in rows:
            print('| '+' | '.join('—' if v is None else str(round(v,4) if isinstance(v,float) else v) for v in r.values())+' |',file=f)
def peak(r):
    """Pick components from the same observation as the peak total."""
    p=max((v for v in r['samples'] if v.get('pss_kib') is not None),key=lambda v:v['pss_kib'],default={})
    return {**r,**p,'roots':max([s.get('roots_sampled',0) for s in r['samples']]+[0])}
def report(name,paths,rounds,modes):
    base=Path('tables')/name
    cells=collections.defaultdict(dict);rows=[];pairs=[];omit=[];fail=[];rank=[];traces=[]
    for path in paths:
        for no,line in enumerate(path.read_text().splitlines(),1):
            r=json.loads(line)
            if 'samples' in r:r=peak(r)
            e=r['engine'];c=r['case'];i=r['iteration']
            assert i not in cells[c,e],(path,c,e,i)
            cells[c,e][i]=r
            if not r['ok'] or r.get('timeout'):fail.append(dict(file=str(path),line=no,case=c,engine=e,i=i))
            if 'decisions' in r:
                for k,d in enumerate(r['decisions']):
                    if not d['refused']:continue
                    later=r['decisions'][k+1:]
                    same=next((q for q in later if q['offset']==d['offset']),None)
                    gap=same['t']-d['t'] if same else None
                    traces.append(dict(case=c,engine=e,iteration=i,offset=d['offset'],wait=d['wait_s'],retry_s=gap,early=(gap is not None and d['wait_s']!=None and gap+.005<d['wait_s'])))
    def median_key(rr,key,scale=1):
        vals=[r.get(key) for r in rr]
        if not vals or None in vals:return None
        return round(med(vals)*scale,4)
    for c in sorted({k[0] for k in cells}):
        good={}
        for e in modes:
            rr=[x for i,x in sorted(cells[c,e].items()) if x['ok'] and not x.get('timeout')]
            assert set(cells[c,e])<=set(range(rounds))
            row=dict(case=c,engine=e,ok=len(rr),expected=rounds)
            if len(rr)==rounds:good[e]=rr
            else:rr=[]
            m=lambda key,scale=1:median_key(rr,key,scale)
            row.update(wall_s=m('seconds'))
            if 'memory' in name:
                row.update(pss=m('pss_kib',1/1024),anon=m('pss_anon_kib',1/1024),file=m('pss_file_kib',1/1024),shmem=m('pss_shmem_kib',1/1024),rss=m('rss_kib',1/1024),min_concurrent=min([r['roots'] for r in rr],default=None),roots_at_peak=min([r.get('roots_sampled',0) for r in rr],default=None))
            else:
                for r in rr:
                    r['goodput']=r['size']/1048576/r['seconds']
                    if 'sent'in r:r['excess']=r['sent']-r['size']
                row.update(MiBs=m('goodput'),cpu_ms=m('cpu_s',1000),rss_MiB=m('rss_kib',1/1024),requests=m('requests'),refused=m('refused'),excess_B=m('excess'),peak=m('peak'),coverage_s=m('coverage_s'))
            rows.append(row)
        metric='pss_kib' if 'memory' in name else 'seconds'
        for e,b in itertools.chain((('maglev',x) for x in modes if x!='maglev'),[('default','old8')]):
            if e not in good or b not in good:continue
            left,right=good[e],good[b]
            assert all(l.get('size')==r.get('size') and l.get('seed')==r.get('seed') for l,r in zip(left,right))
            if any(not r.get(metric) for r in left+right):continue
            def delta(k,scale):
                if any(r.get(k)==None for r in left+right):return None
                return round(med((l[k]-r[k])*scale for l,r in zip(left,right)),3)
            info=dict(case=c,candidate=e,against=b)
            if metric!='seconds':
                pairs.append(dict(info,a_MiB=median_key(left,metric,1/1024),b_MiB=median_key(right,metric,1/1024),paired_MiB=delta(metric,1/1024),anon_MiB=delta('pss_anon_kib',1/1024),file_MiB=delta('pss_file_kib',1/1024)))
                continue
            def calc(j):
                return compare(*[[r[metric] for i,r in enumerate(rr) if i!=j] for rr in [left,right]])
            loo=[calc(j) for j in range(rounds)]
            pairs.append(dict(info,**calc(-1),cpu_ms=delta('cpu_s',1000),rss_KiB=delta('rss_kib',1),requests=delta('requests',1),refusals=delta('refused',1),excess_B=delta('excess',1),peak=delta('peak',1),omit_min_ms=min(t['paired_ms'] for t in loo),omit_max_ms=max(t['paired_ms'] for t in loo)))
            omit.extend(dict(info,omit=j,**v) for j,v in enumerate(loo))
        rivals=['aria','mister','fluxdown']
        if all(e in good for e in ['maglev']+rivals):
            for j in range(-1,rounds):
                v=lambda e:[r['seconds'] for i,r in enumerate(good[e]) if j!=i]
                rank.append(dict(case=c,omit=j,lead=all(clear(v('maglev'),v(e)) for e in rivals),fastest=med(v('maglev'))<min(med(v(e)) for e in rivals)))
    for key,x in [('medians',rows),('pairs',pairs),('omit',omit),('failed',fail),('leads',rank),('delays',traces),('regressions',[r for r in pairs if r.get('paired_ms',0)>0 or r.get('separate_ms',0)>0 or r.get('paired_MiB',0)>0])]:
        save(Path(str(base)+'-'+key),x)
    print(name,len(cells),sum(map(len,cells.values())),len(fail),'failures')
if __name__=='__main__':
    report(sys.argv[1],list(map(Path,sys.argv[4:])),int(sys.argv[2]),sys.argv[3].split(','))
