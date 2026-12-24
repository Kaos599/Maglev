# Expo removal and Compose trial: parked

This branch keeps two unfinished pieces of work in one place. Neither is ready to merge, and neither has run on a device.

- **Expo removal.** The files on this branch. Every Expo package is replaced by our own Kotlin and JavaScript; the screens stay in React Native.
- **Compose trial.** Screens rewritten in Jetpack Compose. Its branches conflict with each other, so their files are not on this branch. Their commits are in its history: `git switch -c <name> <commit>` with a commit from the table brings one back.

## Why it is parked

The gain is about 1.7 MB per APK (an estimate) and a simpler build. No gain in start time or memory was measured. In return the project would maintain its own router, storage and background jobs.

## Known problems

Found by reading the code against the Expo and React Native sources:

- Browser events reach JavaScript without their data, because the event class overrides only the old `dispatch`.
- Saved API keys are not carried over: the new secure store uses another file and key.
- Watches registered by the earlier app are not registered again at start, and the job starts a service from the background, which Android 8 and later normally refuse.
- History and stats need SQLite 3.24 for their upserts. The phone's own SQLite is older on Android 7 to 10.
- Links to a tab lose their parameters, links to an open app are ignored, and opening a second download from Settings can show the first one.
- The screens' `ErrorBoundary` exports, transitions and modal options are not used by the new router.
- `VIBRATE` is missing from the manifest, so haptics do nothing.
- Exclusive SQLite transactions share one connection with other writes.

## Commits

| Commit | Earlier branch |
|---|---|
| `6f5b0c8737b4` | feature/port-expo-to-kotlin |
| `d388c0301d78` | spike/consolidate-2 |
| `fce95d06f683` | spike/ui-build |
| `d7ead1a2057d` | spike/us-add-download |
| `6d1d5e75769c` | spike/us-add-torrent |
| `e56894daf6dd` | spike/us-assistant |
| `07e35953b8e4` | spike/us-backup |
| `4e8f248d49d5` | spike/us-bookmarks |
| `76eacbfe7e37` | spike/us-browse |
| `e3716693d964` | spike/us-choose-videos |
| `9b3f370f8b75` | spike/us-debrid-detail |
| `40952e1fe8e8` | spike/us-download-options |
| `ab347c757509` | spike/us-free-space |
| `4291246d3ac6` | spike/us-history |
| `4c3a33ac9b0b` | spike/us-network |
| `b5c0ab3a584a` | spike/us-schedule |
| `e38b6abfcf79` | spike/us-search-providers |
| `a8bd4f427206` | spike/us-settings-assistant |
| `ba08884a1fa6` | spike/us12-browser |
