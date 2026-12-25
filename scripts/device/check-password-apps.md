# Check password apps in the browser

One app is in charge of passwords: the phone's password app or Maglev. These checks answer three questions on an
emulator: does the phone's app fill in, does it offer to save, and does it hear nothing while Maglev is in charge.

They use a small password app of their own ([password-app](password-app/)) instead of a real one. It offers one made-up
sign-in and logs what Android told it: addresses and numbers of boxes, never what is in them. It has its own app id
(`com.maglev.testpasswords`) and its own build, and no build of Maglev reads its folder; `scripts/test-browser-contract.js`
fails if one starts to.

## Run it

On GitHub: start CI by hand on the commit (it builds Maglev PR for emulators), then the workflow **Password apps**. It runs
Android 8, 13, 14 and 16, each with normal and private tabs. Before the workflow is on `main`, push the commit to a branch
`test/password-apps` instead.

On an emulator of your own, with a `google_apis` image (the script needs `adb root`):

```sh
ANDROID_SERIAL=emulator-5554 node scripts/device/check-password-apps.js --apk <app-x86_64-release.apk>
ANDROID_SERIAL=emulator-5554 node scripts/device/check-password-apps.js --apk <app-x86_64-release.apk> --private
```

It refuses anything that isn't an emulator. It sets the emulator's password app, installs over `com.maglev.pr` and changes
that app's own choice of who is in charge. A failed check leaves a screenshot in the report folder.

| Who is in charge | Check | Passes when |
|---|---|---|
| The phone's app | Fills in a page | The test app is told `localhost`, and one tap on its suggestion fills both boxes |
| | Offers to save | Android's "save" question shows after signing in with another password, and the save reaches the test app |
| | Fills in the small box | The test app is told `localhost` for a site that asks with HTTP sign-in, the sign-in works, and Maglev shows no Save switch |
| Maglev | A page | Tapping, typing and signing in tell the test app about no password box, and Android asks nothing |
| | The small box | The same for Maglev's own boxes |

The page is served over https from this machine with a certificate made for the run. WebView is told to accept that one key
through its [switches file](https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/commandline-flags.md),
which works on emulators only.

## By hand, too

- **A real password app.** Bitwarden or another one, set in Android's settings: the same three questions. A password app
  decides for itself whether it trusts the address a browser names, so a pass with the test app doesn't prove it.
- **The Passwords page.** With the page open, set another password app in Android's settings and come back: the name follows.
  Android 8 shows no name.
- **A change while a suggestion is open.** Pick Maglev, go back to the page: the suggestion is gone, and the page follows after
  its next load.

## Still open

**A page with a frame from another address.** In Android's WebView a frame from another site, such as an advert, can be
offered the password of the page around it ([Chromium report](https://issues.chromium.org/issues/447660351), closed without a
fix). Newer WebViews name the frame's own address on each of its boxes, older ones don't, and what a password app makes of it
is up to that app. The plan is to keep password apps out of such a page, once it has been tested. Nothing is built for it yet.
