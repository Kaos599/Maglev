# Asking to save, and filling in

What happens between a sign-in form in Maglev's browser and the [password store](../password-store/). `PasswordCapture.tla` follows one form until the "Save password?" bar is answered. `PasswordFill.tla` follows one tap on a name above the keyboard until the page has the password, or doesn't. What JavaScript sees of it is in [engine-boundary.md](../../handbook/engine-boundary.md#saved-passwords-browserpasswords).

```bash
node scripts/check-models.js specs/password-capture
```

## Rules

| Rule | In plain words |
|---|---|
| `NotAfterRefusal` | Nobody is asked to save a password the site has just refused. |
| `OwnAddress` | A password is saved for the address it was typed on, also when the next page is somewhere else. |
| `OnlyWhereAllowed` | No question for a private tab, plain http, a site on the never list, or text a script typed. |
| `OneAsks` | A question is open only while Maglev is in charge. |
| `NothingMissed` | A new password (sign-up, changed password) is never given up without a question. Time spent in another app, for example to read a code, doesn't count. |
| `TypedStaysHidden` | Show in the bar gives out the typed password without an unlock only while Maglev stays in front, and for two minutes of real time. |
| `SavedStaysHidden` | A saved password is shown only after an unlock. That holds too when Maglev filled it in and it comes back in a sent form: with a letter added, in another box or form, or on a later page. |
| `SamePage` | The password goes to the document and box that were tapped, or nowhere. |
| `NamedFirst` | Another address gets it only after a yes to a question that named it. |
| `NoFrames` | A frame of another address never gets it. |
| `PromptIsNotLeaving` | The unlock doesn't count as leaving the page: when nothing changed, it ends in a fill. |

A sign-in that "worked" is always a guess: the form went away and did not come back. So the bar covers nothing, saving takes a tap, and the store keeps the previous password.

## Actions and code

Saving is `SaveOffers`, filling is `FillDesk`. Both are plain Kotlin with no Android types. The browser view tells them what the page did.

| Action | Code |
|---|---|
| `TypeName` | `SaveOffers.named` |
| `Send` | `SaveOffers.sent` |
| `LetIn`, `Refuse`, `FormStays` | `SaveOffers.accepted`, `SaveOffers.refused` |
| `Go`, `MovedOn` | `SaveOffers.pageChanged`, `SaveOffers.seen` |
| `Leave`, `Return`, `TwoMinutes` | `SaveOffers.front`, `SaveOffers.expire` |
| `GetsLate`, `ShowTyped` | `SaveOffers.justTyped`, `PasswordDesk.offerShow` |
| `Fill` (capture), `Move` | `SaveOffers.filled` keeps the tab and the site until Maglev closes. `PasswordScript` `given` also marks a page that has text in a password box which nobody typed. |
| `Save`, `Never` | `SaveOffers.take`, `SaveOffers.close`, `PasswordVault.neverAdd` |
| `UndoNever` | `PasswordVault.neverRemove` |
| `Choose` | `PasswordDesk.setCharge` |
| `Drop` | `SaveOffers.clear`. Nothing for Android closing Maglev: it was in memory. |
| `Focus`, `Load` | `FillDesk.show`, `FillDesk.gone` |
| `Tap`, `SayYes` | `PasswordDesk.fill`, first `FillDesk.spot` |
| `Unlocked`, `Fill`, `Drop` (fill) | `PasswordDesk.fill`, second `FillDesk.spot`, then `Spot.fill` |

What a page does is seen by a script that runs apart from it, and by the Kotlin end of that script. Both are in `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/page/`:

| Action | Code |
|---|---|
| `TypeName`, `Send` | `PasswordScript` `deliver`, then `PasswordPage.sent` or `PageDesk.named` |
| `LetIn`, `Refuse` | `PasswordScript` `verdict` for the form and for the page after it; `PasswordPage.failed` for a page that failed or answered with an error, `PasswordPage.started` for a load the person began |
| `Go` | `PasswordPage.started` |
| `Focus`, `Load` | `PasswordPage.showBox`, `PasswordPage.closeBox` |
| `Fill` | `PasswordPage.put`, then `PasswordScript` `fill`, which looks at the box once more |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PasswordCapture.cfg` | New passwords are offered when the form is sent. Sign-ins are offered when they seem to have worked. | All rules hold. |
| `AsksEverywhere.cfg` | No check of the tab, the address or the never list. | `OnlyWhereAllowed` breaks. |
| `WaitsForSuccess.cfg` | A changed password waits for a sign that it worked. | `NothingMissed` breaks: "Password changed" can keep the form on the page. |
| `IgnoresForm.cfg` | A form that comes back counts as a success. | `NotAfterRefusal` breaks. |
| `ClockRuns.cfg` | The two minutes go on in another app. | `NothingMissed` breaks. |
| `AddressNow.cfg` | Save for the page that is open at the tap. | `OwnAddress` breaks after a redirect. |
| `ChoiceLater.cfg` | A new choice of who is in charge counts from the next page only. | `OneAsks` breaks. |
| `ShowsLater.cfg` | Show never asks, since the person typed the password. | `TypedStaysHidden` breaks: time in another app doesn't end the question, so hours later whoever has the phone can read it. |
| `ShowsFilled.cfg` | Show takes every text of a sent form for typed. | `SavedStaysHidden` breaks: fill in, change the name, send, and Show gives out the saved password without an unlock. |
| `MarksTheBox.cfg` | Only the text of the filled box counts as filled in. | `SavedStaysHidden` breaks: one more letter, or a page that copies the text to another box, and the mark is gone. |
| `PasswordFill.cfg` | Remember the document and box at the tap, compare after the unlock. | All rules hold. |
| `FillsWhatIsThere.cfg` | Fill the box that has the focus after the unlock. | `SamePage` breaks. |
| `NoQuestion.cfg` | "All passwords" fills in anywhere. | `NamedFirst` breaks. |
| `FramesToo.cfg` | A frame is part of the page. | `NoFrames` breaks. |
| `PromptEndsIt.cfg` | The unlock screen takes the focus, and that ends the fill. | `PromptIsNotLeaving` breaks: no fill ever arrives on Android 10 and older. |

## What the models leave out

- **The page's height.** The names stand below the page and make it shorter, so a page may tell that something is saved for its own address. Accepted: no name, and nothing about another site.
- **How a form is recognised.** That is the page script's work and has its own tests.
- **More than one tab.** Each tab's sign-in is its own. The second question waits for the first.
- **What the row says** when the name in the bar is corrected. The store decides new or changed at the save.
- **An own password after a fill.** Maglev can't tell when a filled one is gone from a page, so Show goes on asking there. That is one unlock too many, never one too few.
- **Password apps of the phone.** While one is in charge, none of this runs.
