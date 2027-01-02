"""Give each translated worker its own CPU once the matching native work is done."""
from pathlib import Path
import time

def complete(cpu):
    log = Path('native', f'worker-{cpu}.log')
    data = log.read_text().splitlines()
    if len(data) < 2 or data[-2] != '+ date -u' or not data[-1].endswith('UTC 2026'):
        return False
    if cpu == 0:
        return Path('native/regressions/memory.jsonl').exists()
    return Path(f'native/suite/field-{cpu-1}.jsonl').exists()

def assign():
    used = set()
    for index in [1,2,3,0]:
        destination = Path('slots',f'cpu-{index}')
        if destination.exists():
            used.add(int(destination.read_text()))
            continue
        while True:
            candidates = [cpu for cpu in range(1,5) if cpu not in used and complete(cpu)]
            candidates.extend(cpu for cpu in (0,5,6,7) if cpu not in used and Path('slots',f'available-{cpu}').exists())
            if candidates:
                cpu = candidates[0]
                destination.write_text(f'{cpu}\n')
                used.add(cpu)
                print(time.asctime(time.gmtime()),'UTC',index,cpu,flush=True)
                break
            time.sleep(2)

if __name__ == '__main__':
    assign()
