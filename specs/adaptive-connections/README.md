# Automatic connection count

The model follows one HTTP download using experimental Auto. Each run starts with up to four primary requests. Manual settings and media stream chunks are outside this model.

| Plan | Primary limit | How requests start |
| --- | ---: | --- |
| Fresh compact file | 4–32 | A file of 4 to 32 MiB with no speed limit and no Boost connection gets one range per whole MiB. When all current requests have verified range headers, the coordinator can double the count up to the available ranges. |
| Longer file or ordinary resume | 16 | Growth requires measured progress. |
| Boost | 6 | Growth requires measured progress. Two additional slots are reserved for mobile data. |

A compact run can grow from four to eight, sixteen and thirty-two during its first wave. These increases remain provisional until a sample shows progress at full occupancy. A stall before that point returns the run to four. Once the first wave closes, only the usual measured growth and server recovery rules apply.

| Action | Driver behavior |
| --- | --- |
| Admit, Finish | Start a queued range under the current limit or reclaim a finished slot. The first completion closes the header shortcut. |
| Verify, HeaderGrow | Count each distinct, validated range response once. A full set allows one provisional doubling, clipped to the plan. Existing responses count toward the next doubling. |
| CloseWave | Header growth ends at 480 ms or on an ineligible notification. The first 250 ms report can pass while requests still await headers. |
| ConfirmOpening | A full set of active workers making progress confirms the provisional opening count. |
| Grow, Accept | A comparable throughput sample can start a rate trial. A gain above 5% accepts the trial and allows another doubling if work remains. |
| NoGain | Return to the previous measured limit. Already running ranges finish in place. |
| Stall | Drain the workers. Discard unconfirmed opening growth or the last unmeasured rate trial. Preserve settled limits and server backoff. |
| Refusal, Recover | Server backoff takes precedence over both kinds of growth. After waiting, the coordinator can restore one slot at a time up to the plan limit or a lower settled limit. |

## Recovering capacity

`TimedRecovery` follows consecutive refusals. An opening burst on a compact transfer gets a jittered one-second minimum while every refusal includes a positive Retry-After and another connection serves the file. If one slot survives and the first probe beside it gets a fresh positive hint, the next minimum is two seconds. Another rejection restores the full eight-second minimum and ordinary exponential backoff. With multiple survivors the first failed probe already restores the four-second minimum. A longer server hint always wins. Missing or zero hints and whole-download refusals disable the shortcut.

`Wake` expires a pending timer once. `Probe` requires a due deadline and represents progress on every active connection. If a worker still needs to make progress, the coordinator can recheck on first written progress, a report or completion. The progress notification grants no slot itself. A brief delay before recycling a constrained slot changes no admission state. After a timed refusal, the first admitted probe starts a 125 ms interval. Once that probe and all other active connections have written data, later probes can follow at intervals of at least 62.5 ms, one slot at a time. A new refusal cancels the trial and applies the server deadline and local backoff again. The model bounds the first four consecutive refusal rounds, represents missing and zero hints together and omits additive jitter. The Rust tests check the subsecond intervals, actual deadline bounds and the effect of a fast completion. The model checks admission and refusal ordering without modeling the successful sequence at subsecond resolution.

## Batching queued ranges

`CompactSuffix` starts at the first successful compact completion after an initial refusal with one to three slots left. The first validated response took at least 125 ms to return headers. The opening form of `Batch` preserves the first four ranges and their indices, including any refused ranges queued for another attempt. It replaces the remaining ranges with two per surviving slot only if this reduces their count. The second trigger is a rejected capacity probe after a fast opening. The coordinator projects remaining time from aggregate bytes written since startup, including setup delays. Only if this fits inside the backoff can it compact one final wave. It requires at least two complete waves in the eligible suffix and no active opening range, to avoid amplifying speed differences between lanes. It preserves the probe and all earlier indices, skips enough additional queued ranges to balance short work, then partitions the rest into one range per surviving slot. A retry, a taken tail or a missing, active, written or claimed suffix range blocks either change.

The model checks 5–32 initial ranges with representative exact and uneven divisions. Exclusive end offsets encode adjacent ranges. `PrefixStable`, `WholeFile` and `SafeQueue` check that the prefix stays in place, the new layout covers every byte once and the queue references the new suffix in order. The model enumerates prefix lengths from four to one less than the plan length, uses representative refused indices and checks each disqualifying condition separately. The driver tests cover the time estimate. The model checks layout transitions after the admission decision.

## Connection invariants

`UnderCap` bounds primary requests. `FirstWave` restricts header growth to compact layouts before any slots are recycled. `RespectsRoom` prevents growth from overriding a refusal. `Drains` allows active requests to finish after a reduction.

`AdaptiveConnections` checks all compact layout sizes and the full limits of the other two plans. It represents the first-response bit set by a count because no worker is replaced during the first wave. It abstracts time, speed limits and progress into eligibility for each action. Smaller ordinary layouts clip the limit to the available ranges. Resume integrity, tail handover and mobile data accounting are covered by the link and Boost models and driver tests.

## Stopping segment writes

`WriteFence` follows two writes to different segments in one run. One runs on a blocking worker and may still be queued when its owner is cancelled. The other writes inline. Each has a read permit while it can modify the file. A drain briefly takes the exclusive permit. Closing the run or revoking a job before draining prevents a queued request from starting a write after the drain.

| Action | Driver behavior |
| --- | --- |
| Worker | In `segments.rs`, acquire a permit before checking the run and job flags. Claim bytes under the layout lock before writing. The blocking worker publishes progress before releasing its permit. Inline progress can be published later. |
| Cancel, HandBack | `PendingWrite::drop` revokes the job, tries to abort it and drains existing writes before its segment can be reassigned. Other segments can keep working. |
| Stop | The cancellation paths in `dispatch.rs` and shutdown in `actions.rs` close admission under the download list lock. The stop record in `driver.rs` keeps a snapshot and a weak reference to the run. |
| SaveStop | `save_stop` releases the list lock before draining writes and syncing the file. A snapshot taken during a write may safely omit its bytes. |
| Retire, Restart | `PartsGuard::drop` closes admission and drains before removing the run from the list. The next task acquires `Live::turn` after the guard drops and settles any outstanding stop before resuming. |

Writers take the permit, then the layout lock, then the claims lock. They release the layout and claims locks before file I/O. They never need the list lock under a write permit. The stop and retirement paths release the exclusive permit before taking the list lock.

`SafeCheckpoint` checks that saved progress never exceeds synced bytes. `NoOldWriter` and `NoReusedWriter` exclude writes by obsolete owners. The four negative configurations remove one check or drain each and must produce a counterexample. `EventuallyRestarts` checks progress in this finite stop-and-resume scenario under weak fairness, assuming disk operations return. The model abstracts successful sync, treats a missing weak reference as a completed drain and omits filesystem errors, shutdown timeouts and runtime scheduling.

Run `npm run models -- specs/adaptive-connections --jobs 1` to check the models.
