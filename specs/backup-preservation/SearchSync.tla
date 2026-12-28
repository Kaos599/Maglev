-------------------------- MODULE SearchSync --------------------------
\* A feed restore commits disabled rules before asking the worker to accept
\* the durable config. A restart pushes that config even without a success flag.
CONSTANT Broken
VARIABLES phase, saved, native, reported, running
vars == <<phase, saved, native, reported, running>>
Init == /\ phase = "merge" /\ saved = "old" /\ native = "old"
        /\ reported = FALSE /\ running = {"local"}
Commit == /\ phase = "merge" /\ saved' = "merged" /\ phase' = "push"
          /\ UNCHANGED <<native, reported, running>>
Ack == /\ phase \in {"push", "retry"} /\ native' = saved /\ phase' = "synced"
       /\ reported' = (phase = "push") /\ UNCHANGED <<saved, running>>
Reject == /\ phase \in {"push", "retry"} /\ phase' = "failed"
          /\ reported' = (Broken = "ignore")
          /\ UNCHANGED <<saved, native, running>>
Restart == /\ phase \in {"push", "failed", "retry"}
           /\ phase' = IF Broken = "forget" THEN "idle" ELSE "retry"
           /\ UNCHANGED <<saved, native, reported, running>>
Next == Commit \/ Ack \/ Reject \/ Restart \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoPrematureSuccess == reported => native = saved
RetryOnStartup == native # saved => phase \in {"push", "failed", "retry"}
NoActivation == running = {"local"}
=============================================================================
