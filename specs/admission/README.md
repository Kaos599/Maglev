# Free space and admission

Models the storage admission check when adding downloads or torrents (`utils/admission.ts`, Kotlin's `Admission.kt`, and `native/maglev-core/src/storage_guard.rs`).

Two 2-unit items compete for a 4-unit disk with a 1-unit reserve (`budget = diskFree - pendingNeed - Reserve`). Each item fits alone (`2 <= 3`), while admitting both overcommits the disk (`4 > 3`).

Check it:

```bash
node scripts/check-models.js specs/admission
```

## States

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> checking: BeginCheck
  checking --> admitted: CommitAdmit [Size <= budget]
  checking --> rejected: CommitAdmit [Size > budget]
  admitted --> finished: FinishDownload
```

## Rules

| Rule | In plain words |
|---|---|
| `CommittedFitsDisk` | Total remaining bytes across all admitted transfers never exceed `diskFree - Reserve`. |
| `ReservePreserved` | Completing admitted transfers never drops free space below the 200 MB (`Reserve`) buffer. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `Admission.cfg` | Serializes admission checks and counts pending torrents + link downloads in `pendingNeed`. | All rules pass in every reachable state. |
| `IgnorePendingLinks.cfg` | Omits pending link downloads from `pendingNeed`. | `CommittedFitsDisk` breaks when item `"b"` is admitted alongside `"a"`. |
| `ConcurrentAdmitRace.cfg` | Lets two adds check free space concurrently before either commits. | `CommittedFitsDisk` breaks when both commit against the same snapshot. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `BeginCheck` | `utils/admission.ts` `pendingNeedOf` + `admit`, `KT/storage/Admission.kt`. |
| `CommitAdmit` | `admit` returning `Fits`/`Tight` (`admitted`) vs `DoesntFit` (`rejected`). |
| `FinishDownload` | Completed transfer written to disk (`RS/storage_guard.rs`). |

## What the model leaves out

- **SAF staging multiplier (`stagingFactor = 2`)** and **"Download anyway"** override: left out to keep the discrete state space tiny.
