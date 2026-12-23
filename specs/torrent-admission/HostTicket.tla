---- MODULE HostTicket ----
CONSTANT Design
VARIABLES phase, committed, receipt, marks, paused, requested, ran, queued
vars == <<phase, committed, receipt, marks, paused, requested, ran, queued>>

Init ==
    /\ phase = "installing"
    /\ committed = FALSE /\ receipt = FALSE /\ marks = FALSE
    /\ paused = FALSE /\ requested = FALSE /\ ran = FALSE /\ queued = FALSE

PauseAll ==
    /\ ~requested
    /\ requested' = TRUE
    /\ paused' = (paused \/ (phase = "visible" /\ (queued \/ ran)))
    /\ queued' = (queued /\ phase # "visible")
    /\ UNCHANGED <<phase, committed, receipt, marks, ran>>

Commit ==
    /\ phase = "installing"
    /\ phase' = IF Design = "early-restore" THEN "visible" ELSE "awaiting-reply"
    /\ committed' = TRUE
    /\ UNCHANGED <<receipt, marks, paused, requested, ran, queued>>

Reply ==
    /\ phase = "awaiting-reply"
    /\ \/ /\ phase' = "marking" /\ receipt' = TRUE
       \/ /\ phase' = IF Design = "lost-add" THEN "visible" ELSE "recovering"
          /\ receipt' = FALSE
    /\ UNCHANGED <<committed, marks, paused, requested, ran, queued>>

Recover ==
    /\ phase = "recovering"
    /\ \/ /\ receipt' = TRUE /\ phase' = "marking"
       \/ /\ receipt' = FALSE /\ phase' = "abandoning"
    /\ UNCHANGED <<committed, marks, paused, requested, ran, queued>>

Mark ==
    /\ phase = "marking" /\ receipt
    /\ marks' = TRUE /\ phase' = "finishing"
    /\ UNCHANGED <<committed, receipt, paused, requested, ran, queued>>

Finish ==
    /\ phase = "finishing" /\ marks
    /\ \/ /\ phase' = "visible" /\ paused' = requested
          /\ queued' = (~requested /\ Design # "unqueued-restore")
       \/ /\ phase' = IF Design = "lost-finish" THEN "reported" ELSE "abandoning"
          /\ UNCHANGED <<paused, queued>>
    /\ UNCHANGED <<committed, receipt, marks, requested, ran>>

Abandon ==
    /\ phase = "abandoning"
    /\ phase' = "visible" /\ paused' = TRUE
    /\ UNCHANGED <<committed, receipt, marks, requested, ran, queued>>

Restart ==
    /\ committed /\ phase # "visible" /\ phase # "reported"
    /\ phase' = "visible" /\ paused' = TRUE
    /\ UNCHANGED <<committed, receipt, marks, requested, ran, queued>>

Tick ==
    /\ phase = "visible" /\ ~paused /\ ~ran
    /\ ran' = TRUE /\ queued' = FALSE
    /\ UNCHANGED <<phase, committed, receipt, marks, paused, requested>>

Next == PauseAll \/ Commit \/ Reply \/ Recover \/ Mark \/ Finish \/ Abandon \/ Restart \/ Tick
Spec == Init /\ [][Next]_vars
    /\ WF_vars(Reply) /\ WF_vars(Recover) /\ WF_vars(Mark) /\ WF_vars(Finish) /\ WF_vars(Abandon)
MarkedOrStopped == (phase = "visible" /\ Design # "early-restore") => (marks \/ paused)
PauseBeforeStart == (requested /\ phase = "visible") => paused
NoFalseSuccess == phase # "reported"
CommittedRowReturns == committed ~> (phase = "visible")
====
