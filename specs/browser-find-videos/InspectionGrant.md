# Browser video inspection grants

[InspectionGrant.tla](InspectionGrant.tla) specifies when a frame may enqueue a body check. [InspectionGrant.cfg](InspectionGrant.cfg) checks the intended policy. Other configurations each enable one defective design.

## Implementation contract

- Gate opt-in on an ordinary tab. Private and sign-in tabs cannot opt in. A video signal alone never gives consent.
- Bind a registered frame reply channel to the current document generation. A local blob video signal before the first binding may latch once. Consume it at that binding. Clear it on navigation. A previously bound script needs fresh evidence after binding again.
- Issue at most two distinct frame grants per document. On detach, revoke the live grant and discard pending work. Keep the identity in the document's issued set so detach cannot make room for a third frame.
- On navigation, release grants, registrations and pending candidates. Reject delayed approvals even after the same frame registers and reports a new blob. Replaying a current approval cannot replenish its allowance.
- A legacy header observation waits outside admission until a worker is free. Granted body jobs can use remaining slots before these observations. Navigation clears unadmitted observations. At queue admission, check the grant's eight-body limit and the frame's shared 40-request limit together. Each admitted body job costs one of each. A header job costs one shared slot. Observing, deduplicating or discarding a candidate costs neither. Reading a playlist for the ones it names costs one shared slot too, but counts against an allowance of eight of its own, so a live player with many playlists leaves the eight candidate checks alone. To the model it is one more shared request, like a header. The allowance itself is not modelled: `scripts/test-browser-found-files.js` checks it. An admitted job stays charged even if cancelled. All 40 slots remain available to headers when no body job enters the queue.

## Model mapping

| Action | Implementation event |
| --- | --- |
| OptIn | Native consent for the tab |
| Early, Bind, Video | Local blob video evidence, registration handshake and subsequent current-frame evidence |
| Grant, Accept | Native decision for the registered proxy and generation-checked delivery to its script |
| Detach, Navigate | Loss of a frame and transition to a new document generation |
| Observe, Discard | Remember or drop a possible body check before admission |
| Header, Enqueue | Append a legacy header request or a granted body check |

Three identities compete for two grants. Frame 1 represents any one script's queue. The other two compete for native grants. Two generations allow a delayed first reply to arrive after a rebind. A surviving script retains its cumulative frame spend across navigation. A fresh script starts with empty counters. The model reduces eight checks to two and 40 requests to four, leaving room to cross either limit independently.

## Rejected traces

Each suffix below identifies an InspectionGrant configuration. Traces summarize the first violation, omitting setup where possible.

| Suffix | Rule | Witness |
| --- | --- | --- |
| Private, SignIn | Consent | A restricted tab opts in. |
| Automatic | OptInOnly | Early evidence and binding lead to a grant without consent. |
| Unregistered, NoBlob | RegisteredBlob | A grant precedes registration or follows registration without evidence. |
| Recycle | Distinct | Grant one frame, detach it, then grant two others in that document. |
| Retain | Released | Navigate with a grant and keep the old issued set. This configuration omits RegisteredBlob to isolate release. |
| Stale | Current | Grant, navigate, rebind, report a fresh blob and accept the old reply. |
| Drop | ReplayFirst | Bind after an early signal and lose the evidence. |
| Relatch | FirstOnly | Bind, navigate and latch another signal before rebinding. |
| Reserve | ExactCharge | Observe a candidate and spend a slot immediately. |
| Withhold | LegacyRoom | Two headers block a third with no body enqueued. |
| Unlimited | PerGrant | Enqueue three body jobs on one grant. |
| Separate | Shared | Observe a candidate, enqueue four headers, then admit the pending body job. |

## Proof limits

Useful checks that eligible grants, matching replies and affordable pending jobs are enabled. LegacyRoom checks header availability. Neither guarantees scheduling or network completion. The model assumes fixed tab type, persistent opt-in, trusted frame identities, unique generation values and atomic admission. It models one pending candidate and one binding per identity per generation. It does not verify Android callbacks, message authenticity, cancellation of in-flight reads, queue capacity, exact production constants or the implementation. Deadlock checking stays enabled with explicit stuttering when all frames are gone in the final generation.
