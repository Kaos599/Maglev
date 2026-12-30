# Experimental Auto, second pass

[Five-round original suite](five-round.md) · [Five-round extra cases](five-round-field.md) · [Memory on the same builds](memory/five-round-build.md)

[Delayed-response confirmation](confirmation.md) · [Additional confirmation](confirmation-field.md) · [Original 20](matrix.md) · [Different seeds and order](repeat.md) · [Additional workloads](field.md) · [Concurrent memory](memory/README.md) · [Request timings](startup.csv) · [Method](../../README.md)

## What changed

The [previous parallel run](../v1/retest.md) gave Maglev seven outright completion wins. It provided a starting point. The [36 diagnostic transfers](startup.jsonl) show why fixed concurrency helped in some cases. On a 24 MiB object limited to 2 MiB/s per connection, earlier Auto took 515 ms to issue the sixteenth payload request. Fixed 16 took 20 ms and aria2-next took 17 ms. Earlier Auto waited for progress reports, whereas aria2-next dispatched work as soon as it had suitable ranges. With 180 ms response delays, aria2-next received its first payload byte at 204 ms while both Maglev builds waited 385 ms. The one-byte probe costs a round trip. Redirected requests also cost Maglev more requests, 34 versus 17.

The startup comparison used Auto at `527cbc07e`, manual 16 at `d4f59db74`, and the pinned aria2-next CLI. Those Maglev builds differ by a fixed-mode handoff change. The fixture hash predates the optional field configurations. See [startup.csv](startup.csv) for the origin's timestamps. The [five two-slot traces](limit-trace.jsonl) used the matrix candidate. To reproduce them use `./reproduce-maglev-http-startup.sh --trace-limit "$MAGLEV_BENCH_ENGINES/maglev" --rounds 5 --output limit.jsonl`. These follow-ups clustered at 2.70–2.78 s and did not reproduce the worst delays in the matrix. A refusal of an excess connection allows work on the slots already served. A refusal of the download itself pauses new work.

## Iterations

[Pilot data](pilots/) retain 244 additional transfer results. These development samples overlap the original scenarios. They are excluded from both scoreboards.

| Run | Reason for another pass |
| --- | --- |
| eager | Immediate parallelism helped per-flow limits but a two-slot host rejected 14 requests. |
| gate | Validated first responses were useful. Discarded an exception that let a slow probe alone trigger a burst and retained the four-request start. |
| burst | Tried doubling after each successful opening wave and recovering a slow final range earlier. |
| staged | Added a short follow-up observation after the last fast writer finishes. Review added deadline, retry, limit and stall guards plus idle-client trimming before the matrix. |

## Measurement

The matrix used `0d2cb1e54` versus `d4f59db74` Auto as a separate control. [Binary hashes](binaries.sha256) identify each executable. The app default remains manual eight. Competitors retained their shipped settings. Auto can now use 24 simultaneous requests on the 24 MiB per-flow test, versus 16 for aria2-next. A faster completion can require more connections and CPU. Timings include cold startup, publication and exit. All three torrent tests use a private tracker and one local seed. No torrent implementation changed in this second pass.

Four CPU-pinned workers each used private network namespaces. Every worker started its extra workloads after its original group and then changed the engine order and seed for the repeat. A fifth CPU ran memory sampling and diagnostics. The host shared a four-CPU quota and storage, and some tests and compilation overlapped. Scheduling noise is particularly visible on tiny files and fast local copies. See [the runner](../../record-v2.sh) for grouping. The repeat reverses the four scored engines, omits the historical control and changes the initial payload seed from 739 to 1793. It tests repeatability on the same fixtures. The six additional workloads use separate synthetic configurations.

Outright wins require a unique lowest median and all four engines completing all three rounds with verified files. A stronger lead requires medians more than 5% and 4 ms lower than every rival and winning at least two corresponding rounds against each. Neither is a statistical confidence bound. Raw measurements are adjacent to each report. Failed or incomplete cells are ineligible.

## Findings

In the [300-run matrix](matrix.md) Maglev led 12/20 by completion time, including three private torrents. Ten met the stronger margin. The shared link and redirect were close finishes. Compared with the old Auto control, six HTTP times improved materially and two regressed, LAN and the two-slot limit. The 4 → 8 → 16 → 2 fixture took 9.59 s versus 16.54 s for aria2-next and 9.35 s for old Auto. Even the winner missed the 7 s ideal. Downloads without a validator retained the single-transfer safety rule.

[Concurrent sampling](memory/) covers two separate engine processes with their descendants. The per-round figure is the largest sampled sum while both roots were observed. PSS apportions shared pages. At least three such observations in each of three rounds are required. All 90 pairs passed verification. The tiny case was too brief for comparable memory estimates. On two simultaneous 128 MiB files Maglev used 88.1 MiB median peak PSS versus 72.3 MiB for old Auto and 141.7 MiB for aria2-next. Mobile-tail PSS was 24.7, 25.8 and 42.1 MiB respectively. The 4 MiB write block budget covers only application write buffers.

## Delayed responses

The [six additional workloads](field.md) gave the first candidate zero outright wins. The delayed two-slot server exposed a cost of smaller ranges. It needed 29–30 requests, including refusals, against 20–21 for old Auto. More requests cost extra round trips. On a mobile straggler the candidate finished in 3.05 s in all three rounds. A late takeover can race the next buffered write. The original writer then owns the whole remaining range.

Two more pilots followed, separate from the 244 initial samples. [Five paired rounds](pilots/handoff.jsonl) per scenario targeted one whole block of headroom for the slow writer. On the delayed case, the worst run improved from 3.03 s to 0.95 s. The previous candidate also sometimes finished in under a second. Without delay, reserving a full block increased the median from 0.551 s to 0.589 s. The [next pilot](pilots/latency.jsonl) applied this target only after slow opening responses. Header admission can now last two observation windows, up to 480 ms, and still requires the whole current wave to validate its ranges. These 18 targeted runs brought the fast straggler back to 0.557 s and the mobile straggler to 0.908 s. The delayed two-slot case still took 9.01 s. In the pilot files, trial denotes the revision under test and maglev the earlier matrix build.

## Repeatability

The [240-run repeat](repeat.md) had 13/20 outright wins and 12 above the stronger margin. The LAN lead disappeared. Tiny-file and two-slot results changed winners. For example, on the two-slot fixture, Maglev and aria2-next took 3.727 and 2.830 seconds in the original matrix, then 2.712 and 4.188 seconds here. The repeat provides no comparison with old Auto. The first matrix's control remains the relevant reference for regressions.

## Delayed-response confirmation

The [confirmation](confirmation.md) and [six extra cases](confirmation-field.md) used `2697f2153`, [these binaries](confirmation.sha256), seed 2927 and three fresh rounds on CPUs 1–4. All 312 files verified. Maglev led 10/20 overall on the original suite, including seven HTTP cases and all three torrent cases. Nine met both margins. Only large-fast led on the additional suite. Even there, Maglev lost two paired rounds to FluxDown, despite a lower median. The mobile straggler took 1.01 s compared with 0.82 s for aria2-next. The single-slot case varied between 3.06 and 4.66 s with the same four refusals each time. The timing data alone cannot isolate the cause.

The [memory follow-up](memory/confirmation.md) used CPU 0 for another 18 Maglev pairs. Median sampled PSS reached 103.7 MiB on large-fast and 22.7 MiB on mobile-tail. These are independent process measurements with different CPU placement and load. They warrant investigation on real devices before changing defaults.

## Recovery after throttling

The [18-run recovery pilot](pilots/recovery.jsonl) tried a shorter local delay on every timed capacity refusal and checked successful probes every 125 ms. It improved the opens-up fixture to 3.05 s, but reduced backoff on repeated refusals. Review rejected that policy. The next revision allows the earlier check only during the first successful recovery from explicit positive hints. The longest server deadline wins. Missing, zero or mixed hints, a whole-transfer refusal or a failed probe restore normal intervals. Tests also cover the case where an early completion would otherwise lengthen the next probe's deadline.

The last evaluation uses five rounds on each of the original 20 cases and the six additional cases, with seed 4111 and the same four-way confirmation script. The controls and experimental settings are unchanged from the delayed-response confirmation. The release binary predates a source-only reorder of independent fields in the record initializer to keep the repository's page URL check passing. Native and repository checks overlapped some runs on the shared host.

## Five rounds with the first recovery change

The [scored run](five-round.md) used Maglev Auto at `301c8749e` and [the listed release binaries](five-round.sha256). Maglev led 12 of 20 workloads, including 9 of 17 HTTP cases and all three private torrents. Eleven wins cleared the stronger margin. On the shared-bandwidth case the lead was only 8 ms over 2.7 seconds. Maglev beat aria2-next head-to-head in 14 cases, Mister in 18 and FluxDown in 17. It had the lowest median peak RSS in 10 cases and CPU time in 11.

All five elastic runs reached 4, 8, 16 and 2 simultaneous responses in the expected phases. The 16-slot phase delivered only 12.5–13 MiB out of an ideal 16 MiB. The median of 10.58 s still left room for improvement. Mister won when a two-slot server opened to eight. aria2-next led on distance, unvalidated ranges, single-slot transfers, sequential responses, the smallest file and staggered limits. FluxDown led on the fast local copy.

The [concurrent-memory comparison](memory/five-round-build.md) uses the same final binaries and the earlier baseline. This is a separate three-round measurement on CPU 0. The other CPUs ran the speed tests and the host also ran repository tests. Treat these sampled values as indicative.

All 90 final pairs verified. Compared with old Auto, peak PSS was lower on disconnect and recovering limits, higher on mobile latency, mobile tail and the 128 MiB transfer. On the last workload Maglev measured 78.5 MiB, old Auto 74.0 MiB, aria2-next 85.0 MiB, Mister 76.4 MiB and FluxDown 118.4 MiB. These differences do not support a universal claim of memory savings.

Maglev won none of the [six additional workloads](five-round-field.md), finishing within 5% on the shared mobile link and large local transfer. That gives **12 of 26** if the two suites are pooled. The original set has a majority, the combined set does not. The delayed two-slot case took 6.53 s versus 5.57 s for aria2-next. The mobile straggler improved to 0.913 s, still behind aria2-next at 0.814 s. The first recovery change helped a server that opened early more than one that opened after a failed capacity probe. Keep the latter backoff and validator checks in place.
