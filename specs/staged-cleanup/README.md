# Staged cleanup

Removal queues cleanup for the old admission. Re-add cancels queued work or waits for reserved work to settle. A worker must reserve the matching admission before touching staging.

A seed-limit poll is only an observation. Cleanup reserves against the live stopped admission. Resume rechecks the reservation at admission and cancels an earlier poll when it wins. Reservations last through the worker's final outcome, including failure and cancellation. A failed or cancelled worker may have touched some files, so the caller must recheck storage before allowing a start.

The model treats another transfer as independently able to progress. It abstracts filesystem verification and process recovery. Production must keep reservation ownership until I/O actually stops and revalidate files after partial failure or restart.

## A publication cut off by process death

PublicationRestart follows one finished file from its temporary document to its final name, with the process dying up to
twice at any step, a sweep of temporary files, lost access and a file of the user's under the same name. Before the
provider is asked for the final name, the receipt is saved with the document that is about to get it
(`PublicationAttempt`, `EngineHost.copyOne`). `TorrentPublications.recover` then decides from the folder alone: finish with
the same document, start the copy again, wait until the folder can be read, or stop where the provider gives files no
identity. It never deletes.

| Config | Design | Result |
| --- | --- | --- |
| `PublicationRestart-safe.cfg` | As built | Never loses the last copy, never claims or deletes the user's file, one copy, always finishes |
| `PublicationRestart-stuck.cfg` | An open receipt stops the torrent for good | Never finishes |
| `PublicationRestart-forget.cfg` | An open receipt is thrown away | A second copy |
| `PublicationRestart-unread.cfg` | Decides while the folder can't be read | A second copy |
| `PublicationRestart-bytes.cfg` | Takes any file with the same bytes | Claims the user's file |
| `PublicationRestart-erase.cfg` | Deletes whatever has the wanted name | Deletes the user's file |

The model takes a provider call as settled once its caller has died. A rename that lands after the next process has
looked leaves a second whole copy; nothing is lost. A write straight to the final name (a provider that can't rename)
that is cut off leaves its partial file in the folder, and the copy gets a free name.

## A delete that fails

OwedDelete covers a removed torrent whose files could not be deleted. The proofs move to their own record before the
torrent's receipts go, and leave it only when the file is known to be gone or changed
(`TorrentPublications.proofStillNeeded`). `EngineHost.retryCopyDeletes` tries again after a start and when a folder is picked.
A new download that relies on the file takes the proof back first. `OwedDelete-drop.cfg` forgets the proof on failure and
`OwedDelete-stale.cfg` leaves it behind for a torrent that uses the file again; both break a rule.

Safe.cfg checks both races and unrelated progress. OldCleanup.cfg and ResumeRace.cfg deliberately remove the fences and should each violate the named invariant.
