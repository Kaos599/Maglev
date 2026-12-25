# Device checks

Scripts that run against a real phone over adb. Except for the emulator-only `check-password-apps.js`, they never install, uninstall, clear data or change settings,
and they delete only the files they created.

They test `com.maglev` by default. A pull request build is `com.maglev.pr` ("Maglev PR"), which installs next to the
real app; pass `--package com.maglev.pr` to test it (`MAGLEV_PACKAGE=com.maglev.pr` for `scripts/perf/measure.sh`).
Never uninstall `com.maglev` to make room for a test build: nothing needs it.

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
