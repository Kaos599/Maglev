# Copy to a picked folder

CancelledDocument models a link copy finishing after its row is removed. Keep
leaves the document. Delete retains an unresolved record after failure or
restart. Either can lose ownership proof; a provider may then reassign the URI
to a foreign file. The unsafe configuration retries by URI and violates
NoForeignDelete. The model assumes the current attempt's ownership proof is
valid until failure or restart and does not model a URI-changing rename.

Run `node scripts/check-models.js specs/storage-copy --jobs 1`. Two jobs have distinct destinations and independently revocable grants.

```mermaid
stateDiagram-v2
  pick --> ready: grant saved
  ready --> staged: admitted and downloaded
  staged --> retry: access lost
  retry --> staged: access restored
  staged --> done: copy verified
  staged --> large: file too large
  large --> phone: user moves file
  pick --> cancel
  ready --> cancel
```

| Action or rule | Code and evidence |
|---|---|
| Pick, cancel, Bound | `pickFolderForThisDownload`, `bindPicked` and `resolveTree` keep an explicit folder independent of Settings. See test-032-ui.js and SafCopyTempTest. |
| Start | `addDownload` and `addLocalTorrent` check access. AdmissionTest and test-admission.js cover the separate space and format decisions. |
| Begin, Restart, Once | `copyStagedDownloads` and `copyStagedTorrents` claim an in-memory key. Restart loses the claim. `copyNewFileIntoTree` checks the recorded document before writing again. See test-download-native.js and test-play-storage.js. |
| Publish, Preserve | `writeVerified` checks the result before cleanup. `moveToPhoneStorage` reserves a free name on explicit request. See SafCopyTempTest and test-url-download.js. |
| Recover, Retry, Progress | `pickedWritable`, `noteCopyFailure` and `gaveUp` distinguish a retry from the format limit. See test-download-native.js and test-url-download.js. |

## Separate failure cases

| Model and action | Production rule and regression |
| --- | --- |
| Accounting.Init, Fits | One 8 GiB copy bound to A, a 4 GiB selection and 10 GiB available on each card. Direct and staged selections on A must fail and both on B must fit. EngineHost.withFileMissing supplies each bound destination. snapshotMapping preserves it. Admission.cardOwedFromList and cardOwedOf count writes on the measured drive. AdmissionTest and test-admission.js share the vectors. |
| Accounting.Pick, Retry, Scoped, Finishing, Resumes | CopyFailures.picked releases a cut-off copy after a successful matching one-off pick. A normal timed retry needs no pick. Running copies hide the previous error until the worker settles. SafCopyTempTest covers retry eligibility and history. test-download-native.js checks picker and snapshot wiring. test-url-download.js checks the visible and spoken percentage. |
| Recovery.Record, Reserve, Write, Publish | StorageManager.reservePhoneFile has recordPhoneMove commit the path and size before it creates the empty file that holds the name, so before moveRecorded may rename. The fallback writes a separate temporary file and checks its size before publishing. An empty reservation never replaces the staged source. |
| Recovery.Settle, NoneLeft, NoStray | A process that dies in the middle leaves the scratch file and the reserved name. recordPhoneMove saves both, and settleCutOffMove deletes them at the next start, before a new try and when the download is removed. While they can't be deleted, moveToPhoneStorage starts no new try, since its names would replace theirs. SafCopyTempTest covers a cut-off and a finished move. |
| Recovery.Interrupt, Clean, Located, Whole, Recovered | A failed reservation commit or interrupted write leaves the source available. After publication movedTo resolves the recorded file even if cleanup failed. EngineHost serializes move and removal by id. SafCopyTempTest checks failed persistence, an empty reservation, publication before cleanup and refused deletion. |

Rejected designs have separate configurations. AllCards charges B for A. Direct omits A’s debt. WrongTree unblocks A after picking B. Wildcard unblocks a one-off pick after a Settings change. A default hold follows Settings only, even if both trees share a URI. NeverRetry leaves a matching pick blocked. Stale keeps showing failure during a retry. LateRecord loses the source before recording the destination. Partial exposes the reservation before publication. LeftScratch forgets the scratch file of a killed try. ReservesFirst creates the empty file before its name is saved, so a kill in between leaves a file nothing clears.

## Bounds

StorageCopy checks two independent grants, single worker claims and cancellation before transfer. It abstracts the SAF provider publish step as atomic. Recovery separately splits the phone move of one file into durable reservation, optional partial write, publication and cleanup. It allows interruption before and after publication, assuming successful durable commits survive process death and same-directory rename is atomic. It requires fair eventual recording and publication. Accounting assumes a matching grant eventually returns and the retry worker runs. It abstracts elapsed time and the reserve, which are tested in code.

These bounds do not prove actual Android grant behavior, cancellation inside a provider, orphan cleanup after a crash, byte integrity, physical card formats or throughput. The ambiguous sdfat driver is covered by the Kotlin and Rust mount-table tests, outside the model.

### Delivery before clearing

Delivery checks a default folder pick with and without durable access, and one
8 GiB transfer. Pick represents handlePickResult and Storage Settings. Durable
keeps the previous default when staging lacks a persisted grant (test-032-ui).
Write advances to 6 GiB on the card. Fits checks a new 4 GiB selection against
10 GiB currently free (shared admission vectors). Fail discards the partial
credit and Retry starts at zero. Clear represents finishedTransfers. Kept and
Truthful protect the retry record and the card and spoken status until Publish
(test-transfer-filters and test-url-download). FullDebt, ClearEarly, Temporary
and DoneEarly each break their matching invariant. Settles assumes the user
retries and a provider eventually accepts the write. The model abstracts the
reserve, the timing of Android callbacks and physical grant persistence.

Delivery.Lose removes the default after admission. EngineHost.withFileMissing
must expose a staged, unpublished link or torrent as failed until Restore
and Retry make copying possible again. Completed receipts and phone moves
are already published. LostDestination breaks Truthful after Pick and Lose.
Measure pairs the free-space result with progress available before requesting
it. Link and torrent admission may credit at most that much progress, and
failure cancels the credit. StaleSpace breaks Fits after Pick and Write.
Measure allows 4 GiB left after copying or 10 GiB if other space was freed.
Settles assumes eventual restoration, fair retry and successful publication.

SafCopyTempTest.clearingDefaultCannotPublishAnUncopiedFile checks receipt
identity. resetNoticeDoesNotReleaseAnExistingHold checks that a loss notice
does not change an earlier retry decision. EngineHost.reportLostDestination
suppresses the normal Saved notification. test-download-native checks both
completion paths and test-transfer-filters checks Clear finished through
the snapshot conversion. test-admission checks older readings on both drives,
publication, failure and a different card. useFreeSpace captures the rows
before the asynchronous request. EngineHost.admitNew and the assistant
read the transfer list first. The bounded model considers a single copy,
not independent simultaneous admissions or space used by unrelated apps.

### Publication after transfer

Publication models one staged transfer that can also be the last child in a group.

| Action or rule | Code and evidence |
|---|---|
| Finish, Notice, Verified | Both completion detectors in EngineHost wait for a receipt or a phone move. NoticeEarly incorrectly counts network completion as delivery. |
| Claim, Fail, Retry, Protected | EngineHost reserves copy jobs before driveService and holds off auto exit until release. CopyIdle allows writing without the service. |
| Publish, Access, Restart, Switch, Stable | StorageManager.markCopied commits the receipt before cleanup. publishedTree reads it by transfer and output folder even after a grant change or restart. RebindPublished selects the new default for completed work. |
| Lookup, LateClaim | A poll can read the destination while another worker is finishing. After acquiring the slot, both workers check for an intervening receipt. LateClaim.cfg skips this check. |
| GroupClear, Retained | The transfer filters retain groups with pending or failed children. GroupClearEarly clears them at network completion. |

Delivered assumes access eventually stays available, fair dispatch and eventual successful writing. The model treats the destination as the tree captured for the worker and a successful commit as durable. It abstracts Android service startup, provider behavior, physical media and user stops. SafCopyTempTest checks receipt lookup after reload, test-download-native checks wiring and test-transfer-filters exercises grouped rows.

ReceiptRemoval starts with one completed SAF document and a link worker ready to publish.
Commit and Cancel map to the final check in EngineHost.copyOneDownload. Remove maps to
the receipt lock in EngineHost.removeDownload, which captures the exact URI, signals the
worker and clears the receipt after successful native removal. DeleteCaptured models
provider deletion outside that lock. The two split-design configs show how an early
worker check can restore a receipt and an early URI read can leave the document behind.
CorrectFile assumes a successful provider delete. The model abstracts file copying,
removal failures and process death.

ResumeCopy bounds a transfer to two successive selections, one writer, one pending Saved
edge and an 8 GiB staged link. Kill can interrupt any step. Progress assumes that polling
resumes, a copy eventually runs through commit, the provider accepts writes and notification
dispatch runs. It excludes explicit stops and does not promise exactly-once Android delivery.

- Expand and Commit map to EngineHost.setFilePriorities and copyOne. The receipt for the
  old selection still pins the tree. Only the current selection can become fully covered.
  ReuseSelection and LateSelection violate Honest. SafCopyTempTest checks equal-size swaps.
- Kill and Notify map to headlessStartLocked and detectCompletions. IdleRestart loses Live
  and LostNotice violates Reported. The initial pending edge represents observed downloading.
- Place requires a published URI for SubtitleStaging and LyricsStaging. PrivateSidecar breaks
  Beside. The sidecar represents a separate link with one publication, independent of expansion.
- VerifyDebt breaks Reserved. The shared admission vectors check direct and staged targets.
  test-download-native checks the restart, publication, notice and sidecar wiring.

### Picks, retries and Saved after restart

Destination models one picked transfer with ample default space, one full card
that later gains space, one optional transient copy failure and repeated restarts.
Measure and Resume map to StorageHealthDriver, target_bytes and resume_at and the link and
torrent launch checks. BorrowDefault and SkipRestart violate OwnSpace. A missing
measurement cannot authorize a picked card resume. Fail and Retry map to
CopyFailures and driveService. StopRetry violates Covered. Publish, Restart and
Acknowledge map to the link delivery marker before copy, deliveryWork on startup,
and deliverBatchDone after posting or intentional foreground suppression.
LostLink violates Owed. Delivered assumes space returns, the service is allowed
to poll, enabled work gets scheduled and the next copy succeeds. A picker hold
requires user action outside this model. Notification delivery is at least once
at the poster boundary, with possible replay before acknowledgement.
Fill invalidates an older reading before explicit Resume or Retry. StalePick
retains it and violates OwnSpace. The guard polls for automatic recovery.
Space can change again between the stat and the actual write.

### StagedResume

Resume checks a 50 GiB selection with 0 or 49 GiB held, a 1 GiB reserve,
four phone and five card readings. Volumes maps to the shared Rust room
check for link, governance and torrent resume. StorageHealth.hasRoom
screens the two figures before Rust makes the final decision under the
admission lock. RemainingOnly ignores the staged part of the copy. Revoke and Grant map to CopyFailures and the picker. RevokedRetry
keeps the service alive without permission. Publish and Submit separate
EngineHost receipt persistence from NoticePoster delivery. QueuedAck loses
the durable edge before Settle. One process loss can replay the queue.
Settles allows waiting indefinitely for a grant and assumes fair publication
and eventual poster execution. Transport failures, additional writers and
Android notification display are outside this bound. See driver tests,
SafCopyTempTest, BatchPostTest and test-download-native.js for the implementation checks.

StagedResume also checks a sibling binding owing 2 GiB on the same card
(ByFolder), and staging beside the copy (DoubleSpace). Downloads.writer_debt
and resume_at consume drive identities from StorageManager. Grant models
restoring one-off A through either picker, ignoring B and clear (MissSettings).
QueueB and PostFirst split the two deliveries sharing one Android ID in
NoticePoster (MergedAck). Kill preserves outstanding receipts, including B
after A settles. The bound is two batches with one restart.

The pendingCard and pendingShared layouts give a finished sibling a 2 GiB
copy still to publish. Resume includes that copy once on its destination
even without a download slot. DropDebt violates Volumes by ignoring it.
StorageManager.copyReceipts supplies the verified selections to
Downloads.pending_copy_drive. EngineHost refreshes the snapshot before
expanding a selection. writer_rows and torrent_writer_rows pass the full
unpublished size to writer_debt, including a reopened torrent on its
original drive. The Rust staged_resume tests check release after publication
and unrelated drives. The model holds the sibling fixed during admission.

CancelB cancels the second batch before the poster drains either request.
BatchPosts.cancelLatest marks only B and NoticePoster keeps A available
for delivery. CancelBoth violates Durable by settling both receipts.
BatchPostTest checks cancellation and quiet edits on the same Android ID.

BoundCopy models an expansion after switching defaults. One card has three units and the
other has eight, with both orderings checked. Only A can receive the five-unit selection. Expand maps to the reopened
receipt, writer reservation and resume check. Finish releases the reservation
only for a permanent size refusal on that tree. The default and retain variants
exercise switched settings and stale debt. NoticeEdits models the poster queue
before Android dispatch. EngineHost holds batchDoneLock across the handoff from
observe or flush to BatchPosts.track. Remove maps to BatchPosts.forget and edits
every pending batch. Dispatch checks the surviving content in NoticePoster.tick.
Even an empty batch settles its receipt without a post. The latest and visible variants
lose an older cancellation and a partial correction respectively.

BoundLink follows a confirmed link on A through a switch to B or direct
storage. Manual resume and the startup hold's lift use A's reading and
include active and finished copy debt on A until publication. The default,
skip and debt variants exercise borrowing Settings, skipping the restart
check, and dropping the sibling's debt. The model fixes the sibling's state
during admission.

### LinkStorage

A refreshed confirmed link retains its partial and checks A before taking a
download slot. A restart checks A with zero retained bytes before it starts
its probe. A full default B leaves A eligible while the phone has room. A
legacy writer under staging still owes the remaining write and full internal
copy to a direct transfer on the phone. The skip, global and drop variants
exercise the three failures.

### StorageEdges

ChangeDefault and Restart follow a permanently refused one-off file on A
through a switch to B and a cold start. Refusal requires zero copy debt on
A. Propose writes ahead of a different torrent's live expansion. Apply maps
to both set_file_priorities and set_included_files before update_only_files.
The default, legacy and pending branches cover fresh default capacity, the
index-only bridge and the original destination respectively. Capacity requires enough
room on A before peer writes and restoration of the verified receipt on
refusal. Free models one retry after space returns. BoundCopy covers the two
drive budgets. Collect snapshots a link and torrent sharing an ID. Remove
invalidates that typed key until the next poll. Register covers both
completion detectors and Fresh permits reuse on a subsequent poll.
Current preserves every surviving key. BeginDrop and EndDrop serialize
file removal with the poll. PollDuringDrop exposes the race if a fresh poll
can see old data after notice invalidation. DropLarge models removing the
largest file, which retires the old refusal so the smaller set can be checked.
Stopped and Recover model the bridge's single restart after NOT_INITIALIZED.
FailedStat and Admit hold the unavailable default while allowing an unrelated
destination with space. The internal, retain and global variants lose the
restart, reuse stale space or hold both volumes. Recheck and Resume cover a default card filled since the previous sample.
The cached variant would resume or retry against the old figure. Select
and Commit cover priority and index edits. Failed edits and edits keeping
the same largest file preserve the refusal. The skip variant leaves a
smaller selection blocked. The default, legacy, sticky and race variants
challenge admission, refusal lifetime and polling. Under weak fairness and one assumed
space recovery these bounded traces settle. The live, clear and late designs
bypass admission, erase the persistent refusal and register stale rows.

The production checks are live_expansion_checks_original_card_before_reconnecting
in engine/tests.rs, refusalSurvivesUnrelatedSettingsChangesAndRestart in
SafCopyTempTest and removalAfterCollectionBlocksBothKindsUntilTheNextPoll in
BatchPostTest. The native download contract checks the order of admission,
receipt restoration and both registration paths. A timeout after a native
mutation is ambiguous, so only a definite refusal restores a verified receipt.

LinkAddBinding checks that a staged link publishes to the tree selected at
add time even when Settings changes or is cleared. EngineHost captures the
active tree or the one-off binding and StorageManager persists it before
native admission. A direct download writes to its selected filesystem path.
The interactive-only variant skips binding a noninteractive add. The unpin
variant clears an existing binding on a Settings change. Both can publish
to the wrong destination or lose the destination.

### Removing several transfers in one folder

The UI can submit many removals together. `BulkRemoval` models a waiting request and one
overlapping owner. `CopyOwners` grants the reservation only after cleanup and any old copy
worker finish. Cancelling cleanup does not cancel the worker. A timed-out waiter cannot
unlock a folder. A different folder can make progress while a provider is slow.

`RemovalIdentity` covers another removal retiring the selected row while a request waits.
`retire` invalidates pending requests for that key under the same lock as admission.
Only a conflict before the native delete can arm a wait. After a release the host checks
the current paths and row again. A native failure never arms a wait. See
`CopyOwnersTest` and `RemovalQueueTest` for both completion orders, replacement and timeout.
