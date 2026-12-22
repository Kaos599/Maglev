# Settlement after a verified copy

[Settlement](Settlement.tla) extends [Delivery](Delivery.md) from a staged
link or torrent to cleanup. A successful copy and a user removal must both
remain possible while the optional reminder service is unavailable.

## Snapshot contract

| Ready answer for the current transfer | Meaning after copy verification |
| --- | --- |
| ID in `settled` | The persisted row is Seen. Release staging subject to normal storage and seeding rules. This ID gives no credit. |
| ID and generation in `staged` | Publish that verified generation. A durable local journal can carry the obligation through cleanup. |
| Neither list, or no ready answer | Unknown. Preserve reconciliation evidence. Never infer settlement or credit from absence. |

Only current Seen IDs belong in `settled`. A pending receipt can coexist
with a settled ID. The receipt alone carries credit. The settled ID remains
available after acknowledgement. A removed generation can still have a
receipt, but cannot authorize cleanup of a replacement.

## Action mapping and acceptance checks

| Action | Production responsibility |
| --- | --- |
| Copy | EngineHost.copyOne and copyOneDownload verify the destination independently of reminder readiness. |
| Connect | NewsCompletions.poll obtains a usable native snapshot. Rust Book.outbox and pending expose current IDs only after successful persistence. |
| Publish | NewsCompletions.publish attempts the local journal and nativeNewsDelivered independently. Book.deliver can change memory to Seen before the write fails. |
| Flush | Torrents.snapshot or Downloads.news_book retries the write. A dirty snapshot cannot expose settlement. |
| Cleanup | EngineHost revisits verified links and torrents, including awaitingPublication. Clear the optional hold on explicit settlement even if the receipt was already acknowledged. |
| Remove | Retain the original verified generation independently of the copied marker and pending document before discarding them. Remove the ID from the current snapshot. |
| Restart and Replay | Discard a volatile native transition. Resubmit durable generation evidence through nativeNewsDelivered, including after removal. |
| Commit and Ack | NewsStore credits a key once. nativeNewsAck may retire it only after commit. |

`Essential` checks copy and removal availability in every state.
`CurrentOnly`, `CleanupProof` and `Retained` check durable ownership.
`Once` forbids credit for legacy or unknown rows and repeated credit on
replay. `Released` and `Credited` require eventual cleanup eligibility or
removal for known rows and exactly one committed credit for verified tracked
copies, including detached copies.

## Bounds and assumptions

One original transfer, one optional removal and at most one restart.
The three initial cases are a legacy baseline, a tracked generation and
an ID with no evidence. The tracked case assumes the exact generation is
available with the verified copy. A successful removal preserves that
evidence atomically or leaves an equivalent durable replay record. This
is a requirement on the implementation. It does not follow from a detached
Rust key alone. If no generation was ever established, the absent case
allows essential work without promising credit or automatic cleanup.
In `unboundCopyRemovedDuringOutageNeverBorrowsAReplacementKey` both
the copy poll and the final read in `beforeRemoval` fail. Rust detaches
the generation without exposing its association with the removed ID.
Kotlin cannot reconstruct this credit. A later same-ID row must never
supply the missing key.
A replacement is represented by excluding the retired ID from settlement.
The model does not simulate a second transfer's writes or stale Android
callbacks. Cleanup means the reminder hold is released. Physical deletion
still follows storage policy.

Under weak fairness, the service reconnects and a continuously retriable
write eventually succeeds. Failed commits and acknowledgements may stutter.
The model covers both first writes failing and a restart before flush.
If the Android journal, native delivery and independent rescue journal
all fail through removal, only the running process can retry. Restart loses
that volatile proof. The original completion can then go uncounted. Neither
a detached key nor the reused ID proves delivery. Never infer a credit or
release a replacement's staging from them. The regression
`totalStoreLossNeverCreditsAnUnverifiedReplacementAfterRestart` exercises
this limit. Settlement's Retained and Credited require eventual durable
evidence and do not hold across total storage loss.

## Copy callbacks and removal

[CopyOwner](CopyOwner.tla) bounds one verified callback, one removal, one
reuse of the same ID and destination, and one optional restart. Start maps
to CopyOwners.start with the poll snapshot taken before reading transfers.
Verify runs outside the lock. Publish maps to CopyOwners.commit. Remove
persists native removal. Clear retires that work and clears Android markers
under the same lock as publication. CopyOwners.changeRows spans native
removal through Clear and guards both local adds independently of the
queue lock. RetiredBeforeReuse checks this ordering in the running process.
Restart can intervene before Clear.
ReAdd can start a new copy only from a fresh poll. Replay can use an original key after
removal but cannot credit generation two. Restart forgets memory-only proof.

Current forbids using a surviving marker for another generation.
EngineHost records the verified generation in the publication preferences
before marking either kind of copy. The storage marker checks the ID,
folder and tree. The generation check in currentCopy and beforeRemoval
also requires the exact waiting key. A mismatch discards stale bookkeeping
without deleting the user's file. A fresh copy must choose a free name.
Storage and publication preferences can reach disk separately. Missing
proof can require another copy even in the same process. An Unbound
marker never acquires a key from a later poll or removal read. Only a
fresh verified copy with a known generation can publish for that key.
Explicit settlement still permits legacy cleanup without a new credit.

The idOnly design violates NoBorrow in seven steps when a restart between
Remove and Clear leaves stale proof. The regression
`restartBetweenNativeRemovalAndMarkerClearCannotCreditTheNewOwner`
covers both torrent and link marker namespaces, including removal replay.
NoBorrow is tested by
`staleVerifiedCopyCannotInstallAMarkerOrCreditReusedId`. The reverse order
is exercised by `markerAndRemovalAreOneOrderedDecision`. Settles assumes
the provider returns. The safe configuration reaches 52 states. The late
callback and oldPoll designs each violate NoBorrow after six steps.

The bypass configuration permits ReAdd between Remove and Clear without
a restart. Current and NoBorrow still hold across 57 states. The bindFirst
design accepts the first key offered for an unbound marker and violates
NoBorrow after six steps. `unboundMarkerNeverAdoptsTheFirstGenerationEvenBeforeRetirement`
checks this interleaving for both kinds of copy. The regression
`admissionWaitsForRetirementWithoutTheQueueLock` exercises the copy
monitor alone.

## Failed receipt reads

[CopyOwnerRead](CopyOwnerRead.tla) covers a receipt pending at 07:59.
Unavailable covers both a failed, incomplete or malformed native
receipt read and an outer poll aborted before that read. EngineHost calls
abortNewsPoll on a failed transfer list or exception. A normal request
to poll only marks activity unknown. Eight
crosses the quiet-hours boundary. Read maps to the first valid poll.
After a gap, NewsCompletions marks every receipt in that batch attempted
before consumption. The batch can count and be acknowledged silently.
New represents a distinct live key in a later batch. The guard deliberately
suppresses even a fresh opportunity in the recovery batch because the
snapshot cannot distinguish its completion time. Across process death
Rust reconciles old keys as non-live.

The read configuration checks NoCatchUp and Recovers in 17 states.
The catchUp and ignoreOuter configurations each violate NoCatchUp
in three steps. `abortedTransferListConsumesTheMomentBeforeTheFirstReceiptRead`
checks silent acknowledgement and the next fresh receipt. The Kotlin
regressions cover multiple receipts, a thrown read, malformed data and
acknowledgement retry.

## Focused TLC results

| Settlement configuration | Expected result |
| --- | --- |
| safe | All rules hold in 187 distinct states. |
| block | Essential fails initially when copy requires reminder readiness. |
| early | CurrentOnly fails in 3 steps when dirty Seen is exposed. |
| detached | CurrentOnly fails in 2 steps when removal leaves the old ID settled. |
| missing | CleanupProof fails in 3 steps when absence authorizes cleanup. |
| erase | Retained fails in 4 steps after both writes fail and removal drops the evidence. |
| twice | Once fails in 5 steps when a repeated commit counts again. |
| legacy | Released fails when cleanup waits for a legacy key that never appears. |
| lost | Released fails when both writes fail, a later flush succeeds and acknowledgement wins the race with cleanup. |

Run only these configurations from the repository root.

```sh
for cfg in specs/news-reminders/Settlement-*.cfg; do
  node scripts/check-models.js "$cfg" --jobs 1 || exit 1
done
```
