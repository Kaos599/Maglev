"""Unranked, balanced HTTP diagnostic for frozen v7 against aria2-next 3.1.5."""
import json
import random
from pathlib import Path

MODES = ("aria8", "maglev", "aria", "default")
DIRECT = dict(size=16, rate=3, delay=.08)
CASES = {
    "direct": DIRECT,
    "redirected": dict(DIRECT, redirect=True, redirect_delay=.08),
    "distance": dict(size=16, rate=3, delay=.18),
    "shared": dict(size=16, shared=6),
}

def options(mode):
    """Apply both aria2 limits only in the matched arm."""
    if mode not in MODES:
        raise ValueError(mode)
    return ["--split=8", "--max-connection-per-server=8"] if mode == "aria8" else []

def order(i):
    """Rotate so every mode runs once at each position."""
    return MODES[i:] + MODES[:i]

def main():
    """Use the instrumented v7 collector's normal launch and exact-file check."""
    import network_gate
    import run
    network_gate.active_interfaces()
    standard = run.command
    with Path("/out/matched.jsonl").open("x") as output:
        for i in range(4):
            seed = 724619 + i
            data = random.Random(seed).randbytes(16 * 1048576)
            for case, config in CASES.items():
                for mode in order(i):
                    def command(*args):
                        argv, env = standard(*args)
                        argv[1:1] = options(mode)
                        return argv, env
                    run.command = command
                    name = "aria" if mode == "aria8" else mode
                    row = run.run(name, case, data, 35, config=config)
                    row.update(case=case, engine=mode, iteration=i, seed=seed)
                    print(json.dumps(row), file=output, flush=True)
                    print(i, case, mode, row["seconds"], row["ok"], flush=True)

if __name__ == "__main__":
    main()
