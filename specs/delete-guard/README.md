# Deleting files in two taps

Deleting downloaded files asks twice: "Delete files", then a button that names the size ("Delete 2.9 GB"). The main button always sits in the same place, so both red buttons do too, and the second tap of a quick double tap would delete for good. The red button ignores a finger that comes down in the first half second after it appears or changes.

Check it:

```bash
node scripts/check-models.js specs/delete-guard
```

## States

```mermaid
stateDiagram-v2
  state "Delete files?" as Ask
  state "Delete 2.9 GB?" as Confirm
  state "Sliding out" as Leaving
  [*] --> Closed
  Closed --> Ask: you open the sheet
  Ask --> Confirm: you tap Delete files
  Confirm --> Leaving: you tap Delete 2.9 GB
  Ask --> Leaving: Cancel, Back or Keep files
  Confirm --> Leaving: Cancel or Back
  Leaving --> Closed: the sheet is gone
```

## Rules

| Rule | In plain words |
|---|---|
| `NoBlindDelete` | Files are deleted only by a tap aimed at the second button, never by one aimed at what was there before. |
| `AimedTapWorks` | A tap aimed at the button on screen always counts. TalkBack and switch users never wait. |
| `AsksTwice` | The second question only comes after the first was answered, each time the sheet opens. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `DeleteGuard.cfg` | A finger that comes down within half a second after the step changed is ignored. A TalkBack, switch or keyboard press is not held back. | All rules hold. |
| `NoGuard.cfg` | Both buttons in one place, no wait. | `NoBlindDelete` breaks: a double tap deletes the files. |
| `AtRelease.cfg` | Looks at when the finger lifts, not when it came down. | `NoBlindDelete` breaks: a second tap that rests a little too long deletes. |
| `Everyone.cfg` | The wait also holds back TalkBack and switch users. | `AimedTapWorks` breaks. |
| `ByLabel.cfg` | The wait starts again when the label changes. | `AimedTapWorks` breaks: a transfer that still downloads changes the size every second. |
| `ResetsAtClose.cfg` | The sheet goes back to the first question while it slides out, and still takes taps. | `AsksTwice` breaks: a tap then makes the next sheet open on the second question. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Open`, `Leave`, `Gone` | `components/transfers/DeleteSheet.tsx` `DeleteSheet`: the step goes back to the first question when the sheet opens, and nothing on a closing sheet can be pressed |
| `FingerDown`, `FingerUp` | `components/ui/Button.tsx` with `guardKey`: `onPressIn` notes a finger that came too soon, `onPress` drops it (`tooSoon` in `components/ui/pressGuard.ts`) |
| `Tick` | `GUARD_MS` in `components/ui/pressGuard.ts` |
| `ReaderFinds` | TalkBack, a switch or a keyboard: the press arrives as a click with no touch, which `fromTouch` tells apart |
| `SizeChanges` | The size in the label of `DeleteSheet`. `guardKey` is the step, not the label |

## What the model leaves out

- **How long people need.** The model takes it that half a second is enough to see a new step. Nobody measured that for this sheet.
- **The deletion itself.** See [`torrent-removal`](../torrent-removal/).
- **Other buttons with the same wait** (Restore from a backup). They have one step and the same button code.
