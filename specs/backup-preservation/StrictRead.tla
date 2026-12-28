-------------------------- MODULE StrictRead --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES durable, cache, phase, failed, writes
vars == <<durable, cache, phase, failed, writes>>
Init == /\ durable = {"local"} /\ cache = "cold" /\ phase = "ready"
        /\ failed = FALSE /\ writes = 0
ReadFails == /\ phase = "ready" /\ phase' = "failed" /\ failed' = TRUE
             /\ cache' = IF Broken THEN "empty" ELSE cache
             /\ UNCHANGED <<durable, writes>>
Retry == /\ phase = "failed" /\ phase' = "ready" /\ failed' = FALSE
         /\ UNCHANGED <<durable, cache, writes>>
Restore == /\ phase = "ready"
           /\ durable' = IF Broken /\ cache = "empty" THEN {"incoming"} ELSE durable \union {"incoming"}
           /\ cache' = "loaded" /\ phase' = "done" /\ writes' = writes + 1
           /\ UNCHANGED failed
Next == ReadFails \/ Retry \/ Restore
Spec == Init /\ [][Next]_vars
LocalSurvives == "local" \in durable
FailureDoesNotWrite == phase = "failed" => writes = 0
=============================================================================
