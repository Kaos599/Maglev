# Hourly backup rotation

A scheduled backup replaces the last good copy only after Maglev can read it back. Check the model with `node scripts/check-models.js specs/periodic-backup --jobs 1`.

```mermaid
stateDiagram-v2
  [*] --> Off
  Off --> Waiting: finish setup
  Waiting --> Collecting: claim a due window
  Collecting --> Waiting: failed or incomplete read
  Collecting --> Empty: verify selection and create a distinct document
  Empty --> Pending: save its identity
  Pending --> Writing: write encrypted bytes
  Writing --> Closed: close
  Closed --> Reopened: read back
  Reopened --> Checked: authenticate, compare and parse
  Checked --> Cleanup: commit if still authorized
  Pending --> Cleanup: interrupted before commit
  Cleanup --> Waiting: confirm removal or no debt
  Cleanup --> Cleanup: identity uncertain or removal failed
```

## Rules and rejected designs

| Rule | What would break it |
|---|---|
| `OncePerWindow`, `SingleWriter` | `RepeatWindow` accepts a duplicate wake. `Overlap` starts another run when the hour changes during collection. |
| `VerifiedFirst`, `ConsentAtCommit` | `PublishOnClose` skips verification. `ReenableOldRun` revives a cancelled run after setup changes. |
| `CompleteFirst` | `AcceptPartial` creates a file after a failed collection. |
| `PreserveFallback` | `TrustCommit` deletes the previous copy even when the replacement is now missing or unreadable. |
| `SafeguardSurvives` | `RetireSafeguard` queues the first verified copy for deletion after the next publication. |
| `LastGoodSurvives` | `OverwriteLive` journals the current document as its own replacement. |
| `JournalCoversFiles`, `ReconcileFirst` | `ForgetOnCrash` loses cleanup work. `RotateWithDebt` starts collecting with cleanup outstanding. |
| `OwnedOnly` | `DeleteByName` removes a changed target. `AdoptUnknown` reuses an unrecognized empty file. |
| `TypeOK` | The model allows at most one current identity and one cleanup target. |

## Implementation obligations

- `Toggle`, `Tick`, `Claim` represent completed opt-in, a due window and a durable claim. Serialize claims across workers. Disabling invalidates the active run even if the user immediately enables backups again.
- `Collect` requires a complete, restorable selection. A missing transfer, unreadable store or invalid selection ends the attempt before document creation. On the parsed bytes, each feed rule must resolve against the archived list, search sources must have complete addresses, valid categories, resolvable provider references and supported portable choices, and schedule rules must pass the restore checks. Compare persisted settings by value, ignoring object key order but preserving array order. Scheduled runs exclude browsing history. Recheck the settings revision after collection.
- After `collectBackup` in `utils/backup/io.ts` succeeds, `Create` and `SavePending` require a distinct empty document and a durable identity before `Write`. A crash in between can leave one unknown empty document per attempt. Never identify it by name.
- `Advance` closes and reopens the stream. `Verify` requires authenticated bytes matching `serializeBackup` and a successful `parseBackup`. `Publish` must atomically check consent, record the new identity and success time, and retain the old identity for cleanup.
- `Interrupt` covers process death and failed operations at any step. Before publication the journal points to the candidate. Afterwards it points to the previous copy. `Changed` represents stale ownership evidence. `Remove` requires an unchanged owned target at deletion. `Acknowledge` requires confirmed absence, including after a crash during cleanup. An empty read or lost grant cannot establish absence.
- In `utils/backup/rotation.ts`, both `publishPeriodicBackup` and `recoverPeriodicBackup` must check the replacement before removing a former current copy. `CheckReplacement` requires a fresh verified read of the committed identity. An interruption discards that evidence. A never-published candidate can be discarded without a replacement, even on the first run.

The first verified copy is the safeguard. It can also be current until the next publication. Later publications rotate only the current copy. The model starts after recovery of any older journal. During migration only, an authenticated legacy archive that fails the current completeness checks cancels its queued deletion without touching either document. A local-only interval is ignored for both collection and recovery, and cannot make an otherwise empty archive complete. A verified legacy current seeds both roles, while a missing or unverifiable legacy file stays outside the managed set and must never be deleted during migration. Configuration never clears the safeguard. Compare provider identities even when two tree URIs differ.

Two wake windows and an optional existing copy cover overlap, retries and replacement. Document numbers stand for distinct identities. The model tracks Maglev’s removals in `files` and external loss or read failures as provider observations in `probe`. It assumes the replacement remains intact between successful verification and removal. The model assumes reliable atomic local updates and a provider that can establish identity through deletion. It cannot prove those capabilities, actual Android timing, archive contents, encryption, notifications or eventual cleanup. Uncertain ownership can block rotation indefinitely.

RetainPartial removes only an unpublished, changed identity from the managed set. It leaves the physical document on disk as an orphan and never applies to a fallback. An unreadable provider still blocks the run.

### Android deletion confirmation

All scheduled files are direct children of the chosen tree. For `Acknowledge`, use the tree on the journalled URI, even after a folder change. A deleted child may no longer be queryable. A complete listing without its exact document ID confirms removal even if the previous good file is still present. An inaccessible, loading, erroneous or incomplete listing cannot clear the journal. Keep the same ownership and replacement checks before a deletion. Verify both interruption before publication and restart between deletion and acknowledgement.
