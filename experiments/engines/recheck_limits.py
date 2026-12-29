"""Run only on isolated loopback. Exercise an answered trial and the prior size cliff."""
import json
from pathlib import Path
import random
import socket
import sys
from run import run, MIB

if __name__ == '__main__':
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        raise SystemExit('requires isolated loopback')
    with Path(sys.argv[1]).open('x') as output:
        for i in range(4):
            raw = random.Random(9025 + i).randbytes(32 * MIB + 1)
            order = [(engine, extra) for extra in (0, 1) for engine in ('maglev', 'default')]
            for engine, extra in order[i:] + order[:i]:
                case = 'plus1' if extra else 'exact'
                row = run(engine, case, raw[:32 * MIB + extra], 20, config=dict(shared=10, delay=.031))
                print(json.dumps(dict(row, engine=engine, case=case, iteration=i)), file=output, flush=True)
                assert row['ok'] and row['peak'] <= (16 if engine == 'maglev' else 8)
        for seconds in (30, 48):
            row = run('maglev', 'retry', raw[:-1], seconds + 30, config=dict(rate=1, retry_once=seconds))
            print(json.dumps(dict(row, engine='maglev', case='retry', delay=seconds)), file=output, flush=True)
            assert row['ok'] and row['peak'] > 4 and row['retry_gap'] >= seconds
