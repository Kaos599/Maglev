# Pause all during torrent preparation

Pause all keeps a torrent stopped if it was about to start after a folder import
or an explicit Restore. Two adds that both finish paused remain in the set that
Resume all can start. A manual Pause cancels an import’s pending start. A
failed Resume all keeps the row available for a retry.

```bash
node scripts/check-models.js specs/host-pause-all
```

```mermaid
stateDiagram-v2
    [*] --> Working
    Working --> Running: work finishes without Pause all
    Working --> Paused: work finishes after Pause or Pause all
    Working --> Saving: delayed ticket observes Pause all
    Saving --> Paused: add membership and release paused
    Running --> Paused: Pause all
    Paused --> Running: Resume succeeds
    Paused --> Paused: Resume fails
```

| Rule | Meaning |
|---|---|
| `PauseSurvivesCompletion` | Finishing an import or Restore does not leave the torrent running after Pause all. |
| `ResumeAllKeepsEveryMember` | Concurrent adds and failed resumes retain every outstanding row for Resume all. |
| `ManualPauseSurvives` | Finishing an import leaves a torrent paused by hand stopped. |

| Configuration | Expected result |
|---|---|
| `import.cfg`, `repair.cfg`, `tickets.cfg`, `manual.cfg`, `failed-resume.cfg` | The listed rules hold. |
| `import-old.cfg`, `repair-old.cfg` | Completion follows the original start intent and loses Pause all. |
| `tickets-old.cfg` | Each ticket saves a set it read earlier. The last save loses another ticket's key. |
| `manual-old.cfg` | A copy restarts a torrent that was paused by hand. |
| `failed-resume-old.cfg` | Resume all drops a saved key even though the engine refused to resume it. |

| Action | EngineHost.kt |
|---|---|
| `MaglevBegins` | `addLocalTorrent` starts native add or Restore and arranges any SAF import. |
| `YouPauseAll` | `pauseAllRequested` and `pauseAll` record the tap and pause visible rows. |
| `WorkFinishes` | `readTreeFilesIn` hands off import completion. The Restore branch checks for an overlapping tap. |
| `TicketGetsItsMark`, `TicketReleasesPaused` | `addLocalTorrent` publishes queue and Pause all membership before the paused ticket release. |
| `YouResumeAll`, `ResumeFails` | `resumeAll` and import completion remove membership only after the engine accepts the resume. |
| `YouPauseOne`, `YouResumeOne` | A manual Pause clears the saved start intent. Resume waits for the import gate. |

Resume all during a folder copy defers the native resume and keeps its saved
membership until that call succeeds. The model starts with active intent and
covers one Pause all tap. It omits queue marks, process death, and the native
work inside a pause or resume. Restore is modeled by its outcome after Kotlin
handles the reply. A Restore releases its ticket after Kotlin reconciles Pause all.

## Staged import and process death

`StagedImport.tla` follows the ticket, copying, checking and start decision.
The saved record includes the original tree, the next unfinished step and
whether a successful import should start. A failed save blocks normal ticket
release. Manual Resume, Resume anyway and Recheck wait for the import owner.
The owner keeps the check step on failure so a retry sees the files already
copied. Restart recovers the saved step and start intent. A manual Pause remains
in force after restart and supersedes any older bulk membership for the import. The bulk result keeps the first actionable failure and
preserves that row's membership while the other rows are tried.

The `staged-*.cfg` counterexamples exercise a bypass, a discarded check
failure, missing synchronous persistence, a lost pause and swallowed bulk
failure. The model assumes the native staged add is paused before handoff.

Pause all records a tap independently of preference writes. If it arrives
during release, the bulk worker takes the list after the handoff and reconciles
the row. A staged row has its saved start canceled while it is still gated.

## Confirming and recovering the import handoff

A prepared record has no automatic start. Only a confirmed native finish
can arm it. Restarting an unconfirmed add leaves a paused import that can
check its files. The host retires the import gate durably before asking
Rust to resume. A rejected cleanup leaves the row paused. If a later
membership write fails, the host reconciles the native pause.

A failed initial journal write releases the row paused and retains the
original import in memory. After a restart, an untracked user-paused
staging row can reconstruct a check of the files in its recorded staging
directory. Without the old tree reference, this recovery leaves the tree
alone. A late foreign-file hold yields to an explicit file choice after
the import worker releases ownership.

## Resume of a row without a record

Versions before the import record saved nothing for a staged torrent. `UntrackedResume.tla` covers its first Resume: one
saved record holds the check and the start it owes, so one tap checks the files and then starts the torrent, a Pause in
between wins, and a restart carries on (`EngineHost.checkThenResume`). A torrent whose staged files were freed after
sharing is refused before the check, because a check would find nothing and download it all again.

| Configuration | Expected result |
|---|---|
| `untracked-safe.cfg` | One tap starts it, only after its check. |
| `untracked-refuse.cfg` | Refusing until Recheck leaves the tap without effect. |
| `untracked-trust.cfg` | Starting without a check runs on files nobody checked. |
| `untracked-freed.cfg` | Checking a freed row downloads its files again. |
| `untracked-reason.cfg` | Going by the reason it stopped misses a freed row after Pause all, so Resume downloads it again. |

## Paused fallback and a tap during Resume

`TicketFallback.tla` checks that an owned ticket can be abandoned by
ticket alone after lost receipts or a failed journal rollback. Kotlin
reports failures separately from publishing the row paused. The
unfinished import stays suppressed and can be checked again.

The Pause all tap updates the epoch immediately. If it arrives during
native Resume or its membership write, the staged worker pauses the
torrent and records the row for Resume all. The model assumes Rust and
storage accept those reconciliation calls. Failed calls remain visible
as errors and the bulk worker can still pause an active row.
