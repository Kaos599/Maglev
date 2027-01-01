# Automatic connection count

One experimental HTTP download. An eligible split starts with up to four active primary connections. Auto doubles up to 16 after a full sample with more work waiting. After growth it keeps the new ceiling only if measured throughput improves by more than 5%. Boost retains a separate ceiling of six primary connections plus two on mobile data. Small layouts clip each count to the available parts. Manual counts and stream downloads never enter this model.

| Action | Driver behavior |
| --- | --- |
| Admit, Finish | The coordinator starts a queued range under the current limit or reclaims a finished slot. |
| Grow | A full window of progress can increase the admission cap. |
| Accept | At the final ceiling a faster sample finishes the trial. |
| Stall | Drop an unmeasured increase and start a fresh sample. Settled ceilings and server backoff survive. |
| NoGain | A failed trial lowers the cap for future starts. Already running ranges finish in place. |
| Refusal, Recover | Room takes over for the rest of the run. After its backoff, it can recover one slot at a time up to the layout limit, or the lower limit settled by a no-gain trial. |

UnderCap bounds active connections including the mobile reserve. RespectsRoom prevents a throughput sample from overriding a refusal. Drains allows a reduction without aborting a worker. The model starts with a full-size fresh plan. Resume, tail handover and integrity remain covered by the existing link and Boost models and the driver tests.

## Trial response timeout

The trial timeout wraps only the first request through response headers. A 502 with Retry-After enters worker backoff, outside that timeout. TrialAnswer checks that requeuing an unanswered trial cannot allow another request before an accepted delay expires. Two clock steps represent the initial timeout and three represent a longer delay. Admitting the backoff state to TimeoutTrial violates RespectsDelay. The model covers one trial and its first retry. It excludes explicit stop, process restart, and independent requests for other ranges. The Rust loopback test exercises a 12 second delay against the 10 second timeout.

## Sampling before a slot is reused

A periodic sample can fall during request setup every time a group of ranges turns over.
`CompletionSample` models the extra chance to measure the occupied group before replacing a successful primary.
It covers a single decision. The existing model still owns the ceiling, rollback and recovery.

| Action | Driver behavior in `segments.rs` |
| --- | --- |
| Retry, Write | A worker can request its remaining bytes again. A write from the old request no longer proves progress on the current request. |
| Finish | At a successful primary completion, the coordinator can offer the occupied window to `AdaptiveSlots` before assigning a new range. |
| Refill | `run_parts` admits queued work up to the revised cap. A reduced cap lets running requests drain. |

`RequiresEvidence` excludes stale writes, partial measurements, throttling, a retry wait, mobile traffic or backoff.
`UsesOpportunity` checks that a complete window with a gain survives turnover between ticks.
`DrainsFlatTrial` requires a trial without a gain to drain even when just one replacement waits.
`NoSpareWork` forbids growth if that replacement would empty the queue.
The three negative controls reuse a prior request’s write, rely on ticks alone or skip the last evaluation.
The tick-only design can violate both opportunity and rollback. Its control isolates the missed opportunity.

The model scales four and eight slots down to two and four. It abstracts the other workers as productive,
treats time and volume as inputs and omits the ceiling already checked in AdaptiveConnections.
It checks the refill decision between ticks. It cannot establish a speedup.

## Redirect targets and interrupted waits

An ETag is scoped to a resource. In RangeSafety, Body models accepting the rest of a saved prefix. The same tag on another target fails OneTarget when TrustTag is enabled. The driver checks the effective request URI, including the query, before any validated split or single response contributes bytes. The values of signing keys (a signature, a token, an expiry time) are left out of that URI, because a signed redirect renews them with every request. Any other difference, in the host, the path or an `id`, is another target. It is compared once in a run with up to six slices of the saved bytes, the last ones before the join among them, and joined only when they are equal. With nothing saved the first target is free to choose. A record of an older version knows only the address without its query and is held to that once. After 16 comparisons a split goes on one part at a time. A part on mobile data never compares: on another target it goes back to Wi-Fi.

A Last-Modified date at least a minute older than the answer that named it, or a tag without quotes, goes the same way on every resume: compared first, then a plain Range whose answer repeats the date or tag and the size. YouTube's files come in ranges of at most 8 MiB, whatever the server sends to tell versions apart. There a resume with any date is compared first, a range that follows its own previous one only repeats the date and the size, and a date too new to name one version is compared with the whole file again at the end. The model takes the comparison as exact. In the code a change between two slices that keeps the tag or date and the size is not seen.

Wait and Reconnect model a longer refusal followed by a shorter one. The current request must have written bytes for the coordinator to count it as served. Cancel models a split falling back while a worker waits after an error. The coordinator joins all workers and keeps the latest applicable deadline before replacing the split. The Stale and Forget controls each violate Deadline.

The model abstracts a saved prefix and one affected replacement. The loopback tests check actual response ordering and progress on independent ranges. The model does not predict speed or represent a complete HTTP client.

FreeSlot models a successful sibling vacating a slot. A primary part with a positive 429 or 503 delay stays in deferred until its own deadline. Other ready parts can still be admitted at the reduced cap. A replacement covering all missing bytes waits for all pending ranges. RangeSafety-Slot shows that returning the refused part to the ready queue immediately violates Deadline.
