# HTTP sign-in in a browser tab

A site can ask for a username and password before it shows a page. Maglev can remember a sign-in on this phone for the same HTTPS origin and realm. A private tab or an HTTP page always asks and cannot save.

Run `npm run models -- specs/browser-http-auth` and `node scripts/test-browser-ui.js`.

## Transitions

| Action | Code | Result |
|---|---|---|
| Challenge | MaglevBrowserView.onReceivedHttpAuthRequest | The active tab holds one handler and sends the request ID and site to TabWebView. |
| Lookup | httpAuthStore.lookup | An exact match can answer once. A rejected sign-in, a storage error or a missing match opens the prompt. |
| Submit | HttpAuthDialog and answerHttpAuth | Send the answer without changing storage. |
| Accept | finishHttpAuth | Save only on request after the matching page commits or becomes a download. A retry, error or navigation away discards the attempt. |
| Cancel | cancelHttpAuth or a null username | Cancel on dismissal, navigation, a tab change or teardown. Stale IDs cannot answer another request. |
| Finish | TabWebView | Retire the prompt for that ID. |
| Manage | SavedSignIns | Edit or forget one entry. An existing WebView session may last until restart. |
| Clear | ClearHistorySheet or Clear this site's data | Clearing cookies forgets every saved sign-in. Clearing a site in a regular tab forgets every realm at that HTTPS origin. History, cache and private session cleanup leave saved sign-ins alone. |

Forgotten prevents an earlier lookup or a delayed acceptance from reusing or restoring a cleared sign-in. A new submission can opt in again.

The model represents one matching site and realm. Isolated keeps private and cleartext prompts away from storage. Reprompt prohibits automatic retries after rejection. Once limits each handler to one decision. The browser UI tests cover multiple sites, ports and realms.

## Check on Android

1. Use a test HTTPS server with two paths protected by different Basic realms and a disposable account. Open a protected page in the browser. Cancel, reload, then enter an incorrect password. Expect a fresh prompt.
2. Enter the correct password with Save sign-in enabled. Stop and reopen the app. Visit the same page and expect it to open. Visit the other realm and expect a prompt.
3. Open Settings → Browser → Privacy and site data → Saved sign-ins. Edit one sign-in. After restarting, verify the new account. Remove it, restart and verify the prompt returns.
4. Repeat in a private tab. Check there is no save switch and no new entry in Settings. A plain HTTP challenge should warn about the connection and offer no save switch.
5. Save sign-ins at two origins. Clear only the cache and check both remain. Clear one site's data and check the other remains. Clear cookies and site data, verify Saved sign-ins is empty, then restart and check both sites prompt again.

These checks cover WebView authentication. The separate download engine does not receive the password.
