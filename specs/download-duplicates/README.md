# Duplicate file decisions

One incoming plain link and one conflicting transfer or regular file. Race represents one
intervening add or a change of identity, bytes or state before the decision commits.
Recheck returns to a new preflight. Keep includes renaming and never consumes the owner.

| Action | Implementation and evidence |
| --- | --- |
| Probe, Choose | Add download and FoundDownload use the same duplicate panel after probing. Quick Share hands matches to Add. Check URL and destination plus name in the Rust driver. |
| Race, Start, SafeStart | Guarded add checks again under the records lock, including names reserved by unresolved adds. The blind design adds after a racing start. |
| Replace, Confirm, Preserved | A second tap confirms replacement. Validate the decision again at commit. The stale design replaces after a state change. |
| Check, Validated, Settles | Refresh with the original request headers. The paused-file comparison also guards stopped plain files. Even matching validators require overlap when bytes are held. VerifiedLink rebinds into a user pause, then the host requests normal resume unless Pause all intervened. This models permission to resume, with admission and network holds covered by the link-download model. A mismatch changes nothing. The trustName design accepts mismatched bytes. Fairness assumes the check eventually answers. |
| Cancel | Back, dismissal and process loss before a choice leave no pending add or decision on disk. Open only views the file or transfer. |

A match by destination name wins over a URL match elsewhere. Only a stopped plain transfer with no saved bytes, no final file and
no occupied working names can be replaced. Empty models these reservations.
Occupied covers a partial with recorded progress and two zero-progress cases
with unexpected work files. WorkSafe maps to conflict_locked at lookup and
current_decision before rebinding. Even a matching server response cannot
authorize a zero-byte record to reuse an occupied work path (trustEmpty).
Keep checks the final, partial and sidecar names on disk and in the records
under the claim lock. FreeSlot models one numbered candidate and a free
successor. The ignoreSidecar design takes the occupied first candidate. A ticket issued
after substitution cannot prove ownership. The trustPartial design violates
OriginalSafe in four steps. Cancel, Keep both and validated Resume remain
available for stopped partials. Open, Keep both and Cancel
remain available for finished transfers and files. OriginalSafe rejects deleting a
completed file even when the new transfer was saved and fails later (deleteFirst).
The otherFinal case covers another transfer claiming a partial or sidecar name. Queue marks, a rule pause, a running writer, a stream
or a pending existing-file decision withhold destructive actions. Provider documents are
looked up by sanitized relative name in the picked tree. They can be opened or copied
under a free name. Replacement is disabled for staged storage. When the probe fails the
error screen can still open a local match. A network hold allows a separate add using
the name from the URL.

A kept copy whose part or saved record was deleted (`gone` in SidecarWrite) has nothing left to
go on from. Resume starts it from 0 under a free name and writes over nothing. A part or record that
is there and belongs to something else is still refused.

A new part gets its full size only after a record at 0 is on disk (`start_from_zero`), as for the whole
restart that cutFirst rejects: with Maglev closed in between, an older record would count the zeros.

FreshSpec in SidecarWrite follows that start step by step, with the count in memory (`rec.held`) and a pause, a rule
or the shutdown writing it into the record at any point.

| Action | Code |
| --- | --- |
| Lower, Collapse | `choose_parts`: the count goes down to the bytes that are there from the start on, then the record |
| Empty | `start_from_zero`: record and count go to 0 in one lock |
| Fill | `set_len` in `prepare_part` and `open_parts_file` |
| Opened | the end of `prepare_part`, or `run_parts` publishing its parts: `Live::opening` ends |
| Note | `stopped_at`, saved by `save_stop` once the part is synced (`specs/sidecar-flush`) |
| Stopped | the next start, which trusts one position of its own version |

Rejected: only the record goes to 0 (FreshPartKeepHeld), only the record is cut back (FreshPartKeepSum), and a pause
that writes before the part was opened (FreshPartBeforeOpened): the server may have a new version by then.

Run `node scripts/check-models.js specs/download-duplicates` and `node scripts/test-download-duplicates.js`.
Rust duplicate tests exercise real records and files. The model abstracts file I/O, native UI, network
proof and numbering. It does not guarantee a successful replacement download or protect against
another app changing a file between its last inspection and the filesystem operation.

Resolve waits for one hidden row to leave or return through Undo, then probes again.
Visible rejects offering choices on that row (hidden). The shared hook observes the
removal list and both starts use the context retry. The oldOwner design accepts a
verified URL even after a different row reserves the name during the comparison.
The Rust dispatch guard must repeat conflict selection inside the commit lock.

Confirm publishes the replacement list atomically under the save and records locks.
Commit retires only an empty reservation after a second lookup. Finish returns the
new row. Interrupt before publication keeps the original. After publication,
restore sees the new record. Durable rejects retiring the original first (early).
Neither path unlinks a file. The Rust tests
`duplicate_substitution_before_lookup_cannot_authorize_deletion` and
`duplicate_empty_ticket_rechecks_both_work_paths` cover substitution before
lookup and occupancy after lookup.
The model bounds interruption to one restart and assumes pending removal resolves
and local storage operations return. It does not cover device power loss.

The Rust tests `duplicate_failed_install_preserves_the_original` and
`duplicate_restart_after_install_restores_the_replacement` exercise publication
failure and the restart boundary. `duplicate_resume_rejects_a_new_destination_owner`
races a URL-only match. `test-download-duplicates.js` checks the hidden-row
predicate and both callers. Device testing still needs to exercise Undo timing.

Preflight covers one automatic lookup, a stopped engine, one file owner and two possible
destinations. Poll maps to useDownloadConflict and the bridge read list. ReadOnly rejects
a restart during polling. Destination requires the predicted folder to account for a
blocked type directory. Commit maps to resolving the writable folder before claim and
freezing it in the record. Reservation rejects a late switch into another owner's path.
Refresh covers the zero-byte case without a validator in refresh_url. Consistent rejects
ignoring a known size disagreement. Settles assumes each lookup and storage check returns.
The model abstracts the filesystem probe and leaves changes after reservation to normal
transfer error handling. Duplicates covers ticket races, replacement and byte overlap.

The stopped-engine case runs through the bridge in scripts/test-engine-restart.js.
In driver/relink_tests.rs the duplicate_preflight tests cover a known size mismatch
without saved bytes, a file blocking the type folder, a stale replacement ticket after
the obstruction disappears, and a sorted claim that survives a wait for Wi-Fi.
Only guarded interactive adds resolve the type folder at add time. Ordinary adds still
defer the choice to the first probe. Looking for conflicts never creates a folder.

Poll returns an opaque plan even on a clear lookup. Commit compares it to the
resolved destination in claim for Check and Keep, including Quick Share. The
late design loses that first plan. The driver drift tests change the folder in
both directions between lookup and add. A staged tree change also invalidates it.

Recover maps to the stopped prompt in DuplicateChoices. Recovery rejects a
read-only retry loop. Only the restart button can request a restart. Success
runs Poll again, never an add. A failed attempt leaves the button available.
The bound is one user response and one restart attempt, assuming the user acts
or dismisses and the restart returns. See scripts/test-download-duplicates.js.

Destination follows one automatic URL or stream Probe, one Tap (restart or dismiss),
one possible switch from A to B, a Decide (add or interactive refresh), and an
optional Restart before Publish. Consent maps to passiveProbe in MaglevNativeBridge
and test-engine-restart. Confirmed maps to claim and current_decision before and
after the network wait. MixedTicket pairs the original ticket for A with a fresh plan for B. Pinned maps to the saved DlRecord key, the Android binding
and copyStagedDownloads, including cleanup. See the duplicate_tree Rust tests
and test-download-duplicates. Settles assumes a response to the prompt and eventual
provider access. A lost grant must retain the staged file until access returns.
The model abstracts the provider write and the durability of successful commits.

The download tree is bound before adding or refreshing. A queued add stores
the same key as a running add. An earlier staged row without a key takes one
only after a verified interactive refresh. DownloadTreeTest checks retry with
a changed or cleared default and refusal when the mapping disappears.

TreeOwner uses Destination's Lookup specification. ResolveName maps to
conflict_locked and download_conflict. A and B share a staging path, and A
has a row for the requested name. B can have a row, a provider document,
both or neither. ReadTree maps to EngineHost.checkDownload and stagedConflict.
SelectedOwner requires B's name owner first, then its document, then its paused
or restored link under a numbered name, then A's link or staging reservation.
LiteralLink misses a signed URL whose query was removed on restart.
The restored case maps to same_link for NeedsLink with lost credentials.
An unrelated path cannot claim the row. The result offers a comparison only.
The separate Check action still verifies saved bytes before resuming.
SharedOwner returns A before checking B. MaskedLink lets A hide B's numbered
row even when B has no provider document for the requested name.
LookupSettles assumes the provider answers. The duplicate_tree tests cover
competing rows, provider lookup, URL fallback and reservation under the lock.
test-download-duplicates checks the provider call and reservation actions.

Storage integration: creating a one-off staged folder depends on the storage
picker. Its Staging/.picked/<key> folders use the private picked:<key> mapping.
When combining the changes, keep the per-row binding ahead of the default in
copy workers, progress, admission and receipt checks. Pass the captured tree
to cleanup. The storage changes own durable publication receipts and service
recovery. The ordinary duplicate flow persists its destination independently.

Reconcile EngineHost.kt and StorageManager.kt with QuickShareActivity.kt and
QuickShareAdd.kt so the card, lookup and add all use the same captured key.
In driver/dispatch.rs, admission and resume need free space for delivery_tree
even on ordinary staging paths. Resolve that key before consulting .picked or
the current default. Reuse it for progress, publication, retries, receipt
validation and cleanup. A lost grant must leave the staged bytes in place.
Integration check: queue on A, switch to B with different free space and a
file of the same name, restart and retry. Check A's capacity and receipt for
the queued row and open B's document for the new request.

### Offline Quick Share

Offline models a direct file link with either the ordinary card or Add without
asking. Fallback maps to QuickShareAdd.add returning the blocked file info and
QuickShareActivity.addWithoutCard calling settle before showing the card.
The skipCard design sends this result to generic review and breaks Available
in one step for a free destination. Both paths use the same local check.
Inspect checks Android network holds before a
server lookup and handles a BLOCKED response if the rule changes during inspection.
QuickShareAdd.checkedFile looks up the shared or URL name locally. QuickShareActivity
offers Add to queue only for a clear plan. A match or unknown destination needs review.
Tap repeats the check and compares plans. The Rust claim rechecks ownership under
the records lock. A paused check uses AddBlocked(User) even when a rule has cleared.
Resume on the unnamed record performs the first probe.

Available rejects requiring a server name (requireServer), Guarded rejects accepting
a changed destination or owner (skipCheck), and Quiet rejects connecting on the tap
(probeAgain). The model assumes the local checks return and the user chooses Queue
when offered. It ends at a user pause or review. The duplicate script exercises a
refused second copy and offline queue through Resume. The Rust queue regression checks
that no task exists after the network hold clears before the tap.

## Part publication and Start over

Publication models a pathname changing after inspection. Fresh writers create
the part exclusively. Resumes compare the opened descriptor's device and inode
with the identity saved before writing. A whole response can restart on a verified
descriptor after the zero checkpoint is durable.

Legacy models a row that lacks a recorded file identity. A checkpoint can
describe a different file with the same length. After validating the URL,
size, validator and layout, the downloader preserves the source in a recovery
directory. It copies the checkpointed ranges to a new file created exclusively.
A zero checkpoint starts with an empty file. Migration may require extra space.

FinalPublication checks that a competing final name survives and that a
substituted part cannot be published in place of the verified file. The
downloader captures the part in a new directory and verifies its identity
again. It publishes with a hard link or an exclusive rename on filesystems
that refuse links. If another writer wins the name, it tries a free name.
The model assumes that the temporary directory is private during publication.

Start over retires a verified part through a new recovery directory. A part is verified by its device
and inode and by the row's own record beside it: storage gives a deleted file's number to the next new
file, so the number alone proves nothing (publicationNumberOnly). With the record gone, the part is
neither deleted nor written over (`whose`) and the download takes a free name.
Every part gets a record before its first byte, also from a server that can't go on from the middle: without one, Start
over and Remove had nothing to know the old part by and left it on the phone (WhoseNoRecord). A resume from such a server
empties its own part. The record says that every byte is in before the finish begins, so Maglev closed at any step of it
goes on with the finish. A substituted part, and one of an older version with nothing to know it by, is left in place, and
the next writer takes another name.
If a substitution occurs during retirement, the displaced entry is restored
without replacement where supported, or retained for recovery if its name is
occupied. A part that a remount gave another number is known by the bytes its record describes.

### Whose file it is

`whose` in `driver/publication.rs` is the only place that answers this, and Whose.tla is its model. One step is one
lock. Between any two of them Maglev can be closed, the card can go or come back with new file numbers, and another app
can put a file at the part's name.

| Answer | When | What the download does |
| --- | --- | --- |
| Own | The file still has the saved number beside a record that fits, or the bytes before the record's positions are the ones the record describes (`Sidecar.tail`) | goes on from the record; a whole file is only finished |
| NotOwn | Any other file, also one of the right length or beside a record at 0 | leaves it alone and takes a free name |
| Nobody | No file | starts one, created exclusively |
| CannotTell | The card is out, or storage doesn't answer | changes nothing in the list or the record and waits; Try again works later |

| Action | Code |
| --- | --- |
| Probe | `before_new_facts`: a link that was checked again gives a new address or ETag only after the record was saved with it |
| Claim | `claim_part`: Resume and every start of a transfer |
| Open, OpenRefused | `open_download_part` looks again; from then on the open file is used and never the name |
| Empty, Write, Record | `start_from_zero`, `restart_whole`, the transfer and `finish` |
| Remove | `delete_files`, `reset_partial` and `delete_partial` |

Rejected: length as proof (WhoseLength empties or deletes a foreign file), a card that is out read as no file
(WhoseBlindCard), no record for a server without ranges (WhoseNoRecord), going on after a record that wasn't saved
(WhoseIgnoreSave), and a second download of a whole file (WhoseAgain). `OwnPart` can only be made by `whose`. A part is
opened for writing, and deleted by Start over or Remove, through it alone. The finish (`publish_part`) and a Continue that
was cut short (`own_leftover`) compare the file's own number at the moment of the move or the delete.

Not covered: another app's file that gets the number of a part deleted while its record was still at 0, stream parts,
which have no saved number, and rows and records of versions before the number or the sum was saved. Those go by the
record, and an older part is copied before anything is written.

Device and inode identity can be reused and cannot detect in-place modification.
Legacy checkpoint migration cannot distinguish a substitution predating migration.
Checkpoint writes retain their existing atomic rename behavior, which cannot
conditionally replace a pathname changed after the final check. Recovery
directories can retain old bytes and consume storage.

LegacyRecovery checks the durable receipt for a staged migration. On restart,
the recorded row, directory and file identities must agree before the engine
can restore a missing part or accept its migrated copy. FinalRecovery covers
a stop during the rename-only handoff. The engine restores the captured part
to an empty name before loading progress. A card that drops out during the handoff (CardOut)
leaves the whole file captured with Maglev still running, so TryAgain settles it the same way
(`find`): in `resume`, when the link is checked again, and before a transfer goes on. A file it recognises goes back to
the part's name, or straight to its final name when another file has that one, and is finished without a second download. The folder is named after the part's saved
identity, which a new part replaces, so no row starts over while the folder is in use:
FinalRecoveryStartOver downloads everything again and breaks NeverTwice.

A card that is put back can give the file another inode, and the saved record can be deleted.
`known` turns false then: nothing shows whose file it is. It is never deleted or written over. It
moves to a visible free name (`set_aside_final_part`), and the download starts again under another one.
Leaving it where it is, FinalRecoveryStuck, makes every Try again fail and breaks TryAgainEnds. Remove
deletes only a file it recognises and shows any other; forgetting the folder, FinalRecoveryHidden,
breaks NothingHidden. All of this assumes that storage answers: with the card out nothing moves,
and Remove can't reach the folder.

TryAgain is `claim_part`, one lock from the first look to the new name. A file can still change before the transfer opens
the part, which looks again (Whose.tla).

For a stream without a recorded identity it rechecks the opened part before a direct exclusive rename. A
substitution between that check and rename remains possible on that path.
