# File checks on the next list

EngineHost.scanFileHealth requests a check of finished links after the torrent scan.
Use the list the service poll already reads. A request arriving during that read
must survive for the following poll. A failed read cannot discharge a request.

| Action | EngineHost |
|---|---|
| Request | scanFileHealth sets the pending bit before pollNow wakes the poller. |
| Read | pollLocked claims the bit before nativeListTorrents. The poll lock serializes readers. |
| Success | A complete reply supplies the rows for checkDownloadFiles, even in the background. |
| Failure | A failed read restores a claimed bit. Later requests can only set the bit. |

The model bounds requests at two to cover overlap and coalescing. It proves
that a successful read offers the latest previously requested generation
and that no later request is lost. The late design clears the bit after a
read and loses an intervening request. The forget design drops a failed read.
The proof ends at the call to checkDownloadFiles. Existing rules for skipping
overlapping checks, scheduled foreground checks and file state remain in
[download-files](../download-files/README.md).

## When an older check finishes during the poll

DuePoll models an explicit check with or without a periodic check due.
Offer records a deferred check under the same lock that Release uses to
free the worker and decide whether to wake the poller. A background request
therefore survives even if the worker finishes without changing a row.
Due can use the current list when a slot opens during the poll. Starting a
check clears the deferral, so Retry cannot launch a duplicate. Only a new
poll can claim requests made during the read through downloadCheckPending.

DropBusy loses the request immediately. SkipBusy misses a free slot after
an earlier refusal. AlwaysRetry duplicates a check completed during the poll.
