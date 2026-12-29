# Restored video queue ownership

A backup can list two pages that resolve to the same file. A restored queue leaves an existing download alone, including one waiting for a link or one that failed. Start all releases paused downloads owned by that queue. It gives start credit only when the release actually starts one.

```bash
node scripts/check-models.js specs/backup-queue-owner
```

| Rule | What it checks |
|---|---|
| `TypeOK` | Restore queues, downloads and receipts have valid values. |
| `OrdinaryRowUntouched` | Duplicate resolution and release preserve the existing download. |
| `OnlyOwnChildren` | A pending or credited child belongs to the queue that released it. |
| `OnlyTransitionsCount` | A child already finished, failed or removed can settle its receipt without receiving start credit. |

`BackupQueueOwnerTakeDuplicate` permits a duplicate to become a pending owned
release target and violates `OnlyOwnChildren`. `PlaylistQueue.kt` checks
ownership when it recovers and resumes children.

`QueueSettlement` follows one restored child from its first release through
a saved refusal, an explicit retry, a failed settlement write and a restart.
Before each attempt the durable record says that the outcome is unknown.
Only the settlement can authorize another attempt. If the process exits
before that write, Start all retires the uncertain request without touching
the child. A child still paused can be resumed directly in Transfers.

`PauseWins` prevents a second release after a successful start and a newer
pause. `KnownRefusalCanRetry` keeps a confirmed refusal retryable.
`UnknownCannotRelease` rejects an unconfirmed disk intent. The replay
configuration uses that intent as permission and violates `PauseWins`.
A timeout, exception or missing reply can follow a successful start.
QueueSettlementLost incorrectly grants a retry on such a reply and violates
`PauseWins`. Only a known refusal or untouched child permits retry. This model assumes
the last successful queue write survives. It excludes file corruption and
independent engine transitions after a confirmed refusal.

Recovery.tla covers a failed backup refresh followed by a broken primary.
Recovered queue bytes can predate a manual pause. Start all cannot rely
on them, even if another save has made the primary readable again.
RecoveryReplay forgets recovery on save and violates Safe after restart.

The recovery refusal applies to held or released restores, including
older queues with restore-numbered entries. Ordinary lists and batches
retain their existing behavior.

RestoreQueueStop separates the saved-queue preflight from native admission.
List Stop and the preflight-to-admission interval share a gate, so Stop
records its boundary after the admitted child and before any later child.
The unguarded model allows Stop between preflight and admission.

RestoreGlobalStop covers a request pending on the video worker. A legacy
released queue with restore-numbered children cannot use ordinary Resume.
Stop Maglev and restored child admission share the Not started lock at
the pause snapshot. The original Pause all counter also cancels a request
delayed until after reopening. The negative configurations admit a legacy
child, trust an earlier preflight, or forget the pause during restart.

RestoreGesture checks that the Pause all count belongs to a whole Backup Start all tap across torrent, direct link and queue targets. A separate retry samples the new count. The per-call mutation permits an admission from the older tap.

RestoreQueueRelease checks the Pause all count after recovery and before releasing a held queue. A pause between children leaves untouched children retryable without an individual resume warning. The negative control trusts the preflight and warns on a retryable pause.

StorageHoldReceipt follows an accepted storage hold that clears when capacity returns. The held row is retired from group retry so an intervening manual pause survives an explicit retry of other targets.

ManualSave checks individual actions on restored downloads. When the download list cannot be saved, the group can no longer start that download in memory. The action reports a storage error and the next manual attempt retries the write. Success requires the saved list to reject the old group receipt as well.
