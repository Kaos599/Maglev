# Starting with an unavailable torrent

A session row owns the saved hash, folder and selection even if its metadata is missing,
unreadable, damaged or for another torrent. A handle can also fail to open its storage.
A failed row stays visible with Retry. Removing it with Keep files leaves the payload
alone. A second add cannot take over the row. Opening a matching local torrent supplies
metadata for the original row with its original settings.

## Actions and the code they stand for

| Action | Implementation |
| --- | --- |
| Init, Restart | JsonSessionPersistenceStore::stream_all and get read the saved rows again on each Session::new_with_opts. A fresh one-second budget covers all startup magnet lookups together. |
| Found | lost_while_closed_all ignores foreign metadata before checking for missing files. Session::restore_saved and add_torrent check the hash, open storage and persist the handle. Local metadata does not need the peer budget. |
| Timeout, Fail | SerializedTorrent::into_add_torrent falls back to a magnet for empty bytes. Session::add_torrent_internal checks the deadline before peer discovery and limits only resolve_magnet. restore_saved reserves the saved identity before decoding and retains it on failure. |
| Tick | MaglevEngine::tick excludes deferred rows from orphan cleanup and pending timeouts. list and detail expose an error row even without application metadata. |
| Duplicate | is_known and resume_pending_adds protect the saved identity. reject_if_moving blocks unsafe changes until recovery. |
| Retry | resume_with, user recheck and a matching local file in add_torrent_with use retry_saved. Session::retry_restore rereads the row and allows ten seconds for manual discovery. The handle starts paused for admission. |
| KeepFiles | MaglevEngine::delete rejects deletion of unknown files. Session::forget_deferred removes the private row through the persistence store. A failed database write retains ownership. |

## Bounds and checks

Restore follows one row through two restarts. It assumes local storage operations finish,
the runtime schedules ready work and the timer advances. Recovery separates lookup,
decoding, identity and storage errors, with a shared deadline either reached or open.
Retry can fail repeatedly. A successful retry or removal survives reopening. The models
abstract the content of files and the elapsed time. They do not promise peers, working
storage or a bound on all startup I/O.

Run the model checker for this directory with one worker. The negative configurations
must expose an endless wait, dropped row, pruned settings, overwrite, late discovery,
lost ownership, hidden row, wrong identity and payload deletion. The Rust tests filtered
by `startup_restore` use the real JSON store, local files and a loopback tracker.

## A start that takes long

LongStart covers a start that outlasts the splash, up to one that never finishes, and a link shared meanwhile. It assumes
Maglev is in front, so it sees a new link within the minute the store allows, and that a restarted process does start.

| Action | Implementation |
| --- | --- |
| Tick | The two timers in `app/_layout.tsx`: after fifteen seconds the wait is explained, and after a minute a restart is offered, on the waiting screen or over the saved list (`components/ui/NoticeHost.tsx`). |
| Keep | `components/ShareHandoff.tsx` calls `keepPendingShare` while the engine isn't ready. `HandoffHold` binds the hold to that one link and its time, so a newer link never inherits it. |
| Share, Take | `ShareHandoff.put` replaces the waiting link. `ShareHandoff.take` empties the store before it returns the link. |
| Restart | `restartStalledStart` opens Maglev afresh and ends the process that is stuck. |
| Ready | Clears the offer, however late it comes. |

The rejected designs let the link expire (`expire`), hold on to an older link (`older`), offer the restart while a long list
is still loading (`early`), only show text (`text`), or leave the offer up after a late start (`sticky`).
`scripts/test-cached-startup.js` and `LocalTorrentTest.kt` run the same sequences on the code.

## Retry during cleanup

Handoff tracks one old row A, one tick and one possible reuse of its numeric ID by B.
Snapshot and Sweep map to MaglevEngine::tick and tick_from_snapshot. A stale
snapshot triggers a live lookup after the deferred check, before pruning settings.
Retry maps to Session::restore_saved and add_torrent_internal before file initialization.
Remove and Reuse map to session deletion and the next JSON store. LateWrite is an
update_db call from A after deletion or reuse. The JSON write lock protects both
the owner check and the replacement. The moved branch uses the same hash in another
folder, as in a move or recheck. The reused branch uses another hash. A and B are
distinct handles in both branches. LateWrite checks the live session handle for the ID
while holding the JSON lock. Safe protects the file length, the settings during handoff
and the current owner's row. Settles assumes one scheduled retry with completed
local I/O. File length is fixed during this attempt. The rejected designs truncate a
longer file, prune a recovered row or overwrite the new owner. The Rust checks use real session rows.

| Handoff rule | Regression |
| --- | --- |
| Refuse a longer included file on retry and restart. Retry succeeds once the conflict is resolved. | `startup_restore_retry_preserves_longer_replacement` |
| Preserve settings when Retry finishes between Snapshot and Sweep. | `startup_restore_tick_before_retry_keeps_settings` |
| Ignore removed handles before and after ID reuse. B can still save its own changes. | `startup_restore_late_update_cannot_replace_reused_id` |
| Reject A after a move even when its ID and hash match B. Preserve B’s folder, selection and web seeds. | `startup_restore_same_hash_move_rejects_old_handle` |

## Admission after deferred recovery

Admission models one incomplete staged torrent, an active or user-paused record,
zero, one or four units above the reserve, and either Retry or replacement metadata from an add
request for another tree. The target reading stays fixed for this handoff. Recovery
is assumed successful and local work eventually finishes. Settled requires a held,
paused or admitted result. Failed attempts and later user actions are separate.

| Action | Production and check |
| --- | --- |
| Recover, Tick | Session::retry_restore installs a paused handle. MaglevEngine::tick_from_snapshot excludes it until recovery releases ownership. The early design starts it during installation. See `startup_restore_tick_cannot_start_installing_handle`. |
| Admit, Resume | retry_saved checks an active row under admission before release. resume_with checks paused rows on explicit Retry. The skip design trusts a missing pause reason. See `startup_restore_retry_admits_incomplete_active_row` and `startup_restore_repair_keeps_saved_tree_and_pause_intent`. |
| Host | add_torrent_with returns repaired for replacement metadata. EngineHost.addLocalTorrent skips queue marks, staging import and automatic resume. The fresh design applies a new tree and pause intent. `scripts/test-play-storage.js` checks that only a fresh add receives those actions or the feed’s space hold. |
| Verify | During initialization, librqbit's scanned bytes can include invalid pieces. `torrent_remaining` charges the full selection until verification finishes. `startup_restore_checking_bytes_are_not_verified` uses an intermediate scan and positive spare space. |

Four units are selected. Three have been scanned when admission races verification.
Verify can confirm those three or reject them. With only one unit spare, the scanned
design releases an unverified transfer. Safe requires enough space for all four until
the result is known, and allows credit for the three valid units after verification.

## Interactive repair

Interactive follows one resolved source on Add torrent or the share card. The matching
row is live, deferred or absent. A file can supply metadata. A magnet cannot. Inspect
maps to resolve_metadata, the Add torrent resolve handler and QuickShareAdd.inspect
and findExisting. Only a deferred match may bypass the duplicate screen for repair.
EarlyQueue models a tap before Quick Share finishes inspection. Both the button
and the callback check Info.allowsTorrentAction. Only RESTORE or the explicit
Add screen Restore button can submit a bound repair. Ordinary models a separate
unconfirmed request before or after inspection. Even with room for a previously
active torrent, add_torrent_with must return a duplicate without touching the
saved row. The early and implicit designs respectively dispatch a premature
queue request and start a transfer without confirmation. QuickShareRepairTest
and startup_restore_unconfirmed_queue_cannot_restart_an_active_torrent cover these
actions. One such attempt may interleave with the normal confirmation below.

Drift permits removal, recovery elsewhere or changed file contents between preview
and confirmation. Commit carries the preview hash through doAdd or QuickShareAdd.add
to add_torrent_with. An unchanged eligible row can be repaired. A stale confirmation
must fail without a new row, tracker merge, stats or queue mark. The unbound design
adds a new torrent after removal. This models one confirmation and one change,
assuming readable metadata and no unrelated engine failure.
Rust checks the current row again in add_torrent_with. Only its repaired result
selects the repair confirmation in doAdd or finishAdd. Fresh effects include folder
preferences, queue notices, staging import and subtitle requests. The rejected designs
block either entry, open every duplicate or apply fresh effects to a repair.
The startup_restore Rust tests and the add-flow and quick-share scripts cover these paths.

## Recheck callers

See [Recheck](Recheck.md) for the admission model. FinishCheck includes caller
cleanup after resolve_files and the automatic ClearMissing path in engine/health.rs.
Neither may clear a storage hold after file_health.rs preserves it. The clear design
also represents this caller error. The startup_restore Recheck tests exercise
the explicit action and cleanup with another owner present.

### Repair after picking a new queue file

QueueRepair follows Add to queue after an unreadable share. If the new file
matches a deferred row, the repair offer explains that Restore can resume
a previously active download and that it will not queue a new one. Only the
explicit Restore action submits the preview hash. Back and a changed source
cannot start the transfer. The silent design offers the repair without
disclosing its effect on the original queue request.

Back invalidates the repair offer immediately. A retained Restore callback or a
late successful restart response cannot submit after Back. QueueRepair tests both
of these cancelled paths and a restart that completes while the offer is open.

### Leaving during Start now

StartNowExit distinguishes the live Expo stack from the source and focus the
screen has processed. Start now checks the live focused route and its source
before cancelling the metadata read, after cancelling it, and after the add.
A source replacement invalidates the old callback and keeps its reply out of
the new screen. A committed blur or Activity cleanup invalidates the attempt,
even if the same screen regains focus. A fresh tap on the focused screen may
retry.

Header Back and successful add claim the screen's exit once. System Back can
remove the route before its effects run, so the checks also consult the live
stack during that interval. An engine restart retries only the action the
button captured, while its source and focus still own the attempt.

The add-flow regression runs the production handlers against the installed
Expo stack reducer and controls delivery of React effects and native replies.
The negative configurations reject stale source or focus, repeated exit, and
a restart that submits after refocus.
