# Backup completion

Each run covers one operation and at most one retry.

| Action | Implementation and check |
| --- | --- |
| Check | Collection in export.ts and io.ts distinguishes failed reads from privacy exclusions. A usable selection must remain. Bookmark restore checks both union sizes before calling the store. |
| Fail, Commit | File creation and Last backup follow collection. Browser, Assistant and schedule restores require synchronous persistence before publishing a change. |
| Publish | Store setters notify listeners. The schedule and feed worker receive only committed data. |
| Answer | A failed native acknowledgement leaves the category incomplete. A retry can send the committed data again. |
| Retry | The file's missing-link marker still matters if a previous attempt saved only the scrubbed address. A complete local address stays intact. |

The rejected configurations admit an empty or incomplete file, either overflowing list, early publication, early scheduling, unchecked native failure or a missing warning after retry. The model abstracts individual rows, SQLite, asynchronous callbacks and the native scheduler. JavaScript tests use the stores and inject read, commit and acknowledgement failures.

`VerifiedBackup` models the provider write and verification separately, the ignored bookmark write before rollback, validation before settings, transfer, watch and Search restore or export, and a stale history toggle while the picker runs or after it cancels. Its negative configurations admit each reproduced defect. File verification maps to `exportBackup`, the transfers guard to `applyBackup`, bookmark rollback to `commitRestoreLists`, and history consent to the export generation in the backup screen. The checked watch list and portable settings shape are validated before normalization.

The unknown-link and duplicate-link cases model a selected download list that cannot be written truthfully. Native marks whether its already displayable link is whole; JS refuses to use an unproved or duplicate ordinary link. A separate selection can still export.

A video or photo can be backed up by its page and saved choices. Export refuses two rows that restore through the same queue identity. Restore requires valid web addresses in the current download list before it adds anything. Torrent export requires unique file indices and explicit inclusion flags, and saves the selected indices from native detail. A settings field omitted from an old file keeps its local value. An unsupported value in a version 2 settings block keeps that block from being applied.

Settings checks also cover numeric and enum values the native bridge would truncate or replace, malformed saved-folder lists, and partial type-folder selections that previously reset an omitted name. Partial names are tested against the destination's names before the settings store commits.

`SettingsOutcome` covers the selected settings block separately from other preferences on the same row. A rejected block leaves the restore incomplete even if another preference commits. A patch containing only local-only choices earns no settings credit, and a destination with settings this version cannot safely write remains untouched. The parser and Backup screen carry the rejection to the result. The importer and settings commit enforce what can be credited. The persistence and selection UI tests cover those paths.

`PreferenceOutcome` checks that restore keeps absent choices, declines to rewrite a local block with unrecognized data, and reports an incomplete result for a rejected preference even when another write succeeds. An empty Browser or Assistant block or one containing only protected choices must neither write defaults nor count as restored. An explicit portable choice can match the current value. Preference validation and merging run in the device adapter. The parser and Backup screen keep rejected preference blocks visible in the selected category.

`CorruptRestore` treats a valid item or transaction as the unit of restore. An invalid transfer row never reaches the engine, while valid siblings may restore and the selected category is reported incomplete. An invalid Stats aggregate rejects the whole Stats section before SQLite changes any existing total. An ignored new History insertion rolls back its transaction while an already-present URL remains an ordinary duplicate. A fully successful report requires confirmation of the selected work.
A conflicting selection for one torrent identity refuses every copy of that identity. An ignored Stats aggregate insert or update rolls back its import transaction unless the durable daily row already satisfies the requested totals.
A Stats detail write only counts as replay when the durable completion identity matches. A retention fold keeps source details when a required summary write or source deletion is ignored.
Verified Stats detail must fit the supported numeric range, and repeated monthly aggregate rows must represent the same totals before any restore write.
Before the import transaction commits, retained detail contributions and durable monthly aggregates must fit together in the supported numeric range. A retention fold applies the same limit before it writes a summary or deletes details.
Only proof-matched raw details are checked for invalid counters. Conflicting duplicates of a verified detail fail before import, while identical normalized copies replay without replacing a matching local completion.

`QueueRelease` follows `PlaylistQueue.startAllWith`. Unheld success and
`NOT_FOUND` settle a receipt. Only an unheld response that reports a new start
earns credit. A hold or other failure keeps a child retryable. The rejected
configurations cover early or duplicate credit, credit for an unheld no-op,
retiring a temporary refusal, and retaining a missing child.
`QueueReleaseNoCreditTrace` finds a settled child with no start credit while
the queue still exists. Store failures and restart recovery remain outside
this model.

`ArchiveCopies` covers two identical download entries in an older archive.
`planDownloads` groups them for one direct add or one place in a video queue.
A proven local match skips both. Otherwise `restoreBackup` credits the second
copy only after the first receives a valid receipt. A failed attempt reports
both copies as failed. The negative cases credit a skip before admission or
submit the same work twice after a failure.

`RestoreFolder` checks a saved destination before a new transfer enters the
engine. A verified one-off binding keeps its exact folder. A healthy default
staging root uses default admission so the engine can import from the current
tree. A missing ordinary folder follows the existing disclosed fallback.
Unavailable staging paths and read-only folders require review. The screen
shows both fallback and refusal. The model covers the decision at restore
time, before later provider changes or background work.

FolderAdmission checks that an unavailable destination leaves room for a
later eligible audio choice. Local and eligible choices still take priority.
Only accepted transfers that needed fallback count toward the folder note.
