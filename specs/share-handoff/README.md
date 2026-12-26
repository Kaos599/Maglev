# Share hand-off

The code this model maps to lands with pull request #232 (`fix/1.0.1-share-handoff`). Until that merges, the files and functions named below are on that branch, not on `dev`.

How a link reaches the right screen. A link can come from a share, from a magnet or `.torrent` opened in another app, or from a tap on one of Maglev's own notifications or its Quick Settings tile. The model checks that it lands on the right screen even when Android closes Maglev, rebuilds its task from Recents, or installs an update in between.

The trouble starts with how Android treats a start intent. It keeps the intent that started a task and hands it to the app again every time it rebuilds that task. In Maglev 1.0 a shared link was the start intent. So a link you had already added came back later, when you opened Maglev from its icon after Android had closed it.

The fix keeps every link in a one-shot store (`ShareHandoff.kt`). Maglev reads the store once and then it is empty. The app itself always starts from the plain launcher intent.

Check it:

```bash
node scripts/check-models.js specs/share-handoff
```

## States

The chart shows the design that shipped (`AllStore.cfg`).

```mermaid
stateDiagram-v2
  state "In the background" as Background
  state "Swiped away, still downloading" as SwipedAway
  state "Maglev on screen" as Open

  [*] --> Closed
  Closed --> Opening: you share, open a magnet, tap a notification or the icon
  Background --> Opening: the same
  SwipedAway --> Opening: the same
  Opening --> Closed: Android closes Maglev
  Opening --> Open: Maglev opens and empties the store

  state Open {
    state pick <<choice>>
    state "Add screen for that link" as Add
    state "The notification's page" as Page
    state "Transfers, or the screen you left" as Last
    [*] --> pick
    pick --> Add: a link or magnet was waiting
    pick --> Page: a notification tap was waiting
    pick --> Last: nothing was waiting
    Add --> Last: you press Start or Back
  }

  Open --> Background: you go home
  Background --> Closed: Android closes Maglev, or Maglev updates
  Background --> SwipedAway: you swipe Maglev away [a download is running]
  Background --> Closed: you swipe Maglev away [nothing is downloading]
  SwipedAway --> Closed: Android closes Maglev, or Maglev updates
```

"The same" means every way into Maglev listed on the arrow from Closed. The chart leaves out an update while Maglev is already closed, which changes nothing on screen but makes the What's New card due.

## Rules

Each rule is an invariant in `ShareHandoff.tla`. TLC checks it in every state it can reach.

| Rule | In plain words |
|---|---|
| `NoStaleLink` | A link or magnet you already finished never opens its Add screen again. |
| `LatestShown` | When Maglev is on screen, it shows the newest thing you opened. |
| `NoCardOverShare` | The What's New card never opens on top of a link you shared. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

Each design is a `.cfg` that sets `DESIGN`. The rejected ones stay, with the rule they break, so `check-models.js` keeps proving why they were rejected.

| Design | What it did | Result |
|---|---|---|
| `StartIntent.cfg` | Maglev 1.0. Each link is the start intent of the task. | `LatestShown` breaks in 6 steps: you share link a, Android closes Maglev before it opens, you share link b, Android closes it again, you tap the icon. Android rebuilds the task from its first intent and Maglev shows a, not b. With `LatestShown` taken out of the cfg, `NoStaleLink` breaks in 7 steps: you share a link and press Start, go home, Android closes Maglev, you tap the icon, and the same Add screen opens again. |
| `OnceAll.cfg` | Shares and magnets go through the store. A real start URL counts as newer and drops whatever waits in the store. | `LatestShown` breaks in 4 steps: you tap a notification, Android closes Maglev, you share a link. Android rebuilds the task from the notification's intent, that start URL drops the share, and Maglev shows the notification's page. |
| `StoreWins.cfg` | As above, but at a fresh start a waiting link wins over the start URL. | `LatestShown` breaks in 4 steps: you share a link, Android closes Maglev before it opens, you tap a notification. The old share wins and the notification's page never shows. |
| `AllStore.cfg` | Notification and tile taps go through the store too, so nothing but the launcher ever starts the task. | All rules hold in all 872 reachable states. |

The last two failures have the same cause. While the store and the start intent both carry links, one of them can be older than the other, and no rule for picking one is always right. Sending every link through the store leaves one source, and the newest entry replaces the older one.

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouShare` | `QuickShareActivity.kt` `launchApp`: puts the link in the store with `ShareHandoff.put` and starts the app from the launcher intent. |
| `YouOpenAMagnet` | `plugins/withShareIntents.js` sends magnet and `.torrent` VIEW intents to `QuickShareActivity`, so they take the same path as a share. |
| `YouTapANotification` | `Notifications.kt` `contentIntent`, `WatchNotifier.kt` `link`, `UpdateNotices.kt` `aboutIntent` and `MaglevTileService.kt` all build `ShareHandoff.routeIntent`. `QuickShareActivity` accepts only routes that pass `ShareHandoff.allowedRoute`. |
| `MaglevOpens`, fresh start | `app/+native-intent.tsx` `redirectSystemPath` with `initial`: calls `takeStartLink` (`utils/shareHandoff.ts`), which calls `ShareHandoff.take(startUp = true)`. A stored entry wins over the start URL. |
| `MaglevOpens`, back to the front | `components/ShareHandoff.tsx` calls `takeSharedLink` on mount and whenever the app becomes active. A link that arrives through `Linking` while the app runs is newer, so `dropPendingShare` empties the store. |
| `MaglevOpens`, the What's New card | `components/HighlightSheet.tsx` `usePlainLaunch`: a launch that took a link from the store (`sharedLaunchFlag`) is not a plain launch, so the card waits. |
| `YouFinish` | Start or Back on `app/add-download.tsx` and `app/add-torrent.tsx`. |
| `YouTapIcon`, `YouGoHome`, `AndroidKillsMaglev`, `YouSwipeAway`, `MaglevUpdates` | Android does these. No Maglev code runs; they are what the code has to survive. |

## A link that arrives while an add screen closes

`ClosingScreen.tla` is a second, smaller model. You press Start, the add runs, and the add screen closes itself. The router does what it is asked in order, a moment later: "show this link" reuses the open add screen for a link of the same kind and puts another kind on top. A close asked right behind it takes the new link's screen away.

| Rule | In plain words |
|---|---|
| `NoLinkLost` | The link handed over last is on screen or on its way there, until you press Start for it. |
| `NoLeftover` | No add screen stays behind for a link whose add has ended. |

| Design | What it did | Result |
|---|---|---|
| `ClosingAtOnce.cfg` | Up to Maglev 1.7. The screen asks to be closed as soon as its add has ended, if it still shows that link. | `NoLinkLost` breaks in 5 steps: you press Start for a, another app hands b over, the add of a ends and asks for the close, the router shows b on the same screen, the router closes it. |
| `ClosingAfterLink.cfg` | While a link is on its way the screen waits, then looks again: it stays if it shows another link, goes from under another screen, and closes otherwise. | All rules hold. |

| Action | Code |
|---|---|
| `YouPressStart`, `AddEnds` | `start` and `startSite` in `app/add-download.tsx`, `start` in `components/browser/StreamSheet.tsx` (closes through `onStarted`), the add handlers of `app/download-options.tsx`, `app/add-torrent.tsx` (`doAdd`, `startNow` once its add is out, `sendDebrid`), `app/add-links.tsx` and `app/choose-videos.tsx`. All of them close through `utils/useLeaveScreen.ts`. |
| `AnotherAppSendsLink` | `redirectSystemPath` in `app/+native-intent.tsx` and `takeSharedLink` in `utils/shareHandoff.ts` count the link in `utils/linkArrivals.ts` before the router hears of it. |
| `RouterDoesNext` | The router's own queue. No Maglev code runs. |

The code learns from the router's `unstable_useIsNavigating` that a link waits in the line, and from the count that one is about to. When the router is done, the links that were counted when it began have landed. A link that never reaches the router holds the screen for one second, and a router that never gets done for five; the model has no clock and covers neither.

Left out as well: Back, an add that fails (the screen stays, or the app's notice says so when another link has the screen), the wait before Start now sends its add, the same link handed over again, and a `.torrent` picked again. `scripts/test-share-while-adding.js` runs the real screens, with Back, failed adds and the same link.

## What the model leaves out

- A stored entry older than ten minutes is dropped (`ShareHandoff.MAX_AGE_MS`). While Maglev is already open the limit is one minute, except for a link the app saw while the downloader was still starting: that one waits for the start (`specs/startup-restore/LongStart.tla`). The model has no clock.
- Before onboarding is done, start-up leaves the store alone and the main screens take it later.
- Several `.torrent` files shared at once travel as one packed link. The model treats them as one link.
- The trusted-link mark for video sites travels with the stored entry and is not modelled.
- The constants are two links, one magnet and one notification route. That is enough for a newer link to meet an older one of each kind. TLC has not checked larger sets.

## On a phone

Each counterexample above is also a sequence to try on a phone with the shipped build. To play "Android closes Maglev", go home and run `adb shell am kill com.maglev` (it only closes an app that is in the background).

The `NoStaleLink` path from `StartIntent.cfg` is the bug users saw in 1.0, and it is easy to repeat:

1. Share a link to Maglev and choose Open in Maglev.
2. Press Start on the Add screen.
3. Go home, then run `adb shell am kill com.maglev`.
4. Tap the Maglev icon. Maglev must open on Transfers, not on the Add screen for the same link.

The shortest `OnceAll` path has Android close Maglev while it is still starting. A longer path breaks the same rule and works on a phone:

1. Tap a Maglev notification, so Maglev opens on its page.
2. Go home, then run `adb shell am kill com.maglev`.
3. Share a link to Maglev and choose Open in Maglev. The Add screen for that link must open, not the notification's page.

The `StoreWins` path needs Android to close Maglev in the moment between the card and the app's first screen. A phone can't do that on cue, which is why the model found it and testing did not.

### Local torrent recovery

LocalTorrent covers a file URI or cached copy and a responsive parser. The
modes are Download, Add to queue, add without a card and Open in Maglev. It
includes a missing cache copy, dismissal before the result, a grant-free
recovery request, a failed store write that leaves the card visible for a
retry, and the retained queue choice. The replacement cannot be
added without the explicit choice modelled by ChooseReplacement. Localize
abstracts the worker's open check and routing; Resolve abstracts parsing.
AssumeReadable reproduces the old failure. The model assumes access stays
stable after the final check; duplicate detection and engine availability are
outside its bounds.

PendingHandoff separates removal of the previous entry, replacement, restart
and taking. A failed removal leaves the previous durable entry possible; a
confirmed removal prevents its return after restart even if replacement fails.
A take returns the entry only after its own removal succeeds; a later take can
retry a failed removal in the same process. It abstracts
storage commits as either confirmed or failed without proving disk hardware.

If even the first removal fails, the new share was never accepted. Keep
the card open for retry and suppress reads in that process. After a restart
only the last durable, unexpired entry can still be delivered, and only if
its removal succeeds. Never report the failed replacement as saved.
