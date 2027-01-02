# Free space for a new download

Before a new download starts, Maglev checks that it fits in the free space, less the reserve it keeps free and what other downloads still have to write. The check and the add are two steps with nothing locked between them, so two downloads that each fit alone can both start. The model shows when that happens and what still holds. It takes every size as known.

The sheet alone can miss a change in free space. HTTP downloads check again under the engine lock when the size arrives. CheckInEngine.cfg covers this second check. The other configurations show what can happen with only a sheet check. What happens after a wrong start (the storage guard pauses, a resume asks for room again) is proved in [`transfer-rules/`](../transfer-rules/) (`ResumeAll.tla`), and the arithmetic is checked by `npm run test:admission` and the Rust unit tests.

Check it:

```bash
node scripts/check-models.js specs/admission
```

## States

The chart shows one download as the code is today (`Admission.cfg`).

```mermaid
stateDiagram-v2
  state "Not added" as New
  state "Sheet or card open" as Open
  state "Downloading" as Writing
  state "Storage full" as Held
  [*] --> New
  New --> Open: you open a sheet or share a link (reads free space)
  Open --> Open: you pick another size, or the sheet looks again
  Open --> New: you close it
  Open --> Writing: you tap Start (on while the check says it fits)
  Writing --> Finished: every byte is written
  Writing --> Held: free space is under the reserve
```

## Rules

| Rule | In plain words |
|---|---|
| `FreshCheckIsRight` | A check whose numbers are still current, and that knows every size, never lets a download start without room for it. |
| `ReserveLostOnlyToOldNumbers` | New downloads take free space under the reserve only after one started on numbers that had changed. |
| `StartsWithRoom` | No new download starts without room for it next to the others. Holds with the engine check. |
| `ReserveKept` | New downloads never take free space under the reserve. Holds with the engine check. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `Admission.cfg` | Today: one download from an app sheet, one from the share card. | `FreshCheckIsRight` and `ReserveLostOnlyToOldNumbers` hold. |
| `IgnorePendingLinks.cfg` | Rejected: the check leaves out what other downloads still have to write. | `FreshCheckIsRight` breaks in 4 steps: you start one download, open a second, its check sees the free space the first hasn't used yet, and it starts. |
| `ConcurrentAdmitRace.cfg` | Sheet or card alone: both downloads are added on numbers read once. That is a share card and a background add (a video or a playlist entry); a newer share card closes the older one. | `StartsWithRoom` breaks in 4 steps: both have read the numbers, one starts, then the other. |
| `SheetOldFreeSpace.cfg` | Sheet or card alone: both come from app sheets. A sheet follows what others still need, but sets it against the free space it read earlier, so every byte another download writes counts as room again. | `StartsWithRoom` breaks in 6 steps: one download runs, you open a sheet for a second that doesn't fit, the first writes on, and Start turns on. A sheet that doesn't fit reads free space again within 5 s. One that fits doesn't, so picking a larger quality later is checked against the old figure. |
| `CheckInEngine.cfg` | HTTP links check again under `Downloads::admission()` after a probe, when a queue slot opens and when a response reveals its size. These checks reuse the resume budget. | All rules hold, `StartsWithRoom` and `ReserveKept` included. |

For the pending writer count, link downloads held for lack of space have no claim until the engine checks their resume again. A torrent held by the storage guard can restart directly and still counts. A finished staged file waiting for its copy keeps its claim.

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouOpen` | App sheets: `utils/useDownloadAdmission.ts` `useFreeSpace`, also used by `app/add-torrent.tsx`. Share card: `share/QuickShareActivity.kt` `settle` and `share/QuickVideoFlow.kt` `videoResult`, both through `QuickShareAdd.lowSpace`. The background adds read the same way just before they add: `videosites/VideoJobs.kt`, `videosites/PlaylistQueue.kt`, and `EngineHost.kt` `feedFits` for feeds. |
| `Fits`, `Counted` | `utils/admission.ts` `admissionFree`, `pendingNeedOf` and `admit`; `storage/Admission.kt` `pendingNeedFromList` and `admit`. |
| `YouPick` | The size passed to `useDownloadAdmission`, or the ticked files in `app/add-torrent.tsx`. Neither reads free space again. |
| `SheetLooksAgain` | `useSpaceRecheck` (every 5 s while it doesn't fit) and `useFreeSpace` when the app or the screen comes back to the front. |
| `YouClose` | Closing the sheet or card. |
| `YouStart` | `EngineHost.kt` `addDownload` and `addTorrent`. Neither checks the reserve or what others need. |
| `DownloadWrites` | The transfer. |
| `GuardPauses` | `service/StorageHealthDriver.kt` `guardReserve` (every 15 s) with `StorageGuard.kt` `next`; the same rule in Rust is `storage_guard.rs` `next_blocked`. |
| `Rests` | Nothing: the end of the model. |

## What the model leaves out

- What follows a pause: freeing space, Resume, Try again and auto-retry. Each goes through the engine's resume check under its lock (`ResumeAll.tla` in [`transfer-rules/`](../transfer-rules/)).
- How far under the reserve the two downloads get before the guard looks. The guard looks every 15 s, and the engine keeps a 200 MB floor of its own only when a transfer starts or its size is unknown (`http_dl/rules.rs` `fits`).
- **Add anyway** on the share card, which accepts the link but cannot bypass the engine check, and **Add to queue**, which writes nothing until you start it.
- A size Maglev doesn't know. It counts as zero until the engine learns the length. If the length never arrives, the storage guard and the write floor still apply.
- **Add without asking** and a tap on **Download** before the share card has read the size: both skip the card check. The HTTP engine still checks after probing.
- Folders on another drive and the second copy a custom folder needs. They change the numbers, not the order of steps.
- Other apps filling the phone. The guard is there for that too.
