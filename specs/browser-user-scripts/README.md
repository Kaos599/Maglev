# Site-specific user scripts

You can paste a small JavaScript script under **Settings → Browser → User scripts**, choose which sites it can run on, and enable it after reviewing it. New scripts, edited scripts, and scripts restored from a backup start disabled, survive app restarts, and run only on matching `http://` or `https://` pages when the page finishes loading.

Check it:

```bash
node scripts/check-models.js specs/browser-user-scripts
```

## States

```mermaid
stateDiagram-v2
  state "Not saved" as New
  state "Saved, disabled" as Disabled
  state "Saved, enabled" as Enabled
  state "Loaded in browser" as Live
  [*] --> New
  New --> Disabled: you add a script and choose sites
  Disabled --> Enabled: you review and enable it
  Enabled --> Disabled: you disable it
  Enabled --> Live: Maglev starts or updates live view
  Disabled --> New: you remove it
  Enabled --> New: you remove it
  Live --> Enabled: Android closes Maglev
  Enabled --> Live: you reopen Maglev
```

## Rules

| Rule | In plain words |
|---|---|
| `DisabledNeverRuns` | A script that is disabled or removed never runs on later page loads. |
| `OnlyReviewedRuns` | A newly added script saves disabled and never runs until you enable it. |
| `NonMatchingNeverRuns` | A script runs only on matching web pages; pages outside its site list and non-web pages never run it. |
| `SavedSurvivesRestart` | Saved scripts, their chosen sites, and their enabled state survive an app restart and reach the browser view. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `UserScripts.cfg` | New scripts save disabled; only enabled scripts reach the browser; `onPageFinished` runs scripts whose site list matches the page host. | All rules hold in all 1,100 reachable states. |
| `AutoEnables.cfg` | New scripts save already enabled without review. | `OnlyReviewedRuns` breaks in 2 steps: you add a script, open a matching page, and it runs unreviewed. |
| `RunsWithoutMatch.cfg` | Enabled scripts run on any loaded page without checking its site list. | `NonMatchingNeverRuns` breaks in 3 steps: you add and enable a script for one site, open another site, and it runs there. |
| `ForgetsEnabled.cfg` | Enabled state stays only in memory and resets when Android closes Maglev. | `SavedSurvivesRestart` breaks in 3 steps: you add and enable a script, Android closes Maglev, and the enabled state is lost. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouAddScript` | `app/settings/browser-user-scripts.tsx` `handleSave` → `utils/browser/userScripts.ts` `addUserScript` (always saves `enabled: false`) |
| `YouEnableScript`, `YouDisableScript` | `app/settings/browser-user-scripts.tsx` / `components/settings/UserScriptSheets.tsx` → `utils/browser/userScripts.ts` `setUserScriptEnabled` |
| `YouEditSites` | `app/settings/browser-user-scripts.tsx` `handleSave` → `utils/browser/userScripts.ts` `updateUserScript` |
| `YouRemoveScript` | `app/settings/browser-user-scripts.tsx` `handleRemove` → `utils/browser/userScripts.ts` `removeUserScript` |
| `PageLoads` | `app/browser.tsx` (`activeScriptsFrom`) → `TabWebView.tsx` → `MaglevBrowser.tsx` → `MaglevBrowserView.kt` `runUserScripts` (`UserScriptRules.matching`) in `onPageFinished` |
| `YouOpenMaglev` | `utils/browser/userScripts.ts` `listUserScripts` reads `maglev.browser.userScripts.v1` from `kvGet` on first use |
| `AndroidKillsMaglev` | Android closes the process; `expo-sqlite` kv-store keeps `maglev.browser.userScripts.v1` on disk |

## What the model leaves out

- **Subdomain label-boundary rules and URL parsing.** Checked by unit tests in `scripts/test-browser-ui.js` and `UserScriptRulesTest.kt` (matching `example.com` and `sub.example.com`, rejecting `notexample.com`, wildcards, and non-web schemes).
- **Backup and undo.** Handled by `utils/backup/` (`mergeUserScripts`, which imports restored scripts disabled) and `restoreUserScript`, which keep the same `UserScript` validation rules.
