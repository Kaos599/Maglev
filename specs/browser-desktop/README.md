# Browser desktop layout

One WebView, two preferences, one pending navigation and one queued repair.
Each tab receives the shared preference but owns its provider defaults, script
registration and current document. A replacement view starts from Init and
applies the saved mode before loading.

| Action or rule | Production path and regression |
| --- | --- |
| Init, Toggle, ImmediateOff | setDesktopMode calls applyViewport on the current page before changing identity. Chromium checks restoration without a reload, including a page with no author tag. |
| Navigate, NoSecondLoad | navigationUrl marks a requested load before progress arrives. The browser contract checks the idle guard and cached agent, hints and UA ordering. Chromium follows a redirect. |
| Traverse, History, HistorySettles, ReloadIdle | goBack and goForward store the target. The browser contract checks that doUpdateVisitedHistory clears navigationPending for a matching non-reload URL before any early return. A stale URL leaves the request pending. Once a confirmed GET has finished, setDesktopMode can reload it with the new agent. |
| Override, Repair, AdoptionSurvives | A page that writes its own viewport content takes ownership of the injected tag. Chromium checks the same node and exact content at 390 px when switched off before observation or after repair. The model tracks one adopted tag until removal or document replacement. |
| RemoveTag, ImmediateOff | Chromium removes either the injected tag or the author tag during backoff. RESTORE cancels the timer and briefly attaches an empty viewport when no replacement exists. The test checks the original width and zero remaining tags without a reload. |
| Pinch, OverviewOn, ZoomMatches | VIEWPORT removes restrictive scale settings. Chromium checks a 1280 px visual viewport on a 390 px screen, a touch pinch and exact restoration of author settings for early and late scripts. The model distinguishes author settings, overview and one pinch. It abstracts scale values and gesture timing. |
| Start | BrowserDesktop registers VIEWPORT. Registration or removal may fail and leave the previous hook. An early or late load retains its snapshot even through a toggle. The intermediate document can therefore have stale layout. |
| Commit, Cancel | injectScripts at commit and finish, stop and load failure apply the current preference. Chromium runs the script late without a hook and restores a stale document in place. |
| Override, Repair, Reversible | The observer detects page edits, including body tags and head replacement. A burst queues one timer with increasing delay capped at two seconds. Chromium checks eventual repair after opposition stops and cancellation with a timer pending. |
| LayoutMatches, Settles | After commit or cancellation the observer follows the preference. Desktop width can temporarily differ while a repair is queued. With fair completion or cancellation and timer execution, each pending phase ends. UaOnly.cfg rejects changing only the agent in two steps. |

Restoration.cfg isolates one injected or patched node and at most one additional viewport.
Edit covers a rename, an append or both in one task. Repair models the optional
observer pass before Restore switches off. MetadataKept checks that
releaseAdoptedTag leaves a renamed node with the page. WidthRestored checks
that cleanup resets Chromium's width only if no author viewport remains and
that a later viewport takes precedence over the restored earlier one.
Settles assumes cleanup runs. ResetAuthor.cfg and ReuseMetadata.cfg reject
clearing a newer viewport and overwriting or deleting a renamed node.
The Chromium fixture checks width, node identity and content before and after repair.

Run `node scripts/check-models.js specs/browser-desktop` and
`node scripts/test-browser-contract.js`. Run
`node specs/browser-desktop/test-browser-desktop.js` with Playwright on
NODE_PATH and CHROMIUM set to a local executable if needed.

[WebViewClient](https://developer.android.com/reference/android/webkit/WebViewClient)
does not promise a page cycle for fragment changes. [Chromium](https://chromium.googlesource.com/chromium/src/+/main/android_webview/java/src/org/chromium/android_webview/AwWebContentsObserver.java)
posts visited history on committed same-document navigations.
[WebSettings](https://developer.android.com/reference/android/webkit/WebSettings#setUserAgentString(java.lang.String))
restarts a load when its agent changes. The model treats a same-document
traversal as one pending target with a matching or unrelated callback.
It assumes a settled page before traversal and abstracts loading and progress
into the pending phase. It cannot distinguish two requests for the same URL.

The model assumes the main-frame evaluation runs on an HTML page. It abstracts
a burst into one retry and cannot guarantee stable layout against a page that
never stops overriding it. Chromium holds the agent constant to isolate layout.
Check request headers, provider restarts and actual Stop timing on Android.

DeferredReload follows two Back or Forward gestures in a settled document.
The last network start sets documentMode. Each gesture copies that value to
traversalMode, even if the previous gesture has already queued a reload.
A matching history event consumes this snapshot. When the preference differs,
the posted reload checks the view, generation, current preference and idle
state again. A stop, replacement or network start invalidates the old post.
The model assumes a confirmed GET and treats a dispatched reload as a network
start. The document remains idle unless a cancellation occurs. The negative cases cover
lost, early, duplicate, stale, mismatched and superseded reloads, plus taking
the second snapshot from the preference before the first reload runs.

HistoryMode models a mobile GET of A, a POST to B and a GET of C, then a
desktop reload of C. Each entry retains its request method, pinch state and
mode. For POST and responses without a confirmed GET, the mode records the
last layout shown for that cached response.
The bounded continuation includes Back/Forward, repeated URLs, fresh GET/POST
navigations, preference toggles during traversal, and cancellation.

| Model action | Production behavior |
| --- | --- |
| SeedNext, SeedDesktop | HistoryMode.request and HistoryMode.finish establish the three entries and the desktop preference on C. |
| Traverse, Started | HistoryMode.begin captures the target entry and a new generation. A page-start callback alone does not establish a fresh response or its mode. |
| FinishEvent, Finished | finishHistoryMode and HistoryMode.finish compare the matching target's saved mode with the preference. A mismatched confirmed GET can queue a reload. A cached POST or unconfirmed response switching to desktop can queue a visual fit without making a request. |
| Dispatch, Discard | HistoryMode.dispatch and the posted callback recheck generation, entry, method, idle state and preference before dispatch. Desktop toggle and same-document automatic reloads also require a confirmed GET for the current entry. |
| ReloadFinished | HistoryMode.finish saves the newly served mode. The same generation cannot dispatch twice. |
| ApplyFit, DiscardFit, Touch | After viewport injection, the visual-state and JavaScript callbacks both check the current view, generation, entry and fit token. A touch cancels the token, and a successful fit consumes it before zooming out. |
| Navigate, Replace, ManualReload, Cancel, Toggle, Pinch | New navigation and cancellation retire pending work. Same-mode history keeps the entry's zoom. POST is never replayed by the guard. |

HistoryModeOutgoing.cfg rejects treating the outgoing document or a page start
as proof of the target's served identity. HistoryModeStale.cfg rejects
dispatching an invalidated reload. HistoryModeNoVisualFit.cfg rejects leaving
the POST at its old scale after restoring it into desktop layout. Each must
violate NoBad. The positive model bounds navigation generations at three and
history length at four. It uses POST to represent responses without confirmed
GET permission and abstracts callback ordering and successful reload
completion. HistoryModeTest covers duplicate finishes, replacement, stale
interception and fit tokens, and touch cancellation. The browser contract
checks the WebView bindings. On Android, submit a form on mobile, continue to a
GET, toggle desktop and go Back to the receipt. Check that the receipt fits and
its links are tappable, the server saw one submission, and same-mode history
keeps deliberate pinch zoom.
