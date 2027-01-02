"""Audit origin deadlines, memory trace data and diagnostics independently of the rankings."""

from recompute import (
    ARCH,
    MODES,
    RUNS,
    ROOT,
    load,
    metrics,
    write,
    read_run,
    passed,
    analyze,
)


def retry_events():
    """Match each refusal to its next identical offset from the same transfer."""
    results = []
    for group in ["unseen", "unseen-memory"]:
        _, raw = read_run(group)
        for (case, e, i), r in raw.items():
            for origin, s in enumerate(r.get("origins", [r])):
                events = s["decisions"]
                for j, event in enumerate(events):
                    if not event["refused"]:
                        continue
                    wait = event["wait_s"]
                    t = event["t"]
                    rep = next(
                        (a for a in events[j + 1 :] if a["offset"] == event["offset"]),
                        None,
                    )
                    gap = rep["t"] - t if rep else None
                    results.append(
                        dict(
                            suite=group,
                            case=case,
                            engine=e,
                            iteration=i,
                            origin=origin,
                            offset=event["offset"],
                            refusal_s=t,
                            wait_s=wait,
                            repeat_s=rep and rep["t"],
                            gap_s=gap,
                            early_ms=(wait - gap) * 1000 if wait and rep else None,
                            early=bool(wait and rep and gap < wait),
                            refused_again=rep and rep["refused"],
                        )
                    )
    write("refusals", results)
    write("early", [e for e in results if e["early"]])
    return results


def diagnostics():
    """Keep the instrumented traces outside the speed suite."""
    rows = []
    for group in ["complete", "finish"]:
        trace = load(ARCH / f"diagnostics/{group}/recover-limit.jsonl")
        refused = [r for r in trace if r["event"] == "refusal"][-1]
        free = next(
            r for r in trace if r["event"] == "recovery_check" and r["us"] >= 3000000
        )
        admitted = next(
            r
            for r in trace
            if r["event"] == "admit" and r["active"] > 1 and r["us"] > 3000000
        )
        rows.append(
            dict(
                trace=group,
                refused_us=refused["us"],
                server_until_us=refused["server_us"],
                local_until_us=refused["local_us"],
                queued=free["queued"],
                check_us=free["us"],
                admit_us=admitted["us"],
                written=admitted["written"],
            )
        )
    write("recovery", rows)
    buffers = []
    for r in load(ARCH / "buffers/batches.jsonl"):
        assert passed(r)
        m = metrics(r)
        traces = [b for p in r["buffers"] for b in p if b[2]]
        assert sum(b[4] for b in traces) == r["downloads"] * r["size"]
        buffers.append(
            dict(
                iteration=r["iteration"],
                pss_kib=m["pss_kib"],
                anon_kib=m["at_peak_anon_kib"],
                wall_ms=m["wall_ms"],
                max_gap_ms=m["max_gap_ms"],
                capacity_upper_bound_kib=sum(b[2] for b in traces) / 1024,
                writes=sum(b[3] for b in traces),
                max_write_ms=max(b[7] for b in traces) / 1e6,
                sum_write_ms=sum(b[6] for b in traces) / 1e6,
                sum_queue_ms=sum(b[5] for b in traces) / 1e6,
            )
        )
    write("buffers", buffers)
    for sub in ["", "integration/"]:
        r = load(ARCH / (sub + "integrity.jsonl"))
        assert len(r) == 10 and all(
            x["ok"]
            and len(x["requests"]) == 2
            and (
                (x["exit"] == 0 and x["a"] == x["mib"] << 20 and x["b"] == 0)
                if x["case"] == "same-second"
                else (x["exit"] == 1 and x["a"] == x["b"] == 0)
            )
            for x in r
        )
    limits = load(ARCH / "limits.jsonl")
    assert len(limits) == 18 and all(
        passed(r)
        and (
            r["retry_gap"] >= r["delay"]
            if r["case"] == "retry"
            else r["peak"] <= (16 if r["engine"] == "maglev" else 8)
        )
        for r in limits
    )
    smoke = load(ARCH / "integration/http.jsonl") + load(
        ARCH / "integration/private.jsonl"
    )
    assert len(smoke) == 7 and all(passed(r) for r in smoke)
    write(
        "integration",
        [dict(case=r["case"], engine=r["engine"], **metrics(r)) for r in smoke],
    )
    return buffers


class Report:
    """Render benchmark tables without using the repository's reporters."""

    def __init__(self):
        self.lines = []

    def add(self, line=""):
        self.lines.extend([line, ""])

    def table(self, head, rows):
        self.lines.extend(
            ["| " + " | ".join(head) + " |", "|" + "|".join(["---"] * len(head)) + "|"]
        )
        self.lines.extend("| " + " | ".join(map(str, r)) + " |" for r in rows)
        self.lines.append("")

    def save(self):
        (ROOT / "archive.md").write_text("\n".join(self.lines))


def report():
    """Produce the complete set of tables, keeping the cohorts separate."""
    pairs, scores, summary, units = analyze()
    retries = retry_events()
    diagnostics()
    doc = Report()
    doc.add("# Independent recomputation of the archived v7 measurements")
    doc.add(
        "These tables use only archived observations. No new runs enter this analysis. The original files are under [the pinned source](../source/experiments/engines/results/v7). Reproduce in this folder with `python3 -m unittest -v` and `python3 evidence.py`. The scripts use the Python standard library. The original reports and PR description were excluded. The turnover collection file contains an embedded reporting function. Its code was visible during collector inspection and was never invoked or imported."
    )
    doc.add(
        "**Assessment — Request changes.** The archive contains repeated requests at the same offset before the 429 delay expired in both revisions. This is an inherited defect. The new code improves some setup-sensitive transfers but the main suite does not establish a general improvement. The intended recovery workload slowed. No inference about Android, TLS, shared-runtime memory or public swarms follows."
    )
    doc.add("## Evidence and method")
    doc.add(
        "All 1,322 single-download timing rows and 112 four-process memory rows report success, zero exits and no timeout. The runner checks complete payload equality. Original files are unavailable for a second byte comparison. There are no failed timing cells. Checks cover all 165 entries selected in [hashes.csv](hashes.csv), including the frozen checkout script manifest and the archived JSONL. The matrix and field files equal the byte concatenations of their four shards. Only the merged rows count. Every case has complete mode-by-round cells and balanced positions. Archived hashes detect substitutions since manifest creation. Only the unseen rows contain per-observation build, worker CPU, quota and seed. The remaining cohorts depend on run-level records."
    )
    doc.add(
        "The [frozen build script](../measure/experiments/engines/setup-maglev.sh) sets opt-level 3, 16 codegen units and LTO=false. At these settings [Cargo](https://doc.rust-lang.org/cargo/reference/profiles.html#lto) allows local thin LTO. The literal string off has different semantics. The [crate release profile](../measure/native/maglev-core/Cargo.toml) specifies size optimization, full LTO and one codegen unit. Rust Skills 1.7.0 rules perf-release-profile and perf-profile-first support keeping the profiles separate and testing a change against the measured bottleneck."
    )
    doc.add(
        "The [frozen hashes](../source/experiments/engines/results/v7/binaries.sha256) match all five timing campaign manifests. The [rival hashes](../source/experiments/engines/results/v7/suite/binaries.sha256) and [Mister companion](../source/experiments/engines/results/v7/suite/mister-app.sha256) are separate. The [integration smoke data](integration.csv) points to 573d1d65533248f939db85c7a4ed642771e5f767, a different binary and revision from the requested c1f8f83c. All four HTTP and three private torrent outputs passed. Both integrity files encode four pure-A completions and six expected rejections. The two integrity files have identical hashes and contain no build identifier. Sixteen size-boundary checks passed. Two 502 checks observed 30.002454 and 48.003289 seconds before the retry. The busy case records no decision times to establish 503 compliance."
    )
    doc.add(
        "**Notation.** maglev = v7 Auto, baseline = v6 Auto, default = v7 manual eight, old8 = v6 manual eight. The [medians](medians.csv) are separate medians by case, mode and campaign. The [pairs](pairs.csv) subtract the reference from the candidate within the same iteration, then take the median. Negative wall deltas favor the candidate. Δ% compares separate medians relative to the reference. Paired % is the median of individual percentage changes. All rankings use the recorded 0.1 ms precision before display rounding. The [raw-derived data](observations.csv), [every paired or marginal slowdown](regressions.csv), [all omitted-round comparisons](omit.csv) and [scores](scores.csv) retain the differences obscured by summaries. Omission index −1 includes every round."
    )
    doc.add("## Cold-process comparison")
    doc.add(
        "A clear lead uses separate median wall times over 5% and 4 ms lower, plus a strict majority of paired rounds faster, separately against each of aria, mister and fluxdown. The control stays outside that ranking. An alternative applying both margins to the paired medians yields the same six clear leads. Three involve private torrents, whose HTTP scheduling code did not change. The fourth HTTP median lead, shared, misses the clear threshold."
    )
    doc.table(
        ["Round removed", "Fastest", "Tied", "Within 5%", "Clear", "Paired clear"],
        [
            [
                i if i != -1 else "none",
                *[
                    sum(r[k] for r in scores if r["omit"] == i)
                    for k in ["fastest", "tied", "within5", "clear", "paired_clear"]
                ],
            ]
            for i in range(-1, 5)
        ],
    )
    med = {(r["suite"], r["case"], r["engine"]): r for r in summary}
    doc.table(
        ["Case", "v6 ms", "v7 ms", "aria ms", "mister ms", "fluxdown ms", "Clear"],
        [
            [
                r["case"],
                *[
                    med["suite", r["case"], e]["wall_ms"]
                    for e in ["baseline", "maglev", "aria", "mister", "fluxdown"]
                ],
                "yes" if r["clear"] else "",
            ]
            for r in scores
            if r["omit"] == -1
        ],
    )
    doc.add(
        "The five-round total for v7 Auto exceeds the control by 755.6 ms. The medians for large-fast improve by 234.5 ms but the median paired change is −76.6 ms and one v7 round takes 649.4 ms. The elastic comparison improves by 689.9 ms between medians and only 20.9 ms within paired rounds. Omitting a round can reverse that paired sign. The 2.4 ms improvement on small has only two faster pairs. LAN v6 spans 111.2–287.0 ms. Treat cold launch and machine load as competing explanations."
    )
    doc.add("## Server delays")
    doc.add(
        "The [decision audit](refusals.csv) compares each advertised wait against the next request beginning at exactly the refused offset on the same origin. [Early repeats](early.csv) exclude concurrent traffic for other offsets. The comparison starts the wait at the server decision, before the client receives the response. This makes the delta-seconds test conservative. HTTP-date waits use the actual emitted duration. Counts in this table include each repeated refusal again as an independent response. [RFC 6585 §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) and [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) define the server signal. This review uses the requested server-delay guarantee, without claiming a mandatory host-wide embargo for each 429."
    )
    table = []
    for group in ["unseen", "unseen-memory"]:
        for e in MODES:
            x = [r for r in retries if r["suite"] == group and r["engine"] == e]
            early = [r for r in x if r["early"]]
            table.append(
                [
                    group,
                    e,
                    len(x),
                    sum(r["wait_s"] is not None for r in x),
                    sum(r["gap_s"] is not None for r in x),
                    len(early),
                    sum(r["case"] == "date-hint" for r in early),
                    round(max((r["early_ms"] for r in early), default=0), 2),
                ]
            )
    doc.table(
        [
            "Campaign",
            "Mode",
            "429s",
            "With wait",
            "Start repeated",
            "Early",
            "Early date",
            "Worst early ms",
        ],
        table,
    )
    doc.add(
        "For v7 Auto, [empty-queue](../source/experiments/engines/results/v7/unseen/speed-1.jsonl) iteration 0 refused offset 0 at 0.000399 s for 1 s and served it again at 0.477385 s. All four iterations repeat early. On fixed-three iteration 2 offset 5,234,688 was refused at 2.251422 s and retried at 2.292364 s. The scheduler enqueues the rejected index without an individual deadline. It limits new capacity trials but refills an existing slot as soon as the slot frees. Preserve the explicit deadline on retry work regardless of admission path. Revalidate timing after the change. The unscored HTTP-date trial also has different requested durations in nominally matched rounds."
    )
    doc.add("## CPU, server load and wall totals")
    doc.add(
        "Sums are descriptive for the observed mix and can be dominated by slow runs. CPU uses wait4, while peak RSS in medians.csv is a process high-water reading. HTTP requests include probes, redirects and refused bodies. Excess is server bytes sent minus verified payload, including probes and bytes the client may never read. Peak is maximum simultaneous admitted HTTP GET bodies over 1 KiB. Peer connections on torrents are cumulative. The archive lacks exact retries outside the decision traces. A repeated start is a proxy, since an interrupted range can reconnect at a later offset."
    )
    totals = []
    for group, (_, modes, n) in RUNS.items():
        for e in modes:
            x = [r for r in units if r["suite"] == group and r["engine"] == e]

            def total(k):
                return sum(r[k] for r in x if k in r)

            totals.append(
                [
                    group,
                    e,
                    len(x),
                    round(total("wall_ms") / 1000, 4),
                    round(total("cpu_ms") / 1000, 4) if "cpu_ms" in x[0] else "—",
                    total("requests"),
                    total("refused"),
                    total("excess_bytes"),
                    max(r.get("peak_bodies", 0) for r in x),
                ]
            )
    doc.table(
        [
            "Campaign",
            "Mode",
            "Rows",
            "Wall s",
            "CPU s",
            "Req",
            "Refused",
            "Excess B",
            "Peak",
        ],
        totals,
    )
    doc.add(
        "The five-round comparison saves 1.4505 CPU s against v6, but the delay sweep costs 0.6119 CPU s more. Counts of requests and refusals are identical between Auto builds in the main and regression timing suites. Concurrent regression batches sent about 9.61 MB excess on v7 Auto versus 1.55 MB on v6. In fast-disk iteration 2 alone v7 Auto had 6,644,694 excess bytes and reached 179,041 KiB sampled PSS."
    )
    doc.add("## Timing effects and sensitivity")
    doc.add(
        "Each table gives the separate medians in milliseconds, their relative change, paired median change and paired percentage, faster pairs, extremes of the paired median after omitting each round, and paired CPU and RSS changes. The [full comparison CSV](pairs.csv) includes all three rivals, manual eight in both revisions, goodput, network counters and sampled memory. [Observed counts by campaign](totals.csv) keep memory repetitions separate."
    )
    for group, (_, modes, n) in RUNS.items():
        if group.endswith("memory"):
            continue
        for a, b in [
            ("maglev", "baseline"),
            ("default", "old8"),
            ("maglev", "default"),
            ("maglev", "aria"),
            ("maglev", "mister"),
            ("maglev", "fluxdown"),
        ]:
            if a not in modes or b not in modes:
                continue
            doc.add(f"### {group} · {a} against {b}")
            tab = []
            for r in pairs:
                if (r["suite"], r["candidate"], r["reference"], r["omit"]) != (
                    group,
                    a,
                    b,
                    -1,
                ):
                    continue
                shifts = [
                    x["paired_ms"]
                    for x in pairs
                    if (x["suite"], x["candidate"], x["reference"], x["case"])
                    == (group, a, b, r["case"])
                    and x["omit"] != -1
                ]
                tab.append(
                    [
                        r["case"],
                        r["candidate_ms"],
                        r["reference_ms"],
                        f"{r['marginal_pct']:+.2f}",
                        f"{r['paired_ms']:+.2f}",
                        f"{r['paired_pct']:+.2f}",
                        f"{r['faster']}/{n}",
                        f"{min(shifts):+.2f} … {max(shifts):+.2f}",
                        f"{r['d_cpu_ms']:+.2f}",
                        f"{r['d_rss_kib']:+.0f}",
                    ]
                )
            doc.table(
                [
                    "Case",
                    "Cand.",
                    "Ref.",
                    "Δ%",
                    "Paired ms",
                    "Paired %",
                    "Faster",
                    "Omit range ms",
                    "CPU ms",
                    "RSS KiB",
                ],
                tab,
            )
    doc.add(
        "The archived independent profiles expose broken-hop at +136.05 ms paired, slower in three of four rounds and +123.9 to +148.2 ms paired after deleting any round. The response sweep has a stable gain at flow-4, whereas flow-1 shows +11.29% between medians and only +4.3 ms paired. Manual eight also shifts in the pilot elastic and independent empty-queue trials. That variation weakens any interpretation attributing every shift to Auto. On the 12 known workloads, v7 Auto is slower than v7 manual eight on nine paired medians."
    )
    doc.add("## Concurrent process memory")
    doc.add(
        "Values in MiB are medians of four batch peaks. Anon and File are sampled at each total PSS peak, then summarized separately. RSS is the independently highest sampled process-tree sum. These RSS values count shared pages multiple times. The [Linux memory accounting reference](https://docs.kernel.org/filesystems/proc.html) describes the rollups. The observed wall time starts after child creation. Four independent origins run four cold processes. No CPU accounting or end-to-end per-client throughput is available for this pass."
    )
    table = []
    for group in ["regressions-memory", "unseen-memory"]:
        for r in summary:
            if r["suite"] != group:
                continue
            x = [
                u
                for u in units
                if u["suite"] == group
                and u["case"] == r["case"]
                and u["engine"] == r["engine"]
            ]
            table.append(
                [
                    group,
                    r["case"],
                    r["engine"],
                    *[
                        f"{r[k] / 1024:.2f}"
                        for k in [
                            "pss_kib",
                            "at_peak_anon_kib",
                            "at_peak_file_kib",
                            "rss_kib",
                        ]
                    ],
                    f"{max(u['pss_kib'] for u in x) / 1024:.2f}",
                    max(u["max_gap_ms"] for u in x),
                ]
            )
    doc.table(
        [
            "Campaign",
            "Case",
            "Mode",
            "PSS",
            "Anon",
            "File",
            "RSS",
            "Worst PSS",
            "Worst gap ms",
        ],
        table,
    )
    doc.add(
        "The isolated fast-disk median v7 Auto PSS falls to 55.82 MiB from 97.09 MiB, but the maximum reaches 174.84 MiB, of which 162.47 MiB is anonymous. The separate concurrent timing-plus-memory pass gives v7 Auto 80.50 MiB versus 93.10 MiB. Early-wide and flat-rate v7 Auto medians increase. The requested 25 ms sampling interval is a sleep between scans. Recorded gaps reach 511 ms, long enough to miss major peaks. The histories support neither a uniform memory reduction nor a tight memory bound."
    )
    doc.add("## Profile-guided next experiment")
    doc.add(
        "The separate [instrumented recovery traces](recovery.csv) show a final refusal around 2.51 s. The origin reopens at about 3 s, with ten ranges queued. Server waits end at 3.510 and 3.514 s, local capacity-trial deadlines at 7.019 and 6.910 s, and the first additional admission at 7.258 and 7.008 s. The [frozen v7 scheduler](../measure/native/maglev-core/src/http_dl/driver/segments.rs) skips the new completion sample while next_try is set. Once server waits are enforced, profile one bounded trial after the explicit delay and demonstrable forward progress. Keep the hard server floor, and compare refusal count and bytes on fixed, changing and shared caps. The historical instrumented traces establish a hypothesis that still requires v7 measurement."
    )
    doc.add(
        "In the separate [instrumented fast-disk runs](buffers.csv) all 345.5 MiB were written in each batch. Maximum single write duration spans roughly 66–379 ms. Summed worker durations overlap, so they cannot be subtracted from wall time. Correlate allocation and writer lifetimes on a common clock and sample from a second CPU before changing buffer size or offloading I/O."
    )
    doc.save()


if __name__ == "__main__":
    report()
