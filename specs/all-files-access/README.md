# All files access: one copy in a picked folder

On Android 11 and later an app can write by path only inside Download and Documents. Any other picked folder is staged: the download goes to Maglev's own folder and is copied at the end, so it needs twice the space. With access to all files, Maglev writes straight into the picked folder.

A torrent staged before the access was given moves on once its saved copy is complete: Maglev reads every piece of the saved file back, points the torrent at it, and only then frees the first copy.

The model follows one download from the add on, while the person gives or takes the access, edits or deletes the saved file, a card is pulled out, or Android ends Maglev.

```mermaid
stateDiagram-v2
  [*] --> Direct: added with access
  [*] --> Staged: added without
  Direct --> Sharing: finished
  Staged --> Copying: finished
  Copying --> SharingStaged: copy checked
  SharingStaged --> Both: access given, every piece read back
  Both --> Sharing: first copy freed
  Both --> SharingStaged: saved file changed or gone, first copy whole
  Both --> Asking: saved file changed or gone, first copy partly freed
  Direct --> Held: Maglev starts and can't write there
  Sharing --> Held: Maglev starts and can't write there
  Held --> Direct: access or card is back
  Held --> Sharing: access or card is back
```

| Rule | What it says |
|---|---|
| `OneCopy` | A download added with the access never has a second copy. |
| `NoLoss` | Once a download was whole, a whole copy exists: the first one, or a checked saved one. Only the person can end that, by changing the last copy. |
| `RowWhole` | The folder in a finished torrent's saved row holds the whole torrent, so a start never finds it empty. |
| `TheirFile` | Maglev never writes over or deletes a saved file the person changed. |
| `NoRestart` | Nothing already downloaded is thrown away by giving or taking the access. |
| `NoBlindWrite` | Nothing runs in a folder Maglev can't write to. |
| `ModeKept` | How a download is saved is fixed when it is added. A finished, checked, staged torrent goes on from the saved file, and back to its first copy when that file no longer matches. |
| `Returns` | A held download goes on by itself once the access and the card are back. |
| `OthersFile` | A saved file that a second torrent uses too stays when the first one is removed with its files. |
| `Settles` | With the access, the second copy of a staged torrent goes away, unless the saved file changed, failed three reads, or a second torrent uses the first copy. |
| `NoteEnds` | A torrent is never left between its two copies. |
| `Patient` | After the switch, a whole saved file is given up only after three failed reads. |
| `AsksForCause` | The person is asked about missing files only when the saved file changed, is gone or could not be read three times. |
| `ReadsEnd` | A saved file that can't be read is not read again for ever. |

| Design | What it did | Result |
|---|---|---|
| `FreeEarly.cfg` | Freed the first copy while the saved one was not checked. | `NoLoss` breaks. |
| `Recreate.cfg` | Started downloads without looking whether the folder can be written. | `NoRestart` breaks: the files look gone and are made again. |
| `FollowAccess.cfg` | Chose the way of saving again at each start. | `NoRestart` breaks: a half finished staged download starts over in the picked folder. |
| `NeverReturns.cfg` | Left held downloads to the person. | `Returns` breaks. |
| `SizeOnly.cfg` | Took a saved file of the right size as whole. | `NoLoss` breaks: the person had changed it, and the only good copy was freed. |
| `FreeFirst.cfg` | Freed the first copy before the torrent's row named the saved file. | `RowWhole` breaks: a stop in between leaves a row with no files. |
| `NoNote.cfg` | Kept no note of the first copy on disk. | `Settles` breaks: a stop before it is freed leaves it for good. |
| `StayOn.cfg` | Stayed on the saved file after the person changed it. | `TheirFile` breaks: the torrent downloads its own bytes over their change. |
| `RunsFirst.cfg` | After a stop, let the torrent run before the saved file was read again. | `TheirFile` breaks: it finds the changed piece and downloads over it. |
| `NobodyAsked.cfg` | Deleted the saved file with the torrent without asking who else uses it. | `OthersFile` breaks: the second torrent kept no copy of its own. |
| `RemoveByPath.cfg` | Deleted the saved file by its path, whatever it looked like. | `TheirFile` breaks: the person had changed it. |
| `OneFailure.cfg` | Gave the saved file up after one failed read. | `Patient` breaks. |
| `HalfBack.cfg` | Went back to a half freed first copy because a second torrent used the saved file. | `AsksForCause` breaks. |
| `ReadsAgain.cfg` | Read the file again after every failure. | `ReadsEnd` breaks. |
| `AllFiles.cfg` | The design. | All rules hold. |

`Wait.tla` is one download whose folder can close, because the access is off or the card is out. It covers what `AllFiles.tla` leaves out: an add while the folder is closed, a card that goes while Maglev lives on, and a file that another app puts at the name meanwhile.

| Config | What the design did | Result |
|---|---|---|
| `WaitRefuse.cfg` | Refused a new download while the folder was closed. | `NoLostRow` breaks: the download is nowhere. |
| `WaitFail.cfg` | Took the refused write as a failure. | `NoError` breaks: a card pulled out ends the download. |
| `WaitBlind.cfg` | Went on without a look at the folder. | `AsksFirst` breaks: it writes into a file that turned up. |
| `WaitStay.cfg` | Left held downloads to the person. | `Returns` breaks. |
| `WaitOutside.cfg` | Refused a torrent that could not load at the start, whoever asked. | `Returns` breaks: it waits with its card in the phone. |
| `WaitUnread.cfg` | After a failed write, compared the files without reading them again. | `NoFalseQuestion` breaks: Maglev's own files look like somebody else's. |
| `WaitOnce.cfg` | Believed a look at the files that the card left in the middle. | `NoFalseQuestion` breaks: every file looked gone. |
| `WaitRemake.cfg` | Loaded a torrent without a look for deleted files. | `NeverMadeAgain` breaks: they are downloaded again without a question. |
| `WaitReplace.cfg` | Took the files to ask about from the record of checked pieces alone when a torrent was loaded. | `AsksFirst` breaks: a check that was cut off had thrown the record away. |
| `WaitUnmarked.cfg` | Took a file with no checked piece for Maglev's. | `AsksFirst` breaks: it can be somebody else's, put there while the card was out. |
| `WaitForget.cfg` | Kept no list of the files that had data while they were read again. | `NeverMadeAgain` breaks: the card goes during the reading, a film is moved off it, and it is downloaded again. |
| `WaitGiveUp.cfg` | Ended the wait after one load that the card refused. | `AsksFirst` breaks: Retry asks nothing. |
| `WaitPast.cfg` | Let Retry start a torrent whose files could not be read. | `AsksFirst` breaks. |
| `WaitTagged.cfg` | Left a torrent with an open question out of the wait. | `Returns` breaks: it is never loaded, and its question can't be answered. |
| `Wait.cfg` | The design. | All rules hold. |

`TwoQuestions.tla` is a torrent whose card was out while the person deleted a film of it and somebody else's file came to another name. Each needs its own answer.

| Config | What the design did | Result |
|---|---|---|
| `QuestionSkips.cfg` | Did not look for files of somebody else when a film was gone. | `AsksFirst` breaks: the answer about the film starts the torrent, and it writes into the other file. |
| `QuestionForgets.cfg` | Let the torrent go after the answer about the other file. | `NeverMadeAgain` breaks: the film is downloaded again without a question. |
| `QuestionClears.cfg` | Dropped the question when somebody said that the hold was over. | `NeverMadeAgain` breaks. |
| `QuestionCovers.cfg` | Let the question about the film take the place of the open one at a start. | `AsksFirst` breaks. |
| `TwoQuestions.cfg` | The design. | All rules hold. |

`CutReading.tla` is the reading of such a torrent's pieces: the card can leave during it, another drive can come or go, and Android can end Maglev.

| Config | What the design did | Result |
|---|---|---|
| `CutForgets.cfg` | Did not note at a start that loading a torrent with no record of checked pieces is the reading it waits for. | `NeverToldWrong` breaks: the card is in, and the person is told that it is missing. Then everything is read a second time. |
| `CutAnyDrive.cfg` | Told a card's stay by the date of the folder that holds all drives. | `NeverForNothing` breaks: a USB stick comes, and a good reading is thrown away. |
| `CutDevice.cfg` | Told it by the card's device number alone. | `JudgedTrue` breaks: Android gives the next stay the same number, so a reading that the card left counts. |
| `CutLate.cfg` | Deleted the record of checked pieces before the list of files with data was saved. | `Remembers` breaks: an end in between leaves neither. |
| `CutReading.cfg` | The design. | All rules hold. |

| Step | Code |
|---|---|
| `Mark` | `stay_of` in `folder_access.rs`: the card's device number, and which watch on its root is alive. The kernel ends the watch as it takes the drive's file system down, and only after that is the number free again. |
| `LetGo`, `Read` | `let_go` in `engine/health.rs`, which saves the row before `check_again`. |
| `Start` | `readings_at_start` and `unread_while_waiting` in `engine/gate.rs`. A torrent that still waited, and has no record left, is not loaded until it is let go. |
| `Look` | `closed_meanwhile` in `engine/gate.rs`. `again` is a row with `check_first` and no hold; `read_anew_all` lets it go every 10 seconds. |

The model leaves out: the phone's own storage, which has no stay. An end in the moment between the last piece and the verdict costs one more reading.

`NotOurs.tla` is a torrent with a file the person downloads and two they leave out, each of which shares a piece with it. A file of theirs can be at either name, at the add, later, or after Maglev's own copy was removed, and the second one can be ticked while the first is still being checked. It leaves out a file that matches the torrent when it is ticked: that one is taken without a question, as at an add.

| Config | What the design did | Result |
|---|---|---|
| `SkipWrites.cfg` | Wrote the shared piece into the file that was left out. | `TheirsStays` breaks. |
| `SkipDrops.cfg` | Threw the bytes for that file away. | `PieceHeld` breaks: the piece counts as there and can't be read. |
| `SkipDeletes.cfg` | Removed every name of the torrent with its files. | `TheirsStays` breaks. |
| `SkipTakes.cfg` | Took the file as its own when it was ticked. | `TheirsStays` breaks. |
| `SkipForgets.cfg` | Went on counting a file as its own after Remove file had deleted it. | `TheirsStays` breaks: the file the person puts there is written, or goes with the torrent. |
| `SkipReplaces.cfg` | Asked only about the file that was ticked last. | `TheirsStays` breaks for the one before. |
| `NotOurs.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Piece` | `maglev_not_ours.rs` in the vendored librqbit, asked by its file storage at every read and write. |
| `TickEmpty`, `TickThere` | `make_files` and `take_files` in `engine/not_ours.rs`. A file that is there is checked by `recheck_async` and joins the others in `engine/gate.rs` (`add_to_gate`), which is `Judge`. |
| `RemoveFile` | `remove_unshared_files` in `engine/control.rs`, then `leave_gone_files`. |
| `Skip`, `Replace` | `resolve_files` in `engine/add.rs`. |
| `Remove` | `delete_unshared` in `engine/control.rs`. |

`Turns.tla` is three torrents that could move on, two of which always say later. `Twins.tla` is two torrents that use one file in Maglev's own folder.

| Config | What the design did | Result |
|---|---|---|
| `TurnsFirst.cfg` | Always took the first torrent of the list that was ready. | `EachGetsItsTurn` breaks. |
| `TurnsEager.cfg` | Waited equally long after every "later". | `Longer` breaks. |
| `Turns.cfg` | The design. | All rules hold. |
| `TwinsBlind.cfg` | Freed the first copy without asking who uses it. | `SecondKeeps` breaks. |
| `TwinsRecords.cfg` | Asked only for saved copies. | `SecondKeeps` breaks: an unfinished torrent has none. |
| `TwinsOnce.cfg` | Asked only before the long comparison. | `SecondKeeps` breaks: a torrent was added meanwhile. |
| `TwinsGuess.cfg` | Took no answer as nobody. | `SecondKeeps` breaks. |
| `Twins.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Try`, `Rest` in `Turns` | `MoveOnTurns.kt`, used by `moveOnStaged` in `EngineHost.kt`. |
| `Compare`, `Free`, `Keep` in `Twins` | `freeUnused` in `StorageManager.kt`. |

`JoinName.tla` is a video whose picture and sound are joined, or a sound that is copied out, while another file can come to its name. `SubtitleName.tla` is a fetched subtitle beside its finished video.

| Config | What the design did | Result |
|---|---|---|
| `JoinTrusts.cfg` | Took any file at the video's name for the finished join. | `TheirsStays` breaks: the parts are deleted, and Remove deletes the person's file. |
| `JoinReplaces.cfg` | Looked at the name only before the join, and renamed the join over it minutes later. | `TheirsStays` breaks. |
| `JoinUnnoted.cfg` | Kept no note that the finished join is Maglev's. | `StillKnown` breaks: a sound whose part was moved is not found again after a stop. |
| `JoinLate.cfg` | Saved the chosen name only with the finished row. | `StillKnown` breaks: after a stop in between the parts are gone and the row knows no file. |
| `JoinByName.cfg` | Deleted what has the name when the download was removed. | `TheirsStays` breaks: the video had been moved away and another file had its name. |
| `JoinName.cfg` | The design. | All rules hold. |
| `SubtitleReplaces.cfg` | Wrote the subtitle over the one that was there. | `TheirsStays` breaks. |
| `SubtitleByName.cfg` | Deleted what has the name when the download was removed. | `TheirsStays` breaks: the person had changed it by hand. |
| `SubtitleUnnoted.cfg` | Noted the subtitle only after it was written. | `OnlyOne` breaks: after a stop a second one is written beside it. |
| `SubtitleName.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Look`, `Put` | `MuxRunner.run` in `MuxJobs.kt`. The result is `.maglev-joined-<id>` and its note `.maglev-joined-<id>.note`, an empty file. |
| `Pick`, `Refused`, `Rename`, `Finds` | `finish_mux` in `http_dl/driver/stream_run.rs`, with `choose_joined_name`, `place_joined` and `joined_in_place` in `files.rs`. `saved_file` in the row holds the name, the size and a sum of the last bytes. |
| `Save` | `finish_files` in `files.rs` and the next save of the list. |
| `Remove`, for a video | `delete_or_refuse` and `delete_files` in `files.rs`. |
| `Note`, `Write`, `Save` | `placeBeside` in `SubtitleStaging.kt`, which writes with `SubtitleFiles.save`. |
| `Remove`, for a subtitle | `removePlaced` in `SubtitleStaging.kt`. |

The models leave out a sound that gets its words later: its file is written again then, so Remove goes by its name. In a folder that is only open through Android's file picker a subtitle can't be noted before it is written, so a stop in between can leave a second one there.

`MoveFiles.tla` is a Move by the person: one file is renamed, one is copied, one was skipped at the add and is theirs. Another file can turn up at any free name at any moment, and the move can fail at the copy or at the switch. Maglev can end at any step, twice.

| Rule | What it says |
|---|---|
| `TheirsStay` | A file that isn't Maglev's is never written, moved or deleted. |
| `OneWhole` | A whole copy of every moved file always exists. |
| `Ended` | A move that ended well has all its files in the new folder. |
| `Together` | However often it was cut off, the files end up in one folder, unless another file came to have one of the names. |
| `Ends` | Every move ends. |

| Config | What the design did | Result |
|---|---|---|
| `MoveOverwrites.cfg` | Looked at the new folder only once, before the move. | `TheirsStay` breaks: a file that turned up is replaced. |
| `MoveRollsOver.cfg` | Put files back over whatever has the old name. | `TheirsStay` breaks. |
| `MoveDeletesTarget.cfg` | Deleted what is at the new name after a failed copy. | `TheirsStay` breaks: the copy had never made it. |
| `MoveTakesTheirs.cfg` | Moved every file with a name of the torrent. | `TheirsStay` breaks: the skipped file was the person's. |
| `MoveWritesOn.cfg` | Let the torrent write at its old folder after a way back that was taken. | `TheirsStay` breaks: it downloads over the other file. |
| `MoveForgets.cfg` | Kept no note of a running move. | `Together` breaks: after a stop Maglev's own files hold the names in the new folder, and every new move is refused. |
| `MoveTrusts.cfg` | After a stop, took everything at the new names as its own. | `TheirsStay` breaks. |
| `MoveNotesLate.cfg` | Noted the copy only after the old file was deleted. | `Together` breaks: after a stop in between nothing proves whose the copy is. |
| `MoveFiles.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Look` | `move_unshared` in `engine/storage.rs`, which also claims the names. |
| `Rename`, `Create`, `Fill`, `Note`, `Free`, `CopyFails` | `execute_moves` in `relocate.rs`, with the note in `move_note.rs`. |
| `Switch`, `SwitchFails` | `load_at` in `engine/storage.rs`. |
| `Back2`, `FillBack`, `FreeBack`, `Back1` | `rollback` in `relocate.rs`. |
| `PickUp` | `MoveNote::pick_up` in `move_note.rs`, run by `go_on_moving` in `engine/storage.rs`. The torrent is not loaded before. |
| `GoesOn` | The end of `do_move` in `engine/storage.rs`. |

The model leaves out what a folder that is closed after a stop does: the torrent waits for it (`storage_unavailable`), and the move goes on once both folders are open.

A torrent from before there was a record gets one at the start (`recover` in `engine/not_ours.rs`). Its skipped files count as the person's, unless one was changed after the add and holds only what its neighbours' pieces have for it.

| Action | Code |
|---|---|
| `Add`, for a link | `reserve_sorted_dir` in `http_dl/driver/duplicates.rs`, which adds it without a test write while the card is out. |
| `Write`, for a link | `step_unsaved` in `http_dl/driver/dispatch.rs`: `Event::CardOut` and `Event::AccessOff` pause the link for storage. |
| `Release`, for a link | `govern.rs`, which lets nothing go while the card is out. The part file is judged by `whose` in `publication.rs` before it is opened. |
| `Add`, for a torrent | `install_resolved` in `engine/add.rs`, which saves it as a pending add (`wait_for_folder`) and opens no file. |
| `Release`, for a torrent | `set_health` in `engine/health.rs`. A pending add runs the whole add with its look at the folder (`go_on_held` in `engine/add.rs`). A torrent that had its files compares them with those noted when the folder closed (`turned_up`), and asks about the ones that changed. With no such list, after a card that was pulled out, a file counts as Maglev's own only by the size and date Maglev wrote last (`mark_own_files`, `is_own`). The inode says nothing here: neither FAT nor Android's view of a card keeps it. |
| `Judge` starts a reading | `let_go`: `had` keeps which files had data, and `add_to_gate` in `engine/gate.rs` adds to the files to ask about, never replaces them. |
| `LoadFails` | `go_on_held` in `engine/add.rs`. The row says why, and `settle_failed_loads` tries again. |
| `Start`, for a torrent | The hold in `MaglevEngine::new` (`engine.rs`). |

| Action | Code |
|---|---|
| `Grant`, `Revoke` | Android's page. `AllFilesAccess.kt` reads the answer. Android ends the app when the access is taken away. |
| `Add` | `StorageManager.activeTarget` for the download folder, `handlePickResult` in `MaglevEngineModule.kt` for one download. The engine saves the folder with the download, which fixes the mode. |
| `Write` | The engine writing to the folder it was given. |
| `Copy`, `Check` | The copy into the picked folder and its size check (`SafStorageManager.kt`, `EngineHost.kt`). |
| `Start` | `folder_access.rs`, called by `MaglevEngine::new` before a torrent's files are opened. |
| `Start`, for a link | `folder_closed` in `http_dl/driver.rs`, asked before the part file is opened or judged. The link is then paused for storage with `ALL_FILES_ACCESS_OFF`. |
| `Release` | A torrent: `StorageHealthDriver.recheckMounts`, then `set_health` in `engine/health.rs`, which keeps the hold while the folder is closed. A link: the engine's pass in `http_dl/driver/govern.rs`. |
| `Eject`, `Insert` | `StorageHealthDriver.onMedia`. |
| `Read` | `moveOnStaged` in `EngineHost.kt` picks one torrent at a time, `check_saved` in `engine/move_on.rs` reads. |
| `ReadFails` | `count_try` and `read_not_now` in `engine/move_on.rs`. |
| `Record`, `MoveOn`, `Drop`, `Free` | `share_from_saved` in `engine/move_on.rs`. What a stop left is finished by `settle_move_ons`, which looks every 30 seconds. |
| `Done`, `Back`, `Keep` | `settled` and `go_back` in `engine/move_on.rs`. |
| `Start`, for a note | `recover` in `engine/move_on.rs`, before any file is opened. The torrent then waits in `unsettled` until its saved file was read. |
| `Borrow` | `copyTorrentFileOnce` in `SafStorageManager.kt`: the same bytes at the same name need no second copy. |
| `Remove` | `delete_unshared` in `engine/control.rs`, which asks `used_elsewhere` in `engine/shared_files.rs` and `changed_since_moved` in `engine/move_on.rs`. Removing files and moving ask the same way. |
| `Touch`, `Rot` | A file manager or another app, and a storage that goes bad. |

Android ends Maglev when the access goes, so the model has no refusal while a download runs. The code treats one the same way as a start: the download is held (`Event::AccessOff` for a link, `hold_for_access` for a torrent).

The model frees the first copy in two parts, and treats the last look at the saved file and the delete of one part as one step. The code looks at each file right before it deletes that file's first copy, and stops at the first one that changed. A saved copy without a proof that Maglev made it (an earlier version kept none) takes the same steps. It moves on only when no file was last changed more than 3 seconds before the torrent finished (a small torrent is copied as it finishes, and a card rounds the time down), and from then on the torrent only reads it (`read_only_files` in its saved row). So `TheirFile` holds for it whoever made it, and Remove with files leaves it. The model leaves the date out: a file that is too old never reaches `Read`. It leaves out free space, a read that rests and goes on, removing a torrent without its files (its first copy goes only after the saved one was read; a record on disk lets that go on after a start), which file of a torrent changed, cloud folders (always staged) and the time a copy takes. A third way of saving, through file handles for people without the access, would be another value of `mode` chosen in `Add`.

## A finished file that somebody changed (ChangedFile.tla)

The rule. When a torrent finishes, Maglev notes size and date of each of its files: this is the file whose every piece was
right. The note stays with the torrent, also when it is no longer finished. After every check, and before anything is
downloaded, each noted file that is not whole is compared with it:

| Size and date | What it is | What Maglev does |
|---|---|---|
| as noted | the storage lost bytes, nobody touched the file | downloads them again, no question |
| different | the person changed or replaced it | writes nothing, asks as for any file here that is different |
| different, but empty or only zeros | nothing to lose | downloads it again, no question |
| gone | deleted | the question about missing files, as before |

A date may be up to two seconds older than noted, because FAT rounds down. Every other new date only means that the file is
read: when all its pieces are right it was the media scanner, a player or another time zone, and the new date is noted without
a word. A torrent that never finished has no notes, so a stop in the middle of a download never asks. A torrent that starts,
or goes on, is not shared before its files with a new date were read. While it is shared, the look every now and then finds
them.

Rejected: download what isn't whole (ChangedNever, as it was), ask only when no piece is right (ChangedPieces: an edited song
has many right ones), take a new date as it is (ChangedBelieves), ask about every file that isn't whole (ChangedAlways: also
for a fault of the storage).

Not covered: a program that changes a file and puts back both its size and its old date can't be told from a fault of the
storage, and its change is downloaded over.

## A file that was unticked and then deleted by hand (LeftFile.tla)

An unticked file stays Maglev's, so that Remove with files takes it along. Its size and date are noted. When it is gone, or is
another one than noted, its name is the person's from then on. Looked at every now and then, at the start before librqbit opens
anything, and always right before a tick, a Move and a removal. Rejected: trust the name (LeftTrusts, as it was), only the look
every now and then (LeftScans).

## A path that another download needs

A file of zeros has nothing to lose, unless another torrent or link has the same path: it only waits for its turn, and would
write there later. The second torrent is asked about it like about any other file that is different.

`CardNames.tla` is a torrent with names that a card can't hold, two of which become one when they are cleaned. It is added to the phone or to the card and moved between them, and an update can bring another rule for clean names.

| Rule | What it says |
|---|---|
| `Taken` | The torrent can be added to the card. |
| `Found` | Every file is looked for under the name it has on the disk. |
| `Apart` | Two files never share a name. |
| `PhoneKeeps` | On the phone's own storage every file has the torrent's name. |

| Config | What the design did | Result |
|---|---|---|
| `NamesOwn.cfg` | Gave the card the torrent's names. | `Taken` breaks. |
| `NamesEverywhere.cfg` | Cleaned the names on the phone too. | `PhoneKeeps` breaks. |
| `NamesOne.cfg` | Cleaned each name for itself. | `Apart` breaks. |
| `NamesAgain.cfg` | Worked the names out at every start. | `Found` breaks after an update. |
| `NamesLate.cfg` | Saved the names after the files were made. | `Found` breaks: after a stop in between nothing says what the files are called. |
| `NamesReplaces.cfg` | Kept one record of names, whatever the folder. | `Found` breaks: a move that fails leaves the old folder with the names of the new one. |
| `CardNames.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Decide` | `plan` in `disk_names.rs`. |
| `Names` | `relative_filename` of a loaded torrent, set by `maglev_names.rs` in the vendored librqbit. `Layout::on_disk` in `takeover.rs` for one that isn't loaded. |
| `Save`, `Make` | `add_torrent_internal` in the vendored librqbit, which saves the names before it makes a file. |
| `Move`, `Switch`, `Back` | `do_move` and `load_at` in `engine/storage.rs`. |
