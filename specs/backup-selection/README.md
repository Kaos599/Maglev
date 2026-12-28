# Backup selection

`RestoreIdentity` requires matching torrent instances and evidence for historical statistics, retains unknown local values, refuses to broaden a malformed file choice, and keeps query-distinct downloads. Each negative configuration removes one guard. `TorrentInstance` models durable generation, restart, a same-second re-add, and matching public provenance. Native metadata assigns and saves the opaque identity; export requires matching list, detail and recorded identities. Legacy records without evidence remain local and only their aggregate totals can travel. The model assumes durable storage and fresh identity generation; it does not prove either implementation.

Each export collects only the selected categories. History requires a new choice on export and again on restore. Restore adds history and bookmarks without replacing existing entries. Existing backup files remain readable.

History keeps ordinary visited page paths and timestamps, with titles, queries and fragments removed. Paths with encoded, opaque, long or credential-related segments are omitted, so not all pages can travel. This conservative filter cannot identify every possible secret hidden in an otherwise ordinary path. `statsRedacted` marks the separate stats section: it omits private or unmarked records and folded host details, but retains existing totals and other aggregates for compatibility. Totals computed from individual records may lose the omitted private records; aggregate rows cannot safely reconstruct those per-item details. These aggregates can include private activity, and small totals or timestamps may reveal activity. Unmarked records in imported files are omitted. Older local records may already have been normalized to a non-private marker by the stats store, so their original privacy cannot be established here.

Other backed-up URLs retain ordinary query parameters for compatibility. The scrubber removes userinfo, fragments, secret-named query parameters (including semicolon-delimited ones), and query values containing a nested address with detected credentials. It cannot recognize arbitrary secrets in paths, non-secret-named parameters, names or other free text.

The current assistant and proxy stay paired with their local credentials when a backup names a different endpoint. Search sources and feeds merge with existing entries; a conflicting identity keeps the local entry. New search-source identities are checked against SecureStore before use. The file picker creates a unique name and refuses a known existing file; provider behavior and cross-process changes can still race on SAF.

`BackupSelection.tla` checks independent export and restore choices, the two history choices, and preservation of existing entries. `ExportAll.cfg` and `RestoreAll.cfg` demonstrate the rejected choices. The model abstracts sanitization, storage errors, and the individual data rows; code tests cover those.

`BackupActions.tla` models picker cancellation, history consent reset, stale restore actions and repeated taps. The three negative configurations demonstrate a remembered history choice, a stale restore and a second concurrent action. The screen owns the corresponding guards; this model abstracts platform picker behavior and component unmounting.

`HistoryAtomic.tla` models the history insert transaction: a failed restore preserves the existing pages and exposes no partial inserts. `HistoryPartial.cfg` demonstrates the rejected per-row commit behavior.

| Model action | Code |
| --- | --- |
| Export | `collectBackup`, `buildBackup` |
| Restore | `restoreBackup`, `applyBackup` |
| SelectHistory, StartExport, CancelPicker, FinishExport | `app/settings/backup.tsx`: export selection, `doExport`, `forgetHistory` |
| OpenRestore, ChooseRestoreHistory, CancelRestore, StaleRestore | `app/settings/backup.tsx`: `doPick`, `changePreview`, Cancel handler, generation guard |
| Restore, FinishRestore, Repeat | `app/settings/backup.tsx`: `onRestore`, `doRestore`, `working` guard |
| Screen action regression checks | `scripts/test-backup-selection-ui.js` |
| Begin, Write, Fail, Commit | `utils/backup/history.ts`: `insertHistory`; `utils/backup/io.ts`: exclusive SQLite transaction |
| Start, Finish, OldAction | `app/settings/backup.tsx` checks ownership of Start all before and after asynchronous work. |
| Read, Export | `utils/backup/export.ts` requires explicit public metadata on the list and detail reads. `torrentToBackup` keeps an empty file selection empty. |

`RestoredTorrentAction` ties each restore recheck and Start all resume to the
fresh Rust add receipt. Removing the row and re-adding its hash changes the
instance. A missing receipt authorizes neither action. TLC checks separately
that bypassing recheck validation, resume validation, or receipt validation
would let the wrong row through, and that a precheck alone races replacement.
In production the checked JNI calls compare the receipt when reserving native
admission. A successful recheck may change the handle while keeping its row
identity, so the same receipt can still authorize Start all. A native restart
clears receipt authority, even if the durable identity remains readable for
backup snapshots.

`StartAll` models the result screen's rendered revision and its latest
completed revision separately. A retry uses the pending targets from the
latest result and adds its confirmed starts to the running count. A focus
change can delay publishing a result. The negative configurations allow a
second concurrent request, accept an old callback, apply a stale completion,
accept an old revision as a retry, or replace the running count with the latest
attempt's count. `StartAllRetryTrace` finds two credited starts across two
attempts in one restore generation. `app/settings/backup.tsx` owns the
corresponding generation, focus, result and in-flight checks.
