# Removing a torrent

Remove and Recheck can act on the same hash. Recheck temporarily detaches its handle while it saves the session change and adds it back. Pending metadata work and the file gate can also outlive an earlier look at the torrent.

- Recheck owns the hash while it swaps handles and updates the row. Remove can retry once that swap completes.
- Remove cancels the registered task and holds the hash through sidecar cleanup. Delayed work for that row cannot register while Remove owns it.
- A file-gate verdict can update the row only while its original handle still owns it.

```mermaid
stateDiagram-v2
    Present --> Rechecking: Recheck reserves and detaches
    Rechecking --> Present: Replacement published
    Present --> Removing: Remove reserves and cancels lookup
    Removing --> Removed: Session and sidecars cleaned
    Removed --> Present: Fresh add
```

| Model action | Engine path |
| --- | --- |
| RecheckDetaches, RecheckReadds | `control.rs` `recheck_async` |
| RemoveReserves, RemoveFinishes | `control.rs` `delete` |
| FreshAdd | `add.rs` `claim_fresh` and installation |
| PendingRegisters | `add.rs` `spawn_pending` |
| GateChecks, GatePublishes | `gate.rs` `run_gates` and verdict publication |

The race model checks one hash and two handle identities. The rejected variants allow Recheck without a reservation, allow a pending task to register through removal, or publish a verdict based on an earlier ownership check.

## Saved session

A failed JSON commit leaves the handle, saved row, and payload available for retry. Cancellation while waiting for publication or the JSON lock also preserves them. Once deletion begins its synchronous JSON commit, the caller gets the commit result. Success removes the handle and attempts file cleanup before polling can yield again.

| Model action | Engine path |
| --- | --- |
| Start | `session.rs` `Session::delete` waits for membership changes and the persistence lock |
| StoreFails | `session_persistence/json.rs` restores the row in memory and returns the flush error |
| StoreCommits | JSON rename, then handle detachment and cleanup |
| CallerCancels | The caller drops the delete future at an asynchronous wait before the commit |

The durability model covers cancellation and JSON commit errors. A process killed after the rename can leave sidecars or payload files behind. File cleanup failures and storage power loss have separate failure paths.

## Removing on a full phone (`FullRemoval.tla`)

With no free byte the session can't be saved again, and Remove is how a person frees room. Remove then notes the removal by renaming the torrent's own `.torrent` file to `<hash>.<save number>.removed`, which needs no room. From that rename on the torrent is gone: a start leaves out its row, whatever the saved session still says. Only then do the downloaded files go. The next save that works leaves the row out itself, and the note is deleted after it.

Every save of the session has a number, and a note counts only for the save it names. Without that, Android closing Maglev right after the same torrent was added again, with the note still there, would lose the new one. A note that names another save is deleted at the start.

A magnet still looking for its torrent has no row in the session, only one in Maglev's own list (`maglev_meta.json`). When that list can't be saved after a removal, an empty file `<hash>.<second it was added>.dropped` names the row. A start leaves the row out, so the magnet isn't looked up again, and the next save that works deletes the file. The same magnet added again has another time, so the note never takes it. The model doesn't cover this note. An empty file needs no room for bytes, but where the storage refuses even that, the magnet can come back.

Only Remove does this. A move takes the torrent out of the session and puts it back, so there a failed save still leaves everything as it was. Any other error than a full disk is also as above.

| Rule | In plain words |
| --- | --- |
| `StaysRemoved` | A removed torrent never comes back, over deleted files or without them. |
| `NothingLost` | The same torrent added again stays. The model has one torrent; rows of others are left alone because a row is dropped by its hash. |
| `FilesThere` | A torrent in the list has its files. |
| `WorksWhenFull` | Remove isn't refused for lack of room. |

| Design | What it did | Result |
| --- | --- | --- |
| `FullRemoval-Safe.cfg` | The design above. | All rules hold. |
| `FullRemoval-Refuses.cfg` | A save that fails stops Remove. | `WorksWhenFull` breaks. |
| `FullRemoval-FilesFirst.cfg` | Delete the files, then save. | `StaysRemoved` breaks: Android closes Maglev in between. |
| `FullRemoval-ByHash.cfg` | The note names the torrent only. | `NothingLost` breaks: added again, and closed before the note went. |

| Model action | Engine path |
| --- | --- |
| Remove, RemoveFull | `session.rs` `Session::remove_for_good`, `session_persistence/json.rs` `delete_when_full` and `note_removal` |
| Unlink | `session.rs` `delete_with`, after the store answered |
| AddAgain, OtherSave, Clear | `session_persistence/json.rs` `flush` |
| Start | `session_persistence/json.rs` `JsonSessionPersistenceStore::new` |
| (not in the model) | `meta.rs` `settle_removed`, `drop_removed` |

## Is it still Maglev's file? (`FileProof.tla`)

Delete files takes only a file that looks as Maglev left it: same device and inode, size, modification time and change time. A file someone edited or put there stays, and Remove answers `STALE_TRANSFER`.

The change time alone can't decide. Android can set it on a finished file without touching the bytes, and on shared storage the new time can show up only with a later read, such as the first upload of a seeding torrent. But an edit that puts the modification time back leaves the same trace. So when nothing but the change time moved, Maglev reads the file and checks it against the torrent's own piece hashes. It notes what the file looks like before the first byte is read, and the result counts only if the file still looks like that after the last one. Maglev's own writes give the file new times too, so it remembers that a proof is owed.

Everything else that differs is refused without a read. A torrent that stopped with an error has closed its files. Then the inode number can be used again, and a copy someone put there can even have the right bytes, so there a moved change time is refused as well. That also holds when the file is opened again.

| Rule | In plain words |
| --- | --- |
| `ForeignStays` | A file someone else changed or put there is never deleted. |
| `OursGoes` | Maglev's own complete file is never refused while it has been open all along. |

| Design | What it did | Result |
| --- | --- | --- |
| `FileProof-Safe.cfg` | The design above. | Both rules hold. |
| `FileProof-Contents.cfg` | While the file is open the change time is left out. | `ForeignStays` breaks: an edit put the modification time back. |
| `FileProof-LateLook.cfg` | The hashes decide, and what the file looks like is noted after the read. | `ForeignStays` breaks: the file changed after its bytes were read. |
| `FileProof-WriteForgets.cfg` | Maglev's next write forgets that the change time had moved. | `ForeignStays` breaks: the edit came before that write. |
| `FileProof-ReopenBlind.cfg` | A file opened again counts as held all along. | `ForeignStays` breaks: while it was closed, a copy with the same bytes, date and inode number took its place. |
| `FileProof-EveryStamp.cfg` | The change time must always match. | `OursGoes` breaks: the system set the change time. |
| `FileProof-NoStamp.cfg` | The change time never counts. | `ForeignStays` breaks: an edit put the modification time back. |
| `FileProof-InodeOnly.cfg` | Only the inode counts. | `ForeignStays` breaks: another app edited the file. |

| Model action | Engine path |
| --- | --- |
| OurWrite | `opened_file.rs` `modify_with_progress` |
| LetGo | `opened_file.rs` `detach_after_failure` |
| Reopen | `opened_file.rs` `OpenedFileLocked::hold` |
| StartProof | `opened_file.rs` `start_proof`, called from `torrent_state/mod.rs` `prove_files` |
| ReadBytes | `torrent_state/mod.rs` `check_piece_for_removal`, with `file_ops.rs` `check_piece` |
| FinishProof | `opened_file.rs` `finish_proof` |
| Matches, MayDelete, Remove | `opened_file.rs` `check_selected`, `remove_selected` |
| SystemStamps | Android, for example its media scanner |
| Edit, Replace | another app |

The model has one file. That a batch is proved and checked as a whole before the first file goes is the order in `control.rs` `prove_removal`, `torrent_state/mod.rs` `freeze_file_removal` and `paused.rs` `remove_files_data`, and the engine tests cover it. Three more things differ from the code:

- The model reads a file again for as long as it keeps moving. Maglev reads it twice, then refuses, and the next Remove starts over.
- `complete` stands for every reason the hashes can't prove a file: a piece not downloaded yet, or one that reaches into a neighbour that is missing or changed. Such a file is refused.
- Between the last look at the name and the unlink there is a moment no check covers.

Run the model with `node scripts/check-models.js specs/torrent-removal`.
