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
