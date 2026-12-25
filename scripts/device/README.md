# Device checks

Scripts that run against a real phone over adb. They never install, uninstall, clear data or change settings,
and they delete only the files they created.

They test `com.maglev` by default. A pull request build is `com.maglev.pr` ("Maglev PR"), which installs next to the
real app; pass `--package com.maglev.pr` to test it (`MAGLEV_PACKAGE=com.maglev.pr` for `scripts/perf/measure.sh`).
Never uninstall `com.maglev` to make room for a test build: nothing needs it.

## Android 11 and newer: all files access

Maglev 1.8 does not go on without it. These scripts change no settings, so turn it on for the app you test before you
run them, on the page Maglev shows.

## lane/lane.py

The scenarios GitHub's emulators run (workflow **E2E**). It refuses a real phone. It gives all files access after
every install and every clearing of data (`appops set <package> MANAGE_EXTERNAL_STORAGE allow`), in one place,
`Phone.all_files`.

Scenario `1c` measures the space a download into a picked folder takes. With `old_run_id` it also has the old build save
torrents twice, updates, gives the access and checks by hash that each goes on from its saved copy. It kills Maglev in
the middle, and one torrent whose saved copy was changed has to keep both.

Scenario `aq` is the one that leaves it off: a fresh install, a shared link while it is off, the access taken away with
downloads running, the update from 1.7 (needs `old_run_id`), and pictures of the page. Each case fails on a crash or a
hang. What Android leaves running after it ends Maglev is only written down, in `aq-after-the-end.txt`. On Android 10
and older it proves the page never shows.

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
