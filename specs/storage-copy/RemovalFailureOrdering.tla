------------------------- MODULE RemovalFailureOrdering -------------------------
EXTENDS Naturals
CONSTANT IncludeOnly, WriteAfterUnlink, FreezeSelection
VARIABLES phase, skippedLost, changed, deleted, selectionChanged
vars == <<phase, skippedLost, changed, deleted, selectionChanged>>
Init == /\ phase = "ready" /\ skippedLost = FALSE /\ changed = 0 /\ deleted = 0
        /\ selectionChanged = FALSE
CheckWhole ==
    /\ phase = "ready" /\ phase' = "checked"
    /\ UNCHANGED <<skippedLost, changed, deleted, selectionChanged>>
SkipAfterCheck ==
    /\ phase = "checked" /\ ~FreezeSelection /\ ~selectionChanged
    /\ selectionChanged' = TRUE
    /\ UNCHANGED <<phase, skippedLost, changed, deleted>>
Whole ==
    /\ phase = "checked" /\ phase' = "finished"
    /\ skippedLost' = (~IncludeOnly \/ selectionChanged)
    /\ UNCHANGED <<changed, deleted, selectionChanged>>
Selected ==
    /\ phase = "ready" /\ phase' = "working"
    /\ changed' = IF WriteAfterUnlink THEN 0 ELSE 2
    /\ UNCHANGED <<skippedLost, deleted, selectionChanged>>
Success ==
    /\ phase = "working"
    /\ phase' = IF deleted = 0 THEN "working" ELSE "finished"
    /\ deleted' = deleted + 1
    /\ changed' = IF phase' = "finished" THEN deleted' ELSE changed
    /\ UNCHANGED <<skippedLost, selectionChanged>>
Failure ==
    /\ phase = "working" /\ phase' = "failed"
    /\ changed' = IF WriteAfterUnlink THEN deleted ELSE changed
    /\ UNCHANGED <<skippedLost, deleted, selectionChanged>>
Next == CheckWhole \/ SkipAfterCheck \/ Whole \/ Selected \/ Success \/ Failure
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
SkippedPathsStay == ~skippedLost
FailedUnlinkKeepsSelection == phase \in {"failed", "finished"} => changed = deleted
Settled == <>(phase \in {"failed", "finished"})
=============================================================================
