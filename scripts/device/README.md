# Device checks

Scripts that run against a real phone over adb. Except for the emulator-only `check-password-apps.js`, they never install, uninstall, clear data or change settings,
and they delete only the files they created.

They test `com.maglev` by default. A pull request build is `com.maglev.pr` ("Maglev PR"), which installs next to the
real app; pass `--package com.maglev.pr` to test it (`MAGLEV_PACKAGE=com.maglev.pr` for `scripts/perf/measure.sh`).
Never uninstall `com.maglev` to make room for a test build: nothing needs it.

## Default trackers

In Maglev PR, open Settings → Adding and finishing → Adding downloads → Default trackers.
Search for Custom trackers and Import from URL and verify that each result highlights the right row.
Use disposable torrents and a lab tracker. Add a public torrent, change the default and add it again.
The original default should appear only once. The new default should stay off the duplicate, a private
torrent and a torrent restored from backup. Restore the previous tracker settings after the check.

## test-link-faults.sh

Checks link downloads against `faultserver.py`, a small server on this Mac that breaks downloads on purpose.
The phone and the Mac must be on the same Wi-Fi; set `MAGLEV_HOST_IP` if `en0` is not the right address.

    scripts/device/test-link-faults.sh

For an emulator, set the serial explicitly and use the host loopback address.
The fixture listens only on the Mac's loopback interface in this mode.

    MAGLEV_HOST_IP=10.0.2.2 ANDROID_SERIAL=emulator-5554 scripts/device/test-link-faults.sh --package com.maglev.pr

Each transfer has a random filename suffix. The script checks the length and
SHA-256 before removing a new file. Each block depends on its position, so a
misplaced range changes the checksum. If the script loses track of a transfer
after Start, it stops the batch and prints the URL. Cancel any unfinished
transfer in Maglev before retrying.
The log reader excludes one-byte range probes from timing and includes retry
delays. Run its offline regression tests with
`python3 -I scripts/device/test-link-fault-stats.py`.

Each row checks a different server behavior.

- **baseline**: 4 parts land at the right offsets.
- **drop30 / short**: a part whose connection is cut, or whose body ends early, resumes from its own offset.
- **cap3-limit2**: a server that accepts 2 connections and refuses the rest with 429 (like proof.ovh.net).
  The accepted parts keep going and the refused ones wait; it fails if Maglev falls back to one connection.
- **plain / noheadrange**: servers without range support get one connection and a correct file.
- **1 MB / 9 MB**: the 8 MiB split threshold.
- **speed**: two 24 MiB files, each connection capped at 3 MiB/s. Four concurrent parts must be at least 3x faster than one.

Run it before a release; it takes a few minutes.

## test-share-handoffs.sh

Replays every known way another app hands a link to the share card, exactly as that app sends it, and checks the
card shows up. Soul Browser, for one, sends no action at all: just the link and a type. Turn "Start shared links right away" off
first; the script only opens the card and presses Back, so nothing is added.

    scripts/device/test-share-handoffs.sh

Every row must end on a card except an unreadable `maglev://` route, the only hand-off allowed to close without a
word. When a report's Copy details shows a new shape, add it as a row. Run it before a release; it takes under a minute.

## interrupted-download-server.js

A page whose menu cancels the file request it just started, for checking that the browser offers Retry. The steps and
what to expect are in [check-interrupted-download.md](check-interrupted-download.md).

    node scripts/device/interrupted-download-server.js

## http-sign-in-server.js

Two sites for checking that a page behind an HTTP sign-in asks for it when it is opened from another site. The steps and
what to expect are in [check-http-sign-in.md](check-http-sign-in.md).

    node scripts/device/http-sign-in-server.js

## check-password-apps.js

Whether the phone's password app fills in and offers to save in Maglev's browser, and hears nothing while Maglev is in
charge. Emulators only: unlike the other scripts, it installs `com.maglev.pr` and a test password app and changes settings.
Steps, and what is still open: [check-password-apps.md](check-password-apps.md).

    node scripts/device/check-password-apps.js --apk app-x86_64-release.apk

## password-page-server.js

Made-up sign-in pages (one page, two pages, sent by script, sign-up, change, frames, one that gets in the way) for checking
that Maglev sees, saves and fills in passwords. The steps and what to expect are in [check-password-page.md](check-password-page.md).

    node scripts/device/password-page-server.js

## anti-adblock-fixture.js

A made-up site (`shop.test`) and its ad server (`ads.test`) for checking the browser's blocker. Each page compares what the
blocker did to it with what blocking on and off must give and shows `BLOCKING ON`, `BLOCKING OFF` or `WRONG`; `--expected`
prints the values. The server prints a `REACHED` line for every request that got to the ad server.

Use a disposable emulator whose image allows `adb root` (Google APIs, not Google Play), with the Maglev PR build. Open the
browser once and wait until a page shows, so the lists are on the emulator. The names lead to this Mac through a WebView
flag, and the rules go into Maglev's own list, which is never downloaded again. Run this once:

```sh
export ANDROID_SERIAL=emulator-5554 app=com.maglev.pr
lists=/data/data/$app/files/browser/filters
adb root && adb wait-for-device
adb shell "echo '_ --host-resolver-rules=\"MAP *.test 10.0.2.2\" --unsafely-treat-insecure-origin-as-secure=http://shop.test:18893' > /data/local/tmp/webview-command-line"
adb shell am force-stop $app
gen=$(adb shell cat $lists/current | tr -d '\r')
node scripts/device/anti-adblock-fixture.js --rules | adb shell "cat >> $lists/$gen/lists/maglev-fixes.txt"
adb shell rm $lists/$gen/engine.bin        # Maglev builds the engine from the stored texts at its next start
node scripts/device/anti-adblock-fixture.js
```

Type `http://shop.test:18893/` in the browser and open each page from there. "Hiding after the page spent its allowance"
uses it up for 10 seconds, so wait that long before the next page. That page needs a WebView with isolated worlds
(`JS_INJECTION_IN_FRAME_AND_WORLD`); on an older one its styles are missing until it loads again. "Scriptlets on a strict page"
needs one too, and says `BLOCKING OFF` or `WRONG` without it. So do `still` on "Frames the page writes itself" and "Many blank
frames".

| Do this | Expect |
|---|---|
| Open every page | `BLOCKING ON` on each, and no `REACHED` line but `/from-blank`, `/from-written` and `/from-query`: nothing checks the sockets of blank frames the start script doesn't reach |
| Look at `addresses` on **Frames the page writes itself** | One line for each frame that loaded. `data`, `longData` and `blob` may be missing: Maglev refuses such addresses in a frame |
| On that page, read `boxed` and `nested` | The sandboxed frame hides the ads of every site too, and the frame inside the other site has `friend`, never `site` |
| On that page, read `written` and `still` | `written` was filled with `document.open()` and `write()`, and has everything `blank` has. Without `generic` the hider still watches the document that is gone. `still` may run no script: `site` and `generic`, both from the isolated world of the page around it |
| Open **Many blank frames** and wait 20 seconds | `BLOCKING ON`. A number at `left` counts the frames whose ad stayed because the tab had used its 120 questions |
| Open **Storage rules on a plain page** | `BLOCKING ON`. `kept` is `null` when the rule ran a second time, after the page's own script |
| Open **Scriptlets on a strict page** | `free` is `null`: a list may not write that value |
| Tap **Reload without blocking** on each | `BLOCKING OFF`. The ad server is reached |
| After that, open `http://friend.test:18893/frame`, then a page of the site again | `BLOCKING ON`: another site ends the exemption |
| Open `http://friend.test:18893/frame`, switch blocking off for that site, then open **Scripts, XHR and frames** of `shop.test` | `BLOCKING ON`: a page can't read which sites are in Allowed sites |
| Tap **Reload without blocking**, then `adb shell pkill -9 -f webview:sandboxed_process` and reload | `BLOCKING OFF`: a crash keeps it |
| Open `http://friend.test:18893/frame` in a new tab, go on to a page of `shop.test` in it, tap **Reload without blocking**, run the same command and tap **Reload** | The page of `shop.test` again, with `BLOCKING OFF`: not the address the tab was opened with |
| Tap **Reload without blocking**, then switch **Private browsing** on. Then the other way round | `BLOCKING ON` both times |
| Tap **Reload without blocking** on **Service worker** in a private tab, then open that page in a normal tab | `BLOCKING ON` in the normal tab. The same with the two tabs swapped |
| Open **Service worker** in a normal tab, open a private tab, and close the normal one within 20 seconds | No `REACHED` line: the worker, which asks once a second, is still checked |
| In a private tab: `adb logcat -c`, open **Scripts, XHR and frames**, then `adb logcat -d --pid=$(adb shell pidof $app) \| grep -E 'fixture-\|ads\.test'` | Nothing. In a normal tab there are `MaglevBlocked` lines with `list=maglev-fixes` and one `page error: fixture-console`, and no line has `fixture-secret` or `CONSOLE` |

To time what a blank frame costs, print the rules with `--rules --heavy` in the setup above: 3000 hiding rules and 30
scriptlets more for `shop.test`. Open `http://shop.test:18893/many?n=30`, attach `chrome://inspect` to the page, set
**Performance → CPU** to 6x slowdown and reload five times. Note the middle `ms`, tap **Reload without blocking** and do the same.
The difference divided by 30 is the cost of one frame. Compare it with that of the build before, on the same emulator. In a
recording of the page, the part of the start script is the time in `forUrl` and in the evaluated script.

To see that the pages can fail, switch **Maglev fixes** off in Filter lists: every page then says `BLOCKING OFF`.
Afterwards, take the flag and the rules off again:

```sh
adb shell rm /data/local/tmp/webview-command-line $lists/current
adb shell am force-stop $app               # the next start uses the lists that came with the app
```

## fetch-apk.sh

Downloads the APK a CI run built, for testing on a phone. It takes the unzipped arm64 artifact (one file, about a quarter
of the zip) and fetches it in 8 parallel byte ranges, because GitHub's artifact storage throttles a single connection.
Runs from before that artifact existed fall back to the `apks` zip and keep only the APK asked for.

    scripts/device/fetch-apk.sh --pr 311          # newest green CI run on the PR's head commit
    scripts/device/fetch-apk.sh --run 46301547286 --abi universal

It prints the APK's path and never installs; `adb install -r <path>` keeps the app's data. It also says which app the
APK is when the Android SDK is installed: a pull request or branch build is `com.maglev.pr` and installs next to the real
app; a build of `dev` or `main` is `com.maglev` with the release key and updates it. A pull request into `main` has no
APK to fetch, because `main` re-signs it; it says so.
