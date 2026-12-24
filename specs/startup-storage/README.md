# Startup storage status

EngineHost.storageStatus is called from startEngine, reattachment and the
bridge's getStorageStatus. A persisted tree does not guarantee that the
provider will answer. Only the caller may update status or the folder cache.

Probe starts with one waiting caller. Reply represents permission and root
checks and, when requested, the folder listing in SafStorageManager.
Deadline maps to the caller's timed wait in SafStatusProbe, including
interruption. An unavailable tree keeps its destination and has no type
folder evidence. Late releases a worker after the caller has left and cannot
publish. Retry includes checking again or selecting another tree. A busy
tree cannot use a second slot and a third blocked tree gets no worker.

Safe requires a current positive reply before reporting usable. Bounded
allows two occupied trees. Returns assumes the caller gets CPU time at its
deadline, without fairness for provider replies. Inline violates Returns.
TrustTimeout and LatePublish violate Safe. Unlimited violates Bounded.
SafStatusProbeTest uses held calls that ignore interruption, checks retry
and recovery, and covers failures and the two-worker limit.

The bound is three successive reads across three trees. A busy retry
abstracts a wait that expires before the old operation leaves. JVM scheduling,
elapsed time, Binder internals, filesystem access and the native session
are outside the model. Process death drops workers and status, never edits
the stored tree, and a fresh process starts at Init.

The one-second budget applies to a single status request, including waiting
behind a read of the same tree. A timeout or busy slot sets `safUnverified` and leaves the cache untouched.
Only a negative reply sets `safLost`. FalseLoss violates Confirmed after a deadline. The next request rechecks the
grant and root, even on a cache hit. The cache key includes the selected
tree, mode and write path. Status never authorizes a copy, changes the
destination, releases a grant or supplies free-space credit.

## Concurrent destination changes

Recovery starts with gallery work stuck on A and its status read outstanding.
Select maps to saving or clearing the destination under the generation lock.
Generations 0, 1 and 2 cover A, B (or default), then A again. Recover queues
gallery maintenance without waiting for provider access and lets the command
return. Release is optional. Finish represents a successful or timed-out
status read. The generation check, cache update and event delivery are one
publication. Current rejects LateStatus and SameUri. Responsive rejects
GalleryMonitor even when the old provider never returns. Settled assumes
the final status read finishes, as in Probe. The model covers one read per
generation, not event delivery after the native emitter or Android scheduling.

StorageManager.saveCustomFolder and clearCustomFolder both advance
DestinationStatus, even on a repeated selection. EngineHost.storageStatus
captures the generation before activeTarget and commits the matching cache
and native event inside publish. StorageUpdatesTest checks A to B, A to B
to A, the gap before a default result and a blocked gallery task.
GalleryHide.apply queues one writer and at most one follow-up pass, which
reads the then-current destination. A hung writer can delay the next marker
update but cannot hold the engine command or status publication.

## Overlapping reads and picker labels

Overlap starts with two calls to DestinationStatus.begin in one generation.
Finish maps to publish. The request number orders results within the
generation, while the folder cache still uses the generation and target.
Newest allows the first caller to publish while the second is outstanding.
Once the second has published, the first can only return that newer result.
Unordered violates Newest when an earlier success resumes after a later
revocation. StorageUpdatesTest checks both completion orders. The emitted
variable represents a notifying call. Silent reads update the publication
order and cache without sending an event.

Reply and Fallback map to SafStorageManager.displayName and
SafStatusProbe.pickerName. PickerReturns requires a result even if the name
query never finishes. BlockingName violates it. The same Probe slots and
deadline cover labels and status, so a hung label on A leaves room for B.
The URI's last segment or “Selected folder” supplies a local fallback.
SafStatusProbeTest holds A, checks B and exercises a denied name lookup.
A label gives no evidence of permission. The timeout covers the name
query only. Taking the grant, testing a local path and later status checks
are separate operations.
