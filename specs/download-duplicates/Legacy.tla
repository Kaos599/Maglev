---------------- MODULE Legacy ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, source, checkpoint, target, wrote
vars == <<phase, source, checkpoint, target, wrote>>
\* Checkpoint contents can match a foreign file. Neither a positive nor a
\* zero offset proves ownership. The source can change during migration.
Init == /\ phase = "inspect" /\ source \in {"legacy", "foreign"}
        /\ checkpoint \in {"positive", "zero"} /\ target = "absent"
        /\ wrote = "none"
Substitute == /\ phase # "done" /\ source = "legacy"
              /\ source' = "foreign" /\ UNCHANGED <<phase, checkpoint, target, wrote>>
Reserve == /\ phase = "inspect" /\ phase' = "reserved"
           /\ target' = "exclusive" /\ UNCHANGED <<source, checkpoint, wrote>>
Write == /\ phase = "reserved" /\ phase' = "done"
         /\ wrote' = IF Design = "checkpoint" THEN "source"
                       ELSE IF checkpoint = "positive" THEN "target" ELSE "none"
         /\ UNCHANGED <<source, checkpoint, target>>
Next == Substitute \/ Reserve \/ Write \/ (phase = "done" /\ UNCHANGED vars)
Safe == wrote # "source"
Spec == Init /\ [][Next]_vars
================================================
