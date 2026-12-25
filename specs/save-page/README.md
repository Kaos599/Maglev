# Save as PDF

**Save as PDF** in the browser's page menu hands the open page to Android's print screen, where you pick **Save as PDF** and a place for the file. Android asks the page for the PDF when it likes, so the page can close, or Android can close Maglev's screen, while the print screen is still open. The model checks that none of this crashes Maglev, prints one page twice at once, or leaves Save as PDF refusing for good.

Check it:

```bash
node scripts/check-models.js specs/save-page
```

## States

```mermaid
stateDiagram-v2
  state "Page loading" as Loading
  state "Page ready" as Ready
  state "Print screen open" as Open
  state "Print screen open, page gone" as Orphan
  state "Page gone" as Gone
  [*] --> Loading
  Loading --> Ready: it finishes, or you tap Stop
  Ready --> Open: you tap Save as PDF
  Open --> Open: Android asks for the PDF
  Open --> Ready: you save the file or go back
  Open --> Ready: Android closes the screen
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
| `NeverStuck` | Save as PDF is refused as "already being saved" only while the page's print screen is open. |
| `NeverCrashes` | Nothing the print screen asks brings Maglev down, also when the page has gone. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SavePage.cfg` | Note the page being saved, clear it when its print screen closes, when the page goes or when the screen it opened from is gone; catch what WebView throws; answer "failed" for a page that has gone. | All rules hold. |
| `NoNote.cfg` | Open a print screen for every tap. | `OneAtATime` breaks: a double tap opens two. |
| `LetsItThrow.cfg` | Trust the note alone. | `NeverCrashes` breaks: Android asks again (another paper size) while WebView still writes the first PDF, and WebView throws "printing is already pending". |
| `AsksGonePage.cfg` | Pass every question on to the page. | `NeverCrashes` breaks: the tab closes under the print screen. |
| `AnyCloseClears.cfg` | Let any closing print screen clear the note. | `OneAtATime` breaks: one left over from an earlier page clears the note of the next. |
| `WaitsForFinish.cfg` | Clear the note only when Android says "finished". | `NeverStuck` breaks: Android closes the screen and never says it. |

## Actions and the code they stand for

`KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`.

| Action | Code |
|---|---|
| `PageLoads` | `KT/browser/MaglevBrowserView.kt` `loading`, read by `savePage` |
| `YouSave` | `app/browser.tsx` `savePage`, then `MaglevBrowserView.savePage` and `SavePage.refusal` |
| `AndroidAsksForPdf`, `AndroidAsksForGonePage` | `KT/browser/SavePage.kt` `SavePageAdapter.onLayout` and `onWrite` |
| `PdfWritten` | WebView does this. Its answer goes straight to Android, so Maglev never sees it. |
| `PrintScreenCloses`, `OldPrintScreenCloses` | `SavePageAdapter.onFinish`, then the `saving === mine` check in `MaglevBrowserView.savePage` |
| `PageGoes` | `MaglevBrowserView.tearDown` |
| `AndroidClosesTheScreen` | Android does this. `MaglevBrowserView.savePage` looks at `isDestroyed` of the screen it opened from. |

## What the model leaves out

- What the page shows. It can change while the print screen is open; Android saves what the page shows when it asks.
- Where the file goes and what Android does with it. Maglev never gets the file.
- A phone with no print screen. Nothing starts there, so no state changes.
