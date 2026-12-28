-------------------------- MODULE DirectRetry --------------------------
CONSTANT Broken
VARIABLES phase, reply, pending, manual, paused
vars == <<phase, reply, pending, manual, paused>>
Init == /\ phase = "start"
        /\ reply \in {"started", "noop", "missing", "held", "refused", "unknown"}
        /\ pending = TRUE /\ manual = FALSE /\ paused = TRUE
Attempt == /\ phase = "start" /\ phase' = "settled"
           /\ pending' = CASE Broken = "replay" /\ reply = "unknown" -> TRUE
                            [] Broken = "drop" /\ reply = "refused" -> FALSE
                            [] OTHER -> reply \in {"held", "refused"}
           /\ UNCHANGED reply
           /\ manual' = (reply = "unknown")
           /\ paused' = (reply \in {"held", "refused"})
Pause == /\ phase = "settled" /\ phase' = "again"
         /\ paused' = IF reply = "unknown" THEN TRUE ELSE paused
         /\ UNCHANGED <<reply, pending, manual>>
RetryBatch == /\ phase = "again" /\ phase' = "done"
              /\ paused' = IF pending THEN FALSE ELSE paused
              /\ pending' = FALSE /\ UNCHANGED <<reply, manual>>
Done == phase = "done" /\ UNCHANGED vars
Spec == Init /\ [][Attempt \/ Pause \/ RetryBatch \/ Done]_vars
RespectPause == (phase = "done" /\ reply = "unknown") => (paused /\ manual)
RetryConfirmed == (phase = "settled" /\ reply \in {"held", "refused"}) => pending
RetireSettled == (phase = "settled" /\ reply \in {"missing", "started", "noop"}) => ~pending
========================================================================
