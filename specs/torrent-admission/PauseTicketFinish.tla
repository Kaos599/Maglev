---- MODULE PauseTicketFinish ----
CONSTANT Design
VARIABLES phase, tapped, marked, paused
vars == <<phase, tapped, marked, paused>>

Init ==
    /\ phase = "hidden"
    /\ tapped = FALSE /\ marked = FALSE /\ paused = FALSE

StartCheckpoint ==
    /\ phase = "hidden"
    /\ phase' = "writing"
    /\ marked' = tapped
    /\ UNCHANGED <<tapped, paused>>

TapPauseAll ==
    /\ phase \in {"hidden", "writing"} /\ ~tapped
    /\ tapped' = TRUE
    /\ UNCHANGED <<phase, marked, paused>>

CheckpointFinishes ==
    /\ phase = "writing"
    /\ phase' = IF tapped /\ ~marked /\ Design = "guarded" THEN "needs-mark" ELSE "visible"
    /\ paused' = (marked \/ (tapped /\ Design = "missing-membership"))
    /\ UNCHANGED <<tapped, marked>>

SaveBulkPause ==
    /\ phase = "needs-mark"
    /\ marked' = TRUE
    /\ phase' = "writing"
    /\ UNCHANGED <<tapped, paused>>

Restart ==
    /\ phase \in {"hidden", "writing", "needs-mark"}
    /\ phase' = "recovered" /\ paused' = TRUE
    /\ UNCHANGED <<tapped, marked>>

Next == StartCheckpoint \/ TapPauseAll \/ CheckpointFinishes \/ SaveBulkPause \/ Restart
Spec == Init /\ [][Next]_vars

PauseBeforePublication == (phase = "visible" /\ tapped) => paused
PublishedPauseHasMembership == (phase = "visible" /\ tapped /\ paused) => marked
InterruptedTicketStaysPaused == phase = "recovered" => paused
====
