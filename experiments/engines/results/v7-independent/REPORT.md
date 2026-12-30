# PR #1214 independent validation

**REQUEST CHANGES** on integrated head `c1f8f83cd`.

## Executive summary

The release engine successfully published a file made of two different redirect targets. It also retried explicitly refused bytes too early, including after every open range had been refused. Both failures reproduce on reviewed v6, frozen v7 and the integrated head. They are inherited defects in the candidate. The completion-sampling change did not introduce them. The existing release checks missed them.

I found a repeatable speedup when opening new connections pays for the response delay. I did not establish a general improvement in completion time, CPU, memory or server load. Keep manual eight as the default. Resolve publication and delay handling before pursuing faster growth.

| Finding | Direct evidence |
|---|---|
| Mixed publication | A 12 MiB file with 6 MiB from each of two paths. Exit zero on all six native build and mode combinations. |
| Server behavior | Head Auto requested the same offset 140 ms after 429 and 178 ms after 503 with three-second hints. A sibling fallback shortened an eight-second 502 delay to 606 ms. |
| Best replicated improvement | On distant-hop the paired advantage was 495 ms under load and 483 ms in a separate quieter repeat. The latter gained four peak bodies and 1,676 KiB paired peak RSS. |
| Native 26-case comparison | Frozen v7 Auto was faster on 13 paired medians and slower on 13 against reviewed v6. All 390 files verified. |
| Integrated head on new workloads | Five paired medians faster and five slower than v6. Manual eight beat Auto on eight of ten. All 200 files verified. |
| Competitive comparison | Three clear leads among 23 complete cases on translated x86-64. Only busy survived every one-round omission, and it had early retries. The three private torrent cases were incomplete. |

[Full benchmark tables and comparisons](benchmark-tables.md) · [Raw run index](README.md) · [Independent archive analysis](raw/archive.md) · [Adversarial outcomes](tables/safety.md)

## Performance evidence

**Native Linux arm64.** The [26-case comparison](tables/native-main-pairs.md) used five rotations of frozen Auto, frozen manual eight and v6 Auto. V7’s median across the 26 paired case deltas was +0.75 ms. The median paired CPU change across cases was +7.4 ms and RSS +164 KiB. Eight cases stayed faster and ten stayed slower upon dropping any one round. The others depended on the chosen sample. These are equally weighted case summaries, not a mix of typical user traffic.

| Native group, v7 Auto against v6 Auto | Verified transfers across modes | Paired medians slower | Median time change across paired case deltas | Median CPU change | Median RSS change |
|---|---:|---:|---:|---:|---:|
| [Main](tables/native-main-medians.md) | 390 | 13/26 | +0.75 ms | +7.40 ms | +164 KiB |
| [Known regression cases](tables/native-regressions-pairs.md) | 192 | 5/12 | −30.33 ms | +5.80 ms | +26 KiB |
| [Published independent profiles](tables/native-unseen-pairs.md) | 208 | 7/13 | +33.80 ms | −35.20 ms | −148 KiB |
| [Response-delay sweep](tables/native-turnover-pairs.md) | 128 | 12/16 | +97.75 ms | +21.85 ms | +346 KiB |
| [New frozen-v7 cases](tables/fresh-maglev-pairs.md) | 200 | 7/10 | +17.35 ms | +8.00 ms | +56 KiB |
| [New integrated-head cases](tables/fresh-head-pairs.md) | 200 | 5/10 | −12.90 ms | +7.55 ms | −38 KiB |

**New workloads.** The [frozen definitions](fresh/protocol.json) include file sizes just below and above 8 MiB, delayed redirects, disconnections, shared links, limits that rise and fall, and HTTP dates. The test origin prioritizes shared bandwidth when both shared and per-lane parameters are present. Plateau therefore tests a shared cap. Its slow-lane value does not take effect. The two candidates were measured separately with new v6 observations in each group. The scheduler source is identical between frozen v7 and head. Changes in results between them cannot be assigned to the tracker or storage integration without another controlled comparison.

* Frozen v7 improved orbit by 433 ms paired, but on head orbit regressed by 171 ms. Head gained 560 ms on flap and 489 ms on sluice. It lost 168 ms on fracture and 141 ms on narrow. Narrow falls below the split threshold, making that loss a negative control for scheduler attribution.
* Separate medians can mislead. Head Auto on ferry was 404 ms slower by separate medians while the paired median favored Auto by 64 ms. Under round omission the consistently slower paired cases on head were fracture, narrow and orbit. See [every head omission](tables/fresh-head-omit.md) and [every frozen omission](tables/fresh-maglev-omit.md).
* Against its own manual eight, frozen Auto lost nine of ten paired medians. Head Auto lost eight, with a median across case differences of +147.5 ms. On head orbit Auto took 3.588 seconds versus 1.897 seconds for eight. These fixtures do not justify changing the default.

**Separate load sensitivity repeat.** I chose seven cases after observing variation in the loaded trials. I [recorded them before the repeat](fresh/quiet-protocol.json) and changed the seed. This is a diagnostic selection. It does not replace the adverse results. [All 56 files verified](tables/quiet-pairs.md). Distant-hop fell from 2.240 to 1.756 seconds, increasing effective throughput from 6.30 to 8.04 MiB/s. All four omitted-round paired changes favored v7. Median origin coverage fell from 1.825 to 1.332 seconds and median peak bodies rose from four to eight at the same 30 requests. This supports a real gain from earlier overlap for that fixture.

On metro a 168 ms paired loss became a 70 ms gain. Shared-5 went from +438 ms to +0.35 ms and flow-4 reversed from +292 ms to −140 ms. Recover-limit went from −975 ms to +106 ms. The seven cases did not reproduce a uniform benefit. Load and seed both changed. The comparison cannot isolate which effect caused each reversal.

**Five-way comparison.** The [650 translated rows](linux/emulated/audit.jsonl) include 575 exact HTTP files and 57 exact private torrent files. Fifteen Mister torrent attempts timed out and three FluxDown torrent attempts ended with a nonzero exit. None published a file. All 15 [separate Mister trials](linux/emulated/mister-alias/audit.jsonl) verified when the tracker alone used the other loopback address. The tracker result is fixture-sensitive. I did not substitute these successes into the score. FluxDown diagnostics included a timeout and two HTTP 404 responses. No torrent performance ranking is warranted here.

| Removed rotation, zero-based | Clear leads against all three rivals |
|---|---|
| None | busy, elastic, large-fast |
| 0 | busy, elastic, large-fast |
| 1 | busy, large-fast, small |
| 2 | busy |
| 3 | busy, elastic |
| 4 | busy |

On [busy](tables/traffic.md), four of five v7 refusals were followed by an early same-offset retry. Elastic had 12 early repeats. Large-fast met the competitive rule yet lost the paired comparison to v6 by 14.1 ms. Applying both margins to paired medians instead of separate medians would also count small. I used the specified majority and separate-median thresholds throughout. The translated runs include emulation, startup, polling and shutdown costs. They cannot establish a native x86-64 or Android advantage.

## Overfitting and limitations

The published 26 cases, twelve regression cases and earlier independent profiles are known workloads today. Changing only the payload seed would not make them independent. New results show opportunities around specific response delays and ranges turning over together. The deterministic origin, regular chunk spacing, 240 ms minimum sampling window and 250 ms tick can line up. The code does not special-case any observed case name. The evidence does not establish that one timing pattern is representative.

The host experienced memory pressure and substantial swap use. Some workers overlapped compilation, other workers, Rust tests or translated clients. Affinity and quotas bound each worker but cannot isolate the VM’s page cache, disk, power or thermals. On one v7 late-wide round, [origin coverage](tables/native-unseen-profile.md) took 4.274 seconds while process completion took 9.483 seconds. Treat even large changes in the loaded runs cautiously. The quiet repeat changed the seed as well as the load. Four or five rotations cannot support p95 or significance claims.

The experiment measures Linux cold processes with independently paced local HTTP/1.1 origins and single-seed private torrents. It excludes WAN loss distributions, HTTP/2 and HTTP/3, TLS setup, Android shared-runtime concurrency, SAF staging and storage, network switching, battery and heat. A public-network or Android performance claim would require separate measurements. The real user-visible benefit remains unproven.

## CPU and memory

CPU improved in some cases and rose in others. The low-contention distant-hop repeat saved 15.4 ms of paired process CPU while flow-4 used an additional 19.8 ms and shared-5 used an additional 55.2 ms. Completion time alone does not establish CPU efficiency. [All mode medians, throughput, paired CPU and RSS](benchmark-tables.md) are separate from [sampled process-tree memory](tables/memory-samples.md).

All 304 four-process batches verified all 1,216 files. There was no uniform PSS reduction. In the first native independent pass, fast-disk Auto median peak PSS rose from 105.68 to 113.23 MiB. In the regression memory pass it fell from 97.40 to 91.63 MiB. Weak-peer rose by 8.10 MiB paired in the latter pass, with 7.82 MiB attributable to anonymous memory.

In the dedicated repeat after timing stopped, the paired PSS deltas for frozen v7 versus its own v6 control were +0.42 MiB on ferry, −3.54 on plateau and −1.25 on relay. The integrated comparison yielded −0.76, −1.73 and +2.21 MiB respectively. Nearly all of the integrated relay increase was anonymous memory. A decrease on one of these profiles cannot justify a general memory claim.

The sampler sleeps 25 ms between scans. Maximum gaps were 7,198 ms during the loaded head pass, 475 ms in the separate head repeat and 76 ms in the separate frozen repeat. All four roots were observed concurrently in each batch. One regression flat-hop manual-control peak had only three sampled roots. Values are observed peaks, not upper bounds. Four cold processes differ from four tasks sharing one runtime.

## Environment, builds and isolation

The repository ref was fetched into a new local repository. The live PR head matched the supplied integrated revision. Each source is an unmodified detached checkout. The standalone [Rust Skills 1.7.0 source](https://github.com/leonardomso/rust-skills/blob/0e94a9e517cb2539bfd30694f5d785f610c27374/SKILL.md) was identified by its metadata at 0e94a9e517cb2539bfd30694f5d785f610c27374. The upstream repository did not have a matching Git tag. [Primary references and review criteria](checks/sources.md) include Cargo, the Rust standard library, HTTP semantics, BitTorrent and Linux memory accounting.

| Role | Revision |
|---|---|
| Reviewed v6 | `ae5eb60e0878f5a58938e7441961bdcd0d306c5d` |
| Frozen v7 engine | `9a6007333c45187656b41627135ee025c70fe611` |
| Frozen collectors | `7db0be58da928f434a2a140d7a158d357f256fec` |
| Integrated head | `c1f8f83cdcc6964eaf18417e1f4655ea34f1190d` |

The host was Apple Silicon with 16 GiB RAM and Docker Desktop 29.9.3. The Linux VM exposed eight logical CPUs and 7.75 GiB RAM. Workers ran under Linux 7.0.14 with one pinned CPU, one CPU of quota, the same payload within a round, and a new destination and origin for each transfer. Standard workers had 1,280 MiB of container memory. New workload workers had 950 MiB. Linux arm64 ran natively in the VM. All clients and the fixture in the competitive campaign ran as x86-64 under translation. The archive used native Linux x86-64 and a shared four-CPU budget across five CPUs. Our results can be compared within each campaign. Differences across environments do not identify a code effect.

The Linux compiler was Rust 1.100.0. Maglev used the same example adapter, locked dependencies, no default features, opt-level 3, 16 codegen units and Cargo LTO=false. [Cargo](https://doc.rust-lang.org/cargo/reference/profiles.html#lto) permits local thin LTO with those settings. The [shipping profile](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/Cargo.toml) targets size with full LTO and one codegen unit. The release-profile review kept the experiment flags fixed. Competitors were checksum-verified release executables with their shipped settings and different internal build flags.

| Linux executable | SHA-256 |
|---|---|
| arm64 v6 | `fd8109b1474e6d88a3b7a111b43d40bf20f2242cd96bdf1cfbaf0914d2fc0fb6` |
| arm64 v7 | `86b6942c881f982066e0e8e17f3bdf478626c08ceef2a6b9b2c5e6d600e5d8d0` |
| arm64 head | `15a93a3fd2f7731234a39d7a12a305d10c8808f97055b4acb4254e52d7ee750d` |
| arm64 measure | `7ac45f65afa7c8971360aaac89de28b67e4ddf3a375c9f1d10bf94d121b27483` |
| x86-64 v6 | `b6fba4f40ed7061d7f87b6576b13d5cdf3de2651bf95220df0badc1321a88cf9` |
| x86-64 v7 | `a27b72139ddfcb9a9d68432dc82045d2f1f572eff7ba5612c5afa8b290d56872` |
| x86-64 measure | `547ca9a90f448084edb18650988159f66c690aef63e32ce6196749b3577b40ba` |

[All competitor and companion hashes](linux/emulated/binaries.sha256) · [Build and test commands](checks/record.txt) · [Linux experiment commands](linux/commands.md) · [Fresh suite launcher](fresh/suite.sh)

Docker network isolation was set to none. The harness checked that loopback was the only active interface and no external route existed. LinuxKit still lists disabled tunnel devices, so the [local harness guard](linux/harness.diff) checks active interfaces. [Instrumentation](linux/instrument.diff) captures origin decisions and publication state. The Rust adapter was unchanged. The native private fixtures used 127.0.0.1. For the five-client suite every tracker used 127.0.0.1 and every peer used 198.51.100.1 assigned to loopback. The adapter requires an exact single-interface list to allow a tracker on the latter address. Capabilities used to configure the alias were dropped before launching engines. The [separate Mister diagnostics](linux/emulated/mister-alias) used 198.51.100.1 for both. No public swarm or external download was used during measurement.

### Analysis rules

Each time includes cold launch through process exit, including publication and shutdown. File generation and full byte comparison occur outside the timer. The server’s coverage time starts at the first body and ends when its writes cover the payload. It omits initial setup and can include cancelled bytes. CPU is user plus system time. Peak RSS is an individual process peak. Four-process memory entries are simultaneous tree samples, with anonymous and file-backed values taken at the peak total PSS sample. Each component is summarized independently.

The [independent script](analyse.py) joins by case and round within one campaign. Positive differences are slower or larger for the candidate. Percentage changes use the comparison engine as denominator. The separate medians and median of paired differences can have opposite signs. The omission tables recompute both after dropping each individual round. A clear competitive lead requires a strictly lower median by more than 5% and more than 4 ms with a strict majority of paired rounds faster against each of the three rivals. Only complete verified comparisons qualify. Controls and manual eight are outside that ranking. The regression tables flag either a positive paired time difference or a positive difference of separate medians, even when small. No outlier trimming, replacement or pooling across binary sets was used.

Fresh cases and seeds were [frozen](fresh/frozen.txt) at 11:21:15 UTC before opening the archived observations. The required handoff itself contains v6 history. The v7 reports and PR text were excluded from blind analysis. A separate reviewer traced the scheduler, a second ran standard campaigns, and an independent analysis of raw archived samples was kept in [its own directory](raw/archive.md). The first assigned correctness agent did not complete a review. The replacement review and the release fixture checks are identified separately. No optimization was tuned or implemented.

## Correctness evidence

### Blocker 1. A successful download contained two resources

The unmodified release adapter returned zero with a file that neither target served. This happened on all three native binaries in Auto and manual eight. Each resource was internally consistent. Both offered 12 MiB and the same valid, quoted strong tag. The stable redirect and changed-tag controls did not publish a mixed file.

| Integrated trial | Auto | Manual eight |
|---|---|---|
| Stable target A | All A | All A |
| Different final paths with equal tags | 6 MiB A then 6 MiB B | 6 MiB A then 6 MiB B |
| Different final paths with distinct tags | Stopped without publication | All A |
| Single path with conflicting tags | All A | All A |
| Exhausted storage after the probe | Paused, no publication | Paused, no publication |

To reproduce, serve a one-byte probe, then direct ranges starting below 6 MiB to `/A/payload.bin` and later ranges to `/B/payload.bin` via 302. Both replies have the requested boundaries and ETag `"1"`. Serve only A bytes on the first path and only B on the second. See [the fixture](fresh/verify.py), [head rows 5–14](fresh/safety1/head-adversarial.jsonl) and [all publication and delay checks](tables/safety.md). All six mixed files matched SHA-256 `cc2210b392be1390015b2e164bec31e23ef6ac1089ce9490fa7d06bf967b00f7`, independently computed over exactly that concatenation.

[HTTP validators are scoped to a resource](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8.1). [Combining ranges](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.7.3) requires a common target and strong validator. The [request builder](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1894) follows the original link per part. The [part decision](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L466) and [tag comparison](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/rules.rs#L63) have no effective-resource identity. Require proof of the same effective resource for each split and resumed prefix. When identity cannot be established, discard partial state and fetch one complete representation. Check redirects including changed query parameters without logging temporary URLs.

### Blocker 2. Refusal deadlines were lost on replacement

The observations below use elapsed seconds from the server sending the hint to the request for the same starting offset, including a full GET starting at zero. They exclude the one-byte probe. The first two rows include successful sibling requests. The final two exercise the loss of a deadline when connections are replaced. The fallback case makes no manual pause or restart.

| Integrated trial | Requested s | Auto s | Second mode | Second mode s |
|---|---:|---:|---|---:|
| One 429 | 3 | 0.140 | Manual eight | 0.155 |
| One 503 | 3 | 0.178 | Manual eight | 0.189 |
| One 502 | 3 | 3.013 | Manual eight | 3.008 |
| Staggered reconnects, first refusal 429 then 503s | 8 | 1.901 | Manual two | 1.505 |
| 502 followed by sibling 416 | 8 | 0.606 | Manual two | 0.543 |

[Head traces](fresh/safety1/head-adversarial.jsonl) · [Frozen traces](fresh/safety1/maglev-adversarial.jsonl) · [Control traces](fresh/safety1/baseline-adversarial.jsonl) · [Timing definitions](checks/retry-profiler.txt)

* A refusal reduces capacity. The [ordinary refill loop](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1172) can run again inside that capacity even for a previously refused range. A surviving connection can hide early retries if a check only counts peak bodies. [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) leaves the scope of a limit up to the server. Counting a fresh same-offset retry as a failure follows the requested server-respect criterion. It does not assume every 429 bans every request on the host.
* In the staggered case, each initial worker wrote 256 KiB and disconnected. Each retry was refused. The first received eight seconds, the others one second. [The coordinator](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1267) can count earlier task progress as service at the time of a refused reconnect. [Room::served and refused](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L373) can then lose the longest pending rest. The new request-specific test used by Auto growth does not cover this separate decision.
* In the 502 case an offset-zero worker waits inside [part_retry](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1920). A sibling returns 416 after 350 ms. [Fallback](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1570) aborts the waiting task, then the [whole-body path](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/transfer.rs#L503) asks for the same bytes. The uninterrupted 30 and 48 second checks at head waited 30.021 and 48.124 seconds. Those controls test a different path.
* Retain refusal deadlines in the coordinator across retries, tail handoffs and fallback. Do not record a refused request as service. Recheck the longest unexpired applicable deadline before issuing a replacement. Bound the time spent waiting by pausing visibly if needed. The current [parser](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/rules.rs#L772) caps hints at 600 seconds. [Mobile refusal handling](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1385) can use a shorter pause. These are source observations, outside the timed cases.

### Recovery, storage and isolation

The Linux fixture exhausted an isolated 240 MiB tmpfs after the probe, leaving 3 MiB for a 12 MiB download. Head recorded 3 MiB and paused for storage in both modes. The sparse part's apparent size was 12 MiB. Its length alone would have been a false success. [Progress publication](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L2179) follows confirmed positional writes. [Checkpointing](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L1872) snapshots before syncing and saving the sidecar. This test does not prove durability after power loss or a pause racing a blocked disk operation.

All ten original integrity cases and 18 original limit cases passed per native build. The ten include six expected safe stops. [The head integrity record](fresh/safety1/head-recheck.jsonl) covers weak, missing and duplicate validators. [The head limit record](fresh/safety1/head-recheck_limits.jsonl) covers both sides of 32 MiB and the long 502 waits. The new failures above are additional cases and are excluded from speed rankings.

[Auto sampling](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L282) allows growth at a successful completion with a fully occupied group and at least two queued parts. One queued part can still trigger rollback. A gain of at most 5% lowers the ceiling and allows existing work to drain. Budget, Boost and transfer-state gates restrict this path. Request-specific progress blocks a reconnect with no new writes from supporting growth. Aggregate speed can still include earlier bytes, and a single positive write is weaker than sustained useful throughput. The [separate scheduling review](reliability.md) traces the timing, cancellation and mobile accounting limits. The model results exercise eligibility and drainage including deliberately broken variants. They do not measure useful throughput.

The integrated [default tracker gate](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/engine/add.rs#L563) requires both resolved metadata and the published handle to identify a public torrent. Restore and repair suppress new defaults. Private benchmark fixtures have one local tracker and one seed, no external route, and no public discovery. [BEP 27](https://www.bittorrent.org/beps/bep_0027.html) requires isolation. These tests do not establish real-world swarm speed or physical mobile-network behavior.

### Test matrix

| Check on integrated head | Observed result |
|---|---|
| Rust 1.100.0 Linux arm64, unprivileged, pinned to CPUs 4 and 5 | 2,170 passed, 0 failed, 2 ignored by the project. The ignored tests are a runtime comparison and a large filter-list benchmark. |
| Repeat of the union of failed Rust tests | 32 of 32 passed serially without root |
| TypeScript, application | TypeScript passed. 248 application checks passed, one partially skipped because there was no Android shared library. |
| Search, download parts | 221 search checks passed. All parts checks passed. |
| Python 3.12.16 Linux harness | 26 of 26 passed |
| Adaptive connections, torrent wake | 7 of 7 and 1 of 1 expected TLC outcomes, including negative controls |
| Independent publication and delay fixture tests, analysis tests | 4 and 2 passed |

**Earlier failures retained.** The first Linux crate-only build missed compile-time files outside the crate. The full checkout run as root had 31 failures. Root bypasses normal write restrictions used by permission fixtures. The concurrent non-root run had three failures. Two refusal tests saw a different saved position or probe offset. The third observed eight workers instead of sixteen after a valid file and write check. The same test binary passed on the pinned rerun. This shows sensitivity to execution conditions. It does not prove that all failed assertions were harmless. The Linux test binary hash is `74da293708aaa8ccad56b6926830c3df93d49eed8c8a1f6baa77a922fa396ded`.

The Mac Python run had one unavailable Linux affinity API. The initial adaptive and wake TLC runs were blocked from listening locally. The two requested model groups were rerun under Java 21. I stopped the duplicate Mac Rust compilation and optional global TLC pass during heavy host memory pressure. The application run therefore used `--no-models` with the requested model checks run separately. There is no all-repository TLC, Android APK or CI sign-off.

The green Rust run includes tests for resume from each segment’s saved position, failed direct writes, pause or kill after a takeover, request-specific evidence on reconnect, pacing after a rate-limit change, Boost cancellation and mobile loss, private trackers and the torrent wake fallback. These checks cover code paths that the one-shot adapter cannot drive through the UI. Neither the model nor the tests prove safety of every possible interleaving. In particular, holding a real disk write across pause, replacement and immediate resume remains untested.

## Server behavior and profiling

The native 26-case suite contained 115 HTTP transfers per mode. A body retry at a previously requested start is a directly observed repeat. A resumed request at a new offset is not counted as a repeat. A probe, redirect or early disconnect can change request totals. The collector measures active response bodies, not all open or idle TCP sockets. All counts include unsuccessful requests and the extra probes used by the clients.

| Campaign and mode | HTTP requests | Repeated starts | Refusals | Same offset before hint expired | Duplicate bytes written by origin | Peak bodies |
|---|---:|---:|---:|---:|---:|---:|
| Native v6 Auto | 1,997 | 141 | 141 | 24 | 706,210 | 16 |
| Native v7 Auto | 1,991 | 143 | 142 | 24 | 9,757,656 | 16 |
| Native v7 manual eight | 1,271 | 249 | 244 | 34 | 7,070,377 | 8 |
| Translated v6 Auto | 1,943 | 124 | 124 | 9 | 717,338 | 16 |
| Translated v7 Auto | 1,989 | 146 | 146 | 23 | 3,093,909 | 16 |

[Per-case server metrics](tables/traffic.md) and [event extraction](traffic.py) include every mode and the sum of requested seconds. Overlapping hints cannot be added to infer stall time. Individual requests are preserved in the JSONL. These counters record what an origin wrote, including probes and data a cancelled connection may never have delivered. They are not estimates of paid mobile traffic. In the native v7 large-fast case two of five rounds account for 6,062,081 and 2,806,681 duplicate bytes. The other three have one byte each. A median of one conceals that cost.

**Next optimization after the correctness fixes.** Profile the first additional accepted body after a server opens up. In [native recover-limit](tables/native-main-profile.md) the cap changed from one to six at three seconds. The observed median delay from the later of reopening and the last pre-reopening hint expiry to the first overlap was 3.297 seconds for v7, against 3.384 seconds for v6. Across the five v7 rounds the gap ranged from −0.166 to 3.832 seconds. A negative value means a new body started before the hint expired. The [early-wide measurements](tables/native-unseen-profile.md) show a tighter result. V7 first overlapped near 2.50 seconds in every round, about 1.50 seconds beyond the last hint, although capacity rose at 0.73 seconds. These are wall-clock stage profiles, not CPU flame graphs.

The [refusal recovery path](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/native/maglev-core/src/http_dl/driver/segments.rs#L383) can wait exponentially longer than a hint, and completion sampling is disabled while a capacity deadline exists. After fixing deadline ownership, test one bounded probe after the actual server deadline and a period of sustained useful progress. Retain the ceiling if aggregate goodput does not improve. Require fewer idle seconds without additional refusals or duplicate bytes under fixed-cap and shared-link controls. Avoid raising concurrency based only on a completed range or a specific file size. No such optimization was applied during validation.

The [low-contention profile](tables/quiet-profile.md) strengthens the diagnosis. In all four recover-limit rounds v7 still peaked at just two active bodies after the cap rose to six. A median 3.875 seconds elapsed after the final pre-reopening hint expired before the first overlap, versus 3.623 seconds for v6. Median wall time was 7.929 seconds and origin coverage took 7.879 seconds. Startup and finalization are therefore poor first targets on this particular workload.

## Comparison with the existing evidence

I sealed the blind assessment and table hashes locally (assessment SHA-256 `2b4b84eedb8d51b08d5fad2fb81d7806f12f3a86aaeb943a68ed5b082153e587`) before reading the [published report](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/README.md) and the [PR description](https://github.com/Kaos599/Maglev/pull/1214). The PR readback identified the requested head. The following comparisons and the final seven smoke transfers were made after that point.

**The archived arithmetic holds up.** All 650 archived rows record success. I recomputed seven fastest medians, six clear leads and twelve within 5% for the candidate. The [same six clear leads](tables/archive-main-leads.csv) survive dropping each rotation. They are busy, elastic, lan and the three private torrents. The seven to eight leads after omission in the write-up refer to fastest medians. Torrent wins say little about the HTTP change. Five separate case medians improved more than 5% over v6 and none worsened that much. Across the [130 paired observations](checks/postblind.log), 78 favored v7, with medians of −2.75 ms wall, −8.6 ms CPU and +18 KiB RSS. Summed time rose from 358.5524 to 359.3080 seconds. These pooled statistics weight individual trials, whereas the summary above takes the median of case-level deltas.

**The fresh measurements narrow the claim.** The archived lead count did not carry over to the translated environment. Incomplete torrent runs, different hardware, quotas and host pressure prevent attributing that difference to a scheduler regression. Distant-hop reproduced a substantial benefit under both load conditions. The quieter recover-limit result of +106 ms agrees in direction with the archived +180 ms. The reversal of several other results and large variation in excess traffic and PSS support the PR’s caution about general performance. Keep manual eight as the default.

**Clock sensitivity.** The original [independent report](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/unseen/report.md) excludes date-hint from speed claims. Absolute HTTP dates give clients different waits depending on launch phase. The blind tables preserve all of those observations, including the analogous new fracture case. Applying the [same exclusion as a sensitivity check](postblind.py) gives the following results. Fracture remains useful for testing correct behavior.

| Campaign compared with its v6 | Case omitted | Slower paired medians | Median across remaining paired case deltas |
|---|---|---:|---:|
| Archived independent profiles | date-hint | 6/12 | +5.15 ms |
| New native run of published profiles | date-hint | 7/12 | +61.13 ms |
| New frozen v7 | fracture | 6/9 | +10.80 ms |
| New integrated head | fracture | 4/9 | −30.30 ms |

**I disagree with the safety conclusion.** The published account explicitly reports early same-offset retries after 11 of 126 hints on Auto and 14 of 131 on the control. Those counts agree with the [raw review](raw/archive.md). Reusing a slot at lower occupancy is intentional. It can still retry the refused bytes during the requested wait. More importantly, the staggered reconnect case loses the longest wait even after every remaining request is refused. A 416 on a sibling also cancels a 502 wait that passes the ordinary long-delay test. Resetting the progress signal for Auto growth leaves a separate service decision exposed. The validator tests likewise miss equal tags on different redirect targets. Passing the existing checks does not resolve those failures.

**Integration.** The [earlier integration check](https://github.com/Kaos599/Maglev/blob/c1f8f83cdcc6964eaf18417e1f4655ea34f1190d/experiments/engines/results/v7/integration/README.md) used 573d1d655. Its native Git tree and the requested head have the same object ID, 8896fab070f9daa1132fb45cc62b12843f1810ba. The [eight changed files](checks/integration-diff.log) are under the v7 evidence directory. I separately ran the [three private torrents](fresh/integration/private.jsonl) and [four HTTP transfers](fresh/integration/http.jsonl) with the verified head binary. All seven published exact bytes. They are unranked smoke checks. The head's ten original integrity outcomes had already passed in the blind phase.

## Verdict

**REQUEST CHANGES.** Block release of this candidate on mixed-resource publication and lost refusal deadlines. Both exist in reviewed v6. I found no evidence that the new completion sampling introduced either one. The optimization has a measured benefit on some delayed setups, with insufficient evidence for a general speed, CPU or memory gain.

Before approval, require an automated regression for each failing trace in both Auto and manual modes. A changed target must produce one complete representation or an explicit safe stop, including on resume. A refused request must retain its applicable deadline through reconnect, replacement and fallback. Verify useful work can continue on allowed ranges. Then rerun the existing controls and compare recovery latency, duplicate bytes and refusal counts on an otherwise idle host. The scheduler change can be judged separately once these guarantees hold.
