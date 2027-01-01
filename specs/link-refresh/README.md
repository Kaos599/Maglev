# Fresh links with no screen open

A video site's link runs out while a download waits or runs. Maglev reads the page again and gives the download the new link. The screen does it while the app is in front; the foreground service does it otherwise, as long as it runs for other work.

```sh
node scripts/check-models.js specs/link-refresh --jobs 2
```

## States

```mermaid
stateDiagram-v2
  [*] --> Waiting: the site refuses the link
  Waiting --> ServiceReads: due, app away, service up
  Waiting --> ScreenReads: due or your tap, app in front
  ServiceReads --> ScreenReads: your tap
  ServiceReads --> Offering: still waiting, not paused
  ServiceReads --> Waiting: no fitting link, or the service ends
  Offering --> Running: the engine takes the link
  Offering --> Waiting: refused
  ScreenReads --> Running: the engine takes the link
  ScreenReads --> Waiting: no fitting link
  Running --> Waiting: the site refuses the link
```

## Rules

| Rule | In plain words |
|---|---|
| OneOwner | The screen and the service never refresh the same download together. |
| WaitsKept | No automatic try starts before its wait has passed, also after Android closes Maglev. |
| PauseKept | The service never gives a link to a download you paused. |
| PrivateOnScreenOnly | The service never reads for a private tab's download. |
| ReadsUnderService | The service's read ends with the service. |

## Designs tried

| Design | Result |
|---|---|
| `LinkRefresh.cfg` | Ships. The try is saved before the read, one claim per download, and a last look before the link is given. |
| `RecordLate.cfg` | The try is saved when the read ends. Android closes Maglev during the read, and the next start tries again at once: WaitsKept breaks in 4 steps. |
| `NoClaim.cfg` | Nobody asks who else reads. You open the app during a read and tap Update: OneOwner breaks in 3 steps. |
| `NoRecheck.cfg` | The link is given without another look. A pause made during the read is missed: PauseKept breaks in 3 steps. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `ServiceReads` | `LinkRefresh.onServicePoll` and `refreshNext`, called from `MaglevTorrentService.onSummary`; the count and the waits are `RefreshLadder.begin` |
| `ScreenReads` | `useVideoSiteRefresh` in `components/transfers/useVideoSiteRefresh.ts`; `LinkRefresh.screenRead` with `refresh-auto:` decides |
| `YouTapUpdate` | `refreshVideoSiteDownload`, `refresh-tap:` in `LinkRefresh.screenRead`, and `LinkRefresh.screenGives` for a pasted link |
| `ServiceOffers` | the second look in `LinkRefresh.refresh` and `RefreshClaims.offer`, under one lock |
| `ServiceGivesUp`, `ServiceEnds` | the end of `refreshNext` |
| `ScreenEnds` | `RefreshClaims.answered` and `drop` |
| `BytesArrive` | `RefreshLadder.begin` compares the bytes the download holds with those at its last try |
| `ServiceStops` | `LinkRefresh.onServiceStopped`, called from `MaglevTorrentService.onDestroy` |
| `AndroidClosesMaglev` | no code; `RefreshLadder` reads the saved count at the next start |

## What the model leaves out

The limit of 12 tries an hour for one site, the hour of rest after a site says "too many", the rules that hold downloads (Wi-Fi only and the others), and which video, quality and kind fit: `LinkRefreshTest` checks the limits and the fit. A pause or a pasted link that lands while the engine is already checking the service's link is the engine's to settle (`specs/link-downloads`). A screen that goes away during a read gives up its claim after 5 minutes.
