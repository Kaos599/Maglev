# When a password can be read on screen

A saved password shows after the unlock, and the eye of a password box shows what is being typed. Both have to go when Maglev's window loses the focus: the recent apps of newer Android versions keep Maglev running in its card, still "active", for as long as they are open. The page hears of the focus a moment later, the unlock takes the focus as well, and a dialog is a window of its own that the app state says nothing about. The model checks that no password stays readable in a window without the focus, and that the unlock itself costs nobody the password they asked for.

Check it:

```bash
node scripts/check-models.js specs/password-shown
```

## States

```mermaid
stateDiagram-v2
  state "Dots" as Dots
  state "The phone asks for the unlock" as Unlock
  state "The password is on its way" as Reading
  state "It is there and waits for the focus" as Ready
  state "Readable" as Shown
  [*] --> Dots
  Dots --> Shown: you open the eye of a box
  Dots --> Unlock: you tap Show on a saved password
  Unlock --> Dots: you cancel
  Unlock --> Reading: you unlock
  Reading --> Shown: it arrives and the window has the focus
  Reading --> Ready: it arrives and the window has no focus
  Ready --> Shown: the focus is back in time
  Ready --> Dots: the focus is back too late, because you went somewhere else
  Shown --> Dots: you hide it, or the window loses the focus
```

## Rules

| Rule | In plain words |
|---|---|
| `ShownOnlyInFront` | Once the page has heard what happened to the focus, a password can be read only in a window that has it. |
| `UnlockLosesNothing` | The unlock takes the focus, and that alone never drops the password you asked for. |
| `NoWaitInFront` | A password that is there shows as soon as the page knows that the focus is back. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PasswordShown.cfg` | Every window with a password tells about its own focus. A saved password that arrives without the focus waits for it, two seconds at most. | All rules hold. |
| `MainWindowOnly.cfg` | Only the main window told about its focus. | `ShownOnlyInFront` breaks: in the small sign-in box you open the eye and then the recent apps, and the password stays readable in the card. |
| `ShowsAtOnce.cfg` | Whatever happened to the focus while a password was on its way was taken for the unlock. | `ShownOnlyInFront` breaks: a password that arrives while the unlock is still closing is shown before Maglev is in front, so opening the recent apps at once can put it in the card. |
| `UnlockIsLeave.cfg` | A lost focus always ended the question. | `UnlockLosesNothing` breaks: you tap Show, the unlock opens, and what it brings is dropped. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouOpenTheEye` | `components/passwords/PasswordField.tsx` `set` |
| `YouAsk`, `YouUnlock`, `YouCancel` | `utils/passwords/useSecret.ts` `ask`; the unlock is Kotlin's (`PhoneUnlock.kt`) |
| `FocusComesBack`, `YouLeave` | Android. `PasswordBoxView.kt` `onWindowFocusChanged` tells for its own window, React Native's app state for the main one; `utils/passwords/windowFocus.ts` joins them |
| `PasswordArrives` | `utils/passwords/front.ts` `backInFront` |
| `PageHears` | `utils/passwords/front.ts` `onLeave` and `watchFocus` |
| `YouHide` | `PasswordField.tsx` `set`, `useSecret.ts` `hide` |

## What the model leaves out

- Screenshots and the picture Android keeps for the recent apps. `PasswordBoxView.kt` marks the window of a readable password as secure, the dialog's or the main one, in the same step that shows it.
- Android 10 and older, where the unlock is a screen of the phone: Maglev is in the background then, and `backInFront` waits for that to end too.
- The two seconds. The model says that a person who never left always makes them. A phone so slow that it doesn't leaves the dots, and the next tap asks again.
- What was typed. When Maglev goes to the background, the boxes are emptied as well (`HttpAuthDialog.tsx`, `passwords-entry.tsx`). When only the window loses the focus, the Edit box loses what is left of the saved password, and a password of its own stays.
