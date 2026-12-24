# Sheet dismissal

An open sheet owns its pending results. Closing, replacing the source or trying
again ends that ownership immediately. A timeout offers a retry but still allows
the current result to arrive until the user acts.

| Model | Production path and regression |
| --- | --- |
| Init, Begin | CloudflareSolverSheet creates a session for this opening. Setup and message callbacks capture that session. The local fixture defers their results. |
| Timeout, Replace | The timeout reveals Try again. Retry invalidates the active session before requesting a render. Changing provider or reopening creates a different session. The retry, replace and reopen cases deliver an old result and an old event before accepting the new result. |
| Dismiss | Close and Sheet.onClose invalidate synchronously. Layout cleanup covers external hide and unmount. The local fixture checks all four cases, including a close during setup and a missing WebView. |
| CancelPan, CanceledStaysOpen | Sheet ignores canceled releases and only the title strip has a dismissal gesture. test-browser-overlay.js checks the detector boundary. test-sheet-dismissal.js drives a canceled and accepted release and Back with both motion settings. FloatingSheet delegates to Sheet. |
| Complete, OnlyCurrent | Only the active session may finish. Completion invalidates it before notifying the owner. The complete case supplies two concurrent results and expects one notification. |
| Settles | Under fair delivery each pending result is consumed or ignored. This makes no claim that an external operation will finish. |

The bound is two consecutive attempts with one representative completion per
attempt. Completion represents a result that would otherwise succeed. The model
does not simulate the network, native gesture arbitration, layout or focus.
The component test also covers duplicate results within one attempt.

Run `node scripts/check-models.js specs/sheet-dismissal`. The proposed design
must pass. The late and reused configurations fail OnlyCurrent after three
steps (begin, dismiss or replace, complete). cancelCloses fails
CanceledStaysOpen on the first canceled gesture.

Run `node scripts/test-sheet-dismissal.js`, `node scripts/test-browser-overlay.js`,
`node scripts/test-motion.js` and `node scripts/test-a11y-015.js`. The local
fixture exercises callbacks and the render tree. On Android verify scrolling
and header drag separately, including a narrow window with the keyboard up,
200% text, stacked timeout actions, reduced motion and TalkBack focus return.

SheetExit models a single mounted sheet during an active drag. Close is the
visibility effect starting an exit. Pan covers a late update or release,
including cancellation. Finish assumes an uninterrupted animation eventually
calls its completion. ExitOwnsOffset requires both gesture callbacks to leave
the exit alone. Unmounts checks eventual removal under that assumption.
InterruptedExit removes the guard and fails after Close then Pan. The sheet
test runs both callback orders, a late update and an uncanceled release.
The model does not cover reopening or native scheduling delays.
