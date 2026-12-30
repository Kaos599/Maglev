# Auto connection recommendation

New installs use Auto from the start. Existing installs retain the previous default or their selected count. Their first eligible Add a link screen can offer Auto once, even if multiple screens mount together.

```sh
node scripts/check-models.js specs/auto-parts-upgrade --jobs 2
node scripts/test-auto-parts-upgrade.js
```

## States

```mermaid
stateDiagram-v2
  [*] --> Pending: upgrade
  [*] --> Done: fresh install
  Pending --> Pending: ineligible file
  Pending --> Done: already using Auto
  Pending --> Shown: claim recorded on this phone
  Shown --> Done: choose Auto, keep manual, dismiss or leave
```

## Rules

| Rule | In plain words |
|---|---|
| Once | A second offer cannot appear after the first one. |
| OnlyManual | Only eligible transfers with a manual default can show the dialog. |

## Designs tried

| Design | Result |
|---|---|
| AutoPartsUpgrade.cfg | The marker is recorded before display. |
| ForgetClaim.cfg | Claiming, dismissing and claiming again violates Once in three steps. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| ReadyFile | `app/add-download.tsx` and `components/add/AutoPartsDialog.tsx` check the foreground, known space, duplicates, private status, manual overrides and whether the server permits splitting. |
| Claim | `utils/prefs/autoPartsUpgrade.ts` checks prior onboarding and records the offer in local storage. Failure leaves the existing setting unchanged. |
| Dismiss | Keep, Back and leaving the screen preserve the current preference. |
| UseAuto | The dialog updates the default in `utils/prefs/linkDownloads.ts`. |

## What the model leaves out

Eligibility is a single input to the model. The JavaScript checks exercise individual screen conditions, stored settings, focus changes and the choice buttons. The model does not predict transfer speed or perform a network request.
