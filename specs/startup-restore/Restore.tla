------------------------------- MODULE Restore -------------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, boot, stored, settings, data, local, peers
vars == <<phase, boot, stored, settings, data, local, peers>>
Init == /\ phase = "lookup" /\ boot = 0 /\ stored = TRUE /\ settings = TRUE /\ data = TRUE /\ local = FALSE /\ peers \in BOOLEAN
Found == /\ (local \/ peers) /\ phase = "lookup" /\ phase' = "ready" /\ local' = TRUE
         /\ UNCHANGED <<boot, stored, settings, data, peers>>
Timeout == /\ phase = "lookup" /\ ~local
           /\ phase' = IF Design = "wait" THEN "lookup" ELSE "deferred"
           /\ stored' = (Design # "drop")
           /\ UNCHANGED <<boot, settings, data, local, peers>>
Tick == /\ phase = "deferred" /\ phase' = "ready"
        /\ settings' = (Design # "prune")
        /\ UNCHANGED <<boot, stored, data, local, peers>>
Duplicate == /\ phase = "ready" /\ ~local
             /\ data' = (Design # "overwrite")
             /\ UNCHANGED <<phase, boot, stored, settings, local, peers>>
Restart == /\ phase = "ready" /\ boot < 2 /\ boot' = boot + 1
           /\ phase' = "lookup" /\ local' \in {local, TRUE} /\ peers' \in BOOLEAN
           /\ UNCHANGED <<stored, settings, data>>
Advance == Found \/ Timeout \/ Tick
Next == Advance \/ Duplicate \/ Restart \/ (phase = "ready" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Advance)
Preserved == stored /\ settings /\ data
Starts == (phase = "lookup") ~> (phase = "ready")
Restores == local ~> (phase = "ready" /\ local)
=============================================================================
