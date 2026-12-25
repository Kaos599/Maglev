--------------------------- MODULE Admission ---------------------------
(* Models free-space admission checks when adding downloads or torrents:
     - utils/admission.ts (pendingNeedOf, admit)
     - modules/.../storage/Admission.kt (synchronized Admission.check)
     - native/maglev-core/src/storage_guard.rs (disk reserve checks)

   Two 2-unit transfers compete for a 4-unit disk with a 1-unit system reserve
   (effective budget = 3 units): one fits cleanly, but admitting both at once
   overcommits the disk unless admission checks pending link downloads and
   serializes concurrent checks. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "shipped", "ignorePendingLinks", or "concurrentRace"

Items     == {"a", "b"}
TotalDisk == 4
Reserve   == 1
Size      == 2

VARIABLES
  status,      \* [Items -> {"idle", "checking", "admitted", "rejected", "finished"}]
  seenBudget,  \* [Items -> 0..TotalDisk] budget read at BeginCheck
  diskFree     \* remaining free units on disk (0..TotalDisk)

vars == <<status, seenBudget, diskFree>>

TypeOK ==
  /\ status \in [Items -> {"idle", "checking", "admitted", "rejected", "finished"}]
  /\ seenBudget \in [Items -> 0..TotalDisk]
  /\ diskFree \in 0..TotalDisk

SafeSub(a, b) == IF a > b THEN a - b ELSE 0

\* Bytes still to be written by admitted items. In "ignorePendingLinks", item "a"
\* (standing for an already-queued link download) is omitted from pendingNeed.
PendingNeedOf(s) ==
  IF DESIGN = "ignorePendingLinks" THEN
    (IF s["b"] = "admitted" THEN Size ELSE 0)
  ELSE
    (IF s["a"] = "admitted" THEN Size ELSE 0) + (IF s["b"] = "admitted" THEN Size ELSE 0)

\* Start admission check: in "shipped", Admission is serialized (no second check
\* starts while another check is in flight). In "concurrentRace", both read the
\* same budget before either commits.
BeginCheck(i) ==
  /\ status[i] = "idle"
  /\ (DESIGN = "concurrentRace" \/ \A j \in Items : status[j] /= "checking")
  /\ seenBudget' = [seenBudget EXCEPT ![i] = SafeSub(diskFree, PendingNeedOf(status) + Reserve)]
  /\ status' = [status EXCEPT ![i] = "checking"]
  /\ UNCHANGED diskFree

\* Commit admission decision based on seenBudget.
CommitAdmit(i) ==
  /\ status[i] = "checking"
  /\ status' = [status EXCEPT ![i] = IF Size <= seenBudget[i] THEN "admitted" ELSE "rejected"]
  /\ UNCHANGED <<seenBudget, diskFree>>

\* Admitted download completes and consumes Size disk space.
FinishDownload(i) ==
  /\ status[i] = "admitted"
  /\ status' = [status EXCEPT ![i] = "finished"]
  /\ diskFree' = SafeSub(diskFree, Size)
  /\ UNCHANGED seenBudget

\* Terminal stuttering step so TLC deadlock checking stays enabled.
Done ==
  /\ \A i \in Items : status[i] \in {"rejected", "finished"}
  /\ UNCHANGED vars

Init ==
  /\ status = [i \in Items |-> "idle"]
  /\ seenBudget = [i \in Items |-> 0]
  /\ diskFree = TotalDisk

Next ==
  \/ \E i \in Items : BeginCheck(i) \/ CommitAdmit(i) \/ FinishDownload(i)
  \/ Done

Spec == Init /\ [][Next]_vars

\* --- Rules (invariants) ---

CommittedNeed ==
  (IF status["a"] = "admitted" THEN Size ELSE 0) + (IF status["b"] = "admitted" THEN Size ELSE 0)

\* Total unwritten committed need never exceeds (diskFree - Reserve).
CommittedFitsDisk ==
  CommittedNeed + Reserve <= diskFree

\* Completing admitted items never eats into the system reserve.
ReservePreserved ==
  diskFree >= Reserve
=============================================================================
