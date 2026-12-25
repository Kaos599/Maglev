# Replacing a partial after a server ignores Range

The model follows one matching whole-file response for each of two request
shapes, open-ended and bounded. Four of eight bytes are committed. The volume
has three or four bytes free above the reserve. Preallocation can make the
file look complete, so only the committed prefix counts toward available room.

| Action | Rust driver and loopback checks |
| --- | --- |
| Headers, Read | `transfer` judges the headers. Empty responses retry at the saved offset. The delayed-body test waits for the quiet tick before pausing or removing the task. |
| Read, ResetFailed | `restart_whole` checks overrun and storage before publication. The oversize and storage tests require unchanged bytes and offsets. A read-only descriptor forces a real resize failure and verifies restoration of the original sidecar. |
| Interrupt | Pause, removal or a new task can win during staging or after reset. The rapid-resume test replaces the running task while the staged files exist. A second test pauses immediately after publication and checks that buffered bytes stay unwritten. |
| Publish | `restart_whole` syncs the part before it stages the sidecar that a failed resize puts back. It checks the task and sidecar ticket under the list lock and commits the zero sidecar with the zero offset. It saves the list, because a kept copy's checkpoint carries a count the list must know. `dispatch_if` then checks the task and the new ticket, sizes the part and delivers the whole-file notice in one step. A test inspects two distinct temporary files and tries to publish the old ticket after the restart. |
| Write | The same response supplies the replacement bytes. A complete response finishes, a broken one retries, and a short lengthless 200 charges backoff and rechecks the prefix even on a bounded request. |
| Checkpoint | After a clean short whole-file EOF, `checkpoint_replacement` syncs the part, records the prefix for a racing pause and stages the sidecar. The task and sidecar ticket must still match at rename. The short-response test reads the saved offset during backoff before the next request. A second test pauses between staging and rename. |
| Terminal | Stopped tasks and settled outcomes explicitly stutter. TLC checks for accidental deadlocks. |

`KeepPartial` protects bytes and offsets until a successful reset.
`RoomForRemainder` checks the exact storage boundary. `StopWins` forbids
changes by an interrupted task. `SavedBeforeRetry` assumes a successful file
sync, sidecar stage and rename. With those operations available, backoff
starts with the replacement offset on disk. A transient checkpoint error
can leave only the in-memory offset current. Process death in that window
can cost progress and require another download of the prefix.
The memory-only design reaches backoff with a zero sidecar after five steps.
The eager design violates `KeepPartial`
on the first step by resetting the offset as soon as headers arrive.
The state-only design violates `StopWins` in four steps. Headers arrive,
the task stages a reset, pause and resume replace the task, and the old
task publishes because the record reads Downloading again.

The model abstracts the guarded publication, the list save after it and the
successful rollback as atomic. A pause during that save keeps the zero offset
already committed and leaves the old bytes in the file.
It omits a second disk failure during rollback, process death, exact timers,
byte contents, retry counts, and split transfers. An interrupted task stops
within the model. A replacement task's subsequent work is outside its scope.

## Repeated answers

`ResumeBodyRetries` follows one transfer through repeated replacement attempts.
Each `Answer` starts just after an address refresh. It commits zero to four
units, starting from a saved two. Zero leaves the partial in place. Four
finishes the transfer. Shorter answers charge either a network retry or a
stall. The model permits two network retries and one stall retry. It gives
both budgets the most permissive reset on a new high-water mark. In Rust
the network counter needs a progress report, and the stall counter also
needs a healthy window. The model's fairness assumption requires attempts
to resolve. It excludes infinite silence, offline waits, manual restarts
and the delay between requests.

A new peak that arrives and disconnects before the next progress report
raises the peak for future attempts. It keeps the existing retry count
until a report shows new progress. Saving an offset at EOF preserves the
prefix across process death without granting an extra retry.

| Property | Production rule and tests |
| --- | --- |
| `RefreshOnBytes` | `stream_response` records delivery in `BodyProgress`. `transfer` clears `read_again` on a real committed prefix even when it ends at the previous offset. The two fresh-address tests use the Drive loopback hook to distinguish equal and empty bodies. The offset-only design loses a refresh in one step. |
| `Terminates` | `transfer` retains the furthest committed position across requests. Progress reports and `check_body_stall` use that peak to decide when to forgive failures. The report-only design cycles on repeated prefixes. Tests cover the final network retry, repeated stalls, and a shorter prefix followed by recovery to and beyond the old peak. |

The loopback tests use the real report interval and wait for the record to
show the prefix before closing the response. They seed counters near their
limits to skip long exponential waits. One test sets a one-byte-per-second
limit so the stall floor is zero and the break uses the network budget.
The healthy-window check starts the real stall clock 61 seconds in the past
and supplies a recent byte count. It exercises the verdict without sleeping
for a minute.