# Who is in charge of passwords

One app fills in and saves the sign-ins on a page: the phone's password app or Maglev. You can pick one at any time, and until you do, the phone's settings decide. A page has already told Android what it holds when you change your mind, and the phone's app can be set or removed while Maglev runs. The model checks that the two never ask on the same page.

Check it:

```bash
node scripts/check-models.js specs/password-owner
```

## States

```mermaid
stateDiagram-v2
  state "Page of the phone's app" as Phone
  state "Page of Maglev" as Maglev
  state "The phone's app asks" as PhoneAsks
  state "Maglev asks" as MaglevAsks
  [*] --> Phone: a page starts, the phone's app is in charge
  [*] --> Maglev: a page starts, Maglev is in charge
  Phone --> PhoneAsks: you tap a sign-in box
  Maglev --> MaglevAsks: you tap a sign-in box
  PhoneAsks --> Phone: you finish, or you pick Maglev
  MaglevAsks --> Maglev: you finish, or you pick the phone's app
  Phone --> Maglev: a page starts after you picked Maglev
  Maglev --> Phone: a page starts after you picked the phone's app
```

## Rules

| Rule | In plain words |
|---|---|
| `OneAsks` | The phone's password app and Maglev never both ask. |
| `NothingLeftOpen` | Picking the other app closes whatever is open on the page. |
| `AsPromised` | A page is in the hands of the app you picked, or, until you pick, the one the phone's settings called for when it started to load. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PasswordOwner.cfg` | A page keeps the app it was loaded with. A pick closes what is open and counts from the next page. Only a real pick is saved. | All rules hold. |
| `SwitchesNow.cfg` | Maglev followed a pick at once, while Android still had the page. | `OneAsks` breaks: a page loads for the phone's app, you pick Maglev, you tap a box, and both ask. |
| `LeavesOpen.cfg` | A pick changed the next page and touched nothing else. | `NothingLeftOpen` breaks: the phone's app has suggestions open, you pick Maglev, and they stay. |
| `KeepsDefault.cfg` | The default was saved on the first page as if you had picked it. | `AsPromised` breaks: a phone with no password app gets Maglev, you set one up in Android's settings, and Maglev never hands over. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouPick` | `app/settings/passwords.tsx` `choose` (a tap on any but the stored choice), `PasswordDesk.setCharge`, `PasswordCharge.kt` `choose`, then `MaglevBrowserView.kt` `onPasswordChargeChanged` in every open tab |
| `PageStarts` | `MaglevBrowserView.kt` `passwordPageStarted`, `PasswordCharge.kt` `now` and `PagePasswords.started` |
| `YouTapABox` | The phone's app: `MaglevBrowserView.kt` `newWebView` (`onProvideAutofillVirtualStructure`), which hands Android nothing unless the page is the phone's. Maglev: whatever it offers on a page must read `pagePasswords.inCharge`, never the setting. |
| `YouFinish` | The person fills in, saves or closes it. |
| `PhoneAppChanges` | Android's settings. No Maglev code runs. |

## What the model leaves out

- The small sign-in box (HTTP sign-in) has no page yet, so it goes by who is in charge when the site asks (`inCharge` in `onHttpAuth`). Only one box can be open, and a pick closes it.
- Android 8 and a phone that gives no answer. Both are settled by `ChargeRules` before the page starts.
- The autofill key on some keyboards, accessibility services and a password app's own keyboard. Android gives an app no way to turn those off.
