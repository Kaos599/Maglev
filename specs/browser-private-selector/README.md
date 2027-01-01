# Switching private browsing from Tabs

The browser has one active session. Tabs and Groups show that session's rows.
Choosing the other mode asks before closing anything. Cancel returns to the
same view. Confirming parks regular tabs in memory or ends the private session. Sign-in tabs close. App restart, history deletion or a native wipe can discard the parked tabs. A failed
reset keeps both lists hidden until a retry succeeds.

```bash
node scripts/check-models.js specs/browser-private-selector --jobs 2
```

## States

```mermaid
stateDiagram-v2
  [*] --> Restore
  Restore --> Recovering
  Recovering --> Open: cleanup succeeded
  Recovering --> Blocked: cleanup failed
  Blocked --> Recovering: retry
  Open --> Blocked: private marker unavailable
  Ask --> Blocked: private marker unavailable
  Open --> Open: Tabs or Groups
  Open --> Ask: choose the other mode
  Ask --> Open: cancel
  Ask --> Reset: confirm and close tabs
  Reset --> Failed: reset fails
  Failed --> Reset: retry
  Reset --> Ready: reset succeeds
  Ready --> Open: open fresh tabs in the new mode
```

## Rules

| Rule | In plain words |
|---|---|
| TypeOK | The selector has one mode and at most one destination. |
| OnlyCurrentRows | Both views belong to the active mode. Neither shows rows during reset or failure. |
| LinkOnlyInPrivate | A long-pressed link can open only in the confirmed private session. Cancellation or failure discards the request. |
| WaitForReset | A requested destination stays inactive until reset succeeds. |

## Designs tried

| Design | Result |
|---|---|
| BrowserPrivateSelector.cfg | All rules hold after cold start and mode changes. |
| EarlySwitch.cfg | Switching immediately on confirmation breaks WaitForReset after four steps. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| Recover, RecoveryResult | The first browser or privacy screen waits for Android to finish any old shared-jar cleanup. A retry never changes the chosen mode. |
| Refused | A private view denied its marker reports no address and cannot restore a saved document. The browser hides all views until cleanup succeeds. |
| ChangeView, Ask, Cancel | The view selector in `components/browser/TabSwitcher.tsx` and the setting in `app/settings/browser-privacy.tsx`. |
| Confirm, ResetResult, Retry | Browser session cleanup coordinated by `components/browser/PrivateModeDialog.tsx` and `utils/browser/modeChange.ts` with `prepareTabSwitch` in `components/browser/useTabs.ts`. |
| OpenDestination | The private browsing preference in `utils/prefs/browser.ts` and the new session in `utils/browser/tabStore.ts`. |

Long-pressing a web link or image in a regular tab offers **Open in private tab** on the link menu. The action checks for WebView profile support and completed cleanup before requesting the same confirmation as the tab switcher. The browser keeps the address in memory only. After a successful switch it opens the destination without the old tab’s opener, group or referrer. A later retry cannot revive a canceled or failed request. In an active private session the foreground action opens another private tab directly, including on older WebViews where the user has already accepted shared cookies. Sign-in tabs omit the action.

A blocked screen can return to Transfers without changing state. On a WebView without profiles, the last private view starts a full shared cookie and cache cleanup. Its marker stays on disk until successful cleanup. This can sign the user out of regular sites. Isolated profiles keep their own cookies. JavaScript discards the host list left by older builds without touching regular cookies.

## What the model leaves out

The owner represents all visible rows, including previews. The model assumes
a successful cleanup means the old session has ended. Actual WebView storage
isolation, persistence, Android process death and sign-in exceptions require
separate checks.
