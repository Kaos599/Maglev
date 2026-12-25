---- MODULE TicketSession ----
CONSTANT Design
VARIABLES session, closing, captured, writer
vars == <<session, closing, captured, writer>>

Init ==
    /\ session = "old" /\ closing = FALSE
    /\ captured = FALSE /\ writer = "old"

FinishGetsEngine ==
    /\ session = "old" /\ ~closing /\ ~captured
    /\ captured' = TRUE
    /\ UNCHANGED <<session, closing, writer>>

Shutdown ==
    /\ session = "old" /\ ~closing
    /\ closing' = TRUE
    /\ UNCHANGED <<session, captured, writer>>

ReplacementStarts ==
    /\ session = "old" /\ closing
    /\ session' = "new" /\ closing' = FALSE /\ writer' = "new"
    /\ UNCHANGED captured

FinishSaves ==
    /\ captured
    /\ captured' = FALSE
    /\ writer' = IF Design = "stale" \/ (session = "old" /\ ~closing) THEN "old" ELSE writer
    /\ UNCHANGED <<session, closing>>

Next == FinishGetsEngine \/ Shutdown \/ ReplacementStarts \/ FinishSaves
Spec == Init /\ [][Next]_vars

CurrentSessionOwnsCheckpoint == writer = session
====
