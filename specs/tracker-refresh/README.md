# Default tracker refresh

A daily update of list A can overlap a manual import of list B or a clear. An older request may finish last. Only the current request can publish a list or a failure.

| Action | Implementation |
| --- | --- |
| Start | In utils/trackers.ts, refreshTrackers skips a scheduled refresh while another request is active. A manual request supersedes any earlier request. |
| Clear | After saving an empty source, changeTrackers cancels the previous request. |
| Finish | refreshTrackers checks the request still owns the result before updating the list or its warning. A failed replacement preserves the saved list and its existing warning. The screen offers to edit the attempted address until it closes. Retry after reopening applies only to a failed refresh of the saved address. |

The model explores up to three requests in any completion order. OnlyCurrentWrites excludes replies from superseded requests. ClearPersists keeps the source empty until a fresh import succeeds. Stale.cfg permits a late write and must fail.

Schedule.tla models successful Android schedule changes. Each saved change queues a check. The next check starts after the previous one finishes and reads the newest saved preference. LatestWins requires registration to match the preference when all work finishes. OutOfOrder.cfg shows why callbacks cannot run in parallel. A platform error is covered separately by the warning and retry checks in scripts/test-trackers.js.
