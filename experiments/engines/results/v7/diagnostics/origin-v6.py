"""Run from experiments/engines with PYTHONPATH=. in the isolated namespace."""
import socket
from run import run, FIELD_CASES, CASES, random, MIB, json

if {name for _, name in socket.if_nameindex()} != {'lo'}:
    raise SystemExit('requires isolated loopback')
with open('origin-v6.jsonl', 'x') as output:
    for name in ['recover-limit', 'edge-redirect', 'distance', 'slow-lane', 'disconnect', 'elastic', 'opens-up']:
        cfg = dict((FIELD_CASES | CASES)[name], decisions=True)
        row = run('baseline', name, random.Random(91573).randbytes(cfg['size'] * MIB), 40, config=cfg)
        print(json.dumps(dict(row, case=name)), file=output, flush=True)
        if not row['ok']:
            raise SystemExit(name)
