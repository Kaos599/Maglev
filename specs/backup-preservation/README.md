# Preserving local data during restore

| Action | Implementation |
|---|---|
| Browser | The browser branch in `utils/backup/io.ts` restores portable preferences while keeping local privacy and history policy. |
| Insert | `insertHistory` in `utils/backup/history.ts` commits the union only if it fits. Duplicates consume no space. |
| Prune | The restart or periodic retention check after insertion. The model uses two slots and an older local page within the retention window. |
| Read, Edit | Search and feed reads in `utils/backup/io.ts`. An edit during the asynchronous search check replaces the old source. |
| Commit | Preference restore in `utils/backup/io.ts` rejects stale or ambiguous input, keeps local consent and scopes rules to identified feeds. Export requires successful reads. |

The merge model abstracts a batch to one new identity and one local rule. A mapped rule represents a resolved reference. The SQLite and store tests in `scripts/test-backup-preservation.js` check the actual capacity, reference mapping, read errors and asynchronous interleavings. The models omit ordinary age expiry, cross-process writers and storage failures after a successful read.

In `References.tla`, Resolve maps a saved feed to one existing public address or one new feed. Commit in `mergeFeeds` binds an incoming all-feeds rule only to that file's feeds. New rules stay disabled. When an existing wildcard would include a new feed, the merge fails before either list changes. The three rejected designs silently broaden a rule on either side or enable a rule without a local choice.

The regression script runs with `node --experimental-strip-types scripts/test-backup-preservation.js`. It uses the installed Expo key-value storage implementation over in-memory SQLite. A failed preference is absent from `prefsApplied`. An over-capacity batch reports `historyFailed` and adds no pages.

RestoreCommit models one category or destination. Check rejects a failed or ambiguous read, a stale snapshot, a private alias, overflow or a conflicting identity. Commit verifies the durable values before Publish. Permission represents newly granted search, statistics or mobile access. Export may clean up only its own new file. KeepFiles assumes a working deletion API. Provider failures and process death during the write need separate checks. The rejected configurations cover each guard. The tests inject faults through the live TypeScript adapters, including an ignored SQLite update, a second read failure and an interleaved watch update.

ReviewFive models retaining local bookmark fields, reporting skipped browser choices, rejecting changed torrent instances and warning when a partial export remains. Its negative configurations remove one guard at a time. The model abstracts provider identity and does not prove file deletion or detect a replacement with an identical timestamp.

BookmarkCompanions models the dispatch in `utils/backup/import.ts` after `migrate.ts` separates rejected preferences. A missing list allows its valid companion to merge. A rejected list blocks both. Valid input assumes successful storage reads and sufficient room. StrictReadCategory covers later transaction failures.
