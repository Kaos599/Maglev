---- MODULE CopyTurns ----
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES waiting, active, cooling, failed, missing, recovery
vars == <<waiting, active, cooling, failed, missing, recovery>>

\* Each round lasts longer than both the start grace and one retry delay.
Init == /\ missing \in BOOLEAN /\ recovery = FALSE
        /\ waiting = <<3, 4, 5>> /\ active = <<1, 2>>
        /\ cooling = <<>> /\ failed = FALSE

Round == LET ready == IF Design = "fixed" /\ cooling # <<>>
                      THEN cooling \o waiting ELSE waiting \o cooling
         IN /\ 5 \notin {active[1], active[2]}
            /\ UNCHANGED missing
            /\ recovery' = (missing /\ Design # "ignore")
            /\ active' = <<ready[1], ready[2]>>
            /\ waiting' = SubSeq(ready, 3, Len(ready))
            /\ cooling' = active
            /\ failed' = (Design = "timeout")

Spec == Init /\ [][Round]_vars /\ WF_vars(Round)
WaitIsNotFailure == ~failed
HistoryRecovery == missing => <>recovery
HealthyStarts == <>(5 \in {active[1], active[2]})
====
