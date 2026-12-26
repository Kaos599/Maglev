---- MODULE PauseRelease ----
CONSTANT Design
VARIABLES host, pause, held, running, missed
vars == <<host, pause, held, running, missed>>
Init ==
    /\ host = "hidden" /\ pause = "none"
    /\ held = FALSE /\ running = FALSE /\ missed = FALSE
Request ==
    /\ pause = "none" /\ pause' = "requested"
    /\ UNCHANGED <<host, held, running, missed>>
PauseAll ==
    /\ pause = "requested" /\ host # "locked"
    /\ pause' = "done" /\ missed' = (host # "visible")
    /\ held' = (held \/ host = "visible") /\ running' = FALSE
    /\ UNCHANGED host
Sample ==
    /\ host = "hidden"
    /\ host' = IF pause = "none" THEN "locked" ELSE "pausing"
    /\ UNCHANGED <<pause, held, running, missed>>
Release ==
    /\ host \in {"locked", "pausing"}
    /\ host' = "visible"
    /\ held' = (host = "pausing" /\ Design # "late")
    /\ UNCHANGED <<pause, running, missed>>
LatePause ==
    /\ Design = "late" /\ host = "visible" /\ missed
    /\ held' = TRUE /\ running' = FALSE
    /\ UNCHANGED <<host, pause, missed>>
Tick ==
    /\ host = "visible" /\ ~held /\ running' = TRUE
    /\ UNCHANGED <<host, pause, held, missed>>
Next == Request \/ PauseAll \/ Sample \/ Release \/ LatePause \/ Tick \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Sample) /\ WF_vars(Release) /\ WF_vars(PauseAll) /\ WF_vars(Tick)
NoStartAfterPause == pause = "done" => ~running
PauseSettles == pause = "requested" ~> pause = "done"
Published == <>(host = "visible")
OrdinaryStarts == (<> (pause # "none")) \/ (<>running)
====
