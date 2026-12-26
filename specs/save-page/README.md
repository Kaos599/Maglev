# Save as PDF

**Save as PDF** in the browser's page menu hands the open page to Android's print screen, where you pick **Save as PDF** and a place for the file. Android asks the page for the PDF when it likes, so the page can close or move on while the print screen is still open. Android also doesn't always say that the print screen has closed. The model checks that none of this crashes Maglev, prints one page twice at once, saves another page than the one you picked, or leaves Save as PDF refusing for good.

Check it:

```bash
node scripts/check-models.js specs/save-page
```

## States

```mermaid
stateDiagram-v2
  state "Page loading" as Loading
  state "Page ready" as Ready
  state "Print screen starting" as Starting
  state "Print screen open" as Open
  state "Print screen open, tab on another page" as Left
  state "Print screen open, page gone" as Orphan
  state "Page gone" as Gone
  [*] --> Loading
  Loading --> Ready: it finishes, or you tap Stop
  Ready --> Starting: you tap Save as PDF
  Starting --> Open: it covers Maglev
  Open --> Open: Android asks for the PDF
  Open --> Ready: Maglev is in front again, whatever Android said
  Open --> Ready: Android closes Maglev's screen
  Open --> Left: the site moves on by itself
  Left --> Left: Android asks, Maglev answers "failed"
  Left --> Loading: Maglev is in front again
  Open --> Orphan: the tab closes or the page crashes
  Orphan --> Orphan: Android asks, Maglev answers "failed"
  Orphan --> Gone: the print screen closes
  Ready --> Gone: the tab closes
  Gone --> Loading: another page
```

## Rules

| Rule | In plain words |
|---|---|
| `OneAtATime` | One page never has two print screens. |
| `NeverStuck` | When Maglev is in front, Save as PDF is refused as "already on the print screen" only for one that is about to show. |
| `NeverCrashes` | Nothing the print screen asks brings Maglev down, also when the page has gone. |
| `NeverAnotherPage` | The file holds the page you saved, never the one the site moved on to. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SavePage.cfg` | Note the page being saved, clear it when its print screen says it finished, when Maglev's screen is in front again after it was covered, when the page goes or when the screen it opened from is gone; catch what WebView throws; answer "failed" for a page that has gone or that the tab has moved on from. | All rules hold. |
| `NoNote.cfg` | Open a print screen for every tap. | `OneAtATime` breaks: a double tap opens two. |
| `LetsItThrow.cfg` | Trust the note alone. | `NeverCrashes` breaks: Android asks again (another paper size) while WebView still writes the first PDF, and WebView throws "printing is already pending". |
| `AsksGonePage.cfg` | Pass every question on to the page. | `NeverCrashes` breaks: the tab closes under the print screen. |
| `AsksNextPage.cfg` | Stop passing questions on only when the tab goes. | `NeverAnotherPage` breaks: the site moves on to its sign-in page, and that page is saved under the first one's name. |
| `AnyCloseClears.cfg` | Let any "finished" clear the note. | `OneAtATime` breaks: a late one, for an earlier save, clears the note of the next. |
| `WaitsForFinish.cfg` | Clear the note only when Android says "finished". | `NeverStuck` breaks: Android closes the screen and never says it. |
| `MissesSilentClose.cfg` | Clear it on "finished", and when Maglev's screen is closed. | `NeverStuck` breaks: going back while the print screen still starts gives neither. |
| `FocusClears.cfg` | Clear it when Maglev's window gets the focus back. | `OneAtATime` breaks: closing the page menu gives the focus back too, before the print screen shows. |

## Actions and the code they stand for

`KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`.

| Action | Code |
|---|---|
| `PageLoads`, `NewPage` | `KT/browser/MaglevBrowserView.kt` `loading`, read by `savePage` |
| `YouSave` | `app/browser.tsx` `savePage`, then `MaglevBrowserView.savePage` and `SavePage.refusal`; the note is a `PageSave` |
| `YouCloseTheMenu` | Nothing: Maglev looks at its screen, not at the focus of its window. |
| `PrintScreenCovers`, `MaglevComesBack` | `KT/browser/SavePage.kt` `SavePageWatch`: Maglev's screen is paused, then resumed, which calls `PageSave.ended` |
| `AndroidAsksForPdf`, `AndroidAsksForLeftPage`, `AndroidAsksForGonePage` | `SavePageAdapter.onLayout` and `onWrite`, which go through `PageSave.ask` |
| `PdfWritten` | WebView does this. Its answer goes straight to Android, so Maglev never sees it. |
| `PrintScreenCloses`, `LateWord`, `OldPrintScreenCloses` | `SavePageAdapter.onFinish`, then `PageSave.ended`. Each save has its own `PageSave`, so a late word ends only its own. |
| `PrintScreenClosesSilently` | Android does this. `PrintActivity.doFinish` skips `onFinish` while it starts. |
| `PageMovesOn` | `MaglevBrowserView` `onPageStarted`, and `onReceivedError` when Maglev's error page takes over: `PageSave.pageGone` |
| `PageGoes` | `MaglevBrowserView.tearDown` |
| `AndroidClosesTheScreen` | Android does this. `SavePageWatch.onActivityDestroyed`, then `PageSave.pageGone` and `ended` |

## What the model leaves out

- What the page shows. A page can change itself, or its address with history.pushState, while the print screen is open; Android saves what it shows when it asks.
- The look of the page. It is light, with white behind it, exactly while Maglev's note is set (`MaglevBrowserView.applyLook`), so it needs no state of its own.
- Where the file goes and what Android does with it. Maglev never gets the file.
- A phone with no print screen. Nothing starts there, so no state changes.
- A print screen that Android agrees to open and then never starts. Android pauses Maglev's screen first, so coming back still ends the save.
