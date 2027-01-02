----------------------------- MODULE WebImport -----------------------------
EXTENDS Naturals
VARIABLES phase, count, reviewed, saved
vars == <<phase, count, reviewed, saved>>
Init == /\ phase = "idle" /\ count = 0 /\ reviewed = 0 /\ saved = 0

Pick == /\ phase = "idle" /\ phase' = "reading"
        /\ UNCHANGED <<count, reviewed, saved>>
Preview == /\ phase = "reading" /\ phase' = "preview"
           /\ count' \in {1, 2}
           /\ UNCHANGED <<reviewed, saved>>
CancelOrInvalid == /\ phase \in {"reading", "preview"}
                   /\ phase' = "idle" /\ count' = 0
                   /\ UNCHANGED <<reviewed, saved>>
Confirm == /\ phase = "preview" /\ phase' = "off"
           /\ reviewed' = count /\ saved' = count /\ UNCHANGED count
SaveFailure == /\ phase = "preview" /\ UNCHANGED vars
Next == Pick \/ Preview \/ CancelOrInvalid \/ Confirm \/ SaveFailure \/ (phase = "off" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
NoEarlyWrite == phase # "off" => saved = 0
AllReviewed == phase = "off" => (saved = reviewed /\ reviewed = count /\ count > 0)
=============================================================================
