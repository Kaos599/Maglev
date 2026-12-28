---------------- MODULE ExplicitAccountDuringHandoff ----------------
CONSTANT Design
VARIABLES explicit, sameLink, target, reader, phase, proof, result
vars == <<explicit, sameLink, target, reader, phase, proof, result>>
Init == /\ explicit \in BOOLEAN /\ sameLink \in BOOLEAN
        /\ target \in {"options", "download", "queue"}
        /\ reader = "reserved" /\ phase = "card" /\ proof = FALSE /\ result = FALSE
Start == /\ reader = "reserved" /\ reader' = "running"
         /\ UNCHANGED <<explicit, sameLink, target, phase, proof, result>>
Complete == /\ reader = "running" /\ reader' = "completed"
            /\ UNCHANGED <<explicit, sameLink, target, phase, proof, result>>
Fail == /\ reader \in {"reserved", "running"} /\ reader' = "failed"
        /\ UNCHANGED <<explicit, sameLink, target, phase, proof, result>>
Tap == /\ phase = "card" /\ phase' = "handoff"
       /\ proof' = (explicit /\ (sameLink \/ Design = "otherLink")
                      /\ ~(target = "options" /\ reader = "reserved" /\ Design = "dropStartup"))
       /\ UNCHANGED <<explicit, sameLink, target, reader, result>>
Commit == /\ phase = "handoff" /\ phase' = "done"
          /\ result' = (proof /\ ~(reader = "failed" /\ Design = "dropOnFailure") /\ ~(target # "options" /\ reader = "completed" /\ Design = "dropDuringSave"))
          /\ UNCHANGED <<explicit, sameLink, target, reader, proof>>
Abort == /\ (phase = "handoff" \/ (phase = "card" /\ reader = "failed")) /\ phase' = "aborted"
         /\ UNCHANGED <<explicit, sameLink, target, reader, proof, result>>
Restart == /\ phase = "handoff" /\ target = "options" /\ phase' = "aborted"
           /\ UNCHANGED <<explicit, sameLink, target, reader, proof, result>>
Next == Start \/ Complete \/ Fail \/ Tap \/ Commit \/ Abort \/ Restart \/ (phase \in {"done", "aborted"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Preserves == (phase = "done" /\ explicit /\ sameLink) => result
BoundToChoice == result => (explicit /\ sameLink /\ phase = "done")
=====================================================================
