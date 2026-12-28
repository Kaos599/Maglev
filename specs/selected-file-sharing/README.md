# Share selected files

Share finished files from one torrent or finished individual downloads from Transfers. If even one file becomes unavailable, keep the selection and explain why Share cannot open.

Run `node scripts/check-models.js specs/selected-file-sharing` from the repository root.

## States

```mermaid
stateDiagram-v2
  [*] --> Selecting
  Selecting --> Failed: mixed Transfers rows
  Selecting --> Checking: tap Share
  Checking --> Checking: tap again
  Checking --> Failed: invalid request, file unavailable or launch failed
  Checking --> Chooser: Android accepts all files
  Chooser --> Returned: cancel
  Returned --> Checking: retry
  Failed --> Checking: retry supported selection
  Failed --> Selecting: edit selection
  Returned --> Selecting: edit selection
```

## Rules

| Rule | In plain words |
|---|---|
| `TypeOK` | The selection, request, native records and launch counts stay within their bounds. |
| `SupportedOnly` | A torrent or job row in Transfers blocks sharing the entire selection. |
| `WholeSelection` | Grant access to exactly the selected files or none. Empty and duplicate requests never launch. |
| `FreshIdentity` | Compare the torrent index, path and length or the download ID and name with fresh records. |
| `ReadyOnly` | No selected file can be incomplete, skipped, moving, missing or unreadable at validation. |
| `OneChooser` | A second tap during the same request cannot open another chooser. |
| `CanRetry` | Failure and cancellation leave the same selection ready to retry. |

## Designs tried

| Configuration | Result and check to repeat on a phone |
|---|---|
| `SelectedFileSharing.cfg` | All rules hold in 702 reachable states. Check one and two files with a receiver that reads each URI. |
| `IgnoreMixed.cfg` | `SupportedOnly` breaks in 2 steps. Select a finished download and a torrent or job in Transfers and check that Share is unavailable. |
| `DropBlocked.cfg` | `WholeSelection` breaks in 2 steps. Make one of two files unavailable and check that the other is never sent alone. |
| `TrustSlot.cfg` | `FreshIdentity` breaks in 2 steps. Change the name or path between the tap and native lookup and check that Share stops. |
| `SkipProgress.cfg` | `ReadyOnly` breaks in 2 steps. Include an unfinished file and check that no chooser opens. |
| `DoubleTap.cfg` | `OneChooser` breaks in 3 steps. Tap twice during validation and check that only one chooser opens. |
| `ClearOnCancel.cfg` | `CanRetry` breaks in 3 steps. Cancel the chooser and retry with both files still marked. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouChangeSelection` | The selection in `app/torrent/[id].tsx` and `app/(tabs)/index.tsx`. Initial states also start with a selection. |
| `YouShare` | `components/detail/torrentFileSharing.ts` prepares the torrent request in `prepareTorrentFileShare`. The torrent screen calls `handleShareFiles`. Transfers checks its rows before `shareSelected` runs from `components/transfers/BulkBar.tsx`. |
| `YouTapAgain` | Both screen handlers check an in-flight flag before calling the engine. |
| `CheckAndLaunch` | `EngineHost.kt` handles `shareFiles` and `shareDownloads`. `storage/ShareSelection.kt` checks keys and torrent identity. `storage/FileActions.kt` opens the Android chooser. |
| `YouCancel` | Android dismisses the chooser. Neither screen needs a delivery callback. |

## What the model leaves out

Two slots cover one file, multiple files, a duplicate and a partially available selection. A job represents any unsupported Transfers row. A fresh status captures one reason to reject each file. Known failures may stop at the screen before native validation. The snapshot represents the state at validation, including changes since the tap. Only an explicit new selection replaces the marked rows between attempts. Concurrent edits, process death and provider changes after validation are outside this model.

The grant set records what Android received at launch. It says nothing about later access or delivery. Check MIME types, read permissions, moved and copied files, exact bytes, unchanged priorities and large selections separately on Android.
