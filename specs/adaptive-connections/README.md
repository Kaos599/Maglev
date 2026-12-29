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

The model abstracts elapsed time into the precondition for Recover. In the driver, a compact transfer may try one extra connection after a jittered one-second minimum if each refusal in the initial burst includes a positive Retry-After and another connection is still serving the file. A longer server hint always wins. During this first recovery, progress on every active connection allows further probes one at a time at intervals of at least 125 ms. A missing or zero hint, a failed probe, a new burst or a refusal of the whole download turns off the shortcut for the rest of the run. The driver tests exercise the deadlines and mixed responses.

`UnderCap` bounds primary requests. `FirstWave` restricts header growth to compact layouts before any slots are recycled. `RespectsRoom` prevents growth from overriding a refusal. `Drains` allows active requests to finish after a reduction.

The model checks all compact layout sizes and the full limits of the other two plans. It represents the first-response bit set by a count because no worker is replaced during the first wave. It abstracts time, speed limits and progress into eligibility for each action. Smaller ordinary layouts clip the limit to the available ranges. Resume integrity, tail handover and mobile data accounting are covered by the link and Boost models and driver tests.

Run `npm run models -- specs/adaptive-connections --jobs 1` to check the model.
