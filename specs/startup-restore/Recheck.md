# Recheck after deferred recovery

Recheck extends Admission with one incomplete torrent, four selected units,
three scanned units, zero, one or four free units, one replacement attempt
and one competing request, either a delayed storage poll or a manual Resume. A later retry may see more space.

| Action | Production path under native/maglev-core/src |
| --- | --- |
| Recover, Verify, Admit | engine/control.rs retry_saved checks torrent_resume_room and installs hold_for_room before finish_retry. A saved user pause stays paused. |
| QueueRequest | Android runs Recheck on the IO dispatcher. Resume and Resume anyway share engine/control.rs resume_with and can arrive during removal. A poll calls engine/health.rs set_health. |
| PollFirst | A poll clears storage_full with one free unit because the old handle has verified three units. |
| BeginCheck, Replace | engine/control.rs recheck_async holds the tick lock from session.delete through readd_at. Success installs a paused handle. After PollFirst the replacement needs a new admission. While checking, all four units count and the replacement is provisionally held. Failure leaves no handle. |
| ClearInGap | Rejected ordering. A request bypassing the tick lock can clear the hold between deletion and replacement. |
| RequestAbsent | After a failed re-add, both paths return held without changing the metadata. |
| FinishCheck | engine/control.rs settle_after_check calls file_health.rs settle_recheck. Verification alone cannot clear a storage hold. Recheck tests the provisional hold again with verified progress under tick and admission locks. |
| Retry | Both paths take the tick lock, find the current handle and check space under admission before clearing metadata. A replacement still checking gets no credit for scanned pieces. Later Resume can also retry. |
| Tick | engine/tick.rs excludes health-held rows from starts. lifts_rule does not repeat admission for the storage pause reason. |

StillAdmitted requires an admitted start with sufficient space. HandleRequired
also rejects a release without admission before any tick. CheckSettles and
PollSettles require a decision and consumption of the queued request under fair
completion. They do not assume that free space returns.

The clear design fails in six steps at Tick after settlement. The race design
fails in seven steps after Recover, Admit, QueueRequest, BeginCheck, ClearInGap,
Replace and Tick. The missing design fails in six steps when RequestAbsent
releases a hold after a failed re-add. The stale design fails after eight
steps when PollFirst precedes BeginCheck and the new check finds no valid
pieces. HandleRequired also rules out refusing the verified result that fits.
The two recheck_after_poll tests use four real 16 KiB pieces and leave
exactly one piece free above the reserve. Only the invalidated case must
stay held. A check that exceeds the settlement wait leaves storage recovery
to the existing free-space poll. The model assumes verification completes.

The inline engine/health.rs regression freezes the missing-handle state
using a local torrent and a real session deletion. The engine test
clearing_a_storage_full_hold_drops_the_error_it_sat_on covers a successful
clear. Inline file_health tests cover both snapshot outcomes. The model
abstracts elapsed time, external writers and the internals of piece checks.

The control.rs manual_resume tests exercise both actions after real handle
removal and preserve the separate metadata-only case. A pending magnet
without a storage hold can still be queued before a handle exists. The
model covers storage-held rows and leaves magnet lookup to the Rust test.

## Snapshot ownership

RecheckSnapshot models two finished handles, A and B, for the same ID.
The handles have distinguishable stamps. Collection, replacement and
settlement can interleave. It assumes successful file reads and saves.

| Action | Engine code |
| --- | --- |
| Collect | control.rs settle_after_check collects file stamps in health.rs outside the tick lock. |
| Replace | control.rs recheck_async drops the previous snapshot before releasing the replacement lock. |
| Publish | settle_after_check checks pointer identity under the tick lock before committing stamps and settling metadata. A retired handle returns without writing. |
| DropAfterUnlock | Rejected ordering where A delays its snapshot removal until B has saved. |

OnlyCurrent excludes retired stamps. FreshSurvives requires B's stamps
after B settles. Settles checks that both calls return under fair scheduling.
The early design overwrites B in five steps, the reversed guard rejects
B in three and the delayed removal loses B in four. The inline test
stale_recheck_cannot_replace_the_current_file_snapshot suspends A at its
lock wait, replaces the handle, then checks memory and the saved sidecar.
