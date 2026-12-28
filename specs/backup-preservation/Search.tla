----------------------------- MODULE Search -----------------------------
CONSTANT Broken
VARIABLES input, phase, policy, saved, applied
vars == <<input, phase, policy, saved, applied>>

\* One incoming batch. A recognised replay already has the requested source.
Init == /\ input \in {"source", "portable", "replay", "alias", "categories", "conflict", "skipped"}
        /\ phase = "validate" /\ policy = "local"
        /\ saved = {} /\ applied = FALSE
Allowed == input \in {"source", "portable", "replay"}
Check == /\ phase = "validate"
         /\ phase' = IF Allowed \/ Broken = input THEN "commit" ELSE "refused"
         /\ UNCHANGED <<input, policy, saved, applied>>
Commit == /\ phase = "commit" /\ phase' = "done"
          /\ saved' = IF input \in {"replay", "skipped"} THEN {} ELSE {input}
          /\ policy' = IF Broken = "consent" THEN "file" ELSE policy
          /\ applied' = TRUE /\ UNCHANGED input
Next == Check \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
KeepLocalPolicy == policy = "local"
FailClosed == ~Allowed => saved = {}
NoFalseSuccess == applied => (saved # {} \/ input = "replay")
RestoreChoices == phase \in {"done", "refused"} /\ Allowed => applied
=============================================================================
