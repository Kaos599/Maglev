---- MODULE Removal ----
CONSTANT Design
VARIABLES phase, owner, choice, queued, visible, action
vars == <<phase, owner, choice, queued, visible, action>>
Init ==
    /\ phase \in {"inspect", "install"}
    /\ owner = "A" /\ choice = FALSE /\ queued = FALSE /\ visible = FALSE /\ action = "waiting"
Remove ==
    /\ phase = "inspect" /\ owner = "A" /\ owner' = "none"
    /\ UNCHANGED <<phase, choice, queued, visible, action>>
Retry ==
    /\ owner = "none" /\ owner' = "B"
    /\ UNCHANGED <<phase, choice, queued, visible, action>>
Claim ==
    /\ phase = "inspect"
    /\ phase' = IF owner = "A" \/ Design = "stale" THEN "writing" ELSE "cancelled"
    /\ UNCHANGED <<owner, choice, queued, visible, action>>
Hold ==
    /\ phase = "writing" /\ phase' = "held" /\ choice' = TRUE
    /\ UNCHANGED <<owner, queued, visible, action>>
Install ==
    /\ phase = "install" /\ phase' = "installed" /\ visible' = (Design = "early")
    /\ UNCHANGED <<owner, choice, queued, action>>
Mark ==
    /\ phase = "installed" /\ phase' = "done" /\ queued' = TRUE /\ visible' = TRUE
    /\ UNCHANGED <<owner, choice, action>>
Other ==
    /\ action = "waiting" /\ (Design # "locked" \/ phase # "install")
    /\ action' = "served"
    /\ UNCHANGED <<phase, owner, choice, queued, visible>>
Next == Remove \/ Retry \/ Claim \/ Hold \/ Install \/ Mark \/ Other \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Claim) /\ WF_vars(Hold) /\ WF_vars(Install) /\ WF_vars(Mark)
RemovedStaysGone == owner = "none" => ~choice
RetryClean == owner = "B" => ~choice
QueueProtected == visible => queued
ControlsAvailable == action = "waiting" => ENABLED Other
Settled == <>(phase \in {"held", "cancelled", "done"})
====
