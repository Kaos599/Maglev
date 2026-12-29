# Maglev optimization handoff

## Start the next session here

Select the Kaos599/Maglev repository and branch `fix/engine-transfer-efficiency` in the cloud session. Ask the agent to read `handbook/optimization-handoff.md` and continue with the following instructions.

> Continue [PR #1214](https://github.com/Kaos599/Maglev/pull/1214) against dev. Read AGENTS.md, handbook/download-efficiency.md and experiments/engines/results/v6/README.md first. Use the reviewed v6 build as the control. Have Astra coordinate Sol on HTTP scheduling and Terra on independent performance and memory measurements in parallel. Use Rust Skills. First instrument recovery from a changing server cap. Test one general improvement at a time. Freeze new workloads before tuning, preserve every run, and report regressions. Have fresh blind Astras review code and raw evidence separately before updating the PR. Keep the existing safety fixes and default settings. Wait for CI. Do not merge.

**Goal.** Improve verified download completion time, CPU and memory on real workloads. Aim for leadership across the 26-case suite. A perfect score is not a safe acceptance criterion. Preserve file integrity and server-requested delays even when a competing client finishes sooner.

## Where we left off

| Item | Value |
|---|---|
| GitHub PR branch | `fix/engine-transfer-efficiency` targeting `dev` |
| Reviewed v6 control for future work | `ae5eb60e0878f5a58938e7441961bdcd0d306c5d` |
| Engine changes within that control | `9e6a841f0` |
| Last checked dev | `8068c760b`. Fetch again before starting. |
| Previous v5 control used in archived v6 reports | `eb9d388ea`. Contains known integrity bugs. Historical comparison only. |
| PR | Open, unmerged, GitHub CI passed at the reviewed head. APK and Android native builds were skipped. |

The previous workspace used a different local branch name. In a fresh checkout, use the GitHub PR branch. After fetching, verify local HEAD against the live PR. If the PR advanced, inspect new commits before proceeding. If already merged, start a new branch from updated dev. Never force-push over other work.

**Evidence at the reviewed commit** — [ledger](https://github.com/Kaos599/Maglev/blob/ae5eb60e0/handbook/download-efficiency.md) · [v6 overview](https://github.com/Kaos599/Maglev/blob/ae5eb60e0/experiments/engines/results/v6/README.md) · [expanded results](https://github.com/Kaos599/Maglev/blob/ae5eb60e0/experiments/engines/results/v6/expanded.md) · [12 additional workloads](https://github.com/Kaos599/Maglev/blob/ae5eb60e0/experiments/engines/results/v6/speed.md) · [dedicated memory repeat](https://github.com/Kaos599/Maglev/blob/ae5eb60e0/experiments/engines/results/v6/isolated.md). Raw JSONL, hashes and earlier iterations are adjacent. The repository is the durable record. Temporary files under /tmp may disappear.

## What the numbers actually say

All 650 final transfers verified. Five rotations × 26 cases × five builds, including an unranked prior Maglev control. Ranked engines were Maglev Auto, aria2-next 3.1.5, Mister 0.6.1 and FluxDown 0.6.14.

- Auto had 10 outright leads, one tie and 13 finishes within 5% of the fastest. Eight leads exceeded 5% and 4 ms with a majority of paired rounds faster against each rival. Omitting one rotation gave 9–10 leads. Seven HTTP wins and three private torrent wins.
- The previous 19/26 result was real for its fixtures, but fragile. That build used excessive concurrency and could publish mixed revisions. Against it v6 was over 5% faster on four cases and over 5% slower on thirteen.
- All 192 additional timing transfers verified. Auto improved over 5% on one profile and regressed over 5% on five. Manual eight stayed within 5% on eleven. Restoring the 8 MiB threshold slowed the 6.875 MiB per-flow case from 0.435 to 1.730 seconds on manual eight.
- Four simultaneous downloads, median sampled peak PSS in MiB, previous → reviewed. Both memory passes verified 256 outputs each. Prefer isolated.md because the executable copies were dedicated to memory sampling.

| Profile | Auto | Manual eight |
|---|---:|---:|
| metro | 36.2 → 33.6 | 42.2 → 35.7 |
| flat-hop | 21.5 → 21.5 | 21.6 → 22.3 |
| weak-peer | 57.4 → 39.9 | 45.3 → 41.4 |
| fast-disk | 75.6 → 84.5 | 105.9 → 92.8 |

There is no universal memory win. Four cold Linux processes differ from four tasks sharing one Android engine. Private torrent fixtures have one seed and include startup and shutdown costs. Android throughput, storage, battery, thermal behavior, HTTP/2, TLS and real swarms remain unverified.

## First engineering pass

**Start with recover-limit.** It took 7.614 s in v6 versus 4.615 s in v5 and 4.636 s for Mister. The origin admits one body, then six at three seconds. Determine how much time is lost to explicit server deadlines, local backoff, sampling, lack of pending ranges and slow tail completion. Preserve elastic, where v6 won the 4→8→16→2 case in 9.328 s.

1. Record timestamps relative to the first request for probe, headers, first byte, first write, every admission, refusal, server deadline, local deadline, last useful byte and publication. Record bytes and active slots at each decision. Avoid URLs, credentials and per-chunk logging. Keep instrumentation optional and compare uninstrumented release builds.
2. Test one hypothesis. After a server deadline expires, can a proven gain from one extra lane justify earlier further growth? Compare aggregate useful throughput over comparable occupied windows. Preserve lower ceilings on shared links and honor all refusal deadlines. Estimate whether remaining work can repay connection setup. This is a proposal, not a proven solution.
3. Vary recovery time and capacity independently. Include fixed caps, no gain on a shared bottleneck, absent Retry-After, HTTP dates, oscillating capacity, a slow surviving lane, concurrent jobs and an exhausted queue. Reject a policy that helps one timing pattern at a large cost elsewhere.
4. Next investigate redirect setup (edge-redirect 2.169 s versus aria 0.634), slow lanes (1.404 versus 0.712) and disconnect recovery (0.808 versus 0.400). Trace actual request and write timelines first. A shared-link improvement should survive equal connection budgets.
5. Profile fast-disk memory separately. Measure anonymous versus file-backed pages, outstanding buffers, allocation lifetimes, process-tree PSS and disk queue time. Smaller requested Vec capacity alone never proved lower RSS. Keep one experiment per commit so individual effects can be removed.

**Source map** under `native/maglev-core/src/http_dl/`

- `driver/segments.rs` contains AdaptiveSlots::sample, recover, Room::one_more, run_parts, segment_loop, retry and tail handoff. Auto starts at up to four and grows on measured payload progress to at most sixteen. Auto with Boost allows six primary plus two mobile. Manual eight is the app default.
- `rules.rs` handles strong_etag, range_matches, judge_get, judge_response and retry dates. `driver.rs` handles headers, probes and buffers. `driver/transfer.rs` handles whole-body reuse, resume, checkpointing and publication. Check `driver/publication.rs` for legacy checkpoints.
- `specs/adaptive-connections/` and `specs/torrent-admission/` describe the scheduling rules. Update models and negative controls with policy changes. A model cannot prove a timing benefit.
- `experiments/engines/` contains origin.py, field.py, holdout.py, run.py, competitors.py, memory_suite.py and the reporting scripts. The adapter is `native/maglev-core/examples/bench_engine.rs`.
- [Rust Skills](https://github.com/leonardomso/rust-skills) v1.7.0 is the version used for this review. Read perf-profile-first and perf-release-profile. Profile first, preserve identical release flags, bound allocations by actual work and avoid holding locks over awaits. No isolated speedup was attributed to the skill itself.

## Guardrails from the adversarial reviews

- **Never join different revisions.** A weak ETag plus a matching Last-Modified second allowed 1 MiB A + 5 MiB B to be published successfully. Require a valid strong ETag for fresh splits. A prefix saved under a strong tag must come from a matching response, including a full 200 that later breaks. Reject weak, missing or duplicate tags following a strong probe. Check expected size, Content-Range and Content-Length even for a whole 206. Preserve existing bare-link recovery checks. Date-only checkpoints restart from zero.
- **Do not chase no-validator.** A 12 MiB response capped at 5 MiB/s has a 2.4 s payload floor on a safe single stream. aria achieved 0.329 s with parallel ranges. A trusted independent verification mechanism would be needed to revisit this safely.
- **Keep backoff separate from silence.** The old 10 s watchdog cancelled a worker sleeping on 502 Retry-After 30 and retried around 11.36 s. The release checks now show 30.003 and 48.061 s before another request at the same offset. Test past the aggregate stall timeout.
- **Avoid reintroducing benchmark-specific tactics.** No header-only ramp, 32 MiB connection cliff, second-refusal special cases, arbitrary 1 ms sleeps, or blind concurrency increases. Avoid changing the 8 MiB threshold on per-flow evidence alone. The old 32 MiB case opened 32 bodies while one extra byte halved concurrency. v6 peaked at 16 on both sides.
- Keep eligible fresh Auto whole-response reuse. Never reuse a queued, paused, stale, encoded or conflicting probe body. Do not cache temporary authorized redirects or reuse credentials across origins. Preserve Boost, storage, rate limits and pause behavior.
- Offloaded writes were removed. Before revisiting, use barriers around actual writer admission, cancellation, sidecar snapshot, disk completion and restart. Test paused and resumed files over 32 MiB, disk full and late writes. Persist only confirmed bytes.
- Keep the real torrent wake-loop and slow-check fallback tests, raw duplicate JNI filter test, search tie behavior, and private-tracker isolation. Avoid unrelated rewrites.

## Reproduce and extend

Read the repository guide first. Commands assume Bash on Linux with CPU IDs 0–4, isolated network namespaces, Rust 1.100.0, Java 21, Python 3.11+, Node and repository dependencies. Use a fresh benchmark directory rather than overwriting old binaries. The sandbox may require escalation for local sockets, unshare, Java and GitHub.

~~~bash
cd "$(git rev-parse --show-toplevel)"
git status -sb
git fetch origin dev fix/engine-transfer-efficiency
gh pr view 1214 --json headRefOid,headRefName,baseRefName,state
git rev-parse HEAD
git rev-list --left-right --count origin/dev...HEAD
~~~

The archived v6 reproduction uses eb9d388ea as its old control. **For the next candidate, explicitly set the control to ae5eb60e0**. setup-maglev.sh otherwise defaults to a much older build. Build after implementing the candidate. Use a fresh directory per run.

~~~bash
cd "$(git rev-parse --show-toplevel)"/experiments/engines
export MAGLEV_BENCH_ENGINES="$(mktemp -d)"
export MAGLEV_BASELINE_REF=ae5eb60e0878f5a58938e7441961bdcd0d306c5d
./setup-competitors.sh
./setup-maglev.sh --baseline
python3 -m unittest
out="results/next-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$out"
git rev-parse HEAD > "$out/candidate.txt"
git rev-parse "$MAGLEV_BASELINE_REF" > "$out/control.txt"
unshare -Urn -- bash -ec 'ip link set lo up; python3 recheck.py "$1/integrity.jsonl"; taskset -c 0 python3 recheck_limits.py "$1/limits.jsonl"' checks "$out"
./benchmark.sh --field --cases recover-limit delayed-limit --engines baseline maglev old8 default --rounds 4 --seed 91573 --output "$out/pilot.jsonl"
./compare-holdout.sh "$out/regressions"
BENCH_CONTROL=1 BENCH_ROUNDS=5 BENCH_SEED=39117 ./confirm.sh "$out/suite"
~~~

The twelve holdout.py cases are now known regression tests. Have Terra or a blind reviewer freeze another independent set before tuning. Keep it out of pilot decisions. Change workload parameters, not only seeds. The seed changes payload bytes. Compare identical adapters, CPU affinity, quotas, build flags and actual verified file bytes. Use separate binaries for memory sampling or run without overlapping workloads. See the dedicated-copy command in the v6 overview. Keep Mister's CLI beside its companion via the installer symlinks. A copied CLI alone fails. Avoid editing a running shell script. Never mix results from different builds or selectively replace slow rounds.

~~~bash
cd "$(git rev-parse --show-toplevel)"
cargo test --locked --manifest-path native/maglev-core/Cargo.toml --no-default-features --lib
npm run models -- specs/adaptive-connections
npm run models -- specs/torrent-admission/CheckWake.cfg
node scripts/test-download-parts.js
node scripts/test-search.js
~~~

At handoff 2,165 Rust tests passed, two were ignored, 17 Python checks and 215 search checks passed. Download-parts and all four model outcomes passed, including the negative control. The ten release integrity checks include six expected safe rejections. Keep them out of speed rankings.

## Decision and review workflow

Use Astra to coordinate disjoint edits by Sol and Terra. If limited to four active slots, finish implementation before starting a fresh blind review wave. Give reviewers the diff and reproducer paths without the desired score or the implementer's conclusions. Ask one to falsify correctness, another to challenge scheduling and another to recompute results independently. Resolve findings, rerun affected suites, then ask for re-review.

Report paired time deltas versus the reviewed control and current default, CPU, RSS, concurrent PSS, requests, refusals, duplicate bytes and output correctness. A clear competitive win requires more than 5% and 4 ms plus a majority of faster paired rounds against each rival. Treat smaller gaps as uncertain. Use more rounds for tail claims. Preserve failed runs and explain exclusions. Do not tune until noise crosses a ranking threshold.

Save raw JSONL, hashes, settings, source revisions and an honest summary in a fresh results directory. Update the ledger and PR body. After checking the remote head and completing reviews, use `git push origin HEAD:fix/engine-transfer-efficiency` only if still continuing that PR. Monitor `gh pr checks 1214 --watch`. Leave merging to the user.
