# Visibility and first inspection binding

[InspectionVisibility.tla](InspectionVisibility.tla) checks a single registered frame in one document. [InspectionVisibility.cfg](InspectionVisibility.cfg) selects the safe design.

## Two points in time

Native changes `visible` immediately on a tab switch. Only the active opted-in ordinary tab may issue a new inspection grant. A hidden frame can retain a current blob signal for later consideration. Showing an already issued frame resumes the same grant, even if both document slots are occupied.

The script changes `awake` on proxy delivery. A delivered hide disables body checks, clears queued jobs and cancels the running job together. Until a subsequent show or resume arrives, neither a body enqueue nor a body start is enabled. A show without an issued grant leaves inspection disabled. Header probes are outside the body suspension rule and share the request allowance.

**Delay matters.** An approval may already be travelling when the tab hides. The script can receive it and start work before it receives the hide. The safety claim starts at delivery of suspension. The model assumes ordered messages on the same proxy, including across rapid hide and show events. A three-message FIFO admits grant, hide and resume together. When full, further native sends wait.

Each body enqueue spends one body check and one shared request. A header enqueue spends one shared request. Neither cancellation nor resume refunds either counter. The model reduces eight checks and 40 requests to two and four. One running job and a second queued job can coexist. Zero, one or two other frame grants occupy fixed slots out of two.

## First binding

An unbound script can already have survived a single-page navigation. Bind evaluates one arbitrary timing record and early blob signal independently. Each may be absent, before the route change or after it.

| First binding context | Buffered timing and early blob |
| --- | --- |
| Real initial document | Admit present evidence. |
| Child after navigation | Drop both, including apparently recent evidence. |
| Top after navigation without a trusted cutoff | Drop both. |
| Top with a trusted observed route change | Admit only evidence known to follow that change. |

Ready discards the sample metadata after admission checks. A retained signal may trigger inspection once active. Signal represents fresh post-bind evidence. A discarded early signal cannot authorize work by itself.

## TLC witnesses

TLC 2.19 ran serially with one worker. The safe configuration generated 6,136 states and explored 2,740 distinct states with none left. The rejected configurations use the following suffixes.

| Suffix | Rule | Rejected behavior |
| --- | --- | --- |
| Child, Unknown | TimingSafe | A first SPA binding trusts the buffer without a trusted top cutoff. |
| Top | TimingSafe | A top frame keeps a resource started before its observed route change. |
| Blob | BlobSafe | An early blob crosses into an untrusted first SPA binding. |
| Drop | Replay | Initial buffered evidence disappears. |
| Restricted | Ordinary | An ineligible tab receives a grant. |
| Hidden | Active | Native can approve inspection while hidden. |
| Queue, Flight | Suspended | The hide leaves a queued or running body job. |
| Late | NoStarts | A callback can start a previously charged job after suspension. |
| Body, Shared | NoRefund | Showing the frame restores a spent allowance. |
| Forget | Restored | The frame loses its existing grant on resume because both slots are occupied. |
| Lost | Deferred | Show discards a signal collected while hidden. |

Persistent protects issued identity. Restored checks the script after the proxy drains. Available and Useful check that eligible grants, enqueues and starts remain possible. No fairness or eventual delivery is assumed. Deadlock checking stays enabled.

## Scope

The model takes route classification, trusted evidence ordering, native active-tab state and registration as inputs. It assumes initial script visibility agrees with native visibility at binding. It does not prove platform event delivery, actual network abort, callback cleanup, cross-document identity, or production constants. Cancellation removes work from the modeled scheduler and cannot undo bytes already sent. The model excludes reordered messages and concurrent changes to consent or peer occupancy.
