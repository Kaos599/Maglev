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
| Write | `Running::moved` observes committed progress on the completed range and checks the other slots. |
| Finish | `run_parts` can offer the occupied window to `AdaptiveSlots::sample` before filling the free slot. At least one more range must wait after that refill. |

`RequiresEvidence` excludes a partial window, throttling, a retry, mobile traffic or a refusal. The unconditional control breaks it.
`UsesOpportunity` checks that a complete eligible sample survives a turnover between ticks. The tick-only control misses it.
The model treats elapsed time and the required volume as one input. It cannot establish a speedup.
