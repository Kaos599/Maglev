# Asking for all files access

Maglev does not go ahead without Android's access to all files. A new install is asked during setup, an update over an older version when it opens, and anyone who takes the access away the next time Maglev opens. What other apps hand over meanwhile (files, links, pages of Maglev) waits on disk, and opens once the access is there, one page at a time and in the order it came.

The access can change at any time outside Maglev. The model checks that no page opens without it, that nothing handed over is lost, and that nobody is stuck on a phone that can't give it.

```mermaid
stateDiagram-v2
  state "Setup" as Setup
  state "Allow access to all files" as Question
  state "The app" as App
  state "Not running" as Closed
  [*] --> Setup: new install
  [*] --> Question: set up, access off
  [*] --> App: set up, access on or none to give
  Setup --> Question: setup ends, access off
  Setup --> App: setup ends, access on
  Question --> App: access given, back in Maglev
  Question --> App: the phone has no page for it
  Question --> Question: something arrives and waits behind the rest
  App --> Closed: access taken away, Android ends Maglev
  Closed --> Question: opened again
```

| Rule | What it says |
|---|---|
| `NeverWithout` | No page of the app shows while the access is off. |
| `AllKept` | Everything handed over waits on disk, has been on the screen, or the person was told there is no room. |
| `InOrder` | What waits stays in the order it came. |
| `NobodyLockedOut` | Where Android has no such access to give, the question is not shown. |
| `OpensAfter` | Nothing that waited opens while the access is off. |
| `OpensByItself` | With the access, the app opens without another tap in Maglev. |
| `AllOpen` | Once the app is open, everything that waited opens. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

| Design | What it did | Result |
|---|---|---|
| `SavedFlag.cfg` | Saved that the access was given and went by that. | `NeverWithout` breaks: the access is taken away later, and the app opens without it. |
| `MemoryOnly.cfg` | Kept what waits in memory. | `AllKept` breaks: Android ends Maglev while its settings are open. |
| `TenMinutes.cfg` | Gave what waits the ten minutes any other shared link has. | `AllKept` breaks: the person gives the access later than that. |
| `KeepsLimit.cfg` | Left a link that was not opened yet in its slot when the access was taken away. | `AllKept` breaks: its ten minutes end while the question is up. |
| `OnePlace.cfg` | Kept one waiting thing; the newer one took its place. | `AllKept` breaks: the first one is gone. |
| `TakenEarly.cfg` | Took a waiting thing off the disk when it was handed out. | `AllKept` breaks: Android can end Maglev before its page is on the screen. |
| `LockAll.cfg` | Asked everyone who lacks the access. | `NobodyLockedOut` breaks: Android 10 has no such access. |
| `ReadOnce.cfg` | Asked Android only when Maglev starts. | `OpensByItself` breaks: giving the access doesn't restart Maglev, so the question stays. |
| `AllFilesAsk.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Read` | `utils/allFilesAccess.ts`: before the first frame, whenever a screen starts, on each return to the front, and when the focus comes back in split screen. The answer is `PermissionHelper.allFiles`. |
| `Shown` | `app/_layout.tsx`: `AllFilesGate` covers the app. In setup it is a step of `app/onboarding.tsx`. |
| `NoPage` | `PermissionHelper.openAllFilesSettings`, called by the button of `components/onboarding/AllFilesPage.tsx`. |
| `EndSetup` | `finish` and `saveNetwork` in `app/onboarding.tsx`. |
| `HandOver` | `QuickShareActivity.kt` and `ShareHandoff.put`, or `waitForAccess` in `app/+native-intent.tsx` for a `maglev://` link sent to Maglev itself. The rules of the queue are `AccessHold.kt`. |
| `Share` | `ShareHandoff.put` while the access is on. |
| `Carry` | `ShareHandoff.keep`, called by `utils/allFilesAccess.ts` whenever it finds the access off; also by `put` and `take`. |
| `OpenSlot` | `components/ShareHandoff.tsx` in a running app, `takeStartLink` at a start. |
| `Take`, `Shows`, `Back` | Transfers, each time it is in front: `nextHeldRoute` and `ShareHandoff.takeHeld`. What was handed out stays first in the queue until Transfers is in front again (`AccessHold.afterShown`). |
| `Grant`, `Revoke` | Android's page. Android ends the app when the access is taken away, not when it is given. |
| `Open`, `Leave`, `Die` | The person or Android. |
| `TenMinutes` | Only in the rejected designs. The queue has no time limit. |

What the model leaves out:

- Plain links that follow each other become one list to review. The model keeps them apart.
- The room. The model's queue holds two; the real one holds twenty (`AccessHold.MAX`).
- Files shared together. They are one thing in the queue and come out one file at a time (`AccessHold.pop`).
- A link handed over while the access is on. Apart from the access being taken away, it follows [share-handoff](../share-handoff/).
- A `maglev://` link that starts Maglev once setup is done. It stays with its page behind the question, and Android repeats it after ending Maglev.
- A page that was on the screen when Maglev ended. It is still first in the queue, so it opens once more.
- Settings > Updates, the one page that opens without the access, so an installed app can always be updated.
- Downloads. What a running one does without the access is [all-files-access](../all-files-access/).
- An Android update that brings the missing page. Maglev remembers "no page" for one build of Android only and asks again after it.
