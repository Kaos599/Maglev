-------------------------- MODULE IdentityWrite ---------------------------
CONSTANT Broken
VARIABLES known, saved, visible, phase
vars == <<known, saved, visible, phase>>
Init == /\ known \in SUBSET {"transfer", "backup"}
        /\ saved = known /\ visible = known /\ phase = "new"
Failure == /\ phase = "new" /\ phase' = "retry"
           /\ visible' = IF Broken THEN known \cup {"backup"} ELSE known
           /\ UNCHANGED <<known, saved>>
Commit == /\ phase \in {"new", "retry"} /\ phase' = "stored"
          /\ saved' = {"transfer", "backup"} /\ visible' = saved'
          /\ UNCHANGED known
Next == Failure \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
OnlyDurable == visible = saved /\ known \subseteq visible
=============================================================================
