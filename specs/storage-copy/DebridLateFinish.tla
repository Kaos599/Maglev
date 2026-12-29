----------------------------- MODULE DebridLateFinish -----------------------------
EXTENDS TLC
CONSTANT CheckFinished, ReportFinished
VARIABLES phase, finished, retiredAfterFinish, receipt
vars == <<phase, finished, retiredAfterFinish, receipt>>

Init ==
    /\ phase = "confirming"
    /\ finished = FALSE /\ retiredAfterFinish = FALSE /\ receipt = "none"

Accept ==
    /\ phase = "confirming" /\ phase' = "accepted"
    /\ UNCHANGED <<finished, retiredAfterFinish, receipt>>

Finish ==
    /\ phase = "accepted" /\ finished' = TRUE
    /\ UNCHANGED <<phase, retiredAfterFinish, receipt>>

Cancel ==
    /\ phase = "accepted" /\ phase' = "settled" /\ UNCHANGED finished
    /\ IF finished /\ CheckFinished
          THEN /\ retiredAfterFinish' = FALSE
               /\ receipt' = IF ReportFinished THEN "finished retained" ELSE "removed"
          ELSE /\ retiredAfterFinish' = finished /\ receipt' = "removed"

Next == Accept \/ Finish \/ Cancel
Spec == Init /\ [][Next]_vars
FinishedChildSurvives == ~retiredAfterFinish
ReceiptMatchesRemoval == phase = "settled" /\ finished => receipt = "finished retained"
=============================================================================
