# HTTP sign-in in a browser tab

A site can ask for a username and password before it shows a page. Maglev can remember a sign-in on this phone for the same HTTPS origin and realm. A private tab or an HTTP page always asks and cannot save.

Run `npm run models -- specs/browser-http-auth` and `node scripts/test-browser-ui.js`.

## Transitions

| Action | Code | Result |
|---|---|---|
| Challenge | MaglevBrowserView.onReceivedHttpAuthRequest | The active tab holds one handler and sends the request ID and site to TabWebView. While a page of another origin still runs in the tab, the challenge is refused (`HttpAuthRules.canAnswer`). An https challenge also ends the https try, so its 3 second clock cannot swap the page for the http one. |
| AskAgain | askAgain | The site's own 401 page has replaced the other page, so the same GET address loads once more and may ask. |
| Lookup | httpAuthStore.lookup | An exact match can answer once. A rejected sign-in, a storage error or a missing match opens the prompt. |
| Submit | HttpAuthDialog and answerHttpAuth | Send the answer without changing storage. |
| Accept | finishHttpAuth | Save only on request after the matching page commits or becomes a download. A redirect on the same origin moves the wait to its target (`carryHttpAuth`). A retry, error or navigation away discards the attempt. |
| Cancel | cancelHttpAuth or a null username | Cancel on dismissal, navigation, a tab change or teardown. Going to another app keeps the prompt and what was typed. Stale IDs cannot answer another request. |
| Finish | TabWebView | Retire the prompt for that ID. |
| Manage | SavedSignIns | Edit or forget one entry. An existing WebView session may last until restart. |
| Clear | BrowserData.clear, ClearHistorySheet or Clear this site's data | Clearing cookies forgets every saved sign-in. Clearing a site in a regular tab forgets every realm at that HTTPS origin. History, cache and private session cleanup leave saved sign-ins alone. |

Forgotten prevents an earlier lookup or a delayed acceptance from reusing or restoring a cleared sign-in. A new submission can opt in again.

The model represents one matching site and realm. Isolated keeps private and cleartext prompts away from storage. Reprompt prohibits automatic retries after rejection. Owned means a sign-in is never filled in or asked for on behalf of a different address: WebView names only the host and the realm, so another port, or plain http, on the same host looks the same. Once limits each handler to one decision. The browser UI tests cover multiple sites, ports and realms.

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `BrowserHttpAuth.cfg` | Refuse while another origin's page runs, then ask again over the site's 401 page. | All rules hold. |
| `AnswersAnyPage.cfg` | Answer any challenge on the host while its page loads. | `Owned` breaks: the page still on screen asks, and the saved password goes to it. |

A page of the same origin can hold a frame from another site, and that frame can still ask on the same host while the tab loads another page of the origin. The check does not see frames.

## Check on Android

1. Use a test HTTPS server with two paths protected by different Basic realms and a disposable account. Open a protected page in the browser. Cancel, reload, then enter an incorrect password. Expect a fresh prompt.
2. Enter the correct password with Save sign-in enabled. Stop and reopen the app. Visit the same page and expect it to open. Visit the other realm and expect a prompt.
3. Open Settings → Browser → Privacy and site data → Saved sign-ins. Edit one sign-in. After restarting, verify the new account. Remove it, restart and verify the prompt returns.
4. Repeat in a private tab. Check there is no save switch and no new entry in Settings. A plain HTTP challenge should warn about the connection and offer no save switch.
5. Save sign-ins at two origins. Clear only the cache and check both remain. Clear one site's data and check the other remains. Clear cookies and site data, verify Saved sign-ins is empty, then restart and check both sites prompt again.

6. With "Try https first" on, open an http:// address whose https side asks for a sign-in. Wait 10 seconds. The prompt must stay and must not warn about the connection.
7. With the prompt open, switch to another app and back. The prompt and the typed text must still be there. Then switch tabs and back: the prompt is gone.
8. Open the protected page from a link on another site, once with a server that sends a page with its 401 and once with an empty one. Expect one prompt, and Back returns to the first site.
9. Sign in with Save on at an address that redirects to its slash address. The sign-in must be in Settings.
10. Clear cookies and site data, then open the protected page without restarting. Expect a prompt on a current WebView.

These checks cover WebView authentication. The separate download engine does not receive the password.
