"""Separate release invocations. One fixture and one process group per row."""
import sys,os,hashlib,json,random,shutil,tempfile,runpy,traceback
from pathlib import Path
from verify import isolate
import run,memory_suite
protocol=Path('/work/protocol.json').read_bytes()
assert hashlib.sha256(protocol).hexdigest()=='8c0854c7e209e01a4bc1072e104c74377e66a2c139bc5183043a9b510f5ba7d3'
p=json.loads(protocol)
group,task=sys.argv[1:]
meta=dict(isolate(),group=group,binaries={},protocol_sha256=hashlib.sha256(protocol).hexdigest())
with tempfile.TemporaryDirectory() as tmp:
    for name in ['maglev','baseline','measure']:
        path=Path(tmp)/name
        shutil.copy(Path('/engines')/(group if name=='maglev' else name),path)
        meta['binaries'][name]=hashlib.sha256(path.read_bytes()).hexdigest()
    os.environ['MAGLEV_BENCH_ENGINES']=tmp
    out=Path('/out')/(group+'-'+task+'.jsonl')
    if task in ['recheck','recheck_limits']:
        sys.argv=[task,str(out)]
        src=Path('/h',task+'.py').read_text()
        guard="if {name for _, name in socket.if_nameindex()} != {'lo'}:"
        assert src.count(guard)==1
        print(meta,flush=True)
        exec(compile(src.replace(guard,'if not isolate():'),task,'exec'),{'__name__':'__main__','isolate':isolate})
        sys.exit()
    mem=task=='memory'
    with out.open('x') as f:
        for i in range((p['memory'] if mem else p)['rounds']):
            for j,case in enumerate(p['profiles']):
                if mem and case not in p['memory']['cases']:continue
                if not mem and j%3!=int(task):continue
                cfg=p['profiles'][case];seed=p['seed']+i;size=int(cfg['size']*(1<<20))
                data=None if mem else random.Random(seed).randbytes(size)
                k=(j+i)%4
                for e in p['engines'][k:]+p['engines'][:k]:
                    try:
                        if mem:r=memory_suite.run(e,case,4,90,.025,config=cfg,seed=seed)
                        else:r=run.run(e,case,data,45,config=cfg)
                    except Exception:r=dict(ok=False,error=traceback.format_exc())
                    r.update(meta,case=case,engine=e,iteration=i,seed=seed,size=size)
                    print(json.dumps(r),file=f,flush=True)
