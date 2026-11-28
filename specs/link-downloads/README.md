# Link downloads

Models one HTTP/HTTPS link download across Maglev's pure Rust state machine (`native/maglev-core/src/http_dl/machine.rs`), driver lifecycle (`http_dl/driver.rs`), Android's `AutoRetryWorker`, and process death when in-memory cookies or signed tokens are wiped (`SecretsLost`).

Check it:

```bash
node scripts/check-models.js specs/link-downloads
```

## States

```mermaid
stateDiagram-v2
  [*] --> Resolving: Add
  Resolving --> Queued: ProbeOk
  Queued --> Downloading: StartDownload
  Downloading --> Verifying: AllBytes
  Verifying --> Finished: HashOk
  Resolving --> Paused: UserPause / GovBlock
  Queued --> Paused: UserPause / GovBlock
  Downloading --> Paused: UserPause / GovBlock
  Paused --> Queued: UserResume / GovClear
  Resolving --> Error: TransientError
  Downloading --> Error: TransientError
  Error --> Queued: AutoRetry / UserRetry
  Paused --> NeedsLink: ProcessDeath [needsLogin]
  Downloading --> NeedsLink: ProcessDeath [needsLogin]
  NeedsLink --> Queued: NewLink
```

## Rules

| Rule | In plain words |
|---|---|
| `SecretsLostNeedsLink` | When process death wipes in-memory cookies or signed links, an unfinished transfer moves to `needs_link` instead of staying queued or retrying blindly. |
| `UserPauseNotAutoRetried` | A download paused by the user never wakes up via `AutoRetryWorker` into `queued` or `downloading`. |
| `FinishedStaysFinished` | Once a download reaches `finished`, it never regresses to an active or error state. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `LinkDownloads.cfg` | `SecretsLost` moves login/cookie downloads to `needs_link`; `AutoRetry` runs only on `error`. | All rules pass in every reachable state. |
| `KeepRunningOnSecretsLost.cfg` | Process death leaves `needsLogin` transfers in `queued` instead of `needs_link`. | `SecretsLostNeedsLink` breaks. |
| `RetryOverwritesUserPause.cfg` | `AutoRetry` wakes `Paused(User)` transfers too. | `UserPauseNotAutoRetried` breaks. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Add`, `ProbeOk`, `StartDownload`, `AllBytes`, `HashOk` | `http_dl/machine.rs` `step()` transitions through `Resolving` → `Queued` → `Downloading` → `Verifying` → `Finished`. |
| `UserPause`, `UserResume`, `GovBlock`, `GovClear` | `http_dl/machine.rs` `PauseReason::{User, Schedule, Network, Battery, Offline}`. |
| `TransientError`, `UserRetry` | `http_dl/driver.rs` retry budget + `Event::UserRetry`. |
| `AutoRetry` | `AutoRetryWorker.kt` (schedules retries only for retryable errors). |
| `ProcessDeath`, `NewLink` | `http_dl/machine.rs` `Event::SecretsLost` → `State::NeedsLink`, `Event::NewLink`. |

## What the model leaves out

- **Governance rule tags (`effective_blocked`, "Resume anyway", `offline`)**: covered separately from `TransferRules` (marked in `handbook/feature-map.md`).
- **Stream probe / muxing specifics (`MuxFailed`, `RetryMux`, `StreamRefused`)**: follow the same outer machine lifecycle (`Verifying` → `Error(MuxFailed)`).
