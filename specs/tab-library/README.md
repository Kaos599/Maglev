# Recently closed groups and tab selection

The library keeps whole groups in process memory. Close group, Close all and Close all groups can add an entry. Delete, closing individual tabs and closing a selection never add one. Only normal groups with history enabled qualify. A private session, a sign-in window or a recognized credential-bearing address in a group prevents archiving it. An ordinary short Undo is independent of library eligibility. Groups leave the library when reopened or deleted. Clearing history or changing private browsing or Save history discards the library and outstanding Undo actions.

The model follows two members of one group. A move takes them out of the source group. The [tab groups model](../tab-groups/) covers the destination, privacy compatibility and saved rows. The [bulk close model](../tab-bulk-close/) covers which open tabs are closed.

| Rule | What it protects |
|---|---|
| OnlyEligible | An ineligible group cannot appear in Recently closed or return through Undo delete. |
| NoDuplicate | An open group cannot also be in Recently closed. |
| NoStaleUndo | Deleting an entry or clearing history cancels the earlier close action. |
| AtomicMove | Every selected member moves in the same operation. |

| Action | Code |
|---|---|
| Close | The switcher calls the group or bulk actions. In tabStore.ts, finishClose checks sign-in ownership before listeners run. Only eligible whole groups enter remember. |
| Restore | reopenGroup and undo consume their entry on successful restoration. A normal close has a short Undo window even when history is disabled. |
| Forget, UndoForget | forgetGroup and undoForget update the list alone. A later action invalidates the older Undo callback. |
| Clear | clearRecent runs on history removal in utils/history/index.ts, a native wipe or a change to private browsing or Save history. Process death discards the list. |
| Move, UndoMove | useGroupActions calls moveSelected and undoSelected through useTabs. The pure functions in tabs.ts change membership together and preserve page edits. A selection close uses closeMany. |

Run `node scripts/check-models.js specs/tab-library`. Leak allows an ineligible close, Partial moves just the first tab, and Reuse leaves the close action available after deleting the library entry. Each must violate its rule.

Run `node scripts/test-browser-tab-library.js` for the 50-tab bound, actual tab order, the blank replacement, selection eligibility, saved rows and the hooks. The store evicts oldest groups whole when the library would exceed 50 tabs. Reopening a group that no longer fits preserves its entry for another attempt. A replacement tab is removed only while untouched.
