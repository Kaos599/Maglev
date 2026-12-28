-------------------------- MODULE HistoryAtomic --------------------------
EXTENDS FiniteSets
CONSTANT Broken
VARIABLES phase, pages, staged
vars == <<phase, pages, staged>>
Init == /\ phase = "idle" /\ pages = {"old"} /\ staged = {}
Begin == /\ phase = "idle" /\ phase' = "writing" /\ UNCHANGED <<pages, staged>>
Write == /\ phase = "writing" /\ staged = {} /\ staged' = {"new"}
         /\ pages' = (IF Broken THEN pages \union {"new"} ELSE pages) /\ UNCHANGED phase
Fail == /\ phase = "writing" /\ phase' = "failed" /\ staged' = {} /\ UNCHANGED pages
Commit == /\ phase = "writing" /\ staged = {"new"} /\ phase' = "done"
          /\ pages' = pages \union staged /\ UNCHANGED staged
Next == Begin \/ Write \/ Fail \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
FailureIsAtomic == phase = "failed" => pages = {"old"}
ExistingSurvives == "old" \in pages
=============================================================================
