"""Summarize time until the origin starts serving two concurrent bodies after raising a limit."""
from pathlib import Path
import json,csv
from statistics import median
from analyse import save
def timelines(rows):
    for r in rows:
        if r['case'] not in ('recover-limit','early-wide','late-wide','early-small','late-small','sluice','flat-rate') or not r['ok']:continue
        ds=r['decisions']
        rise={'recover-limit':3,'early-wide':.73,'late-wide':2.34,'early-small':.73,'late-small':2.34,'sluice':1.73,'flat-rate':.84}[r['case']]
        two=next((d['t'] for d in ds if not d['refused'] and d['active_before']>0 and d['t']>=rise),None)
        refused=[d for d in ds if d['refused'] and d['t']<=rise]
        until=max([d['t']+(d.get('wait_s') or 0) for d in refused]+[0])
        cover=r.get('coverage_s')
        yield dict(case=r['case'],engine=r['engine'],i=r['iteration'],rise=rise,last_hint_end=until,first_overlap_s=two,
            seconds_after_rise_and_hint=round((two if two is not None else cover)-max(until,rise),5) if cover else None,
            censored=two is None,coverage_s=cover,wall_s=r['seconds'],outside_s=round(r['seconds']-cover,4) if cover else None,requests=r.get('requests'),refused=r.get('refused'),peak=r['peak'])
if __name__=='__main__':
    import sys
    for group,pattern in [('native-main','linux/native/suite/field-*.jsonl'),('native-unseen','linux/native/unseen/speed-*.jsonl'),('fresh-maglev','fresh/bench1/maglev-*.jsonl'),('fresh-head','fresh/bench1/head-*.jsonl'),('quiet','fresh/quiet/quiet.jsonl')]:
        rows=list(timelines(json.loads(l) for p in Path('.').glob(pattern) for l in p.read_text().splitlines()))
        save(Path('tables')/(group+'-profile'),rows)
        for case,e in sorted(set((x['case'],x['engine']) for x in rows)):
            rr=[x for x in rows if x['case']==case and x['engine']==e]
            print(group,case,e,len(rr),sum(x['censored'] for x in rr),*[round(median(x[k] for x in rr),4) for k in ('wall_s','coverage_s','seconds_after_rise_and_hint','peak')])
