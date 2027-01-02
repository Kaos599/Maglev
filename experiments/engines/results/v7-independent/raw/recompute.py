"""Independent archive analysis. Reads data and manifests, never archived reports."""

from collections import Counter
from csv import DictWriter
from hashlib import sha256
from pathlib import Path
from statistics import median
import json
import random

ROOT = Path(__file__).resolve().parent
ARCH = ROOT.parent / "source/experiments/engines/results/v7"
MEASURE = ROOT.parent / "measure/experiments/engines"
RIVALS = ["aria", "mister", "fluxdown"]
MODES = ["baseline", "maglev", "old8", "default"]
RUNS = {
    "suite": (26, ["maglev", *RIVALS, "baseline"], 5),
    "pilot": (9, MODES, 4),
    "regressions": (12, MODES, 4),
    "unseen": (13, MODES, 4),
    "turnover": (16, MODES[:2], 4),
    "regressions-memory": (4, MODES, 4),
    "unseen-memory": (3, MODES, 4),
}
MEM_SIZE = {
    "metro": 13.375,
    "flat-hop": 5.625,
    "weak-peer": 19.875,
    "fast-disk": 86.375,
}
MIB = 1 << 20


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def load(path):
    return list(map(json.loads, path.read_text().splitlines()))


def write(name, rows):
    """Use the union of headings because torrent and HTTP observations differ."""
    with (ROOT / (name + ".csv")).open("w") as f:
        w = DictWriter(
            f,
            fieldnames=list(dict.fromkeys(k for r in rows for k in r)),
            lineterminator="\n",
        )
        w.writeheader()
        for r in rows:
            w.writerow(
                {k: round(v, 7) if isinstance(v, float) else v for k, v in r.items()}
            )


def hashes(path):
    return {
        p: h
        for h, p in (line.split(maxsplit=1) for line in path.read_text().splitlines())
    }


def verify():
    """Check every raw JSONL and the frozen measurement inputs against their manifests."""
    checks = []
    for file, base in [
        (ARCH / "campaign.sha256", ARCH),
        (ARCH / "scripts.sha256", MEASURE),
        *((f, f.parent) for f in ARCH.glob("*/inputs.sha256")),
    ]:
        for p, h in hashes(file).items():
            if file.name == "campaign.sha256" and not p.endswith(
                (
                    ".jsonl",
                    ".sha256",
                    "settings.txt",
                    "seed.txt",
                    "revision.txt",
                    "revisions.txt",
                )
            ):
                continue
            actual = digest(base / p)
            checks.append(
                dict(
                    manifest=str(file.relative_to(ARCH)),
                    file=p,
                    hash=actual,
                    ok=actual == h,
                )
            )
    write("hashes", checks)
    assert all(r["ok"] for r in checks), [r for r in checks if not r["ok"]]
    for suite in ["suite", "pilot", "regressions", "turnover", "unseen"]:
        assert (
            hashes(ARCH / "binaries.sha256").items()
            <= hashes(ARCH / suite / "binaries.sha256").items()
        )
    for label in ["matrix", "field"]:
        shards = b"".join(
            (ARCH / "suite" / f"{label}-{i}.jsonl").read_bytes() for i in range(4)
        )
        assert shards == (ARCH / "suite" / f"{label}.jsonl").read_bytes()
    return len(checks)


def keyed(rows, ncases, modes, n):
    """Reject repeated or missing design cells rather than pairing adjacent file lines."""
    grouped = {}
    for r in rows:
        key = r["case"], r["engine"], r["iteration"]
        if key in grouped:
            raise ValueError(("duplicate", key))
        grouped[key] = r
    cases = sorted({k[0] for k in grouped})
    expected = {(case, e, i) for case in cases for e in modes for i in range(n)}
    if len(cases) != ncases or set(grouped) != expected:
        raise ValueError(("mismatch", expected ^ set(grouped)))
    return cases, grouped


def summarize_memory(samples):
    """Compute maxima at distinct times and a co-sampled breakdown of peak PSS."""
    valid = [s for s in samples if s["pss_kib"] is not None]
    p = max(valid, key=lambda s: s["pss_kib"])
    return dict(
        pss_kib=p["pss_kib"],
        at_peak_anon_kib=p["pss_anon_kib"],
        at_peak_file_kib=p["pss_file_kib"],
        at_peak_shmem_kib=p["pss_shmem_kib"],
        at_peak_roots=p["roots_sampled"],
        all_roots_peak_kib=max(s["pss_kib"] for s in valid if s["roots_sampled"] == 4),
        max_anon_kib=max(s["pss_anon_kib"] for s in valid),
        max_file_kib=max(s["pss_file_kib"] for s in valid),
        rss_kib=max(s["rss_kib"] for s in valid),
        samples=len(samples),
        missing=len(samples) - len(valid),
        max_gap_ms=max(
            (round((b["t"] - a["t"]) * 1000) for a, b in zip(samples, samples[1:])),
            default=0,
        ),
    )


def observed_repeats(decisions):
    """Distinguish repeat starts from any other request during a requested wait."""
    starts = set()
    deadlines = {}
    all_until = 0
    out = dict(
        repeats=0,
        early_repeats=0,
        early_requests=0,
        early_after_50ms=0,
        hints=0,
        wait_sum_s=0,
    )
    issued = 0
    for d in decisions:
        t, o, w = d["t"], d["offset"], d["wait_s"]
        if o in starts:
            out["repeats"] += 1
        if deadlines.get(o, 0) > t:
            out["early_repeats"] += 1
        if all_until > t:
            out["early_requests"] += 1
            if t - issued > 0.05:
                out["early_after_50ms"] += 1
        if w is not None:
            out["hints"] += 1
            out["wait_sum_s"] += w
            deadlines[o] = max(deadlines.get(o, 0), t + w)
            if t + w > all_until:
                all_until, issued = t + w, t
        starts.add(o)
    return out


def metrics(r):
    """Normalize one transfer or one simultaneous four-process trial."""
    size = r["size"] if "size" in r else int(MEM_SIZE[r["case"]] * MIB)
    out = dict(wall_ms=round(r["seconds"] * 1e4) / 10, size=size)
    if "samples" in r:
        assert r["downloads"] == len(r["origins"]) == 4
        out.update(summarize_memory(r["samples"]))
    else:
        out.update(
            cpu_ms=round(r["cpu_s"] * 1e4) / 10,
            rss_kib=r["rss_kib"],
            mib_s=size / MIB / r["seconds"],
        )
        if "coverage_s" in r:
            out["coverage_ms"] = 1000 * r["coverage_s"]
        if "connections" in r:
            out["peer_connections"] = r["connections"]
    origins = r.get("origins", [r])
    if "sent" in origins[0]:
        for k in ("requests", "refused", "sent"):
            out[k] = sum(o[k] for o in origins)
        out["peak_bodies"] = max(o["peak"] for o in origins)
        out["excess_bytes"] = out["sent"] - size * len(origins)
        if "decisions" in origins[0]:
            extra = Counter()
            for o in origins:
                if "coverage_s" in o:
                    assert o["duplicate_bytes"] == o["sent"] - size
                assert sum(d["refused"] for d in o["decisions"]) == o["refused"]
                extra.update(observed_repeats(o["decisions"]))
            out.update(extra)
    return out


def medians(seq):
    return {
        k: median(x[k] for x in seq)
        for k in sorted(set.intersection(*(set(x) for x in seq)))
    }


def comparison(a, b):
    """Signed differences use candidate minus reference, percentage relative to reference."""
    x = [round(r["wall_ms"] * 10) for r in a]
    y = [round(r["wall_ms"] * 10) for r in b]
    assert len(x) == len(y)
    mx, my = median(x), median(y)
    n = len(a)
    faster = sum(u < v for u, v in zip(x, y))
    slower = sum(u > v for u, v in zip(x, y))
    paired = median(u - v for u, v in zip(x, y))
    paired_pct = median(100 * (u - v) / v for u, v in zip(x, y))
    return dict(
        candidate_ms=mx / 10,
        reference_ms=my / 10,
        difference_ms=(mx - my) / 10,
        marginal_pct=(mx - my) * 100 / my,
        paired_ms=paired / 10,
        paired_pct=paired_pct,
        faster=faster,
        slower=slower,
        tie=n - faster - slower,
        n=n,
        clear=mx * 100 < my * 95 and my - mx > 40 and faster * 2 > n,
        paired_clear=paired_pct < -5 and paired < -40 and faster * 2 > n,
        **{
            "d_" + k: v
            for k, v in medians(
                [{k: u[k] - v[k] for k in u.keys() & v.keys()} for u, v in zip(a, b)]
            ).items()
            if k not in ("wall_ms", "size")
        },
    )


def read_run(name):
    """Validate campaign identity, payload pairing metadata, affinity where recorded and rotation."""
    folder = ARCH / name.removesuffix("-memory")
    if name == "suite":
        files = [folder / "matrix.jsonl", folder / "field.jsonl"]
    elif name.endswith("-memory"):
        files = [folder / "memory.jsonl"]
    else:
        files = [folder / f"speed-{i}.jsonl" for i in range(4)]
    rows = []
    for i, f in enumerate(files):
        for r in load(f):
            if name.startswith("unseen"):
                assert r["seed"] == 87361 + r["iteration"] and r["cpu"] == (
                    0 if name.endswith("-memory") else i + 1
                )
                assert r["profiles_sha256"] == digest(MEASURE / "unseen_profiles.py")
                assert (
                    r["binaries"] == hashes(ARCH / "binaries.sha256")
                    and r["cpu_max"] == "400000 100000"
                )
            rows.append(r)
    cases, raw = keyed(rows, *RUNS[name])
    modes, n = RUNS[name][1:]
    rng = random.Random(int((ARCH / "turnover/seed.txt").read_text()))
    for case in cases:
        group = [r for r in rows if r["case"] == case]
        assert len(set(r.get("size") for r in group)) == 1
        assert len(set(json.dumps(r.get("config"), sort_keys=True) for r in group)) == 1
        expected = Counter({j: n // len(modes) for j in range(len(modes))})
        for m in modes:
            positions = Counter(
                [r["engine"] for r in group if r["iteration"] == i].index(m)
                for i in range(n)
            )
            assert positions == expected
    if name == "turnover":
        for i in range(8):
            size = rng.randint(9 * MIB, 36 * MIB)
            delay = rng.uniform(0.04, 0.32)
            rate = rng.uniform(2, 9)
            for kind, key, v in [
                ("flow", "rate", rate),
                ("shared", "shared", 4 * rate),
            ]:
                r = raw[f"{kind}-{i}", "maglev", 0]
                assert (
                    r["config"] == dict(size=size / MIB, delay=delay, **{key: v})
                    and r["size"] == size
                )
    return cases, raw


def passed(r):
    return (
        r["ok"] and not r["timeout"] and r["exit"] == ([0] * 4 if "samples" in r else 0)
    )


def analyze():
    """Run matched comparisons, preserving each campaign, mode, and removal of one round."""
    checks = verify()
    units = []
    pairs = []
    summary = []
    scores = []
    failures = []
    totals = []
    for name, (num_cases, modes, n) in RUNS.items():
        cases, raw = read_run(name)
        data = {k: metrics(r) for k, r in raw.items() if passed(r)}
        failures.extend(
            dict(suite=name, raw=r) for k, r in raw.items() if not passed(r)
        )
        totals.append(
            dict(
                suite=name,
                cases=num_cases,
                rows=len(raw),
                valid=len(data),
                downloads=len(raw) * (4 if name.endswith("-memory") else 1),
            )
        )
        for (case, m, i), row in data.items():
            units.append(dict(suite=name, case=case, engine=m, iteration=i, **row))
        comparisons = [("maglev", "baseline")]
        if name == "suite":
            comparisons.extend(("maglev", m) for m in RIVALS)
        if "default" in modes:
            comparisons.extend(
                [("default", "old8"), ("maglev", "default"), ("baseline", "old8")]
            )
        for case in cases:
            for m in modes:
                rows = [data[case, m, i] for i in range(n) if (case, m, i) in data]
                if len(rows) == n:
                    summary.append(
                        dict(suite=name, case=case, engine=m, n=n, **medians(rows))
                    )
            for omit in [-1, *range(n)]:
                cells = {
                    m: [data[case, m, i] for i in range(n) if i != omit]
                    for m in modes
                    if all((case, m, i) in data for i in range(n))
                }
                results = {}
                for a, b in comparisons:
                    if a in cells and b in cells:
                        values = comparison(cells[a], cells[b])
                        pairs.append(
                            dict(
                                suite=name,
                                case=case,
                                candidate=a,
                                reference=b,
                                omit=omit,
                                **values,
                            )
                        )
                        if a == "maglev":
                            results[b] = values
                if name == "suite" and all(m in cells for m in ["maglev", *RIVALS]):
                    ref = [results[m] for m in RIVALS]
                    scores.append(
                        dict(
                            case=case,
                            omit=omit,
                            fastest=all(v["difference_ms"] < 0 for v in ref),
                            tied=all(v["difference_ms"] <= 0 for v in ref)
                            and any(v["difference_ms"] == 0 for v in ref),
                            within5=all(v["marginal_pct"] <= 5 for v in ref),
                            clear=all(v["clear"] for v in ref),
                            paired_clear=all(v["paired_clear"] for v in ref),
                        )
                    )
    write("scores", scores)
    write("totals", totals)
    write("observations", units)
    write("medians", summary)
    write("pairs", [r for r in pairs if r["omit"] == -1])
    write("omit", pairs)
    write(
        "regressions",
        [
            r
            for r in pairs
            if r["omit"] == -1 and (r["paired_ms"] > 0 or r["difference_ms"] > 0)
        ],
    )
    (ROOT / "failures.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in failures)
    )
    print(checks, "hashes verified")
    print(totals)
    for omit in range(-1, 5):
        subset = [r for r in scores if r["omit"] == omit]
        print(
            omit,
            {
                k: sum(r[k] for r in subset)
                for k in ["fastest", "tied", "within5", "clear", "paired_clear"]
            },
            [r["case"] for r in subset if r["clear"]],
        )
    return pairs, scores, summary, units


if __name__ == "__main__":
    analyze()
