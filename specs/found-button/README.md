# The Found button

The browser floats one button over the page: a download arrow with the number of files the page has. Its sign follows the files and videos you started from that page: a warning when one failed, the arrow with a line while one runs, a pause sign while one waits, a check when one has just finished. Two of these have to be remembered. The warning stays until you open the list, and the check stays a few seconds. The page, the tab and the screen change under both. The model checks that a failure you were not shown never goes quiet, and that one you were shown does not come back until it fails again, not even when you remove the download and undo that.

Check it:

```bash
node scripts/check-models.js specs/found-button
```

## States

```mermaid
stateDiagram-v2
  state "Files found, or none" as Found
  state "Downloading" as Down
  state "Paused or waiting" as Wait
  state "Finished" as Done
  state "Failed" as Failed
  [*] --> Found
  Found --> Down: you start a file of this page
  Down --> Wait: every running one is paused or queued
  Wait --> Down: one runs again
  Down --> Done: the last one finishes
  Done --> Found: a few seconds pass
  Down --> Failed: one fails
  Wait --> Failed: one fails
  Failed --> Found: you open the list
  Failed --> Down: you open the list, and another still runs
```

With several downloads the first of these that is true shows: failed, downloading, paused or waiting, finished, files found.

## Rules

| Rule | In plain words |
|---|---|
| `FailureStays` | A failure you have not opened the list on shows whenever its page is in front: after another page, another tab, a blank tab or a closed browser, and for a second failure of the same download. |
| `WarningIsNews` | A warning always stands for a failure of this run that you have not opened the list on. A failure of an earlier day never warns, and undoing a removal does not bring back one you were shown. |
| `CheckIsNews` | A check always stands for a download that finished a moment ago, never for one that was finished when Maglev opened, or one whose removal you undo. |
| `CheckEnds` | The check never stays. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `FoundButton.cfg` | One memory for all downloads, kept apart from the button, fed by every change of the download list. | All rules hold. |
| `PageForgets.cfg` | The button kept its own memory. | `FailureStays` breaks: leaving the page loses the warning. |
| `OpenedForGood.cfg` | A download whose failure was seen was not marked again. | `FailureStays` breaks: Try again fails, and nothing says so. |
| `OpensAll.cfg` | Opening one page's list cleared every page's failures. | `FailureStays` breaks for the other page. |
| `MarksOld.cfg` | The first list the app hears counted as news. | `WarningIsNews` breaks: yesterday's failures warn on the first page. |
| `StateOnly.cfg` | No memory: any failed download of the page warns. | `WarningIsNews` breaks: the warning never goes while the download is in Transfers. |
| `UndoIsNew.cfg` | A download removed in Transfers was not heard any more while Undo was up. | `WarningIsNews` breaks: Undo brings it back as a new one, and a failure you were shown warns again. |
| `CloseForgets.cfg` | Closing the browser forgot the page of every download. | `FailureStays` breaks for a video of another site's page: with the Browser tab hidden its Start closes the browser, and nothing else ties it to the page. |
| `NotListening.cfg` | The shipped design with nobody listening. | `FailureStays` breaks. This is a gap that is left: see "What the model leaves out". |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouStart` | `FoundDownload.tsx`, `StreamSheet.tsx` and `startBatch.ts`, which call `noteStarted` in `components/browser/foundButtonMarks.ts` with the page. A video of a video site, also one in another site's page, goes to `app/add-download.tsx` and maybe on to `app/download-options.tsx` with the page in front as `foundOn`, and they call it. |
| `YouRemove`, `YouUndo`, `RemovalEnds` | `removeTransfers`, `undoRemove` and `flushRemoval` in `context/EngineContext.tsx`. The button counts `downloads`, which leaves the hidden ones out, and hears `allDownloads`, which does not. |
| `YouPause`, `YouResume`, `YouRunAgain`, `Breaks`, `Finishes` | The engine. `foundPhase` in `utils/browser/foundButton.ts` turns its states into the model's. |
| `AppHears` | `components/browser/FoundWatcher.tsx`, then `hear` and `hearDownloads` |
| `YouOpenList` | `FoundWatcher.tsx` when the list opens, then `foundListOpened` and `openFound` |
| `YouChangePage` | The address `app/browser.tsx` gives the button and the watcher. Nothing is forgotten. |
| `YouCloseBrowser` | The clean-up when the last browser screen goes, in `app/browser.tsx`, then `forgetStartedPages`. It drops only what a private session noted. |
| `CheckTimesOut` | The timer in `foundButtonMarks.ts`, then `endChecks` |
| `Sign` | `foundCounts` and `foundSign`, read by `components/browser/useFoundButton.ts` |

`scripts/test-browser-transfers.js` walks every state of this model over the real functions.

## What the model leaves out

- Two changes between two lists. The list comes about once a second, and a try that fails twice in that time would be heard as one failure. A new try takes longer than that to fail again.
- Time when nobody listens. The button hears of downloads while a browser screen is there and Maglev is in front. A download that failed, was shown, and was tried again and failed again in between reads as the same failure, so it does not warn a second time (`NotListening.cfg`). One that finished in between gets its check when you come back, however long ago that was.
- Torrents. A magnet or a .torrent link of the page goes to Add torrent, and the button does not follow it.
- Playlists and posts with several files. The queue starts each file by itself later, and the app is not told which download came of it. The button follows one only when the engine saved the page in front with it.
- Android closing Maglev. The memory is not saved, so a failure from before is found in Transfers, not on the button.
- What the line shows. The percent is worked out from the list each time (`foundPercent`), and there is no line while a size is unknown.
- Private browsing. A page is remembered in memory only, and one from a private tab only until the private session ends, which closing the browser does too: `forgetStartedPages` drops it, and `noteStarted` keeps nothing for a download that was still being added then. `scripts/test-page-url-sent.js` checks both.
- Files of the page. The number comes from the list of found files, whatever the downloads do.
