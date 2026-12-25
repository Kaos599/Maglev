# HTTP sign-in in a browser tab

A site can ask for a username and password before it shows a page. Maglev can keep a sign-in with the other [saved passwords](../password-store/), for the same HTTPS address and area. The person taps the saved name and confirms that it is them; nothing is sent by itself. A private tab saves nothing, and an HTTP page saves nothing and gets no saved sign-in.

Two models check it. `BrowserHttpAuth.tla` follows one sign-in from the site's request to the saved entry. `CallbackOrder.tla` follows WebView's callbacks when a protected page is opened from a tab that still shows another site, until the sign-in is saved.

Run `npm run models -- specs/browser-http-auth` and `node scripts/test-browser-ui.js`.

## Transitions

| Action | Code | Result |
|---|---|---|
| Challenge | MaglevBrowserView.onReceivedHttpAuthRequest, HttpAuthTurn.ask | The active tab holds one handler and sends the request ID and site to TabWebView. While a page of another origin still runs in the tab, the challenge is refused (`HttpAuthRules.canAnswer`). An https challenge also ends the https try, so its 3 second clock cannot swap the page for the http one. |
| AskAgain | HttpAuthTurn.committed and finished, MaglevBrowserView.askAgain | The site's own 401 page has replaced the other page, so the same GET address loads once more and may ask. `CallbackOrder.tla` checks that this always happens. |
| Prompt | HttpAuthDialog, `passwordsForSite` | The box opens with the names saved for this address. A name saved for another area of it says so. |
| Submit | HttpAuthDialog, MaglevBrowserView.answerHttpAuth | Send what was typed without changing storage. With Save on, `PasswordDesk.expectSignIn` keeps it in memory. When that would change a saved password the unlock comes first. |
| TapSaved, Unlocked, NotUnlocked | MaglevBrowserView.answerHttpAuthSaved, `PasswordDesk.openForSignIn`, `sendAuth` | The unlock, then Kotlin answers the site. After the unlock the request is looked at again, and nothing is sent when the tab has moved on. When the person closes the unlock, the box stays. |
| Accept | HttpAuthTurn.started, committed, shown and settle | `PasswordDesk.signInAnswered` saves, only on request, once the matching page commits or becomes a download. The commit needs no drawn frame, so it also counts behind another app and for a page that jumps away at once. A redirect on the same origin moves the wait to its target (`HttpAuthTurn.carry`). A retry, error or navigation away discards the attempt. |
| Jump | HttpAuthTurn.jumped, MaglevBrowserView.cancelHttpAuth | A page goes elsewhere by itself. The save is given up only after the callbacks WebView has already posted, because the commit of that page can be one of them. |
| Cancel | cancelHttpAuth or a null username | Cancel on dismissal, navigation, a tab change or teardown. Going to another app keeps the prompt and the typed name, and empties the password. Stale IDs cannot answer another request. |
| Finish | TabWebView | Retire the prompt for that ID. |
| Manage | Settings → Browser → Passwords | Edit or delete one entry, or delete all of them. Clear browsing data can delete them too, only when Passwords is ticked there. An existing WebView session may last until restart. |
| Clear | BrowserData.clear | Clearing cookies ends every sign-in WebView holds in memory (on a WebView with DELETE_BROWSING_DATA) and keeps the saved ones, so a site with a saved sign-in opens again without asking. |

Clear this site's data removes the site's cookies and storage, in a private tab those of its private session only ([model](../private-download-cookies/README.md)), and keeps its saved sign-ins. WebView has no call that ends the live sign-in of one origin only, so that one can last until Maglev restarts. The dialog says so on every page, plain http and private tabs too. It says that saved sign-ins stay only on an https page outside private browsing. Clear browsing data says that a few sites may stay signed in, because a WebView without DELETE_BROWSING_DATA keeps its live sign-ins.

## Rules

| Rule | In plain words |
|---|---|
| `Isolated` | A private tab or an HTTP page never saves. An HTTP page never gets a saved sign-in. |
| `Tapped` | A saved sign-in is sent only after the person tapped it and confirmed that it is them. So a rejected one is never sent again by itself either. |
| `Owned` | A sign-in is never filled in or asked for on behalf of a different address. WebView names only the host and the realm, so another port, or plain http, on the same host looks the same. |
| `Once` | Each handler gets one decision. |
| `Kept` | Clearing cookies never deletes a saved sign-in. |
| `SignedOut` | After clearing cookies nobody is signed in until the next sign-in. |
| `AskedAgain` | A challenge that was refused because another site was still running is asked again. |
| `OnlyOnce` | The address is loaded at most twice. |
| `SavedAfterEntry` | Nothing is saved before the site let the person in. |
| `SaveLands` | A sign-in the site accepted is saved when the person asked for it. |

The model represents one matching site and realm. The browser UI tests cover multiple sites, ports and realms.

## The order of WebView's callbacks

Read in Chromium's source at 41361f70cbe528f6d93c8cf333115ae07fec3cac (main, December 2026). Tags 100, 120 and 140 post in the same order.

- With no body in the 401: onReceivedHttpError, onPageStarted, onPageFinished, doUpdateVisitedHistory. `didFinishNavigationInPrimaryMainFrame` calls `processFailedLoad`, which posts the start and the finish, before it posts the history callback: [AwWebContentsObserver.java](https://github.com/chromium/chromium/blob/41361f70cbe528f6d93c8cf333115ae07fec3cac/android_webview/java/src/org/chromium/android_webview/AwWebContentsObserver.java). An empty body becomes ERR_HTTP_RESPONSE_CODE_FAILURE in [http_error_navigation_throttle.cc](https://github.com/chromium/chromium/blob/41361f70cbe528f6d93c8cf333115ae07fec3cac/content/browser/renderer_host/http_error_navigation_throttle.cc). WebView does not report that error to onReceivedError: Chromium's own test `testOnPageStartedAndFinishedEmpty` counts one finish ([ClientOnReceivedHttpErrorTest.java](https://github.com/chromium/chromium/blob/41361f70cbe528f6d93c8cf333115ae07fec3cac/android_webview/javatests/src/org/chromium/android_webview/test/ClientOnReceivedHttpErrorTest.java)), and a reported error would add another.
- With a body: onReceivedHttpError, onPageStarted, doUpdateVisitedHistory, and onPageFinished when the page has loaded.
- A page that opens normally: onPageStarted, doUpdateVisitedHistory, and onPageFinished when it has loaded. `history.replaceState` gives doUpdateVisitedHistory only. So a start after the answer tells the page behind the sign-in from the 401 page that is still there. Tag 74 can post the start before the request when Maglev itself opened the address (`AwFeatureList.pageStartedOnCommitEnabled`). There the save waits for onPageCommitVisible.
- A failed load gives onPageStarted, onReceivedError and onPageFinished before doUpdateVisitedHistory, so the error is known first.
- shouldOverrideUrlLoading is called directly and is not in that queue either, so a script's jump can overtake the commit of its own page.
- onPageCommitVisible is not in that queue. The same method asks for it in a later task, and it comes when the page has been drawn, so it can arrive after onPageFinished and even after the next load has started.

So the page that runs, and the end of a navigation, are taken from doUpdateVisitedHistory. Maglev loads again at whichever of onPageFinished and doUpdateVisitedHistory comes last.

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `BrowserHttpAuth.cfg` | Refuse while another origin's page runs, then ask again over the site's 401 page. Clearing cookies keeps saved sign-ins. | All rules hold. |
| `AnswersAnyPage.cfg` | Answer any challenge on the host while its page loads. | `Owned` breaks: the page still on screen asks, and the saved password goes to it. |
| `AnswersItself.cfg` | A saved sign-in answers by itself, as browsers without an unlock do. | `Tapped` breaks: whoever holds the phone is let in. |
| `ClearDeletes.cfg` | Clearing cookies deletes the saved sign-ins too. | `Kept` breaks. |
| `CallbackOrder.cfg` | Load again at the later of the finish and the commit. The commit ends the navigation. | All rules hold. |
| `AsksAtFinishOnly.cfg` | Load again in onPageFinished, or give up. | `AskedAgain` breaks with an empty 401: the other site still counts as running when the finish comes. |
| `AsksAtCommit.cfg` | Load again as soon as the 401 page commits. | `SavedAfterEntry` breaks: the 401 page's own finish ends the new navigation. |
| `EndsWhenShown.cfg` | onPageCommitVisible ends the navigation. | `AskedAgain` breaks: the 401 page's late callback ends the new navigation, and its challenge is refused. |
| `CountsOldPage.cfg` | Take every onPageCommitVisible of the address as the page that was asked for. | `SavedAfterEntry` breaks: the 401 page's late callback saves a sign-in the site has not accepted. |
| `ShownNamesPage.cfg` | Let onPageCommitVisible say which page runs. | `AskedAgain` breaks: the other site's late callback puts it back after it is gone. |
| `SavesWhenShown.cfg` | Save only in onPageCommitVisible. | `SaveLands` breaks: a page that jumps by script is gone before it is drawn. |
| `JumpDropsSave.cfg` | Give the save up as soon as a page jumps. | `SaveLands` breaks: the jump can overtake the commit. |
| `SavesOnAnyCommit.cfg` | Take every doUpdateVisitedHistory of the address as the site's yes. | `SavedAfterEntry` breaks: the 401 page calls `history.replaceState` while the site still checks the answer. |

## Known limits

- The site's 401 page can end Maglev's wait for the next load by changing its own history (`history.replaceState`, or a changed fragment) while that load is on its way. WebView reports this like a commit. The person then sees the 401 page and no prompt. Nothing is saved or sent. Opening the address again asks.
- A page of the same origin can hold a frame from another site, and that frame can still ask on the same host while the tab loads another page of the origin. The check does not see frames.
- A form that another site posts to a protected address is never sent twice, so the person gets the site's 401 page and no prompt. Opening the address again, by typing or tapping it, asks.
- Loading the same address twice within a moment can end on the 401 page with no prompt. WebView also sends onPageFinished for the load it dropped, and that finish can end the second one. Opening the address again asks.
- Signing in here doesn't sign in a download: the download engine never gets the password typed here. Only a saved one, tapped on the download's own page, reaches it ([link downloads](../link-downloads/README.md#a-site-that-asks-for-a-name-and-password-signintla)). So a download that such a site refused doesn't offer **Sign in**, also where the site would take a cookie as well (`sessionWait` is null, [link downloads](../link-downloads/README.md#a-site-that-stops-the-download-for-you-passedchecktla)), and a file tapped on a page behind this sign-in is refused too.
- `CallbackOrder.tla` lets the 401 page change its own history only after it was drawn. If it does so earlier, while the site checks the answer, its late onPageCommitVisible can still count as the page behind the sign-in.
- `CallbackOrder.tla` leaves out Stop, Back and a new address. Each of them drops the retry (`cancelHttpAuth`) and changes the page generation the posted load checks.

## Check on Android

The first scenario, with a local test server, is in [scripts/device/check-http-sign-in.md](../../scripts/device/check-http-sign-in.md). The rest need a test HTTPS server.

1. Use a test HTTPS server with two paths protected by different Basic realms and a disposable account. Open a protected page in the browser. Cancel, reload, then enter an incorrect password. Expect a fresh prompt.
2. Enter the correct password with Save sign-in enabled. Stop and reopen the app. Visit the same page: the box shows the saved name. Tap it, close the unlock, and expect the box to stay. Tap it again, confirm, and expect the page to open. Do this once on Android 10 or older, where the unlock is a screen of its own. Visit the other realm and expect a prompt.
3. Open Settings → Browser → Passwords → Saved passwords. Edit one sign-in. After restarting, verify the new account. Remove it, restart and verify the prompt returns.
4. Repeat in a private tab. Check there is no save switch and no new entry in Settings. A saved name can be used there. A plain HTTP challenge should warn about the connection and offer no save switch.
5. Save sign-ins at two origins. Clear only the cache, then clear one site's data, then clear cookies and site data. After each one both sign-ins are still in Saved passwords, and both sites open after a tap on the saved name and the unlock.
6. With "Try https first" on, open an http:// address whose https side asks for a sign-in. Wait 10 seconds. The prompt must stay and must not warn about the connection.
7. With the prompt open, switch to another app and back. The prompt and the typed name must still be there, and the password box is empty. Then switch tabs and back: the prompt is gone.
8. Sign in with Save on at an address that redirects to its slash address. The sign-in must be in Settings.
9. Sign in with Save on at a page that takes 10 seconds to answer, and go to the home screen at once. Come back after 15 seconds. The sign-in must be in Settings.
10. Sign in with Save on at a page that holds only `<script>location.replace('/ui/')</script>`. The sign-in must be in Settings.
11. Sign in at a plain HTTP address, then in a private tab. In both, open Clear this site's data. The dialog must say that you may stay signed in until you restart Maglev, and must not mention saved sign-ins.
12. Sign in without Save, clear cookies and site data, then open the protected page without restarting. Expect a prompt on a current WebView.

These checks cover the browser. A download goes through the engine, which gets nothing from the browser's sign-in. When a site refuses a file with a 401, its card can offer a saved name of its own, after a tap and an unlock: [SignIn.tla](../link-downloads/README.md#a-site-that-asks-for-a-name-and-password-signintla). Video streams and share links can't use a saved password yet.
