---- MODULE ForegroundGovernance ----
EXTENDS Naturals
CONSTANT Design
VARIABLES foreground, queued, unresolved, startupHeld, passes, recovers
vars == <<foreground, queued, unresolved, startupHeld, passes, recovers>>

(* The timer burst is spent, inputs have not changed and no eligible link
   can run AutoRetry. Foreground entry is the only new event. *)
Init ==
    /\ foreground = FALSE /\ queued = FALSE /\ unresolved = TRUE /\ startupHeld = TRUE
    /\ passes = 0 /\ recovers \in BOOLEAN

EnterForeground ==
    /\ ~foreground /\ foreground' = TRUE
    /\ queued' = (Design # "skip")
    /\ UNCHANGED <<unresolved, startupHeld, passes, recovers>>

Reconcile ==
    /\ queued /\ queued' = FALSE /\ passes' = passes + 1
    /\ unresolved' = ~recovers /\ startupHeld' = ~recovers
    /\ UNCHANGED <<foreground, recovers>>

DuplicateForeground ==
    /\ foreground
    /\ UNCHANGED vars

Next == EnterForeground \/ Reconcile \/ DuplicateForeground
Spec == Init /\ [][Next]_vars /\ WF_vars(EnterForeground) /\ WF_vars(Reconcile)

Bounded == passes <= 1
HoldOnFailure == unresolved => startupHeld
ForegroundRecovers == recovers => <>(~startupHeld)
====
