---- MODULE StagedImport ----
CONSTANT Design
VARIABLES phase, durable, start, savedStart, member, released, running, manualPause, checked, failure, reported
vars == <<phase, durable, start, savedStart, member, released, running, manualPause, checked, failure, reported>>

Init ==
    /\ phase = "ticket" /\ durable = "none"
    /\ start = TRUE /\ savedStart = TRUE /\ member = FALSE
    /\ released = FALSE /\ running = FALSE /\ manualPause = FALSE
    /\ checked = FALSE /\ failure = FALSE /\ reported = "none"

Publish ==
    /\ phase = "ticket"
    /\ phase' = "copy" /\ released' = TRUE
    /\ durable' = IF Design = "volatile" THEN "none" ELSE "copy"
    /\ UNCHANGED <<start, savedStart, member, running, manualPause, checked, failure, reported>>

RejectSave ==
    /\ phase = "ticket"
    /\ released' = (Design = "unchecked-save")
    /\ UNCHANGED <<phase, durable, start, savedStart, member, running, manualPause, checked, failure, reported>>

Copy ==
    /\ phase = "copy"
    /\ phase' = "check" /\ durable' = "check"
    /\ UNCHANGED <<start, savedStart, member, released, running, manualPause, checked, failure, reported>>

CheckFails ==
    /\ phase = "check" /\ ~checked
    /\ phase' = "failed" /\ failure' = TRUE
    /\ running' = (Design = "unchecked-check" /\ start)
    /\ UNCHANGED <<durable, start, savedStart, member, released, manualPause, checked, reported>>

Retry ==
    /\ phase = "failed"
    /\ phase' = durable /\ failure' = FALSE
    /\ UNCHANGED <<durable, start, savedStart, member, released, running, manualPause, checked, reported>>

CheckSucceeds ==
    /\ phase = "check"
    /\ phase' = "ready" /\ durable' = "ready" /\ checked' = TRUE
    /\ UNCHANGED <<start, savedStart, member, released, running, manualPause, failure, reported>>

ManualResumeOrRecheck ==
    /\ released /\ phase \in {"copy", "check", "failed"}
    /\ running' = (Design = "bypass")
    /\ UNCHANGED <<phase, durable, start, savedStart, member, released, manualPause, checked, failure, reported>>

Pause ==
    /\ released /\ start /\ phase # "done"
    /\ start' = FALSE /\ manualPause' = TRUE
    /\ savedStart' = (Design = "volatile-intent")
    /\ UNCHANGED <<phase, durable, member, released, running, checked, failure, reported>>

Restart ==
    /\ released /\ phase # "done"
    /\ phase' = durable /\ start' = savedStart /\ running' = FALSE /\ failure' = FALSE
    /\ UNCHANGED <<durable, savedStart, member, released, manualPause, checked, reported>>

Finish ==
    /\ phase = "ready"
    /\ phase' = "done" /\ durable' = "none" /\ running' = start
    /\ UNCHANGED <<start, savedStart, member, released, manualPause, checked, failure, reported>>

BatchFailure ==
    /\ phase = "ready" /\ reported = "none"
    /\ member' = TRUE /\ reported' = IF Design = "swallow-batch" THEN "ok" ELSE "error"
    /\ UNCHANGED <<phase, durable, start, savedStart, released, running, manualPause, checked, failure>>

Next == Publish \/ RejectSave \/ Copy \/ CheckFails \/ Retry \/ CheckSucceeds \/ ManualResumeOrRecheck
        \/ Pause \/ Restart \/ Finish \/ BatchFailure
Spec == Init /\ [][Next]_vars
NoStartBeforeCheck == running => checked
DurableBeforeRelease == (released /\ phase # "done") => durable # "none"
ManualPauseSurvivesRestart == manualPause => ~running
FailedBatchReported == reported # "none" => (member /\ reported = "error")
====
