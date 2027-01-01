"""Signal CPUs after the independent group completes its last verified row."""
from pathlib import Path
import time
import json

outputs = {
    6: ("../fresh/bench1/head-1.jsonl", 60),
    7: ("../fresh/bench1/head-2.jsonl", 60),
    5: ("../fresh/bench1/head-0.jsonl", 80),
    0: ("../fresh/memory1/head-memory.jsonl", 48),
}
done = {}
while len(done) < 4 or not all(v is None for v in done.values()):
    for cpu, (file, expected) in outputs.items():
        if cpu not in done:
            if not Path(file).exists():
                continue
            rows = [line for line in Path(file).read_text().splitlines() if line.strip()]
            if len(rows) != expected:
                continue
            try:
                json.loads(rows[-1])
            except ValueError:
                continue
            done[cpu] = time.monotonic() + 4
            print(time.asctime(time.gmtime()), cpu, 'last row', len(rows), flush=True)
        elif done[cpu] is not None and time.monotonic() >= done[cpu]:
            Path('slots', f'available-{cpu}').write_text('available\n')
            done[cpu] = None
            print(time.asctime(time.gmtime()), cpu, 'available', flush=True)
    time.sleep(1)
