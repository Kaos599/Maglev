# History changes and resource timing

[RouteTiming.tla](RouteTiming.tla) follows a single retained resource in either the top frame or a surviving child. [RouteTiming.cfg](RouteTiming.cfg) selects the safe policy.

## Contract

- At first bind, admit eligible buffered resources, including those completed before the observer existed.
- When the top-level path or query changes, invalidate the previous owner, pending approval and granted permission in the same transition. Discard old results. While waiting for native binding, another route change moves the cutoff forward. A delayed approval for the old owner cannot reauthorize inspection.
- An identical address or a fragment-only change preserves ownership, approval and cutoff.
- Native includes the binding’s encoded path and query only in a top-frame message. A child gets no address. JavaScript compares the top-frame value with the current encoded path and query before installing an owner, releasing state or consuming the saved cutoff. Ignore fragments on both sides.
- On each change, clear the pending binding proposal and advance the JS visit number. Identical addresses and fragment-only updates leave both untouched.
- On a route match, JS stores the proposed document ID and sends `confirm:<proposedDocumentId>:<JS visit number>`. Native echoes that pair unchanged only for the current document ID and a registered main frame. JS requires both the pending ID and its current visit number before binding. The model uses `proposal` for this ID and `pending` for the separate inspection approval.
- On top-level rebind, replay recent completed resource timing entries with startTime at or after the latest route boundary. Use the same filter for subsequent observer deliveries. A request started before the boundary can finish after it.
- A surviving child uses its own rebind time. Local child history supplies no top-level boundary. This deliberately excludes requests that began in the child before rebind.

## Bounds and witnesses

First binding is at tick 1. A child can change local history at 2. The top route changes at 3 and optionally at 4 and 5. Final binding is at 6. Observation runs through 7. TLC ranges over all start and finish pairs from 0 through 7 with start no later than finish. Equal start and cutoff qualify. Ticks encode ordering within a frame.

A (`/a`) leads to B (`/b?q=x%20y`), then C (`/b?q=z`), then B again. Document IDs are 1 through 4 and JS visits are 10 through 13. At C, a delayed proposal for B fails the route check. At the second B, the first B proposal matches the address. Native must reject ID 2 even if JS supplied visit 13. An echo issued on visit 11 can remain in transit across both changes. JS must reject it even if another delivery of proposal 2 is pending. Only a confirmed current bind may use the saved cutoff and recover early completions.

TLC 2.19 with one worker generated 5,364 states and explored 1,836 distinct states with none left. All 17 rejected configurations violated the expected rule.

| Configuration suffix | Rule | Rejected behavior |
| --- | --- | --- |
| Initial | Buffered | First bind skips a resource completed at 0. |
| Stale | Fresh | A request starts at 2, finishes at 4 and passes a completion-time filter after the change at 3. |
| Missing | Recovered | A request starts and finishes at 4 after the change at 3. A live-only observer at 5 loses it. |
| Child | ChildCutoff | A child uses local history at 2 to admit a request started before its rebind at 6. |
| Retain | NoApproval | The change leaves an outstanding approval pending. |
| Reply | NoApproval | An old reply authorizes inspection after rebind. |
| Delay | Revoked | The previous owner survives the route change until rebind. |
| Intermediate | Matching | After A → B → C, JS makes B pending while the current address is C. |
| Consume | Preserved | The same delivery discards B after clearing tick 4. C would fall back to tick 6 and miss the early completion. |
| Leak | TopOnly | Native includes the top address in a child binding. |
| Hash | Stable | A fragment update clears the owner. |
| Repeated | CorrectOwner | Native echoes `confirm:2:13` on document 4 and JS installs the first B. |
| Former | CorrectOwner | Native previously echoed `confirm:2:11`. A delayed copy of proposal 2 is pending on visit 13 when JS accepts that old echo. |
| Pending | PendingOnly | Echo 4 for visit 13 arrives after proposal 2 displaced proposal 4. JS accepts it without checking the pending ID. |
| Sender | RegisteredOnly | Native permits confirmation from an unregistered main frame or child. |
| Keep | Cleared | A change retains the previous proposal. This case omits Matching to isolate the change action. |
| Visit | Cleared | A change leaves the JS visit number unchanged. |

## Ordering assumption and limits

**Native must have processed the history change for the JS navigation by the time it receives a new confirmation request from that visit.** Native compares against Current under that assumption. If native still believes the first B is current, it could echo `confirm:2:13` and both JS checks would pass. TLC does not establish Android callback order.

The model starts with a trusted first binding and follows one gap before the next successful binding. It allows repeated proposals and retains one arbitrary native echo across changes. It abstracts rejected messages as no change. It assumes distinct document IDs, non-reused visit numbers, trusted registration, faithful message encoding and current child bindings. It excludes post-bind duplicates, timing record eviction, URL parsing, network eligibility and queue budgets.

Preserved and CanConfirm check availability of a current proposal and its confirmation steps. A stale same-address proposal can displace a current pending proposal before its echo arrives. The current proposal may need to be sent again. The model permits retries and proves no eventual delivery or binding. Deadlock checking remains enabled with explicit terminal stuttering.

Recovered also covers a busy page. The browser's own list stops at 250 entries, so the top frame goes on listening between
the address change and the new binding, holds at most 1,000 entries and judges them once the app has confirmed the page.
