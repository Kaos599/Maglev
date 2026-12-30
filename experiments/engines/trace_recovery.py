"""Use the optional patch on the v6 engine in an isolated network with only loopback."""
import json
import os
from pathlib import Path
import random
import socket
import sys

from field import FIELD_CASES
from origin import CASES, MIB
from run import STRESS_CASES, run


def main(output):
    if {name for _, name in socket.if_nameindex()} != {'lo'}:
        raise SystemExit('requires isolated loopback')
    profiles = {**CASES, **FIELD_CASES, **STRESS_CASES}
    cases = ('recover-limit', 'elastic', 'opens-up', 'cap-returns', 'shared-cap',
             'delayed-limit', 'edge-redirect', 'slow-lane', 'disconnect', 'distance', 'per-flow')
    with (output / 'transfers.jsonl').open('x') as rows:
        for case in cases:
            config = profiles[case]
            data = random.Random(91573).randbytes(int(config['size'] * MIB))
            os.environ['MAGLEV_HTTP_TRACE'] = str(output / f'{case}.jsonl')
            result = run('maglev', case, data, 40, config=config)
            print(json.dumps(dict(result, case=case)), file=rows, flush=True)
            if not result['ok']:
                raise SystemExit(f'{case} failed verification')
            events = [json.loads(line) for line in (output / f'{case}.jsonl').read_text().splitlines()]
            if not any(e['event'] == 'publication' and e['written'] == len(data) for e in events):
                print(f'{case} missing publication or write count mismatch', file=sys.stderr)


if __name__ == '__main__':
    main(Path(sys.argv[1]).resolve())
