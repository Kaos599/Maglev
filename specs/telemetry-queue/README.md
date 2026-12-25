# The list on its way to the screen

After every change Kotlin reads the whole list of downloads and hands it to the JavaScript thread, which draws the screen. That thread can be busy for seconds, and Expo keeps every waiting list in memory with all its rows. With 500 small files that started and finished one after the other, some 280 MB of lists waited on Android 10, more than many phones give an app. The model checks that at most one list waits, however slow the screen is, that the newest state still arrives, and that the screen never goes back to an older one.

Check it:

```bash
node scripts/check-models.js specs/telemetry-queue
```

## States

```mermaid
stateDiagram-v2
  state "No list on its way" as Free
  state "One list on its way" as Sent
  state "One on its way, a newer one held back" as Owed
  [*] --> Free
  Free --> Sent: a poll sends the list
  Sent --> Free: JavaScript took it
  Sent --> Owed: another poll
  Owed --> Owed: another poll
  Owed --> Free: JavaScript took it, a poll is asked for
  Sent --> Free: a new listener starts, a poll is asked for
  Owed --> Free: a new listener starts, a poll is asked for
```

## Rules

| Rule | In plain words |
|---|---|
| `OneOnTheWay` | However slow the screen is, at most one list sent to the present listener waits for it. |
| `NothingLost` | When everything is taken and no poll is due, the screen shows the newest state. |
| `NeverOlder` | The screen never goes back from a newer state to an older one. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `OneAtATime.cfg` | One list on its way. A poll meanwhile sends nothing and is noted. When JavaScript took the list, Kotlin reads a fresh one. | All rules hold. |
| `Unbounded.cfg` | Up to 1.7: every poll hands over its list. | `OneOnTheWay` breaks in 4 steps: two changes, each with its poll, before JavaScript gets to the first. |
| `DropsLast.cfg` | A list held back is forgotten. | `NothingLost` breaks in 5 steps: the last change came while a list was on its way, so nothing sends it. |
| `SendsOldAfter.cfg` | The newest list held back is kept and sent as it was. | `NeverOlder` breaks in 9 steps: JavaScript read the list itself meanwhile (`listTorrents`), and then gets the older one. |
| `NoNumber.cfg` | "Taken" doesn't name the list. | `OneOnTheWay` breaks in 8 steps: after a reload the old list is taken, and two new ones wait. |
| `NoReset.cfg` | A new listener changes nothing in Kotlin. | `NothingLost` breaks in 5 steps: a list nobody heard counts as on its way for good. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `DownloadChanges` | The engine. Whoever changed something calls `EngineHost.pollNow`; the poll loop runs by itself every 1 or 5 seconds. |
| `Poll` | `EngineHost.pollLocked`, which sends through `TelemetryGate.offer` |
| `JsAsks` | `listTorrents` in `MaglevNativeBridge.ts` and `EngineHost.listTorrents` |
| `JsTakes` | The `onTelemetry` listener in `MaglevNativeBridge.ts`, which answers with `telemetryTaken(seq)`; `EngineHost.telemetryTaken` and `TelemetryGate.taken` |
| `ListenerStops` | The bridge lets go of its listener, or React Native reloads. No Kotlin code runs. |
| `ListenerStarts` | `OnStartObserving("onTelemetry")` in `MaglevEngineModule.kt`, `EngineHost.telemetryListening` and `TelemetryGate.listening` |

## What the model leaves out

- The poll that comes every 1 or 5 seconds anyway. It would repair a lost change, a few seconds late, and so hide that `DropsLast` loses it.
- The background, where a list goes out at most every 5 seconds. One held back there leaves with the next poll that is due.
- A poll reads the list and hands it over in one step. In the app `listTorrents` can answer between the two, so the screen can show the older list until the next poll, as it always could.
- A new listener and Kotlin's reset are one step here. In the app Expo runs `OnStartObserving` a moment after the listener is there, on a queue of its own. A list sent in between still waits when the reset lets the next one go, so for that moment two can wait, once for each time a listener starts. A list sent before the listener holds the later ones back until then. Both end by themselves.
- Other events (`onTorrentCompleted`, `onStorageStatus`). They are small and are all sent.
