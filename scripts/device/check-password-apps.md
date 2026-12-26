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

It refuses anything that isn't an emulator. It sets the emulator's password app and installs over `com.maglev.pr`. **It clears
that app's data before every check**, so nothing of one check is left for the next, and sets its choice of who is in charge.

The report folder holds the results, a screenshot of each check that did not pass, and `log.txt`: what the test app was told,
why Android asked it or not, and why a process ended. That log has the number of characters of a password, never the password.

A check fails when Maglev's process ended on the way, also when everything else in it went well, and says what Android
remembers about that very process. The processes WebView makes for Maglev end with it, and are in the same list.

What the script does about a slow, new emulator, so that a failure is about the app:

- It answers "Wait" when Android says that another app hangs, such as the emulator's home screen, and prints that. When
  Android says so about Maglev, the check fails.
- It taps a suggestion only once Android hands taps to it. Android makes the window before it draws it, and a tap in between
  lands on the page. A person can't tap what isn't there yet.
- It looks whether Android heard a tap on the suggestion, or on the "save" question of Android 8. A new Android 8 emulator lost
  both taps once: the window stayed, and the page behind it heard nothing. Only a window that is still open is tapped again, twice at
  most, and that is printed with the windows that lie there. The check passes only when the boxes are filled or the save arrives.
- It types letter by letter. `input text` sends a word as key presses at once, and some get lost.
- It stops Google's settings from being fetched during the run (Android 12 and later). Android ends every open suggestion when they arrive.
- Android 8 puts the cursor into the small sign-in box by itself, so there the suggestion can open before any tap. The script
  then goes straight to the suggestion.
- It keeps a WebView older than 116 away from the fonts of Google's services, see "Still open".
- On Android 8 a dump of the screen leaves out the "save" question, so the script finds its window and taps where the Save
  button is. The save has to reach the test app either way.

SKIP means that this image can't do it, and says why. Android 8 comes with WebView 58, and a WebView tells password apps about
a page only from 61 on. The check still runs there, and counts as soon as the test app is asked.

| Who is in charge | Check | Passes when |
|---|---|---|
| The phone's app | Fills in a page | The test app is told `localhost`, and one tap on its suggestion fills both boxes |
| | Offers to save | Android's "save" question shows after signing in with another password, and the save reaches the test app |
| | Fills in the small box | The test app is told `localhost` for a site that asks with HTTP sign-in, the sign-in works, and Maglev shows no Save switch |
| | Fills in a later small box | The same once Maglev has said which app is in charge. It says that once, and the first box is laid out anew when the line comes in |
| Maglev | A page | Tapping, typing and signing in tell the test app about no password box, and Android asks nothing |
| | The small box | The same for Maglev's own boxes |

The page is served over https from this machine with a certificate made for the run. WebView is told to accept that one key
through its [switches file](https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/commandline-flags.md),
which works on emulators only. The WebView of Android 8 is older than that switch, so there the certificate lies in Android's
own store until the run ends.

## By hand, too

- **A real password app.** Bitwarden or another one, set in Android's settings: the same three questions. A password app
  decides for itself whether it trusts the address a browser names, so a pass with the test app doesn't prove it.
- **The Passwords page.** With the page open, set another password app in Android's settings and come back: the name follows.
  Android 8 shows no name.
- **A change while a suggestion is open.** Pick Maglev, go back to the page: the suggestion is gone, and the page follows after
  its next load.

## Still open

**Android can end Maglev on a phone with an old WebView.** Before version 116 WebView opens fonts from Google's services for
every page process and [doesn't let go of them](https://chromium.googlesource.com/chromium/src/+/refs/tags/109.0.5414.123/content/public/android/java/src/org/chromium/content/browser/font/AndroidFontLookupImpl.java)
([mended in 116](https://chromium.googlesource.com/chromium/src/+/refs/tags/116.0.5845.163/content/public/android/java/src/org/chromium/content/browser/font/AndroidFontLookupImpl.java)).
When those services restart, for example after an update, Android ends every app that holds something of theirs: reason 12,
"depends on provider com.google.android.gms/.fonts.provider.FontsProvider". It was seen once on the Android 13 emulator with
WebView 109. No app can catch that, and an update of WebView ends it. The script switches those fonts off on such a WebView,
so these checks don't show it.

**A page with a frame from another address.** In Android's WebView a frame from another site, such as an advert, can be
offered the password of the page around it ([Chromium report](https://issues.chromium.org/issues/447660351), closed without a
fix). Newer WebViews name the frame's own address on each of its boxes, older ones don't, and what a password app makes of it
is up to that app. The plan is to keep password apps out of such a page, once it has been tested. Nothing is built for it yet.
