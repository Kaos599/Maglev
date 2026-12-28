# Claim an action before its effect

A press can arrive after a replacement and before React commits it. A Files Retry can unmount its own host before the list has rendered its removal. The occurrence determines which action is available, even for identical messages.

| Transition | Required behavior |
|---|---|
| Offer | Torrent detail switches to a fresh live identity immediately. The old callback can still be mounted. |
| RequestEnd | A detail timeout or close invalidates only its matching live identity. In Files, ordinary end removes the note from the pending list immediately and advances the live identity without claiming an action. |
| Press | Check that the handler still owns the live occurrence. Claim it before any effect, including synchronous teardown. Reject another delivery in the same batch. |
| Dismiss | A dismissal claims its own occurrence without invoking its action. The queued-press model checks how dismissals reach the guard. |
| Commit | The rendered button catches up to the live identity. |
| Unmount | Files snapshots the current pending notes, even before the next render. Detail has no kept list. |
| HandOver | After the sheet closes, filter the snapshot by identity. Claimed notes must stay out and every untouched kept note in this snapshot must reach the root. |

The detail branch checks replacement, expiry and duplicate action delivery. The Files branch includes two kept notes to distinguish consuming one from dropping both. Each Press represents delivery of the callback attached to the current mount. Unmount invalidates that mount. The effect and its synchronous claim form one transition. The next transition can unmount without any intervening render.

OnlyLive, AtMostOnce and LiveWorks constrain the delivered effect. NoReplay excludes dismissed and acted-on notes from handover. UntouchedReachesRoot assumes weak fairness of the scheduled handover. It requires forwarding the exact eligible set, without waiting for the original screen to render again. The abstraction ends at the root offer. It assumes kept actions still have enough time left and omits queue priority, busy work, non-kept notes, focus and native scheduling.

StaleDetail allows a superseded handler. DuplicateDetail and DuplicateFiles let the same callback run twice. ReplayedAction puts already used Files notes back into the handover. DroppedHandover discards every kept note on teardown.
