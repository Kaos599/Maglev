# Automatic connection count

One experimental HTTP download. An eligible split starts with up to four active primary connections. Auto doubles up to 16 after a qualifying sample with more work waiting. After growth it keeps the new ceiling only if measured throughput improves by more than 5%. Boost retains a separate ceiling of six primary connections plus two on mobile data. Small layouts clip each count to the available parts. Manual counts and stream downloads never enter this model.

On an eligible fresh 16-range plan, the first four ranges receive up to 1 MiB extra each and the next four up to 512 KiB. Each final range gives up to 768 KiB while keeping at least 1 MiB. The first layout is saved before writing payload data. Resume preserves its exact ranges.

On a fresh 16-range plan with a strong ETag, no Boost and no speed limit, quick ranges can finish before the first 250 ms report. Auto checks at about 72, 144 and 216 ms and on successful completions. The first increase needs a sample of at least 60 ms. After growing from four to eight, a second sample can qualify after 40 ms if throughput improves by at least 50%. Both require data from every active request and average throughput per connection above 1 MiB per 120 ms. Growth needs queued work beyond any replacement for a finished request. A trial from four to eight begun on a sample shorter than 240 ms keeps the 50% gain requirement through its first eligible full sample, including after a tick without full occupancy. A gain above 5% but below 50% then settles at eight. A gain of 5% or less returns to four.

The ShortTrial model covers one optional check on a fresh, weighted 16-range layout. In segments.rs, publish wakes the coordinator after each of the four new ranges has committed a 256 KiB block. The coordinator can use this signal once, before the next timer tick, while eight original requests remain active and unfinished. A retry or a worker exit invalidates the opportunity. The regular 40 ms minimum and rate checks still apply, with another 128 KiB required above the 50% growth threshold. A missed opportunity leaves the scheduled checks untouched.

A fresh, validated file of at least 128 MiB without Boost or a speed limit can use a wider plan, unless its link was redirected. Such a link can lead every range to a new target, and after 16 comparisons the parts go on one at a time. The usual 16 ranges stay within that, 32 do not. It has 32 ranges, each at least 4 MiB. Two extra checks at 125 and 375 ms can grow the plan before a full window. These short samples require progress on every active request, at least 128 KiB per connection on average and at least 50% growth after the first increase. They never trigger rollback. Reporting and checkpoint intervals stay the same. For a full window, only a gain of at least 25% going from eight to sixteen opens the final trial. A smaller gain above 5% settles at sixteen. An earlier refusal keeps recovery capped at sixteen. A stalled final trial drops back to sixteen. The aggregate write buffer budget stays at 4 MiB. A resumed plan keeps its saved ranges and its previous limit of at most sixteen active primary connections.

| Action | Driver behavior |
| --- | --- |
| Admit, Finish | The coordinator starts a queued range under the current limit or reclaims a finished slot. |
| Grow | A full window or a qualifying startup sample can increase the admission cap. |
| Accept | At the final ceiling a faster sample finishes the trial. A moderate gain at eight after a short startup trial or at sixteen on a wide plan can also finish it. |
| Stall | Drop an unmeasured increase and start a fresh sample. Settled ceilings and server backoff survive. |
| NoGain | A failed trial lowers the cap for future starts. Already running ranges finish in place. |
| Refusal, Recover | Room takes over for the rest of the run. After its backoff, it can recover one slot at a time up to the layout limit, or the lower limit settled by a no-gain trial. |

UnderCap bounds active connections including the mobile reserve. RespectsRoom prevents a throughput sample from overriding a refusal. Drains allows a reduction without aborting a worker. The model starts with a full-size fresh plan. Resume, tail handover and integrity remain covered by the existing link and Boost models and the driver tests.

## Trial response timeout

The trial timeout wraps only the first request through response headers. A 502 with Retry-After enters worker backoff, outside that timeout. TrialAnswer checks that requeuing an unanswered trial cannot allow another request before an accepted delay expires. Two clock steps represent the initial timeout and three represent a longer delay. Admitting the backoff state to TimeoutTrial violates RespectsDelay. The model covers one trial and its first retry. It excludes explicit stop, process restart, and independent requests for other ranges. The Rust loopback test exercises a 12 second delay against the 10 second timeout.

A connection that takes the place of a silent one is not a trial, even while one is open. The count does not grow, so its answer is not limited to 10 seconds and its silence is not taken for a refusal.

## Sampling before a slot is reused

A periodic sample can fall during request setup every time a group of ranges turns over.
`CompletionSample` models the extra chance to measure the occupied group before replacing a successful primary.
It covers a single decision. The existing model still owns the ceiling, rollback and recovery.

| Action | Driver behavior in `segments.rs` |
| --- | --- |
| Retry, Write | A worker can request its remaining bytes again. A write from the old request no longer proves progress on the current request. |
| Finish | At a successful primary completion, the coordinator can offer the occupied window to `AdaptiveSlots` before assigning a new range. |
| Refill | `run_parts` admits queued work up to the revised cap. A reduced cap lets running requests drain. |

`RequiresEvidence` excludes stale writes, partial measurements, throttling, a retry wait, mobile traffic, backoff or a sibling that has gone silent.
A window that holds a silent connection would count its replacement as a gain of the trial, or the silence as a loss.
`UsesOpportunity` checks that a gain sufficient for growth survives turnover between ticks.
`KeepsModestTrial` keeps the current cap when a full sample on a short startup trial gains above 5% but below 50%.
`DrainsFlatTrial` requires a trial without a gain to drain even when just one replacement waits.
`NoSpareWork` forbids growth if that replacement would empty the queue.
The five negative controls reuse a prior request’s write, rely on ticks alone, skip the last evaluation, grow on a modest gain or measure beside a silent connection.
The tick-only design can violate both opportunity and rollback. Its control isolates the missed opportunity.

The model scales four and eight slots down to two and four. It abstracts the other workers as productive,
treats time and volume as inputs and omits the ceiling already checked in AdaptiveConnections.
It checks the refill decision between ticks. It cannot establish a speedup.

## Redirect targets and interrupted waits

An ETag is scoped to a resource. In RangeSafety, Body models accepting the rest of a saved prefix. The same tag on another target fails OneTarget when TrustTag is enabled. The driver checks the effective request URI, including the query, before any validated split or single response contributes bytes. The values of signing keys (a signature, a token, an expiry time) are left out of that URI, because a signed redirect renews them with every request. Any other difference, in the host, the path or an `id`, is another target. It is compared once in a run with up to six slices of the saved bytes, the last ones before the join among them, and joined only when they are equal. With nothing saved the first target is free to choose. A record of an older version knows only the address without its query and is held to that once. After 16 comparisons a split goes on in the order of the file (see below). A part on mobile data never compares: on another target it goes back to Wi-Fi.

### Addresses that serve only a few requests

Some hosts sign every address for one or two requests. Such an address answers the part and then refuses the comparison, so its bytes could never join, and asking the link for another address went round in a circle. `ShortAddress` models what happens instead:

- After two comparisons in a row without an answer (`MAX_UNANSWERED`), or after 16 compared targets, the split goes on in the order of the file (`Outcome::InOrder`). Every part stops first, on Wi-Fi and on mobile data, and goes on from what it has written. So no answer from before the change is judged by the rules after it. A comparison that reached no server, or a busy one, says nothing about the address: it counts only when the same part met that five times in a row (`MAX_UNREACHED`).
- From then on one request at a time asks for the first gap. Its range also covers up to 64 KiB of saved bytes on each side (`Edges`). They are compared as they come and not written. So each answer proves itself, and an address needs to serve one request only.
- The last byte of a gap is written only after the bytes behind it were compared. A broken answer, a pause or a kill leaves the gap open.
- Two files can be equal where a range begins, and the front of the file has nothing before it. So before the first byte of a gap that has saved bytes behind it, the record says where the bytes begin that nothing vouches for (`unproven`). That holds until the gap closes: after a pause, a new link or a kill, the same gap is filled first, in the same way. If a comparison fails there, the bytes from the mark on are dropped and the download ends with "That link points to a different file."
- With nothing saved behind a gap, the file follows the address of each answer that had the bytes before the gap. The record names that address before its first byte is written.
- A range the server told to wait holds up only the ranges behind it.
- When the only request is refused, it is sent up to three more times, with a growing wait. Then the download waits for a new link with every byte.

One connection does the same after the first comparison without an answer, with the saved bytes before the gap.

| Design | Result |
| --- | --- |
| `ShortAddress.cfg` | All rules hold. |
| `ShortAddress-asksAgain.cfg` | `FewAsks` breaks: every fresh address serves the part and refuses the comparison. |
| `ShortAddress-trustsTag.cfg` | `NeverMixed` breaks: another file with the same tag and size joins the saved bytes. |
| `ShortAddress-frontOnly.cfg` | `BytesKept` breaks: the parts behind the first gap are fetched again. |
| `ShortAddress-leftOnly.cfg` | `NeverMixed` breaks: the front comes from another file, and nobody compares it with the part behind it. |
| `ShortAddress-keepsAddress.cfg` | `NeverMixed` breaks: Android closes Maglev after such a front, and the old address fills the gap without a comparison. |
| `ShortAddress-marksFront.cfg` | `NeverMixed` breaks: a later gap is half filled from a file that is equal before the gap, and the old address fills the rest. |
| `ShortAddress-newLinkVouches.cfg` | `NeverMixed` breaks: a new link with the same tag agrees with some of the bytes, and its address fills the gap without a comparison. |

| Action | Code |
| --- | --- |
| `Several`, `Missed` | `segments.rs` `part_target`; `transfer.rs` `compare_target` and `overlaps` |
| `InOrder` | `run_parts` with `in_order` and `Lane::Alone`, then `segment_loop` with `edges`, `follow` and `drop_unproven`; `transfer.rs` `lead_agrees` |
| `Mark` | `mark_gap`, `unproven` |
| `Refused` | `run_parts`: `TAIL_REFUSALS`, then `refused_event` |
| `Restart` | `choose_parts` with the saved layout. A new run starts with several connections and learns again, unless the record has a mark with bytes behind it (`unproven_from`). |
| `NewLink` | `driver.rs` `NewLinkBind::apply` with `kept_target` |

The model takes a comparison as exact. In the code a difference outside the compared 64 KiB that keeps the tag and the size is not seen. It leaves out an address that answers a page once it is used up: for a part that means the link leads to a page, and the download waits for a new link.

### Dates and unquoted tags

A Last-Modified date at least a minute older than the answer that named it, or a tag without quotes, goes the same way on every resume: compared first, then a plain Range whose answer repeats the date or tag and the size. YouTube's files come in ranges of at most 8 MiB, whatever the server sends to tell versions apart. There a resume with any date is compared first, a range that follows its own previous one only repeats the date and the size, and a date too new to name one version is compared with the whole file again at the end. The model takes the comparison as exact. In the code a change between two slices that keeps the tag or date and the size is not seen.

Wait and Reconnect model a longer refusal followed by a shorter one. The current request must have written bytes for the coordinator to count it as served. Cancel models a split falling back while a worker waits after an error. The coordinator joins all workers and keeps the latest applicable deadline before replacing the split. The Stale and Forget controls each violate Deadline.

The model abstracts a saved prefix and one affected replacement. The loopback tests check actual response ordering and progress on independent ranges. The model does not predict speed or represent a complete HTTP client.

FreeSlot models a successful sibling vacating a slot. A primary part with a positive 429 or 503 delay stays in deferred until its own deadline. Other ready parts can still be admitted at the reduced cap. A replacement covering all missing bytes waits for all pending ranges. RangeSafety-Slot shows that returning the refused part to the ready queue immediately violates Deadline.
`hold_back` applies that to every way into the queue: a part that ran out of tries or a taken tail
that was set aside, and a tail asked for once more, also wait for the time the server named. Every status the
driver retries can name one (408, 425, 429, 500, 502, 503, 504, 509 and 520 to 527).
A stall or a share link that is read again keeps the ranges, so they follow the rule for a pause below:
the other ranges go on, unless nothing was served since the refusal.

Uncollected models a primary receiving a 429 or 503 with a positive delay before
the coordinator consumes its result. Drain lets a sibling trigger fallback first.
The worker records its deadline before returning so a replacement covering those
bytes waits through the longest accepted delay even when its result is discarded.
This deadline does not excuse a stall on a different range. The Forget control
also models losing the uncollected result.

Pause and Resume model a new task for the same download and source in a running
process. The refused range keeps its positive deadline through repeated pauses, even
if a worker returned before the coordinator read its result. RangeSafety-Pause drops that deadline
and violates Deadline. Process restart is outside this model.

Accept and Detach model a primary that already read Retry-After while the
coordinator is cancelled. LastWorker commits the deadline before a replacement
can send. RangeSafety-Drain models reading it too early and violates Deadline.

SplitHandoff covers an accepted primary delay on the current network. Register
its receiver when the split starts. Pausing leaves it attached. A live network
change detaches the old receiver under the list lock even for a paused row,
without resuming that row. The refusal belonged to the previous network. A retiring
worker can only finish its existing channel. It cannot attach one to a new run.
Controls retain the old channel for all rows or only paused rows, or attach it again after a late reply.
Storage synchronization follows the existing restart path in all cases.

An explicit server delay also applies when only the one-byte verification
request was refused. Record a primary refusal before reading any challenge
body. Cancellation during that read or the subsequent backoff must preserve
the deadline. A replacement waiting for the previous split on the same link
reports zero active connections and waits for the server. The negative
controls omit the single request, read the page first or count a connection
that has not opened.

## Resuming after a refusal

A server that serves some connections can refuse one more with a long Retry-After.
ResumeAfterRefusal decides what such a delay holds back when the download is paused and
resumed. Bytes that arrive over another primary connection after the refusal show that it was
about the extra connection. Then the resumed run starts at once, opens no more
connections than were open beside the refused one and leaves the refused range alone
until its deadline. When nothing arrived since, the download itself was refused and the
whole resume waits. Bytes over mobile data prove nothing, because they come from
another address.

| Action | Driver behavior |
| --- | --- |
| Refuse, RefuseRest | `remember_split_delay` notes the range, its deadline, the connections beside it and the primary bytes so far. Requests refused in the same burst are not counted as beside it. |
| Bytes | `segment_loop` counts primary bytes as they arrive, before a speed limit or a slow write can hold them. A higher count than at the refusal makes it one about an extra connection. |
| Finish | A range completes and its slot takes queued work, if any. |
| Pause | `SplitWorkers` publishes `handoff` when the last worker is gone. |
| Resume, WaitOver | `start_with_body` sleeps only while `SplitDeadline::pending`. `run_parts` takes the rest over: `Room::carry` caps the count and the refused ranges start in `deferred`. |
| Single, SingleOver | The saved ranges cannot be used again, so `transfer` goes on over one connection or plans afresh. Its next request covers the refused range too, so `wait_for_refused_ranges` first waits for the longest delay. |
| AskRefused | A deferred range returns to the queue at its deadline. |

`FlowsAtOnce` lets only a download that was refused itself stand still. `Deadline`
forbids an early request for the refused range, and any early request after the whole
download was refused. `UnderCap` keeps the count down until the delay is over. The
controls hold the whole download for any refusal, treat a carried refusal as a fresh one
at the second pause, forget the wait, forget the refused range, forget it when one connection takes over, forget the count or count
a request refused in the same burst as open. The model uses one deadline for all refusals
and ends at the next request for the refused range.
