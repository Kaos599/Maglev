# Swipe dismissal of transient notices

Root banners, the View pill, torrent detail banners and transient lines in Files can be dismissed by a horizontal swipe. A short drag, a vertical drag or a gesture Android cancels leaves the notice in place. The Dismiss accessibility action reaches the same dismissal without a gesture.

A replacement has a fresh identity, even when the words and action are identical. The exit may finish after a different notice is on screen. An old swipe leaves the new notice and its timer alone. Dismissal only removes the displayed occurrence. The root then offers the next waiting notice. Once a swipe is accepted, a replacement cannot return the exiting notice to the queue. Dismissing Undo leaves the removal on its existing schedule.

| Model | App |
|---|---|
| `Offer` | `EngineContext.putNotice` and the detail and Files notice setters create distinct occurrences. The root may queue an offer. |
| `Start`, `Release` | The keyed recognizer and horizontal release checks in `SwipeNotice`. The root records acceptance before the exit animation. |
| `Commit` | The rendered button can lag the current notice or remount during its exit. Acceptance belongs to the occurrence. |
| `Tap` | A press can invoke an action only on the live occurrence before an accepted swipe. A canceled drag leaves the button active. |
| `Expire`, `Advance` | Existing timers and the root effect that picks the next waiting notice. |
| `Complete` | The root, detail and Files callbacks clear the same occurrence only. The dismissal path doesn't dispatch actions. |

Messages have identical text in the model. `WrongIdentity.cfg` accepts a stale swipe against the replacement. `FiresAction.cfg` runs the action when the notice goes away. `RequeuesAccepted.cfg` sends an accepted notice back to the queue when another takes its place. `StaleAction.cfg` delivers an old press to a replacement. `ExitAction.cfg` lets a second press run during an accepted exit. All five rejected designs must fail. Priorities, time remaining and Android gesture arbitration are outside this model.
