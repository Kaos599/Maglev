# Starting a new torrent once

A new torrent appears in the session while its files and settings are still being saved.
Only the add may start its initial check. Rules must still reach every other torrent.

```sh
node scripts/check-models.js specs/torrent-admission --jobs 1
```

## States

```mermaid
stateDiagram-v2
  Reserved --> Saving: Publish
  Saving --> Failed: StoreFailed
  Saving --> Configuring: StartPaused
  Configuring --> Ready: Release
  Ready --> Live: Resume
```

## Actions and the code they stand for

| Action | Code |
| --- | --- |
| Initial reservation | `engine/add.rs` takes an admission marker in `add_resolved` before calling librqbit. |
| Publish, StoreFailed | `vendor/librqbit/src/session.rs` inserts the initializing handle before awaiting persistence and removes it on store failure. |
| StartPaused | The same function calls `ManagedTorrent::start` with a paused target. The model folds the file check into this step. |
| Release | `add_resolved` returns after applying priorities and limits. Dropping the guard also releases the marker on error or cancellation. |
| Snapshot, Gate | `engine/tick.rs` collects handles before `engine/gate.rs` checks admissions. A gated handle keeps its metadata but stays out of the plan. |
| Resume | `apply_action` calls `ensure_running`. The model takes the fastest possible check, reaching Live before a delayed add continues. |
| PauseOther | Governance can still pause a second torrent while persistence is stalled. |

## Bounds and rules

One fresh add, one unrelated running torrent and one serialized governance pass at a time.
The new torrent is eligible for a free slot, with no user pause, file conflict or policy hold.
Persistence may stall forever or fail. After a successful handoff, fair ticks eventually
resume it (`EventualResume`). Process death, rollback of interrupted disk writes and
manual restore are outside this model.

- `ReadyBeforeLive` keeps a new torrent stopped until configured.
- `NoDoubleStart` forbids an add failing because the scheduler already started it.
  Without the gate, Publish → Snapshot → Gate → Resume → StartPaused fails in five steps.
- `RulesStayAvailable` keeps a pause available for the unrelated torrent. A global lock
  across persistence fails immediately after Publish.

The Rust regression `governance_waits_for_initial_admission_before_resuming` suspends
a real local torrent add at persistence and runs the planner before completing it.

## Ownership across failure and timeout

`Ownership.tla` starts after two callers saw no duplicate. The first now owns the
metadata and published handle A. One tick can keep A while the store fails and the
other caller retries the same hash as handle B. The model distinguishes the old caller deadline
from the worker settling its store. It assumes the worker eventually
gets a storage result for the progress check, not for safety.

| Action | Code |
| --- | --- |
| TakeSnapshot, Check | `run_gates` checks the session ID and Arc identity after collecting reservations and again after file I/O. `apply_action` checks before executing a planned action. |
| Compete | Both fresh paths in `engine/add.rs` call `claim_fresh`. A single metadata lock protects the check and insertion. A losing caller never reaches rollback. |
| Timeout | The previous deadline passes while `add_torrent_with` still waits for `owned_install`. Only the lookup has a deadline. |
| Finish | `install_fresh` applies the sort result, keeps a held choice, or removes the failed add's metadata. A retry after failure can claim the hash. |

- `CurrentHandleOnly` rejects a tick acting on A after a failed store. TakeSnapshot →
  Finish (failure) → Check breaks the stale design. The Rust test also installs B.
- `WinnerKeepsMeta` rejects a second caller overwriting and removing the winner's row.
- `OwnedUntilSettled` rejects cancelling the store at a deadline. `Settles` checks
  eventual completion when storage responds. `SuccessReachesHost` rejects returning
  a timeout and then installing successfully. Android needs the result to mark the
  queue, reconcile Pause all and import files from the selected folder.

The focused Rust filter `initial_admission` covers the original race, a failed JSON
flush, a same-hash replacement, two optimistic duplicate reads and cancellation
during publication. No Rust scheduler lock spans the storage operation.

## A tick that saw no handle

`BeforePublish.tla` starts with one stale snapshot and an expired threshold. The
file case includes time waiting for the blocking worker. The magnet case includes
time waiting for peers. A second caller can claim the hash only after it is free.

| Action | Code |
| --- | --- |
| Init, Retry | `claim_fresh` in `engine/add.rs` reserves a fresh file with its metadata before dispatch. |
| Resolve, Publish | `run_pending` hands off from lookup to installation before `add_resolved` publishes a handle. |
| Expire | `plan_from_handles` in `engine/tick.rs` checks ownership again before removing an orphan or stopping a lookup. |
| Finish | `install_fresh` or `run_pending` settles the result. A published handle protects its row after the reservation ends. |

`NoLateAbort` rules out Resolve → Publish → Expire aborting a store. `OwnerProtected`
keeps the file row while installation is due, in progress or complete. Without
that protection Expire → Retry → Publish → Finish (failure) breaks `RetrySurvives`.
`Progress` assumes the worker and the tick can run and the store eventually returns.
The two `initial_admission_old_snapshot` regressions use an empty handle snapshot
and expired timestamps without waiting for wall-clock time.

## Retry before the expired task stops

`LookupRetry.tla` bounds the race to two attempts for the same pending source and folder.
The task ID remains distinct even if the first lookup finishes before its abort arrives.

| Action | Code |
| --- | --- |
| Expire, AbortA | `plan_from_handles` marks the lookup expired and removes its registered task under the metadata lock. It aborts that task after releasing the lock. |
| Retry | `restart_lookup` in `engine/health.rs` and `spawn_pending` register the replacement. |
| ResolveA, FailA | `begin_pending_install` and `run_pending` compare the current task with the registered task before publication and settlement. |
| FinishB | The replacement can install and settle its own row. |

`OnlyCurrentPublishes` prevents the old lookup from saving. Otherwise Expire →
Retry → ResolveA → AbortA breaks `NoAbortedStore`. `RetryOwnsRow` also rejects an
old error after Retry. `RetryCompletes` assumes a successful result for the retry.
The `initial_admission_retry` Rust cases let the expired task run before abort
delivery with both a readable and a missing local torrent file.

## Removal while inspecting files and Android queue visibility

`Removal.tla` checks two independent starting points for one hash. One starts
in a pending worker with a longer file. The other starts in a queued Android
add. A second hash can receive a control action even if installation stalls.

| Action | Implementation and regression |
| --- | --- |
| Remove, Retry | `control.rs` delete unregisters the pending task. `claim_fresh` can replace the removed row once cleanup ends. |
| Claim, Hold | After inspection, `add.rs` must recheck the task under the same metadata lock as deletion and reserve publication before writing a choice or handle. Delete during publication can refuse just this hash. The two `during_inspection` tests cover both removal and replacement. |
| Install, Other | `EngineHost.addLocalTorrent` waits outside the marks lock. `initial_admission_android_waits_outside_the_marks_lock` checks the call order. |
| Mark | `NotStarted.onAdded` precedes `nativeFinishTorrentAdd`. The volatile ticket excludes the row from the list and scheduler. `initial_admission_queue_mark_precedes_visibility` checks the interval before release. |

`DeletedChoice` and `InheritedChoice` reject a late write after 3 and 4 steps.
`LockedHost` fails immediately if unrelated controls require the install to
return. `EarlyVisibility` exposes the unmarked row in one step. Settlement
assumes the file and session operations finish. Control availability does
not require that assumption. A process restart exposes unfinished ticket rows paused.

## Pause all during an Android add

`PauseRelease.tla` bounds the release to one ordinary add, one optional Pause all
and a free scheduler slot. Request increments the Android counter. PauseAll
represents the completed list and pause operation. Sample reads the counter
inside `NotStarted.held` in `EngineHost.addLocalTorrent`. With no intervening
request, Release runs under that same lock, so a new Pause all sees the row.
Otherwise Rust applies the user pause and clears the ticket together under
the metadata lock.
Tick represents the first eligible scheduler pass. `LatePause` lets Tick
start a missed row before a separate pause call, breaking NoStartAfterPause
in five steps. Fair calls settle and an ordinary unpaused add can run.
The Rust release regression runs that tick before Android can do more work.

`ResumeHandoff.tla` starts with an unfinished Restore published as queued and
splits the scheduler tick into admission and physical start. A tap ordered
after the final ticket epoch read can reach the queued worker during either
step. `apply_lift_admitted` keeps the row queued through `ensure_running`,
then clears the queue for the same user generation. `pause_async` marks the
user pause and waits for an admitted scheduler resume before stopping the
handle. The tap still only advances the atomic epoch.

`ResumeHandoffEarlyClear.cfg` lets the bulk list miss a physically paused row
with its queue flag already cleared. `ResumeHandoffNoFence.cfg` lets Pause
finish before an admitted resume can start. Both violate `NoStartAfterPause`.
The model assumes the native operations finish. The Rust regression holds the
scheduler just before unpause and checks both the list state and Pause completion
at that point.

Control availability here concerns waiting for installation and session
persistence. The existing `save_meta` path holds the shared metadata lock
through the file flush. A stalled flush can delay `listWithMarks` and
controls behind it. The models assume metadata operations finish.

## Recovering a missing Android reply

`HostTicket.tla` covers one fresh add or explicit Restore, one Pause all and
a restart. Commit puts the completed receipt under the ticket. Kotlin can
read it again after losing the first reply. Mark represents the queue and
Pause all decisions that must precede release. Finish returns an acknowledgement
only after saving. A rejected finish or unavailable receipt leads to Abandon,
which exposes the row stopped. Restart uses the unfinished marker to do the same.
The model assumes either the abandonment call can reach Rust or the engine restarts.

- `MarkedOrStopped` rejects releasing an unmarked row when the add reply is lost.
- `NoFalseSuccess` rejects reporting a failed finish as a completed add.
- `PauseBeforeStart` covers both a Pause all that missed the deferred row and one that reads the row after release, before its first tick. A ready Restore publishes as queued while its handle is still paused. `HostTicketUnqueuedRestore.cfg` rejects exposing that handle as an untagged pause.
- `CommittedRowReturns` checks that the row eventually becomes visible.

`TicketSession.tla` lets a finish caller keep an old engine reference while
shutdown and replacement proceed. `CurrentSessionOwnsCheckpoint` requires
that only the current generation can write its checkpoint.
`TicketSessionStale.cfg` allows the captured caller to overwrite the new
checkpoint. Rust checks shutdown under the metadata lock before saving a
ticket. Shutdown waits for earlier writes and saves its final checkpoint before
the next session opens the directory.

`PauseTicketFinish.tla` splits the checkpoint from publication. Pause all can
advance the epoch while the checkpoint is being written. The final read keeps
the ticket hidden if a tap arrived and Kotlin still owes the membership mark.
`PauseTicketLate.cfg` rejects publishing a running torrent in that interval.
`PauseTicketUnmarked.cfg` rejects publishing it paused without membership.
The write keeps the ticket on disk. A restart before the later checkpoint
exposes it paused.

The Rust tests in `engine/tests/host_ticket.rs` cover receipt recovery, storage
failure, restart, an old engine callback, and Pause all both immediately after
publication and at the end of a checkpoint for a direct add or Restore.

Android's `nativeNotifyTorrentPauseAll(J)V` advances the epoch without waiting
for the engine or its locks. Kotlin sends the original count as
`host_pause_epoch`. `NativeCore.nativeFinishTorrentAdd` wraps
`nativeFinishTorrentAddV3(Ljava/lang/String;ZZ)I`. Its results are failed
(`0`), published (`1`), and pause membership required (`2`). The loader
requires `nativeTorrentTicketAbiVersion()I` to return `3`.

`CheckWake.tla` covers the first check in `engine/tick.rs`. A resume requested
during the check can leave librqbit paused when the check finishes. For the
first second, `ensure_running` asks the planner to run again as soon as that
happens. Later completions rely on the regular tick. Both use the same
planner, so a hold can still prevent the start. The model allows the waiter to
time out before completion or miss a completion that races its deadline.
Eventual progress assumes the check finishes and periodic passes continue.
The model abstracts the planner's permission check and start as one action.
The separate ResumeHandoff model covers a pause racing that action.
The Rust tests run the actual planner loop with its first timer deferred for
the fast check, and with the waiter expired for the slow check.
