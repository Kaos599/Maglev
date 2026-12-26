---- MODULE TicketRecovery ----
CONSTANT Design
VARIABLES phase, visible, armed, confirmed, checked, running
vars == <<phase, visible, armed, confirmed, checked, running>>

Init ==
    /\ phase = "ticket" /\ visible = FALSE /\ armed = FALSE
    /\ confirmed = FALSE /\ checked = FALSE /\ running = FALSE

Prepare ==
    /\ phase = "ticket" /\ phase' = "prepared"
    /\ UNCHANGED <<visible, confirmed, armed, checked, running>>

SaveFails ==
    /\ phase = "ticket"
    /\ phase' = IF Design = "hide-on-failure" THEN "hidden-failure" ELSE "recovery"
    /\ visible' = (Design # "hide-on-failure")
    /\ UNCHANGED <<armed, confirmed, checked, running>>

Confirm ==
    /\ phase = "prepared"
    /\ phase' = "copy" /\ visible' = TRUE /\ confirmed' = TRUE /\ armed' = TRUE
    /\ UNCHANGED <<checked, running>>

Restart ==
    /\ phase = "prepared"
    /\ phase' = "recovery" /\ visible' = TRUE
    /\ armed' = (Design = "arm-early")
    /\ UNCHANGED <<confirmed, checked, running>>

Check ==
    /\ phase \in {"copy", "recovery"}
    /\ phase' = "ready" /\ checked' = TRUE
    /\ UNCHANGED <<visible, armed, confirmed, running>>

CleanupFails ==
    /\ phase = "ready" /\ armed
    /\ phase' = "cleanup-failed"
    /\ running' = (Design = "resume-first")
    /\ UNCHANGED <<visible, armed, confirmed, checked>>

Resume ==
    /\ phase = "ready" /\ armed
    /\ phase' = "retired" /\ running' = TRUE
    /\ UNCHANGED <<visible, armed, confirmed, checked>>

ForeignChoice ==
    /\ phase \in {"copy", "recovery"}
    /\ phase' = "chosen" /\ armed' = FALSE
    /\ UNCHANGED <<visible, confirmed, checked, running>>

Next == Prepare \/ SaveFails \/ Confirm \/ Restart \/ Check \/ CleanupFails \/ Resume \/ ForeignChoice
Spec == Init /\ [][Next]_vars
ArmedAfterConfirmation == armed => confirmed
RetiredBeforeRunning == running => (checked /\ phase = "retired")
FailedSaveIsVisible == phase \in {"hidden-failure", "recovery"} => visible
====
