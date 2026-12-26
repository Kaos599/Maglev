# Resume file writes

A link download keeps a small resume file (`<name>.maglev-dl.json`, the sidecar) next to its part file, so it can go on from where it was after a restart. It says how many bytes are done, and a resume never fetches those again. A write to the part file first lands in the phone's memory; only a sync puts it on storage. So the resume file must never claim a byte that isn't synced yet: a power cut would lose the byte, and the finished file would have a hole nobody looks for.

A running transfer syncs the part file and writes the resume file every 2 s. A sync can take a long while on a busy phone or a slow card, so it runs with the download list unlocked and only the last step, the rename that puts the resume file in place, takes the lock. A pause, a rule, a full disk and Shut down work the same way: under the lock they stop the transfer and note where it stood, so the row is paused at once, and the sync and the resume file follow. So does a change of network, from mobile data to Wi-Fi say, which starts the transfer again at once: without the note it would fetch up to 2 s of the download a second time. Meanwhile you may resume the download, give it a new link, remove it, or shut Maglev down, and Android may close Maglev or the battery may run out. Once every byte is in, the transfer syncs the part file one last time and gives it its final name.

A sync can fail, on a worn card or a full disk. Android then drops the bytes it couldn't write and says so once: the next sync reports nothing, and the bytes are still gone. So Maglev notes a failed sync (`Live::sync_error`) and believes no later one. The transfer stops with the storage's error, and the next one goes on from the older resume file, fetches the rest again and syncs that. A change of network right after a failed sync does the same: its note is refused, and the transfer goes back to the older resume file.

The model checks that no position is ever saved before its bytes, that no file is finished before its bytes are on storage, that an older write never lands on top of a newer one, and that a temp file left by Android closing Maglev mid-write doesn't stay in your download folder.

Check it:

```bash
node scripts/check-models.js specs/sidecar-flush
```

## States

The periodic write of one running download. Every step you take on the download bumps its count under the lock; the rename happens only when the count is still the one the write read.

```mermaid
stateDiagram-v2
  state "Waiting 2 s" as Idle
  state "Count read" as Ticketed
  state "Part file synced, temp file written and flushed" as Staged
  state "Temp file left in the folder" as Left
  state "Stopped: the next transfer goes on from the older resume file" as Failed
  [*] --> Idle
  Idle --> Ticketed: the transfer reads the count
  Ticketed --> Staged: it syncs the part file and writes the positions to a temp file
  Ticketed --> Failed: the sync failed: nothing is written, the older resume file stays
  Staged --> Idle: same count, still listed: the temp file is renamed into place
  Staged --> Idle: you paused, gave a new link, removed it or shut down: the temp file is deleted
  Staged --> Left: Android closes Maglev, or the power goes
  Left --> [*]: the next start deletes it once it is 5 minutes old
  Failed --> Idle: you tap Retry, a full disk has room again, or the network changed before the transfer stopped
```

The end of a download.

```mermaid
stateDiagram-v2
  state "Every byte is in" as Whole
  state "Part file synced" as OnStorage
  state "Finished: final name, no resume file" as Finished
  state "Stopped with the storage's error" as Failed
  [*] --> Whole
  Whole --> OnStorage: the last sync
  Whole --> Failed: it failed, or a sync before it did
  OnStorage --> Finished: still downloading
  OnStorage --> [*]: you paused or removed it meanwhile
  Failed --> [*]: the next transfer goes on from the older resume file
  Finished --> [*]
```

The place where a pause, a rule, a full disk, a change of network or Shut down stopped the transfer.

```mermaid
stateDiagram-v2
  state "Place noted, the row is paused" as Noted
  state "Part file synced, temp file written and flushed" as Synced
  state "Saved: a resume goes on from here" as Saved
  state "Dropped: the older resume file stays" as Dropped
  [*] --> Noted: the transfer is stopped, under the lock
  Noted --> Synced: list unlocked
  Synced --> Saved: the note is still there: the temp file is renamed into place
  Noted --> Dropped: you removed it, gave a new link or started over, the sync failed, or Shut down waited 5 s
  Synced --> Dropped: the same
  Saved --> [*]
  Dropped --> [*]
```

A resumed transfer saves a note that is still open before it reads the resume file, so tapping Resume at once costs no bytes. So does a transfer that starts again on a new network, however slow the storage is: its own bytes have to get past the same sync, so giving up would save no time and fetch the bytes since the last write again. Pause and Remove work at once meanwhile.

## Rules

| Rule | In plain words |
|---|---|
| `SavedIsOnStorage` | A saved position never covers bytes that are not on storage. |
| `NoHole` | A saved position never covers bytes the part file doesn't hold, not even after a power cut. |
| `NoStaleSidecar` | The resume file in place never claims less than the newest one a pause, a new link or Shut down put there. |
| `SwitchKeepsBytes` | A transfer that starts again on a new network goes on from where it stood, unless a sync failed. |
| `RemovedStaysGone` | A removed download's resume file never comes back. |
| `FinishedIsOnStorage` | A finished file is on storage, to the last byte. |
| `FinishedLeavesNoRecord` | A finished file has no resume file next to it, not even from a write that started before it finished. |
| `NoTempSurvivesSweep` | Right after a start, no temp file old enough to sweep is left in the download folder. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SidecarFlush.cfg` | A stop is noted under the lock; the part file is synced and then the resume file lands, with the list unlocked. Every step bumps the count, Shut down included. The start sweeps `*.maglev-dl.json.<process>.<count>.tmp` files older than 5 minutes in the main folder, its type folders and the folder of every download in the list. A change of network notes the place too. After a failed sync nothing is saved or finished until the transfer has gone back to the resume file. | All rules hold in every reachable state. |
| `PauseNoSync.cfg` | A pause and Shut down write the resume file at once, under the lock, and sync nothing. This was the design up to 1.7. | `SavedIsOnStorage` breaks in 2 steps: bytes are written, you pause. |
| `PowerCutHole.cfg` | The same design, checked for the damage only. | `NoHole` breaks in 3 steps: bytes are written, you pause, the power goes. The resume file claims bytes that are gone. |
| `SwitchNoSave.cfg` | A change of network starts the transfer again from the last 2 s write and notes nothing. This was the design up to 1.7. | `SwitchKeepsBytes` breaks in 2 steps: bytes are written, the network changes. |
| `ShutdownNoBump.cfg` | Shut down leaves the count alone. | `NoStaleSidecar` breaks in 7 steps: the transfer reads the count and stages its write, more bytes arrive, you shut down, the stop is synced and lands, and the transfer's rename puts the older position over it. |
| `NoStartSweep.cfg` | The start sweeps only Maglev's own data folder. | `NoTempSurvivesSweep` breaks in 5 steps: the transfer reads the count, writes its temp file, Android closes Maglev, minutes pass, and Maglev starts with the temp file still in your folder. |
| `SyncErrorDropped.cfg` | The 2 s write ignores a failed sync of the part file and saves the position anyway. | `SavedIsOnStorage` breaks in 4 steps: bytes are written, the transfer reads the count, the sync fails, and the rename puts the new position in place. |
| `FinishUnsynced.cfg` | The last sync fails and the file is finished all the same. This was the design up to 1.7. | `FinishedIsOnStorage` breaks in 4 steps: both bytes are written, the last sync fails, and the file gets its final name. |
| `SyncAgain.cfg` | A failed sync leaves no note, so the next one, which reports nothing, is believed. | `SavedIsOnStorage` breaks in 4 steps: bytes are written, you pause, the sync of the stop fails, and a new link syncs again and saves the position. |
| `FinishSyncAgain.cfg` | The same design, followed to the finish. | `FinishedIsOnStorage` breaks in 5 steps: both bytes are written, the last sync fails, a second one reports nothing, and the file gets its final name. |
| `NoteClearedFirst.cfg` | A transfer that starts forgets a failed sync first, and only later, after it has read a share link again say, goes back to the resume file. | `SavedIsOnStorage` breaks in 6 steps: bytes are written, the network changes, the sync of that place fails, the new transfer forgets it, you pause, and a new link syncs again and saves the position. |

## Shut down and a file that ends at that moment

A second model in this folder, `ShutdownPass.tla`. Shut down stops the downloads one after the other and leaves each one's state as running, so the next start goes on with it. A file that ends meanwhile runs a governance pass, which takes a running download without a task for a crashed one.

| Rule | In plain words |
|---|---|
| `OnlyCrashesFail` | Only a download whose task crashed is called failed. Shut down fails none. |
| `StoppedStaysStopped` | What Shut down has stopped is not started again. |

| Design | What it did | Result |
|---|---|---|
| `ShutdownPass.cfg` | Shut down sets a flag before it stops anything. A pass looks at it in the step that reads the list, and again before it gives a waiting download a place. | All rules hold with two running downloads, one waiting and two places. |
| `PassIgnoresShutdown.cfg` | A pass does not look at the flag when it reads the list. | `OnlyCrashesFail` breaks in 5 steps: a file ends, you shut down, another download is stopped, the pass reads the list and calls that one failed. |
| `StartIgnoresShutdown.cfg` | A pass looks at the flag only when it reads the list. | `StoppedStaysStopped` breaks in 5 steps: a file ends, the pass reads the list, you shut down, the waiting download is seen to, and the pass starts it. |

| Action | Code (`native/maglev-core/src/http_dl/driver/`) |
|---|---|
| `YouShutDown`, `ShutdownStops` | `actions.rs` `Downloads::shutdown`: `Inner::closing` is set under the start lock and the list's lock, then each task is taken in a lock of its own |
| `FileEnds`, `TaskCrashes`, `PassComesDue` | the transfer task finishing (its next step is `pump`), a panic in it, and the engine's regular pass |
| `PassReads`, `PassCallsFailed` | `govern.rs` `govern`: the block that collects the facts, then `Event::Transient` for each dead one |
| `PassStarts` | `govern.rs` `govern`, the queue's loop: `has_free_slot` (`manager.rs`) and the start, under the start lock |

It leaves out the rules that hold or free a download (Wi-Fi only, storage): neither gives a download a task.

## Actions and the code they stand for

One action is one stretch of code under the download list's lock (`Downloads::inner`), or one stretch with no lock held.

| Action | Code |
|---|---|
| `TransferWritesBytes` | the writes to the part file in `native/maglev-core/src/http_dl/driver/transfer.rs` and `segments.rs` |
| `TransferTakesTicket` | `native/maglev-core/src/http_dl/driver/dispatch.rs` `side_ticket`, called by `flush_side` (`transfer.rs`), `flush_parts` and `fall_back_as` (`segments.rs`), and `flush_stream_side` (`stream_run.rs`) |
| `TransferStagesWrite` | the same flushers inside `block_in_place`: the positions' snapshot, `sync_data`, then `Sidecar::stage` (`sidecar.rs`) over `stage_atomic` (`meta.rs`) |
| `TransferSyncFails` | the same flushers when `sync_data` fails: `flush_side` and `flush_parts` write nothing; `fall_back_as` cuts the older sidecar to its own contiguous prefix, so it claims no more than before. All of them, `flush_stream_side` too, sync through `sync_bytes` (`dispatch.rs`), which runs one sync of a download at a time and notes a failure in `Live::sync_error` before the next one can start |
| `TransferCommitsWrite` | `dispatch.rs` `save_side`: the check and `Staged::commit` under the lock; a dropped `Staged` deletes its temp file (`meta.rs`) |
| `TransferStarts` | `dispatch.rs` `start_task`: the wait for `Live::turn` and `save_stop`; then `claim_part` (`publication.rs`) takes the position from the sidecar, and `prepare_part` (`transfer.rs`) or `choose_parts` (`segments.rs`) reads the sidecar. A transfer that waits before that, for a share link's file address say, still has its older count and the note of a failed sync |
| `TransferOpens` | `transfer.rs` `transfer`: `trust_syncs` (`dispatch.rs`) clears `Live::sync_error` right after `claim_part`, with no wait in between, then the part is opened. For a video stream it does so before `transfer_stream` reads the sidecar. Until then `Live::opening` keeps a stop from noting a place |
| `TransferSyncsWholeFile`, `WholeFileSyncFails` | `transfer.rs` `finish`: `sync_all` through `sync_bytes`. The last look at a link with no ETag (`finish_checked`) syncs the same way before it asks the server, and stops there when that fails. The end of `transfer_stream` (`stream_run.rs`) syncs every track of a video stream like this before the stream counts as whole |
| `TransferFinishes` | `finish` again: `dispatch_if` for `Event::AllBytes`, then `Event::HashOk`, which renames the part file |
| `TransferFails` | `transfer.rs` `sync_failed`, called by every flusher's caller; `fall_back_as` has saved its cut record by then: the storage's error, or the pause for a full disk, and only for the transfer that still has the download. A resumed one that waits for its turn goes back to the sidecar by itself |
| `YouPause` | `dispatch.rs` `dispatch_if` (bumps the count with `Live::sidecar_changed`, `driver.rs`), then `note_stop` for `Effect::FlushSidecar`. A rule and a full disk take the same path |
| `NetworkChanges` | `actions.rs` `network_changed`, for each downloading row: `note_restart` (`dispatch.rs`) bumps the count and notes the place, then `start_task`, in one lock. A row with no place to note (`stopped_at`) keeps its count, so a write on its way still lands. After a failed sync the note is there and its sync is refused, so `MaglevGivesUpStop` follows |
| `MaglevSyncsStop`, `MaglevLandsStop`, `MaglevGivesUpStop` | `dispatch.rs` `save_stop`: `sync_data` and `Sidecar::stage` with no lock (`stop_sidecar` saves nothing when another file has the part's name), then the check of `Live::stopped` and `Staged::commit` under it. Shut down gives up in `land_stops` (`actions.rs`). The look for the same file when a link is added (`download_conflict` in `duplicates.rs`) starts none of these: `await_stops` waits for them, for that download only and for 2 s at most, then reads the sidecar in place |
| `YouRemove` | `dispatch_if`; the sidecar is deleted by `delete_files` (`files.rs`) and the note goes with the download's `Live` |
| `YouGiveNewLink` | `actions.rs` `refresh_url`: the part file is synced through `sync_bytes` once the overlap was read, then the new link's sidecar is written inside `dispatch_if` |
| `YouGiveNewLinkUnsynced` | `refresh_url` when that sync fails: the sidecar in place is written again with the new link's validator and the positions it had |
| `YouResume` | `dispatch_if` for the event; the note stays for `TransferStarts` |
| `YouShutDown` | `actions.rs` `Downloads::shutdown`, then `land_stops` |
| `MaglevStarts` | `manager.rs` `Downloads::build`: `restore`, then `sweep_sidecar_temps` over `sweep_stale_sidecar_tmp` (`sidecar.rs`); `sweep_type_folders` does the same for the type folders once the engine has read the sort settings |
| `AndroidKillsMaglev`, `PowerIsCut`, `MinutesPass` | Android, the battery and time. No Maglev code runs. |

The other steps that write or delete the sidecar under the lock outside the machine also bump the count and drop an open note (`update_side`): Retry after the file changed and Download again (`actions.rs`), Start over on a held part (`existing_run.rs`), a page instead of a file and the transfer's first sidecar (`transfer.rs`). Start over with a new link drops it inside `dispatch_if`. So do a link check that found another file or another address (`before_new_facts` and `follow_link` in `duplicates.rs`) and a download that takes a free name because its part is gone or another file has its name (`claim_part` in `publication.rs`). The extension a nameless file takes (`transfer.rs` `name_from_content`, through `stage_name`) comes after the last byte, when no note is open. None of them saves a position that isn't in the sidecar already, so the model leaves them out.

Three more writers save a position, each after its own sync and only with the count they read: `checkpoint_replacement` and the way back of `restart_whole` (`transfer.rs`, modelled in `specs/resume-body`), and `finish` (`transfer.rs`), which claims the whole file once every byte is in. They are `TransferTakesTicket`, `TransferStagesWrite` and `TransferCommitsWrite` again. When the sync fails, `finish` leaves the older sidecar and stops the download, and a restart stops before it changes anything.

## What the model leaves out

- A folder of its own, a playlist's say, that no download in the list uses any more. Its temp file stays: nothing tells Maglev of that folder.
- More than one download. Each download's sidecar is its own file and its own count, so two downloads never meet in this model's rules.
- Where in the file the bytes are. A count stands for them, for one connection and for several: a split download's sidecar holds one position per part, and one sync covers them all.
- Video streams. A pause and a change of network write nothing for them: the sidecar of the last periodic write (`flush_stream_side`), which synced every track first, stands. After a failed sync that write leaves the older sidecar in place and the stream stops, like any other download.
- A folder on a file system with no sync at all, which answers EINVAL, ENOSYS or EOPNOTSUPP every time (`ask_sync` in `meta.rs` asks twice, since a lost write can give the same code but only once). Nothing was lost there and no better answer will come, so the file is finished, and `FinishedIsOnStorage` can't be promised. No position is saved, for a split download and a video stream either, so a resume fetches the file from the last one that was.
- A pause while the last sync runs. A sync that ends after the pause is `TransferSyncFails` or `TransferStagesWrite` with the task already gone, and `TransferFinishes` changes nothing for a paused download.
- Android writing the part file to storage by itself. That only makes more of it safe.
- A rename the power cut undoes. The older sidecar is back then, and it claimed bytes that were synced before it.
- The engine starting again in the same process after Shut down. The old flush then checks the old download list, whose count Shut down bumped, which is the `shutDown` state here.
- A failed write or rename. Either leaves the sidecar in place as it was, and the temp file is deleted (`Staged`'s drop), so no saved byte is lost through it; after a change of network it costs fetching the bytes since the older one again. A failed sync is a step of its own: `TransferSyncFails`, `YouGiveNewLinkUnsynced`, or `MaglevGivesUpStop` for a stop.
