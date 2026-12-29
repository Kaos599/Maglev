"""Separate load sensitivity repeat. Never used to replace an earlier observation."""
from pathlib import Path
import os,random,json,hashlib
from verify import isolate
import turnover,run
from holdout import PROFILES
from field import FIELD_CASES
cfg=json.loads(Path('/work/quiet-protocol.json').read_text())
sweep=int(Path('/h/results/v7/turnover/seed.txt').read_text())
cases=dict(PROFILES,**FIELD_CASES,**json.loads(Path('/work/protocol.json').read_text())['profiles'])
for i,a,b in turnover.profiles(sweep):
    cases['flow-'+str(i)]=a; cases['shared-'+str(i)]=b
meta=isolate();assert meta['cpu']==[cfg['cpu']]
meta['binaries']={name:hashlib.sha256(Path('/engines',name).read_bytes()).hexdigest() for name in ('baseline','maglev','measure')}
with open('/out/quiet.jsonl','x') as output:
    for i in range(cfg['rounds']):
        seed=cfg['seed']+i
        for j,case in enumerate(cfg['cases']):
            config=dict(cases[case],decisions=True)
            payload=random.Random(seed).randbytes(int(config['size']*1048576))
            for e in cfg['engines'][::(-1 if (i+j)%2 else 1)]:
                row=run.run(e,case,payload,45,config=config)
                print(json.dumps(dict(row,**meta,engine=e,case=case,iteration=i,seed=seed,config=config)),file=output,flush=True)
