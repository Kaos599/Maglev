# Check a sign-in opened from another site

A site can answer 401 and ask for a username and password. When its address is opened from a tab that still shows
another site, Maglev refuses the first request, waits for the site's 401 page to replace the old page, loads the address
again and asks. `http-sign-in-server.js` serves both sites. The other one is a page of links.

Use a disposable Android emulator with the Maglev PR build. Record the build revision, Android version and WebView
version. The prompt warns that the connection is not secure, which is right here: the server speaks plain HTTP.

```sh
adb -s "$serial" reverse tcp:18881 tcp:18881
adb -s "$serial" reverse tcp:18882 tcp:18882
node scripts/device/http-sign-in-server.js     # prints one line per request to the protected site
```

Type `http://127.0.0.1:18881/` in the browser. WebView remembers a sign-in until the app stops, and then never asks
again. Where a row starts with "Restart", force-stop Maglev PR, open it again and type the address again.

| Do this | Expect in Maglev | Expect from the server |
|---|---|---|
| Restart. Tap **Empty 401** | One prompt within 2 seconds, with `http://127.0.0.1:18882` and "Area: Library". No tap, no reload | Two lines, both `no sign-in -> 401` |
| Type `reader` and `pass`, tap **Sign in** | "Signed in" | A line `right sign-in -> 200` |
| Press Back | The page of links | |
| Restart. Tap **Small 401, 300 ms**, then **Cancel** on the prompt, then press Back. Do this 20 times without closing the app | One prompt every time. Back returns to the links every time | Two lines each time, 40 in all |
| Tap it once more and sign in with a wrong password | The prompt comes back and says that the site rejected it. Cancel it | A line `wrong sign-in -> 401` |
| Go to the links. Tap **Empty 401** and press Back before the prompt | The page of links, and no prompt afterwards | One or two lines |
| Tap **Form to a protected page** | "No entry" and no prompt. This is a known limit | One `POST` line |

The box is a window of its own, so what keeps a password from others has to work there too. Do these on Android 7, 8, 14 and 16:

| Do this | Expect |
|---|---|
| Restart. Tap **Small 401, 300 ms**, type a password and take a screenshot (`adb -s "$serial" exec-out screencap -p`) | The box with dots. It can be pictured: no password shows |
| Tap the eye, take a screenshot | Black, or without the box. Below Android 14 `screencap` may fail instead |
| With the eye open, open the recent apps and look at the card while they are open (gesture and buttons) | Dots or an empty card, never the password. On return: dots with the eye closed, and the typed text still there unless Maglev went to the background |
| With the eye open, turn the phone, then take a screenshot | Still protected, or dots |
| Close the eye, take a screenshot. Cancel the prompt, take another | Both show the screen |
| With the eye open, type a made-up word, sign in, and type its first letters in the address bar | The keyboard doesn't suggest the word |

Write down how many of the 20 tries showed a prompt. Fewer than 20 is a failure, even once.

To see that the check can fail, run it on a build of 4388e4d77, before the fix. The empty 401 should give no prompt, and
some of the 20 tries may give none.

Saving needs https, so the server can't show it. `/slow` shows the part it can: sign in on **Slow page**, press Home at
once, and open Maglev after 15 seconds. The page says "Signed in" and there is no second prompt. The same steps against
a test HTTPS server with **Save password** on must leave the sign-in in **Settings > Browser > Passwords > Saved passwords**
([specs/browser-http-auth/README.md](../../specs/browser-http-auth/README.md), check 9).

```sh
adb -s "$serial" reverse --remove tcp:18881
adb -s "$serial" reverse --remove tcp:18882
```
