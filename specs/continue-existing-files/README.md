# Continue from files already in the folder

A torrent's folder can already hold some of its files: Maglev's own (from a transfer removed with its files kept) or another app's (another downloader, or an earlier install of Maglev). Maglev's own files are read by librqbit's check. Another app's files can't be opened by path on Android 11 and later, so after you allow the folder in Android's picker, Maglev reads each one through the document provider, hashes the torrent's pieces while it copies the bytes into a temporary file of its own, and swaps the copy in: the original is deleted through the provider, then the copy is renamed. Files that don't match are never written over or deleted without your answer.

Design: [handbook/designs/continue-existing-files.md](../../handbook/designs/continue-existing-files.md). This model covers the torrent case: the dialog, the picker, the check and swap, your answer for files that don't match, another app changing a file meanwhile, and Android closing Maglev at any step. File links and video downloads reuse the same rules for one file and are not modelled separately.

Check it:

```bash
node scripts/check-models.js specs/continue-existing-files
```

## States

```mermaid
stateDiagram-v2
  state "Needs your choice" as Held
  state "Sheet: Continue / New folder / Not now" as Dialog
  state "Android folder picker" as Picker
  state "Checking (copy, hash, swap per file)" as Checking
  state "Sheet: Skip them / Replace / New folder" as Ask
  [*] --> Held: added, another app's files there
  [*] --> Checking: added, only Maglev's files there
  Held --> Dialog: you open it
  Dialog --> Held: Not now
  Dialog --> Picker: Continue, folder not allowed yet
  Dialog --> Checking: Continue, folder already allowed
  Picker --> Dialog: you back out
  Picker --> Checking: you allow the folder
  Checking --> Held: Cancel
  Checking --> Ask: some files don't match
  Checking --> Running: everything matches
  Ask --> Running: Skip them / Replace
  Ask --> NewFolder: New folder
  Dialog --> NewFolder: New folder
```

Per file, the swap is `none → copying → copied → gone → none` in the saved journal; Android closing Maglev deletes a `copying` temp, keeps `copied` for the next start, and renames a `gone` temp first thing (beside the name, under a free one, when another app made a file there again).

## Rules

| Rule | In plain words |
|---|---|
| `NoBytesLost` | No file's bytes are deleted while no complete copy holds them. |
| `NoSilentOverwrite` | A file that doesn't match is never written over without your answer. |
| `NeverWriteForeign` | The engine never tries to write a file it can't open. |
| `OnlyCheckedFiles` | Downloading starts only when every file there is Maglev's or you chose to skip or replace it. |
| `WaitingIsClean` | While the torrent waits for you, no copy is in flight and no original is half swapped. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `ContinueFiles.cfg` | The approved design. | All rules hold (64,828 states). |
| `NoRestat.cfg` | Deletes the other app's file without checking it is still the file that was copied. | `NoBytesLost` breaks in 6 steps: the other app rewrites the file during the copy, and the new bytes are deleted. |
| `NoJournal.cfg` | Keeps no swap record; Maglev starting deletes every leftover temporary file. | `NoBytesLost` breaks in 7 steps: Android closes Maglev after the original is deleted and before the rename, and the start-up sweep deletes the only copy. |
| `SilentOverwrite.cfg` | librqbit as it is today: files that don't match are written over. | `NoSilentOverwrite` breaks in 3 steps. |
| `CopyOverGone.cfg` | A second Continue copies whatever is at a name whose original was already deleted. | `NoBytesLost` breaks in 7 steps: another app makes a file again at the name after the delete, and its copy is written over the only copy of the original. |
| `DropUnmounted.cfg` | Start-up with the card out reads a missing original as deleted and a missing copy as renamed, and drops the entry. | `NoBytesLost` breaks in 8 steps: Android closes Maglev after a delete, the card is out at the next start, and the only copy is no longer listed. |
| `PathAfterGrant.cfg` | After you allow the folder, the engine writes the other app's files by path. | `OnlyCheckedFiles` breaks in 3 steps, and the next write is refused (`NeverWriteForeign`): a tree grant doesn't make the path writable. |

### Two calls for one name (`SwapSteps.tla`)

Shared storage has no single call that takes a name only when it is free. The copy's real name is therefore reserved first with an empty file, and the copy is renamed over that file. `SwapSteps.tla` follows the end of one file's swap with the two calls apart. The record goes `copied → deleting → gone`. Reserving, renaming, deleting and saving are steps of their own on the way to a new name, and so is the look before each of them. Android can close Maglev twice between any two of them, the other app can delete its file, another app can make one at the free name, and you can remove the torrent. The storage can turn read-only or go away twice, and a rename can fail by itself once.

The model doesn't follow the code call by call everywhere. These are one step in it:

- a refused change and what the run does about it: taking the reservation away again after a failed rename (`RenameFails`), and deleting the copy after the provider didn't delete the original (`DeleteRefused`)
- finding a free name and moving the copy there (`Beside`, `FixBeside`, `DropChanged`)
- the look at the size, the date and the ends of a file (`Look`)
- the rename over a reserved name while a record is put straight, with the look that found it empty (`FixReserved`)

A reservation that can't be taken away because the card turned read-only stays as the empty file, which is what `Refused` leaves. Saving the record always works in the model: it is on the phone's own storage. When it fails, the run ends with an error and the record as it was last saved, which is what `Stop` leaves.

An empty file at the real name is then Maglev's own reservation, since the other app's file wasn't empty when it was copied. The copy takes its place, and it is never read as the original. A copy is deleted only while the file at the real name is at least as long as what was copied. With anything else there, the copy goes beside it.

A record with no temporary copy left is finished: the copy was renamed or dropped, and only the save is missing. It goes, and no file is touched for it. Removing the torrent gives the copy the real name when its original has vanished, since a file under the temporary name shows in no file manager. The record of a torrent that is no longer in the list is put straight at the next start.

| Rule | In plain words |
|---|---|
| `BytesKept` | The bytes are at the real name or in a copy at every moment. |
| `TheirsKept` | A file another app made at the name is never replaced. |
| `Settles` | The record always goes in the end, however often Maglev was stopped, and never with the copy still under its temporary name. It assumes that the storage comes back. |

| Design | What it did | Result |
|---|---|---|
| `SwapSteps.cfg` | The design above. | All rules hold (8,454 states). |
| `SwapTrustsName.cfg` | Any file at the real name counts as the original at the next start. | `BytesKept` breaks: stopped after the name was reserved, the next start reads the empty file as the original and the run deletes the only copy. |
| `SwapEntryStuck.cfg` | A record whose copy was already renamed is answered by putting the copy beside the file, which fails. | `Settles` breaks: stopped after the rename and before the save, the record stays for good and every Continue calls the finished file different. |
| `SwapHidesCopy.cfg` | Removing the torrent leaves a `copied` record alone when the original has vanished. | `Settles` breaks: the only copy stays under its temporary name. |
| `SwapCardUnseen.cfg` | The folder is looked at only before the copy is looked for. | `Settles` breaks: the card goes between the two looks, the copy reads as renamed, and its record goes with the copy still under its temporary name. |
| `SwapForgetsCopy.cfg` | The record goes when the provider didn't delete the original, whether or not the copy could be deleted. | `Settles` breaks: on a card that turned read-only the copy stays, and nothing lists it. |

| Action | Code |
|---|---|
| `SaveDeleting`, `Look`, `Delete`, `SaveGone`, `Save` | `engine/takeover.rs` `take_over_inner`: the journal saves around `unchanged` and `Io.delete`, and the one after the rename |
| `Reserve`, `Rename` | `native/maglev-core/src/moves.rs` `reserve_and_rename` |
| `Start`, `FixLook` | `takeover.rs` `recover` and `forget_removed` at the engine's start; `recover_journal` is also the first thing a run and `forget` do |
| `FixNoCopy` | `recover_journal`: `missing(&temp)`, with the folder looked at once more. With the original gone too, a line in the log says so. |
| `FixReserved`, `FixBack` | `recover_journal`: `stopped_on_reserved_name`, `may_be_original` |
| `DropChanged`, `FixDrop` | `takeover.rs` `drop_copy`, then `put_aside`, from `take_over_inner` and from `forget` |
| `Beside`, `FixBeside` | `takeover.rs` `put_aside` |
| `RenameFails`, `Refused` | `reserve_and_rename` and `put_aside` returning an error: the entry stays (`take_over_inner`, `recover_journal`), and `forget` makes it `gone` |
| `DeleteRefused`, `DeleteUnseen` | `take_over_inner` after `Io.delete`: `still_there`, then `drop_copies` |
| `Unseen` | `recover_journal`: the parent folder isn't there. In a run, the provider can't open the file. |
| `Again` | The next Continue, or `recover` and `forget_removed` at the next start |
| `Remove` | `engine/control.rs` `delete`, `takeover.rs` `forget` |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Init` | `engine/add.rs` `add_resolved`: the `stat` pass (`existing_in`) and `foreign_file_in`; `hold_for_choice` for another app's files; for Maglev's own files, the torrent is added paused with a `gate` and the planner leaves it alone. |
| `YouOpenDialog`, `YouCancel`, `YouContinue`, `YouNewFolder` | `components/detail/ExistingFilesSheet.tsx`; Continue is `continueTakeOver` in `app/torrent/[id].tsx`, then `EngineHost.takeOverFiles`. |
| `YouStopCheck` | Cancel: `cancel_take_over` sets the run's flag; `take_over` drops every copy not yet swapped and leaves the torrent held. |
| `PickerGrants`, `PickerBack` | `pickFolder` in `MaglevEngineModule.kt` with `EXTRA_INITIAL_URI`, then the grant check. |
| `StartCopy`, `FinishCopy` | `engine/takeover.rs` `take_over` calls `takeover.rs` `copy_and_hash` with read descriptors from `storage/Takeover.kt` (`Io.open`); the journal (`takeover.rs` `Journal`) is written with `write_atomic` before each step. |
| `SwapOut`, `SwapIn` | `takeover.rs` `unchanged` (size, date, first and last MiB through a fresh descriptor), then `Takeover.kt` `Io.delete`; `takeover.rs` `rename_no_replace`. |
| `SwapAside` | `rename_no_replace` fails with a file at the name: `takeover.rs` `put_aside` renames the copy to the first free name (`A (1).mkv`), `kept_aside` names it on the "files are different" sheet. Start-up does the same for a `gone` entry (`recover_journal`, also run at the start of every take-over). |
| `CheckOwn` | librqbit's initial check, torrent added paused and held from the planner (`engine/tick.rs` leaves a gated torrent out of the plan). |
| `CheckDone` | `engine/gate.rs` `run_gates` / `judge_gate`: once the check has ended, a file with no verified piece and some byte that isn't zero is a mismatch and sets `files_mismatch`; otherwise the gate opens and the planner starts the torrent. |
| `YouReplace`, `YouSkipThem`, `DeleteReplaced` | `resolve_files` `replace_mismatch` / `skip_mismatch` (`engine/add.rs`); `resolve_held` for another app's files. |
| `Write` | librqbit writing pieces. |
| `OtherAppChanges`, `OtherAppMakesFile` | Another app. No Maglev code runs. A `gone` entry is never copied again (`take_over_inner` skips it), and a copy is opened with `create_new`, so nothing is written over a copy at the temporary name. |
| `StorageGoes`, `StorageBack` | A card taken out or put back. `recover_journal` keeps an entry as it is while its folder can't be seen. |
| `AndroidClosesMaglev`, `MaglevStarts` | Process death; `MaglevEngine::new` runs `takeover::recover` on `<sessionDir>/takeover/*.json` before the session starts, and Kotlin starts the take-over again (`EngineHost.resumeTakeOvers`, from `take_overs_waiting`: a run in progress, or a held torrent with a saved record left). |

## What the model leaves out

- The journal has one more step than the model: `deleting`, written before the last look at the original, so the look (`unchanged`) and the delete through the provider follow each other with no save between. On start, `deleting` with the original still there goes back to `copied` (the delete may not have happened, so the original is looked at again first); with the original gone it is `gone`. The model's `SwapOut` is the look, the delete and the `gone` record as one step.
- The gap that is left: between the look and the provider's delete (one provider call), the other app can still write the file, and those new bytes would be deleted. The document provider has no "delete only if unchanged", so the code can only keep that window as short as it is; the model treats look and delete as one step and doesn't show it.
- An empty file at the real name is always taken for Maglev's own reservation. Another app that has just created a file there and not written to it yet looks the same, and the copy is renamed over it. That app keeps writing to a file with no name, so what it writes is lost; only a file that still has no bytes can be hit. `SwapSteps.tla` lets the other app make only a file with bytes in it.
- A file the other app changed between its copy and its delete is copied again up to twice, then left as it is and asked about; the model reads it again without a limit.
- The provider failing to open a file (the grant taken back, the provider busy) is not modelled: it stops the run as "No access" and drops every copy whose original is still there, the same end as `YouStopCheck`. It is never read as the file having changed, so a matching file is never left out as different.

- A folder picked in Settings in staging mode: before a torrent that has its file list starts, `EngineHost.readTreeFilesIn` reads the folder's same-named files into staging through the provider (`SafStorageManager.readIntoStaging`: never over a staged file, never a longer file, temp name then rename) and rechecks, so the same check runs on them. The torrent is added with `keep_missing_files`, so librqbit makes no empty staging file for a file that isn't there yet; a staged file that is there was Maglev's before this add and is never replaced. Nothing in the folder is written, cut or deleted, which is why the model has no step for it. The copy-out later skips a file already in the folder only when SHA-256 of both match (`sameBytes`); a different file of the same size keeps its name and the copy gets a free name.
- Pieces across files and files with nothing checkable: folded into each file's `Data` value ("can't check yet" is treated as "mismatch"). A file is taken over only when most of its checked pieces match (`CopyResult::is_match`); pieces of only zeros are not counted, since an unfilled file matches any torrent's zero pieces. Fewer matching pieces is "mismatch" here.
- A file of zeros with no verified piece is `blank`, not a mismatch: a torrent that made the file and never wrote to it leaves exactly that, and writing over it loses nothing. Without this a torrent stopped half way would ask about every file it had made but not filled.
- The saved `files_mismatch` question is kept across Android closing Maglev instead of checking again, and its answers don't look at the files once more. The model's check-again and look-again steps are needed for another app's files, whose bytes can change under Maglev; Maglev's own files only change if you change them yourself.
- Free space: a copy that doesn't fit is the "can't use them" dialog, which changes nothing on disk.
- Removing the torrent: `delete` cancels a run in progress, which cleans up when it ends, or runs `takeover::forget` (a copy whose original is gone is put in place first, the other copies are deleted, the record goes). Adding the same torrent again puts any record left straight before anything is copied.
- More than one torrent on the same paths. Two take-overs of one file (two torrents, or a torrent and a file link) are kept apart by `takeover::claim` on each file's real path, and each run's temporary copy carries its torrent's id (`run_tag`). An add claims its included files with the same `takeover::claim` (keys from `takeover::claim_key`) from its first look at them until librqbit has opened them, so an add and a take-over of one file never overlap in either order: whichever comes second is refused ("Another transfer is using these files.") before any of its files is opened, held or written, and a pending add (a magnet's metadata, a debrid hand-over) waits and tries again instead (`run_pending`). Two torrents with different hashes sharing a file outside a take-over are left as before: each one's own check gate asks before writing over a file that matches nothing.
- File links: one file, the same order (copy, compare, record, rename to the part's name, look again, delete). The record is saved before the rename, so Android closing Maglev between them leaves a record and this download's temporary copy, which the next Continue copies again and Start over removes; a part without a record would be refused by every later Continue. Two Continues of one file at once are kept apart by `takeover::claim` on the download and the path, each run has its own temporary name, a part already at the name is removed only when it is provably Maglev's leftover copy, and the copy is never removed once the original is gone.
