# Queued actions during notice dismissal

This companion to NoticeDismissal isolates the interval between accepting a dismissal and React removing the button. It covers two presentations with identical text, one captured callback and an arbitrary order of removal, replacement, delivery and exit completion.

| Transition | App behavior |
|---|---|
| Capture | A button from SwipeNotice is still mounted when its callback is queued. |
| Dismiss("accessibility") | The title or View pill receives Dismiss. Block the occurrence synchronously before calling the host to remove it. A direct close uses this same immediate path. |
| Dismiss("swipe") | A valid release blocks this occurrence before the exit timer. Immediate removal under reduced motion is the same rule with no delay. |
| Cancel | An invalid or cancelled drag leaves the action usable. |
| Deliver | Check the original mounted instance and the accepted identity when the callback actually runs. A live action must still run. |
| Commit, Remove | Layout cleanup invalidates old callbacks. A host can remount an exiting identity while its timer is still pending. |
| Finish | A swipe timer can finish after the host has changed. A later presentation keeps its own actions. |

The action may be a root banner button, View, a torrent detail action, or a dismissible Files line's Undo, Show or message action. Selection controls, busy lines and persistent banners have no such dismissal. Focus restoration and delayed Files handover are covered by component tests.

NoDismissedAction rejects a captured callback even when delivered immediately after dismissal without a commit. LiveActionWorks rejects suppressing an otherwise valid button after cancellation. Settles assumes that a continuously runnable callback, exit completion and removal eventually run. Under those scheduling assumptions every captured event settles and a dismissed occurrence eventually leaves the host. This makes no guarantee about native event order or a particular delay.

AccessibilityGap and SwipeGap omit synchronous invalidation for one input each. CancelledDrag blocks a live action on cancellation. Each counterexample takes four states including the initial presentation. The parent model continues to check offer priority abstractions, queue ownership, expiry and stale actions against the current engine identity.
