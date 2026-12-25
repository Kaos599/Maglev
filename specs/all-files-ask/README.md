# Asking for all files access

Maglev does not go ahead without Android's access to all files. A new install is asked during setup, an update over an older version when it opens, and anyone who takes the access away the next time Maglev opens. A link another app hands over meanwhile waits, and opens once the access is there.

The access can change at any time outside Maglev. The model checks that no page opens without it, that the waiting link is not lost, and that nobody is stuck on a phone that can't give it.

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
  Question --> Question: a link arrives and waits
  App --> Closed: access taken away, Android ends Maglev
  Closed --> Question: opened again
```

| Rule | What it says |
|---|---|
| `NeverWithout` | No page of the app shows while the access is off. |
| `LinkKept` | A link handed over while the access is off is never lost. |
| `NobodyLockedOut` | Where Android has no such access to give, the question is not shown. |
| `OpensAfter` | The waiting link opens only once the access is there, or can't be given. |
| `OpensByItself` | With the access, the app opens without another tap in Maglev. |
| `LinkOpens` | Once the app is open, the waiting link opens. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

| Design | What it did | Result |
|---|---|---|
| `SavedFlag.cfg` | Saved that the access was given and went by that. | `NeverWithout` breaks: the access is taken away later, and the app opens without it. |
| `MemoryOnly.cfg` | Kept the waiting link in memory. | `LinkKept` breaks: Android ends Maglev while its settings are open. |
| `TenMinutes.cfg` | Gave the waiting link the ten minutes any other shared link has. | `LinkKept` breaks: the person gives the access later than that. |
| `LockAll.cfg` | Asked everyone who lacks the access. | `NobodyLockedOut` breaks: Android 10 has no such access. |
| `ReadOnce.cfg` | Asked Android only when Maglev starts. | `OpensByItself` breaks: giving the access doesn't restart Maglev, so the question stays. |
| `AllFilesAsk.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Read` | `utils/allFilesAccess.ts`: before the first frame, on each return to the front, and when the focus comes back in split screen. The answer is `PermissionHelper.allFiles`. |
| `Shown` | `app/_layout.tsx`: `AllFilesGate` covers the app. In setup it is a step of `app/onboarding.tsx`. |
| `NoPage` | `PermissionHelper.openAllFilesSettings`, called by the button of `components/onboarding/AllFilesPage.tsx`. |
| `EndSetup` | `finish` and `saveNetwork` in `app/onboarding.tsx`. |
| `HandOver` | `QuickShareActivity.kt` and `ShareHandoff.put`, or `waitForAccess` in `app/+native-intent.tsx` for a `maglev://` link sent to Maglev itself. |
| `OpenLink` | `components/ShareHandoff.tsx` in a running app, `takeStartLink` at a start. |
| `Grant`, `Revoke` | Android's page. Android ends the app when the access is taken away, not when it is given. |
| `Open`, `Leave`, `Die` | The person or Android. |
| `TenMinutes` | Only in the rejected design. `ShareHandoff.take` sets no limit for a held link. |

What the model leaves out:

- A second link while one waits. Two plain links become one list to review; a .torrent file, or a page of Maglev that carries something, takes the place of what waits (`AccessHold.kt`).
- A link handed over while the access is on. It follows [share-handoff](../share-handoff/) and keeps its ten minutes, also when the access is taken away before it opened.
- A `maglev://` link that starts Maglev once setup is done. It stays with its page behind the question, and Android repeats it after ending Maglev.
- Settings > Updates, the one page that opens without the access, so an installed app can always be updated.
- Downloads. What a running one does without the access is [all-files-access](../all-files-access/).
- An Android update that brings the missing page. Maglev remembers "no page" for one build of Android only and asks again after it.
