---------------------------- MODULE VideoPlaylist ----------------------------
(* Reading a YouTube playlist URL and queuing only the selected entries
   sequentially at a chosen quality, with Cancel stopping further adds. *)

CONSTANTS
  Entries,  \* example playlist items, e.g. {"v1", "v2"}
  DESIGN    \* "checked" (only selected items queued) or "queueAll" (rejected)

VARIABLES
  phase,     \* "reading", "ready", "queuing", "done" or "error"
  selected,  \* entries currently ticked by the user
  queued,    \* entries already added to the downloader
  failed,    \* entries whose per-video resolve/add failed
  cancelled  \* TRUE if the user cancelled an active batch queue

vars == <<phase, selected, queued, failed, cancelled>>

TypeOK ==
  /\ phase \in {"reading", "ready", "queuing", "done", "error"}
  /\ selected \subseteq Entries
  /\ queued \subseteq Entries
  /\ failed \subseteq Entries
  /\ cancelled \in BOOLEAN

Init ==
  /\ phase = "reading"
  /\ selected = {}
  /\ queued = {}
  /\ failed = {}
  /\ cancelled = FALSE

\* Playlist read succeeds: every entry starts ticked for convenience.
ReadOk ==
  /\ phase = "reading"
  /\ phase' = "ready"
  /\ selected' = Entries
  /\ queued' = {}
  /\ failed' = {}
  /\ cancelled' = FALSE

ReadFail ==
  /\ phase = "reading"
  /\ phase' = "error"
  /\ UNCHANGED <<selected, queued, failed, cancelled>>

\* User ticks or unticks a playlist item while reviewing the list.
ToggleEntry(e) ==
  /\ phase = "ready"
  /\ e \in Entries
  /\ selected' = IF e \in selected THEN selected \ {e} ELSE selected \cup {e}
  /\ UNCHANGED <<phase, queued, failed, cancelled>>

\* User taps Start for the checked entries.
StartQueue ==
  /\ phase = "ready"
  /\ selected # {}
  /\ phase' = "queuing"
  /\ queued' = {}
  /\ failed' = {}
  /\ cancelled' = FALSE
  /\ UNCHANGED selected

QueuePool == IF DESIGN = "queueAll" THEN Entries ELSE selected

QueueOneOk(e) ==
  /\ phase = "queuing"
  /\ e \in QueuePool \ (queued \cup failed)
  /\ queued' = queued \cup {e}
  /\ UNCHANGED <<phase, selected, failed, cancelled>>

QueueOneFail(e) ==
  /\ phase = "queuing"
  /\ e \in QueuePool \ (queued \cup failed)
  /\ failed' = failed \cup {e}
  /\ UNCHANGED <<phase, selected, failed, cancelled>>

FinishQueue ==
  /\ phase = "queuing"
  /\ QueuePool \subseteq (queued \cup failed)
  /\ phase' = "done"
  /\ UNCHANGED <<selected, queued, failed, cancelled>>

CancelQueue ==
  /\ phase = "queuing"
  /\ cancelled' = TRUE
  /\ phase' = "done"
  /\ UNCHANGED <<selected, queued, failed>>

NewLink ==
  /\ phase \in {"ready", "done", "error"}
  /\ phase' = "reading"
  /\ selected' = {}
  /\ queued' = {}
  /\ failed' = {}
  /\ cancelled' = FALSE

Next ==
  \/ ReadOk
  \/ ReadFail
  \/ \E e \in Entries : ToggleEntry(e) \/ QueueOneOk(e) \/ QueueOneFail(e)
  \/ StartQueue
  \/ FinishQueue
  \/ CancelQueue
  \/ NewLink

Spec == Init /\ [][Next]_vars

\* Rules.

\* An unticked item is never added to the downloader.
OnlySelectedQueued == queued \subseteq selected

\* One entry never ends up counted as both added and failed.
DisjointOutcomes == queued \cap failed = {}

\* Cancelling immediately ends the queuing phase so no further items are added.
CancelStopsQueuing == cancelled => phase # "queuing"

\* Finishing an uncancelled batch leaves every ticked entry accounted for.
DoneAccountsForSelected == (phase = "done" /\ ~cancelled) => selected \subseteq (queued \cup failed)
=============================================================================
