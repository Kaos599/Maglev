----------------------------- MODULE ClearCleanup -----------------------------
CONSTANT Broken
VARIABLES phase, old, saved, never, revision, seen, inflight, failed, bad, erased
vars == <<phase, old, saved, never, revision, seen, inflight, failed, bad, erased>>
Init == /\ phase = "pending" /\ old = TRUE /\ saved = FALSE /\ never = FALSE
        /\ revision = 0 /\ seen = 0 /\ inflight = FALSE /\ failed = FALSE
        /\ bad = FALSE /\ erased = FALSE
Start == /\ phase = "pending" /\ ~inflight /\ inflight' = TRUE /\ seen' = revision
         /\ UNCHANGED <<phase, old, saved, never, revision, failed, bad, erased>>
Save == /\ phase = "pending" /\ ~saved /\ saved' = TRUE /\ revision' = 1
        /\ UNCHANGED <<phase, old, never, seen, inflight, failed, bad, erased>>
Exception == /\ phase = "pending" /\ ~never /\ never' = TRUE /\ revision' = 1
             /\ UNCHANGED <<phase, old, saved, seen, inflight, failed, bad, erased>>
Fail == /\ inflight /\ failed' = TRUE /\ inflight' = (Broken = "remember")
        /\ UNCHANGED <<phase, old, saved, never, revision, seen, bad, erased>>
Revisit == /\ failed /\ inflight /\ Broken = "remember" /\ bad' = TRUE
           /\ UNCHANGED <<phase, old, saved, never, revision, seen, inflight, failed, erased>>
Finish == /\ inflight /\ phase = "pending" /\ phase' = "done" /\ old' = FALSE /\ inflight' = FALSE
          /\ erased' = (Broken = "reclear" /\ (saved \/ never))
          /\ bad' = (Broken = "snapshot" /\ (saved \/ never \/ seen # revision))
          /\ UNCHANGED <<saved, never, revision, seen, failed>>
Next == Start \/ Save \/ Exception \/ Fail \/ Revisit \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoFalseSuccess == ~bad
NoStuckRecovery == ~bad
NoRetryErases == ~erased
=============================================================================
